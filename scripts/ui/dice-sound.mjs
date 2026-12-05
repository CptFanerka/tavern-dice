/**
 * Dice sound: Foundry's own dice sound (CONFIG.sounds.dice), played only on the clients of
 * people who play in this game, quietly (client setting "Dice sound volume", 0 = off).
 * It goes through the interface channel, so Foundry's interface volume applies on top.
 *
 * When: as the dice start tumbling (the GM announced a throw). If there was no tumbling
 * (animation turned off), when the result with a roll arrives.
 */
import { MODULE_ID } from "../core/constants.mjs";
import { getSession } from "../core/chat.mjs";
import { getGame } from "../core/registry.mjs";
import { movePreview } from "../core/session.mjs";

const seen = new Map(); // messageId -> { version, count, tumbled } — what this client already heard

export function registerDiceSound() {
  Hooks.on("updateChatMessage", message => {
    const session = getSession(message);
    if (!session || !playsInGame(session)) return;

    const previous = seen.get(message.id);
    const events = session.lastEvents ?? [];
    const versionChanged = !previous || session.version !== previous.version;

    if (!versionChanged) {
      // Same game state, new announcement: the dice start tumbling now.
      if (session.pendingAuto && !previous.tumbled && announcementThrows(session)) {
        playDice();
        previous.tumbled = true;
      }
      return;
    }

    const continues = previous && session.version === previous.version + 1 && events.length > previous.count;
    const fresh = continues ? events.slice(previous.count) : events;
    const alreadyHeard = previous?.tumbled;
    seen.set(message.id, { version: session.version, count: events.length, tumbled: false });

    if (session.pendingAuto && announcementThrows(session)) {
      // A result and the next announcement in one go (e.g. no pause): sound for the new tumbling.
      playDice();
      seen.get(message.id).tumbled = true;
    } else if (!alreadyHeard && fresh.some(isRoll)) {
      playDice();
    }
  });
}

/** Players of this game: their own seat, or the GM when an NPC seat is at the table. */
function playsInGame(session) {
  return session.seats.some(seat => seat.userId === game.user.id || (game.user.isGM && seat.userId === null));
}

function announcementThrows(session) {
  const { seat, action } = session.pendingAuto;
  try {
    const preview = movePreview(getGame(session.gameId), session.state, seat, action);
    return !preview || preview.rollingSlots.length > 0 || preview.freshDice > 0;
  } catch {
    return true;
  }
}

function isRoll(event) {
  return Array.isArray(event.data?.faces) && /\.(Roll|Reroll)$/.test(event.key);
}

function playDice() {
  const volume = game.settings.get(MODULE_ID, "diceVolume");
  const src = CONFIG.sounds?.dice;
  if (!src || !(volume > 0)) return;
  const helper = foundry.audio?.AudioHelper ?? globalThis.AudioHelper;
  // false = play here only, don't broadcast to other clients
  helper?.play({ src, volume, autoplay: true, loop: false, channel: "interface" }, false);
}
