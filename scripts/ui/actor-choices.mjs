/**
 * Character list for the "New game" dialog. Pure: works on plain data, tested in Node.
 *
 * The GM may see hundreds of actors, so the dialog uses a search field with a dropdown
 * instead of a long dropdown. This builds the suggestions:
 *   1. player characters,
 *   2. characters with a token on the current scene,
 *   3. everyone else,
 * each group sorted by name. Every suggestion gets a unique label (the text typed into
 * the field), so the label can be turned back into an actor id.
 */

/**
 * @param {{id: string, name: string, folder: string|null, isPlayerCharacter: boolean}[]} actors
 * @param {Set<string>} onSceneIds  ids of actors with a token on the current scene
 * @returns {{id: string, label: string, group: "player"|"scene"|"other"}[]}
 */
export function buildActorChoices(actors, onSceneIds) {
  const groupOf = actor => (actor.isPlayerCharacter ? "player" : onSceneIds.has(actor.id) ? "scene" : "other");
  const order = { player: 0, scene: 1, other: 2 };

  const sorted = [...actors].sort((a, b) =>
    order[groupOf(a)] - order[groupOf(b)] || a.name.localeCompare(b.name)
    || (a.folder ?? "").localeCompare(b.folder ?? ""));

  // Same name twice: add the folder; still the same: add the start of the id.
  const nameCount = countBy(sorted, a => a.name);
  const withFolder = sorted.map(a => (nameCount.get(a.name) > 1 && a.folder ? `${a.name} (${a.folder})` : a.name));
  const labelCount = countBy(withFolder, label => label);

  return sorted.map((actor, i) => ({
    id: actor.id,
    label: labelCount.get(withFolder[i]) > 1 ? `${withFolder[i]} [${actor.id.slice(-5)}]` : withFolder[i],
    group: groupOf(actor)
  }));
}

/**
 * Find the actor id for what the user typed: exact label first, then a unique
 * case-insensitive match on the label or the plain name.
 * @returns {string|null}
 */
export function resolveActorChoice(choices, typed, names) {
  const text = typed.trim();
  if (!text) return null;
  const exact = choices.find(c => c.label === text);
  if (exact) return exact.id;
  const lower = text.toLocaleLowerCase();
  const loose = choices.filter(c =>
    c.label.toLocaleLowerCase() === lower || names.get(c.id)?.toLocaleLowerCase() === lower);
  return loose.length === 1 ? loose[0].id : null;
}

/**
 * Suggestions for what is typed: every choice whose label contains the text
 * (case-insensitive), keeping the group order. Empty text = everything.
 */
export function filterActorChoices(choices, typed) {
  const text = typed.trim().toLocaleLowerCase();
  if (!text) return choices;
  return choices.filter(choice => choice.label.toLocaleLowerCase().includes(text));
}

function countBy(items, keyOf) {
  const counts = new Map();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return counts;
}
