/**
 * Compact event lines shared by the game window and the chat card:
 *   who did what · the dice as small squares · a short tail (points, hand)
 *
 * A game can give a compact version of an event through `ui.recap(event)`:
 *   { text: {key, data}, faces?: number[], after?: string | {key, data} }
 * Otherwise the event's own text is used and its `data.faces` are drawn as dice.
 */
import { localizeMessage, describeFace } from "../core/i18n.mjs";
import { escapeHtml as esc } from "../core/html.mjs";
import { dieIconHtml, dieFaceClass } from "./die-icon.mjs";

const CORE_TONES = {
  "TAVERN.Event.Win": "good",
  "TAVERN.Event.Forfeit": "bad",
  "TAVERN.Event.Cancelled": "neutral",
  "TAVERN.Skill.Event.Caught": "bad",
  "TAVERN.Zonk.Event.Penalty": "bad",
  "TAVERN.Poker.Event.Penalty": "bad",
  "TAVERN.Bet.Event.PaidGold": "good",
  "TAVERN.Bet.Event.PaidItems": "good",
  "TAVERN.Bet.Event.PaidGoldItems": "good",
  "TAVERN.Bet.Event.RefundedGold": "neutral",
  "TAVERN.Bet.Event.RefundedItems": "neutral",
  "TAVERN.Bet.Event.RefundedGoldItems": "neutral"
};

/** @returns {{text: string, tone: string, dice: {icon: string, tooltip: string}[], after: string}} */
export function recapLine(event, gameUi, names) {
  const tone = CORE_TONES[event.key] ?? gameUi?.eventTone?.(event) ?? "plain";
  const recap = gameUi?.recap?.(event);
  if (recap) {
    const after = typeof recap.after === "object" && recap.after !== null
      ? localizeMessage(recap.after, names)
      : recap.after ?? "";
    return { text: localizeMessage(recap.text, names), tone, dice: (recap.faces ?? []).map(dieView), after };
  }
  const faces = Array.isArray(event.data?.faces) ? event.data.faces : null;
  const textEvent = faces ? { ...event, data: { ...event.data, faces: [] } } : event;
  return {
    text: localizeMessage(textEvent, names).replace(/:\s+—/gu, " —").replace(/[:\s—-]+$/u, ""),
    tone,
    dice: (faces ?? []).map(dieView),
    after: ""
  };
}

/** A small die (journal, kept combinations): pips, tooltip, and the ready-made HTML. */
export function dieView(face) {
  const icon = dieIconHtml(face);
  const tooltip = describeFace(face);
  return { icon, tooltip, html: `<span class="td-die td-die--mini ${dieFaceClass(face)}" data-tooltip="${esc(tooltip)}">${icon}</span>` };
}

/** The same lines as HTML, for the chat card (which is not a Handlebars template). */
export function recapListHtml(lines) {
  if (lines.length === 0) return "";
  const items = lines.map(line => `
    <li class="td-recent-line td-recent-line--${esc(line.tone)}">
      <span>${esc(line.text)}</span>
      <span class="td-recent-tail">${
        line.dice.map(d => d.html).join("")
      }${line.after ? `<span class="td-recent-after">${esc(line.after)}</span>` : ""}</span>
    </li>`).join("");
  return `<ul class="td-lines">${items}</ul>`;
}

/**
 * Score per seat for headers and the chat card. Uses the game's `ui.score(state, seat)`
 * (a short string like "450 / 1000"); empty if the game has none.
 */
export function seatScore(gameUi, state, seat) {
  return gameUi?.score ? String(gameUi.score(state, seat) ?? "") : "";
}
