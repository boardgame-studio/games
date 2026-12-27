import type { Command, Event, View } from 'gem-rivals/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'gem-rivals-shared';
import { createTable } from './table.js';

/**
 * Gem Rivals in HTML and CSS. A tap on a card offers to buy or reserve it, and gems are marked on
 * the board and then taken with a button. Cards and decks can also be dragged to the own panel.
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
