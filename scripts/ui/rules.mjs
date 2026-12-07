/**
 * Rules page of a game: a small window with the game's rules in the client's language.
 * A game points to its rules text with `rulesKey` (a localization key whose value is HTML).
 */
import { getGame } from "../core/registry.mjs";

export function openRules(gameId) {
  const gameDef = getGame(gameId);
  const title = `${game.i18n.localize(gameDef.titleKey)} — ${game.i18n.localize("TAVERN.Ui.Rules")}`;
  const content = gameDef.rulesKey
    ? `<div class="tavern-dice td-rules">${game.i18n.localize(gameDef.rulesKey)}</div>`
    : `<p>${game.i18n.localize("TAVERN.Ui.NoRules")}</p>`;
  // Not awaited: the rules window stays open next to the game. Fixed height, the text scrolls.
  foundry.applications.api.DialogV2.prompt({
    window: { title, icon: "fas fa-book", resizable: true },
    position: { width: 560, height: Math.min(640, Math.max(320, window.innerHeight - 120)) },
    content,
    rejectClose: false,
    classes: ["tavern-dice", "td-skin", "td-app", "td-rules-window"],
    ok: { label: "TAVERN.Ui.Close", icon: "fas fa-check" }
  });
}
