/**
 * How an NPC plays when the GM presses "Next": its level and whether it cheats.
 * Shared by the "New game" dialog (one pair of selects per seat) and the invite card (a small dialog).
 */
import { escapeHtml as esc } from "../core/html.mjs";

export const LEVEL_CHOICES = [
  ["proficiency", "TAVERN.Ai.Proficiency"],
  ["novice", "TAVERN.Ai.Novice"],
  ["average", "TAVERN.Ai.Average"],
  ["expert", "TAVERN.Ai.Expert"]
];

export const CHEAT_CHOICES = [
  ["never", "TAVERN.Ai.Cheat.Never"],
  ["sometimes", "TAVERN.Ai.Cheat.Sometimes"],
  ["always", "TAVERN.Ai.Cheat.Always"]
];

function options(choices, selected) {
  return choices.map(([value, key]) =>
    `<option value="${value}" ${value === selected ? "selected" : ""}>${esc(game.i18n.localize(key))}</option>`).join("");
}

/** Two selects: `${prefix}Level`, `${prefix}Cheat`. Tooltips say what they are, the options stay short. */
export function npcStyleSelects(prefix, style = null) {
  const { aiLevel = "proficiency", cheat = "never" } = style ?? {}; // an empty seat has no style yet (null)
  const t = key => esc(game.i18n.localize(key));
  return `
    <span class="td-npc-style">
      <select name="${prefix}Level" data-tooltip="${t("TAVERN.Ai.Level")}. ${t("TAVERN.Ui.NewGame.PlayHint")}">${options(LEVEL_CHOICES, aiLevel)}</select>
      <select name="${prefix}Cheat" data-tooltip="${t("TAVERN.Ai.Cheat.Label")}">${options(CHEAT_CHOICES, cheat)}</select>
    </span>`;
}

export function readNpcStyle(form, prefix) {
  return {
    aiLevel: form.elements[`${prefix}Level`]?.value || "proficiency",
    cheat: form.elements[`${prefix}Cheat`]?.value || "never"
  };
}

/** Dialog for the GM accepting a challenge for an NPC. Returns { aiLevel, cheat } or null. */
export async function pickNpcStyle(name) {
  const t = key => esc(game.i18n.localize(key));
  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format("TAVERN.Ai.Title", { name }), icon: "fas fa-user-gear" },
    content: `
      <div class="form-group">
        <label>${t("TAVERN.Ai.Level")}</label>
        <div class="form-fields"><select name="styleLevel">${options(LEVEL_CHOICES, "proficiency")}</select></div>
      </div>
      <div class="form-group">
        <label>${t("TAVERN.Ai.Cheat.Label")}</label>
        <div class="form-fields"><select name="styleCheat">${options(CHEAT_CHOICES, "never")}</select></div>
      </div>
      <p class="hint">${t("TAVERN.Ai.NextHint")}</p>`,
    rejectClose: false,
    ok: { label: "TAVERN.Bet.Confirm", callback: (event, button) => readNpcStyle(button.form, "style") }
  });
}
