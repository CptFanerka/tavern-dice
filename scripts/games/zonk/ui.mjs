/**
 * What the game window shows for Zonk. Pure functions: the window asks, the game answers.
 */
import { scoreSelection } from "./scoring.mjs";

const TONES = {
  "TAVERN.Zonk.Event.Zonk": "bad",
  "TAVERN.Zonk.Event.ZonkEmpty": "bad",
  "TAVERN.Zonk.Event.Bank": "good",
  "TAVERN.Zonk.Event.HotDice": "good"
};

export const zonkUi = {
  /** How to color an event in the "Last move" panel: "good" | "bad" | "neutral" | undefined. */
  eventTone(event) {
    return TONES[event.key];
  },

  /**
   * While an NPC "thinks": which of its dice stay (`chosen`, highlighted), which of the dice on the
   * table are thrown again (`rollingSlots`) and how many fresh dice are thrown (`freshDice`).
   */
  autoPreview(state, seat, action) {
    const live = state.phase === "choose" ? state.lastRolled : [];
    if (action.type === "roll") {
      return { chosen: [], rollingSlots: [], freshDice: state.dice.filter(die => !die.setAside).length };
    }
    if (action.type !== "keep") return { chosen: [], rollingSlots: [], freshDice: 0 }; // e.g. "pass" after a zonk
    const chosen = action.slots ?? [];
    if (action.then === "bank") return { chosen, rollingSlots: [], freshDice: 0 };
    const leftOnTable = state.dice.filter((die, slot) => !die.setAside && !chosen.includes(slot)).length;
    if (leftOnTable === 0) return { chosen, rollingSlots: [], freshDice: 6 }; // hot dice: six fresh ones
    // The rest of the table — dice of the last roll that are not kept — is thrown again.
    return { chosen, rollingSlots: live.filter(slot => !chosen.includes(slot)), freshDice: 0 };
  },

  /** Short score for the seat header and the chat card. */
  score(state, seat) {
    return `${state.players[seat].score} / ${state.options.targetScore}`;
  },

  /** Compact "Last move" lines: who, the dice as pictures, the points. */
  recap(event) {
    const { player, faces, points } = event.data ?? {};
    if (event.key === "TAVERN.Zonk.Event.Roll") return { text: { key: "TAVERN.Zonk.Recap.Roll", data: { player } }, faces };
    if (event.key === "TAVERN.Zonk.Event.Keep") {
      return { text: { key: "TAVERN.Zonk.Recap.Keep", data: { player } }, faces, after: `+${points}` };
    }
    // The total is already next to the player's name, so the line only says what was banked.
    if (event.key === "TAVERN.Zonk.Event.Bank") {
      return { text: { key: "TAVERN.Zonk.Recap.Bank", data: { player } }, after: `+${points}` };
    }
    if (event.key === "TAVERN.Zonk.Event.Zonk") {
      return { text: { key: "TAVERN.Zonk.Recap.Zonk", data: { player } }, after: `−${event.data.lost}` };
    }
    if (event.key === "TAVERN.Zonk.Event.ZonkEmpty") {
      return { text: { key: "TAVERN.Zonk.Recap.Zonk", data: { player } } };
    }
    return null;
  },

  /** Dice on the table: only what was just rolled. Dice set aside earlier are in `history`. */
  seatDice(state, seat) {
    if (seat !== state.current || (state.phase !== "choose" && state.phase !== "zonked")) return [];
    return state.lastRolled.map(slot => ({ slot, face: state.dice[slot].face, status: "live" }));
  },

  /** Combinations set aside earlier this turn, one group per combination — shown small in the corner. */
  history(state, seat) {
    if (seat !== state.current || state.phase === "over") return [];
    return (state.turnKeeps ?? []).flatMap(keep => keep.combos ?? [{ faces: keep.faces, points: keep.points }]);
  },

  /**
   * Dice the player may click: every die of the last roll. Whether the selection scores is
   * shown under the dice (combinations or "every die you set aside must score"), and the
   * buttons stay disabled until it does.
   */
  selectable(state, seat) {
    if (seat !== state.current || (state.phase !== "choose" && state.phase !== "zonked")) return [];
    return [...state.lastRolled]; // after a zonk: to pick a die for a skill
  },

  /** Points for the current selection, or why it does not count. */
  preview(state, seat, slots) {
    if (state.phase === "zonked") return { key: "TAVERN.Zonk.Ui.ZonkPreview", data: { lost: state.turnPoints } };
    if (state.phase !== "choose") return null;
    if (slots.length === 0) return { key: "TAVERN.Zonk.Ui.SelectHint" };
    const result = scoreSelection(slots.map(slot => state.dice[slot].face), state.options.rules);
    if (!result) return { key: "TAVERN.Zonk.Error.InvalidSelection" };
    return { key: "TAVERN.Zonk.Ui.Selection", data: { points: result.points, total: state.turnPoints + result.points } };
  },

  /** How the current selection splits into combinations: [{ faces, points }], or [] if it does not score. */
  previewCombos(state, seat, slots) {
    if (state.phase !== "choose" || slots.length === 0) return [];
    const result = scoreSelection(slots.map(slot => state.dice[slot].face), state.options.rules);
    return result ? result.combos.map(combo => ({ faces: combo.faces, points: combo.points })) : [];
  },

  /** Buttons for the player whose turn it is. */
  controls(state, seat, slots) {
    if (seat !== state.current) return [];
    if (state.phase === "start") return [{ labelKey: "TAVERN.Zonk.Ui.Roll", action: { type: "roll" } }];
    if (state.phase === "zonked") return [{ labelKey: "TAVERN.Zonk.Ui.AcceptZonk", action: { type: "pass" } }];
    if (state.phase !== "choose") return [];
    const valid = slots.length > 0 && scoreSelection(slots.map(slot => state.dice[slot].face), state.options.rules) !== null;
    return [
      { labelKey: "TAVERN.Zonk.Ui.KeepRoll", action: { type: "keep", slots, then: "roll" }, disabled: !valid },
      { labelKey: "TAVERN.Zonk.Ui.KeepBank", action: { type: "keep", slots, then: "bank" }, disabled: !valid }
    ];
  }
};
