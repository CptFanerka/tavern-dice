/**
 * What the game window shows for dice poker. Pure functions: the window asks, the game answers.
 */
const TONES = {
  "TAVERN.Poker.Event.RoundWin": "good",
  "TAVERN.Poker.Event.RoundTie": "neutral"
};

export const pokerUi = {
  /** How to color an event in the "Last move" panel: "good" | "bad" | "neutral" | undefined. */
  eventTone(event) {
    return TONES[event.key];
  },

  /** While an NPC "thinks": the dice it is about to (re)roll. Standing = nothing tumbles. */
  autoPreview(state, seat, action) {
    if (action.type === "roll") return { chosen: [], rollingSlots: [], freshDice: 5 };
    if (action.type === "reroll") return { chosen: [], rollingSlots: action.slots ?? [], freshDice: 0 };
    return { chosen: [], rollingSlots: [], freshDice: 0 };
  },

  /** Rounds won, for the seat header and the chat card. */
  score(state, seat) {
    return `${state.players[seat].roundsWon} / ${state.options.roundsToWin}`;
  },

  /** Compact "Last move" lines: who, the dice as pictures, the hand. */
  recap(event) {
    const { player, faces, hand, count, round } = event.data ?? {};
    const keys = {
      "TAVERN.Poker.Event.Roll": "TAVERN.Poker.Recap.Roll",
      "TAVERN.Poker.Event.Reroll": "TAVERN.Poker.Recap.Reroll",
      "TAVERN.Poker.Event.Stand": "TAVERN.Poker.Recap.Stand",
      "TAVERN.Poker.Event.RoundWin": "TAVERN.Poker.Recap.RoundWin"
    };
    const key = keys[event.key];
    if (!key) return null;
    return { text: { key, data: { player, count, round } }, faces, after: hand };
  },

  /** Every player's five dice are on the table. */
  seatDice(state, seat) {
    return state.players[seat].dice.map((face, slot) => ({
      slot,
      face,
      status: face === null ? "empty" : "live"
    }));
  },

  /** In the reroll phase the player may pick any of their dice. */
  selectable(state, seat) {
    if (seat !== state.current || state.phase !== "reroll") return [];
    return [0, 1, 2, 3, 4];
  },

  preview(state, seat, slots) {
    if (state.phase !== "reroll") return null;
    if (slots.length === 0) return { key: "TAVERN.Poker.Ui.SelectHint" };
    return { key: "TAVERN.Poker.Ui.Selection", data: { count: slots.length } };
  },

  controls(state, seat, slots) {
    if (seat !== state.current) return [];
    if (state.phase === "roll") return [{ labelKey: "TAVERN.Poker.Ui.Roll", action: { type: "roll" } }];
    if (state.phase !== "reroll") return [];
    return [
      { labelKey: "TAVERN.Poker.Ui.Reroll", action: { type: "reroll", slots }, disabled: slots.length === 0 },
      { labelKey: "TAVERN.Poker.Ui.Stand", action: { type: "reroll", slots: [] } }
    ];
  }
};
