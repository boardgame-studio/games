import type { Command, Event, View } from 'tablic/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'tablic-shared';
import { createTable } from './table.js';

/**
 * Tablić drawn with Pixi, with the helpers of the Pixi kit and the Pixi level of the playing cards
 * plugin. A card is dragged from the hand onto the open cards that it takes, which light up on the
 * way; several sets are chosen with taps before. Taken cards slide to the pile of the team.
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
