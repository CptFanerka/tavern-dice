/**
 * Chat card of a challenge (a whispered message with flags["tavern-dice"].invite).
 * Each client draws it in its own language and shows only the buttons this user may press.
 */
import { getGame } from "../core/registry.mjs";
import { getInvite } from "../core/chat.mjs";
import { seatsToAnswer, seatsToConfirm, hasStakes } from "../core/invites.mjs";
import { requestAnswer, requestCancel, requestConfirm } from "../core/sockets.mjs";
import { escapeHtml as esc } from "../core/html.mjs";
import { openGameWindow } from "./game-window.mjs";
import { pickStake } from "./stake-dialog.mjs";
import { resolveActor } from "../core/actors.mjs";

const ANSWER_KEYS = {
  accepted: "TAVERN.Invite.Answer.Accepted",
  declined: "TAVERN.Invite.Answer.Declined",
  waiting: "TAVERN.Invite.Answer.Waiting"
};

const shownStakePopups = new Set(); // "messageId:seat" — the stakes popup opens once per seat

export function registerInviteCards() {
  // When all stakes are in, pop up a window with everyone's stakes for whoever has to agree.
  Hooks.on("updateChatMessage", message => {
    const invite = getInvite(message);
    if (!invite || invite.status !== "confirming") return;
    for (const seat of seatsToConfirm(invite, game.user)) {
      const key = `${message.id}:${seat}`;
      if (shownStakePopups.has(key)) continue;
      shownStakePopups.add(key);
      openStakesPopup(message, invite, seat).catch(error => console.error("tavern-dice | stakes popup failed", error));
    }
  });

  Hooks.on("renderChatMessageHTML", (message, html) => {
    const invite = getInvite(message);
    if (!invite) return;
    const content = html.querySelector(".message-content");
    if (!content) return;
    content.innerHTML = renderInvite(invite);
    content.querySelectorAll("[data-invite-action]").forEach(button =>
      button.addEventListener("click", () => onButton(message, invite, button)));
  });
}

function renderInvite(invite) {
  const t = key => game.i18n.localize(key);
  const f = (key, data) => game.i18n.format(key, data);
  let gameDef = null;
  try {
    gameDef = getGame(invite.gameId);
  } catch {
    // addon with this game is not active
  }
  const title = gameDef ? t(gameDef.titleKey) : invite.gameId;
  const options = (gameDef?.optionFields ?? [])
    .map(field => `${esc(t(field.labelKey))}: ${esc(invite.options?.[field.name])}`)
    .join(", ");

  const seats = invite.seats.map((seat, i) => {
    const challenger = i === 0 && !invite.inviterIsGM;
    const answer = invite.status === "confirming"
      ? t(invite.confirms?.[i] === true ? "TAVERN.Bet.Agreed" : "TAVERN.Invite.Answer.Waiting")
      : challenger ? t("TAVERN.Invite.Answer.Challenger") : t(ANSWER_KEYS[invite.answers[i] ?? "waiting"]);
    const stakeText = describeStake(invite.stakes?.[i]);
    return `<li><strong>${esc(seat.name)}</strong> — ${esc(answer)}${stakeText ? ` <span class="hint">· ${esc(stakeText)}</span>` : ""}</li>`;
  }).join("");
  const stakeLine = hasStakes(invite) ? `<p><i class="fas fa-coins"></i> ${esc(t("TAVERN.Bet.InviteLine"))}</p>` : "";
  const failLine = (invite.status === "failed" || invite.status === "declined") && invite.failReason
    ? `<p class="td-bet-warning">${esc(f(invite.failReason.key, invite.failReason.data ?? {}))}</p>`
    : "";

  const buttons = [];
  if (invite.status === "pending") {
    for (const seat of seatsToAnswer(invite, game.user)) {
      const name = invite.seats[seat].name;
      buttons.push(button("accept", seat, f("TAVERN.Invite.Button.Accept", { name })));
      if (game.user.isGM && invite.seats[seat].userId === null) {
        buttons.push(button("acceptAuto", seat, f("TAVERN.Invite.Button.AcceptAuto", { name })));
      }
      buttons.push(button("decline", seat, f("TAVERN.Invite.Button.Decline", { name })));
    }
    if (game.user.isGM || game.user.id === invite.inviterUserId) {
      buttons.push(button("cancel", null, t("TAVERN.Invite.Button.Cancel")));
    }
  } else if (invite.status === "confirming") {
    for (const seat of seatsToConfirm(invite, game.user)) {
      const name = invite.seats[seat].name;
      buttons.push(button("agree", seat, f("TAVERN.Bet.AgreeFor", { name })));
      buttons.push(button("refuse", seat, f("TAVERN.Bet.RefuseFor", { name })));
    }
    if (game.user.isGM || game.user.id === invite.inviterUserId) {
      buttons.push(button("cancel", null, t("TAVERN.Invite.Button.Cancel")));
    }
  } else if (invite.status === "started" && invite.gameMessageId) {
    buttons.push(button("open", null, t("TAVERN.Ui.Open")));
  }

  return `
    <div class="tavern-dice-invite">
      <h3>${esc(f("TAVERN.Invite.Title", { game: title }))}</h3>
      <p>${esc(invite.inviterIsGM
        ? f("TAVERN.Invite.TextGM", { game: title })
        : f("TAVERN.Invite.Text", { player: invite.seats[0].name, game: title }))}</p>
      ${options ? `<p>${options}</p>` : ""}
      ${stakeLine}
      <ul>${seats}</ul>
      <p><strong>${esc(t(`TAVERN.Invite.Status.${invite.status}`))}</strong></p>
      ${failLine}
      ${buttons.join("")}
    </div>`;
}

