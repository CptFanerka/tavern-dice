import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOptionChoices, clampToField } from "../scripts/core/options.mjs";
import { zonkGame } from "../scripts/games/zonk/game.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";
import { DEFAULT_RULES } from "../scripts/games/zonk/rules.mjs";

test("chosen target score is used, clamped and rounded to the step", () => {
  const base = { targetScore: 2000, rules: DEFAULT_RULES };
  assert.equal(applyOptionChoices(zonkGame, base, { targetScore: 1000 }).targetScore, 1000);
  assert.equal(applyOptionChoices(zonkGame, base, { targetScore: 1100 }).targetScore, 1000, "rounded to 250");
  assert.equal(applyOptionChoices(zonkGame, base, { targetScore: 50 }).targetScore, 500, "not below min");
  assert.equal(applyOptionChoices(zonkGame, base, { targetScore: 1e9 }).targetScore, 10000, "not above max");
  assert.equal(applyOptionChoices(zonkGame, base, { targetScore: "abc" }).targetScore, 2000, "junk ignored");
  assert.equal(applyOptionChoices(zonkGame, base, {}).targetScore, 2000);
});

test("unknown option names can't sneak in", () => {
  const result = applyOptionChoices(zonkGame, { targetScore: 2000, rules: DEFAULT_RULES }, { rules: { single: { 2: 9999 } }, hack: 1 });
  assert.deepEqual(result.rules, DEFAULT_RULES);
  assert.equal("hack" in result, false);
});

test("poker rounds", () => {
  assert.equal(applyOptionChoices(pokerGame, { roundsToWin: 2 }, { roundsToWin: 1 }).roundsToWin, 1);
  assert.equal(applyOptionChoices(pokerGame, { roundsToWin: 2 }, { roundsToWin: 9 }).roundsToWin, 5);
  assert.equal(clampToField(2.6, { min: 1, max: 5, step: 1 }), 3);
});
