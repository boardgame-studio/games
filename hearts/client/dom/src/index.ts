import type { Command, Event, View } from 'hearts/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'hearts-shared';
import { createTable } from './table.js';

/**
 * Hearts in HTML and CSS for four players. The hand is a fan at the bottom. A tap marks the cards
 * to pass, and a card is played by dragging it to the table, by a double tap, or with the keys.
 */
export default defineRenderer<View, Command, Event, BrowserHost>({
  start(host, session) {
    const sound = playSounds(host, session);
    const table = createTable(
      host,
      (command) => {
        session.send(command);
      },
      sound.sweep,
    );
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
