import { ArenaData } from './arenaCore';
import { buildAirportRunwayArena } from './maps/airportRunway';
import { buildHauntedGraveyardArena } from './maps/hauntedGraveyard';
import { buildRoyalCastleArena } from './maps/royalCastle';
import { buildShippingPortArena } from './maps/shippingPort';
import { buildSlumGalliArena } from './maps/slumGalli';
import { ProceduralTextures } from './textures';
import { MapId } from './types';

export * from './arenaCore';

export function buildArenaById(mapId: MapId, textures: ProceduralTextures): ArenaData {
  switch (mapId) {
    case 'haunted_graveyard':
      return buildHauntedGraveyardArena(textures);
    case 'shipping_port':
      return buildShippingPortArena(textures);
    case 'airport_runway':
      return buildAirportRunwayArena(textures);
    case 'slum_galli':
      return buildSlumGalliArena(textures);
    case 'royal_castle':
    default:
      return buildRoyalCastleArena(textures);
  }
}
