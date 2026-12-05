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
import { canControlSeat, pushLog, afterStateChange, NPC_CHEAT_STYLES } from "./session.mjs";

export const CHEAT_PENALTIES = Object.freeze(["message", "turn", "game"]);

export function initialSkills(rerollsPerSeat) {
  return rerollsPerSeat.map(rerolls => ({ rerolls, cheatUsed: false, analyzed: null }));
}

/**
 * How good a character is at dice: their dice set check modifier. Proficiency alone is not enough —
 * the ability behind the check counts too.
 */
export const SKILL_STEPS = { amateur: 3, master: 6 };

/** Rerolls for a game: only with dice set proficiency, and as many as the check modifier allows. */
export function rerollsFor({ proficiency, bonus }) {
  if (!(proficiency > 0)) return 0;
  if (bonus >= SKILL_STEPS.master) return 2;
  return bonus >= SKILL_STEPS.amateur ? 1 : 0;
}

/** AI level "by skill": from the dice set check modifier. */
export function aiLevelFor(bonus) {
  if (bonus >= SKILL_STEPS.master) return "expert";
  return bonus >= SKILL_STEPS.amateur ? "average" : "novice";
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
export function applyCheat(session, game, { seat, slot, face, success, penalty, total = null, dc = null }) {
  const next = startStep(session);
  next.skills[seat].cheatUsed = true;
  // For the GM only: who tried, which die, and how the check went — also when nobody noticed.
  const before = currentFace(game, next.state, seat, slot);
  pushEvents(next, [{
    key: success ? "TAVERN.Skill.Event.CheatSecret" : "TAVERN.Skill.Event.CheatSecretFailed",
    data: { player: seat, faces: before === null ? [face] : [before, face], total, dc },
    gmOnly: true
  }]);
  if (success) {
    next.state = game.setDieFace(next.state, seat, slot, face).state;
    return next;
  }
  pushEvents(next, [{ key: "TAVERN.Skill.Event.Caught", data: { player: seat } }]);
  if (penalty === "turn" && typeof game.penalize === "function") {
    const before = next.state.current;
    const { state, events } = game.penalize(next.state, seat);
    next.state = state;
    pushEvents(next, events);
    afterStateChange(next, game, before); // losing the hand can end the round, or the game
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

/**
 * The skill an NPC uses when the GM presses "Next", or null. The game lists what it would like
 * (`npcSkill`), best first; the NPC takes the first one it still has. A cheat also needs the NPC's
 * cheating style (chosen by the GM when the game starts) and a bit of luck.
 */
export function npcSkillChoice(session, game, seat, random = Math.random) {
  const wishes = [game.npcSkill?.(session.state, seat) ?? []].flat();
  const skills = skillsOf(session, seat);
  for (const wish of wishes) {
    if (wish.skill === "reroll" && skills.rerolls > 0) return wish;
    if (wish.skill === "cheat" && !skills.cheatUsed && supportsDiceSkills(game)) {
      const chance = NPC_CHEAT_STYLES[session.seats[seat]?.cheat] ?? 0;
      if (random() < chance) return wish;
    }
  }
  return null;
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
  pushLog(session, events);
}

function currentFace(game, state, seat, slot) {
  // Both built-in games keep faces in a place the game knows; ask it through the UI description.
  const die = game.ui?.seatDice?.(state, seat)?.find(d => d.slot === slot);
  return die?.face ?? null;
}
