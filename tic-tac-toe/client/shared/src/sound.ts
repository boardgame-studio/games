import type { Command, MarkPlaced, View } from 'tic-tac-toe/rules';
import { createSound } from '@boardgame-studio/plugin-sound/audio';
import { moments, pieces } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import type { BrowserHost, RendererSession } from '@boardgame-studio/renderer-protocol';

/** The sounds of Tic-tac-toe, the same in every client. */
export function playSounds(
  host: BrowserHost,
  session: Pick<RendererSession<View, Command, MarkPlaced>, 'onMessage'>,
): { readonly stop: () => void } {
  const sound = createSound<MarkPlaced['type']>(host, {
    effects: {
      MARK_PLACED: pieces.place,
    },
    moments,
  });
  sound.follow(session);
  return { stop: sound.stop };
}
