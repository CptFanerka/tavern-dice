/**
 * Dice poker (as in The Witcher), as a game for the core.
 *
 * A round:
 *   phase "roll"   — each player in turn rolls all five dice:        { type: "roll" }
 *   phase "reroll" — each player in turn rerolls any of their dice
 *                    (an empty list means "stand"):                  { type: "reroll", slots: [1, 4] }
 * Then the best hand wins the round. A tie gives nobody a point.
 * The first player to win `roundsToWin` rounds wins the game.
 * The starting player alternates between rounds.
 *
 * Betting between rolls (raises, bluffing with Deception vs Insight) is planned
 * as an extra phase and is not part of the rules yet.
 */
import { RuleError, assertCanAct } from "../../core/errors.mjs";
import { evaluateHand, compareHands, handMessage } from "./hands.mjs";
import { adviseReroll } from "./advisor.mjs";
import { averageReroll, noviceReroll } from "./ai.mjs";
import { pokerUi } from "./ui.mjs";

const DICE = 5;
const ALL_SLOTS = [0, 1, 2, 3, 4];

export const pokerGame = {
  id: "poker",
  titleKey: "TAVERN.Poker.Title",
  players: { min: 2, max: 4 },
  diceCount: DICE,
  rulesKey: "TAVERN.Poker.Rules",
  card: { taglineKey: "TAVERN.Poker.Card.Tagline", factsKey: "TAVERN.Poker.Card.Facts", cover: "wood" },
  ui: pokerUi,
  defaultOptions: { roundsToWin: 2 },
  optionFields: [{ name: "roundsToWin", labelKey: "TAVERN.Poker.Option.RoundsToWin", min: 1, max: 5, step: 1 }],

  createState({ playerCount, options }) {
    return {
      options: { roundsToWin: options.roundsToWin },
      // acted: already moved in this phase; out: left the game (forfeit)
      players: Array.from({ length: playerCount }, () => ({ roundsWon: 0, dice: emptyDice(), acted: false, out: false })),
      round: 1,
      starter: 0,
      current: 0,
      phase: "roll",
      winners: null
    };
  },

  getAllowedActions(state, player) {
    if (state.phase === "over" || state.current !== player) return [];
    if (state.phase === "roll") return ["roll"];
    if (state.phase === "reroll") return ["reroll"];
    return [];
  },

  applyAction(state, player, action, roll) {
    assertCanAct(state, player, action.type, pokerGame.getAllowedActions(state, player));
    const next = structuredClone(state);
    const events = [];
    const me = next.players[player];

    if (action.type === "roll") {
      me.dice = roll(player, ALL_SLOTS);
      events.push({
        key: "TAVERN.Poker.Event.Roll",
        data: { player, faces: me.dice, hand: handMessage(evaluateHand(me.dice)) }
      });
    } else if (action.type === "reroll") {
      const slots = [...new Set(action.slots ?? [])];
      if (slots.some(slot => !ALL_SLOTS.includes(slot))) throw new RuleError("TAVERN.Poker.Error.InvalidSlots");
      if (slots.length === 0) {
        events.push({ key: "TAVERN.Poker.Event.Stand", data: { player, faces: me.dice, hand: handMessage(evaluateHand(me.dice)) } });
      } else {
        const faces = roll(player, slots);
        slots.forEach((slot, i) => { me.dice[slot] = faces[i]; });
        events.push({
          key: "TAVERN.Poker.Event.Reroll",
          data: { player, count: slots.length, faces: me.dice, hand: handMessage(evaluateHand(me.dice)) }
        });
      }
    }

    advanceTurn(next, events);
    return { state: next, events };
  },

  /**
   * A move for hints (always the expert) and for NPC auto-play at the NPC's level.
   * @param {{level?: "novice"|"average"|"expert", random?: () => number}} [style]
   */
  advise(state, player, { level = "expert", random = Math.random } = {}) {
    if (state.current !== player) return null;
    if (state.phase === "roll") return { type: "roll" };
    if (state.phase !== "reroll") return null;
    const dice = state.players[player].dice;
    if (level === "novice") return { type: "reroll", slots: noviceReroll(dice, random) };
    if (level === "average") return { type: "reroll", slots: averageReroll(dice) };
    const opponents = state.players.filter((p, i) => i !== player && !p.out).map(p => p.dice);
    const hint = adviseReroll(dice, opponents);
    return { type: "reroll", slots: hint.slots };
  },

  /** Dice that skills may change now: your five dice, on your turn of the reroll phase. */
  tweakableSlots(state, seat) {
    if (state.current !== seat || state.phase !== "reroll") return [];
    return [0, 1, 2, 3, 4];
  },

  /** Caught cheating (penalty "turn"): this hand becomes nothing (1-2-3-4-6) and the turn passes. */
  penalize(state, seat) {
    const next = structuredClone(state);
    const events = [{ key: "TAVERN.Poker.Event.Penalty", data: { player: seat } }];
    next.players[seat].dice = [1, 2, 3, 4, 6];
    if (next.current === seat && next.phase === "reroll") advanceTurn(next, events);
    return { state: next, events };
  },

  /**
   * What an auto-play NPC would like to do with skills now. Before its reroll, when its hand loses
   * to someone at the table: cheat by turning the one die that improves the hand the most.
   */
  npcSkill(state, seat) {
    if (state.current !== seat || state.phase !== "reroll") return [];
    const dice = state.players[seat].dice;
    const mine = evaluateHand(dice);
    const losing = state.players.some((p, i) => i !== seat && !p.out && p.dice.every(face => face !== null)
      && compareHands(evaluateHand(p.dice), mine) > 0);
    if (!losing) return [];
    let best = null;
    for (const slot of ALL_SLOTS) {
      for (let face = 1; face <= 6; face++) {
        if (face === dice[slot]) continue;
        const hand = evaluateHand(dice.map((f, i) => (i === slot ? face : f)));
        if (compareHands(hand, best?.hand ?? mine) > 0) best = { slot, face, hand };
      }
    }
    return best ? [{ skill: "cheat", slot: best.slot, face: best.face }] : [];
  },

  /** A skill changed a die. */
  setDieFace(state, seat, slot, face) {
    if (!pokerGame.tweakableSlots(state, seat).includes(slot)) throw new RuleError("TAVERN.Error.ActionNotAllowed");
    const next = structuredClone(state);
    next.players[seat].dice[slot] = face;
    return { state: next, events: [] };
  },

  getResult(state) {
    return state.phase === "over" ? { winners: state.winners } : null;
  },

  /** Round number for the history panel (the starter changes every round, so the core can't guess it). */
  round(state) {
    return state.round;
  },

  /** A player leaves the game. The round goes on without them; the last one left wins. */
  forfeit(state, seat) {
    const next = structuredClone(state);
    const events = [];
    next.players[seat].out = true;
    const left = activeSeats(next);
    if (left.length === 1) {
      next.phase = "over";
      next.winners = left;
    } else if (next.current === seat) {
      moveOn(next, events);
    }
    return { state: next, events };
  },

  /** Short status lines for the chat card. */
  describe(state) {
    const lines = [{ key: "TAVERN.Poker.Describe.Round", data: { round: state.round, toWin: state.options.roundsToWin } }];
    state.players.forEach((p, player) => {
      if (p.dice.includes(null)) {
        lines.push({ key: "TAVERN.Poker.Describe.SeatNoDice", data: { player, won: p.roundsWon } });
      } else {
        lines.push({
          key: "TAVERN.Poker.Describe.Seat",
          data: { player, won: p.roundsWon, faces: p.dice, hand: handMessage(evaluateHand(p.dice)) }
        });
      }
    });
    return lines;
  }
};

