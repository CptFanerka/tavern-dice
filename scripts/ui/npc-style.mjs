/**
 * How an NPC plays when the GM presses "Next": whether it cheats. Its level always follows its
 * skill (the dice set check modifier).
 * Shared by the "New game" dialog (a select per seat) and the invite card (a small dialog).
 */
import { escapeHtml as esc } from "../core/html.mjs";

export const CHEAT_CHOICES = [
  ["never", "TAVERN.Ai.Cheat.Never"],
  ["sometimes", "TAVERN.Ai.Cheat.Sometimes"],
  ["always", "TAVERN.Ai.Cheat.Always"]
];

function options(choices, selected) {
  return choices.map(([value, key]) =>
    `<option value="${value}" ${value === selected ? "selected" : ""}>${esc(game.i18n.localize(key))}</option>`).join("");
}

/** The cheating select for a seat: `${prefix}Cheat`. */
export function npcStyleSelects(prefix, style = null) {
  const { cheat = "never" } = style ?? {}; // an empty seat has no style yet (null)
  const t = key => esc(game.i18n.localize(key));
  return `
    <span class="td-npc-style">
      <select name="${prefix}Cheat" data-tooltip="${t("TAVERN.Ai.Cheat.Label")}">${options(CHEAT_CHOICES, cheat)}</select>
    </span>`;
}

export function readNpcStyle(form, prefix) {
  return { aiLevel: "proficiency", cheat: form.elements[`${prefix}Cheat`]?.value || "never" };
}

/** Dialog for the GM accepting a challenge for an NPC. Returns { aiLevel, cheat } or null. */
export async function pickNpcStyle(name) {
  const t = key => esc(game.i18n.localize(key));
  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format("TAVERN.Ai.Title", { name }), icon: "fas fa-user-gear" },
    content: `
      <div class="form-group">
        <label>${t("TAVERN.Ai.Cheat.Label")}</label>
        <div class="form-fields"><select name="styleCheat">${options(CHEAT_CHOICES, "never")}</select></div>
      </div>
      <p class="hint">${t("TAVERN.Ai.NextHint")}</p>`,
    rejectClose: false,
    classes: ["tavern-dice", "td-skin", "td-app"],
    ok: { label: "TAVERN.Bet.Confirm", callback: (event, button) => readNpcStyle(button.form, "style") }
  });
}
