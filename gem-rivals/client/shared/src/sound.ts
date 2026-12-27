import type { Command, Event, View } from 'gem-rivals/rules';
import { createSound } from '@boardgame-studio/plugin-sound/audio';
import { cards, chips, moments, pieces } from '@boardgame-studio/plugin-tabletop-sounds/audio';
import type { BrowserHost, RendererSession } from '@boardgame-studio/renderer-protocol';

/** The sounds of Gem Rivals, the same in every client. */
export function playSounds(
  host: BrowserHost,
  session: Pick<RendererSession<View, Command, Event>, 'onMessage'>,
): { readonly stop: () => void } {
  const sound = createSound<Event['type']>(host, {
    effects: {
      TOKENS_TAKEN: chips.handle,
      TOKEN_STOLEN: chips.handle,
      TOKEN_RETURNED: chips.lay,
      BOARD_REFILLED: chips.collide,
      CARD_BOUGHT: cards.place,
      CARD_RESERVED: cards.slide,
      ROYAL_TAKEN: cards.fan,
      PRIVILEGE_GIVEN: pieces.place,
      PRIVILEGE_USED: pieces.place,
    },
    moments,
    music: 'music/calm-track',
  });
  sound.follow(session);
  return { stop: sound.stop };
}
