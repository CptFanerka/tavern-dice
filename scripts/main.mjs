/**
 * Entry point.
 *
 *   init   — settings, chat cards (games and challenges), game window hooks,  "Play dice" tool in the token controls
 *   setup  — built-in games are registered, then the REGISTER_HOOK lets addons add theirs
 *   ready  — sockets
 *
 * API: game.modules.get("tavern-dice").api
 */
import { MODULE_ID, REGISTER_HOOK } from "./core/constants.mjs";
import { registerGame, getGame, listGames } from "./core/registry.mjs";
import { FAIR_DIE, validateDie, rollDie, createRoller, fairDiceSet } from "./core/dice.mjs";
import { RuleError } from "./core/errors.mjs";
import { localizeMessage, describeFace } from "./core/i18n.mjs";
import { registerSettings, getOptions } from "./core/settings.mjs";
import { registerChatRendering } from "./core/chat.mjs";
import { registerSockets } from "./core/sockets.mjs";
import { startGame, act, autoMove, forfeit } from "./core/play.mjs";
import { registerGameWindowHooks, openGameWindow } from "./ui/game-window.mjs";
import { openNewGameDialog } from "./ui/new-game-dialog.mjs";
import { registerInviteCards } from "./ui/invite-card.mjs";
import { registerSceneControl } from "./ui/scene-control.mjs";
import { registerDiceSound } from "./ui/dice-sound.mjs";
import { zonkGame } from "./games/zonk/game.mjs";
import { pokerGame } from "./games/poker/game.mjs";

const api = {
  // games
  registerGame,
  getGame,
  listGames,
  getOptions,
  // playing
  openNewGameDialog,
  openGameWindow,
  startGame,
  act,
  autoMove,
  forfeit,
  // building blocks for addons
  FAIR_DIE,
  validateDie,
  rollDie,
  createRoller,
  fairDiceSet,
  RuleError,
  localizeMessage,
  describeFace
};

Hooks.once("init", () => {
  registerSettings();
  registerChatRendering();     // draws the chat card...
  registerGameWindowHooks();   // ...then wires its "Open" button, so the order matters
  registerInviteCards();
  registerSceneControl();
  registerDiceSound();
  game.modules.get(MODULE_ID).api = api;
});

Hooks.once("setup", () => {
  registerGame(zonkGame);
  registerGame(pokerGame);
  // Addons: Hooks.once("tavern-dice.registerGames", api => api.registerGame(myGame));
  Hooks.callAll(REGISTER_HOOK, api);
});

Hooks.once("ready", () => {
  registerSockets();
});
