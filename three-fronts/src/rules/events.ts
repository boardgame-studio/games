import type { PlayerId } from '@boardgame-studio/game-sdk';
import type { CardId, Front } from './cards.js';

export interface BattleRecord {
  readonly battle: number;
  readonly first: PlayerId;
  readonly winner: PlayerId;
  readonly points: number;
  /** `fronts` when the cards ran out, or the player who withdrew. */
  readonly how: 'fronts' | 'withdrawal';
  readonly fronts: readonly Front[];
}

export type Event =
  | {
      readonly type: 'BATTLE_STARTED';
      readonly battle: number;
      readonly first: PlayerId;
      readonly fronts: readonly Front[];
    }
  | {
      readonly type: 'PLAYED';
      readonly player: PlayerId;
      readonly uid: number;
      readonly card: CardId | null;
      readonly front: number;
      /** The name of the front, because the order changes between battles. */
      readonly at: Front;
      readonly faceUp: boolean;
    }
  | {
      readonly type: 'FLIPPED';
      readonly owner: PlayerId;
      readonly uid: number;
      readonly card: CardId | null;
      readonly faceUp: boolean;
    }
  | {
      readonly type: 'DESTROYED';
      readonly owner: PlayerId;
      readonly uid: number;
      readonly card: CardId | null;
    }
  | {
      readonly type: 'MOVED';
      readonly owner: PlayerId;
      readonly uid: number;
      readonly front: number;
      readonly at: Front;
    }
  | {
      readonly type: 'RETURNED';
      readonly player: PlayerId;
      readonly uid: number;
      readonly card: CardId | null;
    }
  | { readonly type: 'REVEALED'; readonly player: PlayerId; readonly card: CardId }
  | { readonly type: 'DREW'; readonly player: PlayerId; readonly cards: readonly (CardId | null)[] }
  | { readonly type: 'GAVE'; readonly player: PlayerId; readonly card: CardId | null }
  | {
      readonly type: 'SUPPLIED';
      readonly player: PlayerId;
      readonly front: number;
      readonly at: Front;
      readonly count: number;
    }
  | {
      readonly type: 'NAMED';
      readonly player: PlayerId;
      readonly card: CardId;
      readonly found: boolean;
    }
  | { readonly type: 'WITHDREW'; readonly player: PlayerId }
  | { readonly type: 'BATTLE_ENDED'; readonly record: BattleRecord };
