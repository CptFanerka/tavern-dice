import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession } from "../scripts/core/session.mjs";
import { createRoller, fairDiceSet } from "../scripts/core/dice.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";
import { zonkGame } from "../scripts/games/zonk/game.mjs";
import { DEFAULT_RULES } from "../scripts/games/zonk/rules.mjs";

const npcs = [{ actorId: "x", name: "X", auto: true }, { actorId: "y", name: "Y", auto: true }];

function playOut(game, diceCount, options) {
  const diceSets = npcs.map(() => fairDiceSet(diceCount));
  return createSession(game, { gameId: game.id, seats: npcs, diceSets, options }, createRoller(diceSets));
}

function roundsIn(session) {
  return [...new Set(session.log.map(event => event.round))];
}

test("history: every event has a round, rounds go 1, 2, 3 … without gaps", () => {
  for (const [game, dice, options] of [
    [zonkGame, 6, { targetScore: 2000, rules: DEFAULT_RULES }],
    [pokerGame, 5, { roundsToWin: 3 }]
  ]) {
    const session = playOut(game, dice, options);
    assert.ok(session.log.every(event => Number.isInteger(event.round)), game.id);
    const rounds = roundsIn(session);
    assert.deepEqual(rounds, rounds.map((_, i) => i + 1), game.id);
    // Poker to 3 wins takes at least 3 rounds; a Zonk game can end on the very first turn (2000 in one go).
    if (game === pokerGame) assert.ok(rounds.length >= 3, game.id);
  }
});

test("history: Zonk — each player has one turn per round", () => {
  const session = playOut(zonkGame, 6, { targetScore: 2000, rules: DEFAULT_RULES });
  for (const round of roundsIn(session)) {
    const turnEnds = session.log.filter(e => e.round === round && /Event\.(Bank|Zonk|ZonkEmpty)$/.test(e.key));
    const players = turnEnds.map(e => e.data.player);
    assert.ok(new Set(players).size === players.length, `round ${round}: one turn each`);
  }
});

test("history: poker rounds match the game's own round numbers", () => {
  const session = playOut(pokerGame, 5, { roundsToWin: 2 });
  for (const event of session.log.filter(e => e.key === "TAVERN.Poker.Event.RoundWin")) {
    assert.equal(event.round, event.data.round);
  }
});

test("NPC skills: Zonk asks for a reroll, then a cheat to a 1, only on a zonk", () => {
  const state = zonkGame.createState({ playerCount: 2, options: { targetScore: 2000, rules: DEFAULT_RULES } });
  assert.deepEqual(zonkGame.npcSkill(state, 0), []);
  const zonked = { ...state, phase: "zonked", lastRolled: [2, 3] };
  assert.deepEqual(zonkGame.npcSkill(zonked, 0), [{ skill: "reroll", slot: 2 }, { skill: "cheat", slot: 2, face: 1 }]);
});

test("NPC skills: poker cheats only when losing, with the die that helps most", () => {
  const base = pokerGame.createState({ playerCount: 2, options: { roundsToWin: 2 } });
  const state = structuredClone(base);
  state.phase = "reroll";
  state.players[0].dice = [2, 2, 5, 6, 3];   // a pair of twos
  state.players[1].dice = [4, 4, 4, 1, 6];   // three of a kind
  const [wish] = pokerGame.npcSkill(state, 0);
  assert.equal(wish.skill, "cheat");
  const after = state.players[0].dice.map((face, i) => (i === wish.slot ? wish.face : face));
  const twos = after.filter(face => face === 2).length;
  assert.ok(twos >= 3 || [...after].sort().join("") === "23456", `improved hand: ${after}`);

  state.players[1].dice = [1, 1, 3, 5, 6];   // a weaker pair: no need to cheat
  assert.deepEqual(pokerGame.npcSkill(state, 0), []);
});

test("caught cheating in the deciding hand ends the game", async () => {
  const { applyCheat } = await import("../scripts/core/skills.mjs");
  const diceSets = npcs.map(() => fairDiceSet(5));
  const seats = [{ actorId: "a", name: "A", userId: "alice" }, { actorId: "b", name: "B", userId: null }];
  const session = createSession(pokerGame, { gameId: "poker", seats, diceSets, options: { roundsToWin: 1 } }, createRoller(diceSets));
  // Both have rolled; B is about to reroll and gets caught: B's hand is ruined, A wins the only round.
  session.state.phase = "reroll";
  session.state.players[0].dice = [6, 6, 6, 2, 3];
  session.state.players[0].acted = true;
  session.state.players[1].dice = [5, 5, 1, 2, 4];
  session.state.current = 1;
  const next = applyCheat(session, pokerGame, { seat: 1, slot: 2, face: 5, success: false, penalty: "turn" });
  assert.equal(next.status, "finished");
  assert.deepEqual(next.winners, [0]);
});

test("\"Next\": only the GM, only for an NPC on its turn, at the NPC's level", async () => {
  const { announceNpcMove } = await import("../scripts/core/session.mjs");
  const diceSets = npcs.map(() => fairDiceSet(5));
  const seats = [{ actorId: "a", name: "A", userId: null, aiLevel: "novice" }, { actorId: "b", name: "B", userId: "alice" }];
  const session = createSession(pokerGame, { gameId: "poker", seats, diceSets, options: { roundsToWin: 1 } }, createRoller(diceSets));
  const gm = { id: "gm", isGM: true };
  assert.throws(() => announceNpcMove(session, pokerGame, { user: { id: "alice", isGM: false }, seat: 0, version: 0 }),
    e => e.key === "TAVERN.Error.OnlyGM");
  assert.throws(() => announceNpcMove(session, pokerGame, { user: gm, seat: 1, version: 0 }), e => e.key === "TAVERN.Error.NotYourSeat");
  const announced = announceNpcMove(session, pokerGame, { user: gm, seat: 0, version: 0 });
  assert.deepEqual(announced.pendingAuto, { seat: 0, action: { type: "roll" } });
  assert.equal(announced.version, session.version, "nothing happened yet");
  assert.equal(session.seats[0].cheat, "never", "NPCs don't cheat unless the GM says so");
});
