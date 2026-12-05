import { test } from "node:test";
import assert from "node:assert/strict";
import { payCoins, canPay, addGold, totalInCp } from "../scripts/core/coins.mjs";
import { normalizeStake, splitPot, refundPot, emptyPot, potGold } from "../scripts/core/stakes.mjs";

test("paying with gold, then other coins, with change", () => {
  assert.deepEqual(payCoins({ pp: 0, gp: 120, ep: 0, sp: 0, cp: 0 }, 50), { pp: 0, gp: 70, ep: 0, sp: 0, cp: 0 });
  // 3 gp + 1 pp for 10 gp: 3 gp, then a platinum with 3 gp change
  assert.deepEqual(payCoins({ pp: 1, gp: 3, ep: 0, sp: 0, cp: 0 }, 10), { pp: 0, gp: 3, ep: 0, sp: 0, cp: 0 });
  // only silver and copper
  assert.deepEqual(payCoins({ pp: 0, gp: 0, ep: 0, sp: 25, cp: 7 }, 2), { pp: 0, gp: 0, ep: 0, sp: 5, cp: 7 });
  // electrum makes change in silver
  assert.deepEqual(payCoins({ pp: 0, gp: 0, ep: 1, sp: 0, cp: 0 }, 0.3), { pp: 0, gp: 0, ep: 0, sp: 2, cp: 0 });
  assert.equal(payCoins({ pp: 0, gp: 4, ep: 0, sp: 9, cp: 0 }, 5), null, "not enough");
  assert.equal(canPay({ gp: 4, sp: 10 }, 5), true);
});

test("paying never creates or loses money", () => {
  for (let i = 0; i < 500; i++) {
    const purse = { pp: rnd(5), gp: rnd(50), ep: rnd(5), sp: rnd(50), cp: rnd(50) };
    const gold = rnd(80);
    const after = payCoins(purse, gold);
    if (totalInCp(purse) < gold * 100) assert.equal(after, null);
    else {
      assert.equal(totalInCp(after), totalInCp(purse) - gold * 100);
      assert.ok(Object.values(after).every(n => n >= 0));
    }
  }
});

test("adding gold", () => {
  assert.deepEqual(addGold({ gp: 3 }, 7), { pp: 0, gp: 10, ep: 0, sp: 0, cp: 0 });
});

test("stakes from a dialog are cleaned", () => {
  assert.deepEqual(normalizeStake({ gold: "12.7", items: [{ id: "a", qty: 2 }, { id: "a", qty: 1 }, { id: "b", qty: 0 }, { qty: 1 }] }),
    { gold: 12, items: [{ id: "a", qty: 2 }] });
  assert.deepEqual(normalizeStake(null), { gold: 0, items: [] });
  assert.equal(normalizeStake({ gold: -5 }).gold, 0);
});

test("the winner takes the pot; a refund gives everyone their own", () => {
  const pot = emptyPot(3);
  pot.gold = [50, 50, 50];
  pot.items = [{ seat: 0, name: "Sword" }, { seat: 2, name: "Ring" }, { seat: 2, name: "Potion" }];
  assert.equal(potGold(pot), 150);
  assert.deepEqual(splitPot(pot, [1]), [{ seat: 1, gold: 150, itemIndexes: [0, 1, 2] }]);
  assert.deepEqual(splitPot(pot, [0, 2]), [{ seat: 0, gold: 75, itemIndexes: [0, 2] }, { seat: 2, gold: 75, itemIndexes: [1] }]);
  assert.deepEqual(refundPot(pot), [
    { seat: 0, gold: 50, itemIndexes: [0] },
    { seat: 1, gold: 50, itemIndexes: [] },
    { seat: 2, gold: 50, itemIndexes: [1, 2] }
  ]);
});

function rnd(n) {
  return Math.floor(Math.random() * (n + 1));
}
