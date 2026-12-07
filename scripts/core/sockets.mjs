/**
 * GM-authoritative networking.
 *
 * Players never change a game themselves. They send a request; the active GM's client
 * checks it, rolls the dice, applies the move and saves the chat message. Foundry syncs
 * the message to everyone. So a player can't fake a roll from the browser console.
 *
 *   player ──request──▶ active GM ──message.update──▶ all clients
 *          ◀──error (only if the move is rejected)──
 *
 * Requests are handled one at a time (a queue), so two quick clicks can't
 * both apply to the same version of a game.
 */
import { MODULE_ID, REQUEST_FAILED_HOOK } from "./constants.mjs";
import { RuleError } from "./errors.mjs";
import { getGame } from "./registry.mjs";
import { createRoller, fairDiceSet } from "./dice.mjs";
import {
  createSession, applySessionAction, forfeitSeat, announceNpcMove, cancelSession,
  pushLog, AI_LEVELS, movePreview
} from "./session.mjs";
import { diceProficiency, diceSetBonus, passivePerception } from "./dnd5e.mjs";
import {
  initialSkills, rerollsFor, aiLevelFor, checkSkillUse, applyReroll, applyCheat, applyAnalysis, npcSkillChoice
} from "./skills.mjs";
import { rollSkillCheck, rollFromRequest } from "../ui/checks.mjs";
import { normalizeStake } from "./stakes.mjs";
import { collectStakes, settlePot, checkStake } from "./escrow.mjs";
import { getSession, createSessionMessage, saveSession, getInvite, saveInvite } from "./chat.mjs";
import { getOptions } from "./settings.mjs";
import { resolveActor, resolveToken, nameFor } from "./actors.mjs";
import { applyOptionChoices } from "./options.mjs";
import {
  checkChallenge, createInvite, answerInvite, cancelInvite, isReadyToStart, seatsForGame, inviteRecipients,
  hasStakes, failInvite, startConfirming, confirmStakes, isConfirmed
} from "./invites.mjs";

const CHANNEL = `module.${MODULE_ID}`;
let queue = Promise.resolve();

export function registerSockets() {
  game.socket.on(CHANNEL, onSocketMessage);
}

/**
 * Ask the GM to start a game.
 * @param {{gameId: string, seats: {actorId: string, userId?: string|null, auto?: boolean}[], options?: object}} params
 *        options: values for the game's optionFields (checked by the GM)
 */
export function requestStart({ gameId, seats, options }) {
  return send({ type: "start", gameId, seats, options });
}

/**
 * Challenge others to a game. The GM checks it and whispers an invitation to everyone involved.
 * @param {{gameId: string, actorIds: string[], options?: object, sceneId?: string}} params
 *        actorIds[0] = your character; sceneId = the scene you are looking at (opponents must be visible there,
 *        unless they are player characters); bet = a game for stakes; gold / items = [{ id, qty }] = your own stake
 */
export function requestInvite({ gameId, actorIds, options, sceneId, bet = false, gold = 0, items = [], styles = null }) {
  return send({ type: "invite", gameId, actorIds, options, sceneId, bet, gold, items, styles });
}

/**
 * Accept or decline a seat of an invitation. `style`: how an NPC plays on "Next" — { aiLevel, cheat },
 * chosen by the GM when accepting for it.
 */
export function requestAnswer({ messageId, seat, accept, style = null, gold = 0, items = [] }) {
  return send({ type: "answer", messageId, seat, accept, style, gold, items });
}

/**
 * Use a skill on your turn: reroll a die (dice set proficiency), cheat (Sleight of Hand),
 * or read the game (analysis). `roll`: the check, rolled by the player with dnd5e's dialog
 * (ui/checks.mjs) and sent as data; the GM compares it with the DC and whispers it.
 */
export function requestSkill({ messageId, seat, skill, slot = null, face = null, roll = null }) {
  return send({ type: "skill", messageId, seat, skill, slot, face, roll });
}

/** Agree (or not) to everyone's stakes, for one seat. */
export function requestConfirm({ messageId, seat, agree }) {
  return send({ type: "confirm", messageId, seat, agree });
}

/** The GM ends a running game early; everyone gets their stake back. */
export function requestEndGame({ messageId }) {
  return send({ type: "endGame", messageId });
}

