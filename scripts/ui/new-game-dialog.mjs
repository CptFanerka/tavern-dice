/**
 * Dialog to start a game. Two modes:
 *
 *   GM      — "New game": seats anyone directly. A character owned by a player is played
 *             by that player (the GM's client works that out); any other character is played
 *             by the GM, by hand or with auto-play.
 *   player  — "Challenge": your own character + opponents. Opponents can only be other
 *             players' characters or characters whose tokens you can see on the current scene.
 *             Nobody is seated without saying yes: the GM whispers an invitation to them.
 *             (The GM's client checks all of this again — the dialog only makes it convenient.)
 *
 * Finding characters:
 *   - each seat is a search field with its own dropdown (ui/actor-picker.mjs);
 *   - filled in advance: your selected token (or assigned character), then targeted tokens (T).
 */
import { listGames } from "../core/registry.mjs";
import { startGame } from "../core/play.mjs";
import { requestInvite } from "../core/sockets.mjs";
import { getOptions } from "../core/settings.mjs";
import { escapeHtml as esc } from "../core/html.mjs";
import { buildActorChoices, resolveActorChoice } from "./actor-choices.mjs";
import { attachActorPickers } from "./actor-picker.mjs";
import { openRules } from "./rules.mjs";
import { pickStake } from "./stake-dialog.mjs";
import { refFor, resolveActor } from "../core/actors.mjs";

const MAX_SEATS = 4;

/**
 * @param {object} [previous]  values to show again after a mistake: { gameId, options, seats: [{ text, auto }] }
 */
