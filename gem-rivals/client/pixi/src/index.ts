import type { Command, Event, View } from 'gem-rivals/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'gem-rivals-shared';
import { createTable } from './table.js';

/**
 * Gem Rivals drawn with Pixi, with the helpers of the Pixi kit. Gems are
 * tapped on the board and taken with a button, or dragged to the own panel. A card or a deck is
 * dragged to the own panel to buy or reserve it, or tapped to do it with a button. Bought cards and
 * paid gems fly where they go.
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
