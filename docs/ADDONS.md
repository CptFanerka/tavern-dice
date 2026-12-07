# Writing a game addon for Tavern Dice

An addon is a normal Foundry module that adds one or more games. The core handles
invites, bets (gold and items, the pot, payouts — your game only has to say who won), sockets, dice rolling, D&D 5e checks, the
game window frame and chat. The addon only describes the rules.

## 1. Manifest

Require the core, so Foundry loads it first and asks users to install it:

```json
{
  "id": "my-dice-games",
  "title": "My Dice Games",
  "version": "1.0.0",
  "compatibility": { "minimum": "13", "verified": "14" },
  "relationships": {
    "requires": [{ "id": "tavern-dice", "type": "module", "compatibility": { "minimum": "0.2.0" } }]
  },
  "esmodules": ["scripts/main.mjs"],
  "languages": [{ "lang": "en", "name": "English", "path": "lang/en.json" }]
}
```

## 2. Register the game

Listen to the hook at the top level of your script (not inside `init`):

```js
import { highRollGame } from "./high-roll.mjs";

Hooks.once("tavern-dice.registerGames", api => {
  api.registerGame(highRollGame);
});
```

The hook fires once, during Foundry's `setup`, after the built-in games are registered.
`registerGame` throws if the game object is incomplete; the message lists what is missing.

## 3. The game contract

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Unique. Prefix it with your module id: `"my-dice-games.high-roll"` |
| `titleKey` | string | Localization key of the game name |
| `players` | `{ min, max }` | Allowed number of players |
| `diceCount` | number | Dice per player. Each player gets this many dice "slots" |
| `defaultOptions` | object | Options a new game starts with |
| `createState({ playerCount, options })` | → state | Starting state |
| `getAllowedActions(state, player)` | → string[] | Action types this player may take now (drives the buttons) |
| `applyAction(state, player, action, roll)` | → `{ state, events }` | Applies a move, returns a NEW state |
| `advise(state, player, { level, random })` | → action \| null | A move for hints (`level` "expert") and for an NPC's "Next" at the NPC's level: "novice", "average" or "expert". `random` is for decisions only |
| `getResult(state)` | → null \| `{ winners }` | `null` while the game goes on |
| `rulesKey` *(optional)* | string | Localization key of the rules page (HTML), opened by the "?" button |
| `card` *(optional)* | `{ taglineKey, factsKey, cover }` | The game's card in the "New game" menu: a short line, facts (e.g. "6 dice · Played for points") and a cover drawn by CSS, `"felt"` or `"wood"` |
| `optionFields` *(optional)* | array | Numbers chosen when a game starts: `{ name, labelKey, min, max, step }`. Shown in the "New game" dialog; the GM clamps them |
| `forfeit(state, seat)` *(optional)* | → `{ state, events }` | A player gives up at any time. Mark them out, skip their turns; when one player is left, set `phase: "over"` and `winners`. Without it, a forfeit ends the game and everyone else wins |
| `tweakableSlots(state, seat)` *(optional)* | `number[]` | Dice skills may change now (reroll, cheat). Without it the dice skills are off for the game |
| `setDieFace(state, seat, slot, face)` *(optional)* | → `{ state, events }` | A skill changed a die; re-check the roll |
| `penalize(state, seat)` *(optional)* | → `{ state, events }` | Caught cheating with the "turn" penalty |
| `npcSkill(state, seat)` *(optional)* | `[{ skill: "reroll", slot }` \| `{ skill: "cheat", slot, face }, …]` | What an NPC would like to do with skills when the GM presses "Next", best first (e.g. on a zonk: reroll, else cheat). The core takes the first one the NPC still has; a cheat also needs the NPC's cheating style (chosen per NPC when the game starts). Empty array = nothing |
| `round(state)` *(optional)* | integer | Round number for the journal and the table. Without it, a new round starts whenever the turn goes back to an earlier seat |
| `describe(state)` *(optional)* | → `{ key, data }[]` | Short status lines for the chat card and the window (scores) |
| `ui` *(optional, needed for the game window)* | object | See below |

### `ui` — what the game window shows

