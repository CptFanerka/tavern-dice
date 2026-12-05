/**
 * Invitations ("challenges"). Pure logic, stored in a whispered chat message flag:
 * flags["tavern-dice"].invite.
 *
 * invite = {
 *   gameId, options,
 *   seats: [{ actorId, name, userId }],   seat 0 = the one who challenges
 *   answers: ["accepted" | "declined" | null, ...],
 *   styles: [{ aiLevel, cheat } | null, ...]  how an NPC plays on "Next" — chosen by the GM when accepting for it
 *   bet: false,                           a game for stakes: everyone confirms their own stake when accepting
 *   stakes: [{ gold, items: [{ id, qty, name }] } | null, ...]   what each seat puts in — each their own amount
 *   inviterUserId,
 *   confirms: [true | false | null, ...]  a game for stakes: once all stakes are in, everyone sees all of them
 *                                         and says yes or no (status "confirming") before anything is taken
 *   status: "pending" | "confirming" | "started" | "declined" | "cancelled" | "failed",
 *   failReason: null | { key, data },     why the game could not start (e.g. not enough gold any more)
 *   gameMessageId: null                   the game's chat message once it starts
 * }
 *
 * Who answers for a seat: the player who owns that character; for a character
 * without a player owner — the GM. A player's challenge: their own seat (0) is accepted at once,
 * with the stake they chose. A GM's challenge (with stakes): every seat answers, NPC seats by the GM.
 */
import { RuleError } from "./errors.mjs";

export function createInvite({ gameId, options, seats, inviterUserId, inviterIsGM = false, bet = false, gold = 0, inviterItems = [], styles = null }) {
  const challengerSits = !inviterIsGM; // a player always plays seat 0 of their own challenge
  const stakeGold = cleanGold(gold);
  return {
    gameId,
    options,
    seats: seats.map(seat => ({ actorId: seat.actorId, name: seat.name, userId: seat.userId ?? null })),
    answers: seats.map((_, i) => (i === 0 && challengerSits ? "accepted" : null)),
    styles: seats.map((_, i) => styles?.[i] ?? null),
    bet: Boolean(bet),
    stakes: seats.map((_, i) => (i === 0 && challengerSits && bet ? { gold: stakeGold, items: cleanItems(inviterItems) } : null)),
    inviterUserId,
    inviterIsGM,
    confirms: seats.map(() => null),
    status: "pending",
    failReason: null,
    gameMessageId: null
  };
}

function cleanGold(gold) {
  return Math.max(0, Math.min(1000000, Math.floor(Number(gold) || 0)));
}

/** Item stakes from a dialog: { id, qty, name } with sane values; names are for display only. */
function cleanItems(items) {
  const seen = new Set();
  const result = [];
  for (const entry of Array.isArray(items) ? items : []) {
    const qty = Math.floor(Number(entry?.qty) || 0);
    if (typeof entry?.id !== "string" || qty < 1 || seen.has(entry.id)) continue;
    seen.add(entry.id);
    result.push({ id: entry.id, qty, name: String(entry.name ?? "").slice(0, 100) });
  }
  return result;
}

/** Is this a game for stakes? (Then everyone confirms their stake when accepting.) */
export function hasStakes(invite) {
  return Boolean(invite.bet) || (invite.stakes ?? []).some(stake => stake && (stake.gold > 0 || stake.items?.length > 0));
}

/**
 * GM-side check of a challenge. Never trusts the client: the GM looks the characters
 * up itself and passes plain facts here.
 *
 * @param {object} game          registered game (for player count)
 * @param {{id: string, isGM: boolean}} user   who challenges
 * @param {Array<{id: string, name: string, playerOwnerId: string|null, ownerIds: string[],
 *                isPlayerCharacter: boolean, visibleOnScene: boolean}>} actors
 *        seat 0 = challenger's character, the rest = opponents (null for an unknown id)
 * @returns {{actorId, name, userId}[]}  seats for createInvite
 */
export function checkChallenge(game, user, actors) {
  if (actors.length < game.players.min || actors.length > game.players.max) {
    throw new RuleError("TAVERN.Error.PlayerCount", { min: game.players.min, max: game.players.max });
  }
  if (actors.some(actor => !actor)) throw new RuleError("TAVERN.Error.UnknownActor");
  if (new Set(actors.map(actor => actor.id)).size !== actors.length) throw new RuleError("TAVERN.Invite.Error.SameCharacter");

  const [own, ...opponents] = actors;
  if (!user.isGM && !own.ownerIds.includes(user.id)) throw new RuleError("TAVERN.Invite.Error.NotYourCharacter");
  for (const opponent of opponents) {
    // A player may only challenge other players' characters or someone standing on the scene in plain sight.
    if (!user.isGM && !opponent.isPlayerCharacter && !opponent.visibleOnScene) {
      throw new RuleError("TAVERN.Invite.Error.NotReachable", { name: opponent.name });
    }
  }
  return actors.map((actor, i) => ({
    actorId: actor.id,
    name: actor.name,
    // The challenger plays their own seat even if others co-own the character.
    userId: i === 0 && !user.isGM ? user.id : actor.playerOwnerId
  }));
}

