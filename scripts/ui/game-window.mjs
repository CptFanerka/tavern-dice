/**
 * Game window: one per game (chat message). Shows every seat's dice, lets the player
 * whose turn it is pick dice and press the game's buttons.
 *
 * The window never changes the game itself. A button sends a request to the GM;
 * when the GM saves the message, the updateChatMessage hook re-renders the window.
 * What to show and which buttons to offer is decided by the game's `ui` (pure functions).
 */
import { MODULE_ID, REQUEST_FAILED_HOOK, JOKER } from "../core/constants.mjs";
import { getGame } from "../core/registry.mjs";
import { getSession } from "../core/chat.mjs";
import { requestAction, requestEndGame, requestSkill } from "../core/sockets.mjs";
import { potGold, potIsEmpty } from "../core/stakes.mjs";
import { escapeHtml } from "../core/html.mjs";
import { canControlSeat, canForfeitSeat, autoSeatToMove, movePreview } from "../core/session.mjs";
import { skillsOf, supportsDiceSkills } from "../core/skills.mjs";
import { localizeMessage, describeFace } from "../core/i18n.mjs";
import { autoMove, canUseAutoMove, forfeit } from "../core/play.mjs";
import { dieIconHtml } from "./die-icon.mjs";
import { openRules } from "./rules.mjs";
import { recapLine, dieView, seatScore } from "./recap.mjs";
import { rollSkillCheck } from "./checks.mjs";
import { resolveActor } from "../core/actors.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const openWindows = new Map(); // messageId -> GameWindow

