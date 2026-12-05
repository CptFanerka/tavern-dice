/**
 * A move that breaks the rules (wrong turn, non-scoring dice, ...).
 * Carries a localization key instead of text, so each client can show it
 * in its own language: game.i18n.format(error.key, error.data).
 */
export class RuleError extends Error {
  constructor(key, data = {}) {
    super(key);
    this.name = "RuleError";
    this.key = key;
    this.data = data;
  }
}

/** Common checks every game does before applying a move. */
export function assertCanAct(state, player, actionType, allowedActions) {
  if (state.phase === "over") throw new RuleError("TAVERN.Error.GameOver");
  if (state.current !== player) throw new RuleError("TAVERN.Error.NotYourTurn");
  if (!allowedActions.includes(actionType)) throw new RuleError("TAVERN.Error.ActionNotAllowed");
}
