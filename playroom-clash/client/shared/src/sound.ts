import type { Command, Event, View } from 'playroom-clash/rules';
import { createSound } from '@boardgame-studio/plugin-sound/audio';
import { chips, moments, pieces } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import type { BrowserHost, RendererSession } from '@boardgame-studio/renderer-protocol';

/** The sounds of Playroom Clash, the same in every client. */
export function playSounds(
  host: BrowserHost,
  session: Pick<RendererSession<View, Command, Event>, 'onMessage'>,
): { readonly stop: () => void } {
  const sound = createSound<Event['type']>(host, {
    effects: {
      DREW: chips.handle,
      PLACED: pieces.place,
      KNOCKED: chips.collide,
      SNATCHED: chips.lay,
      SALVAGED: chips.lay,
      CLAIMED: chips.stack,
    },
    moments,
  });
  sound.follow(session);
  return { stop: sound.stop };
}
