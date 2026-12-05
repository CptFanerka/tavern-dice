import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkChallenge, createInvite, answerInvite, cancelInvite, isReadyToStart,
  seatsToAnswer, seatsForGame, inviteRecipients, canAnswerSeat
} from "../scripts/core/invites.mjs";
import { pokerGame } from "../scripts/games/poker/game.mjs";

const gm = { id: "gm", isGM: true };
const alice = { id: "alice", isGM: false };
const bob = { id: "bob", isGM: false };

const qvari = { id: "qvari", name: "Квари", playerOwnerId: "alice", ownerIds: ["alice"], isPlayerCharacter: true, visibleOnScene: true };
const zubac = { id: "zubac", name: "Зубац", playerOwnerId: "bob", ownerIds: ["bob"], isPlayerCharacter: true, visibleOnScene: false };
const keeper = { id: "keeper", name: "Трактирщик", playerOwnerId: null, ownerIds: [], isPlayerCharacter: false, visibleOnScene: true };
const hidden = { id: "spy", name: "Шпион", playerOwnerId: null, ownerIds: [], isPlayerCharacter: false, visibleOnScene: false };

test("a player can challenge other players' characters and visible NPCs", () => {
  const seats = checkChallenge(pokerGame, alice, [qvari, keeper, zubac]);
  assert.deepEqual(seats.map(s => s.userId), ["alice", null, "bob"], "owners come from the GM's lookup");
});

test("a player can't challenge hidden NPCs, play someone else's character or seat junk", () => {
  assert.throws(() => checkChallenge(pokerGame, alice, [qvari, hidden]), e => e.key === "TAVERN.Invite.Error.NotReachable");
  assert.throws(() => checkChallenge(pokerGame, alice, [zubac, keeper]), e => e.key === "TAVERN.Invite.Error.NotYourCharacter");
  assert.throws(() => checkChallenge(pokerGame, alice, [qvari, null]), e => e.key === "TAVERN.Error.UnknownActor");
  assert.throws(() => checkChallenge(pokerGame, alice, [qvari, qvari]), e => e.key === "TAVERN.Invite.Error.SameCharacter");
  assert.throws(() => checkChallenge(pokerGame, alice, [qvari]), e => e.key === "TAVERN.Error.PlayerCount");
});

test("the GM may seat anyone", () => {
  assert.doesNotThrow(() => checkChallenge(pokerGame, gm, [hidden, keeper]));
});

test("answers: player for their character, GM for NPCs; all yes -> ready", () => {
  let invite = createInvite({ gameId: "poker", options: {}, seats: checkChallenge(pokerGame, alice, [qvari, keeper, zubac]), inviterUserId: "alice" });
  assert.deepEqual(seatsToAnswer(invite, bob), [2]);
  assert.deepEqual(seatsToAnswer(invite, alice), [], "the challenger has nothing to answer");
  assert.deepEqual(seatsToAnswer(invite, gm), [1], "the GM answers only for NPCs, not for players");
  assert.equal(canAnswerSeat(invite, 1, bob), false);

  assert.throws(() => answerInvite(invite, { user: bob, seat: 1, accept: true }), e => e.key === "TAVERN.Error.NotYourSeat");
  invite = answerInvite(invite, { user: bob, seat: 2, accept: true, style: { aiLevel: "expert", cheat: "always" } });
  assert.equal(invite.styles[2], null, "a player's character has no NPC play style");
  assert.equal(isReadyToStart(invite), false);
  invite = answerInvite(invite, { user: gm, seat: 1, accept: true, style: { aiLevel: "novice", cheat: "sometimes" } });
  assert.equal(isReadyToStart(invite), true);
  assert.deepEqual(seatsForGame(invite).map(s => s.cheat), ["never", "sometimes", "never"]);
  assert.deepEqual(seatsForGame(invite).map(s => s.aiLevel), ["expert", "novice", "expert"]);
  assert.ok(seatsForGame(invite).every(s => s.auto === false), "NPCs move on the GM's \"Next\" only");
  assert.throws(() => answerInvite(invite, { user: gm, seat: 1, accept: false }), e => e.key === "TAVERN.Invite.Error.AlreadyAnswered");
});