export async function openNewGameDialog(previous = null) {
  const isGM = game.user.isGM;
  const t = key => game.i18n.localize(key);
  // Who can sit at the table. Every unlinked token is its own seat (own purse, own inventory),
  // so the list holds tokens of this scene as well as characters from the sidebar.
  const entries = seatEntries(isGM);
  const ownEntries = isGM ? entries : entries.filter(entry => entry.actor.isOwner);
  const otherEntries = isGM ? entries : entries.filter(entry => !entry.actor.isOwner
    && (entry.onScene || (entry.actor.hasPlayerOwner && entry.actor.type === "character")));
  const onScene = new Set(entries.filter(entry => entry.onScene).map(entry => entry.ref));
  const lists = {
    own: buildActorChoices(ownEntries.map(toChoiceData), onScene),
    others: buildActorChoices(otherEntries.map(toChoiceData), onScene)
  };
  const names = new Map(entries.map(entry => [entry.ref, entry.name]));

  const prefill = previous?.seats ?? defaultSeats(isGM).map((id, i) => ({
    text: (i === 0 ? lists.own : lists.others).find(c => c.id === id)?.label ?? "",
    auto: ""
  }));
  const groupLabel = {
    player: t("TAVERN.Ui.NewGame.GroupPlayer"),
    scene: t("TAVERN.Ui.NewGame.GroupScene"),
    other: ""
  };

  const games = listGames();
  const gameOptions = games
    .map(g => `<option value="${esc(g.id)}" ${g.id === previous?.gameId ? "selected" : ""}>${esc(t(g.titleKey))}</option>`)
    .join("");

  const seatRows = Array.from({ length: MAX_SEATS }, (_, i) => {
    const label = !isGM && i === 0
      ? t("TAVERN.Ui.Challenge.You")
      : game.i18n.format(isGM ? "TAVERN.Ui.NewGame.Seat" : "TAVERN.Ui.Challenge.Opponent", { number: isGM ? i + 1 : i });
    // GM: who plays this seat — the GM by hand, or auto-play at some level.
    // Level names go first so the narrow select shows them; "Auto-play" is the group heading.
    const option = (value, key) =>
      `<option value="${value}" ${(prefill[i]?.auto ?? "") === value ? "selected" : ""}>${esc(t(key))}</option>`;
    const levels = [
      ["proficiency", "TAVERN.Ai.Proficiency"],
      ["novice", "TAVERN.Ai.Novice"],
      ["average", "TAVERN.Ai.Average"],
      ["expert", "TAVERN.Ai.Expert"]
    ].map(([value, key]) => option(value, key)).join("");
    const playOptions = option("", "TAVERN.Ui.NewGame.PlayManual")
      + `<optgroup label="${esc(t("TAVERN.Ai.Group"))}">${levels}</optgroup>`;
    const autoBox = isGM ? `
        <select name="auto${i}">${playOptions}</select>` : "";
    return `
    <div class="form-group">
      <label>${esc(label)}</label>
      <div class="form-fields">
        <div class="td-picker" data-choices="${i === 0 ? "own" : "others"}">
          <input type="text" class="td-picker-input" name="actor${i}" autocomplete="off"
                 placeholder="${esc(t("TAVERN.Ui.NewGame.Search"))}" value="${esc(prefill[i]?.text ?? "")}">
          <ul class="td-picker-list" hidden></ul>
        </div>${autoBox}
      </div>
    </div>`;
  }).join("");

  // Options of every game (e.g. points to win). Only the selected game's block is shown.
  const optionBlocks = games.map(g => {
    const fields = g.optionFields ?? [];
    if (fields.length === 0) return "";
    const current = previous?.options?.[g.id] ?? getOptions(g.id);
    const rows = fields.map(field => `
      <div class="form-group">
        <label>${esc(t(field.labelKey))}</label>
        <div class="form-fields">
          <input type="number" data-option-game="${esc(g.id)}" data-option-field="${esc(field.name)}" value="${esc(current[field.name])}"
                 min="${field.min ?? ""}" max="${field.max ?? ""}" step="${field.step ?? 1}">
        </div>
      </div>`).join("");
    return `<fieldset data-game-options="${esc(g.id)}"><legend>${esc(t(g.titleKey))}</legend>${rows}</fieldset>`;
  }).join("");

  const hints = isGM
    ? [t("TAVERN.Ui.NewGame.Hint"), t("TAVERN.Ui.NewGame.PlayHint"), t("TAVERN.Ui.NewGame.TokensHint")]
    : [t("TAVERN.Ui.Challenge.Hint"), t("TAVERN.Ui.Challenge.TokensHint")];

  const content = `
    <div class="form-group">
      <label>${esc(t("TAVERN.Ui.NewGame.Game"))}</label>
      <div class="form-fields">
        <select name="gameId">${gameOptions}</select>
        <button type="button" class="td-icon-button" data-open-rules data-tooltip="${esc(t("TAVERN.Ui.Rules"))}">
          <i class="fas fa-question"></i>
        </button>
      </div>
    </div>
    ${optionBlocks}
    <div class="form-group">
      <label class="checkbox">
        <input type="checkbox" name="bet" ${previous?.bet ? "checked" : ""}> <i class="fas fa-coins"></i> ${esc(t("TAVERN.Bet.PlayForStakes"))}
      </label>
      <p class="hint">${esc(t(isGM ? "TAVERN.Bet.HintGM" : "TAVERN.Bet.HintPlayer"))}</p>
    </div>
    ${seatRows}
    ${hints.map(hint => `<p class="hint">${esc(hint)}</p>`).join("")}`;

  const form = await foundry.applications.api.DialogV2.prompt({
    window: { title: isGM ? "TAVERN.Ui.NewGame.Title" : "TAVERN.Ui.Challenge.Title", icon: "fas fa-dice" },
    position: { width: 520 },
    content,
    rejectClose: false,
    classes: ["tavern-dice"],
    render: (event, dialog) => {
      const root = dialog?.element ?? dialog;
      showOptionsOfSelectedGame(root);
      root.querySelector("[data-open-rules]")?.addEventListener("click", () =>
        openRules(root.querySelector('select[name="gameId"]').value));
      attachActorPickers(root, lists, groupLabel);
    },
    ok: {
      label: isGM ? "TAVERN.Ui.NewGame.Start" : "TAVERN.Ui.Challenge.Send",
      icon: isGM ? "fas fa-play" : "fas fa-hand-fist",
      callback: (event, button) => readForm(button.form, isGM)
    }
  });
  if (!form) return;

  // Turn the typed names into actors. On a mistake, show the dialog again with the same values.
  const seats = [];
  for (const [i, seat] of form.seats.entries()) {
    if (!seat.text.trim()) continue;
    const actorId = resolveActorChoice(i === 0 ? lists.own : lists.others, seat.text, names);
    if (!actorId) {
      ui.notifications.warn(game.i18n.format("TAVERN.Ui.NewGame.NotFound", { name: seat.text }));
      return openNewGameDialog(form);
    }
    if (seats.some(other => other.actorId === actorId)) {
      ui.notifications.warn(game.i18n.format("TAVERN.Ui.NewGame.Twice", { name: names.get(actorId) ?? seat.text }));
      return openNewGameDialog(form);
    }
    seats.push({ actorId, auto: Boolean(seat.auto), aiLevel: seat.auto || "proficiency" });
  }
  if (seats.length < 2 || (!isGM && !form.seats[0].text.trim())) {
    ui.notifications.warn(t(isGM ? "TAVERN.Ui.NewGame.NeedTwo" : "TAVERN.Ui.Challenge.NeedBoth"));
    return openNewGameDialog(form);
  }

  const options = form.options[form.gameId] ?? {};
  const actorIds = seats.map(s => s.actorId);

  if (isGM && !form.bet) {
    // No stakes: the GM seats everyone directly, as before.
    await startGame({ gameId: form.gameId, seats, options });
    return;
  }

  // A player's challenge, or a game for stakes: everyone has to agree first.
  let stake = { gold: 0, items: [] };
  if (!isGM && form.bet) {
    stake = await pickStake(resolveActor(actorIds[0]), { confirmLabel: "TAVERN.Ui.Challenge.Send" });
    if (stake === null) return; // closed: don't send anything
  }
  await requestInvite({
    gameId: form.gameId, actorIds, options, sceneId: canvas?.scene?.id,
    bet: form.bet, gold: stake.gold, items: stake.items
  });
  ui.notifications.info(t("TAVERN.Ui.Challenge.Sent"));
}

