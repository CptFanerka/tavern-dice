/**
 * Chat messages as game storage.
 *
 * Every game lives in one chat message: the session is in the message flag
 * flags["tavern-dice"].session. Only the active GM writes it; Foundry then
 * syncs the message to every client, and each client draws the card itself,
 * in its own language (renderChatMessageHTML hook).
 *
 * The card has an "Open" button; its click handler is attached in ui/game-window.mjs.
 */
import { MODULE_ID } from "./constants.mjs";
import { getGame } from "./registry.mjs";
import { localizeMessage } from "./i18n.mjs";
import { escapeHtml } from "./html.mjs";
import { potGold, potIsEmpty } from "./stakes.mjs";
import { recapLine, recapListHtml, seatScore } from "../ui/recap.mjs";

const LOG_LINES_ON_CARD = 8;

export function getSession(message) {
  return message?.getFlag(MODULE_ID, "session") ?? null;
}

export function getInvite(message) {
  return message?.getFlag(MODULE_ID, "invite") ?? null;
}

export async function saveInvite(message, invite) {
  await message.update({ [`flags.${MODULE_ID}.invite`]: invite });
}

/** Newest chat message with a running game, or null. */
export function findLatestActiveMessage() {
  const messages = game.messages.contents;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (getSession(messages[i])?.status === "active") return messages[i];
  }
  return null;
}

export async function createSessionMessage(session) {
  return ChatMessage.implementation.create({
    content: `<div class="tavern-dice-card"></div>`,
    flags: { [MODULE_ID]: { session } }
  });
}

/**
 * Save a new version of the session.
 * Foundry merges flag objects on update; arrays are replaced whole. Session and game
 * states keep the same set of keys for their whole life, so merging gives the new state.
 */
export async function saveSession(message, session) {
  await message.update({ [`flags.${MODULE_ID}.session`]: session });
}

export function registerChatRendering() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const session = getSession(message);
    if (!session) return;
    const content = html.querySelector(".message-content");
    if (content) content.innerHTML = renderCard(session);
  });
}

function potLine(pot) {
  if (!pot || potIsEmpty(pot)) return "";
  const parts = [];
  if (potGold(pot) > 0) parts.push(`${potGold(pot)} ${game.i18n.localize("TAVERN.Bet.Gp")}`);
  for (const item of pot.items) parts.push(item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name);
  return `<p class="td-pot"><i class="fas fa-coins"></i> ${escapeHtml(game.i18n.localize("TAVERN.Bet.Pot"))}: ${escapeHtml(parts.join(", "))}</p>`;
}

/**
 * Compact card: scoreboard, whose turn / who won, the latest move as dice,
 * the rest of the game folded under "History".
 */
function renderCard(session) {
  const names = session.seats.map(seat => seat.name);
  let gameDef = null;
  try {
    gameDef = getGame(session.gameId);
  } catch {
    // The addon with this game is not active; still show what we can.
  }
  const gameUi = gameDef?.ui ?? null;
  const t = message => escapeHtml(localizeMessage(message, names));
  const title = gameDef ? game.i18n.localize(gameDef.titleKey) : session.gameId;
  const active = session.status === "active";

  const scores = session.seats.map((seat, i) => {
    const isCurrent = active && session.state.current === i;
    const isWinner = session.winners?.includes(i);
    const classes = ["td-card-seat", isCurrent ? "td-card-seat--current" : "", isWinner ? "td-card-seat--winner" : "",
      seat.forfeited ? "td-card-seat--out" : ""].filter(Boolean).join(" ");
    const icon = isWinner ? `<i class="fas fa-crown"></i>` : isCurrent ? `<i class="fas fa-caret-right"></i>` : "";
    return `<li class="${classes}"><span>${icon} ${escapeHtml(seat.name)}</span><span>${escapeHtml(seatScore(gameUi, session.state, i))}</span></li>`;
  }).join("");

  const last = (session.lastEvents ?? []).map(event => recapLine(event, gameUi, names));
  const history = session.log.map(event => recapLine(event, gameUi, names));

  return `
    <div class="tavern-dice tavern-dice-card">
      <h3>${escapeHtml(title)}</h3>
      <ul class="td-lines td-card-scores">${scores}</ul>
      ${potLine(session.pot)}
      ${active ? "" : `<p class="td-status">${t({ key: session.status === "cancelled" ? "TAVERN.Card.Cancelled" : "TAVERN.Card.Finished" })}</p>`}
      ${last.length ? `<div class="td-recent">${recapListHtml(last.slice(-4))}</div>` : ""}
      ${history.length > last.length ? `
        <details class="td-card-history">
          <summary>${escapeHtml(game.i18n.localize("TAVERN.Card.History"))}</summary>
          ${recapListHtml(history)}
        </details>` : ""}
      <button type="button" data-tavern-open>${escapeHtml(game.i18n.localize("TAVERN.Ui.Open"))}</button>
    </div>`;
}


