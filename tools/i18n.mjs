#!/usr/bin/env node
/**
 * Translation helper. English (lang/en.json) is the reference language.
 *
 *   node tools/i18n.mjs check              compare every lang/*.json with English
 *   node tools/i18n.mjs new de "Deutsch"   start a new language: lang/de.json (a copy of English to translate)
 *                                          and an entry in module.json "languages"
 *   node tools/i18n.mjs missing de         list the keys still missing in lang/de.json
 *
 * "check" fails (exit code 1) when a language has keys English does not have, a {placeholder} differs
 * from English, or HTML tags in a text are unbalanced. Missing keys are only reported: Foundry shows the
 * English text for them, so a partial translation still works.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LANG_DIR = path.join(ROOT, "lang");
const MANIFEST = path.join(ROOT, "module.json");
const REFERENCE = "en";

/** { "TAVERN.Zonk.Title": "Zonk", ... } */
export function flatten(object, prefix = "") {
  const result = {};
  for (const [key, value] of Object.entries(object)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") Object.assign(result, flatten(value, name));
    else result[name] = String(value);
  }
  return result;
}

export function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(",");
}

/** Tags opened and closed in a text must match, e.g. <b>…</b>. Self-closing / void tags are ignored. */
export function htmlBalanced(text) {
  const voidTags = new Set(["br", "hr", "img", "input"]);
  const stack = [];
  for (const [, closing, name] of text.matchAll(/<(\/?)([a-zA-Z0-9]+)[^>]*>/g)) {
    const tag = name.toLowerCase();
    if (voidTags.has(tag)) continue;
    if (!closing) stack.push(tag);
    else if (stack.pop() !== tag) return false;
  }
  return stack.length === 0;
}

/**
 * Compare a translation with English.
 * @returns {{missing: string[], extra: string[], placeholderErrors: string[], htmlErrors: string[]}}
 */
export function compare(reference, translation) {
  const ref = flatten(reference);
  const tr = flatten(translation);
  return {
    missing: Object.keys(ref).filter(key => !(key in tr)),
    extra: Object.keys(tr).filter(key => !(key in ref)),
    placeholderErrors: Object.keys(tr).filter(key => key in ref && placeholders(tr[key]) !== placeholders(ref[key])),
    htmlErrors: Object.keys(tr).filter(key => !htmlBalanced(tr[key]))
  };
}

export function readLanguages() {
  return fs.readdirSync(LANG_DIR)
    .filter(file => file.endsWith(".json"))
    .map(file => ({ lang: path.basename(file, ".json"), data: JSON.parse(fs.readFileSync(path.join(LANG_DIR, file), "utf8")) }));
}

function check() {
  const languages = readLanguages();
  const reference = languages.find(l => l.lang === REFERENCE)?.data;
  if (!reference) throw new Error(`lang/${REFERENCE}.json not found`);
  const listed = new Set(JSON.parse(fs.readFileSync(MANIFEST, "utf8")).languages.map(l => l.lang));
  let failed = false;
  for (const { lang, data } of languages) {
    const result = compare(reference, data);
    const total = Object.keys(flatten(reference)).length;
    const done = total - result.missing.length;
    console.log(`${lang}: ${done}/${total} keys${listed.has(lang) ? "" : "  (NOT in module.json languages)"}`);
    for (const key of result.missing) console.log(`  missing      ${key}`);
    for (const key of result.extra) console.log(`  not in en    ${key}`);
    for (const key of result.placeholderErrors) console.log(`  placeholders ${key}  (must be {${placeholders(flatten(reference)[key])}})`);
    for (const key of result.htmlErrors) console.log(`  html tags    ${key}`);
    if (result.extra.length || result.placeholderErrors.length || result.htmlErrors.length || !listed.has(lang)) failed = true;
  }
  if (failed) process.exitCode = 1;
}

function newLanguage(lang, name) {
  if (!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(lang ?? "") || !name) {
    console.error('Usage: node tools/i18n.mjs new <code> "<Name>"   e.g.  new de "Deutsch"');
    process.exitCode = 1;
    return;
  }
  const file = path.join(LANG_DIR, `${lang}.json`);
  if (fs.existsSync(file)) {
    console.error(`lang/${lang}.json already exists`);
    process.exitCode = 1;
    return;
  }
  fs.copyFileSync(path.join(LANG_DIR, `${REFERENCE}.json`), file);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  manifest.languages.push({ lang, name, path: `lang/${lang}.json` });
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`Created lang/${lang}.json (English text to translate) and added "${name}" to module.json.`);
}

function missing(lang) {
  const languages = readLanguages();
  const reference = languages.find(l => l.lang === REFERENCE).data;
  const target = languages.find(l => l.lang === lang);
  if (!target) {
    console.error(`lang/${lang}.json not found`);
    process.exitCode = 1;
    return;
  }
  const ref = flatten(reference);
  for (const key of compare(reference, target.data).missing) console.log(`${key} = ${JSON.stringify(ref[key])}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "check") check();
  else if (command === "new") newLanguage(...args);
  else if (command === "missing") missing(...args);
  else console.log("Commands: check | new <code> \"<Name>\" | missing <code>   (see the comment at the top of tools/i18n.mjs)");
}
