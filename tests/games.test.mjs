// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { JOKER } from "../scripts/core/constants.mjs";
import { RuleError } from "../scripts/core/errors.mjs";
import { createRoller, fairDiceSet } from "../scripts/core/dice.mjs";
import { registerGame, getGame, listGames, clearRegistry } from "../scripts/core/registry.mjs";
import { zonkGame } from "../scripts/games/zonk/game.mjs";
import { DEFAULT_RULES } from "../scripts/games/zonk/rules.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";
import { evaluateHand, compareHands } from "../scripts/games/poker/hands.mjs";
import { adviseReroll } from "../scripts/games/poker/advisor.mjs";

/** A roll function that returns prepared faces in order, so tests are deterministic. */
function scriptedRoll(...batches) {
  const queue = [...batches];
  return (player, slots) => {
    const faces = queue.shift();
    assert.ok(faces, "scripted roll ran out of faces");
    assert.equal(faces.length, slots.length, `expected ${slots.length} faces, script gave ${faces.length}`);
    return faces;
  };
}

const noRoll = () => { throw new Error("should not roll"); };

// --- registry -------------------------------------------------------------

test("registry accepts both built-in games and rejects broken ones", () => {
  clearRegistry();
  registerGame(zonkGame);
  registerGame(pokerGame);
  assert.deepEqual(listGames().map(g => g.id), ["zonk", "poker"]);
  assert.equal(getGame("poker").diceCount, 5);
  assert.throws(() => registerGame(zonkGame), /already registered/);
  assert.throws(() => registerGame({ id: "broken" }), /Invalid game "broken"/);
  assert.throws(() => getGame("nope"), /Unknown game/);
});

// --- zonk -----------------------------------------------------------------

const zonkState = (target = 2000) =>
  zonkGame.createState({ playerCount: 2, options: { targetScore: target, rules: DEFAULT_RULES } });

test("zonk: keep and roll on, then bank", () => {
  let s = zonkState();
  let r = zonkGame.applyAction(s, 0, { type: "roll" }, scriptedRoll([1, 1, 1, 2, 3, 4]));
  s = r.state;
  assert.equal(s.phase, "choose");

  r = zonkGame.applyAction(s, 0, { type: "keep", slots: [0, 1, 2], then: "roll" }, scriptedRoll([5, 2, 6]));
  s = r.state;
  assert.equal(s.turnPoints, 1000);
  assert.deepEqual(s.lastRolled, [3, 4, 5]);
  assert.deepEqual(s.turnKeeps, [{ faces: [1, 1, 1], points: 1000, combos: [{ faces: [1, 1, 1], points: 1000 }] }]);
  assert.deepEqual(zonkGame.ui.seatDice(s, 0).map(d => d.face), [5, 2, 6], "only the new roll is on the table");

  r = zonkGame.applyAction(s, 0, { type: "keep", slots: [3], then: "bank" }, noRoll);
  s = r.state;
  assert.equal(s.players[0].score, 1050);
  assert.deepEqual(s.turnKeeps, [], "history is cleared for the next player");
  assert.equal(s.current, 1);
  assert.equal(s.phase, "start");
  assert.ok(r.events.some(e => e.key === "TAVERN.Zonk.Event.Bank"));
});

test("zonk: a zonk stays on the table until accepted, then the turn points are lost", () => {
  let s = zonkState();
  s = zonkGame.applyAction(s, 0, { type: "roll" }, scriptedRoll([1, 2, 3, 4, 6, 6])).state;
  let r = zonkGame.applyAction(s, 0, { type: "keep", slots: [0], then: "roll" }, scriptedRoll([2, 3, 4, 6, 6]));
  assert.equal(r.state.phase, "zonked");
  assert.equal(r.state.current, 0, "still this player's turn: they see the dice");
  assert.deepEqual(zonkGame.getAllowedActions(r.state, 0), ["pass"]);
  assert.deepEqual(zonkGame.advise(r.state, 0), { type: "pass" });
  r = zonkGame.applyAction(r.state, 0, { type: "pass" }, noRoll);
  assert.equal(r.state.players[0].score, 0);
  assert.equal(r.state.current, 1);
  assert.ok(r.events.some(e => e.key === "TAVERN.Zonk.Event.Zonk" && e.data.lost === 100));
});

