// Every language file must match English: same keys, same {placeholders}, balanced HTML,
// and every key the code uses must exist in English. Runs in CI on every release.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { compare, flatten, readLanguages, htmlBalanced, placeholders } from "../tools/i18n.mjs";
import { HAND_TYPES } from "../scripts/games/poker/hands.mjs";

const languages = readLanguages();
const english = languages.find(l => l.lang === "en").data;

test("the helper understands placeholders and HTML", () => {
  assert.equal(placeholders("{player} takes {gold} gp"), "gold,player");
  assert.equal(htmlBalanced("<b>bold</b> and <ul><li>x</li></ul>"), true);
  assert.equal(htmlBalanced("<b>bold</i>"), false);
});

for (const { lang, data } of languages) {
  test(`${lang}: matches English`, () => {
    const result = compare(english, data);
    assert.deepEqual(result.extra, [], "keys that English does not have");
    assert.deepEqual(result.placeholderErrors, [], "{placeholders} differ from English");
    assert.deepEqual(result.htmlErrors, [], "unbalanced HTML");
    // The shipped languages are complete; a new one may be partial (Foundry falls back to English).
    if (lang === "en" || lang === "ru") assert.deepEqual(result.missing, [], "missing keys");
  });
}

test("every language is listed in module.json", () => {
  const manifest = JSON.parse(fs.readFileSync("module.json", "utf8"));
  const listed = manifest.languages.map(l => l.lang).sort();
  assert.deepEqual(listed, languages.map(l => l.lang).sort());
  for (const entry of manifest.languages) assert.ok(fs.existsSync(entry.path), entry.path);
});

test("every key used in the code exists in English", () => {
  const keys = new Set(Object.keys(flatten(english)));
  const used = new Set();
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).forEach(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(file);
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/["'`](TAVERN\.[A-Za-z0-9.]+)["'`]/g)) used.add(match[1]);
  });
  walk("scripts");
  walk("templates");
  // Keys built from parts in the code:
  HAND_TYPES.forEach(type => used.add(`TAVERN.Poker.Hand.${type}`));
  ["pending", "confirming", "started", "declined", "cancelled", "failed"].forEach(s => used.add(`TAVERN.Invite.Status.${s}`));
  ["Novice", "Average", "Expert", "Proficiency"].forEach(l => used.add(`TAVERN.Ai.${l}`));
  for (const kind of ["Paid", "Refunded"]) for (const what of ["Gold", "Items", "GoldItems"]) used.add(`TAVERN.Bet.Event.${kind}${what}`);
  assert.deepEqual([...used].filter(key => !keys.has(key)).sort(), []);
});
