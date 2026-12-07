import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoller, fairDiceSet } from "../scripts/core/dice.mjs";
import { zonkGame } from "../scripts/games/zonk/game.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";
import { DEFAULT_RULES } from "../scripts/games/zonk/rules.mjs";

/**
 * Play many games by "clicking" like a person would: pick a random subset of the
 * clickable dice, then press a random enabled button. Every enabled button must be
 * a legal move — otherwise the window would offer something the GM rejects.
 */
function clickThrough(game, options, diceCount, games = 40) {
  for (let g = 0; g < games; g++) {
    const roll = createRoller([fairDiceSet(diceCount), fairDiceSet(diceCount)]);
    let state = game.createState({ playerCount: 2, options });
    for (let step = 0; step < 3000 && !game.getResult(state); step++) {
      const seat = state.current;
      const selectable = game.ui.selectable(state, seat);
      const selection = selectable.filter(() => Math.random() < 0.5);
      const enabled = game.ui.controls(state, seat, selection).filter(c => !c.disabled);
      if (enabled.length === 0) {
        // Nothing valid with this random selection: take the advisor's move instead.
        state = game.applyAction(state, seat, game.advise(state, seat), roll).state;
        continue;
      }
      const button = enabled[Math.floor(Math.random() * enabled.length)];
      assert.doesNotThrow(() => { state = game.applyAction(state, seat, button.action, roll).state; },
        `button ${button.labelKey} was enabled but rejected`);
    }
    assert.ok(game.getResult(state), "game did not finish");
  }
}

test("zonk: every enabled button is a legal move", () => {
  clickThrough(zonkGame, { targetScore: 1500, rules: DEFAULT_RULES }, 6);
});

test("poker: every enabled button is a legal move", () => {
  clickThrough(pokerGame, { roundsToWin: 2 }, 5);
});

test("zonk: every die of the last roll is clickable; the hint says if the selection scores", () => {
  let s = zonkGame.createState({ playerCount: 2, options: { targetScore: 2000, rules: DEFAULT_RULES } });
  const faces = [[2, 1, 3, 4, 6, 6]];
  s = zonkGame.applyAction(s, 0, { type: "roll" }, () => faces.shift()).state;
  assert.deepEqual(zonkGame.ui.selectable(s, 0), [0, 1, 2, 3, 4, 5], "non-scoring dice too");
  const buttons = zonkGame.ui.controls(s, 0, [0, 1]);
  assert.ok(buttons.every(b => b.disabled), "a selection with a dead die can't be kept");
  assert.deepEqual(zonkGame.ui.selectable(s, 1), [], "not your turn");
  assert.equal(zonkGame.ui.preview(s, 0, [0]).key, "TAVERN.Zonk.Error.InvalidSelection");
  assert.deepEqual(zonkGame.ui.preview(s, 0, [1]).data, { points: 100, total: 100 }, "points of a scoring selection");
});

test("zonk: selection is shown split into combinations with their points", () => {
  let s = zonkGame.createState({ playerCount: 2, options: { targetScore: 2000, rules: DEFAULT_RULES } });
  const faces = [[1, 1, 1, 5, 2, 3]];
  s = zonkGame.applyAction(s, 0, { type: "roll" }, () => faces.shift()).state;
  const combos = zonkGame.ui.previewCombos(s, 0, [0, 1, 2, 3]);
  assert.deepEqual(combos.map(c => [c.faces.join(""), c.points]).sort(), [["111", 1000], ["5", 50]]);
  assert.deepEqual(zonkGame.ui.previewCombos(s, 0, [4]), [], "a non-scoring selection shows nothing");
  s = zonkGame.applyAction(s, 0, { type: "keep", slots: [0, 1, 2, 3], then: "roll" }, () => [1, 4]).state;
  assert.deepEqual(zonkGame.ui.history(s, 0).map(c => c.points).sort((a, b) => a - b), [50, 1000], "history is per combination");
});
