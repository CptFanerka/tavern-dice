/**
 * Scoring table in the style of Kingdom Come: Deliverance.
 * Plain data, so it can be stored in a world setting and edited later.
 */
export const DEFAULT_RULES = Object.freeze({
  single: Object.freeze({ 1: 100, 5: 50 }),
  threeOfKind: Object.freeze({ 1: 1000, 2: 200, 3: 300, 4: 400, 5: 500, 6: 600 }),
  // Every die beyond three of a kind multiplies the set value by this number.
  extraDieMultiplier: 2,
  straightLow: 500,   // 1-2-3-4-5
  straightHigh: 750,  // 2-3-4-5-6
  straightFull: 1500  // 1-2-3-4-5-6
});

export const DEFAULT_TARGET_SCORE = 2000;