test("zonk: a skill can change a die and save a zonk", () => {
  let s = zonkState();
  s = zonkGame.applyAction(s, 0, { type: "roll" }, scriptedRoll([2, 3, 4, 6, 6, 2])).state;
  assert.equal(s.phase, "zonked");
  assert.deepEqual(zonkGame.tweakableSlots(s, 0), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(zonkGame.tweakableSlots(s, 1), []);
  const saved = zonkGame.setDieFace(s, 0, 1, 1).state;
  assert.equal(saved.phase, "choose", "a 1 scores: the turn goes on");
  assert.equal(zonkGame.setDieFace(saved, 0, 1, 3).state.phase, "zonked", "and back");
});

test("zonk: hot dice gives six fresh dice", () => {
  let s = zonkState();
  s = zonkGame.applyAction(s, 0, { type: "roll" }, scriptedRoll([1, 2, 3, 4, 5, 6])).state;
  const r = zonkGame.applyAction(s, 0, { type: "keep", slots: [0, 1, 2, 3, 4, 5], then: "roll" },
    scriptedRoll([1, 1, 2, 3, 4, 6]));
  assert.ok(r.events.some(e => e.key === "TAVERN.Zonk.Event.HotDice"));
  assert.equal(r.state.turnPoints, 1500);
  assert.deepEqual(r.state.lastRolled, [0, 1, 2, 3, 4, 5]);
});

test("zonk: rule errors", () => {
  let s = zonkState();
  assert.throws(() => zonkGame.applyAction(s, 1, { type: "roll" }, noRoll), e => e instanceof RuleError && e.key === "TAVERN.Error.NotYourTurn");
  s = zonkGame.applyAction(s, 0, { type: "roll" }, scriptedRoll([1, 2, 3, 4, 6, 6])).state;
  assert.throws(() => zonkGame.applyAction(s, 0, { type: "keep", slots: [1], then: "bank" }, noRoll),
    e => e.key === "TAVERN.Zonk.Error.InvalidSelection");
  assert.throws(() => zonkGame.applyAction(s, 0, { type: "roll" }, noRoll), e => e.key === "TAVERN.Error.ActionNotAllowed");
});

test("zonk: reaching the target wins", () => {
  let s = zonkState(1000);
  s = zonkGame.applyAction(s, 0, { type: "roll" }, scriptedRoll([1, 1, 1, 2, 3, 4])).state;
  const r = zonkGame.applyAction(s, 0, { type: "keep", slots: [0, 1, 2], then: "bank" }, noRoll);
  assert.deepEqual(zonkGame.getResult(r.state), { winners: [0] });
  assert.throws(() => zonkGame.applyAction(r.state, 1, { type: "roll" }, noRoll), e => e.key === "TAVERN.Error.GameOver");
});

test("zonk: advisor returns a legal action", () => {
  let s = zonkState();
  assert.deepEqual(zonkGame.advise(s, 0), { type: "roll" });
  s = zonkGame.applyAction(s, 0, { type: "roll" }, scriptedRoll([2, 1, 3, 4, 6, 6])).state;
  const action = zonkGame.advise(s, 0);
  assert.deepEqual(action.slots, [1]);
  assert.doesNotThrow(() => zonkGame.applyAction(s, 0, action, scriptedRoll([2, 2, 2, 3, 4])));
});

test("zonk: a full random game with the advisor always finishes", () => {
  const roll = createRoller([fairDiceSet(6), fairDiceSet(6)]);
  let s = zonkState(2000);
  for (let step = 0; step < 2000 && !zonkGame.getResult(s); step++) {
    s = zonkGame.applyAction(s, s.current, zonkGame.advise(s, s.current), roll).state;
  }
  assert.ok(zonkGame.getResult(s), "game did not finish");
});

// --- poker hands -----------------------------------------------------------

test("poker: hand ranking", () => {
  const type = faces => evaluateHand(faces).type;
  assert.equal(type([1, 2, 4, 5, 6]), "nothing");
  assert.equal(type([3, 3, 1, 4, 6]), "pair");
  assert.equal(type([3, 3, 4, 4, 6]), "twoPairs");
  assert.equal(type([5, 5, 5, 1, 2]), "three");
  assert.equal(type([5, 3, 1, 2, 4]), "straightLow");
  assert.equal(type([6, 3, 5, 2, 4]), "straightHigh");
  assert.equal(type([2, 2, 6, 6, 6]), "fullHouse");
  assert.equal(type([4, 4, 4, 4, 1]), "four");
  assert.equal(type([6, 6, 6, 6, 6]), "five");
  assert.equal(type([JOKER, 6, 6, 6, 6]), "five");
  assert.equal(type([JOKER, 2, 3, 4, 5]), "straightHigh");
});

test("poker: comparing hands", () => {
  const cmp = (a, b) => Math.sign(compareHands(evaluateHand(a), evaluateHand(b)));
  assert.equal(cmp([2, 2, 2, 2, 1], [6, 6, 6, 5, 5]), 1, "four beats full house");
  assert.equal(cmp([6, 6, 1, 2, 3], [5, 5, 4, 3, 2]), 1, "higher pair wins");
  assert.equal(cmp([5, 5, 1, 2, 6], [5, 5, 1, 2, 4]), 1, "kicker decides");
  assert.equal(cmp([4, 4, 3, 3, 1], [4, 4, 3, 3, 1]), 0);
  assert.equal(cmp([1, 2, 3, 4, 5], [2, 3, 4, 5, 6]), -1, "big straight beats small");
});

test("poker: advisor keeps what matters", () => {
  // Four sixes against a pair: reroll only the odd die (or nothing) — never break the four.
  const strong = adviseReroll([6, 6, 6, 6, 1], [[2, 2, 3, 4, 5]]);
  assert.ok(strong.slots.every(slot => slot === 4));
  assert.equal(strong.winChance, 1);

  // Pair of threes against two pairs: keep the threes, reroll the rest.
  const weak = adviseReroll([3, 3, 1, 5, 6], [[4, 4, 2, 2, 6]]);
  assert.deepEqual(weak.slots, [2, 3, 4]);
});

// --- poker game ------------------------------------------------------------

test("poker: a round from roll to result", () => {
  let s = pokerGame.createState({ playerCount: 2, options: { roundsToWin: 2 } });
  s = pokerGame.applyAction(s, 0, { type: "roll" }, scriptedRoll([3, 3, 1, 5, 6])).state;
  s = pokerGame.applyAction(s, 1, { type: "roll" }, scriptedRoll([4, 4, 2, 2, 6])).state;
  assert.equal(s.phase, "reroll");
  assert.equal(s.current, 0);

  s = pokerGame.applyAction(s, 0, { type: "reroll", slots: [2, 3, 4] }, scriptedRoll([3, 3, 1])).state;
  const r = pokerGame.applyAction(s, 1, { type: "reroll", slots: [] }, noRoll);
  assert.ok(r.events.some(e => e.key === "TAVERN.Poker.Event.Stand"));
  assert.ok(r.events.some(e => e.key === "TAVERN.Poker.Event.RoundWin" && e.data.player === 0));
  assert.equal(r.state.players[0].roundsWon, 1);
  assert.equal(r.state.round, 2);
  assert.equal(r.state.current, 1, "the other player starts round 2");
  assert.equal(r.state.phase, "roll");
});

test("poker: a full random game with the advisor always finishes", () => {
  const roll = createRoller([fairDiceSet(5), fairDiceSet(5)]);
  let s = pokerGame.createState({ playerCount: 2, options: { roundsToWin: 2 } });
  for (let step = 0; step < 500 && !pokerGame.getResult(s); step++) {
    s = pokerGame.applyAction(s, s.current, pokerGame.advise(s, s.current), roll).state;
  }
  assert.ok(pokerGame.getResult(s), "game did not finish");
});
