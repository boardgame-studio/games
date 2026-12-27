import type { Command, Event, View } from 'tablic/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'tablic-shared';
import { createTable } from './table.js';

/**
 * Tablić in HTML and CSS for two to four players. A card is played from the hand by dragging it to
 * the table, by a double tap, or with the keys. Then each set that it can take is a button.
 */
export default defineRenderer<View, Command, Event, BrowserHost>({
  start(host, session) {
    const sound = playSounds(host, session);
    const table = createTable(host, (command) => {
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
    return Promise.resolve({
      stop() {
        remove();
        table.stop();
        sound.stop();
        return Promise.resolve();
      },
    });
  },
});
