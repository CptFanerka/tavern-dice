import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoller, fairDiceSet } from "../scripts/core/dice.mjs";
import { zonkGame } from "../scripts/games/zonk/game.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";
import { DEFAULT_RULES } from "../scripts/games/zonk/rules.mjs";
import { averageReroll, noviceReroll } from "../scripts/games/poker/ai.mjs";

/** Seeded random, so the duel is the same every run. */
function seeded(seed) {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}

function duel(game, options, diceCount, levels, games, seed) {
  const random = seeded(seed);
  const wins = [0, 0];
  for (let g = 0; g < games; g++) {
    const roll = createRoller([fairDiceSet(diceCount), fairDiceSet(diceCount)], random);
    let state = game.createState({ playerCount: 2, options });
    for (let step = 0; step < 5000 && !game.getResult(state); step++) {
      const seat = state.current;
      const action = game.advise(state, seat, { level: levels[seat], random });
      state = game.applyAction(state, seat, action, roll).state;
    }
    wins[game.getResult(state).winners[0]] += 1;
  }
  return wins;
}

test("zonk: every level plays legal moves; the expert beats the novice clearly", () => {
  const options = { targetScore: 2000, rules: DEFAULT_RULES };
  const [expert, novice] = duel(zonkGame, options, 6, ["expert", "novice"], 300, 7);
  assert.ok(expert > novice * 1.3, `expert ${expert} vs novice ${novice}`);
  const [average, novice2] = duel(zonkGame, options, 6, ["average", "novice"], 300, 11);
  assert.ok(average > novice2, `average ${average} vs novice ${novice2}`);
});

test("poker: levels play legal moves; the expert beats the novice", () => {
  const [expert, novice] = duel(pokerGame, { roundsToWin: 2 }, 5, ["expert", "novice"], 300, 5);
  assert.ok(expert > novice, `expert ${expert} vs novice ${novice}`);
});

test("poker amateur: stands on a straight, keeps pairs, chases a straight", () => {
  assert.deepEqual(averageReroll([2, 3, 4, 5, 6]), []);
  assert.deepEqual(averageReroll([3, 3, 1, 5, 6]), [2, 3, 4]);
  assert.deepEqual(averageReroll([1, 2, 3, 4, 6]), [4], "one die from 1-2-3-4-5");
  assert.deepEqual(noviceReroll([4, 4, 4, 4, 1], () => 0.1), [], "sometimes just stands");
});
