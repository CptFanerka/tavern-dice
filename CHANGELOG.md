# Changelog

## 0.15.0

- **New look** for the game window and the "New game" dialog — dark wood, aged brass, ivory dice, green felt —
  drawn with CSS and independent of the Foundry theme.
  - Zonk: players and the pot above the table; the dice on the felt; the selection's combinations and
    the turn total on the table; big buttons ("Keep and roll · dice left", "Bank 1 250 points · end your turn").
  - Dice poker: a row per player with their dice, round tokens and their hand named next to the dice.
  - Kept dice get a gold frame with ✓ (Zonk), dice to reroll a frame with ↻ (poker); advice from reading
    the game is a separate green mark.
  - Abilities stay in place and only turn unavailable; a successful analysis stays lit.
  - Game journal: a timeline by rounds with icons, folds away (remembered per browser); the latest notable
    event is also shown on the table. GM-only entries keep their eye mark.
  - "New game": a menu of game cards, win conditions, player cards with portraits, NPC behaviour folded away.
  - Up to four players fit: the scoreboard stacks its chips.
- Dice are drawn with pips.
- Fixed: the GM's "New game" dialog failed to open in 0.14.0 (an empty seat had no NPC style).

## 0.14.0

- **History by rounds** in a column of the game window (the window is wider; the column is split off by a line).
  The newest move is highlighted. The chat card is just the scoreboard now, plus how the game ended.
- **NPCs: "Next" instead of auto-play.** The GM plays an NPC by hand or presses **Next** for one move by the NPC
  itself (its level: by skill, novice, amateur, master). NPCs no longer move on their own, and players have no
  auto-move button. The "auto-move" and "auto-play pause" settings are gone.
- **NPCs cheat** — chosen per NPC when the game starts: never / sometimes / whenever it can (once per game,
  when things look bad: a zonk, or a losing poker hand). Same Sleight of Hand check, rolled for the GM only.
- **Cheat attempts in the GM's history** — who, which die, the roll against the DC; also when nobody noticed.
- **Checks through the D&D 5e roll dialog** — advantage, disadvantage, a situational bonus (Bardic Inspiration,
  Guidance), and everything the system applies from the sheet (effects, Reliable Talent, Halfling Lucky…).
  The player rolls; the GM compares with the DC.
- Fixed: getting caught in the deciding poker hand now ends the game properly.
- The "Play dice" button no longer opens the dialog twice.
- New game dialog: AI levels are named by level ("Novice", "Master") under an "Auto-play" group,
  so the chosen level is visible in the narrow field; the AI hint is one short line instead of a tooltip.
- Skills follow the dice set check modifier (ability + proficiency), not proficiency alone: it sets the number of
  rerolls (+3 — one, +6 — two) and the "by skill" AI level. Proficient with dice but unwise is still a weak player.
- Skill checks say "success" or "failure" in the whispered roll; a failed analysis says so in the game window.
- Analysis hints mark dice with a green inner ring, so a hinted die still shows the selection outline.

## 0.12.1 — first public release

- **Games:** Zonk (Kingdom Come: Deliverance scoring) and Dice Poker (The Witcher), with rules pages.
- **Challenges:** players challenge player characters or visible tokens; everyone has to accept.
  The GM can also seat anyone directly.
- **Stakes:** own gold and items per player, a shared agreement step before anything is taken,
  winner takes the pot, coins paid with change, unlinked tokens bet from their own purse.
  Give up (stake stays in the pot) or end the game as GM (all stakes returned).
- **D&D 5e skills:** dice set rerolls (proficiency / expertise), cheating with Sleight of Hand against
  passive Perception (penalty set by the GM), reading the game with Intelligence for hints.
- **NPC auto-play:** novice, amateur, master, or by dice set proficiency; step by step with a pause and
  tumbling dice.
- **Interface:** game window, compact chat cards, "Last move" panel, dice sound for players,
  dice tool in the token controls.
- **Security:** all rolls and rules are handled on the GM's client.
- **Languages:** English, Russian; new languages are one file — `node tools/i18n.mjs new <code> "<Name>"`,
  checked automatically (docs/TRANSLATING.md).
- **For developers:** game API for addon modules (docs/ADDONS.md).
