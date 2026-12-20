import { choose, describeTurn } from '@boardgame-studio/renderer-kit-terminal';
import {
  defineRenderer,
  type RendererUpdate,
  type TerminalHost,
} from '@boardgame-studio/renderer-protocol';
import {
  describeCard,
  describeEvent,
  type Command,
  type Event,
  type View,
} from 'three-fronts/rules';
import { describeCommand, describeStep, drawTable } from './text.js';

type Update = RendererUpdate<View, Command, Event>;

/** What the player must do now, in one sentence. */
function instruction(update: Update): string {
  const { view, actions, names, result } = update;
  if (result || actions.length === 0) return describeTurn(update);
  const top = view.tasks.at(-1);
  if (top?.kind === 'step' && top.step.player === view.me)
    return describeStep(top.step, view, names);
  const forced = view.forced[view.me];
  if (forced) return `You must play ${describeCard(forced)} face down.`;
  return 'Your turn. Play a card face up in its own front or face down anywhere, or withdraw.';
}

/**
 * Three Fronts in a terminal. After every change, it writes what happened, the fronts and the hand.
 * When the player must act, it lists the moves by number.
 */
export default defineRenderer<View, Command, Event, TerminalHost>({
  start(host, session) {
    // Counts the questions, so that the answer to an old one is not sent.
    let question = 0;

    async function askForMove(update: Update): Promise<void> {
      const asked = ++question;
      const command = await choose(
        host,
        'Your move:',
        update.actions.map((action) => ({
          label: describeCommand(action, update.view, update.names),
          value: action,
        })),
      );
      if (command !== null && asked === question) session.send(command);
    }

    function show(update: Update): void {
      const context = { playerId: update.playerId, names: update.names };
      const happened = update.events.flatMap((event) => describeEvent(event, context) ?? []);
      host.write(
        [
          '',
          ...happened.map((line) => `* ${line}`),
          ...(happened.length > 0 ? [''] : []),
          drawTable(update.view, update.names),
          '',
          instruction(update),
          '',
        ].join('\n'),
      );
    }

    const remove = session.onMessage((message) => {
      try {
        if (message.type === 'refused') {
          host.write(`${message.refusal.message}\n`);
          if (session.update?.actions.length) void askForMove(session.update);
          return;
        }
        show(message);
        session.reportShown(message.revision);
        if (message.actions.length > 0) void askForMove(message);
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
