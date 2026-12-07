# Tavern Dice — developer notes

User-facing description: [../README.md](../README.md). This file is about how the module is built.

Games: **Zonk** (Kingdom Come: Deliverance rules) and **Dice Poker** (as in The Witcher).
More games can be added by addon modules — see [ADDONS.md](ADDONS.md).

## Structure

```
scripts/
  main.mjs              entry point: settings, game registration, API
  core/                 shared by all games
    constants.mjs       module id, addon hook name
    registry.mjs        registerGame / getGame / listGames + contract check
    dice.mjs            fair dice and the roller by slots
    errors.mjs          RuleError (localized rule violations), common turn checks
    i18n.mjs            builds text from { key, data } messages on each client
    session.mjs         one running game: seats, permissions, versions, log by rounds, NPC moves (pure)
    settings.mjs        world settings, options for a new game
    chat.mjs            game stored in a chat message flag; card drawn on each client
    sockets.mjs         players send requests, the active GM applies them
    play.mjs            startGame / act / autoMove / forfeit — shared by the API and the window
    options.mjs         per-game options chosen at start (checked on the GM side)
    actors.mjs          seat references: sidebar character or unlinked token, resolved on the GM side
    invites.mjs         challenges: who may challenge whom, answers, stakes (pure)
    coins.mjs           paying gold with change (pure)
    stakes.mjs          stakes and the pot: split, refund (pure)
    escrow.mjs          the bank on the GM side: take stakes, pay out, refund
    skills.mjs          reroll, cheat, analysis (pure)
    dnd5e.mjs           what is read from a dnd5e character (proficiency, skills)
    html.mjs            HTML escaping
  ui/
    game-window.mjs     ApplicationV2 game window, opens from the chat card
    invite-card.mjs     chat card of a challenge with Accept / Decline / Withdraw
    scene-control.mjs   "Play dice" tool in the token controls
    new-game-dialog.mjs "New game" (GM) / "Challenge" (player) dialog with character search
    actor-choices.mjs   search suggestions for the dialog (pure)
    actor-picker.mjs    the search field dropdown (DOM)
    recap.mjs           compact event lines (dice + points) for the window and the chat card
    die-icon.mjs        what is drawn on a die
    dice-sound.mjs      dice sound for players of the game
    rules.mjs           rules page of a game
    stake-dialog.mjs    "your stake" dialog: gold line and items
templates/game-window.hbs
styles/tavern-dice.css
  games/
    zonk/               rules.mjs, scoring.mjs, advisor.mjs (master), ai.mjs (novice/amateur), game.mjs, ui.mjs
    poker/              hands.mjs, advisor.mjs (master), ai.mjs (novice/amateur), game.mjs, ui.mjs
lang/                   en.json (reference), ru.json — keys TAVERN.*; how to add a language: TRANSLATING.md
tools/i18n.mjs          translation helper: check / new <lang> / missing <lang>
tests/                  node --test, no Foundry needed
docs/ADDONS.md          how to write a game addon
```

## Rules in short

**Zonk.** 1 = 100, 5 = 50; three of a kind = face × 100 (three 1s = 1000), each extra die doubles;
1–5 = 500, 2–6 = 750, 1–6 = 1500. Set aside scoring dice, then roll the rest or bank.
Nothing scoring = zonk, the turn's points are lost. All six set aside = six fresh dice.

**Dice poker.** Five dice: roll, then reroll any of them once. Nothing < pair < two pairs < three
< small straight (1–5) < big straight (2–6) < full house < four < five of a kind.
First to win 2 rounds (setting) wins.


## Releases

Pushing a tag like `v0.12.1` (or publishing a GitHub release with it) runs `.github/workflows/release.yml`:
tests, version and links written into module.json, `module.zip` + `module.json` attached to the release —
the release is created if the tag has none. To rebuild the files of an existing release:
Actions → Release → Run workflow, with its tag.

If GitHub Actions is stuck (a run "Queued" for a long time), build the files by hand and upload them to the
release (Edit release → drop the two files → Update release):

```bash
node tools/release-files.mjs v0.15.6 CptFanerka/tavern-dice
rm -f module.zip && (cd dist && zip ../module.zip module.json) && zip -r module.zip scripts lang templates styles README.md README.ru.md CHANGELOG.md
# upload dist/module.json and module.zip
```

## Tests

```
node --test tests/*.test.mjs
```

## Play

Press the **dice tool** in the token controls (the left toolbar, token group).

- **GM — New game.** Pick a game, its points/rounds to win and anyone as players. A character owned
  by a player is played by that player; other characters are played by the GM — by hand, or with "Next"
  (one move by the NPC itself, at the level and cheating style chosen per NPC in this dialog).
