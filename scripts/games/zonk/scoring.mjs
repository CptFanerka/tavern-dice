/**
 * Pure scoring logic. No Foundry globals here, so it runs in Node tests as is.
 *
 * Faces are integers 1–6, or JOKER (0) for a joker face.
 * A selection is valid only if EVERY die in it is part of a scoring combination.
 */
import { JOKER } from "../../core/constants.mjs";
import { DEFAULT_RULES } from "./rules.mjs";

/**
 * Every combination in `combos` also carries its own `points` and `faces` (for the UI).
 * Combination types:
 *   { type: "single", face }
 *   { type: "kind", face, count }        three or more of a kind
 *   { type: "straightLow" }              1-2-3-4-5
 *   { type: "straightHigh" }             2-3-4-5-6
 *   { type: "straightFull" }             1-2-3-4-5-6
 */

/**
 * Score a set of dice the player wants to set aside.
 * @param {number[]} faces
 * @param {object} rules
 * @returns {{points: number, combos: object[]} | null}  null if some die does not score
 */
export function scoreSelection(faces, rules = DEFAULT_RULES) {
  if (faces.length === 0) return null;

  const counts = [0, 0, 0, 0, 0, 0, 0]; // index = face value, index 0 unused
  let jokers = 0;
  for (const face of faces) {
    if (face === JOKER) jokers += 1;
    else counts[face] += 1;
  }

  const memo = new Map();
  let best = null;
  for (const assignment of jokerAssignments(jokers)) {
    const withJokers = counts.slice();
    for (const face of assignment) withJokers[face] += 1;
    const result = bestFromCounts(withJokers, rules, memo);
    if (result && (best === null || result.points > best.points)) best = result;
  }
  return best;
}

/**
 * All valid ways to set dice aside from a roll.
 * @param {number[]} faces  the current roll
 * @returns {{indices: number[], points: number, combos: object[]}[]}  sorted by points, highest first
 */
export function findScoringOptions(faces, rules = DEFAULT_RULES) {
  const options = [];
  const subsetCount = 1 << faces.length;
  for (let mask = 1; mask < subsetCount; mask++) {
    const indices = [];
    for (let i = 0; i < faces.length; i++) {
      if (mask & (1 << i)) indices.push(i);
    }
    const result = scoreSelection(indices.map(i => faces[i]), rules);
    if (result) options.push({ indices, points: result.points, combos: result.combos });
  }
  options.sort((a, b) => b.points - a.points || b.indices.length - a.indices.length);
  return options;
}

/** True if nothing in the roll scores — the turn is lost. */
export function isZonk(faces, rules = DEFAULT_RULES) {
  return findScoringOptions(faces, rules).length === 0;
}

/**
 * Indices of dice that take part in at least one valid selection.
 * Used to highlight clickable dice in the UI.
 */
export function scoringDiceIndices(faces, rules = DEFAULT_RULES) {
  const used = new Set();
  for (const option of findScoringOptions(faces, rules)) {
    for (const i of option.indices) used.add(i);
  }
  return [...used].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------

/**
 * Best way to use ALL dice described by `counts`, or null if impossible.
 * Tries every combination that can consume dice and keeps the highest total.
 */
function bestFromCounts(counts, rules, memo) {
  const key = counts.join(",");
  if (memo.has(key)) return memo.get(key);

  const total = counts.reduce((sum, c) => sum + c, 0);
  if (total === 0) return { points: 0, combos: [] };

  let best = null;
  const consider = (nextCounts, points, combo) => {
    const rest = bestFromCounts(nextCounts, rules, memo);
    if (rest === null) return;
    const sum = points + rest.points;
    if (best === null || sum > best.points) {
      best = { points: sum, combos: [{ ...combo, points, faces: comboFaces(combo) }, ...rest.combos] };
    }
  };

  // Straights
  if (hasRun(counts, 1, 6)) consider(takeRun(counts, 1, 6), rules.straightFull, { type: "straightFull" });
  if (hasRun(counts, 1, 5)) consider(takeRun(counts, 1, 5), rules.straightLow, { type: "straightLow" });
  if (hasRun(counts, 2, 6)) consider(takeRun(counts, 2, 6), rules.straightHigh, { type: "straightHigh" });

  // Three or more of a kind
  for (let face = 1; face <= 6; face++) {
    for (let count = 3; count <= counts[face]; count++) {
      const points = rules.threeOfKind[face] * Math.pow(rules.extraDieMultiplier, count - 3);
      const next = counts.slice();
      next[face] -= count;
      consider(next, points, { type: "kind", face, count });
    }
  }

  // Single dice
  for (const [faceKey, points] of Object.entries(rules.single)) {
    const face = Number(faceKey);
    if (counts[face] > 0) {
      const next = counts.slice();
      next[face] -= 1;
      consider(next, points, { type: "single", face });
    }
  }

  memo.set(key, best);
  return best;
}

/** The dice of a combination, e.g. three 2s -> [2, 2, 2]. (A joker shows the value it stood for.) */
function comboFaces(combo) {
  if (combo.type === "single") return [combo.face];
  if (combo.type === "kind") return Array(combo.count).fill(combo.face);
  if (combo.type === "straightFull") return [1, 2, 3, 4, 5, 6];
  if (combo.type === "straightLow") return [1, 2, 3, 4, 5];
  return [2, 3, 4, 5, 6];
}

function hasRun(counts, from, to) {
  for (let face = from; face <= to; face++) {
    if (counts[face] < 1) return false;
  }
  return true;
}

function takeRun(counts, from, to) {
  const next = counts.slice();
  for (let face = from; face <= to; face++) next[face] -= 1;
  return next;
}

/** Every multiset of faces 1–6 of the given size (order does not matter). */
function* jokerAssignments(size, minFace = 1) {
  if (size === 0) {
    yield [];
    return;
  }
  for (let face = minFace; face <= 6; face++) {
    for (const rest of jokerAssignments(size - 1, face)) yield [face, ...rest];
  }
}
