import type { Command, Event, View } from 'three-fronts/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'three-fronts-shared';
import { createTable } from './table.js';

/**
 * Three Fronts drawn with Pixi, with the helpers of the Pixi kit. Everything
 * stays on the table: the fronts, the points and the withdrawal table. A card goes to a front with
 * a tap on it and then on the front, by a drag, or with the keys.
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
