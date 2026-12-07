/**
 * Zonk (Farkle) with Kingdom Come: Deliverance rules, as a game for the core.
 *
 * Turn flow:
 *   phase "start"  — the player rolls all six dice:            { type: "roll" }
 *   phase "choose" — the player sets aside scoring dice from the last roll and
 *                    either rolls the rest or banks the turn:  { type: "keep", slots: [0, 3], then: "roll" | "bank" }
 *   phase "zonked" — the roll has nothing scoring. The dice stay on the table, so the player sees it
 *                    (and may still use a skill: reroll a die, cheat); then they accept it: { type: "pass" }
 *                    — the turn points are lost, the next player starts.
 * Setting aside all six dice ("hot dice") gives six fresh dice.
 *
 * Events data: `player` is a player index (the core replaces it with a name),
 * `faces` is an array of die faces.
 */
import { RuleError, assertCanAct } from "../../core/errors.mjs";
import { DEFAULT_RULES, DEFAULT_TARGET_SCORE } from "./rules.mjs";
import { scoreSelection, isZonk } from "./scoring.mjs";
import { advise as adviseRoll } from "./advisor.mjs";
import { averageMove, noviceMove } from "./ai.mjs";
import { zonkUi } from "./ui.mjs";

const DICE = 6;

export const zonkGame = {
  id: "zonk",
  titleKey: "TAVERN.Zonk.Title",
  players: { min: 2, max: 4 },
  diceCount: DICE,
  rulesKey: "TAVERN.Zonk.Rules",
  // How the game looks in the "New game" menu: a short line, facts, and a cover drawn by CSS.
  card: { taglineKey: "TAVERN.Zonk.Card.Tagline", factsKey: "TAVERN.Zonk.Card.Facts", cover: "felt" },
  ui: zonkUi,
  defaultOptions: { targetScore: DEFAULT_TARGET_SCORE, rules: DEFAULT_RULES },
  optionFields: [{ name: "targetScore", labelKey: "TAVERN.Zonk.Option.TargetScore", min: 500, max: 10000, step: 250 }],

  createState({ playerCount, options }) {
    return {
      options: { targetScore: options.targetScore, rules: options.rules },
      players: Array.from({ length: playerCount }, () => ({ score: 0, out: false })), // out: left the game
      current: 0,
      phase: "start",
      turnPoints: 0,
      turnKeeps: [],    // what was set aside this turn, one entry per keep: { faces, points, combos: [{ faces, points }] }
      dice: freshDice(),
      lastRolled: [],   // slots rolled last time; only these can be set aside now
      winners: null
    };
  },

  getAllowedActions(state, player) {
    if (state.phase === "over" || state.current !== player) return [];
    if (state.phase === "start") return ["roll"];
    if (state.phase === "choose") return ["keep"];
    if (state.phase === "zonked") return ["pass"];
    return [];
  },

  applyAction(state, player, action, roll) {
    assertCanAct(state, player, action.type, zonkGame.getAllowedActions(state, player));
    const next = structuredClone(state);
    const events = [];

    if (action.type === "roll") {
      rollLiveDice(next, roll, events);
    } else if (action.type === "keep") {
      keepDice(next, action, events);
      if (action.then === "bank") bank(next, events);
      else rollLiveDice(next, roll, events);
    } else if (action.type === "pass") {
      const key = next.turnPoints > 0 ? "TAVERN.Zonk.Event.Zonk" : "TAVERN.Zonk.Event.ZonkEmpty";
      events.push({ key, data: { player: next.current, lost: next.turnPoints } });
      passTurn(next);
    }
    return { state: next, events };
  },

  /** Dice on the table that skills may change now (reroll one, set one by cheating). */
  tweakableSlots(state, seat) {
    if (state.current !== seat || (state.phase !== "choose" && state.phase !== "zonked")) return [];
    return [...state.lastRolled];
  },

  /** Caught cheating (penalty "turn"): the points of this turn are lost and the turn passes. */
  penalize(state, seat) {
    const next = structuredClone(state);
    const events = [{ key: "TAVERN.Zonk.Event.Penalty", data: { player: seat, lost: next.turnPoints } }];
    if (next.current === seat && next.phase !== "over") passTurn(next);
    return { state: next, events };
  },

  /**
   * What an auto-play NPC would like to do with skills now, best first. On a zonk: reroll a die
   * (none of them scores), or cheat by turning one into a 1 — that always scores.
   */
  npcSkill(state, seat) {
    if (state.current !== seat || state.phase !== "zonked" || state.lastRolled.length === 0) return [];
    const slot = state.lastRolled[0];
    return [{ skill: "reroll", slot }, { skill: "cheat", slot, face: 1 }];
  },

  /** A skill changed a die: set its face and see again whether the roll scores. */
  setDieFace(state, seat, slot, face) {
    if (!zonkGame.tweakableSlots(state, seat).includes(slot)) throw new RuleError("TAVERN.Error.ActionNotAllowed");
    const next = structuredClone(state);
    next.dice[slot].face = face;
    const faces = next.lastRolled.map(s => next.dice[s].face);
    next.phase = isZonk(faces, next.options.rules) ? "zonked" : "choose";
    return { state: next, events: [] };
  },

  /**
   * A move for hints (always the expert) and for NPC auto-play at the NPC's level.
   * @param {{level?: "novice"|"average"|"expert", random?: () => number}} [style]
   */
  advise(state, player, { level = "expert", random = Math.random } = {}) {
    if (state.current !== player) return null;
    if (state.phase === "start") return { type: "roll" };
    if (state.phase === "zonked") return { type: "pass" };
    if (state.phase !== "choose") return null;

    const faces = state.lastRolled.map(slot => state.dice[slot].face);
    const situation = {
      faces,
      turnPoints: state.turnPoints,
      bankedScore: state.players[player].score,
      targetScore: state.options.targetScore,
      rules: state.options.rules,
      diceTotal: DICE
    };
    if (level === "novice" || level === "average") {
      const move = level === "novice" ? noviceMove(situation, random) : averageMove(situation);
      return { type: "keep", slots: move.indices.map(i => state.lastRolled[i]), then: move.then };
    }
    const hint = adviseRoll(situation);
    if (!hint) return null;
    return { type: "keep", slots: hint.indices.map(i => state.lastRolled[i]), then: hint.action };
  },

  getResult(state) {
    return state.phase === "over" ? { winners: state.winners } : null;
  },

  /** A player leaves the game. Their turn (if it was theirs) ends; the last one left wins. */
  forfeit(state, seat) {
    const next = structuredClone(state);
    next.players[seat].out = true;
    const left = next.players.flatMap((p, i) => (p.out ? [] : [i]));
    if (left.length === 1) {
      next.phase = "over";
      next.winners = left;
    } else if (next.current === seat) {
      passTurn(next);
    }
    return { state: next, events: [] };
  },

  /** Short status lines for the chat card. */
  describe(state) {
    const lines = state.players.map((p, player) => ({
      key: "TAVERN.Zonk.Describe.Score",
      data: { player, score: p.score, target: state.options.targetScore }
    }));
    if (state.phase === "choose") {
      lines.push({
        key: "TAVERN.Zonk.Describe.Turn",
        data: {
          player: state.current,
          points: state.turnPoints,
          faces: state.lastRolled.map(slot => state.dice[slot].face)
        }
      });
    }
    return lines;
  }
};

