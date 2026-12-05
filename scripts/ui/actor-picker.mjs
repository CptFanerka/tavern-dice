/**
 * Character search field with our own dropdown (the browser's <datalist> can't be
 * closed by clicking again and has no scrolling in Foundry).
 *
 * Markup per field (built by the dialog):
 *   <div class="td-picker" data-choices="own">       which list of choices this field uses
 *     <input type="text" class="td-picker-input">
 *     <ul class="td-picker-list" hidden></ul>
 *   </div>
 *
 * Behaviour:
 *   click on the field     — open / close the list
 *   typing                 — open and filter (by any part of the name, case-insensitive)
 *   ↑ ↓ Enter              — move and pick; Enter never submits the dialog while the list is open
 *   Esc, click elsewhere   — close (Esc does not close the dialog while the list is open)
 *   characters already chosen in another field are not offered again
 */
import { escapeHtml as esc } from "../core/html.mjs";
import { filterActorChoices } from "./actor-choices.mjs";

const MAX_ITEMS = 200; // enough to scroll through; typing narrows it down anyway

/**
 * @param {HTMLElement} root            dialog element
 * @param {Record<string, {label: string, group: string}[]>} choiceLists   e.g. { own: [...], others: [...] }
 * @param {Record<string, string>} groupLabels   group -> localized text shown on the right
 */
export function attachActorPickers(root, choiceLists, groupLabels) {
  const pickers = [...root.querySelectorAll(".td-picker")];
  const listOf = picker => choiceLists[picker.dataset.choices] ?? [];

  /** Ids of characters already chosen in the OTHER fields — a character can sit at the table once. */
  const takenElsewhere = self => new Set(pickers
    .filter(picker => picker !== self)
    .map(picker => {
      const value = picker.querySelector(".td-picker-input").value.trim();
      return listOf(picker).find(choice => choice.label === value)?.id;
    })
    .filter(Boolean));

  for (const picker of pickers) {
    setUpPicker(picker, listOf(picker), groupLabels, () => takenElsewhere(picker));
  }
}

function setUpPicker(picker, choices, groupLabels, takenIds) {
  const input = picker.querySelector(".td-picker-input");
  const list = picker.querySelector(".td-picker-list");
  let shown = [];
  let active = -1;

  const isOpen = () => !list.hidden;

  const draw = () => {
    const taken = takenIds();
    shown = filterActorChoices(choices, input.value).filter(choice => !taken.has(choice.id)).slice(0, MAX_ITEMS);
    active = Math.min(active, shown.length - 1);
    list.innerHTML = shown.length
      ? shown.map((choice, i) => `
          <li class="td-picker-item ${i === active ? "td-picker-item--active" : ""}" data-index="${i}">
            <span>${esc(choice.label)}</span>
            <span class="td-picker-group">${esc(groupLabels[choice.group] ?? "")}</span>
          </li>`).join("")
      : `<li class="td-picker-empty">${esc(game.i18n.localize("TAVERN.Ui.NewGame.NothingFound"))}</li>`;
  };

  const open = () => {
    active = -1;
    draw();
    matchTheme(list, input);
    list.hidden = false;
  };

  const close = () => {
    list.hidden = true;
    active = -1;
  };

  const pick = index => {
    const choice = shown[index];
    if (!choice) return;
    input.value = choice.label;
    close();
  };

  const highlight = index => {
    active = Math.max(0, Math.min(index, shown.length - 1));
    draw();
    list.querySelector(".td-picker-item--active")?.scrollIntoView({ block: "nearest" });
  };

  input.addEventListener("click", () => (isOpen() ? close() : open()));
  input.addEventListener("input", () => {
    active = -1;
    draw();
    matchTheme(list, input);
    list.hidden = false;
  });

  input.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen()) open();
      highlight(active + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (isOpen()) highlight(active - 1);
    } else if (event.key === "Enter" && isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      pick(active >= 0 ? active : 0);
    } else if (event.key === "Escape" && isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });

  // mousedown, not click: it fires before the input loses focus, and preventDefault keeps the focus.
  list.addEventListener("mousedown", event => {
    event.preventDefault();
    const item = event.target.closest(".td-picker-item");
    if (item) pick(Number(item.dataset.index));
  });

  input.addEventListener("blur", close);
}

/**
 * Take the colors of the current Foundry theme (light or dark, core or a theme module):
 * the window background and the text color of the input. Read at opening time, so a theme
 * switch is picked up without reloading. CSS variables in styles/ are only the fallback.
 */
function matchTheme(list, input) {
  const windowStyle = getComputedStyle(input.closest(".application, .app, .window-app") ?? document.body);
  const inputStyle = getComputedStyle(input);
  const opaque = color => color && !/rgba\([^)]*,\s*0\)|transparent/.test(color);

  if (opaque(windowStyle.backgroundColor) || windowStyle.backgroundImage !== "none") {
    list.style.backgroundColor = opaque(windowStyle.backgroundColor) ? windowStyle.backgroundColor : "";
    list.style.backgroundImage = windowStyle.backgroundImage;
  }
  list.style.color = inputStyle.color;
  list.style.borderColor = inputStyle.borderColor;
}
