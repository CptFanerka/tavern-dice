/**
 * Game session: everything about one running game, stored in a chat message flag.
 * Pure logic — no Foundry globals — so it is tested with plain Node.
 *
 * session = {
 *   gameId,
 *   seats: [{ actorId, name, userId, auto, aiLevel, cheat, forfeited }],
 *                                                userId null = an NPC, played by the GM: by hand, or one move
 *                                                at a time with "Next" (at aiLevel, cheating as `cheat` says).
 *                                                auto = plays by itself without the GM (pure core / API only)
 *   diceSets: [[die, ...], ...],                 dice of every seat (loaded dice end up here)
 *   state,                                       the game's own state
 *   log: [{ key, data, round }, ...],            events of the game, newest last; round = 1, 2, ...
 *   round,                                       current round (see advanceRound)
 *   lastEvents: [{ key, data }, ...],            events of the latest request only
 *   version,                                     +1 on every change; a request for an older version is rejected
 *   status: "active" | "finished" | "cancelled",
 *   winners: null | number[]
 * }
 *
 * Seat index = player index inside the game.
 */
import { RuleError } from "./errors.mjs";
import { emptyPot } from "./stakes.mjs";

// The whole game is kept for the history panel: a long game is a few hundred short events.
export const LOG_LIMIT = 500;

/** How well an NPC with auto-play plays: "novice" (amateurish), "average", "expert" (the advisor). */
export const AI_LEVELS = Object.freeze(["novice", "average", "expert"]);

/** Will an NPC cheat when the GM lets it move by itself ("Next")? Chance per opportunity, once per game. */
export const NPC_CHEAT_STYLES = Object.freeze({ never: 0, sometimes: 0.5, always: 1 });

function npcStyle(session, seat) {
  return { level: session.seats[seat]?.aiLevel ?? "expert" };
}
export const LAST_EVENTS_LIMIT = 30; // the window scrolls them, so a whole NPC turn fits
const AUTO_MOVE_LIMIT = 1000; // protects against a broken advise() looping forever

/**
 * @param {object} game      a registered game
 * @param {object} params    { gameId, seats, diceSets, options }
 * @param {Function} roll    roller built from diceSets (GM side)
 * @param {{autoPlay?: boolean}} [mode]  autoPlay false: NPC seats don't move here; the caller runs
 *        `autoStep` one move at a time (the GM does that, with a pause, so people can follow)
 */
export function createSession(game, { gameId, seats, diceSets, options, pot = null, skills = null }, roll, { autoPlay = true } = {}) {
  if (seats.length < game.players.min || seats.length > game.players.max) {
    throw new RuleError("TAVERN.Error.PlayerCount", { min: game.players.min, max: game.players.max });
  }
  const session = {
    gameId,
    seats: seats.map(seat => ({
      actorId: seat.actorId,
      name: seat.name,
      userId: seat.userId ?? null,
      auto: Boolean(seat.auto),
      aiLevel: AI_LEVELS.includes(seat.aiLevel) ? seat.aiLevel : "expert", // how well an NPC plays on "Next"
      cheat: seat.cheat in NPC_CHEAT_STYLES ? seat.cheat : "never",
      forfeited: false
    })),
    diceSets,
    state: game.createState({ playerCount: seats.length, options }),
    log: [],
    round: 1,
    lastEvents: [],   // what the latest request did (incl. NPC auto-moves) — shown as "Last move" in the window
    pendingAuto: null, // { seat, action }: the NPC move about to happen (shown while the NPC "thinks")
    pot: pot ?? emptyPot(seats.length), // stakes in the bank, see core/stakes.mjs
    skills: skills ?? seats.map(() => ({ rerolls: 0, cheatUsed: false, analyzed: null })), // see core/skills.mjs
    version: 0,
    status: "active",
    winners: null
  };
  if (autoPlay) runAutoSeats(session, game, roll);
  return session;
}

/** Can this user make moves for this seat? */
export function canControlSeat(seat, user) {
  // A player's seat is played only by that player — the GM can't move for them.
  if (seat.userId !== null) return seat.userId === user.id;
  // Characters without a player (NPCs) are played by the GM.
  return Boolean(user.isGM);
}

/** Who may give up for a seat. */
export function canForfeitSeat(seat, user) {
  // Giving up loses your stake, so only whoever plays the seat may do it.
  // (The GM ends a stuck game with "End game", which returns everyone's stakes.)
  return canControlSeat(seat, user);
}

