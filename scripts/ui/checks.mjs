/**
 * Skill checks through the dnd5e roll pipeline, rolled by whoever uses the skill.
 *
 * dnd5e's own roll dialog gives advantage / disadvantage and a situational bonus field (a Bardic
 * Inspiration die, a Guidance d4 typed by hand). Everything the system applies by itself is counted
 * too: effects on the character (bonuses to checks, advantage flags), Reliable Talent, Halfling Lucky,
 * exhaustion, conditions — whatever the system automates.
 *
 * The roll is not posted here: it goes to the GM, who compares it with the DC (the player doesn't know
 * the DC of a cheat) and whispers the result. If the system's roll API is missing or fails, a plain
 * d20 + modifier is rolled instead.
 */
import { analysisBonus, sleightOfHandBonus } from "../core/dnd5e.mjs";

const CHECKS = {
  // Cheating: Sleight of Hand.
  cheat: { roll: (actor, dialog, message) => actor.rollSkill({ skill: "slt" }, dialog, message), fallback: sleightOfHandBonus },
  // Reading the game: Intelligence with the dice set (a plain Intelligence check without one).
  analyze: {
    roll: (actor, dialog, message) => (actor.system?.tools?.dice
      ? actor.rollToolCheck({ tool: "dice", ability: "int" }, dialog, message)
      : actor.rollAbilityCheck({ ability: "int" }, dialog, message)),
    fallback: analysisBonus
  }
};

/**
 * Roll a check for a character. Returns the evaluated roll, or null if the dialog was closed.
 * @param {Actor} actor
 * @param {"cheat"|"analyze"} kind
 * @param {{fastForward?: boolean}} [options]  fastForward: no dialog (an NPC moving on "Next")
 */
export async function rollSkillCheck(actor, kind, { fastForward = false } = {}) {
  const check = CHECKS[kind];
  try {
    const result = await check.roll(actor, { configure: !fastForward }, { create: false });
    return (Array.isArray(result) ? result[0] : result) ?? null;
  } catch (error) {
    console.warn("tavern-dice | dnd5e roll failed, rolling d20 + modifier instead", error);
    return new Roll("1d20 + @bonus", { bonus: check.fallback(actor) }).evaluate();
  }
}

/** A roll sent by a client, back as a Roll (null if it is not one). */
export function rollFromRequest(data) {
  if (!data || typeof data !== "object") return null;
  try {
    const roll = Roll.fromData(data);
    return Number.isFinite(roll.total) ? roll : null;
  } catch {
    return null;
  }
}
