/**
 * "Play dice" tool in the token controls (the left toolbar), where modules usually put their tools.
 * GM: starts a game. Player: sends a challenge.
 *
 * Foundry v13 passes the controls as an object { tokens: { tools: { ... } } } and calls a button
 * tool's onChange; older versions used an array and onClick — both are handled.
 */
import { openNewGameDialog } from "./new-game-dialog.mjs";

const TOOL = "tavernDice";

export function registerSceneControl() {
  Hooks.on("getSceneControlButtons", controls => {
    const tool = {
      name: TOOL,
      title: "TAVERN.Ui.PlayButton",
      icon: "fa-solid fa-dice",
      button: true,
      visible: true,
      onChange: () => open(),
      onClick: () => open()
    };
    if (Array.isArray(controls)) {
      const tokens = controls.find(control => control.name === "token" || control.name === "tokens");
      if (tokens && !tokens.tools.some(t => t.name === TOOL)) tokens.tools.push(tool);
      return;
    }
    const tokens = controls?.tokens ?? controls?.token;
    if (!tokens?.tools || tokens.tools[TOOL]) return;
    tokens.tools[TOOL] = { ...tool, order: Object.keys(tokens.tools).length };
  });
}

async function open() {
  try {
    await openNewGameDialog();
  } catch (error) {
    console.error("tavern-dice | could not open the dialog", error);
    ui.notifications.error(game.i18n.localize("TAVERN.Error.Unexpected"));
  }
}
