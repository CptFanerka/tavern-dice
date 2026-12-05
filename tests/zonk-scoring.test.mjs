// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { JOKER } from "../scripts/core/constants.mjs";
import { scoreSelection, findScoringOptions, isZonk, scoringDiceIndices } from "../scripts/games/zonk/scoring.mjs";
import { rollDie, validateDie, FAIR_DIE } from "../scripts/core/dice.mjs";
import { advise, zonkChance, expectedTurnValue } from "../scripts/games/zonk/advisor.mjs";

const points = faces => scoreSelection(faces)?.points ?? null;

test("singles", () => {
  assert.equal(points([1]), 100);
  assert.equal(points([5]), 50);
  assert.equal(points([1, 5]), 150);
  assert.equal(points([2]), null);
  assert.equal(points([1, 2]), null, "a non-scoring die makes the selection invalid");
});

test("three or more of a kind (KCD doubling)", () => {
  assert.equal(points([1, 1, 1]), 1000);
  assert.equal(points([2, 2, 2]), 200);
  assert.equal(points([6, 6, 6]), 600);
  assert.equal(points([2, 2, 2, 2]), 400);
  assert.equal(points([2, 2, 2, 2, 2]), 800);
  assert.equal(points([2, 2, 2, 2, 2, 2]), 1600);
  assert.equal(points([1, 1, 1, 1]), 2000, "four 1s beat three 1s + single 1");
  assert.equal(points([2, 2, 2, 1, 5]), 350);
});

test("straights", () => {
  assert.equal(points([1, 2, 3, 4, 5]), 500);
  assert.equal(points([2, 3, 4, 5, 6]), 750);
  assert.equal(points([1, 2, 3, 4, 5, 6]), 1500);
  assert.equal(points([1, 2, 3, 4, 5, 5]), 550);
  assert.equal(points([1, 1, 2, 3, 4, 5]), 600);
});

test("joker counts as any value", () => {
  assert.equal(points([JOKER]), 100, "joker alone is best as a 1");
  assert.equal(points([JOKER, 4, 4]), 400);
  assert.equal(points([1, 2, 3, JOKER, 5, 6]), 1500);
  assert.equal(points([JOKER, JOKER, JOKER]), 1000);
});

test("zonk detection and options", () => {
  assert.equal(isZonk([2, 3, 4, 6, 6, 2]), true);
  assert.equal(isZonk([2, 3, 4, 6, 6, 1]), false);
  assert.equal(isZonk([JOKER]), false);
  assert.deepEqual(scoringDiceIndices([2, 1, 3, 5]), [1, 3]);
  const best = findScoringOptions([1, 1, 1, 5, 2, 3])[0];
  assert.equal(best.points, 1050);
});

test("weighted die", () => {
  const alwaysThree = validateDie({ faces: [1, 2, 3, 4, 5, 6], weights: [0, 0, 1, 0, 0, 0] });
  for (let i = 0; i < 50; i++) assert.equal(rollDie(alwaysThree), 3);
  assert.equal(rollDie(FAIR_DIE, () => 0), 1);
  assert.equal(rollDie(FAIR_DIE, () => 0.9999), 6);
  assert.throws(() => validateDie({ faces: [1, 2, 3], weights: [1, 1, 1] }));
});

test("advisor", () => {
  // Known Farkle-style numbers for fair dice: 1 die zonks 2/3 of the time.
  assert.ok(Math.abs(zonkChance(1) - 4 / 6) < 1e-9);
  // KCD has no "three pairs", so 6 dice zonk a bit more often than classic Farkle (~2.3%).
  assert.ok(zonkChance(6) > 0.03 && zonkChance(6) < 0.032);

  // With 6 fresh dice and nothing on the table, rolling is worth something.
  assert.ok(expectedTurnValue(6, 0) > 300);

  // 1 die left with 1000 points on the table — bank.
  const late = advise({ faces: [5, 2, 3], turnPoints: 950, bankedScore: 0, targetScore: 4000 });
  assert.deepEqual(late.indices, [0]);
  assert.equal(late.action, "bank");

  // Start of turn, 1 + junk: take the 1, keep rolling.
  const early = advise({ faces: [1, 2, 3, 4, 6, 6], turnPoints: 0, bankedScore: 0, targetScore: 4000 });
  assert.equal(early.action, "roll");

  // Winning is always "bank".
  const win = advise({ faces: [1, 2, 3, 4, 6, 6], turnPoints: 0, bankedScore: 3950, targetScore: 4000 });
  assert.equal(win.action, "bank");

  // Zonk returns null.
  assert.equal(advise({ faces: [2, 3, 4, 6, 6, 2], turnPoints: 0, bankedScore: 0, targetScore: 4000 }), null);
});