export function requestCancel({ messageId }) {
  return send({ type: "cancel", messageId });
}

/** GM: NPCs press "Next" by themselves (on) or wait for the GM (off), in this game. */
export function requestAutoNext({ messageId, on }) {
  return send({ type: "autoNext", messageId, on: Boolean(on) });
}

/** GM: "Next" — the NPC whose turn it is makes its own move (skills included), with tumbling dice. */
export function requestAutoMove({ messageId, seat, version }) {
  return send({ type: "autoMove", messageId, seat, version });
}

/** Ask the GM to let a seat give up. */
export function requestForfeit({ messageId, seat }) {
  return send({ type: "forfeit", messageId, seat });
}

/** Ask the GM to apply a move for a seat in the game stored in `messageId`. */
export function requestAction({ messageId, seat, action, version }) {
  return send({ type: "act", messageId, seat, action, version });
}

// ---------------------------------------------------------------------------

function send(payload) {
  const request = { ...payload, userId: game.user.id };
  if (!game.users.activeGM) {
    notify("TAVERN.Error.NoGM");
    return Promise.resolve();
  }
  // socket.emit does not deliver to the sender, so the GM handles own requests directly.
  if (isActiveGM()) return enqueue(request);
  game.socket.emit(CHANNEL, request);
  return Promise.resolve();
}

function onSocketMessage(data) {
  if (data.type === "error") {
    if (data.userId === game.user.id) notify(data.key, data.data);
    return;
  }
  if (isActiveGM()) enqueue(data);
}

function isActiveGM() {
  return game.users.activeGM?.id === game.user.id;
}

function enqueue(request) {
  queue = queue.then(() => handle(request));
  return queue;
}

async function handle(request) {
  const user = game.users.get(request.userId);
  if (!user) return;
  try {
    if (request.type === "start") await handleStart(request, user);
    else if (request.type === "act") await handleAct(request, user);
    else if (request.type === "forfeit") await handleForfeit(request, user);
    else if (request.type === "autoMove") await handleAutoMove(request, user);
    else if (request.type === "autoNext") await handleAutoNext(request, user);
    else if (request.type === "autoNextStep") await handleAutoNextStep(request, user);
    else if (request.type === "endGame") await handleEndGame(request, user);
    else if (request.type === "confirm") await handleConfirm(request, user);
    else if (request.type === "skill") await handleSkill(request, user);
    else if (request.type === "invite") await handleInvite(request, user);
    else if (request.type === "answer") await handleAnswer(request, user);
    else if (request.type === "cancel") await handleCancel(request, user);
  } catch (error) {
    if (error instanceof RuleError) {
      reportError(request.userId, error.key, error.data);
    } else {
      console.error(`${MODULE_ID} | request failed`, request, error);
      reportError(request.userId, "TAVERN.Error.Unexpected");
    }
  }
}

/** Direct start: only the GM may seat people without asking them. Players send a challenge instead. */
async function handleStart(request, user) {
  if (!user.isGM) throw new RuleError("TAVERN.Invite.Error.UseChallenge");
  const gameDef = getGame(request.gameId);
  const seats = request.seats.map(seat => {
    const actor = resolveActor(seat.actorId);
    if (!actor) throw new RuleError("TAVERN.Error.UnknownActor");
    // Who plays a seat is decided here from ownership, not taken from the request.
    return {
      actorId: seat.actorId,
      name: nameFor(seat.actorId),
      userId: playerOwnerId(actor),
      auto: false, // NPCs move when the GM says so ("Next"), never by themselves
      aiLevel: resolveAiLevel(seat.aiLevel, actor),
      cheat: seat.cheat
    };
  });
  await startSession(gameDef, seats, request.options, user.id);
}

/** Create the game and its chat message. Returns the message. */
async function startSession(gameDef, seats, chosenOptions, startedBy, pot = null) {
  const diceSets = seats.map(() => fairDiceSet(gameDef.diceCount));
  const session = createSession(gameDef, {
    gameId: gameDef.id,
    seats,
    diceSets,
    options: applyOptionChoices(gameDef, getOptions(gameDef.id), chosenOptions),
    pot,
    // Dice set proficiency gives rerolls for this game; how many depends on the dice set check modifier.
    skills: initialSkills(seats.map(seat => {
      const actor = resolveActor(seat.actorId);
      return rerollsFor({ proficiency: diceProficiency(actor), bonus: diceSetBonus(actor) });
    }))
  }, createRoller(diceSets), { autoPlay: false });
  session.startedBy = startedBy; // the starter's client opens the game window
  return createSessionMessage(session);
}

