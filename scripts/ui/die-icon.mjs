/**
 * What is written on a die in the window: the number, or a skull for the joker.
 * Built only from numbers, so it is safe to insert as HTML.
 */
import { JOKER } from "../core/constants.mjs";

/** HTML for one die face (empty string for "no die yet"). */
export function dieIconHtml(face) {
  if (face === null || face === undefined) return "";
  if (face === JOKER) return `<i class="fas fa-skull"></i>`;
  return String(Number(face));
}
