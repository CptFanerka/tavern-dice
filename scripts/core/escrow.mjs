/**
 * The bank: takes stakes from characters when a game starts and gives them out when it ends.
 * Runs only on the active GM's client (players can't change other people's characters).
 *
 *   start      — check that everyone still has their gold and items, then take them:
 *                coins are paid with change (core/coins.mjs), items are removed (or their quantity
 *                lowered) and kept in the pot as data, ready to be recreated on someone else.
 *   finished   — the winner(s) get the whole pot (gold split evenly, items in turn).
 *   cancelled  — the GM ended the game: everyone gets back what they put in.
 *
 * Stakes live in dnd5e: actor.system.currency, item.system.quantity.
 */
import { RuleError } from "./errors.mjs";
import { resolveActor } from "./actors.mjs";
import { canPay, payCoins, addGold } from "./coins.mjs";
import { emptyPot, splitPot, refundPot, potIsEmpty } from "./stakes.mjs";

/** Item types a character can bet. Containers are left out (they would carry other items along). */
const STAKEABLE_TYPES = new Set(["weapon", "equipment", "consumable", "tool", "loot"]);

/** Items of a character that can be put on the table: [{ id, name, img, quantity }]. */
export function stakeableItems(actor) {
  return (actor?.items ?? [])
    .filter(isStakeable)
    .map(item => ({ id: item.id, name: item.name, img: item.img, quantity: itemQuantity(item) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Can this character still put in this stake? Throws a RuleError naming the problem.
 * Used when a stake is offered (early warning) and again right before taking it.
 */
export function checkStake(actor, stake) {
  if (!stake) return;
  if (!actor) throw new RuleError("TAVERN.Error.UnknownActor");
  if (stake.gold > 0 && !canPay(actor.system?.currency, stake.gold)) {
    throw new RuleError("TAVERN.Bet.Error.NoGold", { name: actor.name, gold: stake.gold });
  }
  for (const entry of stake.items ?? []) {
    const item = actor.items.get(entry.id);
    if (!item || !isStakeable(item) || entry.qty > itemQuantity(item)) {
      throw new RuleError("TAVERN.Bet.Error.NoItem", { name: actor.name, item: item?.name ?? entry.name ?? "?" });
    }
  }
}

/**
 * Take everyone's stake. Checks all seats first, so either everyone pays or nobody does.
 * @param {{actorId: string}[]} seats
 * @param {Array<{gold: number, items: {id, qty}[]}|null>} stakes  per seat
 * @returns {Promise<object>} the pot
 */
export async function collectStakes(seats, stakes) {
  const actors = seats.map(seat => resolveActor(seat.actorId)); // an unlinked token pays from its own purse
  stakes.forEach((stake, i) => checkStake(actors[i], stake));

  const pot = emptyPot(seats.length);
  for (const [i, stake] of stakes.entries()) {
    if (!stake) continue;
    const actor = actors[i];
    if (stake.gold > 0) {
      await actor.update({ "system.currency": payCoins(actor.system.currency, stake.gold) });
      pot.gold[i] = stake.gold;
    }
    for (const entry of stake.items ?? []) {
      const item = actor.items.get(entry.id);
      const data = item.toObject();
      delete data._id;
      if (data.system) data.system.quantity = entry.qty;
      pot.items.push({ seat: i, name: item.name, img: item.img, quantity: entry.qty, data });
      const left = itemQuantity(item) - entry.qty;
      if (left > 0) await item.update({ "system.quantity": left });
      else await item.delete();
    }
  }
  return pot;
}

/**
 * Give out the pot of a game that has ended. Returns the new pot (settled, with payouts),
 * or null if there is nothing to do (no stakes, already settled, game still running).
 */
export async function settlePot(session) {
  const pot = session.pot;
  if (!pot || pot.settled || potIsEmpty(pot)) return null;
  if (session.status !== "finished" && session.status !== "cancelled") return null;

  const won = session.status === "finished" && session.winners?.length > 0;
  const shares = won ? splitPot(pot, session.winners) : refundPot(pot);
  const payouts = [];
  for (const share of shares) {
    const actor = resolveActor(session.seats[share.seat]?.actorId); // the token itself, not its sidebar original
    if (!actor) {
      console.warn(`tavern-dice | seat ${share.seat}: character not found, its share stays undelivered`, share);
      continue;
    }
    if (share.gold > 0) await actor.update({ "system.currency": addGold(actor.system.currency, share.gold) });
    const items = share.itemIndexes.map(index => pot.items[index]);
    await giveItems(actor, items);
    payouts.push({ seat: share.seat, gold: share.gold, items: items.map(item => `${item.name}${item.quantity > 1 ? ` ×${item.quantity}` : ""}`) });
  }
  return { ...pot, settled: won ? "paid" : "refunded", payouts };
}

/**
 * Put items on a character. If they already have the same item (same name and type, e.g. the rest
 * of a stack of potions that was split for the bet), the quantity is added to it instead of a new copy.
 */
async function giveItems(actor, items) {
  const toCreate = [];
  for (const item of items) {
    const same = actor.items.find(own => own.name === item.data.name && own.type === item.data.type);
    if (same && item.data.system?.quantity !== undefined) {
      await same.update({ "system.quantity": itemQuantity(same) + item.quantity });
    } else {
      toCreate.push(item.data);
    }
  }
  if (toCreate.length > 0) await actor.createEmbeddedDocuments("Item", toCreate);
}

/** Real things only: a monster's bite or natural armor is a "weapon"/"equipment" item but can't be bet. */
function isStakeable(item) {
  return STAKEABLE_TYPES.has(item.type) && item.system?.type?.value !== "natural";
}

function itemQuantity(item) {
  const quantity = Number(item.system?.quantity);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
}
