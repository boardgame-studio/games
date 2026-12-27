import type { Command, Event, View } from 'three-fronts/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'three-fronts-shared';
import { createTable } from './table.js';

/**
 * Three Fronts in HTML and CSS. A card goes from the hand to a front by dragging it there, by a tap
 * on the card and then on the front, or with the keys. The steps of abilities are taps on cards,
 * fronts and buttons.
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
