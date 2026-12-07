/**
 * Dialog to start a game. Two modes:
 *
 *   GM      — "New game": seats anyone directly. A character owned by a player is played
 *             by that player (the GM's client works that out); any other character is played
 *             by the GM: by hand, or with "Next" at the level and cheating style chosen here.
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
import { npcStyleSelects, readNpcStyle } from "./npc-style.mjs";
import { refFor, resolveActor } from "../core/actors.mjs";
import { dieIconHtml, dieFaceClass } from "./die-icon.mjs";

const MAX_SEATS = 4;

/**
 * @param {object} [previous]  values to show again after a mistake: { gameId, options, seats: [{ text, style }] }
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
    style: null
  }));
  const groupLabel = {
    player: t("TAVERN.Ui.NewGame.GroupPlayer"),
    scene: t("TAVERN.Ui.NewGame.GroupScene"),
    other: ""
  };

  const games = listGames();
  const chosenGame = games.some(g => g.id === previous?.gameId) ? previous.gameId : games[0]?.id;

  // The game menu: a card per game with a cover drawn by CSS (felt or wood, a few dice on it).
  const gameCards = games.map(g => {
    const card = g.card ?? {};
    const facts = card.factsKey ? t(card.factsKey) : game.i18n.format("TAVERN.Ui.NewGame.Dice", { count: g.diceCount });
    return `
    <label class="td-game-card">
      <input type="radio" name="gameId" value="${esc(g.id)}" ${g.id === chosenGame ? "checked" : ""}>
      <span class="td-cover td-cover--${card.cover === "wood" ? "wood" : "felt"}">${coverDice(g.diceCount, card.cover)}</span>
      <span class="td-game-card-title">${esc(t(g.titleKey))}</span>
      ${card.taglineKey ? `<span class="td-muted">${esc(t(card.taglineKey))}</span>` : ""}
      <span class="td-game-card-facts">${esc(facts)}</span>
      <button type="button" class="td-icon-btn td-game-card-rules" data-open-rules="${esc(g.id)}"
              data-tooltip="${esc(t("TAVERN.Ui.Rules"))}"><i class="fas fa-question"></i></button>
    </label>`;
  }).join("");

  // Seats: a card each, with the portrait of whoever is chosen; NPC behaviour folds away.
  const seatCards = Array.from({ length: MAX_SEATS }, (_, i) => {
    const label = !isGM && i === 0
      ? t("TAVERN.Ui.Challenge.You")
      : game.i18n.format(isGM ? "TAVERN.Ui.NewGame.Seat" : "TAVERN.Ui.Challenge.Opponent", { number: isGM ? i + 1 : i });
    const npc = isGM ? `
        <details class="td-npc-details">
          <summary>${esc(t("TAVERN.Ui.NewGame.NpcBehaviour"))}</summary>
          ${npcStyleSelects(`seat${i}`, prefill[i]?.style)}
        </details>` : "";
    return `
    <div class="td-seat-card" data-seat="${i}">
      <span class="td-avatar" data-avatar>${i + 1}</span>
      <div class="td-seat-card-body">
        <span class="td-caps">${esc(label)}</span>
        <div class="td-picker" data-choices="${i === 0 ? "own" : "others"}">
          <input type="text" class="td-picker-input" name="actor${i}" autocomplete="off"
                 placeholder="${esc(t("TAVERN.Ui.NewGame.Search"))}" value="${esc(prefill[i]?.text ?? "")}">
          <ul class="td-picker-list" hidden></ul>
        </div>${npc}
      </div>
    </div>`;
  }).join("");

  // Options of every game (e.g. points to win). Only the chosen game's block is shown.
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
    return `<div data-game-options="${esc(g.id)}">${rows}</div>`;
  }).join("");

  const hints = isGM
    ? [t("TAVERN.Ui.NewGame.Hint"), t("TAVERN.Ui.NewGame.TokensHint")]
    : [t("TAVERN.Ui.Challenge.Hint"), t("TAVERN.Ui.Challenge.TokensHint")];

  const content = `
    <div class="td-newgame">
      <header class="td-newgame-head">
        <h2 class="td-newgame-title">${esc(t("TAVERN.Ui.NewGame.Menu"))}</h2>
        <p class="td-muted">${esc(t("TAVERN.Ui.NewGame.MenuHint"))}</p>
      </header>
      <div class="td-game-cards">${gameCards}</div>

      ${optionBlocks ? `<section class="td-newgame-section">
        <span class="td-caps">${esc(t("TAVERN.Ui.NewGame.WinConditions"))}</span>${optionBlocks}
      </section>` : ""}

      <section class="td-newgame-section">
        <span class="td-caps">${esc(t("TAVERN.Ui.NewGame.Players"))}</span>
        <div class="td-seat-cards">${seatCards}</div>
      </section>

      <section class="td-newgame-section">
        <span class="td-caps">${esc(t("TAVERN.Ui.NewGame.Stakes"))}</span>
        <label class="td-switch-label">
          <input type="checkbox" class="td-switch-input" name="bet" ${previous?.bet ? "checked" : ""}>
          <span class="td-switch" aria-hidden="true"></span>
          ${esc(t("TAVERN.Bet.PlayForStakes"))}
        </label>
        <p class="td-muted">${esc(t(isGM ? "TAVERN.Bet.HintGM" : "TAVERN.Bet.HintPlayer"))}</p>
      </section>

      <footer class="td-newgame-hints">${hints.map(hint => `<p class="td-muted">${esc(hint)}</p>`).join("")}</footer>
    </div>`;

  const form = await foundry.applications.api.DialogV2.prompt({
    window: { title: isGM ? "TAVERN.Ui.NewGame.Title" : "TAVERN.Ui.Challenge.Title", icon: "fas fa-dice" },
    position: { width: 640 },
    content,
    rejectClose: false,
    classes: ["tavern-dice", "td-skin", "td-app"],
    render: (event, dialog) => {
      const root = dialog?.element ?? dialog;
      showOptionsOfSelectedGame(root);
      for (const button of root.querySelectorAll("[data-open-rules]")) {
        button.addEventListener("click", event => {
          event.preventDefault();
          openRules(button.dataset.openRules);
        });
      }
      attachActorPickers(root, lists, groupLabel);
      showPortraits(root, lists, names);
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
    seats.push({ actorId, aiLevel: seat.style?.aiLevel ?? "proficiency", cheat: seat.style?.cheat ?? "never" });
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
    bet: form.bet, gold: stake.gold, items: stake.items,
    styles: isGM ? seats.map(s => ({ aiLevel: s.aiLevel, cheat: s.cheat })) : null // NPC styles, already chosen here
  });
  ui.notifications.info(t("TAVERN.Ui.Challenge.Sent"));
}

/** Show only the option block of the chosen game, and switch it when another card is picked. */
function showOptionsOfSelectedGame(root) {
  const radios = [...(root?.querySelectorAll?.('input[name="gameId"]') ?? [])];
  if (radios.length === 0) return;
  const update = () => {
    const chosen = radios.find(radio => radio.checked)?.value;
    for (const block of root.querySelectorAll("[data-game-options]")) block.hidden = block.dataset.gameOptions !== chosen;
  };
  for (const radio of radios) radio.addEventListener("change", update);
  update();
}

