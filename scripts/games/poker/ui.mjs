/**
 * What the game window shows for dice poker. Pure functions: the window asks, the game answers.
 */
import { evaluateHand, handMessage } from "./hands.mjs";

const ICONS = {
  "TAVERN.Poker.Event.Roll": "fa-dice",
  "TAVERN.Poker.Event.Reroll": "fa-rotate",
  "TAVERN.Poker.Event.Stand": "fa-hand",
  "TAVERN.Poker.Event.RoundWin": "fa-trophy",
  "TAVERN.Poker.Event.RoundTie": "fa-scale-balanced"
};
const TONES = {
  "TAVERN.Poker.Event.RoundWin": "good",
  "TAVERN.Poker.Event.RoundTie": "neutral"
};

export const pokerUi = {
  /** "rows": every player has a row on the table with their dice and their hand, to compare. */
  layout: "rows",
  /** Selected dice are the ones you throw again: a frame with a reroll mark. */
  selectionMark: "reroll",

  eventIcon(event) {
    return ICONS[event.key];
  },

  /** Rounds won, as tokens: { value, of }. */
  scoreParts(state, seat) {
    return { value: state.players[seat].roundsWon, of: state.options.roundsToWin };
  },

  /** Round number and what wins the game, for the bar above the table. */
  tableInfo(state) {
    return {
      round: state.round,
      goal: { key: "TAVERN.Poker.Ui.Goal", data: { rounds: state.options.roundsToWin } }
    };
  },

  /**
   * A player's row: their hand (named next to the dice) and where they are in the round.
   * `status`: whose turn, done, waiting — `handCaption`: final once they have moved.
   */
  seatPanel(state, seat) {
    const player = state.players[seat];
    const rolled = player.dice.every(face => face !== null);
    const turn = state.phase !== "over" && state.current === seat;
    let status = "TAVERN.Poker.Ui.Status.Waiting";
    if (player.out) status = "TAVERN.Poker.Ui.Status.Out";
    else if (turn) status = state.phase === "reroll" ? "TAVERN.Poker.Ui.Status.Reroll" : "TAVERN.Poker.Ui.Status.Roll";
    else if (player.acted && state.phase === "reroll") status = "TAVERN.Poker.Ui.Status.Done";
    else if (rolled && state.phase === "roll") status = "TAVERN.Poker.Ui.Status.Rolled";
    const over = state.phase === "over"; // nobody waits for anything any more: hands are final
    return {
      status: over ? null : { key: status },
      hand: rolled ? handMessage(evaluateHand(player.dice)) : null,
      handCaption: { key: over || (player.acted && state.phase === "reroll") ? "TAVERN.Poker.Ui.HandFinal" : "TAVERN.Poker.Ui.HandNow" }
    };
  },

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
    if (state.phase === "roll") return [{ labelKey: "TAVERN.Poker.Ui.Roll", action: { type: "roll" }, primary: true }];
    if (state.phase !== "reroll") return [];
    return [
      { labelKey: "TAVERN.Poker.Ui.Stand", action: { type: "reroll", slots: [] } },
      {
        labelKey: "TAVERN.Poker.Ui.Reroll", labelData: { count: slots.length },
        action: { type: "reroll", slots }, disabled: slots.length === 0, primary: true
      }
    ];
  }
};
