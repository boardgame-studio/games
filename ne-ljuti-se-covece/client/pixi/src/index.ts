import type { Command, Event, View } from 'ne-ljuti-se-covece/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'ne-ljuti-se-covece-shared';
import { createBoard } from './board.js';

/**
 * Ne ljuti se čoveče drawn with Pixi, with the helpers of the Pixi kit. The die
 * rolls when the player taps it, a piece moves with a tap or a drag to its target, pieces hop from
 * field to field, and a captured piece slides back home.
 */
export default defineRenderer<View, Command, Event, BrowserHost>({
  async start(host, session) {
    const sound = playSounds(host, session);
    const board = await createBoard(
      host,
      (command) => {
        session.send(command);
      },
      sound,
    );
    const remove = session.onMessage((message) => {
      board.receive(message).then(
        (revision) => {
          if (revision !== null) session.reportShown(revision);
        },
        (error: unknown) => {
          host.reportError(error);
        },
      );
    });
    return {
      stop() {
        remove();
        board.stop();
        sound.stop();
        return Promise.resolve();
      },
    };
  },
});