// --- challenges --------------------------------------------------------------

async function handleInvite(request, user) {
  const gameDef = getGame(request.gameId);
  const scene = game.scenes.get(request.sceneId) ?? null;
  const sceneVisible = Boolean(scene && (scene.active || scene.testUserPermission(user, "LIMITED")));
  const facts = request.actorIds.map(ref => actorFacts(ref, sceneVisible ? scene : null));
  const seats = checkChallenge(gameDef, user, facts);
  const stake = normalizeStake({ gold: request.gold, items: request.items });
  const invite = createInvite({
    gameId: gameDef.id,
    options: applyOptionChoices(gameDef, getOptions(gameDef.id), request.options),
    seats,
    inviterUserId: user.id,
    inviterIsGM: user.isGM,
    bet: Boolean(request.bet),
    gold: stake.gold,
    inviterItems: withNames(resolveActor(seats[0].actorId), stake.items),
    // The GM already chose how each NPC plays ("New game" dialog); players can't choose that.
    styles: user.isGM && Array.isArray(request.styles)
      ? seats.map((seat, i) => (seat.userId === null && request.styles[i]
        ? { aiLevel: resolveAiLevel(request.styles[i].aiLevel, resolveActor(seat.actorId)), cheat: request.styles[i].cheat }
        : null))
      : null
  });
  // Early warning: the challenger must actually have what they bet.
  if (!user.isGM) checkStake(resolveActor(seats[0].actorId), invite.stakes[0]);
  const gmIds = game.users.filter(u => u.isGM).map(u => u.id);
  await ChatMessage.implementation.create({
    content: `<div class="tavern-dice-invite"></div>`,
    whisper: inviteRecipients(invite, gmIds),
    flags: { [MODULE_ID]: { invite } }
  });
}

async function handleAnswer(request, user) {
  const message = game.messages.get(request.messageId);
  const invite = getInvite(message);
  if (!invite) throw new RuleError("TAVERN.Invite.Error.NotPending");
  const actor = resolveActor(invite.seats[request.seat]?.actorId);
  const stake = normalizeStake({ gold: request.gold, items: request.items });
  const items = request.accept ? withNames(actor, stake.items) : [];
  const style = request.style ? { aiLevel: resolveAiLevel(request.style.aiLevel, actor), cheat: request.style.cheat } : null;
  let next = answerInvite(invite, {
    user: { id: user.id, isGM: user.isGM }, seat: request.seat, accept: request.accept, style, gold: stake.gold, items
  });
  // Early warning: whoever accepts must actually have the gold and the items.
  if (request.accept) checkStake(actor, next.stakes[request.seat]);

  if (isReadyToStart(next) && hasStakes(next)) {
    // All stakes are in: everyone now sees all of them and has to agree (or back out) first.
    await saveInvite(message, startConfirming(next));
    return;
  }
  if (isReadyToStart(next)) {
    await startFromInvite(message, next);
    return;
  }
  await saveInvite(message, next);
}

/** Yes or no to the stakes of everyone. When all said yes, the stakes are taken and the game starts. */
async function handleConfirm(request, user) {
  const message = game.messages.get(request.messageId);
  const invite = getInvite(message);
  if (!invite) throw new RuleError("TAVERN.Invite.Error.NotPending");
  const next = confirmStakes(invite, { user: { id: user.id, isGM: user.isGM }, seat: request.seat, agree: request.agree });
  if (isConfirmed(next)) await startFromInvite(message, next);
  else await saveInvite(message, next);
}

/** Take the stakes (if any) and start the game of an invitation everyone agreed to. */
async function startFromInvite(message, invite) {
  let pot = null;
  try {
    pot = hasStakes(invite) ? await collectStakes(invite.seats, invite.stakes) : null;
  } catch (error) {
    if (!(error instanceof RuleError)) throw error;
    // Someone no longer has what they bet: nobody pays, the challenge is closed with the reason.
    await saveInvite(message, failInvite(invite, { key: error.key, data: error.data }));
    return;
  }
  const gameMessage = await startSession(getGame(invite.gameId), seatsForGame(invite), invite.options, invite.inviterUserId, pot);
  await saveInvite(message, { ...invite, status: "started", gameMessageId: gameMessage?.id ?? null });
}