export class GameWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["tavern-dice"],
    position: { width: 720, height: "auto" }, // the game, then the history column
    window: { title: "TAVERN.Title", icon: "fas fa-dice", resizable: true },
    actions: {
      toggleDie: GameWindow.#onToggleDie,
      control: GameWindow.#onControl,
      autoMove: GameWindow.#onAutoMove,
      forfeit: GameWindow.#onForfeit,
      rules: GameWindow.#onRules,
      endGame: GameWindow.#onEndGame,
      skillReroll: GameWindow.#onSkillReroll,
      skillCheat: GameWindow.#onSkillCheat,
      skillAnalyze: GameWindow.#onSkillAnalyze
    }
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/game-window.hbs` }
  };

  constructor(messageId, options = {}) {
    super({ id: `tavern-dice-game-${messageId}`, ...options });
    this.messageId = messageId;
    this.selection = new Set();
    this.selectionVersion = null; // selection is reset whenever the game moves on
    this.pending = false;         // a request is on its way to the GM: buttons are locked
    this.controls = [];
  }

  get title() {
    const session = getSession(game.messages.get(this.messageId));
    if (!session) return game.i18n.localize("TAVERN.Title");
    try {
      return game.i18n.localize(getGame(session.gameId).titleKey);
    } catch {
      return session.gameId;
    }
  }

  async _prepareContext(options) {
    const session = getSession(game.messages.get(this.messageId));
    if (!session) return { missing: true };

    if (session.version !== this.selectionVersion) {
      this.selection.clear();
      this.selectionVersion = session.version;
      this.pending = false;
    }

    const gameDef = getGame(session.gameId);
    const gameUi = gameDef.ui ?? null;
    const state = session.state;
    const names = session.seats.map(seat => seat.name);
    const t = message => localizeMessage(message, names);
    const active = session.status === "active";
    const current = state.current;
    // Dice are about to be thrown (any roll is shown tumbling first), or an NPC with auto-play is thinking.
    const npcMoving = session.status === "active" ? session.pendingAuto?.seat ?? autoSeatToMove(session) : null;
    const canAct = active && npcMoving === null && canControlSeat(session.seats[current], game.user);

    const selectable = new Set(canAct && gameUi ? gameUi.selectable(state, current) : []);
    for (const slot of this.selection) if (!selectable.has(slot)) this.selection.delete(slot);
    const selection = [...this.selection].sort((a, b) => a - b);

    // Skills of the player whose turn it is (dice set rerolls, cheating, reading the game).
    const skills = skillsOf(session, current);
    const diceSkills = canAct && supportsDiceSkills(gameDef);
    const oneDie = selection.length === 1;
    // After a successful analysis: the expert's move, highlighted on the dice.
    const hint = canAct && skills.analyzed === true ? gameDef.advise(state, current) : null;
    const hintSlots = new Set(hint?.slots ?? []);

    const seats = session.seats.map((seat, index) => ({
      name: seat.name,
      isCurrent: active && index === current,
      isWinner: session.winners?.includes(index) ?? false,
      isMine: seat.userId === game.user.id,
      score: seatScore(gameUi, state, index),
      seat: index,
      forfeited: Boolean(seat.forfeited),
      canForfeit: active && !seat.forfeited && canForfeitSeat(seat, game.user),
      history: (gameUi?.history ? gameUi.history(state, index) : []).map(group => ({
        points: group.points,
        dice: group.faces.map(dieView)
      })),
      historyTotal: (gameUi?.history ? gameUi.history(state, index) : []).reduce((sum, group) => sum + group.points, 0),
      dice: npcMoving === index
        ? npcDice(session, gameUi, gameDef, index)
        : (gameUi ? gameUi.seatDice(state, index) : []).filter(die => die.status === "live").map(die => {
        const clickable = index === current && selectable.has(die.slot) && !this.pending;
        return {
          slot: die.slot,
          icon: dieIconHtml(die.face),
          tooltip: die.face === null ? "" : describeFace(die.face),
          clickable,
          cssClass: [
            "td-die",
            `td-die--${die.status}`,
            clickable ? "td-die--selectable" : "",
            this.selection.has(die.slot) && index === current ? "td-die--selected" : "",
            index === current && hintSlots.has(die.slot) ? "td-die--hint" : ""
          ].filter(Boolean).join(" ")
        };
      })
    }));

    this.controls = canAct && gameUi ? gameUi.controls(state, current, selection) : [];
    const preview = canAct && gameUi?.preview ? gameUi.preview(state, current, selection) : null;
    const previewCombos = canAct && gameUi?.previewCombos ? gameUi.previewCombos(state, current, selection) : [];

    let status;
    if (session.status === "cancelled") status = t({ key: "TAVERN.Card.Cancelled" });
    else if (!active) status = t({ key: "TAVERN.Card.Finished" });
    else if (npcMoving !== null) status = t({ key: "TAVERN.Ui.NpcMoving", data: { player: npcMoving } });
    else if (canAct) status = t({ key: "TAVERN.Ui.YourMove", data: { player: current } });
    else status = t({ key: "TAVERN.Ui.WaitingFor", data: { player: current } });

    return {
      status,
      pot: potView(session.pot),
      canEndGame: active && game.user.isGM,
      npcMoving: npcMoving !== null,
      seats,
      preview: preview ? t(preview) : null,
      previewCombos: previewCombos.map(combo => ({ points: combo.points, dice: combo.faces.map(dieView) })),
      controls: this.controls.map((control, index) => ({
        index,
        label: game.i18n.localize(control.labelKey),
        disabled: Boolean(control.disabled) || this.pending
      })),
      showAutoMove: canAct && canUseAutoMove(session),
      skillBar: canAct ? {
        reroll: diceSkills && skills.rerolls > 0 ? { count: skills.rerolls, disabled: !oneDie || this.pending } : null,
        cheat: diceSkills && !skills.cheatUsed ? { disabled: !oneDie || this.pending } : null,
        analyze: skills.analyzed === null ? { disabled: this.pending } : null
      } : null,
      hintText: hint ? hintText(hint) : null,
      analysisFailed: canAct && skills.analyzed === false,
      autoMoveDisabled: this.pending,
      rounds: historyByRound(session, gameUi, names)
    };
  }

  /** Keep the newest history line in view. Tumbling dice are pure CSS (blank faces, no numbers). */
  _onRender(context, options) {
    super._onRender?.(context, options);
    const history = this.element?.querySelector(".td-history-scroll");
    if (history) history.scrollTop = history.scrollHeight;
  }

  _onClose(options) {
    super._onClose(options);
    openWindows.delete(this.messageId);
  }

  static #onToggleDie(event, target) {
    const slot = Number(target.dataset.slot);
    if (this.selection.has(slot)) this.selection.delete(slot);
    else this.selection.add(slot);
    this.render();
  }

  static async #onControl(event, target) {
    const control = this.controls[Number(target.dataset.index)];
    if (!control || control.disabled || this.pending) return;
    const session = getSession(game.messages.get(this.messageId));
    if (!session) return;
    this.lock();
    await requestAction({
      messageId: this.messageId,
      seat: session.state.current,
      action: control.action,
      version: session.version
    });
  }

  static async #onAutoMove() {
    if (this.pending) return;
    this.lock();
    await autoMove({ messageId: this.messageId });
  }

  /** Dice set proficiency: reroll the one selected die. */
  static async #onSkillReroll() {
    await this.useSkill({ skill: "reroll", slot: [...this.selection][0] });
  }

  /** Sleight of Hand: the selected die should become... Then the check, with dnd5e's roll dialog. */
  static async #onSkillCheat() {
    const slot = [...this.selection][0];
    const face = await foundry.applications.api.DialogV2.wait({
      window: { title: "TAVERN.Skill.CheatTitle", icon: "fas fa-hand-sparkles" },
      content: `<p>${escapeHtml(game.i18n.localize("TAVERN.Skill.CheatQuestion"))}</p>`,
      rejectClose: false,
      buttons: [1, 2, 3, 4, 5, 6].map(value => ({ action: String(value), label: String(value) }))
    });
    if (!face) return;
    await this.useSkill({ skill: "cheat", slot, face: Number(face) });
  }

  static async #onSkillAnalyze() {
    await this.useSkill({ skill: "analyze" });
  }

  async useSkill({ skill, slot = null, face = null }) {
    const session = getSession(game.messages.get(this.messageId));
    if (!session || this.pending) return;
    const seat = session.state.current;
    // Checks are rolled here, with dnd5e's dialog (advantage, Bardic Inspiration, Guidance, effects);
    // the GM compares the result with the DC. A reroll needs no check.
    let roll = null;
    if (skill !== "reroll") {
      roll = await rollSkillCheck(resolveActor(session.seats[seat].actorId), skill);
      if (!roll) return; // dialog closed
    }
    this.lock();
    await requestSkill({ messageId: this.messageId, seat, skill, slot, face, roll: roll?.toJSON() ?? null });
  }

  /** GM: end the game now, no winner, everyone gets their stake back. */
  static async #onEndGame() {
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: "TAVERN.Ui.EndGame.Title" },
      content: `<p>${escapeHtml(game.i18n.localize("TAVERN.Ui.EndGame.Question"))}</p>`,
      rejectClose: false
    });
    if (confirmed) await requestEndGame({ messageId: this.messageId });
  }

  static #onRules() {
    const session = getSession(game.messages.get(this.messageId));
    if (session) openRules(session.gameId);
  }

  static async #onForfeit(event, target) {
    await forfeit({ messageId: this.messageId, seat: Number(target.dataset.seat) });
  }

  lock() {
    this.pending = true;
    this.render();
  }

  unlock() {
    if (!this.pending) return;
    this.pending = false;
    this.render();
  }
}

/** What the analysis advises, in words (the dice are highlighted too). */
function hintText(action) {
  const t = key => game.i18n.localize(key);
  if (action.type === "keep") return t(action.then === "bank" ? "TAVERN.Skill.Hint.KeepBank" : "TAVERN.Skill.Hint.KeepRoll");
  if (action.type === "reroll") return t(action.slots.length ? "TAVERN.Skill.Hint.Reroll" : "TAVERN.Skill.Hint.Stand");
  return null;
}

/** The pot for the window: total gold and item names; null if nothing was bet. */
export function potView(pot) {
  if (!pot || potIsEmpty(pot)) return null;
  return {
    gold: potGold(pot),
    items: pot.items.map(item => (item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name)).join(", "),
    settledLabel: pot.settled ? game.i18n.localize(pot.settled === "paid" ? "TAVERN.Bet.Paid" : "TAVERN.Bet.Refunded") : ""
  };
}

/**
 * Dice of an NPC that is about to move. The GM announces the move first (session.pendingAuto),
 * so only the dice that are really thrown tumble; kept dice stay still and are highlighted.
 * Before the announcement arrives nothing tumbles; for addons without `ui.autoPreview` the whole set does.
 */
function npcDice(session, gameUi, gameDef, seat) {
  const state = session.state;
  const live = (gameUi ? gameUi.seatDice(state, seat) : []).filter(die => die.status === "live");
  const action = session.pendingAuto?.seat === seat ? session.pendingAuto.action : null;
  let preview;
  if (!action) {
    // The GM saves the announcement a moment later; until then nothing tumbles (no flicker).
    preview = { chosen: [], rollingSlots: [], freshDice: 0 };
  } else if (movePreview(gameDef, state, seat, action)) {
    preview = movePreview(gameDef, state, seat, action);
  } else {
    preview = { chosen: [], rollingSlots: live.map(die => die.slot), freshDice: live.length ? 0 : gameDef.diceCount };
  }

  const rolling = new Set(preview.rollingSlots);
  const chosen = new Set(preview.chosen);
  const shown = preview.freshDice > 0 ? live.filter(die => chosen.has(die.slot)) : live;
  const dice = shown.map(die => (rolling.has(die.slot) ? tumblingDie(die.slot) : {
    slot: die.slot,
    icon: dieIconHtml(die.face),
    tooltip: describeFace(die.face),
    clickable: false,
    cssClass: ["td-die", "td-die--live", chosen.has(die.slot) ? "td-die--selected" : ""].filter(Boolean).join(" ")
  }));
  for (let i = 0; i < preview.freshDice; i++) dice.push(tumblingDie(100 + i));
  return dice;
}

/**
 * The game's history for the side column: events grouped by round, oldest first.
 * The events of the latest request are marked, so the last move stands out.
 */
function historyByRound(session, gameUi, names) {
  const log = session.log ?? [];
  const firstNew = log.length - (session.lastEvents?.length ?? 0);
  const rounds = [];
  log.forEach((event, index) => {
    if (event.gmOnly && !game.user.isGM) return; // e.g. a cheat nobody noticed
    const number = event.round ?? 1;
    let round = rounds.at(-1);
    if (!round || round.number !== number) {
      round = { number, label: game.i18n.format("TAVERN.Ui.Round", { round: number }), lines: [] };
      rounds.push(round);
    }
    round.lines.push({ ...recapLine(event, gameUi, names), isNew: index >= firstNew, secret: Boolean(event.gmOnly) });
  });
  return rounds;
}

function tumblingDie(slot) {
  return {
    slot,
    icon: "",
    tooltip: "",
    clickable: false,
    cssClass: "td-die td-die--live td-die--rolling"
  };
}

/** Open (or bring to front) the window of a game. */
export function openGameWindow(messageId) {
  let app = openWindows.get(messageId);
  if (!app) {
    app = new GameWindow(messageId);
    openWindows.set(messageId, app);
  }
  app.render({ force: true });
  return app;
}

export function registerGameWindowHooks() {
  // "Open" button on the chat card (the card itself is drawn in core/chat.mjs).
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const button = html.querySelector("[data-tavern-open]");
    button?.addEventListener("click", () => openGameWindow(message.id));
  });

  // The GM saved a new version of a game: redraw its window.
  Hooks.on("updateChatMessage", (message, changes) => {
    if (!foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)) return;
    openWindows.get(message.id)?.render();
  });

  // A new game appeared: open it for whoever plays in it and for whoever started it.
  Hooks.on("createChatMessage", message => {
    const session = getSession(message);
    if (!session || session.status !== "active") return;
    const plays = session.seats.some(seat => seat.userId === game.user.id);
    if (plays || session.startedBy === game.user.id) openGameWindow(message.id);
  });

  Hooks.on("deleteChatMessage", message => {
    openWindows.get(message.id)?.close();
  });

  // Our request was rejected: unlock the buttons so the player can try again.
  Hooks.on(REQUEST_FAILED_HOOK, () => {
    for (const app of openWindows.values()) app.unlock();
  });
}
