# Changelog

## 0.15.12

- Spacing in the module's dialogs, all in one system: 16px around the content, 12px between blocks,
  the buttons 16px under it; form rows, tables and the rules text get the same room.
- Stake dialog: old leftover styles squeezed the item list (pictures against the edge) — removed. Items have
  even padding; gold, its amount and the purse line up; fields never run past their panel.

## 0.15.11

- Fixed: poker round tokens came out in different sizes (squashed when the name column ran short of height,
  in Chrome and Firefox alike). They are one small SVG now, every circle the same.
- Journal: more room on the left; the icons and text sit further from the edge.

## 0.15.10

- Calmer backgrounds: every module window is a soft brown gradient without the fine stripes. The felt keeps
  its weave (table and Zonk cover), the poker cover its wood grain.

## 0.15.9

- **Stretching the window down does something now.** The game fills the window's height: the felt takes
  the extra room and everything on it grows with it — dice and text up to 1.8× (the width still caps the
  dice, so six always fit). The journal beside the board is as tall as the window; under the board
  (narrow window) it takes all the height that is left. Shorter than its content, the window scrolls.
- The journal also widens with the window: about a third of it, between 17 and 28 rem.

## 0.15.8

- **"Next" → "Always next" with a right click.** A right click on the GM's "Next" switches it to "Always next";
  clicking that lets NPCs move by themselves. While they do, the button reads "Stop the NPCs" (on every turn).
  The separate "NPCs move by themselves" switch is gone.
- No more plain checkboxes: "Play for stakes" is a switch; items in the stake dialog are rows that light up
  in brass with a round ✓ mark.

## 0.15.7

- **The game window adapts to its width** (container queries, so it follows the window, not the screen):
  dice shrink with the board; button rows wrap instead of running off the edge; with no room for the journal
  next to the board it goes under it; on a narrow board scoreboard chips stack, poker rows put the dice under
  the name and hand, and the pot gets a line of its own; a long window title shrinks and stays on one line.
- Fixed: "X wins" was light text on the gold plate.

## 0.15.6

- Release build: also runs when a `v…` tag is pushed (the release is created if missing), and by hand
  for an existing tag (Actions → Release → Run workflow).

- The winner stands out: their scoreboard chip (poker: their row) turns gold, and the table shows
  a gold "X wins" plate.
- Dice poker, game over: no more "waiting for their turn"; hands are shown as final.

## 0.15.5

- "NPCs move by themselves" is a brass switch now, and checkboxes in the module's windows (stakes, items) are
  drawn in the tavern style instead of the Foundry theme's.

## 0.15.4

- **The pot unfolds.** The pot on the scoreboard (poker: in the bar above the table) shows the gold and how many
  items; click it and a panel slides out under the scoreboard: who put in what (gold, items with their pictures)
  and the total. Click again, or the arrow on the panel, to fold it.
- **"Give up" is back** — as a button in the abilities row, for your own seat (and for the GM on an NPC's turn).
  It had slipped out of sight next to long names.

## 0.15.3

- Fixed: in the module's dialogs (NPC behaviour, stakes, confirmations) labels and hints took the Foundry theme's
  dark text color and were unreadable on the wood. Inside these windows Foundry's theme colors are now ours.
- Dialog buttons show the icon and the label on one line.

## 0.15.2

- Fixed: big dice on the table were blank in Foundry. Pips are now drawn as the die's own background, and the
  selection (✓ / ↻) and advice (✦) marks by CSS — nothing inside the die button that a theme could hide.

## 0.15.1

- **NPCs move by themselves again**, if the GM wants: a "NPCs move by themselves" box next to the game's buttons.
  They press "Next" on their own after a pause (world setting "NPC pause", 2 s); it can be switched off any time.
- NPCs always play at their own dice skill; the novice / amateur / master choice is gone (cheating stays).
- The rules window has a fixed height and scrolls.
- The stake dialog and the other small dialogs (confirmations, cheating, NPC behaviour) use the tavern look.
- The pot shows gold and items ("1 gp" with "+ Arrow" under it; all of it in the tooltip).
- Header: "Rules" and, for the GM, "End game" as plain buttons; the "⋯" menu that would not close is gone.
- Fixed: big dice showed no pips in some themes (theme button colors); tumbling dice were see-through;
  the advice mark overlapped the selection mark of the die next to it (it now sits under the die);
  the first round token was squashed.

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