/** Can this user answer for this seat? */
export function canAnswerSeat(invite, seat, user) {
  const seatInfo = invite.seats[seat];
  if (!seatInfo) return false;
  if (seat === 0 && !invite.inviterIsGM) return false; // the challenger's own seat is already in
  // A player answers for their own character only — the GM can't accept for them.
  if (seatInfo.userId !== null) return seatInfo.userId === user.id;
  return Boolean(user.isGM);
}

/** Seats this user still has to answer. */
export function seatsToAnswer(invite, user) {
  if (invite.status !== "pending") return [];
  return invite.seats.flatMap((_, i) => (invite.answers[i] === null && canAnswerSeat(invite, i, user) ? [i] : []));
}

/**
 * Accept or decline a seat. Returns a NEW invite.
 * One "no" declines the whole invite. When everyone said yes, status stays "pending"
 * and `isReadyToStart` becomes true — the GM then starts the game and marks it "started".
 */
export function answerInvite(invite, { user, seat, accept, style = null, gold = 0, items = [] }) {
  if (invite.status !== "pending") throw new RuleError("TAVERN.Invite.Error.NotPending");
  if (!canAnswerSeat(invite, seat, user)) throw new RuleError("TAVERN.Error.NotYourSeat");
  if (invite.answers[seat] !== null) throw new RuleError("TAVERN.Invite.Error.AlreadyAnswered");

  const next = structuredClone(invite);
  next.answers[seat] = accept ? "accepted" : "declined";
  // A play style only makes sense for a character the GM plays.
  next.styles = next.styles ?? next.seats.map(() => null);
  const chosen = style ?? next.styles[seat]; // the GM may have chosen it when sending the challenge
  next.styles[seat] = accept && chosen && user.isGM && invite.seats[seat].userId === null
    ? { aiLevel: chosen.aiLevel, cheat: chosen.cheat }
    : null;
  // In a game for stakes, accepting = putting in your own stake: any gold, any of your items.
  next.stakes = next.stakes ?? next.seats.map(() => null);
  next.stakes[seat] = accept && invite.bet ? { gold: cleanGold(gold), items: cleanItems(items) } : null;
  if (!accept) next.status = "declined";
  return next;
}

export function isReadyToStart(invite) {
  return invite.status === "pending" && invite.answers.every(answer => answer === "accepted");
}

// --- agreeing on the stakes ----------------------------------------------------

/** Everyone answered yes and it is a game for stakes: now everyone must agree to ALL stakes. */
export function startConfirming(invite) {
  return { ...structuredClone(invite), status: "confirming", confirms: invite.seats.map(() => null) };
}

/** Who agrees for a seat: the player of that character; for NPCs the GM. (Includes the challenger.) */
export function canConfirmSeat(invite, seat, user) {
  const seatInfo = invite.seats[seat];
  if (!seatInfo) return false;
  if (seatInfo.userId !== null) return seatInfo.userId === user.id;
  return Boolean(user.isGM);
}

export function seatsToConfirm(invite, user) {
  if (invite.status !== "confirming") return [];
  return invite.seats.flatMap((_, i) => ((invite.confirms?.[i] ?? null) === null && canConfirmSeat(invite, i, user) ? [i] : []));
}

/** Yes or no to the stakes. One "no" ends the challenge before anything is taken. */
export function confirmStakes(invite, { user, seat, agree }) {
  if (invite.status !== "confirming") throw new RuleError("TAVERN.Invite.Error.NotPending");
  if (!canConfirmSeat(invite, seat, user)) throw new RuleError("TAVERN.Error.NotYourSeat");
  if ((invite.confirms?.[seat] ?? null) !== null) throw new RuleError("TAVERN.Invite.Error.AlreadyAnswered");
  const next = structuredClone(invite);
  next.confirms[seat] = Boolean(agree);
  if (!agree) {
    next.status = "declined";
    next.failReason = { key: "TAVERN.Bet.DeclinedBy", data: { name: invite.seats[seat].name } };
  }
  return next;
}

export function isConfirmed(invite) {
  return invite.status === "confirming" && invite.confirms.every(answer => answer === true);
}

/** The challenger (or the GM) withdraws the invitation. */
export function cancelInvite(invite, user) {
  if (invite.status !== "pending" && invite.status !== "confirming") throw new RuleError("TAVERN.Invite.Error.NotPending");
  if (!user.isGM && user.id !== invite.inviterUserId) throw new RuleError("TAVERN.Error.NotYourSeat");
  return { ...structuredClone(invite), status: "cancelled" };
}

/** The challenge could not start (e.g. someone no longer has the gold): nobody pays anything. */
export function failInvite(invite, reason) {
  return { ...structuredClone(invite), status: "failed", failReason: reason };
}

/** Seats for the game session once everyone accepted. */
export function seatsForGame(invite) {
  return invite.seats.map((seat, i) => ({
    ...seat,
    auto: false,
    aiLevel: invite.styles?.[i]?.aiLevel ?? "expert",
    cheat: invite.styles?.[i]?.cheat ?? "never"
  }));
}

/** Users who should see the invitation: everyone who answers a seat, the challenger, and the GMs. */
export function inviteRecipients(invite, gmIds) {
  const ids = new Set([invite.inviterUserId, ...gmIds]);
  for (const seat of invite.seats) if (seat.userId) ids.add(seat.userId);
  return [...ids];
}