test("one decline ends it; cancel only by the challenger or the GM", () => {
  const base = createInvite({ gameId: "poker", options: {}, seats: checkChallenge(pokerGame, alice, [qvari, zubac]), inviterUserId: "alice" });
  const declined = answerInvite(base, { user: bob, seat: 1, accept: false });
  assert.equal(declined.status, "declined");
  assert.throws(() => answerInvite(declined, { user: bob, seat: 1, accept: true }), e => e.key === "TAVERN.Invite.Error.NotPending");

  assert.throws(() => cancelInvite(base, bob), e => e.key === "TAVERN.Error.NotYourSeat");
  assert.equal(cancelInvite(base, alice).status, "cancelled");
  assert.equal(cancelInvite(base, gm).status, "cancelled");
});

test("recipients: everyone involved plus GMs, no duplicates", () => {
  const invite = createInvite({ gameId: "poker", options: {}, seats: checkChallenge(pokerGame, alice, [qvari, keeper, zubac]), inviterUserId: "alice" });
  assert.deepEqual(inviteRecipients(invite, ["gm"]).sort(), ["alice", "bob", "gm"]);
});

test("stakes: the challenger's stake is in at once, others add theirs when accepting", async () => {
  const { hasStakes } = await import("../scripts/core/invites.mjs");
  let invite = createInvite({
    gameId: "poker", options: {}, seats: checkChallenge(pokerGame, alice, [qvari, keeper]),
    inviterUserId: "alice", bet: true, gold: 50, inviterItems: [{ id: "sword", qty: 1, name: "Sword" }, { id: "sword", qty: 2 }]
  });
  assert.equal(hasStakes(invite), true);
  assert.deepEqual(invite.stakes[0], { gold: 50, items: [{ id: "sword", qty: 1, name: "Sword" }] });
  assert.equal(invite.stakes[1], null);
  invite = answerInvite(invite, { user: gm, seat: 1, accept: true, gold: 12, items: [{ id: "ale", qty: 3, name: "Ale" }] });
  assert.deepEqual(invite.stakes[1], { gold: 12, items: [{ id: "ale", qty: 3, name: "Ale" }] }, "each seat its own amount");
  assert.equal(isReadyToStart(invite), true);
});

test("a GM's challenge: every seat answers, players for themselves, the GM for NPCs", () => {
  const invite = createInvite({
    gameId: "poker", options: {}, seats: checkChallenge(pokerGame, gm, [keeper, qvari]),
    inviterUserId: "gm", inviterIsGM: true, bet: true
  });
  assert.deepEqual(invite.answers, [null, null]);
  assert.deepEqual(seatsToAnswer(invite, gm), [0], "the GM answers for the innkeeper only");
  assert.deepEqual(seatsToAnswer(invite, alice), [1]);
});

test("without stakes nobody puts anything in, even if a client sends gold", () => {
  let invite = createInvite({ gameId: "poker", options: {}, seats: checkChallenge(pokerGame, alice, [qvari, zubac]), inviterUserId: "alice", gold: 99 });
  assert.equal(invite.stakes[0], null);
  invite = answerInvite(invite, { user: bob, seat: 1, accept: true, gold: 50 });
  assert.equal(invite.stakes[1], null);
});

test("stakes must be agreed by everyone, the challenger too; one refusal ends it", async () => {
  const { startConfirming, confirmStakes, seatsToConfirm, isConfirmed } = await import("../scripts/core/invites.mjs");
  let invite = createInvite({ gameId: "poker", options: {}, seats: checkChallenge(pokerGame, alice, [qvari, keeper]),
    inviterUserId: "alice", bet: true, gold: 10 });
  invite = answerInvite(invite, { user: gm, seat: 1, accept: true, gold: 30 });
  assert.equal(isReadyToStart(invite), true);
  invite = startConfirming(invite);
  assert.deepEqual(seatsToConfirm(invite, alice), [0], "the challenger confirms too: now they see the other stake");
  assert.deepEqual(seatsToConfirm(invite, gm), [1]);
  assert.throws(() => confirmStakes(invite, { user: alice, seat: 1, agree: true }), e => e.key === "TAVERN.Error.NotYourSeat");

  const agreed = confirmStakes(confirmStakes(invite, { user: alice, seat: 0, agree: true }), { user: gm, seat: 1, agree: true });
  assert.equal(isConfirmed(agreed), true);

  const refused = confirmStakes(invite, { user: alice, seat: 0, agree: false });
  assert.equal(refused.status, "declined");
  assert.equal(refused.failReason.data.name, "Квари");
});
