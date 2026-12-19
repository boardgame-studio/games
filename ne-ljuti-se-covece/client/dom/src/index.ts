import type { Command, Event, View } from 'ne-ljuti-se-covece/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { createBoard } from './board.js';

/**
 * Ne ljuti se čoveče in HTML and CSS for two to four players. The board is a CSS grid. A button
 * rolls the die, and a tap on a marked piece moves it. Pointing at a piece shows its path.
 */
export default defineRenderer<View, Command, Event, BrowserHost>({
  start(host, session) {
    const board = createBoard(host, (command) => {
      session.send(command);
    });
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
        return Promise.resolve();
      },
    });
  },
});
