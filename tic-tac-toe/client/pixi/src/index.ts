import type { Command, MarkPlaced, View } from 'tic-tac-toe/rules';
import { defineRenderer, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { playSounds } from 'tic-tac-toe-shared';
import { createBoard } from './board.js';

/**
 * Tic-tac-toe drawn with Pixi, with the helpers of the Pixi kit. Marks grow
 * stroke by stroke, and the winning line is drawn across the board. A click places a mark, and the
 * keys work through invisible buttons over the cells.
 */
export default defineRenderer<View, Command, MarkPlaced, BrowserHost>({
  async start(host, session) {
    const sound = playSounds(host, session);
    const board = await createBoard(host, (command) => {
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
    return {
      stop() {
        remove();
        board.stop();
        sound.stop();
        return Promise.resolve();
      },
    };
  },
});