// ---------------------------------------------------------------------------

function emptyDice() {
  return Array(DICE).fill(null);
}

/** Seats still in the game, in seat order. */
function activeSeats(state) {
  return state.players.flatMap((p, i) => (p.out ? [] : [i]));
}

/** Seats in playing order for this round: from the starter, around the table. */
function playingOrder(state) {
  const count = state.players.length;
  return Array.from({ length: count }, (_, k) => (state.starter + k) % count).filter(i => !state.players[i].out);
}

/** The current player has moved. */
function advanceTurn(state, events) {
  state.players[state.current].acted = true;
  moveOn(state, events);
}

/** Give the turn to the next player who hasn't moved; when everyone has, go to the next phase. */
function moveOn(state, events) {
  const order = playingOrder(state);
  const waiting = order.find(i => !state.players[i].acted);
  if (waiting !== undefined) {
    state.current = waiting;
    return;
  }
  for (const player of state.players) player.acted = false;
  if (state.phase === "roll") {
    state.phase = "reroll";
    state.current = order[0];
  } else {
    finishRound(state, events);
  }
}

function finishRound(state, events) {
  const hands = state.players.map(p => (p.out ? null : evaluateHand(p.dice)));
  let best = [];
  for (const i of activeSeats(state)) {
    const diff = best.length === 0 ? 1 : compareHands(hands[i], hands[best[0]]);
    if (diff > 0) best = [i];
    else if (diff === 0) best.push(i);
  }

  if (best.length > 1) {
    events.push({ key: "TAVERN.Poker.Event.RoundTie", data: { round: state.round, hand: handMessage(hands[best[0]]) } });
  } else {
    const winner = best[0];
    state.players[winner].roundsWon += 1;
    events.push({
      key: "TAVERN.Poker.Event.RoundWin",
      data: { player: winner, round: state.round, hand: handMessage(hands[winner]), faces: state.players[winner].dice }
    });
    if (state.players[winner].roundsWon >= state.options.roundsToWin) {
      state.phase = "over";
      state.winners = [winner];
      events.push({ key: "TAVERN.Event.Win", data: { player: winner } });
      return;
    }
  }

  state.round += 1;
  state.starter = (state.starter + 1) % state.players.length;
  state.phase = "roll";
  for (const player of state.players) player.dice = emptyDice();
  state.current = playingOrder(state)[0]; // skips the starter if they left the game
}
