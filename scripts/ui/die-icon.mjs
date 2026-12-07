/**
 * How a die face is drawn. The pips are the die's own background (CSS class td-face-N, radial
 * gradients), not elements inside it: a die is often a <button>, and themes lay out and color
 * button contents their own way. The number is kept as text for screen readers only.
 * Built only from numbers, so it is safe to insert as HTML.
 */
import { JOKER } from "../core/constants.mjs";

function faceNumber(face) {
  const value = Number(face);
  return face !== null && face !== undefined && Number.isInteger(value) && value >= 1 && value <= 6 ? value : null;
}

/** CSS class that draws the pips of a face ("" for no die yet). */
export function dieFaceClass(face) {
  const value = faceNumber(face);
  return value ? `td-face-${value}` : "";
}

/** Inner HTML of a die: the face for screen readers (a skull for the joker). */
export function dieIconHtml(face) {
  if (face === JOKER) return `<i class="fas fa-skull"></i>`;
  const value = faceNumber(face);
  return value ? `<span class="td-sr">${value}</span>` : "";
}
