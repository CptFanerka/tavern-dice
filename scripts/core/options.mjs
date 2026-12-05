/**
 * Per-game options chosen when a game starts (e.g. Zonk's target score).
 *
 * A game lists what can be chosen in `optionFields`:
 *   [{ name: "targetScore", labelKey: "...", min: 500, max: 10000, step: 250 }]
 * Only numbers for now. The values come from a player's dialog, so the GM side
 * never trusts them: unknown names are dropped, numbers are clamped and rounded to the step.
 */

/**
 * @param {object} game       registered game
 * @param {object} base       options from world settings / game defaults
 * @param {object} [chosen]   values from the dialog
 * @returns {object}          new options object
 */
export function applyOptionChoices(game, base, chosen = {}) {
  const result = structuredClone(base);
  for (const field of game.optionFields ?? []) {
    const raw = Number(chosen?.[field.name]);
    if (!Number.isFinite(raw)) continue;
    result[field.name] = clampToField(raw, field);
  }
  return result;
}

export function clampToField(value, field) {
  const step = field.step ?? 1;
  const min = field.min ?? -Infinity;
  const max = field.max ?? Infinity;
  const base = Number.isFinite(min) ? min : 0;
  const stepped = base + Math.round((value - base) / step) * step;
  return Math.min(max, Math.max(min, stepped));
}
