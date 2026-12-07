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
import { requestAction, requestEndGame, requestSkill, requestAutoNext } from "../core/sockets.mjs";
import { potGold, potIsEmpty } from "../core/stakes.mjs";
import { escapeHtml } from "../core/html.mjs";
import { canControlSeat, canForfeitSeat, autoSeatToMove, movePreview } from "../core/session.mjs";
import { skillsOf, supportsDiceSkills } from "../core/skills.mjs";
import { localizeMessage, describeFace } from "../core/i18n.mjs";
import { autoMove, canUseAutoMove, forfeit } from "../core/play.mjs";
import { dieIconHtml, dieFaceClass } from "./die-icon.mjs";
import { openRules } from "./rules.mjs";
import { recapLine, dieView, seatScore } from "./recap.mjs";
import { rollSkillCheck } from "./checks.mjs";
import { resolveActor } from "../core/actors.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const openWindows = new Map(); // messageId -> GameWindow

// The board keeps its width; the journal adds a column to the right when it is open.
const BOARD_WIDTH = 620;
const JOURNAL_WIDTH = 300;
const JOURNAL_KEY = `${MODULE_ID}.journalOpen`;

export class GameWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    // td-skin: Tavern Dice's own look (wood, brass, felt), whatever Foundry theme is installed.
    classes: ["tavern-dice", "td-skin", "td-app", "td-game-window"],
    position: { width: BOARD_WIDTH, height: "auto" },
    window: { title: "TAVERN.Title", icon: "fas fa-dice", resizable: true },
    actions: {
      toggleDie: GameWindow.#onToggleDie,
      control: GameWindow.#onControl,
      next: GameWindow.#onNext,
      forfeit: GameWindow.#onForfeit,
      rules: GameWindow.#onRules,
      endGame: GameWindow.#onEndGame,
      toggleJournal: GameWindow.#onToggleJournal,
      toggleBank: GameWindow.#onToggleBank,
      skillReroll: GameWindow.#onSkillReroll,
      skillCheat: GameWindow.#onSkillCheat,
      skillAnalyze: GameWindow.#onSkillAnalyze
    }
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/game-window.hbs` }
  };

  constructor(messageId, options = {}) {
    const journalOpen = readJournalOpen();
    super({
      id: `tavern-dice-game-${messageId}`,
      position: { width: BOARD_WIDTH + (journalOpen ? JOURNAL_WIDTH : 0), height: "auto" },
      ...options
    });
    this.messageId = messageId;
    this.journalOpen = journalOpen;
    this.bankOpen = false; // the pot's details, folded under the scoreboard
    this.nextMode = "once"; // GM's "Next" button: one NPC move ("once") or "always" (right click switches)
    this.selection = new Set();
    this.selectionVersion = null; // selection is reset whenever the game moves on
    this.pending = false;         // a request is on its way to the GM: buttons are locked
    this.controls = [];
  }

  /** "Tavern / Zonk" */
  get title() {
    const session = getSession(game.messages.get(this.messageId));
    let name = game.i18n.localize("TAVERN.Title");
    if (session) {
      try {
        name = game.i18n.localize(getGame(session.gameId).titleKey);
      } catch {
        name = session.gameId;
      }
    }
    return game.i18n.format("TAVERN.Ui.WindowTitle", { game: name });
  }

  /**
   * Header buttons as plain text links: "Rules" for everyone, "End game" for the GM. No "⋯" menu:
   * everything it would hold is visible (the journal has its own button on the board).
   */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    const header = this.window?.header ?? this.element?.querySelector(".window-header");
    if (!header || header.querySelector(".td-header-link")) return;
    const before = this.window?.close ?? header.querySelector('[data-action="close"]');
    const add = (action, labelKey, extraClass = "") => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `header-control td-header-link ${extraClass}`.trim();
      button.dataset.action = action;
      button.textContent = game.i18n.localize(labelKey);
      if (before?.parentElement === header) header.insertBefore(button, before);
      else header.append(button);
    };
    if (game.user.isGM) add("endGame", "TAVERN.Ui.EndGame.Button", "td-header-end");
    add("rules", "TAVERN.Ui.Rules");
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
    // Dice are about to be thrown (any roll is shown tumbling first).
    const npcMoving = active ? session.pendingAuto?.seat ?? autoSeatToMove(session) : null;
    const canAct = active && npcMoving === null && canControlSeat(session.seats[current], game.user);
    const layout = gameUi?.layout === "rows" ? "rows" : "turn";
    const mark = gameUi?.selectionMark === "reroll" ? "reroll" : "keep";

    const selectable = new Set(canAct && gameUi ? gameUi.selectable(state, current) : []);
    for (const slot of this.selection) if (!selectable.has(slot)) this.selection.delete(slot);
    const selection = [...this.selection].sort((a, b) => a - b);

    // After a successful analysis: the expert's move, marked over the dice (not as a selection).
    const skills = skillsOf(session, current);
    const hint = canAct && skills.analyzed === true ? gameDef.advise(state, current) : null;
    const hintSlots = new Set(hint?.slots ?? []);

    /** The dice of a seat, as buttons (big) — tumbling if it is about to throw. */
    const diceOf = seat => {
      if (npcMoving === seat) return npcDice(session, gameUi, gameDef, seat, mark);
      return (gameUi ? gameUi.seatDice(state, seat) : []).filter(die => die.status === "live").map(die => {
        const mine = seat === current;
        const clickable = mine && selectable.has(die.slot) && !this.pending;
        return dieButtonHtml({
          slot: die.slot,
          face: die.face,
          clickable,
          selected: mine && this.selection.has(die.slot),
          hinted: mine && hintSlots.has(die.slot),
          mark
        });
      });
    };

    const seats = session.seats.map((seat, index) => seatView(session, gameUi, index, { active, current, canAct }));

    // Turn layout: scores above the table, the current player's dice on it.
    let scoreboard = null;
    let table;
    const previewCombos = canAct && gameUi?.previewCombos ? gameUi.previewCombos(state, current, selection) : [];
    const selectionPoints = previewCombos.reduce((sum, combo) => sum + combo.points, 0);
    if (layout === "turn") {
      const half = Math.ceil(seats.length / 2);
      scoreboard = {
        left: seats.slice(0, half),
        right: seats.slice(half).map(seat => ({ ...seat, mirrored: true })),
        center: centerBox(session),
        crowded: seats.length > 2
      };
      const kept = gameUi?.history && active ? gameUi.history(state, current) : [];
      const keptTotal = kept.reduce((sum, group) => sum + group.points, 0);
      table = {
        dice: active ? diceOf(current) : [],
        kept: kept.map(group => ({ dice: group.faces.map(miniDieHtml).join(""), points: group.points })),
        keptTotal: kept.length ? `+${formatNumber(keptTotal)}` : "",
        turnTotal: kept.length || previewCombos.length ? formatNumber(keptTotal + selectionPoints) : null
      };
    } else {
      table = {
        rows: seats.map((seat, index) => {
          const panel = gameUi?.seatPanel ? gameUi.seatPanel(state, index) : null;
          return {
            ...seat,
            dice: diceOf(index),
            tokens: tokensSvg(seat.scoreValue ?? 0, seat.scoreOf ?? 0),
            // "You · Rerolling": who you are goes with the status, so a long name keeps its room.
            status: [seat.isMine ? game.i18n.localize("TAVERN.Ui.You") : "", panel?.status ? t(panel.status) : ""]
              .filter(Boolean).join(" · "),
            hand: panel?.hand ? t(panel.hand) : "",
            handCaption: panel?.hand && panel?.handCaption ? t(panel.handCaption) : ""
          };
        })
      };
    }

    const info = gameUi?.tableInfo ? gameUi.tableInfo(state) : null;
    const pot = potView(session.pot);
    const infoBar = layout === "rows" ? {
      round: game.i18n.format("TAVERN.Ui.Round", { round: info?.round ?? session.round ?? 1 }),
      pot: pot ? potShort(pot) : null,
      goal: info?.goal ? t(info.goal) : ""
    } : null;

    // What the table says: round and whose turn, what to do now, the last thing that happened.
    const preview = canAct && gameUi?.preview ? gameUi.preview(state, current, selection) : null;
    const roundLabel = game.i18n.format("TAVERN.Ui.Round", { round: session.round ?? 1 });
    let label;
    let instruction = preview ? t(preview) : "";
    if (session.status === "cancelled") {
      label = t({ key: "TAVERN.Card.Cancelled" });
    } else if (!active) {
      label = t({ key: "TAVERN.Card.Finished" });
      const winners = session.winners ?? [];
      instruction = winners.length ? t({ key: "TAVERN.Ui.Winner", data: { player: winners[0] } }) : "";
    } else if (layout === "rows" && canAct) {
      // Rows: what is selected is said under the rows; nothing else to say above them.
      label = `${roundLabel} · ${t({ key: session.seats[current].userId === game.user.id ? "TAVERN.Ui.YourTurn" : "TAVERN.Ui.TurnOf", data: { player: current } })}`;
      instruction = "";
    } else if (npcMoving !== null) {
      label = `${roundLabel} · ${t({ key: "TAVERN.Ui.NpcMoving", data: { player: npcMoving } })}`;
    } else if (canAct) {
      label = `${roundLabel} · ${t({ key: session.seats[current].userId === game.user.id ? "TAVERN.Ui.YourTurn" : "TAVERN.Ui.TurnOf", data: { player: current } })}`;
    } else {
      label = `${roundLabel} · ${t({ key: "TAVERN.Ui.TurnOf", data: { player: current } })}`;
      if (!instruction) instruction = t({ key: "TAVERN.Ui.WaitingFor", data: { player: current } });
    }

    this.controls = canAct && gameUi ? gameUi.controls(state, current, selection) : [];
    const actions = this.controls.map((control, index) => ({
      index,
      label: game.i18n.format(control.labelKey, formatNumbers(control.labelData)),
      sub: control.subKey ? game.i18n.format(control.subKey, formatNumbers(control.subData)) : "",
      primary: Boolean(control.primary),
      disabled: Boolean(control.disabled) || this.pending
    }));
    // Main button on the right, as in the mockup: secondary ones first.
    actions.sort((a, b) => Number(a.primary) - Number(b.primary));

    const next = nextButton(session, { active, canAct, mode: this.nextMode, pending: this.pending });

    return {
      canEndGame: active && game.user.isGM,
      layout,
      gameClass: `td-game--${String(session.gameId).replace(/[^a-z0-9-]/giu, "-")}`,
      journalOpen: this.journalOpen,
      bank: bankPanel(session, this.bankOpen),
      scoreboard,
      infoBar,
      table: {
        ...table,
        label,
        busy: npcMoving !== null,
        won: session.status === "finished" && (session.winners ?? []).length > 0,
        instruction,
        news: active ? tableNews(session, gameUi, names) : null,
        combos: previewCombos.map(combo => ({ dice: combo.faces.map(miniDieHtml).join(""), points: combo.points })),
        combosTotal: previewCombos.length ? game.i18n.format("TAVERN.Ui.Points", { points: formatNumber(selectionPoints) }) : "",
        selectionNote: layout === "rows" && canAct && preview ? t(preview) : "",
        hintText: hint ? hintText(hint) : "",
        analysisFailed: canAct && skills.analyzed === false
      },
      actions,
      next,
      showActions: actions.length > 0 || Boolean(next),
      abilities: abilitiesView(session, gameDef, { canAct, current, oneDie: selection.length === 1, pending: this.pending }),
      journal: this.journalOpen ? historyByRound(session, gameUi, names) : []
    };
  }

  /** Keep the newest journal line in view. Tumbling dice are pure CSS (blank faces). */
  _onRender(context, options) {
    super._onRender?.(context, options);
    this.#applyScale();
    // Right click on "Next": switch between one move and "Always next" (not while NPCs already move alone).
    this.element?.querySelector('[data-action="next"]')?.addEventListener("contextmenu", event => {
      event.preventDefault();
      const session = getSession(game.messages.get(this.messageId));
      if (session?.autoNext) return;
      this.nextMode = this.nextMode === "always" ? "once" : "always";
      this.render();
    });
    // "End game" only while the game is running.
    const end = this.element?.querySelector(".td-header-end");
    if (end) end.hidden = !context.canEndGame;
    const journal = this.element?.querySelector(".td-journal-scroll");
    if (journal) journal.scrollTop = journal.scrollHeight;
  }

  /**
   * Taller window, bigger table: the height the window had on its own ("auto", first render) is the
   * base; stretching it down scales the table (dice, text on the felt) by height / base, from 1 to 1.8.
   * The extra room itself goes to the table and to the journal (CSS).
   */
  setPosition(position) {
    const result = super.setPosition(position);
    this.#applyScale();
    return result;
  }

  #applyScale() {
    const element = this.element;
    if (!element) return;
    const height = this.position?.height;
    if (typeof height !== "number") {
      // Sized by its content: remember that height as the base, no scaling.
      if (element.offsetHeight > 0) this.baseHeight = element.offsetHeight;
      element.style.setProperty("--td-scale", "1");
      return;
    }
    const base = this.baseHeight || height;
    const scale = Math.min(1.8, Math.max(1, height / base));
    element.style.setProperty("--td-scale", scale.toFixed(3));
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

  /**
   * The GM's "Next": one NPC move; in "always" mode it lets NPCs move by themselves from now on;
   * while they do, it stops them.
   */
  static async #onNext() {
    const session = getSession(game.messages.get(this.messageId));
    if (!session || this.pending) return;
    if (session.autoNext) {
      await requestAutoNext({ messageId: this.messageId, on: false });
      return;
    }
    if (this.nextMode === "always") {
      this.nextMode = "once";
      await requestAutoNext({ messageId: this.messageId, on: true });
      return;
    }
    this.lock();
    await autoMove({ messageId: this.messageId });
  }

  /** Unfold or fold the pot's details (who put what in). */
  static #onToggleBank() {
    this.bankOpen = !this.bankOpen;
    this.render();
  }

  /** Show or hide the journal column; the window grows or shrinks by its width. */
  static #onToggleJournal() {
    this.journalOpen = !this.journalOpen;
    try {
      localStorage.setItem(JOURNAL_KEY, this.journalOpen ? "1" : "0");
    } catch { /* storage may be unavailable: the choice lasts until the window closes */ }
    this.setPosition({ width: BOARD_WIDTH + (this.journalOpen ? JOURNAL_WIDTH : 0) });
    this.render();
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
      classes: ["tavern-dice", "td-skin", "td-app"],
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
      classes: ["tavern-dice", "td-skin", "td-app"],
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

function readJournalOpen() {
  try {
    return localStorage.getItem(JOURNAL_KEY) === "1";
  } catch {
    return false;
  }
}

/** A player at the table: portrait, name, who they are, score. */
function seatView(session, gameUi, index, { active, current, canAct }) {
  const seat = session.seats[index];
  const state = session.state;
  const mine = seat.userId === game.user.id;
  const parts = gameUi?.scoreParts ? gameUi.scoreParts(state, index) : null;
  const t = key => game.i18n.localize(key);
  const who = mine ? t("TAVERN.Ui.You") : seat.userId === null ? t("TAVERN.Ui.Npc") : game.users.get(seat.userId)?.name ?? "";
  const isCurrent = active && index === current;
  const turn = isCurrent ? t(mine ? "TAVERN.Ui.YourTurnShort" : "TAVERN.Ui.Moving") : "";
  return {
    seat: index,
    name: seat.name,
    initial: initialOf(seat.name),
    img: portraitOf(seat.actorId),
    role: [who, turn].filter(Boolean).join(" · "),
    scoreValue: parts?.value ?? null,
    scoreOf: parts?.of ?? null,
    scoreText: parts ? formatNumber(parts.value) : seatScore(gameUi, state, index),
    scoreOfText: parts ? game.i18n.format("TAVERN.Ui.OutOf", { of: formatNumber(parts.of) }) : "",
    isCurrent,
    isMine: mine,
    isWinner: session.winners?.includes(index) ?? false,
    forfeited: Boolean(seat.forfeited),
    canForfeit: active && !seat.forfeited && canForfeitSeat(seat, game.user)
  };
}

/**
 * The GM's "Next" button, or null. Shown on an NPC's turn; while NPCs move by themselves it is shown on
 * every turn as "Stop NPCs", so the GM can always take the wheel back.
 */
function nextButton(session, { active, canAct, mode, pending }) {
  if (!game.user.isGM || !active) return null;
  const t = key => game.i18n.localize(key);
  if (session.autoNext) {
    return {
      mode: "stop", icon: "fa-stop", label: t("TAVERN.Ui.NextStop"), sub: t("TAVERN.Ui.NextStopSub"),
      tooltip: t("TAVERN.Ui.NextStopHint"), disabled: false
    };
  }
  if (!canAct || !canUseAutoMove(session)) return null;
  const always = mode === "always";
  return {
    mode: always ? "always" : "once",
    icon: always ? "fa-forward-fast" : "fa-forward-step",
    label: t(always ? "TAVERN.Ui.NextAlways" : "TAVERN.Ui.Next"),
    sub: t(always ? "TAVERN.Ui.NextAlwaysSub" : "TAVERN.Ui.NextSub"),
    tooltip: t(always ? "TAVERN.Ui.NextAlwaysHint" : "TAVERN.Ui.NextHint"),
    disabled: pending
  };
}

/** The middle box of the scoreboard: the pot, or what wins the game when nothing is bet. */
function centerBox(session) {
  const pot = potView(session.pot);
  if (pot) return { label: game.i18n.localize("TAVERN.Bet.Pot"), ...potShort(pot), button: true, note: pot.settledLabel };
  return { label: game.i18n.localize("TAVERN.Ui.RoundShort"), value: String(session.round ?? 1), items: "", button: false, note: "" };
}

/** The pot in a few characters: the gold, and how many items (the details open on click). */
function potShort(pot) {
  const gold = pot.gold ? `${formatNumber(pot.gold)} ${game.i18n.localize("TAVERN.Bet.Gp")}` : "";
  const items = pot.itemCount ? game.i18n.format("TAVERN.Bet.ItemsCount", { count: pot.itemCount }) : "";
  return { value: gold || items, items: gold ? items : "" };
}

/**
 * The pot unfolded: what each player put in (gold, items with their pictures), and the total.
 * Null when nothing is at stake or the panel is folded.
 */
function bankPanel(session, open) {
  const pot = session.pot;
  if (!open || !pot || potIsEmpty(pot)) return null;
  const gp = game.i18n.localize("TAVERN.Bet.Gp");
  const rows = session.seats.map((seat, index) => ({
    name: seat.name,
    initial: initialOf(seat.name),
    img: portraitOf(seat.actorId),
    gold: pot.gold?.[index] ? `${formatNumber(pot.gold[index])} ${gp}` : "",
    items: pot.items.filter(item => item.seat === index)
      .map(item => ({ name: item.name, img: item.img, quantity: item.quantity > 1 ? `×${item.quantity}` : "" }))
  })).filter(row => row.gold || row.items.length);
  const view = potView(pot);
  return {
    rows,
    total: [view.gold ? `${formatNumber(view.gold)} ${gp}` : "", view.itemCount ? game.i18n.format("TAVERN.Bet.ItemsCount", { count: view.itemCount }) : ""]
      .filter(Boolean).join(" + "),
    settled: view.settledLabel
  };
}

/**
 * Abilities of the player at this screen: they never disappear, they only become unavailable,
 * so the window doesn't jump. On your turn they are for your seat; otherwise they show your own.
 */
function abilitiesView(session, gameDef, { canAct, current, oneDie, pending }) {
  const seat = canAct ? current : session.seats.findIndex(s => s.userId === game.user.id && !s.forfeited);
  if (seat < 0 || session.status !== "active") return [];
  const skills = skillsOf(session, seat);
  const yourTurn = canAct && seat === current;
  const t = key => game.i18n.localize(key);
  const list = [];
  if (supportsDiceSkills(gameDef)) {
    list.push({
      action: "skillReroll", icon: "fa-rotate", label: `${t("TAVERN.Skill.Reroll")} · ${skills.rerolls}`,
      state: skills.rerolls > 0 ? "ready" : "off",
      disabled: !yourTurn || !oneDie || skills.rerolls <= 0 || pending,
      tooltip: `${t("TAVERN.Skill.RerollHint")} ${skills.rerolls > 0 ? t("TAVERN.Skill.PickOneDie") : ""}`.trim()
    });
    list.push({
      action: "skillCheat", icon: "fa-hand-sparkles", label: t("TAVERN.Skill.Cheat"),
      state: skills.cheatUsed ? "used" : "ready",
      disabled: !yourTurn || !oneDie || skills.cheatUsed || pending,
      tooltip: `${t("TAVERN.Skill.CheatHint")} ${skills.cheatUsed ? t("TAVERN.Skill.Used") : t("TAVERN.Skill.PickOneDie")}`
    });
  }
  const analysis = { true: "active", false: "failed", null: "ready" }[String(skills.analyzed)] ?? "ready";
  const forfeit = canForfeitSeat(session.seats[seat], game.user) ? {
    action: "forfeit", seat, icon: "fa-flag", label: t("TAVERN.Ui.Forfeit.Button"), state: "danger",
    disabled: pending, tooltip: t("TAVERN.Ui.Forfeit.Hint")
  } : null;
  list.push({
    action: "skillAnalyze", icon: analysis === "active" ? "fa-brain" : "fa-magnifying-glass",
    label: t("TAVERN.Skill.Analyze"),
    badge: analysis === "active" ? "fa-check" : analysis === "failed" ? "fa-xmark" : "",
    state: analysis,
    disabled: !yourTurn || skills.analyzed !== null || pending,
    tooltip: analysis === "active" ? t("TAVERN.Skill.AnalyzeActive")
      : analysis === "failed" ? t("TAVERN.Skill.AnalyzeFailed") : t("TAVERN.Skill.AnalyzeHint")
  });
  if (forfeit) list.push(forfeit);
  return list;
}

/** The latest notable event (a zonk, a round won…), shown on the table itself. */
function tableNews(session, gameUi, names) {
  const events = (session.lastEvents ?? []).filter(event => !event.gmOnly);
  for (let i = events.length - 1; i >= 0; i--) {
    const line = recapLine(events[i], gameUi, names);
    if (line.tone === "good" || line.tone === "bad") {
      return { ...line, dice: line.dice.map(d => d.html).join(""), icon: iconOf(events[i], gameUi, line.tone) };
    }
  }
  return null;
}

/** One die as a button: pips, selection frame with its mark (keep ✓ / reroll ↻), advice marker. */
function dieButtonHtml({ slot, face, clickable = false, selected = false, hinted = false, rolling = false, mark = "keep" }) {
  const classes = ["td-die", "td-die--big",
    clickable ? "td-die--selectable" : "",
    selected ? `td-die--selected td-die--mark-${mark}` : "",
    hinted ? "td-die--hint" : "",
    rolling ? "td-die--rolling" : dieFaceClass(face)].filter(Boolean).join(" ");
  const tooltip = rolling || face === null ? "" : describeFace(face);
  // The marks are drawn by CSS (::after for the selection, ::before for the advice), not as elements
  // inside the button, so themes can't hide them.
  const label = hinted ? `${tooltip} · ${game.i18n.localize("TAVERN.Skill.HintMark")}` : tooltip;
  return `<button type="button" class="${classes}" data-action="toggleDie" data-slot="${Number(slot)}"
    data-tooltip="${escapeHtml(label)}" ${clickable ? "" : "disabled"}>${rolling ? "" : dieIconHtml(face)}</button>`;
}

function miniDieHtml(face) {
  return dieView(face).html;
}

/**
 * Rounds won as brass tokens: one SVG, so every circle is the same size whatever the layout does
 * around it (separate elements got squashed when the name column ran short of height).
 */
function tokensSvg(won, of) {
  const count = Math.max(0, Math.min(Number(of) || 0, 20));
  if (count === 0) return "";
  const size = 12;
  const step = 15;
  const circles = Array.from({ length: count }, (_, i) =>
    `<circle cx="${i * step + size / 2}" cy="${size / 2}" r="${size / 2 - 1}" class="${i < won ? "td-token-won" : "td-token-empty"}"/>`).join("");
  const width = (count - 1) * step + size;
  return `<svg class="td-tokens" width="${width}" height="${size}" viewBox="0 0 ${width} ${size}" aria-hidden="true">${circles}</svg>`;
}

function initialOf(name) {
  return (String(name ?? "").trim()[0] ?? "?").toUpperCase();
}

/** The character's portrait, unless it is Foundry's placeholder (then the initial is shown). */
function portraitOf(ref) {
  const img = resolveActor(ref)?.img;
  return img && !/mystery-man/u.test(img) ? img : null;
}

/** Numbers in a label's data, written the local way (1 250). */
function formatNumbers(data = {}) {
  return Object.fromEntries(Object.entries(data ?? {}).map(([key, value]) =>
    [key, typeof value === "number" ? formatNumber(value) : value]));
}

function formatNumber(value) {
  if (!Number.isFinite(Number(value))) return String(value ?? "");
  try {
    return new Intl.NumberFormat(game.i18n.lang).format(Number(value));
  } catch {
    return String(value);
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
    itemCount: pot.items.reduce((sum, item) => sum + (item.quantity ?? 1), 0),
    settledLabel: pot.settled ? game.i18n.localize(pot.settled === "paid" ? "TAVERN.Bet.Paid" : "TAVERN.Bet.Refunded") : ""
  };
}

/**
 * Dice of a seat that is about to throw. The GM announces the move first (session.pendingAuto),
 * so only the dice that are really thrown tumble; kept dice stay still and are highlighted.
 * Before the announcement arrives nothing tumbles; for addons without `ui.autoPreview` the whole set does.
 */
function npcDice(session, gameUi, gameDef, seat, mark) {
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
  const dice = shown.map(die => dieButtonHtml({
    slot: die.slot, face: die.face, rolling: rolling.has(die.slot), selected: chosen.has(die.slot), mark
  }));
  for (let i = 0; i < preview.freshDice; i++) dice.push(dieButtonHtml({ slot: 100 + i, face: null, rolling: true }));
  return dice;
}

/** Journal icons for core events; games add theirs with `ui.eventIcon(event)`. */
const CORE_ICONS = {
  "TAVERN.Event.Win": "fa-crown",
  "TAVERN.Event.Forfeit": "fa-flag",
  "TAVERN.Event.Cancelled": "fa-stop",
  "TAVERN.Skill.Event.Reroll": "fa-rotate",
  "TAVERN.Skill.Event.Caught": "fa-hand",
  "TAVERN.Skill.Event.Analyze": "fa-magnifying-glass"
};

function iconOf(event, gameUi, tone) {
  if (event.gmOnly) return "fa-eye-slash";
  if (/^TAVERN\.Bet\.Event\./u.test(event.key)) return "fa-coins";
  return CORE_ICONS[event.key] ?? gameUi?.eventIcon?.(event)
    ?? (tone === "good" ? "fa-circle-check" : tone === "bad" ? "fa-circle-xmark" : "fa-circle-dot");
}

/**
 * The game's journal: events grouped by round, oldest first, each with an icon, the players'
 * names in bold, the dice and points under it. The events of the latest request are marked.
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
    const line = recapLine(event, gameUi, names);
    round.lines.push({
      html: boldNames(line.text, names),
      tone: event.gmOnly ? "secret" : line.tone,
      icon: iconOf(event, gameUi, line.tone),
      dice: line.dice.map(d => d.html).join(""),
      after: line.after,
      isNew: index >= firstNew,
      secret: Boolean(event.gmOnly)
    });
  });
  return rounds;
}

/** Escape a journal line and put the players' names in bold. */
function boldNames(text, names) {
  const html = escapeHtml(text);
  const wanted = [...new Set(names)].filter(Boolean).map(escapeHtml).sort((a, b) => b.length - a.length);
  if (wanted.length === 0) return html;
  // One pass with the longest names first, so "Al" never lands inside an already bold "Alice".
  const pattern = new RegExp(wanted.map(name => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|"), "gu");
  return html.replace(pattern, match => `<b>${match}</b>`);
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

/** Small pieces of the window template, used for both layouts. */
const PARTIALS = {
  tdAvatar: `<span class="td-avatar">{{#if img}}<img src="{{img}}" alt="">{{else}}{{initial}}{{/if}}</span>`,
  tdSeatChip: `<div class="td-seat-chip {{#if mirrored}}td-seat-chip--mirrored{{/if}} {{#if isCurrent}}td-seat-chip--current{{/if}}
      {{#if isWinner}}td-seat-chip--winner{{/if}} {{#if forfeited}}td-seat-chip--out{{/if}}">
    {{> tdAvatar}}
    <div class="td-seat-chip-text">
      <span class="td-name">{{#if isWinner}}<i class="fas fa-crown"></i> {{/if}}{{name}}</span>
      <span class="td-muted">{{#if forfeited}}{{localize "TAVERN.Ui.Forfeited"}}{{else}}{{role}}{{/if}}</span>
    </div>
    <div class="td-seat-chip-score"><span class="td-score">{{scoreText}}</span><span class="td-muted">{{scoreOfText}}</span></div>
  </div>`
};

export function registerGameWindowHooks() {
  for (const [name, source] of Object.entries(PARTIALS)) Handlebars.registerPartial(name, source);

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
