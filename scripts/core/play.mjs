/**
 * Player-facing commands, shared by the API (console, macros) and the game window.
 */
import { MODULE_ID } from "./constants.mjs";
import { getSession, findLatestActiveMessage } from "./chat.mjs";
import { requestStart, requestAction, requestForfeit, requestAutoMove } from "./sockets.mjs";
import { canControlSeat, canForfeitSeat } from "./session.mjs";
import { escapeHtml } from "./html.mjs";

/**
 * Start a game. Seats in turn order.
 *   startGame({ gameId: "poker", seats: [
 *     { actorId: "<PC id>", userId: "<player user id>" },
 *     { actorId: "<NPC id>", auto: true }               // GM-controlled NPC that plays by itself
 *   ], options: { roundsToWin: 1 } })                    // optional, see the game's optionFields
 */
export function startGame({ gameId, seats, options }) {
  return requestStart({ gameId, seats, options });
}

/**
 * Make a move. By default: in the newest running game, for the seat whose turn it is.
 *   act({ type: "roll" })
 *   act({ type: "keep", slots: [0, 2], then: "roll" }, { messageId })
 */
export function act(action, { messageId, seat } = {}) {
  const found = findGame(messageId);
  if (!found) return Promise.resolve();
  return requestAction({
    messageId: found.message.id,
    seat: seat ?? found.session.state.current,
    action,
    version: found.session.version
  });
}

/** Let the advisor make the current move (if auto-play is allowed, or for the GM). */
export function autoMove({ messageId } = {}) {
  const found = findGame(messageId);
  if (!found) return Promise.resolve();
  const { message, session } = found;
  if (!canUseAutoMove(session)) {
    ui.notifications.warn(game.i18n.localize("TAVERN.Error.AutoPlayDisabled"));
    return Promise.resolve();
  }
  const seat = session.state.current;
  if (!canControlSeat(session.seats[seat], game.user)) {
    ui.notifications.warn(game.i18n.localize("TAVERN.Error.NotYourSeat"));
    return Promise.resolve();
  }
  // The GM picks the move, shows it (tumbling dice) for the auto-play pause, then makes it —
  // the same as for an NPC.
  return requestAutoMove({ messageId: message.id, seat, version: session.version });
}

/**
 * Give up. Asks for confirmation first.
 * By default: the newest running game, the first seat this user plays (for the GM: the seat whose turn it is).
 */
export async function forfeit({ messageId, seat } = {}) {
  const found = findGame(messageId);
  if (!found) return;
  const { message, session } = found;
  const target = seat ?? defaultSeat(session);
  const seatInfo = session.seats[target];
  if (!seatInfo || seatInfo.forfeited || !canForfeitSeat(seatInfo, game.user)) {
    ui.notifications.warn(game.i18n.localize("TAVERN.Error.NotYourSeat"));
    return;
  }
  const confirmed = await foundry.applications.api.DialogV2.confirm({
    window: { title: "TAVERN.Ui.Forfeit.Title" },
    content: `<p>${escapeHtml(game.i18n.format("TAVERN.Ui.Forfeit.Question", { player: seatInfo.name }))}</p>`,
    rejectClose: false
  });
  if (!confirmed) return;
  await requestForfeit({ messageId: message.id, seat: target });
}

function defaultSeat(session) {
  const own = session.seats.findIndex(seat => seat.userId === game.user.id && !seat.forfeited);
  return own >= 0 ? own : session.state.current;
}

export function canUseAutoMove(session) {
  return session.status === "active" && (game.user.isGM || game.settings.get(MODULE_ID, "allowAutoPlay"));
}

function findGame(messageId) {
  const message = messageId ? game.messages.get(messageId) : findLatestActiveMessage();
  const session = getSession(message);
  if (!session) {
    ui.notifications.warn(game.i18n.localize("TAVERN.Error.NoGame"));
    return null;
  }
  return { message, session };
}
