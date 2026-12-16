import {
  InputState,
  MapId,
  NetHostSnapshot,
  RoomSlotInfo,
  RoomVoteSync,
} from './types';

interface PeerDataConnection {
  peer: string;
  open: boolean;
  send: (data: unknown) => void;
  close: () => void;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
}

interface PeerInstance {
  id: string;
  destroyed: boolean;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
  connect: (id: string, opts?: Record<string, unknown>) => PeerDataConnection;
  destroy: () => void;
}

type PeerConstructor = new (id?: string, opts?: Record<string, unknown>) => PeerInstance;

declare global {
  interface Window {
    Peer?: PeerConstructor;
  }
}

const PEER_PREFIX = 'kca-room-';
const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export type ClientToHostMsg =
  | { type: 'hello'; name: string; nuclearUnlocked: boolean }
  | { type: 'input'; throttle: number; steer: number; fire: boolean }
  | { type: 'vote'; mapId: MapId }
  | { type: 'armory'; nuclearUnlocked: boolean }
  | { type: 'ping'; t: number };

export type HostToClientMsg =
  | {
      type: 'welcome';
      slot: number;
      roomCode: string;
      slots: RoomSlotInfo[];
      voteState: RoomVoteSync;
      snapshot: NetHostSnapshot;
    }
  | { type: 'room_full' }
  | { type: 'slots'; slots: RoomSlotInfo[] }
  | { type: 'vote_state'; voteState: RoomVoteSync }
  | { type: 'snapshot'; snapshot: NetHostSnapshot }
  | { type: 'pong'; t: number };

export interface HostCallbacks {
  onReady: (roomCode: string) => void;
  onIdTaken: () => void;
  onError: (msg: string) => void;
  onGuestHello: (
    peerId: string,
    name: string,
    nuclearUnlocked: boolean
  ) => {
    slot: number | null;
    slots: RoomSlotInfo[];
    voteState: RoomVoteSync;
    snapshot: NetHostSnapshot;
  };
  onGuestLeave: (peerId: string) => RoomSlotInfo[];
  onGuestInput: (peerId: string, input: InputState) => void;
  onGuestVote: (peerId: string, mapId: MapId) => void;
  onGuestArmory: (peerId: string, unlocked: boolean) => void;
}

export interface GuestCallbacks {
  onConnected: (msg: Extract<HostToClientMsg, { type: 'welcome' }>) => void;
  onSnapshot: (snap: NetHostSnapshot) => void;
  onVoteState: (voteState: RoomVoteSync) => void;
  onSlots: (slots: RoomSlotInfo[]) => void;
  onRoomFull: () => void;
  onDisconnected: (reason: string) => void;
  onError: (msg: string) => void;
}

async function ensurePeerConstructor(): Promise<PeerConstructor> {
  if (window.Peer) return window.Peer;

  // Fallback wait/inject in case CDN script is still loading
  return new Promise<PeerConstructor>((resolve, reject) => {
    let settled = false;
    const checkExisting = document.querySelector<HTMLScriptElement>(
      'script[src*="peerjs"]'
    );
    const finish = () => {
      if (settled) return;
      if (window.Peer) {
        settled = true;
        resolve(window.Peer);
      }
    };

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('PeerJS CDN failed to load'));
      }
    }, 6000);

    if (checkExisting) {
      const poll = window.setInterval(() => {
        if (window.Peer) {
          window.clearInterval(poll);
          window.clearTimeout(timer);
          finish();
        }
      }, 80);
    } else {
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
      script.async = true;
      script.onload = () => {
        window.clearTimeout(timer);
        finish();
      };
      script.onerror = () => {
        window.clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error('Unable to load PeerJS CDN'));
        }
      };
      document.head.appendChild(script);
    }
  });
}

export class PeerRoomManager {
  private peer: PeerInstance | null = null;
  private mode: 'idle' | 'host' | 'guest' = 'idle';
  private guestConns = new Map<string, PeerDataConnection>();
  private hostConn: PeerDataConnection | null = null;
  private connectTimeoutId: number | null = null;
  private lastInputSentAt = 0;
  private lastSentInput: InputState = { throttle: 0, steer: 0, fire: false };

  public getMode() {
    return this.mode;
  }

  public getGuestCount(): number {
    return this.guestConns.size;
  }

