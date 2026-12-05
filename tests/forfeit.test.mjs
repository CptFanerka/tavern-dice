import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, applySessionAction, forfeitSeat } from "../scripts/core/session.mjs";
import { createRoller, fairDiceSet } from "../scripts/core/dice.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";
import { zonkGame } from "../scripts/games/zonk/game.mjs";
import { DEFAULT_RULES } from "../scripts/games/zonk/rules.mjs";

const gm = { id: "gm", isGM: true };
const users = ["u0", "u1", "u2"].map(id => ({ id, isGM: false }));

function start(game, playerCount, options, diceCount) {
  const seats = Array.from({ length: playerCount }, (_, i) => ({ actorId: `a${i}`, name: `P${i}`, userId: `u${i}` }));
  const diceSets = seats.map(() => fairDiceSet(diceCount));
  const roll = createRoller(diceSets);
  return { session: createSession(game, { gameId: game.id, seats, diceSets, options }, roll), roll };
}

const zonkOptions = { targetScore: 2000, rules: DEFAULT_RULES };

test("two players: the other one wins at once", () => {
  for (const [game, options, dice] of [[zonkGame, zonkOptions, 6], [pokerGame, { roundsToWin: 2 }, 5]]) {
    const { session, roll } = start(game, 2, options, dice);
    const next = forfeitSeat(session, game, { user: users[1], seat: 1 }, roll);
    assert.equal(next.status, "finished");
    assert.deepEqual(next.winners, [0]);
    assert.ok(next.log.some(e => e.key === "TAVERN.Event.Forfeit"));
    assert.ok(next.log.some(e => e.key === "TAVERN.Event.Win" && e.data.player === 0));
  }
});

test("only your own seat; not twice; not after the end", () => {
  const { session, roll } = start(zonkGame, 3, zonkOptions, 6);
  assert.throws(() => forfeitSeat(session, zonkGame, { user: users[0], seat: 1 }, roll), e => e.key === "TAVERN.Error.NotYourSeat");
  const after = forfeitSeat(session, zonkGame, { user: users[1], seat: 1 }, roll);
  assert.throws(() => forfeitSeat(after, zonkGame, { user: users[1], seat: 1 }, roll), e => e.key === "TAVERN.Error.AlreadyForfeited");
  assert.throws(() => forfeitSeat(session, zonkGame, { user: gm, seat: 2 }, roll), e => e.key === "TAVERN.Error.NotYourSeat",
    "giving up costs the stake, so the GM can't do it for a player");
});

test("zonk, three players: the game skips whoever left", () => {
  let { session, roll } = start(zonkGame, 3, zonkOptions, 6);
  session = forfeitSeat(session, zonkGame, { user: users[0], seat: 0 }, roll); // it was seat 0's turn
  assert.equal(session.status, "active");
  assert.equal(session.state.current, 1);
  for (let i = 0; i < 3000 && session.status === "active"; i++) {
    const seat = session.state.current;
    assert.notEqual(seat, 0, "seat 0 left and must never get a turn");
    session = applySessionAction(session, zonkGame,
      { user: users[seat], seat, action: zonkGame.advise(session.state, seat), version: session.version }, roll);
  }
  assert.equal(session.status, "finished");
  assert.ok(!session.winners.includes(0));
});

test("poker, three players: leaving mid-round, the round finishes without them", () => {
  let { session, roll } = start(pokerGame, 3, { roundsToWin: 2 }, 5);
  // seat 0 rolls, then seat 2 leaves while it is seat 1's turn
  session = applySessionAction(session, pokerGame, { user: users[0], seat: 0, action: { type: "roll" }, version: 0 }, roll);
  session = forfeitSeat(session, pokerGame, { user: users[2], seat: 2 }, roll);
  assert.equal(session.state.current, 1);
  for (let i = 0; i < 500 && session.status === "active"; i++) {
    const seat = session.state.current;
    assert.notEqual(seat, 2, "seat 2 left and must never get a turn");
    session = applySessionAction(session, pokerGame,
      { user: users[seat], seat, action: pokerGame.advise(session.state, seat), version: session.version }, roll);
  }
  assert.equal(session.status, "finished");
  assert.ok(!session.winners.includes(2));
});

test("poker: leaving on your own turn passes the turn", () => {
  let { session, roll } = start(pokerGame, 3, { roundsToWin: 2 }, 5);
  session = forfeitSeat(session, pokerGame, { user: users[0], seat: 0 }, roll);
  assert.equal(session.state.current, 1);
  assert.equal(session.state.phase, "roll");
});
