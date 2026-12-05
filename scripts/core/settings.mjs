/**
 * World settings and per-game options.
 */
import { MODULE_ID } from "./constants.mjs";
import { getGame } from "./registry.mjs";
import { DEFAULT_RULES, DEFAULT_TARGET_SCORE } from "../games/zonk/rules.mjs";

export function registerSettings() {
  // Setting names and hints are localization keys; Foundry translates them itself.
  game.settings.register(MODULE_ID, "allowAutoPlay", {
    name: "TAVERN.Settings.AllowAutoPlay.Name",
    hint: "TAVERN.Settings.AllowAutoPlay.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, "autoMoveDelay", {
    name: "TAVERN.Settings.AutoMoveDelay.Name",
    hint: "TAVERN.Settings.AutoMoveDelay.Hint",
    scope: "world",
    config: true,
    type: Number,
    default: 2000,
    range: { min: 0, max: 5000, step: 100 }
  });

  game.settings.register(MODULE_ID, "rollAnimation", {
    name: "TAVERN.Settings.RollAnimation.Name",
    hint: "TAVERN.Settings.RollAnimation.Hint",
    scope: "world",
    config: true,
    type: Number,
    default: 900,
    range: { min: 0, max: 3000, step: 100 }
  });

  game.settings.register(MODULE_ID, "diceVolume", {
    name: "TAVERN.Settings.DiceVolume.Name",
    hint: "TAVERN.Settings.DiceVolume.Hint",
    scope: "client",
    config: true,
    type: Number,
    default: 0.4,
    range: { min: 0, max: 1, step: 0.05 }
  });

  game.settings.register(MODULE_ID, "cheatPenalty", {
    name: "TAVERN.Settings.CheatPenalty.Name",
    hint: "TAVERN.Settings.CheatPenalty.Hint",
    scope: "world",
    config: true,
    type: String,
    choices: {
      message: "TAVERN.Settings.CheatPenalty.Message",
      turn: "TAVERN.Settings.CheatPenalty.Turn",
      game: "TAVERN.Settings.CheatPenalty.Game"
    },
    default: "turn"
  });

  // NPCs with auto-play may cheat too (once per game, when things look bad for them).
  game.settings.register(MODULE_ID, "npcCheating", {
    name: "TAVERN.Settings.NpcCheating.Name",
    hint: "TAVERN.Settings.NpcCheating.Hint",
    scope: "world",
    config: true,
    type: String,
    choices: {
      never: "TAVERN.Settings.NpcCheating.Never",
      sometimes: "TAVERN.Settings.NpcCheating.Sometimes",
      always: "TAVERN.Settings.NpcCheating.Always"
    },
    default: "sometimes"
  });

  game.settings.register(MODULE_ID, "analysisDC", {
    name: "TAVERN.Settings.AnalysisDC.Name",
    hint: "TAVERN.Settings.AnalysisDC.Hint",
    scope: "world",
    config: true,
    type: Number,
    default: 15,
    range: { min: 5, max: 30, step: 1 }
  });

  game.settings.register(MODULE_ID, "zonkTargetScore", {
    name: "TAVERN.Settings.ZonkTargetScore.Name",
    hint: "TAVERN.Settings.ZonkTargetScore.Hint",
    scope: "world",
    config: true,
    type: Number,
    default: DEFAULT_TARGET_SCORE,
    range: { min: 500, max: 10000, step: 250 }
  });

  // Zonk scoring table. Not shown in the settings window yet — a dedicated editor comes later.
  game.settings.register(MODULE_ID, "zonkRules", {
    scope: "world",
    config: false,
    type: Object,
    default: DEFAULT_RULES
  });

  game.settings.register(MODULE_ID, "pokerRoundsToWin", {
    name: "TAVERN.Settings.PokerRoundsToWin.Name",
    hint: "TAVERN.Settings.PokerRoundsToWin.Hint",
    scope: "world",
    config: true,
    type: Number,
    default: 2,
    range: { min: 1, max: 5, step: 1 }
  });
}

/**
 * Options for a new game: the game's defaults, overridden by this world's settings.
 * Addon games get their defaultOptions unchanged.
 */
export function getOptions(gameId) {
  const defaults = getGame(gameId).defaultOptions;
  if (gameId === "zonk") {
    return {
      targetScore: game.settings.get(MODULE_ID, "zonkTargetScore"),
      rules: game.settings.get(MODULE_ID, "zonkRules") ?? defaults.rules
    };
  }
  if (gameId === "poker") {
    return { roundsToWin: game.settings.get(MODULE_ID, "pokerRoundsToWin") };
  }
  return structuredClone(defaults);
}