/**
 * Apply a move requested by a user. Returns a NEW session.
 * @param {object} request  { user: {id, isGM}, seat, action, version }
 */
export function applySessionAction(session, game, request, roll, { autoPlay = true } = {}) {
  const { user, seat, action, version } = request;
  if (session.status !== "active") throw new RuleError("TAVERN.Error.GameOver");
  if (version !== session.version) throw new RuleError("TAVERN.Error.Stale");
  const seatInfo = session.seats[seat];
  if (!seatInfo) throw new RuleError("TAVERN.Error.NotYourSeat");
  if (!canControlSeat(seatInfo, user)) throw new RuleError("TAVERN.Error.NotYourSeat");

  const next = structuredClone(session);
  next.lastEvents = [];
  next.pendingAuto = null;
  applyMove(next, game, seat, action, roll);
  if (autoPlay) runAutoSeats(next, game, roll);
  next.version += 1;
  return next;
}

/**
 * A seat gives up. Allowed at any time, not only on your turn, so no version check.
 * The game decides how to go on without them (`game.forfeit`); a game without that
 * hook simply ends, and everyone who did not give up wins.
 * @param {object} request  { user: {id, isGM}, seat }
 */
export function forfeitSeat(session, game, { user, seat }, roll, { autoPlay = true } = {}) {
  if (session.status !== "active") throw new RuleError("TAVERN.Error.GameOver");
  const seatInfo = session.seats[seat];
  if (!seatInfo || !canForfeitSeat(seatInfo, user)) throw new RuleError("TAVERN.Error.NotYourSeat");
  if (seatInfo.forfeited) throw new RuleError("TAVERN.Error.AlreadyForfeited");

  const next = structuredClone(session);
  next.lastEvents = [];
  next.seats[seat].forfeited = true;
  pushLog(next, [{ key: "TAVERN.Event.Forfeit", data: { player: seat } }]);

  if (typeof game.forfeit === "function") {
    const before = next.state.current;
    const { state, events } = game.forfeit(next.state, seat);
    next.state = state;
    pushLog(next, events);
    advanceRound(next, game, before);
  }
  const result = typeof game.forfeit === "function"
    ? game.getResult(next.state)
    : { winners: next.seats.flatMap((s, i) => (s.forfeited ? [] : [i])) };

  if (result) {
    next.status = "finished";
    next.winners = result.winners;
    pushLog(next, result.winners.map(player => ({ key: "TAVERN.Event.Win", data: { player } })));
  } else if (autoPlay) {
    runAutoSeats(next, game, roll);
  }
  next.version += 1;
  return next;
}

/**
 * The GM ends the game early: no winner, everyone gets their stake back (done by the bank).
 * Returns a NEW session.
 */
export function cancelSession(session, user) {
  if (!user.isGM) throw new RuleError("TAVERN.Error.OnlyGM");
  if (session.status !== "active") throw new RuleError("TAVERN.Error.GameOver");
  const next = structuredClone(session);
  next.status = "cancelled";
  next.winners = null;
  next.pendingAuto = null;
  next.lastEvents = [];
  pushLog(next, [{ key: "TAVERN.Event.Cancelled" }]);
  next.version += 1;
  return next;
}

/** Is an NPC with auto-play about to move? (The window shows "... is moving" then.) */
export function autoSeatToMove(session) {
  if (session.status !== "active") return null;
  const seat = session.state.current;
  return session.seats[seat]?.auto ? seat : null;
}

/**
 * The GM pressed "Next" for an NPC: its move at its own level, announced first (tumbling dice).
 * Returns a NEW session with `pendingAuto` (same version).
 */
export function announceNpcMove(session, game, { user, seat, version }) {
  if (!user.isGM) throw new RuleError("TAVERN.Error.OnlyGM");
  if (session.status !== "active") throw new RuleError("TAVERN.Error.GameOver");
  if (version !== session.version) throw new RuleError("TAVERN.Error.Stale");
  const seatInfo = session.seats[seat];
  if (!seatInfo || seatInfo.userId !== null) throw new RuleError("TAVERN.Error.NotYourSeat");
  if (session.state.current !== seat) throw new RuleError("TAVERN.Error.NotYourTurn");
  const action = game.advise(session.state, seat, npcStyle(session, seat));
  if (!action) throw new RuleError("TAVERN.Error.ActionNotAllowed");
  return { ...structuredClone(session), pendingAuto: { seat, action } };
}

