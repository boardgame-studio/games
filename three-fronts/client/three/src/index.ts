import type { Command, Event, View } from 'three-fronts/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'three-fronts-shared';
import { createTable } from './table.js';

/**
 * Three Fronts in 3D, drawn with three.js. The cards lie on a table with a thickness, under a light
 * that casts shadows, and the player can turn and zoom the camera. A card goes to a front with a tap
 * on it and then on the front, by lifting and dragging it there, or with the keys.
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
