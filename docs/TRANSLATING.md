# Translating Tavern Dice

*[Русская версия ниже](#перевод-модуля-на-русском)*

Every text of the module — buttons, messages, chat cards, rules pages, settings — lives in one file per
language in `lang/`. English (`lang/en.json`) is the reference; Russian (`lang/ru.json`) is complete too.
No code changes are needed to add a language.

## Add a language

You need [Node.js](https://nodejs.org) 18+ (only for the helper; the module itself doesn't need it).

```bash
node tools/i18n.mjs new de "Deutsch"
```

This creates `lang/de.json` — a copy of the English file — and adds the language to `module.json`.
Translate the **values** in `lang/de.json`. Then check your work:

```bash
node tools/i18n.mjs check        # all languages: missing keys, mistakes
node tools/i18n.mjs missing de   # only what is still left in German, with the English text
```

Send a pull request (or the file) when you're done. A partial translation is fine: Foundry shows the
English text for anything not translated yet.

## Rules for the texts

- **Translate values, never keys.** `"Roll": "Würfeln"` — the left part stays as it is.
- **Keep `{placeholders}` exactly**, but move them wherever your grammar needs:
  `"{player} banks {points} points"` → `"{player} schreibt {points} Punkte an"`.
  The check fails if a placeholder is missing, renamed or added.
- **Keep HTML tags** in the rules pages (`TAVERN.Zonk.Rules`, `TAVERN.Poker.Rules`) and close every tag you
  open: `<b>…</b>`, `<li>…</li>`. Tables and lists can be reworded freely inside the tags.
- `{player}` is a character's name; `{gold}` and `{points}` are numbers; `{items}` is a list of item names;
  `{faces}` is a list of die values; `{hand}` and `{combos}` are already translated names.
- **Game terms:** use what players of your language call these games. *Zonk* is also known as *Farkle*;
  dice poker comes from *The Witcher*. Coins: `TAVERN.Bet.Gp` is the short name of a gold piece in your
  language's D&D books.
- Long texts are fine — the window and chat cards wrap lines.

## What the check enforces

`node tools/i18n.mjs check` (and the automatic tests in `tests/translations.test.mjs`, which run on every
release) fail when a language file has keys that English does not have, a different set of placeholders,
unbalanced HTML, or is not listed in `module.json`. Missing keys are only reported.

## For developers

When you add text to the code, add its key to **every** language file — English first (the tests check that
every key used in `scripts/` and `templates/` exists in English), then the others (Russian must stay
complete). Never put finished text into game state or chat flags: store `{ key, data }` and localize on each
client (see `scripts/core/i18n.mjs`).

---

## Перевод модуля (на русском)

Все тексты модуля лежат в `lang/`, по одному файлу на язык. Образец — английский (`lang/en.json`),
русский (`lang/ru.json`) тоже полный. Чтобы добавить язык, код менять не нужно.

1. `node tools/i18n.mjs new de "Deutsch"` — создаст `lang/de.json` (копию английского) и добавит язык в `module.json`.
2. Переведите **значения** (правые части), ключи не трогайте.
3. `{плейсхолдеры}` сохраняйте как есть, но ставьте туда, где нужно по грамматике.
4. HTML-теги в правилах (`TAVERN.Zonk.Rules`, `TAVERN.Poker.Rules`) сохраняйте и закрывайте.
5. Проверка: `node tools/i18n.mjs check`, остаток: `node tools/i18n.mjs missing de`.

Неполный перевод тоже работает: всё непереведённое Foundry покажет по-английски.
