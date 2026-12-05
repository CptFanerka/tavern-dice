export const MODULE_ID = "tavern-dice";

/** Die face value used for the joker ("devil's head"): counts as any value 1–6. */
export const JOKER = 0;

/** Hook fired once during "setup". Addons register their games from it. */
export const REGISTER_HOOK = "tavern-dice.registerGames";

/** Fired on a client when one of its own requests was rejected (lets windows unlock their buttons). */
export const REQUEST_FAILED_HOOK = "tavern-dice.requestFailed";
