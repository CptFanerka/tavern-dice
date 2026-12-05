import { test } from "node:test";
import assert from "node:assert/strict";
import { buildActorChoices, resolveActorChoice } from "../scripts/ui/actor-choices.mjs";

const actors = [
  { id: "aaaaa111", name: "Bandit", folder: "Forest", isPlayerCharacter: false },
  { id: "bbbbb222", name: "Bandit", folder: "Docks", isPlayerCharacter: false },
  { id: "ccccc333", name: "Guard", folder: "City", isPlayerCharacter: false },
  { id: "ddddd444", name: "Guard", folder: "City", isPlayerCharacter: false },
  { id: "eeeee555", name: "Qvari", folder: null, isPlayerCharacter: true },
  { id: "fffff666", name: "Innkeeper", folder: null, isPlayerCharacter: false }
];

test("player characters first, then the scene, then the rest; labels are unique", () => {
  const choices = buildActorChoices(actors, new Set(["fffff666"]));
  assert.deepEqual(choices.map(c => c.label), [
    "Qvari", "Innkeeper", "Bandit (Docks)", "Bandit (Forest)", "Guard (City) [cc333]", "Guard (City) [dd444]"
  ]);
  assert.deepEqual(choices.map(c => c.group), ["player", "scene", "other", "other", "other", "other"]);
  assert.equal(new Set(choices.map(c => c.label)).size, choices.length);
});

test("typed text resolves to an actor", () => {
  const choices = buildActorChoices(actors, new Set());
  const names = new Map(actors.map(a => [a.id, a.name]));
  assert.equal(resolveActorChoice(choices, "Bandit (Docks)", names), "bbbbb222");
  assert.equal(resolveActorChoice(choices, "  innkeeper ", names), "fffff666", "case and spaces don't matter");
  assert.equal(resolveActorChoice(choices, "Bandit", names), null, "ambiguous");
  assert.equal(resolveActorChoice(choices, "Dragon", names), null);
  assert.equal(resolveActorChoice(choices, "", names), null);
});

test("filtering suggestions by any part of the name", async () => {
  const { filterActorChoices } = await import("../scripts/ui/actor-choices.mjs");
  const choices = buildActorChoices(actors, new Set(["fffff666"]));
  assert.deepEqual(filterActorChoices(choices, "band").map(c => c.label), ["Bandit (Docks)", "Bandit (Forest)"]);
  assert.deepEqual(filterActorChoices(choices, "CITY").map(c => c.id), ["ccccc333", "ddddd444"]);
  assert.equal(filterActorChoices(choices, "  ").length, choices.length);
  assert.deepEqual(filterActorChoices(choices, "zzz"), []);
});
