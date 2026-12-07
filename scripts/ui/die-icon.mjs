/**
 * What is drawn on a die: pips, laid out on a 3×3 grid by CSS (.td-pips--N).
 * The face is also given as text for screen readers (visually hidden).
 * Built only from numbers, so it is safe to insert as HTML.
 */
import { JOKER } from "../core/constants.mjs";

/** HTML for one die face (empty string for "no die yet"). */
export function dieIconHtml(face) {
  if (face === null || face === undefined) return "";
  if (face === JOKER) return `<i class="fas fa-skull"></i>`;
  const value = Number(face);
  if (!Number.isInteger(value) || value < 1 || value > 6) return "";
  const pips = `<span class="td-pip"></span>`.repeat(value);
  return `<span class="td-pips td-pips--${value}" aria-hidden="true">${pips}</span><span class="td-sr">${value}</span>`;
}
