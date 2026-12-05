/**
 * Stakes and the pot. Pure.
 *
 * A stake (what one seat puts in):  { gold: 50, items: [{ id, qty }] }
 * The pot (kept in the session once the game starts):
 *   {
 *     gold: [50, 50],                               gold paid per seat
 *     items: [{ seat, name, img, quantity, data }],  data = the item as it was, ready to recreate
 *     settled: null | "paid" | "refunded",
 *     payouts: [{ seat, gold, items: [names] }]      who got what, for the cards
 *   }
 */

export const MAX_STAKE_GOLD = 1000000;

/** Clean up a stake that came from a dialog (never trusted). */
export function normalizeStake(stake) {
  const gold = Math.max(0, Math.min(MAX_STAKE_GOLD, Math.floor(Number(stake?.gold) || 0)));
  const seen = new Set();
  const items = [];
  for (const entry of Array.isArray(stake?.items) ? stake.items : []) {
    const id = typeof entry?.id === "string" ? entry.id : null;
    const qty = Math.floor(Number(entry?.qty) || 0);
    if (!id || qty < 1 || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, qty });
  }
  return { gold, items };
}

export function emptyPot(seatCount) {
  return { gold: Array(seatCount).fill(0), items: [], settled: null, payouts: [] };
}

export function potGold(pot) {
  return (pot?.gold ?? []).reduce((sum, g) => sum + g, 0);
}

export function potIsEmpty(pot) {
  return !pot || (potGold(pot) === 0 && pot.items.length === 0);
}

/**
 * Who gets what when the game is won. Gold is split evenly between the winners (the first
 * winner gets the remainder); items go to the winners in turn.
 * @returns {{seat: number, gold: number, itemIndexes: number[]}[]}
 */
export function splitPot(pot, winners) {
  if (!winners?.length) return refundPot(pot);
  const total = potGold(pot);
  const share = Math.floor(total / winners.length);
  const shares = winners.map((seat, i) => ({
    seat,
    gold: share + (i === 0 ? total - share * winners.length : 0),
    itemIndexes: []
  }));
  pot.items.forEach((_, index) => shares[index % shares.length].itemIndexes.push(index));
  return shares;
}

/** Everyone gets back what they put in. */
export function refundPot(pot) {
  return pot.gold.map((gold, seat) => ({
    seat,
    gold,
    itemIndexes: pot.items.flatMap((item, index) => (item.seat === seat ? [index] : []))
  })).filter(share => share.gold > 0 || share.itemIndexes.length > 0);
}
