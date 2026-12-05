/**
 * What the module reads from a dnd5e character. Kept in one place, with fallbacks,
 * because system data paths move between versions.
 *
 *   dice set ("dice")       actor.system.tools.dice.value      0 / 0.5 / 1 / 2 (none / half / proficient / expertise)
 *                           actor.system.tools.dice.total      modifier for a dice set check (ability + proficiency)
 *   Sleight of Hand ("slt") actor.system.skills.slt.total      modifier for the check
 *   Perception ("prc")      actor.system.skills.prc.passive    passive score
 */

/** Proficiency multiplier with a dice set: 0, 0.5, 1 or 2. */
export function diceProficiency(actor) {
  const value = Number(actor?.system?.tools?.dice?.value ?? 0);
  return Number.isFinite(value) ? value : 0;
}

/** Proficiency bonus of the character (+2 … +6). */
export function proficiencyBonus(actor) {
  return Number(actor?.system?.attributes?.prof ?? 0) || 0;
}

function abilityMod(actor, ability) {
  return Number(actor?.system?.abilities?.[ability]?.mod ?? 0) || 0;
}

/** Sleight of Hand check modifier. */
export function sleightOfHandBonus(actor) {
  const skill = actor?.system?.skills?.slt;
  if (Number.isFinite(Number(skill?.total))) return Number(skill.total);
  return abilityMod(actor, "dex") + Math.floor(proficiencyBonus(actor) * (Number(skill?.value) || 0));
}

/** Passive Perception. */
export function passivePerception(actor) {
  const passive = Number(actor?.system?.skills?.prc?.passive);
  if (Number.isFinite(passive)) return passive;
  return 10 + abilityMod(actor, "wis");
}

/**
 * Dice set check modifier: the ability chosen for the dice set on the sheet (Wisdom by the 2024 rules)
 * plus proficiency. A character proficient with dice but with a poor ability is still a poor player.
 */
export function diceSetBonus(actor) {
  const tool = actor?.system?.tools?.dice;
  if (Number.isFinite(Number(tool?.total))) return Number(tool.total);
  const ability = tool?.ability || globalThis.CONFIG?.DND5E?.tools?.dice?.ability || "wis";
  return abilityMod(actor, ability) + Math.floor(proficiencyBonus(actor) * diceProficiency(actor));
}

/** "Reading the game": Intelligence + dice set proficiency. */
export function analysisBonus(actor) {
  return abilityMod(actor, "int") + Math.floor(proficiencyBonus(actor) * diceProficiency(actor));
}