- **Player — Challenge.** Pick your character and opponents: other players' characters or anyone whose
  token you can see on the current scene. Everyone involved gets a whispered invitation card; the game
  starts when all accept (the GM answers for NPCs and picks how they play on "Next"). One "no" ends it;
  the challenger or the GM can withdraw it.
- Tip: select your token and target opponents (T) before pressing the button — the seats fill in.

The game window opens for everyone who plays; the chat card has an "Open game" button.
The flag button next to a player's name gives up (with confirmation).
The GM's "Next" button makes the NPC's move (tumbling dice first); a cheat attempt goes into the history for the GM only.
Players of a game hear Foundry's dice sound on rolls (client setting "Dice sound volume", 0 = off).
Every throw is shown tumbling first ("Roll animation", world setting); only the dice really thrown tumble.
The "?" button in the window (and next to the game in the dialog) opens the game's rules.

**Stakes.** Tick "Play for stakes" in the dialog. Everyone chooses their own stake — any gold and any
items of their character (natural weapons and armor excluded) — the challenger right away, the others when
they accept (the GM chooses for NPCs). When all stakes are in, everyone (the challenger too) gets a window
with every player's stake and agrees or refuses; one refusal ends the challenge and nothing is taken. When all
have accepted, the GM's client takes the stakes (coins are paid with change: pp/gp/ep/sp/cp) and the
game starts; the winner gets the whole pot. Giving up leaves your stake in the pot. The GM's stop button
ends a game early with no winner and returns everyone's stake. A GM game for stakes becomes a challenge,
so players agree to the bet first; without stakes the GM seats everyone directly, as before.
Seats point at the token itself: an unlinked token (ten bandits from one sidebar entry) is its own seat
with its own purse and inventory; stakes are taken from it and paid to it, never to the sidebar original.

**Skills (dnd5e).** Dice set proficiency gives rerolls — one at a dice set check modifier of +3, two at +6 (the ability set for the dice set on the sheet counts, Wisdom by default); Sleight of Hand lets a
player cheat once per game (against the best passive Perception at the table; caught = message / lose the
turn / lose the game, world setting); Intelligence + dice set proficiency against a DC (world setting)
gives hints for the rest of the game. Checks are rolled by the player with dnd5e's roll dialog (advantage, situational bonus, effects), sent to the GM as roll data, compared with the DC there and whispered to the player and the GMs.
In Zonk a roll with nothing scoring stays on the table until the player accepts it, so a reroll can save it.

**NPC levels on "Next".** Novice, amateur, master, or "by skill" from the dice set check modifier
(up to +2 novice, +3…+5 amateur, +6 and up master). In 1000 Zonk games the master beats a novice ~79% of the time.

Macro alternative: `game.modules.get("tavern-dice").api.openNewGameDialog()`.

Security: all checks run on the GM's client. Players can't seat others without their consent, can't
play someone else's character and can't challenge hidden NPCs. The GM plays only NPCs: it can't move,
accept a challenge or press "Next" for a player (it may only end a seat of a player who left, via give up); who plays a seat is worked out by the
GM from ownership, not taken from the request.

## Console

A GM must be online: all dice are rolled on the active GM's client.

```js
const td = game.modules.get("tavern-dice").api;

// GM: start dice poker — a player's character against an NPC (level and cheating for "Next")
td.startGame({ gameId: "poker", seats: [
  { actorId: "<PC actor id>" },
  { actorId: "<NPC actor id>", aiLevel: "expert", cheat: "sometimes" }
]});
td.autoMove();   // GM: "Next" — the NPC whose turn it is moves

// Player (or GM): moves in the newest running game
td.act({ type: "roll" });
td.act({ type: "reroll", slots: [2, 3, 4] });   // [] = stand
td.autoMove();                                   // let the advisor move

// Zonk moves
td.act({ type: "roll" });
td.act({ type: "keep", slots: [0, 1, 2], then: "roll" });   // or then: "bank"
```

Ids: `game.actors.getName("Name").id`, `game.users.getName("Name").id`.

## Next steps

1. ~~Game session: state in a chat message flag, GM-authoritative socket layer~~ (0.3.0)
2. ~~Game window (ApplicationV2)~~ (0.4.0)
3. ~~Invites via chat~~ (0.6.0); ~~bets (coins / items) with escrow~~ (0.10.0)
4. ~~dnd5e: dice set proficiency, Sleight of Hand cheating, analysis hints~~ (0.12.0); poker raises with Deception vs Insight
