/**
 * Dice definitions and weighted rolling.
 *
 * A die definition is plain data (stored in an item flag for loaded dice):
 *   { faces: [1, 2, 3, 4, 5, 6], weights: [1, 1, 1, 1, 1, 1] }
 * `faces[i]` is the value shown on side i (JOKER = 0 for a devil's head),
 * `weights[i]` is how likely that side is relative to the others.
 */
import { JOKER } from "./constants.mjs";

export const FAIR_DIE = Object.freeze({
  faces: Object.freeze([1, 2, 3, 4, 5, 6]),
  weights: Object.freeze([1, 1, 1, 1, 1, 1])
});

/**
 * Check a die definition and return a clean copy. Throws on bad data,
 * so a broken item flag is reported instead of silently rolling garbage.
 */
export function validateDie(definition) {
  const faces = definition?.faces;
  const weights = definition?.weights;
  if (!Array.isArray(faces) || faces.length !== 6) throw new Error("Die must have exactly 6 faces");
  if (!Array.isArray(weights) || weights.length !== 6) throw new Error("Die must have exactly 6 weights");
  for (const face of faces) {
    if (!Number.isInteger(face) || face < JOKER || face > 6) throw new Error(`Invalid face value: ${face}`);
  }
  for (const weight of weights) {
    if (typeof weight !== "number" || weight < 0) throw new Error(`Invalid weight: ${weight}`);
  }
  if (weights.every(w => w === 0)) throw new Error("At least one weight must be positive");
  return { faces: [...faces], weights: [...weights] };
}

/**
 * Roll one die.
 * @param {{faces: number[], weights: number[]}} die
 * @param {() => number} random  uniform [0, 1); defaults to Foundry's RNG when available
 */
export function rollDie(die, random = defaultRandom) {
  const totalWeight = die.weights.reduce((sum, w) => sum + w, 0);
  let point = random() * totalWeight;
  for (let side = 0; side < die.faces.length; side++) {
    point -= die.weights[side];
    if (point < 0) return die.faces[side];
  }
  // Floating point edge case: return the last side with a positive weight.
  for (let side = die.faces.length - 1; side >= 0; side--) {
    if (die.weights[side] > 0) return die.faces[side];
  }
  throw new Error("Die has no positive weights");
}

/** Roll several dice, each with its own definition. */
export function rollDice(dice, random = defaultRandom) {
  return dice.map(die => rollDie(die, random));
}

/**
 * Build the roll function that games receive.
 *
 * Every player has a fixed set of dice "slots" (slot 0..N-1). A slot keeps the same
 * physical die for the whole game, so a loaded die stays loaded after a reroll.
 *
 * @param {Array<Array<{faces:number[], weights:number[]}>>} diceSets  diceSets[player][slot]
 * @param {() => number} random
 * @returns {(player: number, slots: number[]) => number[]}  faces in the order of `slots`
 */
export function createRoller(diceSets, random = defaultRandom) {
  return (player, slots) => slots.map(slot => {
    const die = diceSets[player]?.[slot];
    if (!die) throw new Error(`No die in slot ${slot} for player ${player}`);
    return rollDie(die, random);
  });
}

/** A dice set of `count` fair dice. */
export function fairDiceSet(count) {
  return Array.from({ length: count }, () => FAIR_DIE);
}

function defaultRandom() {
  const foundryRandom = globalThis.CONFIG?.Dice?.randomUniform;
  return typeof foundryRandom === "function" ? foundryRandom() : Math.random();
}
