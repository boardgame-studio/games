import type { Command, Event, View } from 'oware/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'oware-shared';
import { createBoard } from './board.js';

/**
 * Oware in HTML and CSS. The twelve houses are buttons with their seeds. Sowing moves one seed at a
 * time, and captured seeds go to the store of the player.
 */
export default defineRenderer<View, Command, Event, BrowserHost>({
  start(host, session) {
    const sound = playSounds(host, session);
    const board = createBoard(
      host,
      (command) => {
        session.send(command);
      },
      sound,
    );
    const remove = session.onMessage((message) => {
      board.receive(message).then(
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
        board.stop();
        sound.stop();
        return Promise.resolve();
      },
    });
  },
});