/** "X takes 100 gp and Sword" / "X gets back 50 gp" — the key depends on what there is, not on a language. */
function payoutEvent(settled, payout) {
  const kind = payout.gold > 0 && payout.items.length > 0 ? "GoldItems" : payout.gold > 0 ? "Gold" : "Items";
  return {
    key: `TAVERN.Bet.Event.${settled === "paid" ? "Paid" : "Refunded"}${kind}`,
    data: { player: payout.seat, gold: payout.gold, items: payout.items.join(", ") }
  };
}

/** Item stakes with their current names (for the cards), taken from the character itself. */
function withNames(actor, items) {
  return items.map(entry => ({ ...entry, name: actor?.items.get(entry.id)?.name ?? "?" }));
}

async function handleSkill(request, user) {
  const message = game.messages.get(request.messageId);
  const session = getSession(message);
  if (!session) throw new RuleError("TAVERN.Error.NoGame");
  const gameDef = getGame(session.gameId);
  const who = { id: user.id, isGM: user.isGM };
  const { seat, skill, slot, face } = request;
  checkSkillUse(session, gameDef, { user: who, seat, skill, slot, face });
  const actor = resolveActor(session.seats[seat].actorId);
  const whisper = [...new Set([user.id, ...gmIds()])];
  // The check the player rolled with dnd5e's dialog; a request without one (macro, API) is rolled here.
  const roll = rollFromRequest(request.roll) ?? (skill === "reroll" ? null : await rollSkillCheck(actor, skill, { fastForward: true }));

  if (skill === "reroll") {
    await rerollWithTumble(message, session, gameDef, seat, slot);
    return;
  }

  if (skill === "analyze") {
    const dc = game.settings.get(MODULE_ID, "analysisDC");
    const success = await postCheck(actor, roll, dc, game.i18n.format("TAVERN.Skill.AnalyzeFlavor", { dc }), whisper);
    await commit(message, applyAnalysis(session, { seat, success }));
    return;
  }

  await performCheat(message, session, gameDef, { seat, slot, face, who, whisper, roll });
}

/**
 * Cheating: Sleight of Hand against the sharpest eyes at the table. Success turns the die quietly;
 * failure is seen by everyone and punished as the world setting says. The GM's history notes
 * the attempt either way.
 */
async function performCheat(message, session, gameDef, { seat, slot, face, who, whisper, roll }) {
  const actor = resolveActor(session.seats[seat].actorId);
  const watchers = session.seats
    .filter((other, i) => i !== seat && !other.forfeited)
    .map(other => resolveActor(other.actorId));
  const dc = Math.max(10, ...watchers.map(passivePerception));
  const success = await postCheck(actor, roll, dc, game.i18n.format("TAVERN.Skill.CheatFlavor", { dc }), whisper);
  const penalty = game.settings.get(MODULE_ID, "cheatPenalty");
  let next = applyCheat(session, gameDef, { seat, slot, face, success, penalty, total: roll.total, dc });
  if (!success && penalty === "game") {
    next = forfeitSeat(next, gameDef, { user: who, seat }, createRoller(session.diceSets), { autoPlay: false });
  }
  await commit(message, next);
}

function gmIds() {
  return game.users.filter(u => u.isGM).map(u => u.id);
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Reroll one die with a skill: it tumbles for the roll animation, then lands. */
async function rerollWithTumble(message, session, gameDef, seat, slot) {
  await saveSession(message, { ...session, pendingAuto: { seat, action: { type: "__reroll", slot } } });
  await wait(game.settings.get(MODULE_ID, "rollAnimation"));
  const [face] = createRoller(session.diceSets)(seat, [slot]);
  await commit(message, applyReroll(session, gameDef, { seat, slot, face }));
}

/** Whisper a check roll to `whisper` with the DC's outcome. Returns true on success. */
async function postCheck(actor, roll, dc, flavor, whisper) {
  const success = roll.total >= dc;
  const outcome = game.i18n.localize(success ? "TAVERN.Skill.Success" : "TAVERN.Skill.Failure");
  await ChatMessage.implementation.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: `${flavor} — ${outcome}`,
    content: String(roll.total),
    rolls: [roll],
    whisper
  });
  return success;
}

