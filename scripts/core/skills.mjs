/**
 * Character skills at the dice table. Pure: the GM's client rolls the checks (core/sockets.mjs)
 * and passes the results here.
 *
 *   reroll   — dice set proficiency: reroll one die of your current roll.
 *              Proficient: 1 per game, expertise: 2 per game.
 *   cheat    — Sleight of Hand against the best passive Perception at the table, once per game:
 *              success = set one die to the face you want (nobody is told);
 *              failure = caught in front of everyone, with a penalty (world setting):
 *                "message" only a message, "turn" lose this turn / this hand, "game" give up the game.
 *   analyze  — Intelligence + dice set proficiency against a DC, once per game:
 *              success = hints for the rest of the game (best dice highlighted).
 *
 * A game takes part through two optional functions:
 *   tweakableSlots(state, seat) -> dice skills may change now (on your own turn)
 *   setDieFace(state, seat, slot, face) -> { state, events }
 * and, for the "turn" penalty, penalize(state, seat) -> { state, events }.
 *
 * session.skills = [{ rerolls, cheatUsed, analyzed }]  analyzed: null (not tried) | true | false
 */
import { RuleError } from "./errors.mjs";
import { canControlSeat } from "./session.mjs";

export const CHEAT_PENALTIES = Object.freeze(["message", "turn", "game"]);

export function initialSkills(rerollsPerSeat) {
  return rerollsPerSeat.map(rerolls => ({ rerolls, cheatUsed: false, analyzed: null }));
}

/** Rerolls a character gets for a game from their dice set proficiency (0, 0.5, 1, 2). */
export function rerollsFor(proficiency) {
  if (proficiency >= 2) return 2;
  return proficiency > 0 ? 1 : 0;
}

export function skillsOf(session, seat) {
  return session.skills?.[seat] ?? { rerolls: 0, cheatUsed: true, analyzed: false };
}

/** Does this game let skills change dice? */
export function supportsDiceSkills(game) {
  return typeof game.tweakableSlots === "function" && typeof game.setDieFace === "function";
}

/**
 * Check that a skill may be used now. Throws a RuleError otherwise.
 * @param {{user, seat, skill: "reroll"|"cheat"|"analyze", slot?: number, face?: number}} request
 */
export function checkSkillUse(session, game, { user, seat, skill, slot, face }) {
  if (session.status !== "active") throw new RuleError("TAVERN.Error.GameOver");
  if (session.pendingAuto) throw new RuleError("TAVERN.Error.Stale");
  const seatInfo = session.seats[seat];
  if (!seatInfo || !canControlSeat(seatInfo, user)) throw new RuleError("TAVERN.Error.NotYourSeat");
  if (session.state.current !== seat) throw new RuleError("TAVERN.Error.NotYourTurn");
  const skills = skillsOf(session, seat);

  if (skill === "analyze") {
    if (skills.analyzed !== null) throw new RuleError("TAVERN.Skill.Error.Used");
    return;
  }
  if (!supportsDiceSkills(game) || !game.tweakableSlots(session.state, seat).includes(slot)) {
    throw new RuleError("TAVERN.Skill.Error.PickDie");
  }
  if (skill === "reroll" && skills.rerolls < 1) throw new RuleError("TAVERN.Skill.Error.NoRerolls");
  if (skill === "cheat") {
    if (skills.cheatUsed) throw new RuleError("TAVERN.Skill.Error.Used");
    if (!Number.isInteger(face) || face < 1 || face > 6) throw new RuleError("TAVERN.Skill.Error.PickDie");
  }
  if (skill !== "reroll" && skill !== "cheat") throw new RuleError("TAVERN.Error.ActionNotAllowed");
}

/** A die was rerolled with a dice set reroll. */
export function applyReroll(session, game, { seat, slot, face }) {
  const next = startStep(session);
  const before = currentFace(game, session.state, seat, slot);
  const { state, events } = game.setDieFace(next.state, seat, slot, face);
  next.state = state;
  next.skills[seat].rerolls -= 1;
  pushEvents(next, [{ key: "TAVERN.Skill.Event.Reroll", data: { player: seat, faces: [before, face] } }, ...events]);
  return next;
}

/**
 * Result of a cheating attempt.
 * Success: the die quietly becomes `face`. Failure: everyone sees it, and the penalty applies
 * ("game" is done by the caller: it is a forfeit, with the stake left in the pot).
 */
export function applyCheat(session, game, { seat, slot, face, success, penalty }) {
  const next = startStep(session);
  next.skills[seat].cheatUsed = true;
  if (success) {
    next.state = game.setDieFace(next.state, seat, slot, face).state;
    return next;
  }
  pushEvents(next, [{ key: "TAVERN.Skill.Event.Caught", data: { player: seat } }]);
  if (penalty === "turn" && typeof game.penalize === "function") {
    const { state, events } = game.penalize(next.state, seat);
    next.state = state;
    pushEvents(next, events);
  }
  return next;
}

/** Result of reading the game: hints from now on, or nothing. */
export function applyAnalysis(session, { seat, success }) {
  const next = startStep(session);
  next.skills[seat].analyzed = Boolean(success);
  pushEvents(next, [{ key: "TAVERN.Skill.Event.Analyze", data: { player: seat } }]);
  return next;
}

// ---------------------------------------------------------------------------

function startStep(session) {
  const next = structuredClone(session);
  next.skills = next.skills ?? next.seats.map(() => ({ rerolls: 0, cheatUsed: false, analyzed: null }));
  next.lastEvents = [];
  next.version += 1;
  return next;
}

function pushEvents(session, events) {
  session.log = [...session.log, ...events].slice(-30);
  session.lastEvents = [...(session.lastEvents ?? []), ...events].slice(-30);
}

function currentFace(game, state, seat, slot) {
  // Both built-in games keep faces in a place the game knows; ask it through the UI description.
  const die = game.ui?.seatDice?.(state, seat)?.find(d => d.slot === slot);
  return die?.face ?? null;
}