/** A window with all stakes: "Agree" or "Refuse" for this seat. Not awaited by anything. */
async function openStakesPopup(message, invite, seat) {
  const f = (key, data) => game.i18n.format(key, data);
  const rows = invite.seats.map((s, i) => `
    <tr><td><strong>${esc(s.name)}</strong></td><td>${esc(describeStake(invite.stakes?.[i]) || "—")}</td></tr>`).join("");
  const content = `
    <div class="tavern-dice td-rules">
      <p>${esc(game.i18n.localize("TAVERN.Bet.ConfirmText"))}</p>
      <table>${rows}</table>
    </div>`;
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: f("TAVERN.Bet.ConfirmTitle", { name: invite.seats[seat].name }), icon: "fas fa-coins" },
    position: { width: 460 },
    content,
    rejectClose: false,
    buttons: [
      { action: "agree", label: "TAVERN.Bet.Agree", icon: "fas fa-check", default: true },
      { action: "refuse", label: "TAVERN.Bet.Refuse", icon: "fas fa-xmark" }
    ]
  });
  if (answer !== "agree" && answer !== "refuse") return; // closed: the card still has the buttons
  const current = getInvite(game.messages.get(message.id));
  if (!current || !seatsToConfirm(current, game.user).includes(seat)) return; // answered elsewhere meanwhile
  await requestConfirm({ messageId: message.id, seat, agree: answer === "agree" });
}

/** How well should this NPC play? Returns a level ("proficiency" = by its dice set proficiency) or null. */
async function pickAiLevel(name) {
  const t = key => game.i18n.localize(key);
  const options = ["proficiency", "novice", "average", "expert"]
    .map(level => `<option value="${level}">${esc(t(`TAVERN.Ai.${level[0].toUpperCase()}${level.slice(1)}`))}</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format("TAVERN.Ai.Title", { name }), icon: "fas fa-robot" },
    content: `<div class="form-group"><label>${esc(t("TAVERN.Ai.Level"))}</label>
      <div class="form-fields"><select name="aiLevel">${options}</select></div></div>`,
    rejectClose: false,
    ok: { label: "TAVERN.Bet.Confirm", callback: (event, button) => button.form.elements.aiLevel.value }
  });
}

/** "20 gp, Sword +1, Potion ×2" for one seat's stake. */
function describeStake(stake) {
  if (!stake) return "";
  const parts = [];
  if (stake.gold > 0) parts.push(`${stake.gold} ${game.i18n.localize("TAVERN.Bet.Gp")}`);
  for (const item of stake.items ?? []) parts.push(item.qty > 1 ? `${item.name} ×${item.qty}` : item.name);
  return parts.join(", ");
}

function button(action, seat, label) {
  return `<button type="button" data-invite-action="${action}" ${seat === null ? "" : `data-seat="${seat}"`}>${esc(label)}</button>`;
}

async function onButton(message, invite, button) {
  const action = button.dataset.inviteAction;
  const seat = Number(button.dataset.seat);
  if (action === "open") return openGameWindow(invite.gameMessageId);
  if (action === "agree" || action === "refuse") {
    button.disabled = true;
    return requestConfirm({ messageId: message.id, seat, agree: action === "agree" });
  }
  if (action === "cancel") {
    button.disabled = true; // the card is redrawn when the GM saves it
    return requestCancel({ messageId: message.id });
  }
  const accept = action !== "decline";
  let stake = { gold: 0, items: [] };
  if (accept && hasStakes(invite)) {
    // A game for stakes: accepting = choosing your own stake (any gold, any of your items).
    const actor = resolveActor(invite.seats[seat].actorId);
    if (actor) {
      const others = invite.stakes
        .map((other, i) => (other ? `${invite.seats[i].name}: ${describeStake(other) || "—"}` : null))
        .filter(Boolean).join("; ");
      stake = await pickStake(actor, { others: others ? game.i18n.format("TAVERN.Bet.OthersPut", { list: others }) : "" });
      if (stake === null) return; // closed: no answer yet
    }
  }
  let aiLevel = "proficiency";
  if (action === "acceptAuto") {
    aiLevel = await pickAiLevel(invite.seats[seat].name);
    if (aiLevel === null) return;
  }
  button.disabled = true;
  return requestAnswer({
    messageId: message.id, seat, accept, auto: action === "acceptAuto", aiLevel, gold: stake.gold, items: stake.items
  });
}