/**
 * Each seat card shows the portrait of the chosen character (or its initial). The NPC section is
 * hidden for a player's character: the player plays it, not the GM.
 */
function showPortraits(root, lists, names) {
  for (const card of root.querySelectorAll(".td-seat-card")) {
    const input = card.querySelector(".td-picker-input");
    const avatar = card.querySelector("[data-avatar]");
    const npc = card.querySelector(".td-npc-details");
    const list = card.querySelector(".td-picker")?.dataset.choices === "own" ? lists.own : lists.others;
    const fallback = String(Number(card.dataset.seat) + 1);
    const update = () => {
      const ref = input.value.trim() ? resolveActorChoice(list, input.value, names) : null;
      const actor = ref ? resolveActor(ref) : null;
      const img = actor?.img && !/mystery-man/u.test(actor.img) ? actor.img : null;
      avatar.replaceChildren();
      if (img) {
        const picture = document.createElement("img");
        picture.src = img;
        picture.alt = "";
        avatar.append(picture);
      } else {
        avatar.textContent = actor ? (names.get(ref) ?? actor.name ?? "?").trim()[0]?.toUpperCase() ?? "?" : fallback;
      }
      card.classList.toggle("td-seat-card--empty", !actor);
      if (npc) npc.hidden = Boolean(actor?.hasPlayerOwner);
    };
    for (const type of ["input", "change", "blur"]) input.addEventListener(type, update);
    update();
  }
}

/** A few dice on a game's cover: scattered on felt, or in a row on wood. Pure CSS, no pictures. */
const COVER_SPOTS = {
  felt: [[18, 30, -12], [38, 58, 8], [52, 22, 15], [66, 54, -6], [30, 12, 4], [78, 26, 20]],
  wood: [[14, 46, -8], [31, 40, 5], [48, 44, -3], [65, 38, 9], [82, 45, -5]]
};

function coverDice(count, cover) {
  const spots = COVER_SPOTS[cover === "wood" ? "wood" : "felt"];
  const faces = [5, 3, 6, 2, 4, 1];
  return spots.slice(0, Math.max(1, Math.min(count ?? spots.length, spots.length))).map(([x, y, turn], i) =>
    `<span class="td-die td-cover-die ${dieFaceClass(faces[i % faces.length])}" style="left:${x}%;top:${y}%;--td-turn:${turn}deg">${dieIconHtml(faces[i % faces.length])}</span>`).join("");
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
      style: isGM ? readNpcStyle(form, `seat${i}`) : null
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