/** The GM ends a running game: no winner, stakes go back. */
async function handleEndGame(request, user) {
  const message = game.messages.get(request.messageId);
  const session = getSession(message);
  if (!session) throw new RuleError("TAVERN.Error.NoGame");
  await commit(message, cancelSession(session, { id: user.id, isGM: user.isGM }));
}

/**
 * Save a new game state; if the game has just ended, settle the pot right away
 * (winner takes it, or everyone gets their stake back) and save that too.
 */
async function commit(message, session) {
  await saveSession(message, session);
  scheduleAutoNext(message, session);
  const pot = await settlePot(session);
  if (!pot) return;
  const settled = structuredClone(session);
  settled.pot = pot;
  const events = pot.payouts.map(payout => payoutEvent(pot.settled, payout));
  pushLog(settled, events);
  await saveSession(message, settled);
}

// ---------------------------------------------------------------------------
// NPCs that move by themselves: the GM ticked "auto" next to "Next" (session.autoNext).
// Each step waits the NPC pause, then goes through the request queue like any request,
// so players' requests and switching it off are never stuck behind a long chain.

const autoNextScheduled = new Set(); // message ids with a step already waiting

function npcToMove(session) {
  if (!session?.autoNext || session.status !== "active" || session.pendingAuto) return null;
  const seat = session.state.current;
  const info = session.seats[seat];
  return info && info.userId === null && !info.forfeited ? seat : null;
}

function scheduleAutoNext(message, session) {
  if (!isActiveGM() || npcToMove(session) === null || autoNextScheduled.has(message.id)) return;
  autoNextScheduled.add(message.id);
  setTimeout(() => {
    autoNextScheduled.delete(message.id);
    enqueue({ type: "autoNextStep", messageId: message.id, userId: game.user.id });
  }, game.settings.get(MODULE_ID, "autoMoveDelay"));
}

async function handleAutoNext(request, user) {
  if (!user.isGM) throw new RuleError("TAVERN.Error.OnlyGM");
  const message = game.messages.get(request.messageId);
  const session = getSession(message);
  if (!session) throw new RuleError("TAVERN.Error.NoGame");
  const next = { ...session, autoNext: Boolean(request.on) };
  await saveSession(message, next);
  scheduleAutoNext(message, next);
}

/** One move of an NPC by itself — if it is still its turn and "auto" is still on. */
async function handleAutoNextStep(request, user) {
  if (!user.isGM) return;
  const message = game.messages.get(request.messageId);
  const session = getSession(message);
  const seat = npcToMove(session);
  if (seat === null) return;
  await npcStep(message, session, seat, { id: user.id, isGM: true });
}

async function handleCancel(request, user) {
  const message = game.messages.get(request.messageId);
  const invite = getInvite(message);
  if (!invite) throw new RuleError("TAVERN.Invite.Error.NotPending");
  await saveInvite(message, cancelInvite(invite, { id: user.id, isGM: user.isGM }));
}

/**
 * Plain facts about a seat for checkChallenge (null if the character does not exist).
 * `ref` is a sidebar character or an unlinked token (core/actors.mjs).
 */
function actorFacts(ref, scene) {
  const actor = resolveActor(ref);
  if (!actor) return null;
  const token = resolveToken(ref);
  const ownerIds = game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")).map(u => u.id);
  const visibleOnScene = token
    ? Boolean(scene && token.parent?.id === scene.id && !token.hidden)
    : Boolean(scene?.tokens.some(t => t.actorId === actor.id && t.actorLink && !t.hidden));
  return {
    id: ref,
    name: nameFor(ref),
    ownerIds,
    playerOwnerId: ownerIds[0] ?? null,
    isPlayerCharacter: actor.hasPlayerOwner && actor.type === "character",
    visibleOnScene
  };
}

/**
 * The level an auto-play NPC plays at. "proficiency" (the default) follows the character's
 * dice set proficiency: none -> novice, proficient -> average, expertise -> expert.
 */
