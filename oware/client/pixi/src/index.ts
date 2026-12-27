import type { Command, Event, View } from 'oware/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'oware-shared';
import { createBoard } from './board.js';

/**
 * Oware drawn with Pixi, with the helpers of the Pixi kit. A wooden board with
 * seeds as stones: sowing moves one seed at a time, and captured seeds fly to the store of the
 * player. A house is sown with a tap, or by dragging its seeds anywhere.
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
