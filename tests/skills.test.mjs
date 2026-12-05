import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession } from "../scripts/core/session.mjs";
import { createRoller, fairDiceSet } from "../scripts/core/dice.mjs";
import {
  initialSkills, rerollsFor, aiLevelFor, checkSkillUse, applyReroll, applyCheat, applyAnalysis, skillsOf
} from "../scripts/core/skills.mjs";
import { zonkGame } from "../scripts/games/zonk/game.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";
import { DEFAULT_RULES } from "../scripts/games/zonk/rules.mjs";

const alice = { id: "alice", isGM: false };
const bob = { id: "bob", isGM: false };

function zonkWithRoll(faces, rerolls = [1, 0]) {
  const diceSets = [fairDiceSet(6), fairDiceSet(6)];
  let session = createSession(zonkGame, {
    gameId: "zonk",
    seats: [{ actorId: "a", name: "A", userId: "alice" }, { actorId: "b", name: "B", userId: "bob" }],
    diceSets, options: { targetScore: 2000, rules: DEFAULT_RULES }, skills: initialSkills(rerolls)
  }, createRoller(diceSets), { autoPlay: false });
  session.state = zonkGame.applyAction(session.state, 0, { type: "roll" }, () => faces).state;
  return session;
}

test("rerolls come from dice set proficiency", () => {
  assert.equal(rerollsFor({ proficiency: 0, bonus: 8 }), 0);   // no dice set: no rerolls, however wise
  assert.equal(rerollsFor({ proficiency: 1, bonus: 1 }), 0);   // proficient, but the ability drags it down
  assert.equal(rerollsFor({ proficiency: 0.5, bonus: 3 }), 1);
  assert.equal(rerollsFor({ proficiency: 1, bonus: 5 }), 1);
  assert.equal(rerollsFor({ proficiency: 2, bonus: 6 }), 2);
  assert.equal(aiLevelFor(-1), "novice");
  assert.equal(aiLevelFor(3), "average");
  assert.equal(aiLevelFor(7), "expert");
});

test("a reroll can save a zonk, and is used up", () => {
  const session = zonkWithRoll([2, 3, 4, 6, 6, 2]);
  assert.equal(session.state.phase, "zonked");
  checkSkillUse(session, zonkGame, { user: alice, seat: 0, skill: "reroll", slot: 0 });
  const next = applyReroll(session, zonkGame, { seat: 0, slot: 0, face: 1 });
  assert.equal(next.state.phase, "choose");
  assert.equal(skillsOf(next, 0).rerolls, 0);
  assert.equal(next.version, session.version + 1);
  assert.deepEqual(next.lastEvents[0].data.faces, [2, 1]);
  assert.throws(() => checkSkillUse(next, zonkGame, { user: alice, seat: 0, skill: "reroll", slot: 1 }),
    e => e.key === "TAVERN.Skill.Error.NoRerolls");
});

test("skills: only your own seat, on your turn, one die of your roll", () => {
  const session = zonkWithRoll([1, 3, 4, 6, 6, 2]);
  assert.throws(() => checkSkillUse(session, zonkGame, { user: bob, seat: 0, skill: "cheat", slot: 0, face: 5 }),
    e => e.key === "TAVERN.Error.NotYourSeat");
  assert.throws(() => checkSkillUse(session, zonkGame, { user: bob, seat: 1, skill: "analyze" }),
    e => e.key === "TAVERN.Error.NotYourTurn");
  assert.throws(() => checkSkillUse(session, zonkGame, { user: alice, seat: 0, skill: "cheat", slot: 9, face: 5 }),
    e => e.key === "TAVERN.Skill.Error.PickDie");
  assert.throws(() => checkSkillUse(session, zonkGame, { user: alice, seat: 1 - 1, skill: "cheat", slot: 0, face: 7 }),
    e => e.key === "TAVERN.Skill.Error.PickDie");
});

test("cheating: success quietly changes the die; caught = message + penalty", () => {
  const session = zonkWithRoll([1, 3, 4, 6, 6, 2]);
  const ok = applyCheat(session, zonkGame, { seat: 0, slot: 1, face: 1, success: true, penalty: "turn" });
  assert.equal(ok.state.dice[1].face, 1);
  assert.equal(ok.lastEvents.length, 0, "nobody is told");
  assert.throws(() => checkSkillUse(ok, zonkGame, { user: alice, seat: 0, skill: "cheat", slot: 2, face: 1 }),
    e => e.key === "TAVERN.Skill.Error.Used");

  const caught = applyCheat(session, zonkGame, { seat: 0, slot: 1, face: 1, success: false, penalty: "turn" });
  assert.ok(caught.lastEvents.some(e => e.key === "TAVERN.Skill.Event.Caught"));
  assert.equal(caught.state.current, 1, "lost the turn");
  const onlyMessage = applyCheat(session, zonkGame, { seat: 0, slot: 1, face: 1, success: false, penalty: "message" });
  assert.equal(onlyMessage.state.current, 0);
});

test("poker penalty: the hand counts as nothing and the turn passes", () => {
  let s = pokerGame.createState({ playerCount: 2, options: { roundsToWin: 2 } });
  s = pokerGame.applyAction(s, 0, { type: "roll" }, () => [6, 6, 6, 6, 6]).state;
  s = pokerGame.applyAction(s, 1, { type: "roll" }, () => [2, 2, 3, 4, 5]).state;
  const { state } = pokerGame.penalize(s, 0);
  assert.deepEqual(state.players[0].dice, [1, 2, 3, 4, 6]);
  assert.equal(state.current, 1);
});

test("analysis: once; success gives hints, failure does not", () => {
  const session = zonkWithRoll([1, 3, 4, 6, 6, 2]);
  const good = applyAnalysis(session, { seat: 0, success: true });
  assert.equal(skillsOf(good, 0).analyzed, true);
  assert.throws(() => checkSkillUse(good, zonkGame, { user: alice, seat: 0, skill: "analyze" }), e => e.key === "TAVERN.Skill.Error.Used");
  assert.equal(skillsOf(applyAnalysis(session, { seat: 0, success: false }), 0).analyzed, false);
});
