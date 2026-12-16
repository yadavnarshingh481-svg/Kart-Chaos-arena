import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  Bomb,
  Bot,
  Building2,
  Castle,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Crosshair,
  Disc,
  Flame,
  Gamepad2,
  Ghost,
  Hash,
  Lock,
  LogIn,
  LogOut,
  Plane,
  Play,
  PlusCircle,
  Radiation,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Skull,
  Snowflake,
  Timer,
  Trophy,
  User,
  Users,
  Volume2,
  VolumeX,
  Vote,
  X,
} from 'lucide-react';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { TouchControls } from './components/TouchControls';
import { soundEngine } from './game/audio';
import { BattleKartEngine } from './game/engine';
import { PeerRoomManager } from './game/peerMulti';
import {
  ARENA_MAPS,
  GameHUDState,
  MapId,
  NetworkRole,
  RoomSlotInfo,
  RoomVoteSync,
  WeaponType,
} from './game/types';

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

const PLAYER_NAME_KEY = 'kart_chaos_player_name_v1';

function loadPlayerName(): string {
  try {
    const saved = localStorage.getItem(PLAYER_NAME_KEY);
    if (saved && saved.trim()) return saved.trim().slice(0, 14);
  } catch {
    // ignore
  }
  return 'Player';
}

const INITIAL_HUD: GameHUDState = {
  phase: 'ready',
  currentMap: 'royal_castle',
  countdownValue: 3,
  timeRemaining: 180,
  playerHp: 3,
  playerMaxHp: 3,
  playerWeapon: null,
  playerAmmo: 0,
  playerSawShieldRemaining: 0,
  playerSpeedKmh: 0,
  playerFrozenRemaining: 0,
  playerAlive: true,
  playerRespawnRemaining: 0,
  playerSpawnShieldRemaining: 0,
  playerDeathReason: '',
  playerLastKillerName: null,
  playerKillerAlertRemaining: 0,
  playerRevengeTargetId: null,
  playerRevengeTargetName: null,
  playerRevenges: 0,
  playerRank: 1,
  playerKills: 0,
  playerDeaths: 0,
  playerNetScore: 0,
  nuclearStrikeRemaining: 0,
  lockReticle: null,
  leaderboard: [],
  killFeed: [],
  bannerMessage: null,
  localSlotIndex: 0,
  humanCount: 1,
  botCount: 4,
  slots: [],
};

function getMapIcon(id: MapId) {
  switch (id) {
    case 'royal_castle':
      return Castle;
    case 'haunted_graveyard':
      return Ghost;
    case 'shipping_port':
      return Anchor;
    case 'airport_runway':
      return Plane;
    case 'slum_galli':
      return Building2;
  }
}

interface ArmoryState {
  coins: number;
  nuclearPasses: number;
  nuclearSeason: boolean;
}

const ARMORY_STORAGE_KEY = 'royal_kart_portal_armory_v3';

function loadArmoryState(): ArmoryState {
  try {
    const raw = localStorage.getItem(ARMORY_STORAGE_KEY);
    if (!raw) {
      return { coins: 0, nuclearPasses: 0, nuclearSeason: false };
    }
    const parsed = JSON.parse(raw) as Partial<ArmoryState>;
    return {
      coins: typeof parsed.coins === 'number' && parsed.coins >= 0 ? parsed.coins : 0,
      nuclearPasses:
        typeof parsed.nuclearPasses === 'number' && parsed.nuclearPasses >= 0
          ? parsed.nuclearPasses
          : 0,
      nuclearSeason: Boolean(parsed.nuclearSeason),
    };
  } catch {
    return { coins: 0, nuclearPasses: 0, nuclearSeason: false };
  }
}

