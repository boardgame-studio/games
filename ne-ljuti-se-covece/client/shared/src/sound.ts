import type { Command, Event, View } from 'ne-ljuti-se-covece/rules';
import { createSound } from '@boardgame-studio/plugin-sound/audio';
import { chips, dice, moments, pieces } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import type { BrowserHost, RendererSession } from '@boardgame-studio/renderer-protocol';

export interface GameSound {
  /** A piece lands on a field, also on its way. */
  readonly land: () => void;
  /** A captured piece starts its way home. */
  readonly capture: () => void;
  readonly stop: () => void;
}

/**
 * The sounds of Ne ljuti se čoveče, the same in every client. The board says when a move is seen,
 * because it is shown step by step.
 */
export function playSounds(
  host: BrowserHost,
  session: Pick<RendererSession<View, Command, Event>, 'onMessage'>,
): GameSound {
  const sound = createSound<Event['type'] | 'LAND' | 'CAPTURE'>(host, {
    effects: {
      DIE_ROLLED: dice.throwOne,
      LAND: pieces.place,
      CAPTURE: chips.collide,
    },
    moments,
  });
  sound.follow(session);
  return {
    land: () => {
      sound.play('LAND');
    },
    capture: () => {
      sound.play('CAPTURE');
    },
    stop: sound.stop,
  };
}
