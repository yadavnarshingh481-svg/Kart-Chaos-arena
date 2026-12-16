export type WeaponType =
  | 'ice_orb'
  | 'rapid_gun'
  | 'landmine'
  | 'homing_missile'
  | 'saw_shield'
  | 'nuclear_missile';

export type MapId =
  | 'royal_castle'
  | 'haunted_graveyard'
  | 'shipping_port'
  | 'airport_runway'
  | 'slum_galli';

export interface MapMeta {
  id: MapId;
  name: string;
  accent: string;
}

export const ARENA_MAPS: MapMeta[] = [
  { id: 'royal_castle', name: 'Royal Castle', accent: '#facc15' },
  { id: 'haunted_graveyard', name: 'Haunted Graveyard', accent: '#2dd4bf' },
  { id: 'shipping_port', name: 'Shipping Port', accent: '#38bdf8' },
  { id: 'airport_runway', name: 'Airport Runway', accent: '#f97316' },
  { id: 'slum_galli', name: 'Slum (Galli)', accent: '#fb7185' },
];

export type MatchPhase = 'ready' | 'countdown' | 'playing' | 'ended';

export interface InputState {
  throttle: number; // -1 (reverse) to +1 (forward)
  steer: number; // -1 (right) to +1 (left)
  fire: boolean;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  isRevengeTarget?: boolean;
  kills: number;
  deaths: number;
  netScore: number; // (Kills * 2) - Deaths
  rank: number;
  alive: boolean;
  frozen: boolean;
}

export interface KillFeedItem {
  id: number;
  text: string;
  highlight: 'player_kill' | 'player_death' | 'skull' | 'ice' | 'revenge' | 'normal';
  timestamp: number;
}

export interface LockReticle {
  x: number; // 0..1 normalized screen X
  y: number; // 0..1 normalized screen Y
  targetName: string;
}

export type NetworkRole = 'solo' | 'host' | 'guest';

export interface RoomSlotInfo {
  slot: number;
  isHuman: boolean;
  name: string;
  color: string;
}

export interface RoomVoteSync {
  open: boolean;
  secondsLeft: number;
  votes: Record<MapId, number>;
  totalHumanVotes: number;
}

export interface NetKartSnapshot {
  slot: number;
  id: string;
  name: string;
  isHuman: boolean;
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  hp: number;
  alive: boolean;
  respawnTimer: number;
  spawnShieldTimer: number;
  frozenTimer: number;
  sawShieldTimer: number;
  weapon: WeaponType | null;
  ammo: number;
  kills: number;
  deaths: number;
  revenges: number;
  deathReason: string;
  lastKillerName: string | null;
  revengeTargetId: string | null;
  hitFlash: boolean;
}

export interface NetBoxSnapshot {
  active: boolean;
  isSkull: boolean;
}

export interface NetProjSnapshot {
  uid: number;
  type: 'ice_orb' | 'bullet' | 'missile';
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
}

export interface NetMineSnapshot {
  uid: number;
  x: number;
  y: number;
  z: number;
}

export interface NetNukeSnapshot {
  uid: number;
  lx: number;
  ly: number;
  lz: number;
  tx: number;
  ty: number;
  tz: number;
  age: number;
  duration: number;
  radius: number;
}

export interface NetFxEvent {
  id: number;
  kind:
    | 'fire'
    | 'ice_shatter'
    | 'ice_melt'
    | 'box_burst'
    | 'skeleton'
    | 'nuke_impact'
    | 'saw_slice'
    | 'ice_freeze'
    | 'pickup'
    | 'rapid_hit';
  x: number;
  y: number;
  z: number;
  color: number;
  slot?: number;
}

export interface NetHostSnapshot {
  t: number;
  phase: MatchPhase;
  map: MapId;
  countdownValue: number;
  timeRemaining: number;
  bannerMessage: string | null;
  karts: NetKartSnapshot[];
  boxes: NetBoxSnapshot[];
  projectiles: NetProjSnapshot[];
  mines: NetMineSnapshot[];
  nukes: NetNukeSnapshot[];
  killFeed: KillFeedItem[];
  fxEvents: NetFxEvent[];
}

export interface GameHUDState {
  phase: MatchPhase;
  currentMap: MapId;
  countdownValue: number;
  timeRemaining: number; // seconds, starts at 180
  playerHp: number;
  playerMaxHp: number;
  playerWeapon: WeaponType | null;
  playerAmmo: number;
  playerSawShieldRemaining: number;
  playerSpeedKmh: number;
  playerFrozenRemaining: number;
  playerAlive: boolean;
  playerRespawnRemaining: number;
  playerSpawnShieldRemaining: number;
  playerDeathReason: string;
  playerLastKillerName: string | null;
  playerKillerAlertRemaining: number;
  playerRevengeTargetId: string | null;
  playerRevengeTargetName: string | null;
  playerRevenges: number;
  playerRank: number;
  playerKills: number;
  playerDeaths: number;
  playerNetScore: number;
  nuclearStrikeRemaining: number;
  lockReticle: LockReticle | null;
  leaderboard: LeaderboardEntry[];
  killFeed: KillFeedItem[];
  bannerMessage: string | null;
  localSlotIndex: number;
  humanCount: number;
  botCount: number;
  slots: RoomSlotInfo[];
}