  public async startHost(roomCode: string, callbacks: HostCallbacks): Promise<void> {
    this.destroy();
    this.mode = 'host';

    let PeerCtor: PeerConstructor;
    try {
      PeerCtor = await ensurePeerConstructor();
    } catch (err) {
      this.mode = 'idle';
      callbacks.onError(err instanceof Error ? err.message : 'PeerJS unavailable');
      return;
    }

    if (this.mode !== 'host') return;

    const cleanCode = roomCode.trim().toUpperCase();
    const peerId = `${PEER_PREFIX}${cleanCode}`;
    const peer = new PeerCtor(peerId, {
      debug: 0,
      config: ICE_CONFIG,
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      callbacks.onReady(cleanCode);
    });

    peer.on('connection', (rawConn) => {
      if (this.peer !== peer) return;
      const conn = rawConn as PeerDataConnection;
      let welcomed = false;

      conn.on('data', (raw) => {
        const msg = raw as ClientToHostMsg;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'hello') {
          if (welcomed) return;
          const res = callbacks.onGuestHello(
            conn.peer,
            String(msg.name || 'Friend'),
            Boolean(msg.nuclearUnlocked)
          );
          if (res.slot === null) {
            try {
              conn.send({ type: 'room_full' } satisfies HostToClientMsg);
            } catch {
              // ignore
            }
            window.setTimeout(() => {
              try {
                conn.close();
              } catch {
                // ignore
              }
            }, 150);
            return;
          }
          welcomed = true;
          this.guestConns.set(conn.peer, conn);
          try {
            conn.send({
              type: 'welcome',
              slot: res.slot,
              roomCode: cleanCode,
              slots: res.slots,
              voteState: res.voteState,
              snapshot: res.snapshot,
            } satisfies HostToClientMsg);
          } catch {
            // ignore
          }
          // Notify all other guests of updated slots
          this.broadcastSlots(res.slots, conn.peer);
        } else if (msg.type === 'input') {
          callbacks.onGuestInput(conn.peer, {
            throttle: Math.max(-1, Math.min(1, Number(msg.throttle) || 0)),
            steer: Math.max(-1, Math.min(1, Number(msg.steer) || 0)),
            fire: Boolean(msg.fire),
          });
        } else if (msg.type === 'vote') {
          callbacks.onGuestVote(conn.peer, msg.mapId);
        } else if (msg.type === 'armory') {
          callbacks.onGuestArmory(conn.peer, Boolean(msg.nuclearUnlocked));
        } else if (msg.type === 'ping') {
          try {
            conn.send({ type: 'pong', t: msg.t } satisfies HostToClientMsg);
          } catch {
            // ignore
          }
        }
      });

      const handleDrop = () => {
        if (this.guestConns.has(conn.peer)) {
          this.guestConns.delete(conn.peer);
          const updatedSlots = callbacks.onGuestLeave(conn.peer);
          this.broadcastSlots(updatedSlots);
        }
      };

      conn.on('close', handleDrop);
      conn.on('error', handleDrop);
    });

