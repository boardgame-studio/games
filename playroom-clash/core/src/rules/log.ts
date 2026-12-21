import type { PlayerId } from '@boardgame-studio/sdk';
import type { Event } from './index.js';
import { TERRAINS, type TerrainId } from './terrains.js';
import { getTroop, type Kind } from './troops.js';

const troopName = (kind: Kind) => `${getTroop(kind).name} (${kind === 0 ? 'X' : String(kind)})`;

/** A base for people: "base c3", or a headquarters. */
export function describePlace(place: string): string {
  if (place === 'hq-1' || place === 'hq-2') return 'a headquarters';
  return `base ${place}`;
}

/** One line of the log, for every client. `names` gives the name of each player. */
export function describeEvent(
  event: Event,
  names: Readonly<Record<PlayerId, string>>,
  terrain: TerrainId,
): string {
  const name = (id: PlayerId) => names[id] ?? id;
  switch (event.type) {
    case 'DREW': {
      const known = event.troops.filter((troop) => troop !== null);
      const count = event.troops.length;
      const what =
        known.length === count && count > 0 ? `: ${known.map(troopName).join(', ')}` : '';
      return `${name(event.player)} drew ${String(count)} troop${count === 1 ? '' : 's'}${what}.`;
    }
    case 'PLACED': {
      const over = event.covered
        ? `, over ${event.covered.owner === event.player ? 'their own' : `${name(event.covered.owner)}'s`} ${troopName(event.covered.kind)}`
        : '';
      return `${name(event.player)} placed the ${troopName(event.troop)} on ${describePlace(event.base)}${over}.`;
    }
    case 'KNOCKED':
      return `${name(event.player)} knocked ${name(event.troop.owner)}'s ${troopName(event.troop.kind)} off base ${event.base}.`;
    case 'SNATCHED':
      return `${name(event.player)}'s cat snatched the ${troopName(event.troop)} from ${name(event.from)}'s rack.`;
    case 'SALVAGED':
      return `${name(event.player)} took the ${troopName(event.troop)} back from the discard.`;
    case 'CLAIMED': {
      const region = TERRAINS[terrain].regions.find(({ id }) => id === event.region);
      const around = region ? ` around ${region.border.join(', ')}` : '';
      return `${name(event.player)} won the region${around}: ${String(event.medals)} medal${event.medals === 1 ? '' : 's'}.`;
    }
    case 'SKIPPED':
      return `${name(event.player)} placed no more troops.`;
    case 'ENDED': {
      const how =
        event.reason === 'headquarters'
          ? 'by reaching the enemy headquarters'
          : event.reason === 'medals'
            ? 'by reaching the medal goal'
            : 'because a player could neither draw nor place';
      return `${name(event.winner)} won ${how}.`;
    }
  }
}