function resolveAiLevel(requested, actor) {
  if (AI_LEVELS.includes(requested)) return requested;
  return aiLevelFor(diceSetBonus(actor));
}

function playerOwnerId(actor) {
  return game.users.find(u => !u.isGM && actor.testUserPermission(u, "OWNER"))?.id ?? null;
}

async function handleAct(request, user) {
  const message = game.messages.get(request.messageId);
  const session = getSession(message);
  if (!session) throw new RuleError("TAVERN.Error.NoGame");

  const gameDef = getGame(session.gameId);
  // Apply first: this checks the move and rolls the dice. Then, if the move throws dice,
  // show it tumbling for a moment before the result appears — the same as an auto-move.
  const next = applySessionAction(session, gameDef, {
    user: { id: user.id, isGM: user.isGM },
    seat: request.seat,
    action: request.action,
    version: request.version
  }, createRoller(session.diceSets), { autoPlay: false });
  if (moveThrowsDice(gameDef, session, request.seat, request.action)) {
    await saveSession(message, { ...session, pendingAuto: { seat: request.seat, action: request.action } });
    await wait(game.settings.get(MODULE_ID, "rollAnimation"));
  }
  await commit(message, next);
}

/** Does this move throw dice? (Asks the game's ui.autoPreview; without it — assume yes.) */
function moveThrowsDice(gameDef, session, seat, action) {
  const preview = movePreview(gameDef, session.state, seat, action);
  if (!preview) return true;
  return preview.rollingSlots.length > 0 || preview.freshDice > 0;
}

/**
 * GM: "Next" for the NPC whose turn it is. It uses a skill if the game says it is worth it
 * (a dice set reroll; a cheat if its style allows and luck says so) — otherwise it makes its move
 * at its level, shown tumbling first.
 */
async function handleAutoMove(request, user) {
  if (!user.isGM) throw new RuleError("TAVERN.Error.OnlyGM");
  const message = game.messages.get(request.messageId);
  const session = getSession(message);
  if (!session) throw new RuleError("TAVERN.Error.NoGame");
  if (request.version !== session.version) throw new RuleError("TAVERN.Error.Stale");
  await npcStep(message, session, request.seat, { id: user.id, isGM: true });
}

/** The NPC at `seat` makes its move: a skill if the game says so, otherwise its move, tumbling first. */
async function npcStep(message, session, seat, who) {
  const gameDef = getGame(session.gameId);
  const announced = announceNpcMove(session, gameDef, { user: who, seat, version: session.version }); // checks it all

  const wish = npcSkillChoice(session, gameDef, seat);
  if (wish?.skill === "reroll") {
    await rerollWithTumble(message, session, gameDef, seat, wish.slot);
    return;
  }
  if (wish?.skill === "cheat") {
    const roll = await rollSkillCheck(resolveActor(session.seats[seat].actorId), "cheat", { fastForward: true });
    await performCheat(message, session, gameDef, { ...wish, seat, who, whisper: gmIds(), roll });
    return;
  }

  await saveSession(message, announced); // everyone sees which dice tumble
  if (moveThrowsDice(gameDef, session, seat, announced.pendingAuto.action)) await wait(game.settings.get(MODULE_ID, "rollAnimation"));
  const next = applySessionAction(announced, gameDef, {
    user: who, seat, action: announced.pendingAuto.action, version: announced.version
  }, createRoller(session.diceSets), { autoPlay: false });
  await commit(message, next);
}

async function handleForfeit(request, user) {
  const message = game.messages.get(request.messageId);
  const session = getSession(message);
  if (!session) throw new RuleError("TAVERN.Error.NoGame");
  const next = forfeitSeat(session, getGame(session.gameId), {
    user: { id: user.id, isGM: user.isGM },
    seat: request.seat
  }, createRoller(session.diceSets), { autoPlay: false });
  await commit(message, next);
}

function reportError(userId, key, data = {}) {
  if (userId === game.user.id) notify(key, data);
  else game.socket.emit(CHANNEL, { type: "error", userId, key, data });
}

function notify(key, data = {}) {
  ui.notifications.warn(game.i18n.format(key, data));
  Hooks.callAll(REQUEST_FAILED_HOOK, { key, data });
}
