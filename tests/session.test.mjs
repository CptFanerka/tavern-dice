import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, applySessionAction, canControlSeat, LOG_LIMIT } from "../scripts/core/session.mjs";
import { createRoller, fairDiceSet } from "../scripts/core/dice.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";
import { zonkGame } from "../scripts/games/zonk/game.mjs";
import { DEFAULT_RULES } from "../scripts/games/zonk/rules.mjs";

const gm = { id: "gm", isGM: true };
const alice = { id: "alice", isGM: false };
const bob = { id: "bob", isGM: false };

function pokerSession(seats) {
  const diceSets = seats.map(() => fairDiceSet(5));
  const roll = createRoller(diceSets);
  const session = createSession(pokerGame, { gameId: "poker", seats, diceSets, options: { roundsToWin: 2 } }, roll);
  return { session, roll };
}

test("seat control", () => {
  assert.equal(canControlSeat({ userId: "alice" }, alice), true);
  assert.equal(canControlSeat({ userId: "alice" }, bob), false);
  assert.equal(canControlSeat({ userId: null }, alice), false, "GM-controlled seat");
  assert.equal(canControlSeat({ userId: "alice" }, gm), false, "the GM can't move for a player");
  assert.equal(canControlSeat({ userId: null }, gm), true, "the GM plays NPCs");
});

test("player count is checked", () => {
  assert.throws(
    () => pokerSession([{ actorId: "a", name: "A", userId: "alice" }]),
    e => e.key === "TAVERN.Error.PlayerCount"
  );
});

test("moves: permissions and stale versions", () => {
  let { session, roll } = pokerSession([
    { actorId: "a", name: "A", userId: "alice" },
    { actorId: "b", name: "B", userId: "bob" }
  ]);
  assert.throws(() => applySessionAction(session, pokerGame, { user: bob, seat: 0, action: { type: "roll" }, version: 0 }, roll),
    e => e.key === "TAVERN.Error.NotYourSeat");

  const next = applySessionAction(session, pokerGame, { user: alice, seat: 0, action: { type: "roll" }, version: 0 }, roll);
  assert.equal(next.version, 1);
  assert.equal(session.version, 0, "the old session is not changed");
  assert.equal(next.log.length, 1);

  assert.throws(() => applySessionAction(next, pokerGame, { user: bob, seat: 1, action: { type: "roll" }, version: 0 }, roll),
    e => e.key === "TAVERN.Error.Stale");
  assert.throws(() => applySessionAction(next, pokerGame, { user: bob, seat: 1, action: { type: "reroll", slots: [] }, version: 1 }, roll),
    e => e.key === "TAVERN.Error.ActionNotAllowed");
});

test("auto seat answers right away and a game against an NPC finishes", () => {
  let { session, roll } = pokerSession([
    { actorId: "a", name: "A", userId: "alice" },
    { actorId: "n", name: "NPC", userId: null, auto: true }
  ]);
  for (let i = 0; i < 200 && session.status === "active"; i++) {
    assert.equal(session.state.current, 0, "after every move it is Alice's turn again");
    const action = pokerGame.advise(session.state, 0);
    session = applySessionAction(session, pokerGame, { user: alice, seat: 0, action, version: session.version }, roll);
  }
  assert.equal(session.status, "finished");
  assert.equal(session.winners.length, 1);
  assert.ok(session.log.length <= LOG_LIMIT);
  assert.throws(() => applySessionAction(session, pokerGame, { user: alice, seat: 0, action: { type: "roll" }, version: session.version }, roll),
    e => e.key === "TAVERN.Error.GameOver");
});

test("NPC vs NPC plays the whole game at creation", () => {
  const diceSets = [fairDiceSet(6), fairDiceSet(6)];
  const session = createSession(zonkGame, {
    gameId: "zonk",
    seats: [{ actorId: "x", name: "X", auto: true }, { actorId: "y", name: "Y", auto: true }],
    diceSets,
    options: { targetScore: 1000, rules: DEFAULT_RULES }
  }, createRoller(diceSets));
  assert.equal(session.status, "finished");
});

test("session survives a JSON round trip (as in a document flag)", () => {
  const { session } = pokerSession([
    { actorId: "a", name: "A", userId: "alice" },
    { actorId: "b", name: "B", userId: "bob" }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(session)), session);
});

