/**
 * Weaker players for NPC auto-play. The expert is the advisor (advisor.mjs).
 *
 *   average ("amateur") — takes the most points every time and banks by a simple rule of thumb.
 *   novice              — often takes just one die, and banks on a whim.
 *
 * `random` is for decisions only (never for dice), so tests can make it predictable.
 */
import { findScoringOptions } from "./scoring.mjs";

/** @returns {{indices: number[], then: "roll"|"bank"}} */
export function averageMove({ faces, turnPoints, bankedScore, targetScore, rules, diceTotal }) {
  const best = findScoringOptions(faces, rules)[0]; // most points, then most dice
  const after = turnPoints + best.points;
  const diceLeft = diceAfter(diceTotal, faces.length, best.indices.length);
  const bank = bankedScore + after >= targetScore
    || (diceLeft !== 6 && (after >= 600 || (after >= 300 && diceLeft <= 3)));
  return { indices: best.indices, then: bank ? "bank" : "roll" };
}

export function noviceMove({ faces, turnPoints, bankedScore, targetScore, rules, diceTotal }, random) {
  const options = findScoringOptions(faces, rules);
  // Half the time the most points, otherwise a random scoring choice (often a single die).
  const pick = random() < 0.5 ? options[0] : options[Math.floor(random() * options.length)];
  const after = turnPoints + pick.points;
  const diceLeft = diceAfter(diceTotal, faces.length, pick.indices.length);
  const threshold = 150 + Math.floor(random() * 650); // gets nervous somewhere between 150 and 800
  const bank = bankedScore + after >= targetScore || (diceLeft !== 6 && after >= threshold);
  return { indices: pick.indices, then: bank ? "bank" : "roll" };
}

function diceAfter(diceTotal, rolled, kept) {
  const left = rolled - kept;
  return left === 0 ? 6 : left;
}