/** Show only the option block of the chosen game, and switch it when the choice changes. */
function showOptionsOfSelectedGame(root) {
  const select = root?.querySelector?.('select[name="gameId"]');
  if (!select) return;
  const update = () => {
    for (const block of root.querySelectorAll("[data-game-options]")) {
      block.hidden = block.dataset.gameOptions !== select.value;
    }
  };
  select.addEventListener("change", update);
  update();
}

function readForm(form, isGM) {
  const options = {};
  // Game ids of addons may contain dots, so ids live in data attributes, not in input names.
  for (const input of form.querySelectorAll("input[data-option-field]")) {
    (options[input.dataset.optionGame] ??= {})[input.dataset.optionField] = Number(input.value);
  }
  return {
    gameId: form.elements.gameId.value,
    options,
    bet: Boolean(form.elements.bet?.checked),
    seats: Array.from({ length: MAX_SEATS }, (_, i) => ({
      text: form.elements[`actor${i}`].value,
      auto: isGM ? form.elements[`auto${i}`].value : ""
    }))
  };
}

function toChoiceData(entry) {
  return {
    id: entry.ref,
    name: entry.name,
    folder: entry.folder,
    isPlayerCharacter: entry.actor.hasPlayerOwner && entry.actor.type === "character"
  };
}

/**
 * Everyone who could take a seat: { ref, name, folder, actor, onScene }.
 *   tokens of the current scene (GM: all; player: the ones they can see) — an unlinked token by
 *   its own reference and name, a linked one as its sidebar character;
 *   characters from the sidebar (GM: all; player: the ones they can see).
 */
function seatEntries(isGM) {
  const entries = new Map();
  for (const token of canvas?.tokens?.placeables ?? []) {
    if (!token.actor) continue;
    if (!isGM && (!token.visible || token.document.hidden)) continue;
    const ref = refFor(token);
    if (!ref) continue;
    entries.set(ref, {
      ref,
      name: token.document.actorLink ? token.actor.name : token.document.name,
      folder: null,
      actor: token.actor,
      onScene: true
    });
  }
  for (const actor of game.actors) {
    if (!actor.visible || entries.has(actor.uuid)) continue;
    entries.set(actor.uuid, { ref: actor.uuid, name: actor.name, folder: actor.folder?.name ?? null, actor, onScene: false });
  }
  return [...entries.values()];
}

/**
 * Seats to fill in advance (references, null = leave empty).
 *   GM:     selected tokens, then targeted tokens.
 *   player: seat 1 = your selected token or your assigned character; then targeted tokens.
 */
function defaultSeats(isGM) {
  const refs = [];
  const add = ref => { if (ref && !refs.includes(ref)) refs.push(ref); };
  const controlled = canvas?.tokens?.controlled ?? [];
  if (isGM) {
    controlled.forEach(token => add(refFor(token)));
  } else {
    const ownToken = controlled.find(token => token.actor?.isOwner);
    refs.push(ownToken ? refFor(ownToken) : game.user.character?.uuid ?? null); // seat 1 is always the player's own
  }
  for (const token of game.user.targets ?? []) add(refFor(token));
  return refs.slice(0, MAX_SEATS);
}
