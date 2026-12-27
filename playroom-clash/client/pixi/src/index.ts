import type { Command, Event, View } from 'playroom-clash/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'playroom-clash-shared';
import { createTable } from './table.js';

/**
 * Playroom Clash drawn with Pixi, with the helpers of the Pixi kit. Troops drop onto their bases,
 * and a troop goes from the rack to a base by dragging it there or by two clicks. The keys work
 * through invisible buttons over the board.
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