| Function | Returns | Meaning |
|---|---|---|
| `seatDice(state, seat)` | `{ slot, face, status }[]` | Dice shown for a seat. Only `status: "live"` dice are drawn |
| `selectable(state, seat)` | `number[]` | Slots the player may click now |
| `controls(state, seat, slots)` | `{ labelKey, labelData?, subKey?, subData?, primary?, action, disabled? }[]` | Big buttons under the table; each enabled one must be a legal move. `sub…` is a second, smaller line; `primary` draws the main one in gold, on the right. Numbers in `…Data` are formatted for the language |
| `layout` *(optional)* | `"turn"` \| `"rows"` | `"turn"` (default): scores above the table, the current player's dice on it. `"rows"`: a row per player with their dice, to compare (poker) |
| `selectionMark` *(optional)* | `"keep"` \| `"reroll"` | What selecting a die means: kept (✓, default) or thrown again (↻) |
| `scoreParts(state, seat)` *(optional)* | `{ value, of }` | Score for the scoreboard ("850 of 2 000"); in the rows layout, `of` tokens with `value` of them filled |
| `seatPanel(state, seat)` *(optional)* | `{ status, hand, handCaption }` (each `{ key, data }`) | Rows layout: where the player is in the round, and their combination named next to the dice |
| `tableInfo(state)` *(optional)* | `{ round, goal }` | Rows layout: the bar above the table (round number, what wins the game) |
| `eventIcon(event)` *(optional)* | Font Awesome class | Icon of an event in the journal (`"fa-dice"`, `"fa-coins"`…) |
| `preview(state, seat, slots)` *(optional)* | `{ key, data }` \| null | What to do now, on the table above the dice (rows layout: under the rows) |
| `history(state, seat)` *(optional)* | `{ faces, points }[]` | Dice kept earlier this turn, at the bottom of the table with the turn's total |
| `score(state, seat)` *(optional)* | string | Short score for the chat card, e.g. `"450 / 1000"` (and the window if there is no `scoreParts`) |
| `previewCombos(state, seat, slots)` *(optional)* | `{ faces, points }[]` | How the selection splits into scoring combinations — drawn as chips |
| `recap(event)` *(optional)* | `{ text, faces?, after? }` \| null | Compact line for the journal, the table and the chat card: `text` is `{ key, data }`, `faces` drawn as dice, `after` a short tail (`"+250"`, a hand name) |
| `autoPreview(state, seat, action)` *(optional)* | `{ chosen, rollingSlots, freshDice }` | While an NPC "thinks" before `action`: dice it keeps (highlighted), dice on the table it throws again, and how many fresh dice it throws. Only those tumble |
| `eventTone(event)` *(optional)* | `"good"` \| `"bad"` \| `"neutral"` \| undefined | Color of an event in the journal (e.g. a zonk is `"bad"`). The latest `"good"`/`"bad"` one is also shown on the table. Events with `data.faces` get their dice drawn |

An NPC moves one `advise()` step per press of the GM's "Next" button, so `advise` should return one move,
not a whole turn.

Rules for rules code:

- **State is plain JSON** (no classes, no Maps): the core stores it in document flags and sends it over sockets.
  The state must contain `phase` (`"over"` when finished) and `current` (whose turn it is).
- **Never mutate the incoming state.** Start `applyAction` with `structuredClone(state)`.
- **Dice only come from `roll(player, slots)`.** It returns faces for the given slots of that player's dice set.
  Do not use `Math.random` for dice: rolls happen on the GM's client, through `roll`. A face is 1–6.
- **Bad moves throw `api.RuleError(key, data)`** with a localization key; the core shows it to the player.
- **Events are `{ key, data }`, never text.** Each client translates them. In `data`, `player` is a player index
  (shown as a name), `faces` is an array of faces, and a nested `{ key, data }` is translated too.
- **No Foundry globals in rules code.** Then the rules can be tested with plain `node --test`.

## 4. A complete example: High Roll

Everyone rolls one die once; the highest roll wins, a tie means a reroll for everybody.

```js
// high-roll.mjs
export const highRollGame = {
  id: "my-dice-games.high-roll",
  titleKey: "MYDICE.HighRoll.Title",
  players: { min: 2, max: 6 },
  diceCount: 1,
  defaultOptions: {},

  createState({ playerCount }) {
    return { phase: "roll", current: 0, rolls: Array(playerCount).fill(null), winners: null };
  },

  getAllowedActions(state, player) {
    return state.phase === "roll" && state.current === player ? ["roll"] : [];
  },

  applyAction(state, player, action, roll) {
    const next = structuredClone(state);
    const [face] = roll(player, [0]);
    next.rolls[player] = face;
    const events = [{ key: "MYDICE.HighRoll.Event.Roll", data: { player, faces: [face] } }];

    next.current += 1;
    if (next.current === next.rolls.length) {
      const top = Math.max(...next.rolls);
      const leaders = next.rolls.flatMap((f, i) => (f === top ? [i] : []));
      if (leaders.length === 1) {
        next.phase = "over";
        next.winners = leaders;
        events.push({ key: "TAVERN.Event.Win", data: { player: leaders[0] } });
      } else {
        next.current = 0;
        next.rolls.fill(null);
        events.push({ key: "MYDICE.HighRoll.Event.Tie" });
      }
    }
    return { state: next, events };
  },

  advise(state, player) {
    return state.phase === "roll" && state.current === player ? { type: "roll" } : null;
  },

  getResult(state) {
    return state.phase === "over" ? { winners: state.winners } : null;
  }
};
```

(A real game should also check the turn and throw `RuleError` — see `scripts/core/errors.mjs`
and the built-in games in `scripts/games/`.)

## 5. Testing without Foundry

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { highRollGame } from "../scripts/high-roll.mjs";

test("highest roll wins", () => {
  const faces = [[3], [5]];
  const roll = () => faces.shift();
  let s = highRollGame.createState({ playerCount: 2, options: {} });
  s = highRollGame.applyAction(s, 0, { type: "roll" }, roll).state;
  s = highRollGame.applyAction(s, 1, { type: "roll" }, roll).state;
  assert.deepEqual(highRollGame.getResult(s), { winners: [1] });
});
```