function getWeaponDisplay(
  weapon: WeaponType | null,
  ammo: number,
  sawShieldRemaining: number
) {
  if (sawShieldRemaining > 0 && !weapon) {
    return {
      label: 'Chakri Shield',
      sub: `${sawShieldRemaining.toFixed(1)}s`,
      color: 'text-cyan-200 border-cyan-400/70 bg-cyan-950/92',
      Icon: Disc,
    };
  }
  switch (weapon) {
    case 'homing_missile':
      return {
        label: 'Lock Missiles',
        sub: `${ammo}/2`,
        color: 'text-rose-200 border-rose-400/70 bg-rose-950/92',
        Icon: Rocket,
      };
    case 'saw_shield':
      return {
        label: 'Chakri Shield',
        sub: '8s Spin',
        color: 'text-cyan-200 border-cyan-400/70 bg-cyan-950/92',
        Icon: Disc,
      };
    case 'ice_orb':
      return {
        label: 'Ice Orb',
        sub: '5s Freeze',
        color: 'text-sky-200 border-sky-400/70 bg-sky-950/92',
        Icon: Snowflake,
      };
    case 'rapid_gun':
      return {
        label: 'Tri-Barrel Gun',
        sub: `${ammo}/10`,
        color: 'text-amber-200 border-amber-400/70 bg-amber-950/92',
        Icon: Flame,
      };
    case 'nuclear_missile':
      return {
        label: 'Nuclear Missile',
        sub: '50m Blast',
        color: 'text-yellow-200 border-yellow-400/80 bg-yellow-950/92',
        Icon: Radiation,
      };
    case 'landmine':
      return {
        label: 'Landmines',
        sub: `${ammo}/4 Traps`,
        color: 'text-orange-200 border-orange-400/70 bg-orange-950/92',
        Icon: Bomb,
      };
    default:
      return {
        label: 'No Weapon',
        sub: 'Hit ? Box',
        color: 'text-slate-300 border-white/15 bg-slate-950/88',
        Icon: Crosshair,
      };
  }
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BattleKartEngine | null>(null);
  const peerRef = useRef<PeerRoomManager | null>(null);
  const prevPhaseRef = useRef<GameHUDState['phase']>('ready');

  const [hud, setHud] = useState<GameHUDState>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [armory, setArmory] = useState<ArmoryState>(() => loadArmoryState());
  const [armoryOpen, setArmoryOpen] = useState(false);
  const [iapProcessing, setIapProcessing] = useState<'pass5' | 'season' | null>(null);
  const [armoryNotice, setArmoryNotice] = useState<string | null>(null);

  const [playerName, setPlayerName] = useState<string>(() => loadPlayerName());
  const [networkRole, setNetworkRole] = useState<NetworkRole>('solo');
  const networkRoleRef = useRef<NetworkRole>('solo');

  const [roomModal, setRoomModal] = useState<'create' | 'join' | 'guest_lobby' | null>(null);
  const [createdCode, setCreatedCode] = useState<string>(() => generateRoomCode());
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [roomStatus, setRoomStatus] = useState<'idle' | 'creating' | 'ready' | 'joining' | 'joined'>('idle');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [guestSlots, setGuestSlots] = useState<RoomSlotInfo[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [lastEarnedCoins, setLastEarnedCoins] = useState(0);

  // 10-Second Map Voting Popup State
  const [votingOpen, setVotingOpen] = useState(false);
  const [voteSeconds, setVoteSeconds] = useState(10);
  const [playerVote, setPlayerVote] = useState<MapId>('royal_castle');
  const [botVotes, setBotVotes] = useState<MapId[]>([]);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(null);
  const [guestVoteSync, setGuestVoteSync] = useState<RoomVoteSync | null>(null);
  const [guestVoteVersion, setGuestVoteVersion] = useState(0);
  const botScheduleRef = useRef<MapId[]>([]);
  const guestVotesRef = useRef<Map<string, MapId>>(new Map());
  const votingStateRef = useRef<{
    open: boolean;
    seconds: number;
    playerVote: MapId;
    botVotes: MapId[];
  }>({
    open: false,
    seconds: 10,
    playerVote: 'royal_castle',
    botVotes: [],
  });

  const [touchMode, setTouchMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth < 768
    );
  });

  const isNuclearUnlocked = armory.nuclearSeason || armory.nuclearPasses > 0;

  useEffect(() => {
    networkRoleRef.current = networkRole;
  }, [networkRole]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYER_NAME_KEY, playerName);
    } catch {
      // ignore
    }
    if (networkRoleRef.current !== 'guest') {
      engineRef.current?.setLocalPlayerName(playerName);
    }
  }, [playerName]);

  useEffect(() => {
    try {
      localStorage.setItem(ARMORY_STORAGE_KEY, JSON.stringify(armory));
    } catch {
      // Ignore storage errors
    }
  }, [armory]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const peerMgr = new PeerRoomManager();
    peerRef.current = peerMgr;

    const engine = new BattleKartEngine(
      mount,
      (nextHud) => setHud(nextHud),
      (lost) => setContextLost(lost)
    );
    const initial = loadArmoryState();
    engine.setNuclearUnlocked(initial.nuclearSeason || initial.nuclearPasses > 0);
    engine.setLocalPlayerName(loadPlayerName());
    engine.setNetworkCallbacks(
      (snap) => {
        if (networkRoleRef.current === 'host') {
          peerRef.current?.broadcastSnapshot(snap);
        }
      },
      (input) => {
        if (networkRoleRef.current === 'guest') {
          peerRef.current?.sendGuestInput(input);
        }
      }
    );
    engineRef.current = engine;

    return () => {
      peerMgr.destroy();
      peerRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Award Coins when match ends (includes +25 bonus per Revenge)
  useEffect(() => {
    if (prevPhaseRef.current !== 'ended' && hud.phase === 'ended') {
      const reward = 50 + hud.playerKills * 20 + hud.playerRevenges * 25;
      setLastEarnedCoins(reward);
      setArmory((prev) => ({ ...prev, coins: prev.coins + reward }));
    }
    prevPhaseRef.current = hud.phase;
  }, [hud.phase, hud.playerKills, hud.playerRevenges]);

  // Simulated In-App Purchase checkout timer
  useEffect(() => {
    if (!iapProcessing) return;
    const plan = iapProcessing;
    const t = window.setTimeout(() => {
      setIapProcessing(null);
      if (plan === 'pass5') {
        setArmory((prev) => ({
          ...prev,
          nuclearPasses: prev.nuclearPasses + 5,
        }));
        setArmoryNotice('₹300 PAID · +5 MATCH PASSES UNLOCKED!');
      } else {
        setArmory((prev) => ({
          ...prev,
          nuclearSeason: true,
        }));
        setArmoryNotice('₹500 PAID · SEASON PREMIUM UNLOCKED!');
      }
      engineRef.current?.setNuclearUnlocked(true);
      if (networkRoleRef.current === 'guest') {
        peerRef.current?.sendGuestArmory(true);
      }
      soundEngine.playPickup();
    }, 550);
    return () => window.clearTimeout(t);
  }, [iapProcessing]);

  const computeVoteTotals = useCallback(
    (hostVote: MapId, currentBotVotes: MapId[]) => {
      const counts: Record<MapId, number> = {
        royal_castle: 0,
        haunted_graveyard: 0,
        shipping_port: 0,
        airport_runway: 0,
        slum_galli: 0,
      };
      counts[hostVote] += 1;
      for (const gv of guestVotesRef.current.values()) {
        counts[gv] += 1;
      }
      const humanTotal = 1 + guestVotesRef.current.size;
      const botCap = Math.min(4, Math.max(0, 6 - humanTotal));
      const activeBotVotes = currentBotVotes.slice(0, botCap);
      for (const bv of activeBotVotes) {
        counts[bv] += 1;
      }
      return counts;
    },
    []
  );

  const buildVoteSyncPayload = useCallback(
    (
      open: boolean,
      secondsLeft: number,
      hostVote: MapId,
      currentBotVotes: MapId[]
    ): RoomVoteSync => ({
      open,
      secondsLeft,
      votes: computeVoteTotals(hostVote, currentBotVotes),
      totalHumanVotes: 1 + guestVotesRef.current.size,
    }),
    [computeVoteTotals]
  );

  votingStateRef.current = {
    open: votingOpen,
    seconds: voteSeconds,
    playerVote,
    botVotes,
  };

  const leaveRoom = useCallback((notice?: string) => {
    peerRef.current?.destroy();
    guestVotesRef.current.clear();
    networkRoleRef.current = 'solo';
    setNetworkRole('solo');
    setActiveRoomCode(null);
    setPendingRoomCode(null);
    setRoomStatus('idle');
    setRoomModal(null);
    setRoomError(notice || null);
    setGuestSlots([]);
    setGuestVoteSync(null);
    setVotingOpen(false);
    engineRef.current?.resetToSolo();
    engineRef.current?.setLocalPlayerName(playerName);
  }, [playerName]);

  const startHostWithCode = useCallback(
    (codeToUse: string, attempt = 0) => {
      const peer = peerRef.current;
      const engine = engineRef.current;
      if (!peer || !engine) return;

      setRoomStatus('creating');
      setRoomError(null);
      setCreatedCode(codeToUse);
      guestVotesRef.current.clear();

      networkRoleRef.current = 'host';
      setNetworkRole('host');
      engine.setNetworkMode('host', 0, playerName || 'Host');

      peer.startHost(codeToUse, {
        onReady: (readyCode) => {
          setCreatedCode(readyCode);
          setActiveRoomCode(readyCode);
          setRoomStatus('ready');
          setRoomError(null);
        },
        onIdTaken: () => {
          if (attempt < 4) {
            const nextCode = generateRoomCode();
            startHostWithCode(nextCode, attempt + 1);
          } else {
            setRoomStatus('idle');
            setRoomError('Room code busy. Try again.');
          }
        },
        onError: (msg) => {
          setRoomStatus('idle');
          setRoomError(msg);
        },
        onGuestHello: (peerId, friendName, nuclearUnlocked) => {
          const eng = engineRef.current;
          if (!eng) {
            return {
              slot: null,
              slots: [],
              voteState: buildVoteSyncPayload(false, 10, 'royal_castle', []),
              snapshot: {} as never,
            };
          }
          const slot = eng.assignFriendToBotSlot(peerId, friendName, nuclearUnlocked);
          const slots = eng.getRoomSlots();
          const vsState = votingStateRef.current;
          const voteState = buildVoteSyncPayload(
            vsState.open,
            vsState.seconds,
            vsState.playerVote,
            vsState.botVotes
          );
          if (slot !== null && vsState.open) {
            window.setTimeout(() => {
              peerRef.current?.broadcastVoteState(
                buildVoteSyncPayload(
                  votingStateRef.current.open,
                  votingStateRef.current.seconds,
                  votingStateRef.current.playerVote,
                  votingStateRef.current.botVotes
                )
              );
            }, 80);
          }
          return {
            slot,
            slots,
            voteState,
            snapshot: eng.buildNetworkSnapshot(),
          };
        },
        onGuestLeave: (peerId) => {
          guestVotesRef.current.delete(peerId);
          const eng = engineRef.current;
          if (eng) {
            eng.removeFriendBackfillBot(peerId);
            return eng.getRoomSlots();
          }
          return [];
        },
        onGuestInput: (peerId, input) => {
          engineRef.current?.setFriendInput(peerId, input);
        },
        onGuestVote: (peerId, mapId) => {
          guestVotesRef.current.set(peerId, mapId);
          setGuestVoteVersion((v) => v + 1);
          const st = votingStateRef.current;
          if (st.open) {
            peerRef.current?.broadcastVoteState(
              buildVoteSyncPayload(true, st.seconds, st.playerVote, st.botVotes)
            );
          }
        },
        onGuestArmory: (peerId, unlocked) => {
          engineRef.current?.setFriendArmory(peerId, unlocked);
        },
      });
    },
    [buildVoteSyncPayload, playerName]
  );

  const openCreateRoom = () => {
    soundEngine.unlock();
    const freshCode = generateRoomCode();
    setCopiedCode(false);
    setRoomModal('create');
    startHostWithCode(freshCode, 0);
  };

  const handleJoinRoom = () => {
    soundEngine.unlock();
    const code = joinCodeInput.trim().toUpperCase();
    if (code.length < 4 || !peerRef.current || !engineRef.current) return;

    setRoomStatus('joining');
    setRoomError(null);

    peerRef.current.joinRoom(code, playerName, isNuclearUnlocked, {
      onConnected: (msg) => {
        networkRoleRef.current = 'guest';
        setNetworkRole('guest');
        setActiveRoomCode(msg.roomCode);
        setRoomStatus('joined');
        setRoomError(null);
        setGuestSlots(msg.slots);
        engineRef.current?.setNetworkMode('guest', msg.slot, playerName);
        engineRef.current?.applyHostSnapshot(msg.snapshot);

        if (msg.voteState.open) {
          setGuestVoteSync(msg.voteState);
          setRoomModal(null);
        } else if (msg.snapshot.phase === 'ready') {
          setGuestVoteSync(null);
          setRoomModal('guest_lobby');
        } else {
          // Seamless mid-match join: jump right into the 3D arena!
          setGuestVoteSync(null);
          setRoomModal(null);
        }
      },
      onSnapshot: (snap) => {
        engineRef.current?.applyHostSnapshot(snap);
        if (snap.phase !== 'ready') {
          setRoomModal((cur) => (cur === 'guest_lobby' ? null : cur));
          setGuestVoteSync(null);
        }
      },
      onVoteState: (vs) => {
        if (vs.open) {
          setGuestVoteSync(vs);
          setRoomModal(null);
        } else {
          setGuestVoteSync(null);
        }
      },
      onSlots: (slots) => {
        setGuestSlots(slots);
      },
      onRoomFull: () => {
        setRoomStatus('idle');
        setRoomError('Room is full (6/6 players)');
      },
      onDisconnected: () => {
        leaveRoom('Host disconnected');
        setRoomModal('join');
      },
      onError: (errMsg) => {
        setRoomStatus('idle');
        setRoomError(errMsg);
      },
    });
  };

  const handleStartMatchNow = useCallback(
    (roomCode: string | null = null) => {
      if (networkRoleRef.current === 'guest') return;
      const unlockedNow = armory.nuclearSeason || armory.nuclearPasses > 0;
      engineRef.current?.setNuclearUnlocked(unlockedNow);
      if (!armory.nuclearSeason && armory.nuclearPasses > 0) {
        setArmory((prev) => ({
          ...prev,
          nuclearPasses: Math.max(0, prev.nuclearPasses - 1),
        }));
      }
      setActiveRoomCode(roomCode);
      setArmoryOpen(false);
      setRoomModal(null);
      setVotingOpen(false);
      engineRef.current?.startMatch();
      if (networkRoleRef.current === 'host' && engineRef.current) {
        peerRef.current?.broadcastVoteState(
          buildVoteSyncPayload(false, 0, playerVote, [])
        );
        peerRef.current?.broadcastSnapshot(engineRef.current.buildNetworkSnapshot());
      }
    },
    [armory.nuclearSeason, armory.nuclearPasses, buildVoteSyncPayload, playerVote]
  );

  const openMapVoting = (roomCode: string | null = null) => {
    if (networkRoleRef.current === 'guest') return;
    soundEngine.unlock();
    const schedule: MapId[] = [];
    for (let i = 0; i < 4; i++) {
      const m = ARENA_MAPS[Math.floor(Math.random() * ARENA_MAPS.length)].id;
      schedule.push(m);
    }
    botScheduleRef.current = schedule;
    const initialVote = hud.currentMap || 'royal_castle';
    setPendingRoomCode(roomCode);
    setPlayerVote(initialVote);
    setBotVotes([]);
    setVoteSeconds(10);
    setArmoryOpen(false);
    setRoomModal(null);
    setVotingOpen(true);

    if (networkRoleRef.current === 'host') {
      peerRef.current?.broadcastVoteState(
        buildVoteSyncPayload(true, 10, initialVote, [])
      );
    }
  };

  // Live 10-second voting countdown + progressive AI bot votes (Solo + Host synced)
  useEffect(() => {
    if (!votingOpen) return;

    if (voteSeconds <= 0) {
      const humanTotal = 1 + guestVotesRef.current.size;
      const botCap = Math.min(4, Math.max(0, 6 - humanTotal));
      const allVotes = [
        playerVote,
        ...Array.from(guestVotesRef.current.values()),
        ...botScheduleRef.current.slice(0, botCap),
      ];
      const tally: Record<MapId, number> = {
        royal_castle: 0,
        haunted_graveyard: 0,
        shipping_port: 0,
        airport_runway: 0,
        slum_galli: 0,
      };
      for (const v of allVotes) tally[v] += 1;

      let winner: MapId = playerVote;
      let bestCount = tally[playerVote];
      for (const m of ARENA_MAPS) {
        if (tally[m.id] > bestCount) {
          bestCount = tally[m.id];
          winner = m.id;
        }
      }

      engineRef.current?.selectArena(winner);
      handleStartMatchNow(pendingRoomCode);
      return;
    }

    const timerId = window.setTimeout(() => {
      const nextSec = voteSeconds - 1;
      const revealedCount = Math.min(4, 10 - nextSec);
      const nextBotVotes = botScheduleRef.current.slice(0, revealedCount);
      setBotVotes(nextBotVotes);
      setVoteSeconds(nextSec);

      if (networkRoleRef.current === 'host') {
        peerRef.current?.broadcastVoteState(
          buildVoteSyncPayload(true, nextSec, playerVote, nextBotVotes)
        );
      }
    }, 1000);

    return () => window.clearTimeout(timerId);
  }, [votingOpen, voteSeconds, playerVote, pendingRoomCode, buildVoteSyncPayload, handleStartMatchNow]);

  const voteCounts = useMemo(() => {
    if (networkRole === 'guest' && guestVoteSync) {
      return guestVoteSync.votes;
    }
    void guestVoteVersion;
    return computeVoteTotals(playerVote, botVotes);
  }, [networkRole, guestVoteSync, guestVoteVersion, computeVoteTotals, playerVote, botVotes]);

  const handleBuyIap = (plan: 'pass5' | 'season') => {
    soundEngine.unlock();
    if (iapProcessing) return;
    if (plan === 'season' && armory.nuclearSeason) return;
    setArmoryNotice(null);
    setIapProcessing(plan);
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const handleTouchInput = (throttle: number, steer: number, fire: boolean) => {
    engineRef.current?.setTouchInput(throttle, steer, fire);
  };

  const weaponMeta = getWeaponDisplay(
    hud.playerWeapon,
    hud.playerAmmo,
    hud.playerSawShieldRemaining
  );
  const WeaponIcon = weaponMeta.Icon;
  const isCompactScreen = typeof window !== 'undefined' && window.innerWidth < 768;

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full touch-none" />

      {/* Homing Missile Red Target Lock Reticle Overlay */}
      {hud.phase === 'playing' && hud.lockReticle && (
        <div
          style={{
            left: `${hud.lockReticle.x * 100}%`,
            top: `${hud.lockReticle.y * 100}%`,
          }}
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
        >
          <div className="relative flex h-16 w-16 items-center justify-center rounded-full border-2 border-rose-500 shadow-[0_0_16px_rgba(244,63,94,0.85)]">
            <div className="h-9 w-9 rotate-45 border-2 border-rose-400" />
            <span className="absolute -bottom-5 whitespace-nowrap rounded border border-rose-500/50 bg-rose-950/90 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-rose-200">
              LOCK: {hud.lockReticle.targetName}
            </span>
          </div>
        </div>
      )}

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/95 p-6 text-center">
          <h2 className="font-display text-2xl font-bold text-amber-400">
            RESTORING 3D VIEW
          </h2>
        </div>
      )}

      {/* Active Gameplay & Countdown HUD */}
      {(hud.phase === 'playing' || hud.phase === 'countdown') && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-3 sm:p-5">
          {/* Top Bar */}
          <div className="flex items-start justify-between gap-2">
            {/* Top-Left: Controls & Kill Feed */}
            <div className="flex flex-col gap-2">
              <div className="pointer-events-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  title={muted ? 'Unmute' : 'Mute'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-slate-950/85 text-slate-200 hover:bg-slate-900 transition-colors"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setTouchMode((v) => !v)}
                  title="Touch Controls"
                  className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    touchMode
                      ? 'border-cyan-400/50 bg-cyan-950/85 text-cyan-200'
                      : 'border-white/15 bg-slate-950/85 text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  <Gamepad2 className="h-4 w-4" />
                  <span className="hidden sm:inline">Touch</span>
                </button>
                {networkRole !== 'guest' && (
                  <button
                    type="button"
                    onClick={() => handleStartMatchNow(activeRoomCode)}
                    title="Restart"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-slate-950/85 text-slate-200 hover:bg-slate-900 transition-colors"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                )}
                <div className="hidden sm:flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-slate-950/85 px-2.5 text-[11px] font-bold uppercase tracking-wide text-amber-300">
                  <span>
                    {ARENA_MAPS.find((m) => m.id === hud.currentMap)?.name || 'Royal Castle'}
                  </span>
                </div>
                {activeRoomCode && (
                  <div className="flex items-center gap-1.5">
                    <div className="flex h-9 items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-slate-950/85 px-2.5 font-mono-num text-[11px] font-bold text-cyan-300">
                      <Hash className="h-3.5 w-3.5" />
                      <span>{activeRoomCode}</span>
                      <span className="hidden sm:inline text-slate-400">
                        · {hud.humanCount}P+{hud.botCount}B
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => leaveRoom()}
                      title="Leave Room"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-950/80 text-rose-200 hover:bg-rose-900 transition-colors"
                    >
                      <LogOut className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Live Kill Feed */}
              {hud.killFeed.length > 0 && (
                <div className="hidden sm:flex flex-col gap-1 max-w-xs">
                  {hud.killFeed.map((item) => (
                    <div
                      key={item.id}
                      className={`rounded border px-2.5 py-1 text-xs font-medium ${
                        item.highlight === 'revenge'
                          ? 'border-amber-400/75 bg-rose-950/90 text-amber-200 font-bold'
                          : item.highlight === 'player_kill'
                          ? 'border-emerald-400/40 bg-emerald-950/85 text-emerald-200'
                          : item.highlight === 'skull'
                          ? 'border-orange-400/40 bg-orange-950/85 text-orange-200'
                          : item.highlight === 'ice'
                          ? 'border-cyan-400/40 bg-cyan-950/85 text-cyan-200'
                          : item.highlight === 'player_death'
                          ? 'border-rose-400/40 bg-rose-950/85 text-rose-200'
                          : 'border-white/10 bg-slate-950/80 text-slate-300'
                      }`}
                    >
                      {item.text}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Top-Center: 3-Minute Timer, Rank & Active Weapon */}
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-3 rounded-lg border border-white/15 bg-slate-950/88 px-3.5 py-1.5 shadow-xl sm:gap-5 sm:px-5 sm:py-2">
                <div className="text-center">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Time
                  </div>
                  <div
                    className={`font-mono-num text-lg sm:text-2xl font-bold leading-tight ${
                      hud.timeRemaining <= 20 ? 'text-rose-400' : 'text-white'
                    }`}
                  >
                    {formatTimer(hud.timeRemaining)}
                  </div>
                </div>

                <div className="h-7 w-px bg-white/15" />

                <div className="text-center">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Rank
                  </div>
                  <div className="font-mono-num text-lg sm:text-2xl font-bold leading-tight text-amber-400">
                    #{hud.playerRank}
                    <span className="text-xs font-normal text-slate-400">
                      /{hud.leaderboard.length || 5}
                    </span>
                  </div>
                </div>

                <div className="hidden sm:block h-7 w-px bg-white/15" />

                <div className="hidden sm:block text-center">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    K / D · Net
                  </div>
                  <div className="font-mono-num text-lg font-bold leading-tight text-slate-100">
                    {hud.playerKills}/{hud.playerDeaths}
                    <span className="mx-1.5 text-slate-500">·</span>
                    <span
                      className={
                        hud.playerNetScore >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      {hud.playerNetScore}
                    </span>
                  </div>
                </div>
              </div>

              {/* Active Weapon Display (Top-Center) */}
              <div
                className={`mt-2 flex items-center gap-2 rounded-lg border px-3.5 py-1.5 shadow-lg ${weaponMeta.color}`}
              >
                <WeaponIcon className="h-5 w-5 shrink-0" />
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-xs sm:text-sm font-extrabold tracking-wide">
                    {weaponMeta.label}
                  </span>
                  <span className="font-mono-num text-[11px] font-semibold opacity-90">
                    {weaponMeta.sub}
                  </span>
                </div>
              </div>

              {/* Active 50m Nuclear Strike Countdown Alert */}
              {hud.phase === 'playing' && hud.nuclearStrikeRemaining > 0 && (
                <div className="mt-1.5 flex items-center gap-2 rounded border border-rose-500/80 bg-rose-950/92 px-3.5 py-1 font-display text-xs sm:text-sm font-extrabold tracking-wide text-rose-200 shadow-xl">
                  <Radiation className="h-4 w-4 shrink-0 text-yellow-300" />
                  <span>
                    50m NUKE IMPACT · {hud.nuclearStrikeRemaining.toFixed(1)}s
                  </span>
                </div>
              )}
            </div>

            {/* Top-Right: Top 10 Smart K/D Leaderboard */}
            <LeaderboardPanel
              entries={hud.leaderboard}
              compactDefault={isCompactScreen}
            />
          </div>

          {/* Center Alerts: Countdown / Frozen / Respawn */}
          <div className="pointer-events-none flex flex-col items-center justify-center">
            {hud.phase === 'countdown' && (
              <div className="rounded-xl border border-amber-400/40 bg-slate-950/85 px-10 py-5 text-center shadow-2xl">
                <div className="text-xs font-semibold uppercase tracking-widest text-amber-300">
                  {activeRoomCode
                    ? `ROOM ${activeRoomCode} · ${
                        ARENA_MAPS.find((m) => m.id === hud.currentMap)?.name.toUpperCase() ||
                        'ARENA'
                      }`
                    : ARENA_MAPS.find((m) => m.id === hud.currentMap)?.name.toUpperCase() ||
                      'KART CHAOS ARENA'}
                </div>
                <div className="font-display mt-1 text-6xl font-extrabold text-white">
                  {Math.max(1, hud.countdownValue)}
                </div>
              </div>
            )}

            {/* 3-Second Killer Notification Only (Auto-closes cleanly so view stays clear) */}
            {hud.phase === 'playing' &&
              hud.playerKillerAlertRemaining > 0 &&
              hud.playerLastKillerName && (
                <div className="rounded-xl border border-rose-500/75 bg-slate-950/92 px-5 py-2.5 text-center shadow-2xl">
                  <div className="flex items-center justify-center gap-2 font-display text-sm sm:text-base font-extrabold text-amber-200">
                    <Crosshair className="h-4 w-4 text-rose-400" />
                    <span>{hud.playerLastKillerName} KILLED YOU · TAKE REVENGE!</span>
                  </div>
                  {!hud.playerAlive && (
                    <div className="font-mono-num mt-1 text-xs font-bold text-cyan-300">
                      REVIVE IN {Math.max(0, hud.playerRespawnRemaining).toFixed(1)}s
                    </div>
                  )}
                </div>
              )}

            {hud.phase === 'playing' &&
              !hud.playerAlive &&
              !(hud.playerKillerAlertRemaining > 0 && hud.playerLastKillerName) && (
                <div className="rounded-xl border border-rose-500/60 bg-slate-950/90 px-5 py-2.5 text-center shadow-2xl">
                  <div className="flex items-center justify-center gap-2 font-display text-sm font-bold text-rose-400">
                    <Skull className="h-4 w-4" />
                    <span>
                      REVIVE IN {Math.max(0, hud.playerRespawnRemaining).toFixed(1)}s
                    </span>
                  </div>
                </div>
              )}

            {hud.phase === 'playing' &&
              hud.playerAlive &&
              hud.playerFrozenRemaining > 0 && (
                <div className="rounded-xl border border-cyan-400/60 bg-cyan-950/90 px-5 py-2 text-center shadow-2xl">
                  <div className="flex items-center justify-center gap-2 font-display text-sm font-bold text-cyan-200">
                    <Snowflake className="h-4 w-4" />
                    <span>FROZEN {hud.playerFrozenRemaining.toFixed(1)}s</span>
                  </div>
                </div>
              )}
          </div>

          {/* Bottom-Center: 3s Invincibility Shield + Armor HP & Speedometer */}
          <div
            className={`flex flex-col items-center justify-end gap-1.5 ${
              touchMode ? 'pb-2 sm:pb-2' : 'pb-1'
            }`}
          >
            {hud.phase === 'playing' &&
              hud.playerAlive &&
              hud.playerSpawnShieldRemaining > 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-cyan-400/75 bg-cyan-950/90 px-3 py-1 shadow-lg">
                  <ShieldCheck className="h-4 w-4 text-cyan-300" />
                  <span className="font-display text-xs font-extrabold tracking-wide text-cyan-100">
                    INVINCIBLE {hud.playerSpawnShieldRemaining.toFixed(1)}s
                  </span>
                </div>
              )}
            <div className="flex items-center gap-4 rounded-xl border border-white/15 bg-slate-950/88 px-4 py-2 shadow-xl">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  HP {hud.playerHp}/{hud.playerMaxHp}
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  {Array.from({ length: hud.playerMaxHp }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-2.5 w-6 rounded-sm border ${
                        idx < hud.playerHp
                          ? hud.playerHp === 1
                            ? 'border-rose-300 bg-rose-500'
                            : 'border-emerald-300 bg-emerald-500'
                          : 'border-white/15 bg-slate-800'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="h-7 w-px bg-white/15" />

              <div className="min-w-[56px] text-right">
                <div className="font-mono-num text-xl font-bold leading-none text-white">
                  {hud.playerSpeedKmh}
                </div>
                <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  km/h
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile / Touch Arcade Car Buttons: Left/Right + Gas/Rev/Fire */}
      {touchMode && hud.phase === 'playing' && (
        <TouchControls
          weapon={hud.playerWeapon}
          ammo={hud.playerAmmo}
          onInputChange={handleTouchInput}
        />
      )}

      {/* Clean 100dvh Portal-Ready Main Menu */}
      {hud.phase === 'ready' && (
        <div className="absolute inset-0 z-30 flex flex-col justify-between overflow-y-auto touch-pan-y bg-slate-950/45 p-3 sm:p-6">
          {/* Top Utility Bar: Coins + Small ARMORY 🚀 | Mute + Touch Mode */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-10 items-center gap-1.5 rounded-xl border border-amber-400/40 bg-slate-950/90 px-3 font-mono-num text-sm font-bold text-amber-300 shadow-lg">
                <Coins className="h-4 w-4 text-amber-400" />
                <span>{armory.coins}</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setArmoryNotice(null);
                  setArmoryOpen(true);
                }}
                className={`font-display flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold tracking-wide shadow-lg transition-all active:scale-95 ${
                  isNuclearUnlocked
                    ? 'border-emerald-400/60 bg-emerald-950/92 text-emerald-200 hover:bg-emerald-900'
                    : 'border-yellow-400/60 bg-slate-950/92 text-yellow-300 hover:bg-slate-900'
                }`}
              >
                <Rocket className="h-4 w-4 shrink-0" />
                <span>ARMORY</span>
                {isNuclearUnlocked && <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/90 text-slate-200 hover:bg-slate-900 shadow-lg transition-colors"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setTouchMode((v) => !v)}
                className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold shadow-lg transition-colors ${
                  touchMode
                    ? 'border-cyan-400/55 bg-cyan-950/90 text-cyan-200'
                    : 'border-white/15 bg-slate-950/90 text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Gamepad2 className="h-4 w-4" />
                <span>{touchMode ? 'TOUCH' : 'PC'}</span>
              </button>
            </div>
          </div>

          {/* Center Hero: Title + Glowing PLAY + Compact Room Buttons */}
          <div className="my-auto flex flex-col items-center py-2 text-center">
            <div className="font-display text-xs sm:text-sm font-extrabold uppercase tracking-[0.28em] text-amber-400 drop-shadow">
              420M · 5 ARENAS
            </div>
            <h1 className="font-display mt-1 text-3xl sm:text-5xl font-extrabold tracking-tight text-white drop-shadow-[0_4px_18px_rgba(2,6,23,0.9)]">
              KART CHAOS ARENA
            </h1>

            {/* Compact 1-2 word feature icons */}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-200">
              <span className="flex items-center gap-1 rounded-lg border border-white/15 bg-slate-950/85 px-2.5 py-1">
                <Users className="h-3.5 w-3.5 text-cyan-300" />
                <span>MAX 6 KARTS</span>
              </span>
              <span className="flex items-center gap-1 rounded-lg border border-white/15 bg-slate-950/85 px-2.5 py-1">
                <Timer className="h-3.5 w-3.5 text-amber-300" />
                <span>3:00</span>
              </span>
              <span className="flex items-center gap-1 rounded-lg border border-white/15 bg-slate-950/85 px-2.5 py-1">
                <Flame className="h-3.5 w-3.5 text-orange-400" />
                <span>6 WEAPONS</span>
              </span>
            </div>

            {/* Large Glowing Unmissable Center PLAY Button */}
            <div className="mt-5 w-full max-w-xs sm:max-w-sm">
              <button
                type="button"
                onClick={() => openMapVoting(null)}
                className="font-display flex w-full items-center justify-center gap-3 rounded-2xl border-2 border-amber-200/80 bg-gradient-to-b from-amber-300 via-amber-400 to-orange-500 px-8 py-4 sm:py-5 text-2xl sm:text-3xl font-extrabold tracking-wider text-slate-950 shadow-[0_0_36px_rgba(251,191,36,0.65)] hover:brightness-105 active:scale-[0.97] transition-all"
              >
                <Play className="h-7 w-7 fill-current sm:h-8 sm:w-8" />
                <span>PLAY</span>
              </button>

              <div className="mt-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-300/90">
                VOTE MAP &amp; BATTLE
              </div>

              {/* Compact CREATE ROOM & JOIN ROOM Buttons */}
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={openCreateRoom}
                  className="font-display flex items-center justify-center gap-1.5 rounded-xl border border-cyan-400/50 bg-slate-950/92 px-3 py-3 text-xs sm:text-sm font-extrabold tracking-wide text-cyan-200 shadow-lg hover:bg-slate-900 active:scale-95 transition-all"
                >
                  <PlusCircle className="h-4 w-4 shrink-0 text-cyan-300" />
                  <span>CREATE ROOM</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setJoinCodeInput('');
                    setRoomError(null);
                    setRoomStatus('idle');
                    setRoomModal('join');
                  }}
                  className="font-display flex items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-slate-950/92 px-3 py-3 text-xs sm:text-sm font-extrabold tracking-wide text-slate-100 shadow-lg hover:bg-slate-900 active:scale-95 transition-all"
                >
                  <LogIn className="h-4 w-4 shrink-0 text-amber-300" />
                  <span>JOIN ROOM</span>
                </button>
              </div>
            </div>
          </div>

          {/* Bottom 1-Line Minimal Controls Strip */}
          <div className="flex items-center justify-center">
            <div className="rounded-lg border border-white/10 bg-slate-950/85 px-3.5 py-1.5 text-[11px] font-semibold tracking-wide text-slate-300">
              {touchMode ? '◀ ▶ STEER · GAS / REV · FIRE' : 'WASD / ARROWS · SPACE FIRE'}
            </div>
          </div>
        </div>
      )}

      {/* End of Match Podium & Full Top 10 Smart K/D Results (Scrollable) */}
      {hud.phase === 'ended' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto touch-pan-y bg-slate-950/75 p-4">
          <div className="my-auto w-full max-w-lg rounded-2xl border border-white/15 bg-slate-950/95 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold uppercase tracking-widest text-amber-400">
                  MATCH OVER
                </div>
                <h2 className="font-display mt-0.5 text-2xl sm:text-3xl font-extrabold text-white">
                  {hud.leaderboard[0]?.isPlayer
                    ? 'ARENA CHAMPION!'
                    : `WINNER: ${hud.leaderboard[0]?.name || 'CHAMPION'}`}
                </h2>
              </div>
              <Trophy className="h-9 w-9 text-amber-400 shrink-0" />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-400/35 bg-blue-950/40 px-3.5 py-2 text-xs sm:text-sm">
              <span className="font-bold text-slate-200">
                RANK <strong className="text-amber-300">#{hud.playerRank}</strong>
              </span>
              <span className="font-mono-num text-slate-200">
                {hud.playerKills}K · {hud.playerDeaths}D · NET{' '}
                <strong className="text-emerald-300">{hud.playerNetScore}</strong>
              </span>
              <span className="flex items-center gap-1 font-mono-num font-bold text-amber-300">
                <Coins className="h-3.5 w-3.5" />+{lastEarnedCoins}
              </span>
            </div>

            <div className="mt-3 max-h-56 overflow-y-auto touch-pan-y rounded-lg border border-white/10 bg-slate-900/70 p-2">
              <div className="grid grid-cols-[28px_1fr_48px_52px_52px] px-2 pb-1.5 text-[11px] font-semibold text-slate-400">
                <span>#</span>
                <span>RACER</span>
                <span className="text-right">K</span>
                <span className="text-right">D</span>
                <span className="text-right">NET</span>
              </div>
              <div className="space-y-1">
                {hud.leaderboard.map((row) => (
                  <div
                    key={row.id}
                    className={`grid grid-cols-[28px_1fr_48px_52px_52px] items-center rounded px-2 py-1 text-xs ${
                      row.isPlayer
                        ? 'border border-blue-400/40 bg-blue-600/35 font-bold text-amber-200'
                        : 'text-slate-200'
                    }`}
                  >
                    <span className="font-mono-num text-slate-400">{row.rank}</span>
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="truncate">{row.name}</span>
                    </span>
                    <span className="font-mono-num text-right">{row.kills}</span>
                    <span className="font-mono-num text-right">{row.deaths}</span>
                    <span
                      className={`font-mono-num text-right font-bold ${
                        row.netScore >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {row.netScore}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-[auto_1fr] gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setArmoryNotice(null);
                  setArmoryOpen(true);
                }}
                className="font-display flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-slate-900 px-4 py-3 text-xs sm:text-sm font-extrabold text-amber-300 hover:bg-slate-800 transition-colors"
              >
                <Rocket className="h-4 w-4" />
                <span>ARMORY</span>
              </button>

              {networkRole === 'guest' ? (
                <div className="flex gap-2">
                  <div className="font-display flex flex-1 items-center justify-center rounded-xl border border-cyan-400/35 bg-slate-900 px-3 py-3 text-xs font-extrabold text-cyan-200">
                    WAIT FOR HOST
                  </div>
                  <button
                    type="button"
                    onClick={() => leaveRoom()}
                    className="font-display flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/45 bg-rose-950/80 px-4 py-3 text-xs font-extrabold text-rose-200 hover:bg-rose-900 transition-colors"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>LEAVE</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => openMapVoting(activeRoomCode)}
                  className="font-display flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-6 py-3 text-base font-extrabold text-slate-950 hover:bg-amber-300 transition-colors"
                >
                  <RotateCcw className="h-5 w-5" />
                  <span>PLAY AGAIN</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Premium In-App Purchase Armory Modal (Nuclear Missile = Premium Only) */}
      {armoryOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto touch-pan-y bg-slate-950/85 p-4">
          <div className="my-auto w-full max-w-sm rounded-2xl border border-amber-400/40 bg-slate-950 p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-yellow-400/50 bg-yellow-950/80 text-yellow-300">
                  <Radiation className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                    PREMIUM ARMORY
                  </div>
                  <h2 className="font-display text-lg font-extrabold text-white">
                    NUCLEAR MISSILE
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setArmoryOpen(false)}
                aria-label="Close Armory"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Minimal Spec & Premium Tag */}
            <div className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-slate-900 px-3.5 py-2.5 text-xs font-bold">
              <span className="text-rose-300">50m BLAST · 2.5s</span>
              <span className="rounded border border-amber-400/40 bg-amber-950/80 px-2 py-0.5 text-[10px] font-extrabold text-amber-300">
                PREMIUM ONLY
              </span>
            </div>

            {/* Status */}
            <div className="mt-2.5 flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/70 px-3.5 py-2 text-xs font-bold">
              <span className="text-slate-400">STATUS</span>
              <span
                className={`flex items-center gap-1 ${
                  isNuclearUnlocked ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isNuclearUnlocked ? (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {armory.nuclearSeason
                        ? 'SEASON PREMIUM'
                        : `${armory.nuclearPasses} MATCH PASSES`}
                    </span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    <span>LOCKED</span>
                  </>
                )}
              </span>
            </div>

            {armoryNotice && (
              <div className="mt-2.5 flex items-center justify-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-950/85 px-3 py-2 text-xs font-bold text-emerald-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>{armoryNotice}</span>
              </div>
            )}

            {/* In-App Purchase Options: ₹300 (5 Match Passes) & ₹500 (Season Premium) */}
            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                disabled={iapProcessing !== null || armory.nuclearSeason}
                onClick={() => handleBuyIap('pass5')}
                className={`font-display flex w-full items-center justify-between rounded-xl border px-4 py-3.5 text-sm font-extrabold transition-all ${
                  armory.nuclearSeason
                    ? 'border-white/10 bg-slate-900/50 text-slate-500 cursor-not-allowed'
                    : 'border-cyan-400/60 bg-cyan-950/90 text-cyan-100 hover:bg-cyan-900 active:scale-[0.98]'
                }`}
              >
                <span className="flex flex-col items-start text-left">
                  <span>
                    {iapProcessing === 'pass5'
                      ? 'PROCESSING IAP...'
                      : '5 MATCH PASSES'}
                  </span>
                  <span className="text-[10px] font-semibold tracking-wide text-cyan-300/80">
                    IN-APP PURCHASE
                  </span>
                </span>
                <span className="font-mono-num rounded-lg bg-cyan-400 px-3 py-1 text-xs font-extrabold text-slate-950">
                  ₹300
                </span>
              </button>

              <button
                type="button"
                disabled={iapProcessing !== null || armory.nuclearSeason}
                onClick={() => handleBuyIap('season')}
                className={`font-display flex w-full items-center justify-between rounded-xl border px-4 py-3.5 text-sm font-extrabold transition-all ${
                  armory.nuclearSeason
                    ? 'border-emerald-400/50 bg-emerald-950/70 text-emerald-300 cursor-default'
                    : 'border-amber-300 bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 hover:brightness-105 active:scale-[0.98]'
                }`}
              >
                <span className="flex flex-col items-start text-left">
                  <span>
                    {armory.nuclearSeason
                      ? 'SEASON PREMIUM ACTIVE'
                      : iapProcessing === 'season'
                      ? 'PROCESSING IAP...'
                      : 'SEASON UNLOCK'}
                  </span>
                  <span
                    className={`text-[10px] font-semibold tracking-wide ${
                      armory.nuclearSeason ? 'text-emerald-300/80' : 'text-slate-900/80'
                    }`}
                  >
                    {armory.nuclearSeason ? 'UNLIMITED MATCHES' : 'UNLIMITED · BEST VALUE'}
                  </span>
                </span>
                {!armory.nuclearSeason && (
                  <span className="font-mono-num rounded-lg bg-slate-950 px-3 py-1 text-xs font-extrabold text-amber-300">
                    ₹500
                  </span>
                )}
              </button>
            </div>

            {networkRole !== 'guest' && (
              <button
                type="button"
                onClick={() => openMapVoting(activeRoomCode)}
                className="font-display mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-900 py-2.5 text-xs font-extrabold tracking-wider text-slate-200 hover:bg-slate-800 transition-colors"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>PLAY NOW</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Stickman Party Style Private Room Lobby & Join Modal (Scrollable) */}
      {roomModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto touch-pan-y bg-slate-950/88 p-3 sm:p-4">
          <div className="my-auto w-full max-w-md rounded-2xl border border-cyan-400/35 bg-slate-950 p-4 sm:p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {roomModal === 'join' ? (
                  <LogIn className="h-5 w-5 text-amber-300" />
                ) : (
                  <Users className="h-5 w-5 text-cyan-300" />
                )}
                <h2 className="font-display text-lg font-extrabold text-white">
                  {roomModal === 'create'
                    ? 'PRIVATE ROOM'
                    : roomModal === 'guest_lobby'
                    ? `ROOM ${activeRoomCode}`
                    : 'JOIN ROOM'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (roomModal === 'create' || roomModal === 'guest_lobby') {
                    leaveRoom();
                  } else {
                    setRoomModal(null);
                    setRoomError(null);
                  }
                }}
                aria-label="Close Room Modal"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {roomError && (
              <div className="mt-3 rounded-xl border border-rose-500/50 bg-rose-950/80 px-3 py-2 text-center text-xs font-bold text-rose-200">
                {roomError}
              </div>
            )}

            {roomModal === 'join' ? (
              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    NAME
                  </label>
                  <input
                    type="text"
                    maxLength={14}
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value.slice(0, 14))}
                    placeholder="Player"
                    className="w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm font-bold text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    4-CHAR CODE
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="K9M4"
                    className="font-mono-num w-full rounded-xl border border-white/20 bg-slate-900 px-4 py-3 text-center text-2xl font-extrabold tracking-[0.35em] text-cyan-300 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={joinCodeInput.trim().length < 4 || roomStatus === 'joining'}
                  onClick={handleJoinRoom}
                  className={`font-display flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-extrabold tracking-wide transition-all ${
                    joinCodeInput.trim().length >= 4 && roomStatus !== 'joining'
                      ? 'bg-amber-400 text-slate-950 hover:bg-amber-300 active:scale-[0.98]'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <LogIn className="h-4 w-4" />
                  <span>{roomStatus === 'joining' ? 'CONNECTING...' : 'JOIN BATTLE'}</span>
                </button>
              </div>
            ) : (
              <div className="mt-3.5 space-y-3">
                {/* 4-Char Room Code + 1-Click Copy + Name */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/40 bg-slate-900 px-3.5 py-2.5">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {roomStatus === 'creating' ? 'OPENING...' : 'ROOM CODE'}
                    </div>
                    <div className="font-mono-num text-2xl font-extrabold tracking-[0.28em] text-cyan-300">
                      {roomModal === 'guest_lobby' ? activeRoomCode : createdCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const code =
                        roomModal === 'guest_lobby' && activeRoomCode
                          ? activeRoomCode
                          : createdCode;
                      navigator.clipboard?.writeText(code).catch(() => {});
                      setCopiedCode(true);
                      window.setTimeout(() => setCopiedCode(false), 1400);
                    }}
                    className="flex h-9 items-center gap-1 rounded-lg border border-white/15 bg-slate-800 px-3 text-xs font-bold text-slate-200 hover:bg-slate-700"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span>COPIED</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>COPY</span>
                      </>
                    )}
                  </button>
                </div>

                {roomModal === 'create' && (
                  <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      YOU
                    </span>
                    <input
                      type="text"
                      maxLength={14}
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value.slice(0, 14))}
                      className="min-w-0 flex-1 bg-transparent text-xs font-bold text-white focus:outline-none"
                    />
                  </div>
                )}

                {/* Stickman Party 10-Kart Roster (Friends + AI Bot Backfill) */}
                {(() => {
                  const slots =
                    roomModal === 'guest_lobby'
                      ? guestSlots
                      : hud.slots.length > 0
                      ? hud.slots
                      : [];
                  const humans = slots.filter((s) => s.isHuman).length || 1;
                  const bots = slots.filter((s) => !s.isHuman).length;
                  return (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <span>
                          {humans} FRIEND{humans === 1 ? '' : 'S'} · {bots} AI BOTS
                        </span>
                        <span className="text-cyan-300">{slots.length || 5}/6 KARTS READY</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {slots.map((slot) => (
                          <div
                            key={slot.slot}
                            className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                              slot.isHuman
                                ? 'border-cyan-400/45 bg-cyan-950/45 text-white font-bold'
                                : 'border-white/10 bg-slate-900/75 text-slate-400'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                                style={{ backgroundColor: slot.color }}
                              />
                              <span className="truncate">{slot.name}</span>
                            </span>
                            {slot.isHuman ? (
                              <User className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                            ) : (
                              <Bot className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {roomModal === 'create' ? (
                  <button
                    type="button"
                    disabled={roomStatus === 'creating'}
                    onClick={() => openMapVoting(createdCode)}
                    className={`font-display flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-extrabold tracking-wide transition-all ${
                      roomStatus === 'creating'
                        ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        : 'bg-amber-400 text-slate-950 hover:bg-amber-300 active:scale-[0.98]'
                    }`}
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>{roomStatus === 'creating' ? 'OPENING ROOM...' : 'START ROOM'}</span>
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <div className="font-display flex flex-1 items-center justify-center rounded-xl border border-cyan-400/35 bg-slate-900 py-3 text-xs font-extrabold tracking-wide text-cyan-200">
                      WAITING FOR HOST...
                    </div>
                    <button
                      type="button"
                      onClick={() => leaveRoom()}
                      className="font-display flex items-center justify-center gap-1 rounded-xl border border-rose-400/45 bg-rose-950/80 px-4 py-3 text-xs font-extrabold text-rose-200 hover:bg-rose-900"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>LEAVE</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Compact 10-Second Map Voting Popup (Solo, Host & Synced Guest) */}
      {(votingOpen || Boolean(guestVoteSync?.open)) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto touch-pan-y bg-slate-950/88 p-3 sm:p-4">
          <div className="my-auto w-full max-w-md rounded-2xl border border-amber-400/45 bg-slate-950 p-4 sm:p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-950/70 text-amber-300">
                  <Vote className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-base sm:text-lg font-extrabold tracking-wide text-white">
                    VOTE ARENA
                  </h2>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {Object.values(voteCounts).reduce((a, b) => a + b, 0)}/
                    {(() => {
                      const h =
                        networkRole === 'guest' && guestVoteSync
                          ? guestVoteSync.totalHumanVotes
                          : hud.humanCount;
                      return Math.min(6, h + 4);
                    })()}{' '}
                    VOTES
                    {activeRoomCode ? ` · #${activeRoomCode}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex h-9 items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-950/80 px-3 font-mono-num text-sm font-extrabold text-amber-300">
                  <Timer className="h-4 w-4" />
                  <span>
                    {networkRole === 'guest' && guestVoteSync
                      ? guestVoteSync.secondsLeft
                      : voteSeconds}
                    s
                  </span>
                </div>
                {networkRole !== 'guest' && (
                  <button
                    type="button"
                    onClick={() => {
                      setVotingOpen(false);
                      if (networkRole === 'host') {
                        peerRef.current?.broadcastVoteState(
                          buildVoteSyncPayload(false, 0, playerVote, [])
                        );
                        setRoomModal('create');
                      }
                    }}
                    aria-label="Cancel Voting"
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* 5 Map Cards */}
            <div className="mt-3.5 grid grid-cols-2 gap-2 sm:gap-2.5">
              {ARENA_MAPS.map((mapMeta, idx) => {
                const MapIcon = getMapIcon(mapMeta.id);
                const selected = playerVote === mapMeta.id;
                const count = voteCounts[mapMeta.id];
                return (
                  <button
                    key={mapMeta.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playPickup();
                      setPlayerVote(mapMeta.id);
                      if (networkRole === 'guest') {
                        peerRef.current?.sendGuestVote(mapMeta.id);
                      } else if (networkRole === 'host') {
                        peerRef.current?.broadcastVoteState(
                          buildVoteSyncPayload(true, voteSeconds, mapMeta.id, botVotes)
                        );
                      }
                    }}
                    className={`group relative flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition-all active:scale-[0.98] ${
                      idx === 4 ? 'col-span-2' : ''
                    } ${
                      selected
                        ? 'border-amber-400 bg-amber-950/65 shadow-[0_0_16px_rgba(251,191,36,0.28)]'
                        : 'border-white/12 bg-slate-900/90 hover:border-white/25 hover:bg-slate-800/90'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15"
                        style={{ backgroundColor: `${mapMeta.accent}26`, color: mapMeta.accent }}
                      >
                        <MapIcon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display truncate text-xs sm:text-sm font-extrabold text-white">
                          {mapMeta.name}
                        </div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {selected ? 'YOUR VOTE' : '420M'}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`font-mono-num flex h-7 min-w-[28px] shrink-0 items-center justify-center rounded-lg border px-1.5 text-xs font-extrabold ${
                        selected
                          ? 'border-amber-300 bg-amber-400 text-slate-950'
                          : 'border-white/15 bg-slate-950 text-slate-200'
                      }`}
                    >
                      {count}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
