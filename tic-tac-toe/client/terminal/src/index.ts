import type { Command, MarkPlaced, View } from 'tic-tac-toe/rules';
import { ask, describeTurn } from '@boardgame-studio/renderer-kit-terminal';
import {
  defineRenderer,
  type RendererUpdate,
  type TerminalHost,
} from '@boardgame-studio/renderer-protocol';
import { drawBoard, markOf } from './board.js';

type Update = RendererUpdate<View, Command, MarkPlaced>;

/**
 * Tic-tac-toe in a terminal. It draws the board after every move, and asks for the number of a
 * free cell when it is the player's turn.
 */
export default defineRenderer<View, Command, MarkPlaced, TerminalHost>({
  start(host, session) {
    // Counts the questions, so that the answer to an old one is not sent.
    let question = 0;

    async function askForCell(update: Update): Promise<void> {
      const asked = ++question;
      const cells = new Set(update.actions.map(({ cell }) => cell + 1));
      const cell = await ask(host, 'Which cell?', (line) => {
        const number = Number(line);
        return cells.has(number)
          ? { value: number - 1 }
          : { problem: `Type the number of a free cell: ${[...cells].join(', ')}.` };
      });
      if (cell !== null && asked === question) session.send({ type: 'PLACE_MARK', cell });
    }

    function show(update: Update): void {
      const status =
        update.actions.length > 0
          ? `Your turn. You play ${markOf(update.view, update.playerId)}.`
          : describeTurn(update);
      host.write(`\n${drawBoard(update.view)}\n\n${status}\n`);
    }

    const remove = session.onMessage((message) => {
      try {
        if (message.type === 'refused') {
          host.write(`${message.refusal.message}\n`);
          if (session.update?.actions.length) void askForCell(session.update);
          return;
        }
        show(message);
        session.reportShown(message.revision);
        if (message.actions.length > 0) void askForCell(message);
        else question++;
      } catch (error) {
        host.reportError(error);
      }
    });
    return Promise.resolve({
      stop() {
        question++;
        remove();
        return Promise.resolve();
      },
    });
  },
});
