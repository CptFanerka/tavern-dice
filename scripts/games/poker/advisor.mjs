/**
 * Reroll advisor for dice poker.
 *
 * Five dice, one reroll: there are only 32 ways to choose which dice to keep,
 * and at most 6^5 = 7776 outcomes for the rerolled ones. So we simply try
 * every choice against every outcome and pick the one most likely to beat
 * the strongest opponent hand on the table (a tie counts as half a win).
 *
 * Assumes fair dice for the reroll; opponents' hands are taken as they are now.
 */
import { evaluateHand, compareHands } from "./hands.mjs";

/**
 * @param {number[]} faces             my five dice
 * @param {number[][]} opponentFaces   dice of every opponent
 * @returns {{slots: number[], winChance: number}}  slots = dice to reroll
 */
export function adviseReroll(faces, opponentFaces) {
  const opponentHands = opponentFaces.map(evaluateHand);
  const strongest = opponentHands.reduce((best, h) => (best === null || compareHands(h, best) > 0 ? h : best), null);

  let best = null;
  for (let mask = 0; mask < 1 << faces.length; mask++) {
    const slots = [];
    for (let i = 0; i < faces.length; i++) if (mask & (1 << i)) slots.push(i);

    const { winChance, averageRank } = evaluateChoice(faces, slots, strongest);
    const isBetter = best === null
      || winChance > best.winChance + 1e-12
      || (Math.abs(winChance - best.winChance) <= 1e-12 && averageRank > best.averageRank + 1e-12)
      || (Math.abs(winChance - best.winChance) <= 1e-12 && Math.abs(averageRank - best.averageRank) <= 1e-12
          && slots.length < best.slots.length);
    if (isBetter) best = { slots, winChance, averageRank };
  }
  return { slots: best.slots, winChance: best.winChance };
}

function evaluateChoice(faces, slots, opponentHand) {
  const outcomes = Math.pow(6, slots.length);
  let score = 0;
  let rankSum = 0;
  const trial = [...faces];
  for (let n = 0; n < outcomes; n++) {
    let rest = n;
    for (const slot of slots) {
      trial[slot] = (rest % 6) + 1;
      rest = Math.floor(rest / 6);
    }
    const hand = evaluateHand(trial);
    rankSum += hand.rank;
    if (opponentHand === null) score += 1;
    else {
      const result = compareHands(hand, opponentHand);
      score += result > 0 ? 1 : result === 0 ? 0.5 : 0;
    }
  }
  return { winChance: score / outcomes, averageRank: rankSum / outcomes };
}
