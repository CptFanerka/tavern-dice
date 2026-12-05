/**
 * Localization helpers.
 *
 * Rule for the whole module: game state and chat messages store keys and data,
 * never finished text. Text is built on each client in its own language.
 *
 * A message looks like { key: "TAVERN.Zonk.Event.Bank", data: { player: 0, points: 450 } }.
 * Data conventions shared by all games:
 *   player  — a player index; replaced with that player's name
 *   faces   — an array of die faces; shown as "1 5 3", the joker by its localized name
 *   { key, data } — a nested message (e.g. a combination name), localized first
 *   an array of nested messages — each localized, joined with ", "
 */
import { JOKER } from "./constants.mjs";

/**
 * @param {{key: string, data?: object}} message
 * @param {string[]} playerNames  names by player index
 */
export function localizeMessage(message, playerNames = []) {
  const data = {};
  for (const [name, value] of Object.entries(message.data ?? {})) {
    if (name === "player") data.player = playerNames[value] ?? String(value);
    else if (name === "faces") data.faces = value.map(describeFace).join(" ");
    else data[name] = localizeValue(value, playerNames);
  }
  return game.i18n.format(message.key, data);
}

/** Label for a die face; the joker gets its own localized name. */
export function describeFace(face) {
  if (face === null || face === undefined) return "·";
  return face === JOKER ? game.i18n.localize("TAVERN.Die.Joker") : String(face);
}

function localizeValue(value, playerNames) {
  if (Array.isArray(value)) return value.map(v => localizeValue(v, playerNames)).join(", ");
  if (value && typeof value === "object" && typeof value.key === "string") return localizeMessage(value, playerNames);
  return value;
}
