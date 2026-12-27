import type { Command, Event, View } from 'playroom-clash/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'playroom-clash-shared';
import { createTable } from './table.js';

/**
 * Playroom Clash in 3D with three.js. Toy standees stand on a wooden board, and the camera turns
 * with a drag on the table. A troop goes from the rack to a base with a tap on each, or by dragging
 * it there. The keys work through invisible buttons over the board.
 */
export default defineRenderer<View, Command, Event, BrowserHost>({
  async start(host, session) {
    const sound = playSounds(host, session);
    const table = await createTable(host, (command) => {
      session.send(command);
    });
    const remove = session.onMessage((message) => {
      table.receive(message).then(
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
        table.stop();
        sound.stop();
        return Promise.resolve();
      },
    };
  },
});
