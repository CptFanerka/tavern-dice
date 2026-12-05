/**
 * Who sits at the table: a reference to a character, as a string stored in seats (`seat.actorId`).
 *
 *   "Actor.abc"                    a character from the sidebar (or a token linked to it)
 *   "Scene.s.Token.t"              an UNLINKED token: its own copy of the character, with its own
 *                                  purse and inventory — stakes are taken from and paid to that copy
 *   "abc" (a bare id)              older games: a sidebar character
 *
 * So ten bandits from one sidebar entry are ten different seats with ten different purses.
 */

/** The reference for a token on the canvas (or its document), or for an actor. */
export function refFor(tokenOrActor) {
  const document = tokenOrActor?.document ?? tokenOrActor;
  if (!document) return null;
  if (document.documentName === "Token") {
    // A linked token is the sidebar character itself; an unlinked one is its own copy.
    return document.actorLink ? document.actor?.uuid ?? null : document.uuid;
  }
  return document.uuid ?? null;
}

/** The character (Actor document) behind a reference, or null. For a token — the token's own actor. */
export function resolveActor(ref) {
  if (!ref) return null;
  let document = null;
  try {
    document = ref.includes(".") ? fromUuidSync(ref) : game.actors.get(ref);
  } catch {
    document = null;
  }
  if (!document) return null;
  if (document.documentName === "Token") return document.actor ?? null;
  return document.documentName === "Actor" ? document : null;
}

/** The token document behind a reference (only for unlinked-token references), or null. */
export function resolveToken(ref) {
  if (!ref?.includes(".Token.")) return null;
  try {
    const document = fromUuidSync(ref);
    return document?.documentName === "Token" ? document : null;
  } catch {
    return null;
  }
}

/** Name to show for a seat: the token's name for a token, the character's name otherwise. */
export function nameFor(ref) {
  return resolveToken(ref)?.name ?? resolveActor(ref)?.name ?? "?";
}