// ---------------------------------------------------------------------------

function freshDice() {
  return Array.from({ length: DICE }, () => ({ face: null, setAside: false }));
}

function rollLiveDice(state, roll, events) {
  const slots = [];
  state.dice.forEach((die, slot) => { if (!die.setAside) slots.push(slot); });

  const faces = roll(state.current, slots);
  slots.forEach((slot, i) => { state.dice[slot].face = faces[i]; });
  state.lastRolled = slots;
  events.push({ key: "TAVERN.Zonk.Event.Roll", data: { player: state.current, faces } });

  // Nothing scoring: the turn is not over yet — the dice stay visible until the player accepts it.
  state.phase = isZonk(faces, state.options.rules) ? "zonked" : "choose";
}

function keepDice(state, action, events) {
  const slots = [...new Set(action.slots ?? [])];
  if (slots.length === 0 || slots.some(slot => !state.lastRolled.includes(slot))) {
    throw new RuleError("TAVERN.Zonk.Error.InvalidSelection");
  }
  if (action.then !== "roll" && action.then !== "bank") throw new RuleError("TAVERN.Error.ActionNotAllowed");

  const result = scoreSelection(slots.map(slot => state.dice[slot].face), state.options.rules);
  if (!result) throw new RuleError("TAVERN.Zonk.Error.InvalidSelection");

  for (const slot of slots) state.dice[slot].setAside = true;
  state.turnPoints += result.points;
  state.turnKeeps = [...(state.turnKeeps ?? []), {
    faces: slots.map(slot => state.dice[slot].face),
    points: result.points,
    combos: result.combos.map(combo => ({ faces: combo.faces, points: combo.points }))
  }];
  events.push({
    key: "TAVERN.Zonk.Event.Keep",
    data: {
      player: state.current,
      points: result.points,
      combos: result.combos.map(comboMessage),
      faces: slots.map(slot => state.dice[slot].face)
    }
  });

  if (state.dice.every(die => die.setAside)) {
    state.dice = freshDice();
    events.push({ key: "TAVERN.Zonk.Event.HotDice", data: { player: state.current } });
  }
}

function bank(state, events) {
  const player = state.players[state.current];
  player.score += state.turnPoints;
  events.push({
    key: "TAVERN.Zonk.Event.Bank",
    data: { player: state.current, points: state.turnPoints, total: player.score }
  });

  if (player.score >= state.options.targetScore) {
    state.phase = "over";
    state.winners = [state.current];
    events.push({ key: "TAVERN.Event.Win", data: { player: state.current } });
    return;
  }
  passTurn(state);
}

function passTurn(state) {
  // Next player who is still in the game.
  do {
    state.current = (state.current + 1) % state.players.length;
  } while (state.players[state.current].out);
  state.phase = "start";
  state.turnPoints = 0;
  state.turnKeeps = [];
  state.dice = freshDice();
  state.lastRolled = [];
}

const COMBO_KEYS = {
  single: "TAVERN.Zonk.Combo.Single",
  kind: "TAVERN.Zonk.Combo.Kind",
  straightLow: "TAVERN.Zonk.Combo.StraightLow",
  straightHigh: "TAVERN.Zonk.Combo.StraightHigh",
  straightFull: "TAVERN.Zonk.Combo.StraightFull"
};

/** A scoring combination as a localizable message. */
export function comboMessage(combo) {
  return { key: COMBO_KEYS[combo.type], data: { face: combo.face ?? "", count: combo.count ?? "" } };
}
