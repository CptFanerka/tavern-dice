/**
 * Dice poker hands (as in The Witcher), five dice.
 *
 * From weakest to strongest:
 *   nothing < pair < two pairs < three of a kind < small straight (1-5)
 *   < big straight (2-6) < full house < four of a kind < five of a kind
 *
 * Equal hands are compared by their dice: first the dice in the combination
 * (bigger group first, then higher face), then the remaining dice from high to low.
 * A joker face counts as whatever value makes the hand best.
 */
import { JOKER } from "../../core/constants.mjs";

export const HAND_TYPES = Object.freeze([
  "nothing", "pair", "twoPairs", "three", "straightLow", "straightHigh", "fullHouse", "four", "five"
]);

/**
 * @param {number[]} faces  exactly five faces
 * @returns {{rank: number, type: string, key: number[]}}  rank = index in HAND_TYPES
 */
export function evaluateHand(faces) {
  const fixed = faces.filter(face => face !== JOKER);
  const jokers = faces.length - fixed.length;
  let best = null;
  for (const assignment of assignments(jokers)) {
    const hand = evaluatePlain([...fixed, ...assignment]);
    if (best === null || compareHands(hand, best) > 0) best = hand;
  }
  return best;
}

/** > 0 if a beats b, < 0 if b beats a, 0 for a tie. */
export function compareHands(a, b) {
  if (a.rank !== b.rank) return a.rank - b.rank;
  for (let i = 0; i < Math.max(a.key.length, b.key.length); i++) {
    const diff = (a.key[i] ?? 0) - (b.key[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** A hand as a localizable message. */
export function handMessage(hand) {
  return { key: `TAVERN.Poker.Hand.${hand.type}` };
}

// ---------------------------------------------------------------------------

function evaluatePlain(faces) {
  const counts = new Map();
  for (const face of faces) counts.set(face, (counts.get(face) ?? 0) + 1);

  // Groups sorted: bigger group first, then higher face.
  const groups = [...counts.entries()]
    .map(([face, count]) => ({ face, count }))
    .sort((x, y) => y.count - x.count || y.face - x.face);
  const shape = groups.map(g => g.count).join("");
  // Key: every die, ordered by its group (so pairs come before kickers).
  const key = groups.flatMap(g => Array(g.count).fill(g.face));

  const sorted = [...faces].sort((x, y) => x - y).join("");
  if (shape === "5") return hand("five", key);
  if (shape === "41") return hand("four", key);
  if (shape === "32") return hand("fullHouse", key);
  if (sorted === "23456") return hand("straightHigh", []);
  if (sorted === "12345") return hand("straightLow", []);
  if (shape === "311") return hand("three", key);
  if (shape === "221") return hand("twoPairs", key);
  if (shape === "2111") return hand("pair", key);
  return hand("nothing", key);
}

function hand(type, key) {
  return { rank: HAND_TYPES.indexOf(type), type, key };
}

/** Every multiset of `size` faces 1–6. */
function* assignments(size, minFace = 1) {
  if (size === 0) {
    yield [];
    return;
  }
  for (let face = minFace; face <= 6; face++) {
    for (const rest of assignments(size - 1, face)) yield [face, ...rest];
  }
}
