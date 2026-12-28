# Tavern Dice

**Dice games at the tavern table for Foundry VTT and D&D 5e.** Challenge another character to a game of
**Zonk** or **Dice Poker**, put gold and items on the table, and let character skills — not just luck —
decide who walks away with the pot.

Install it, press the dice icon, play. No items to set up, no macros to write.

*[Русская версия](README.ru.md)*

---

## Games

**Zonk** — with the scoring of *Kingdom Come: Deliverance*. Roll six dice, set aside scoring
combinations, and decide: keep rolling for more, or bank your points before a roll with nothing scoring
(a *zonk*) wipes out the whole turn. First to the target score wins (500–10 000, chosen per game).

**Dice Poker** — as in *The Witcher*. Five dice, one reroll, best hand wins the round: pair, two pairs,
three of a kind, straights, full house, four and five of a kind. Best of 1–5 rounds.

Both games have a rules page in the game (the **?** button).

## Features

- **Challenges, not forced seats.** Players challenge other player characters or anyone whose token they
  can see on the scene. Nobody sits down without accepting. The GM answers for NPCs.
- **Stakes.** Everyone puts in their own gold and any items of their character. Before anything is taken,
  everyone sees all stakes and agrees — or backs out. The winner takes the whole pot. Coins are paid with
  change (pp / gp / ep / sp / cp). Unlinked tokens bet from their own purse and inventory.
- **D&D 5e skills.**
  - *Dice set proficiency* — reroll a die: once per game with a dice set check modifier of +3, twice with +6.
    The ability counts too: proficient but clumsy is still clumsy.
  - *Sleight of Hand* — cheat once per game against the best passive Perception at the table.
    Get caught and everyone knows; the GM chooses the penalty.
  - *Reading the game* — an Intelligence check that gives you hints for the rest of the game.
  - Checks use the D&D 5e roll dialog: advantage, disadvantage, a situational bonus (Bardic Inspiration,
    Guidance), and whatever the system applies from the character sheet.
- **NPCs, your way.** The GM plays an NPC by hand, or presses **Next** and the NPC makes its own move at its
  dice skill (the dice set check modifier). Right-click **Next** for **Always next**, and NPCs play in the background.
  Chosen per NPC when the game starts: whether it cheats (never / sometimes / whenever it can). Only the GM
  sees a cheat attempt.
- **A look of its own.** Dark wood, brass and green felt, the same in any Foundry theme: players and the pot above
  the table, ivory dice with pips, big buttons for the move, abilities that never jump around, and a game journal
  by rounds that folds away;
  only a compact scoreboard in the chat; a soft dice sound only for the players of the game; giving up and an early end with all stakes
  returned.
- **Fair by design.** All dice are rolled and all rules are checked on the GM's client. A player can't fake
  a roll, play someone else's character or move for another seat — not even from the browser console.
- **English and Russian** — and ready for more: a new language is one file, with a helper that checks it.
  Translations are welcome — see [docs/TRANSLATING.md](docs/TRANSLATING.md).
- **Open for more games.** Other modules can add their own dice games — see [docs/ADDONS.md](docs/ADDONS.md).

## Requirements

- Foundry VTT **v13–v14**
- D&D 5e system **5.2.5+**
- A GM must be online to play (the GM's client runs the table).

## Installation

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL and press **Install**:

```
https://github.com/CptFanerka/tavern-dice/releases/latest/download/module.json
```

Then enable **Tavern Dice** in your world (**Game Settings → Manage Modules**).

## How to play

1. Press the **dice icon** in the left toolbar (token controls).
   Tip: select your token and target your opponents (**T**) first — the seats fill in by themselves.
2. Pick a game, the points or rounds to win, and the players. Tick **Play for stakes** to bet.
3. **Player:** your challenge goes to everyone involved; the game starts when all accept.
   **GM:** seats anyone directly; for each NPC choose its level and cheating for the **Next** button.
4. Play in the game window: click dice to select them, then use the buttons. The **flag** next to your name
   gives up (your stake stays in the pot); the GM's **stop** button ends the game and returns all stakes.

## Settings

| Setting | Default | |
|---|---|---|
| Zonk: points to win | 2000 | default for new games |
| Dice poker: rounds to win | 2 | default for new games |
| NPC pause | 2 s | how long an NPC "thinks" when it moves by itself |
| Roll animation | 0.9 s | how long dice tumble before a result |
| Caught cheating | loses the turn | message only / loses the turn or hand / loses the game |
| Reading the game: DC | 15 | |
| Dice sound volume | 0.4 | per player; 0 = off |

## License

[MIT](LICENSE) © 2026 SnowKorshun, Nerka

## For developers

Architecture, tests and how the pieces fit: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
Writing your own game for Tavern Dice: [docs/ADDONS.md](docs/ADDONS.md).