test("step-by-step auto-play: one NPC move per step, events pile up", async () => {
  const { autoStep, autoSeatToMove } = await import("../scripts/core/session.mjs");
  const diceSets = [fairDiceSet(5), fairDiceSet(5)];
  const roll = createRoller(diceSets);
  let session = createSession(pokerGame, {
    gameId: "poker",
    seats: [{ actorId: "a", name: "A", userId: "alice" }, { actorId: "n", name: "NPC", auto: true }],
    diceSets, options: { roundsToWin: 2 }
  }, roll, { autoPlay: false });

  session = applySessionAction(session, pokerGame, { user: alice, seat: 0, action: { type: "roll" }, version: 0 }, roll, { autoPlay: false });
  assert.equal(autoSeatToMove(session), 1, "the NPC is about to move, nothing happened yet");
  assert.equal(session.lastEvents.length, 1);

  const step = autoStep(session, pokerGame, roll);
  assert.equal(step.version, session.version + 1);
  assert.equal(step.lastEvents.length, 2, "the NPC's roll is added to the human's move");
  assert.equal(autoSeatToMove(step), null, "now it is Alice's turn (reroll phase)");
  assert.equal(autoStep(step, pokerGame, roll), null);
});

test("announced NPC move: what tumbles is exactly what gets rolled", async () => {
  const { announceAutoMove, autoStep } = await import("../scripts/core/session.mjs");
  const diceSets = [fairDiceSet(5), fairDiceSet(5)];
  const roll = createRoller(diceSets);
  let session = createSession(pokerGame, {
    gameId: "poker",
    seats: [{ actorId: "n", name: "NPC", auto: true }, { actorId: "a", name: "A", userId: "alice" }],
    diceSets, options: { roundsToWin: 2 }
  }, roll, { autoPlay: false });

  // NPC rolls, Alice rolls -> reroll phase, NPC first
  session = autoStep(announceAutoMove(session, pokerGame), pokerGame, roll);
  session = applySessionAction(session, pokerGame, { user: alice, seat: 1, action: { type: "roll" }, version: session.version }, roll, { autoPlay: false });
  assert.equal(session.state.phase, "reroll");

  const announced = announceAutoMove(session, pokerGame);
  assert.equal(announced.version, session.version, "announcing changes nothing in the game");
  const preview = pokerGame.ui.autoPreview(announced.state, 0, announced.pendingAuto.action);
  assert.deepEqual(preview.rollingSlots, announced.pendingAuto.action.slots);

  const before = [...announced.state.players[0].dice];
  const after = autoStep(announced, pokerGame, roll);
  assert.equal(after.pendingAuto, null);
  before.forEach((face, slot) => {
    if (!preview.rollingSlots.includes(slot)) assert.equal(after.state.players[0].dice[slot], face, "a die that did not tumble did not change");
  });
});

test("zonk preview of an NPC move: kept dice stay, the rest is thrown; hot dice = six fresh", () => {
  const s = zonkGame.createState({ playerCount: 2, options: { targetScore: 2000, rules: DEFAULT_RULES } });
  const faces = [[1, 1, 1, 2, 3, 4]];
  const rolled = zonkGame.applyAction(s, 0, { type: "roll" }, () => faces.shift()).state;
  assert.deepEqual(zonkGame.ui.autoPreview(rolled, 0, { type: "keep", slots: [0, 1, 2], then: "roll" }),
    { chosen: [0, 1, 2], rollingSlots: [3, 4, 5], freshDice: 0 });
  assert.deepEqual(zonkGame.ui.autoPreview(rolled, 0, { type: "keep", slots: [0, 1, 2], then: "bank" }).rollingSlots, []);
  const straight = [[1, 2, 3, 4, 5, 6]];
  const all = zonkGame.applyAction(s, 0, { type: "roll" }, () => straight.shift()).state;
  assert.equal(zonkGame.ui.autoPreview(all, 0, { type: "keep", slots: [0, 1, 2, 3, 4, 5], then: "roll" }).freshDice, 6);
});

test("the GM can end a game early; players can't", async () => {
  const { cancelSession } = await import("../scripts/core/session.mjs");
  const { session } = pokerSession([
    { actorId: "a", name: "A", userId: "alice" },
    { actorId: "b", name: "B", userId: "bob" }
  ]);
  assert.throws(() => cancelSession(session, alice), e => e.key === "TAVERN.Error.OnlyGM");
  const ended = cancelSession(session, gm);
  assert.equal(ended.status, "cancelled");
  assert.equal(ended.winners, null);
  assert.throws(() => cancelSession(ended, gm), e => e.key === "TAVERN.Error.GameOver");
});