/**
 * Decide the NPC's next move and put it in the session before making it, so every window
 * can show which dice are about to be thrown while the NPC "thinks". Returns a NEW session
 * (same version: nothing happened in the game yet), or null if it is not an NPC's turn.
 */
export function announceAutoMove(session, game) {
  const seat = autoSeatToMove(session);
  if (seat === null) return null;
  const action = game.advise(session.state, seat, npcStyle(session, seat));
  if (!action) throw new Error(`Game "${session.gameId}" gave no move for auto seat ${seat}`);
  return { ...structuredClone(session), pendingAuto: { seat, action } };
}

/**
 * What a move will throw, for the tumbling dice: the game's ui.autoPreview, plus the core's own
 * "__reroll" (one die rerolled with a skill). { chosen, rollingSlots, freshDice } or null.
 */
export function movePreview(game, state, seat, action) {
  if (action?.type === "__reroll") return { chosen: [], rollingSlots: [action.slot], freshDice: 0 };
  return game?.ui?.autoPreview?.(state, seat, action) ?? null;
}

/**
 * One move of the NPC whose turn it is. Returns a NEW session, or null if it is not an NPC's turn.
 * Its events are added to `lastEvents` (not replacing them), so the "Last move" panel
 * builds up while the NPC plays.
 */
export function autoStep(session, game, roll) {
  const seat = autoSeatToMove(session);
  if (seat === null) return null;
  // Use the move announced during the pause, so what tumbled is exactly what gets rolled.
  const announced = session.pendingAuto?.seat === seat ? session.pendingAuto.action : null;
  const action = announced ?? game.advise(session.state, seat, npcStyle(session, seat));
  if (!action) throw new Error(`Game "${session.gameId}" gave no move for auto seat ${seat}`);
  const next = structuredClone(session);
  next.pendingAuto = null;
  applyMove(next, game, seat, action, roll);
  next.version += 1;
  return next;
}

/** Let NPC seats with auto-play make their moves until a human has to act or the game ends. */
export function runAutoSeats(session, game, roll) {
  for (let moves = 0; moves < AUTO_MOVE_LIMIT; moves++) {
    if (session.status !== "active") return;
    const seat = session.state.current;
    if (!session.seats[seat]?.auto) return;
    const action = game.advise(session.state, seat, npcStyle(session, seat));
    if (!action) throw new Error(`Game "${session.gameId}" gave no move for auto seat ${seat}`);
    applyMove(session, game, seat, action, roll);
  }
  throw new Error(`Auto-play did not stop after ${AUTO_MOVE_LIMIT} moves`);
}

function applyMove(session, game, seat, action, roll) {
  const before = session.state.current;
  const { state, events } = game.applyAction(session.state, seat, action, roll);
  session.state = state;
  pushLog(session, events);
  afterStateChange(session, game, before);
}

/** The game state changed (a move, a skill, a penalty): has the game ended, has a new round begun? */
export function afterStateChange(session, game, currentBefore) {
  const result = game.getResult(session.state);
  if (result) {
    session.status = "finished";
    session.winners = result.winners;
  }
  advanceRound(session, game, currentBefore);
}

/**
 * Rounds for the history panel. A game may say which round it is (`game.round(state)`, e.g. poker
 * counts its own rounds); otherwise a new round starts when the turn goes back to an earlier seat
 * (everyone has had a turn).
 */
function advanceRound(session, game, currentBefore) {
  const own = typeof game.round === "function" ? game.round(session.state) : null;
  if (Number.isInteger(own)) {
    session.round = own;
    return;
  }
  if (session.status === "active" && session.state.current < currentBefore) session.round = (session.round ?? 1) + 1;
}

/** Add events to the history (tagged with the current round) and to "what just happened". */
export function pushLog(session, events) {
  const round = session.round ?? 1;
  const tagged = events.map(event => ({ ...event, round }));
  session.log = [...(session.log ?? []), ...tagged].slice(-LOG_LIMIT);
  session.lastEvents = [...(session.lastEvents ?? []), ...tagged].slice(-LAST_EVENTS_LIMIT);
}
