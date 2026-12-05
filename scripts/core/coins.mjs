/**
 * D&D 5e coins. Pure: works on a plain currency object { pp, gp, ep, sp, cp }.
 * Stakes are counted in gold pieces; a character pays with whatever coins they have,
 * and gets change back like at a counter.
 */
export const COIN_VALUES_CP = Object.freeze({ pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 });

export function totalInCp(currency) {
  return Object.entries(COIN_VALUES_CP).reduce((sum, [coin, value]) => sum + (Number(currency?.[coin]) || 0) * value, 0);
}

/** Does this purse hold at least `gold` gp in total? */
export function canPay(currency, gold) {
  return totalInCp(currency) >= Math.round(gold * 100);
}

/**
 * Pay `gold` gp. Returns the new purse, or null if there is not enough money.
 * 1. coins that fit without change: gold first, then electrum, silver, copper, platinum;
 * 2. what is left is smaller than any coin still in the purse, so one more coin
 *    (the smallest such) is paid and the change comes back as gp / sp / cp.
 */
export function payCoins(currency, gold) {
  let need = Math.round(gold * 100);
  if (need <= 0) return { ...normalize(currency) };
  if (totalInCp(currency) < need) return null;

  const purse = normalize(currency);
  for (const coin of ["gp", "ep", "sp", "cp", "pp"]) {
    const take = Math.min(purse[coin], Math.floor(need / COIN_VALUES_CP[coin]));
    purse[coin] -= take;
    need -= take * COIN_VALUES_CP[coin];
  }
  if (need > 0) {
    const coin = ["cp", "sp", "ep", "gp", "pp"].find(c => purse[c] > 0 && COIN_VALUES_CP[c] >= need);
    purse[coin] -= 1;
    let change = COIN_VALUES_CP[coin] - need;
    for (const back of ["gp", "sp", "cp"]) {
      const count = Math.floor(change / COIN_VALUES_CP[back]);
      purse[back] += count;
      change -= count * COIN_VALUES_CP[back];
    }
  }
  return purse;
}

/** Add `gold` gp to a purse. */
export function addGold(currency, gold) {
  const purse = normalize(currency);
  purse.gp += gold;
  return purse;
}

function normalize(currency) {
  const purse = {};
  for (const coin of Object.keys(COIN_VALUES_CP)) purse[coin] = Math.max(0, Math.floor(Number(currency?.[coin]) || 0));
  return purse;
}
