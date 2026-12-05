/**
 * Move advisor ("analysis" hints and NPC autoplay).
 *
 * Idea: V(n, t) = expected points you end the turn with, if you have t points
 * on the table and n dice to roll, and you play the best possible way.
 *   V(n, t) = max( t                      — bank now,
 *                  E[ best choice after rolling n dice ] — keep rolling )
 * A zonk gives 0. Setting aside all dice ("hot dice") gives 6 fresh dice.
 *
 * Every choice adds at least 50 points, so V at t depends only on larger t.
 * That lets us fill the table in one pass from the top (CAP) down to 0.
 *
 * The table assumes fair dice and ignores the opponent's score: it is a
 * good hint, not a perfect strategy. Loaded dice are still scored correctly
 * for the current roll — only the "what happens next" estimate is approximate.
 */
import { DEFAULT_RULES } from "./rules.mjs";
import { findScoringOptions } from "./scoring.mjs";

const STEP = 50;
const CAP = 20000; // beyond this, banking is always assumed

const tableCache = new Map();

/**
 * Suggest a move for the current roll.
 * @param {object} params
 * @param {number[]} params.faces        current roll
 * @param {number} params.turnPoints     points already set aside this turn
 * @param {number} params.bankedScore    player's total score before this turn
 * @param {number} params.targetScore    score needed to win
 * @param {object} [params.rules]
 * @returns {{indices: number[], points: number, combos: object[], action: "roll"|"bank", expected: number} | null}
 *          null if the roll is a zonk
 */
export function advise({ faces, turnPoints, bankedScore, targetScore, rules = DEFAULT_RULES }) {
  const options = findScoringOptions(faces, rules);
  if (options.length === 0) return null;

  let best = null;
  for (const option of options) {
    const pointsAfter = turnPoints + option.points;
    const diceLeft = nextDiceCount(faces.length, option.indices.length);

    let expected;
    let action;
    if (bankedScore + pointsAfter >= targetScore) {
      // Banking wins the game — nothing beats that.
      expected = Infinity;
      action = "bank";
    } else {
      const rollValue = expectedTurnValue(diceLeft, pointsAfter, rules);
      expected = Math.max(pointsAfter, rollValue);
      action = rollValue > pointsAfter ? "roll" : "bank";
    }

    const isBetter = best === null
      || expected > best.expected
      || (expected === best.expected && option.points > best.points);
    if (isBetter) {
      best = { indices: option.indices, points: option.points, combos: option.combos, action, expected };
    }
  }
  return best;
}

/**
 * Expected final turn points if you roll `diceCount` dice now with `turnPoints` on the table
 * and then play optimally. (The value of rolling, not of banking.)
 */
export function expectedTurnValue(diceCount, turnPoints, rules = DEFAULT_RULES) {
  const table = getTable(rules);
  const index = Math.floor(turnPoints / STEP);
  if (index > table.maxIndex) return turnPoints; // past the cap: treat as bank
  return table.rollValue[diceCount][index];
}

/** Probability that rolling `diceCount` fair dice gives nothing scoring. */
export function zonkChance(diceCount, rules = DEFAULT_RULES) {
  return getTable(rules).zonkChance[diceCount];
}

// ---------------------------------------------------------------------------

function nextDiceCount(rolled, setAside) {
  const left = rolled - setAside;
  return left === 0 ? 6 : left; // hot dice
}

function getTable(rules) {
  const key = JSON.stringify(rules);
  if (!tableCache.has(key)) tableCache.set(key, buildTable(rules));
  return tableCache.get(key);
}

function buildTable(rules) {
  const maxIndex = CAP / STEP;

  // For each dice count: every distinct roll (as a multiset), its probability,
  // and the best points for each possible number of dice set aside.
  const outcomes = [null];
  const zonk = [null];
  for (let n = 1; n <= 6; n++) {
    const list = [];
    let zonkProbability = 0;
    for (const { faces, probability } of fairMultisets(n)) {
      const bestByCount = new Map(); // dice set aside -> best points
      for (const option of findScoringOptions(faces, rules)) {
        const used = option.indices.length;
        if ((bestByCount.get(used) ?? -1) < option.points) bestByCount.set(used, option.points);
      }
      if (bestByCount.size === 0) zonkProbability += probability;
      else list.push({ probability, choices: [...bestByCount].map(([used, points]) => ({ used, points })) });
    }
    outcomes.push(list);
    zonk.push(zonkProbability);
  }

  // value[n][i]     — V(n, t = i*STEP): best of banking or rolling
  // rollValue[n][i] — value of rolling now
  const value = [null];
  const rollValue = [null];
  for (let n = 1; n <= 6; n++) {
    value.push(new Float64Array(maxIndex + 1));
    rollValue.push(new Float64Array(maxIndex + 1));
  }
  const valueAt = (n, i) => (i > maxIndex ? i * STEP : value[n][i]);

  for (let i = maxIndex; i >= 0; i--) {
    for (let n = 1; n <= 6; n++) {
      let expected = 0;
      for (const outcome of outcomes[n]) {
        let bestChoice = 0;
        for (const choice of outcome.choices) {
          const nextIndex = i + Math.floor(choice.points / STEP);
          const v = valueAt(nextDiceCount(n, choice.used), nextIndex);
          if (v > bestChoice) bestChoice = v;
        }
        expected += outcome.probability * bestChoice;
      }
      rollValue[n][i] = expected;
      value[n][i] = Math.max(i * STEP, expected);
    }
  }

  return { maxIndex, rollValue, zonkChance: zonk };
}

/** All multisets of n fair dice with their probabilities. */
function* fairMultisets(n) {
  const factorial = k => (k <= 1 ? 1 : k * factorial(k - 1));
  const total = Math.pow(6, n);
  for (const faces of multisets(n, 1)) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const f of faces) counts[f] += 1;
    let arrangements = factorial(n);
    for (const c of counts) arrangements /= factorial(c);
    yield { faces, probability: arrangements / total };
  }
}

function* multisets(size, minFace) {
  if (size === 0) {
    yield [];
    return;
  }
  for (let face = minFace; face <= 6; face++) {
    for (const rest of multisets(size - 1, face)) yield [face, ...rest];
  }
}
