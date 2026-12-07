/**
 * "Your stake" dialog: how much gold you put in (your own amount) and which items of your character.
 * Used by the challenger (after the challenge dialog) and by everyone who accepts a game for stakes.
 *
 * Returns { gold, items: [{ id, qty, name }] }, or null if the dialog was closed (= don't go on).
 * The GM's client checks everything again before taking the stake.
 */
import { escapeHtml as esc } from "../core/html.mjs";
import { totalInCp } from "../core/coins.mjs";
import { stakeableItems } from "../core/escrow.mjs";

export async function pickStake(actor, { gold = 0, confirmLabel = "TAVERN.Bet.Confirm", others = "" } = {}) {
  const t = key => game.i18n.localize(key);
  const f = (key, data) => game.i18n.format(key, data);
  const items = stakeableItems(actor);
  const purseGold = Math.floor(totalInCp(actor.system?.currency) / 100);

  const goldLine = `
    ${others ? `<p class="td-muted">${esc(others)}</p>` : ""}
    <div class="td-panel td-bet-gold">
      <i class="fas fa-coins"></i>
      <label for="td-stake-gold">${esc(t("TAVERN.Bet.YourGold"))}</label>
      <input type="number" id="td-stake-gold" name="stakeGold" value="${Math.max(0, Math.floor(gold))}" min="0" max="${purseGold}" step="1">
      <span class="td-muted">${esc(f("TAVERN.Bet.Purse", { purse: purseGold }))}</span>
    </div>`;

  const rows = items.map(item => `
    <li class="td-bet-item">
      <label class="td-bet-item-pick">
        <input type="checkbox" class="td-hidden-check" data-item-id="${esc(item.id)}" data-item-name="${esc(item.name)}">
        <img src="${esc(item.img)}" alt="">
        <span class="td-bet-item-name">${esc(item.name)}</span>
        <span class="td-pick-mark" aria-hidden="true"></span>
      </label>
      ${item.quantity > 1 ? `<input type="number" data-item-qty="${esc(item.id)}" value="1" min="1" max="${item.quantity}" step="1">
        <span class="td-muted">/ ${item.quantity}</span>` : ""}
    </li>`).join("");

  const content = `
    <div class="td-bet">
      ${goldLine}
      <span class="td-caps">${esc(t("TAVERN.Bet.ItemsTitle"))}</span>
      ${items.length ? `<ul class="td-panel td-bet-items">${rows}</ul>` : `<p class="td-muted">${esc(t("TAVERN.Bet.NoItems"))}</p>`}
    </div>`;

  return foundry.applications.api.DialogV2.prompt({
    window: { title: f("TAVERN.Bet.Title", { name: actor.name }), icon: "fas fa-coins" },
    position: { width: 460 },
    content,
    rejectClose: false,
    classes: ["tavern-dice", "td-skin", "td-app"],
    ok: {
      label: confirmLabel,
      icon: "fas fa-check",
      callback: (event, button) => ({
        gold: Math.max(0, Math.floor(Number(button.form.elements.stakeGold?.value) || 0)),
        items: readItems(button.form)
      })
    }
  });
}

function readItems(form) {
  const result = [];
  for (const box of form.querySelectorAll("input[data-item-id]")) {
    if (!box.checked) continue;
    const qtyInput = form.querySelector(`input[data-item-qty="${CSS.escape(box.dataset.itemId)}"]`);
    result.push({ id: box.dataset.itemId, name: box.dataset.itemName, qty: Number(qtyInput?.value ?? 1) || 1 });
  }
  return result;
}