    peer.on('error', (errRaw) => {
      if (this.peer !== peer) return;
      const err = errRaw as { type?: string; message?: string };
      if (err?.type === 'unavailable-id') {
        callbacks.onIdTaken();
      } else {
        callbacks.onError(err?.message || 'Host connection error');
      }
    });
  }

  public broadcastSnapshot(snapshot: NetHostSnapshot) {
    if (this.mode !== 'host' || this.guestConns.size === 0) return;
    const msg: HostToClientMsg = { type: 'snapshot', snapshot };
    for (const conn of this.guestConns.values()) {
      if (conn.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore transient write error
        }
      }
    }
  }

  public broadcastVoteState(voteState: RoomVoteSync) {
    if (this.mode !== 'host' || this.guestConns.size === 0) return;
    const msg: HostToClientMsg = { type: 'vote_state', voteState };
    for (const conn of this.guestConns.values()) {
      if (conn.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore
        }
      }
    }
  }

  public broadcastSlots(slots: RoomSlotInfo[], excludePeerId?: string) {
    if (this.mode !== 'host' || this.guestConns.size === 0) return;
    const msg: HostToClientMsg = { type: 'slots', slots };
    for (const [peerId, conn] of this.guestConns.entries()) {
      if (peerId === excludePeerId) continue;
      if (conn.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore
        }
      }
    }
  }

  public async joinRoom(
    roomCode: string,
    playerName: string,
    nuclearUnlocked: boolean,
    callbacks: GuestCallbacks
  ): Promise<void> {
    this.destroy();
    this.mode = 'guest';

    let PeerCtor: PeerConstructor;
    try {
      PeerCtor = await ensurePeerConstructor();
    } catch (err) {
      this.mode = 'idle';
      callbacks.onError(err instanceof Error ? err.message : 'PeerJS unavailable');
      return;
    }

    if (this.mode !== 'guest') return;

    const cleanCode = roomCode.trim().toUpperCase();
    const targetPeerId = `${PEER_PREFIX}${cleanCode}`;
    const peer = new PeerCtor(undefined, {
      debug: 0,
      config: ICE_CONFIG,
    });
    this.peer = peer;

    let joined = false;
    this.connectTimeoutId = window.setTimeout(() => {
      if (!joined && this.peer === peer) {
        this.destroy();
        callbacks.onError('Room not found or Host offline');
      }
    }, 10000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(targetPeerId, {
        reliable: true,
        serialization: 'json',
      });
      this.hostConn = conn;

      conn.on('open', () => {
        if (this.hostConn !== conn) return;
        try {
          conn.send({
            type: 'hello',
            name: playerName.trim().slice(0, 14) || 'Friend',
            nuclearUnlocked,
          } satisfies ClientToHostMsg);
        } catch {
          callbacks.onError('Failed to handshake with Host');
        }
      });

      conn.on('data', (raw) => {
        if (this.hostConn !== conn) return;
        const msg = raw as HostToClientMsg;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'welcome') {
          joined = true;
          if (this.connectTimeoutId !== null) {
            window.clearTimeout(this.connectTimeoutId);
            this.connectTimeoutId = null;
          }
          callbacks.onConnected(msg);
        } else if (msg.type === 'room_full') {
          joined = true;
          if (this.connectTimeoutId !== null) {
            window.clearTimeout(this.connectTimeoutId);
            this.connectTimeoutId = null;
          }
          this.destroy();
          callbacks.onRoomFull();
        } else if (msg.type === 'snapshot') {
          callbacks.onSnapshot(msg.snapshot);
        } else if (msg.type === 'vote_state') {
          callbacks.onVoteState(msg.voteState);
        } else if (msg.type === 'slots') {
          callbacks.onSlots(msg.slots);
        }
      });

      const handleDisconnect = () => {
        if (this.hostConn !== conn) return;
        if (this.connectTimeoutId !== null) {
          window.clearTimeout(this.connectTimeoutId);
          this.connectTimeoutId = null;
        }
        const wasJoined = joined;
        this.destroy();
        if (wasJoined) {
          callbacks.onDisconnected('Host disconnected');
        } else {
          callbacks.onError('Could not connect to Room');
        }
      };

      conn.on('close', handleDisconnect);
      conn.on('error', handleDisconnect);
    });

    peer.on('error', (errRaw) => {
      if (this.peer !== peer) return;
      const err = errRaw as { type?: string; message?: string };
      if (this.connectTimeoutId !== null) {
        window.clearTimeout(this.connectTimeoutId);
        this.connectTimeoutId = null;
      }
      this.destroy();
      if (err?.type === 'peer-unavailable') {
        callbacks.onError(`Room ${cleanCode} not found`);
      } else {
        callbacks.onError(err?.message || 'Connection failed');
      }
    });
  }

  public sendGuestInput(input: InputState) {
    if (this.mode !== 'guest' || !this.hostConn || !this.hostConn.open) return;
    const now = performance.now();
    const changed =
      Math.abs(input.throttle - this.lastSentInput.throttle) > 0.05 ||
      Math.abs(input.steer - this.lastSentInput.steer) > 0.05 ||
      input.fire !== this.lastSentInput.fire;

    if (!changed && now - this.lastInputSentAt < 50) return;
    if (changed && now - this.lastInputSentAt < 18 && !input.fire) return;

    this.lastInputSentAt = now;
    this.lastSentInput = { ...input };
    try {
      this.hostConn.send({
        type: 'input',
        throttle: input.throttle,
        steer: input.steer,
        fire: input.fire,
      } satisfies ClientToHostMsg);
    } catch {
      // ignore
    }
  }

  public sendGuestVote(mapId: MapId) {
    if (this.mode !== 'guest' || !this.hostConn || !this.hostConn.open) return;
    try {
      this.hostConn.send({ type: 'vote', mapId } satisfies ClientToHostMsg);
    } catch {
      // ignore
    }
  }

  public sendGuestArmory(nuclearUnlocked: boolean) {
    if (this.mode !== 'guest' || !this.hostConn || !this.hostConn.open) return;
    try {
      this.hostConn.send({ type: 'armory', nuclearUnlocked } satisfies ClientToHostMsg);
    } catch {
      // ignore
    }
  }

  public destroy() {
    if (this.connectTimeoutId !== null) {
      window.clearTimeout(this.connectTimeoutId);
      this.connectTimeoutId = null;
    }
    for (const conn of this.guestConns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.guestConns.clear();
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.mode = 'idle';
  }
}
