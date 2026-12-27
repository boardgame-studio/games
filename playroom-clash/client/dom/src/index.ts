import type { Command, Event, View } from 'playroom-clash/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'playroom-clash-shared';
import { createTable } from './table.js';

/**
 * Playroom Clash in HTML, CSS and SVG. A troop goes from the rack to a base by dragging it there, by
 * a tap on the troop and then on the base, or with the keys. Pointing at a base shows its stack.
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
