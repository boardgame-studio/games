import type { Command, Event, View } from 'hearts/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'hearts-shared';
import { createTable } from './table.js';

/**
 * Hearts drawn with Pixi, with the helpers of the Pixi kit and the Pixi level of the playing cards
 * plugin. A round table with the four players: a tap plays a card, cards fly to the trick, and the
 * trick slides to its winner. The scores stay next to each player.
 */
export default defineRenderer<View, Command, Event, BrowserHost>({
  async start(host, session) {
    const sound = playSounds(host, session);
    const table = await createTable(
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
