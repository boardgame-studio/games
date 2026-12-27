import type { Command, MarkPlaced, View } from 'tic-tac-toe/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'tic-tac-toe-shared';
import { createBoard } from './board.js';

/**
 * Tic-tac-toe in HTML and CSS: a grid of nine buttons. A tap, a click or Enter places the mark, and
 * the arrow keys move between the cells. It is the smallest renderer of the protocol.
 */
export default defineRenderer<View, Command, MarkPlaced, BrowserHost>({
  start(host, session) {
    const sound = playSounds(host, session);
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
        sound.stop();
        return Promise.resolve();
      },
    });
  },
});
