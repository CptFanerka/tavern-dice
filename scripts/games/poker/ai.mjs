/**
 * Weaker players for NPC auto-play in dice poker. The expert is the exact advisor (advisor.mjs).
 *
 *   average ("amateur") — stands on a straight or better, keeps pairs/sets, chases an open straight.
 *   novice              — often stands on anything, otherwise rerolls whatever is not paired.
 *
 * Each returns the slots to reroll ([] = stand). `random` is for decisions only, never for dice.
 */
import { evaluateHand, HAND_TYPES } from "./hands.mjs";

const STRAIGHT_LOW = HAND_TYPES.indexOf("straightLow");

export function averageReroll(faces) {
  if (evaluateHand(faces).rank >= STRAIGHT_LOW) return [];
  const counts = countFaces(faces);
  const unpaired = faces.flatMap((face, slot) => (counts[face] >= 2 ? [] : [slot]));
  if (unpaired.length < faces.length) return unpaired; // keep every pair / set
  // No pairs: four different values of one straight -> reroll the odd one.
  for (const run of [[1, 2, 3, 4, 5], [2, 3, 4, 5, 6]]) {
    const odd = faces.flatMap((face, slot) => (run.includes(face) ? [] : [slot]));
    if (odd.length === 1) return odd;
  }
  // Nothing: keep the highest die, reroll the rest.
  const highest = faces.indexOf(Math.max(...faces));
  return faces.flatMap((_, slot) => (slot === highest ? [] : [slot]));
}

export function noviceReroll(faces, random) {
  if (random() < 0.35) return []; // "looks good enough"
  const counts = countFaces(faces);
  const unpaired = faces.flatMap((face, slot) => (counts[face] >= 2 ? [] : [slot]));
  if (unpaired.length < faces.length) return unpaired;
  return faces.flatMap((_, slot) => (random() < 0.6 ? [slot] : []));
}

function countFaces(faces) {
  const counts = {};
  for (const face of faces) counts[face] = (counts[face] ?? 0) + 1;
  return counts;
}
