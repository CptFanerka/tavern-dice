/**
 * Game registry. Built-in games and addon games register the same way.
 *
 * A game is a plain object (see docs/ADDONS.md for the full contract):
 *
 *   id               unique string, e.g. "zonk"; addons should prefix it: "my-addon.liars-dice"
 *   titleKey         localization key of the game name
 *   players          { min, max }
 *   diceCount        dice per player (size of each player's dice set)
 *   defaultOptions   plain object, e.g. { targetScore: 2000 }
 *   optionFields     (optional) numbers chosen when a game starts, see core/options.mjs
 *   card             (optional) { taglineKey, factsKey, cover: "felt" | "wood" } for the "New game" menu
 *   createState({ playerCount, options })            -> state (JSON-serializable)
 *   getAllowedActions(state, player)                 -> string[] of action types
 *   applyAction(state, player, action, roll)         -> { state, events }
 *   advise(state, player)                            -> action | null
 *   getResult(state)                                 -> null while playing, { winners: number[] } when over
 *
 * Rules code must be pure: no Foundry globals, no Math.random. Dice come only from `roll`.
 */
const REQUIRED_FUNCTIONS = ["createState", "getAllowedActions", "applyAction", "advise", "getResult"];

const games = new Map();

export function registerGame(game) {
  validateGame(game);
  if (games.has(game.id)) throw new Error(`Game "${game.id}" is already registered`);
  games.set(game.id, Object.freeze({ ...game }));
}

export function getGame(id) {
  const game = games.get(id);
  if (!game) throw new Error(`Unknown game "${id}"`);
  return game;
}

export function listGames() {
  return [...games.values()];
}

/** For tests only. */
export function clearRegistry() {
  games.clear();
}

function validateGame(game) {
  const problems = [];
  if (typeof game?.id !== "string" || game.id.length === 0) problems.push("id must be a non-empty string");
  if (typeof game?.titleKey !== "string") problems.push("titleKey must be a string");
  if (!Number.isInteger(game?.players?.min) || !Number.isInteger(game?.players?.max) || game.players.min < 1
      || game.players.max < game.players.min) {
    problems.push("players must be { min, max } with 1 <= min <= max");
  }
  if (!Number.isInteger(game?.diceCount) || game.diceCount < 1) problems.push("diceCount must be a positive integer");
  if (typeof game?.defaultOptions !== "object" || game.defaultOptions === null) problems.push("defaultOptions must be an object");
  if (game?.optionFields !== undefined && !Array.isArray(game.optionFields)) problems.push("optionFields must be an array");
  for (const name of REQUIRED_FUNCTIONS) {
    if (typeof game?.[name] !== "function") problems.push(`${name} must be a function`);
  }
  if (problems.length > 0) {
    throw new Error(`Invalid game "${game?.id ?? "?"}": ${problems.join("; ")}`);
  }
}
