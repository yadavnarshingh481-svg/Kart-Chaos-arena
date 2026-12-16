import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ARENA_HALF_EXTENT,
  ArenaAtmosphere,
  ArenaData,
  BoxSpawnPoint,
  buildArenaById,
} from './arena';
import { soundEngine } from './audio';
import {
  createHomingMissileMesh,
  createKartRig,
  createLandmineMesh,
  createMysteryBoxMesh,
  createNuclearDangerZoneMesh,
  createNuclearMissileMesh,
  createSkeletonPopupMesh,
  KartRig,
} from './models';
import { createProceduralTextures, ProceduralTextures } from './textures';
import {
  GameHUDState,
  InputState,
  KillFeedItem,
  LeaderboardEntry,
  LockReticle,
  MapId,
  MatchPhase,
  NetFxEvent,
  NetHostSnapshot,
  NetworkRole,
  RoomSlotInfo,
  WeaponType,
} from './types';

// Reusable module-scope math helpers (Zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();

const MATCH_DURATION = 180; // 3 minutes
const RESPAWN_DELAY = 2.0; // 2 seconds
const SPAWN_SHIELD_DURATION = 3.0; // 3 seconds invincibility after revive
const BOX_RESPAWN_DELAY = 5.0; // 5 seconds
const FREEZE_DURATION = 5.0; // 5 seconds
const MAX_HP = 3;
const KART_RADIUS = 1.35;
const MAX_ROOM_KARTS = 6;
const MAX_AI_BOTS = 4;

interface RacerMeta {
  id: string;
  name: string;
  primary: string;
  accent: string;
}

const RACER_ROSTER: RacerMeta[] = [
  { id: 'player', name: 'YOU', primary: '#2563eb', accent: '#facc15' },
  { id: 'ai_1', name: 'Sir Blaze', primary: '#ef4444', accent: '#fbbf24' },
  { id: 'ai_2', name: 'Lady Frost', primary: '#06b6d4', accent: '#e0f2fe' },
  { id: 'ai_3', name: 'Baron Vex', primary: '#8b5cf6', accent: '#f472b6' },
  { id: 'ai_4', name: 'Duke Volt', primary: '#eab308', accent: '#1e293b' },
  { id: 'ai_5', name: 'Dame Nova', primary: '#ec4899', accent: '#fef08a' },
];

interface KartEntity {
  slot: number;
  id: string;
  name: string;
  defaultBotName: string;
  color: string;
  isPlayer: boolean;
  isHuman: boolean;
  activeSlot: boolean;
  peerId: string | null;
  remoteInput: InputState;
  remoteFireLatched: boolean;
  remoteNuclearUnlocked: boolean;
  netTargetPos: THREE.Vector3;
  netTargetYaw: number;
  rig: KartRig;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  speed: number;
  steerAngle: number;
  hp: number;
  alive: boolean;
  respawnTimer: number;
  spawnShieldTimer: number;
  frozenTimer: number;
  frozenBy: string | null;
  sawShieldTimer: number;
  weapon: WeaponType | null;
  ammo: number;
  fireCooldown: number;
  rapidBurstActive: boolean;
  rapidBarrelIdx: number;
  stickyLockId: string | null;
  stickyLockTimer: number;
  kills: number;
  deaths: number;
  revenges: number;
  deathReason: string;
  lastKillerName: string | null;
  revengeTargetId: string | null;
  hitFlashTimer: number;
  overheadSprite: THREE.Sprite;
  overheadCanvas: HTMLCanvasElement;
  overheadTex: THREE.CanvasTexture;
  lastOverheadKey: string;
  // AI state
  aiSteerSmooth: number;
  aiThrottleSmooth: number;
  aiFireDelay: number;
  aiStuckTimer: number;
  aiReverseTimer: number;
  aiTurnDir: number;
  aiSkullCaution: boolean;
}

interface MysteryBoxEntity {
  spawn: BoxSpawnPoint;
  active: boolean;
  isSkull: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
  phaseOffset: number;
}

interface ProjectileEntity {
  uid: number;
  type: 'ice_orb' | 'bullet' | 'missile';
  ownerId: string;
  targetId: string | null;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  radius: number;
  mesh: THREE.Object3D;
}

interface LandmineEntity {
  uid: number;
  ownerId: string;
  pos: THREE.Vector3;
  age: number;
  life: number;
  mesh: THREE.Group;
}

interface ParticleEntity {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  startScale: number;
  endScale: number;
}

interface SkeletonEffect {
  group: THREE.Group;
  age: number;
  duration: number;
}

interface NuclearStrikeEntity {
  uid: number;
  ownerId: string;
  launchPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  age: number;
  duration: number;
  radius: number;
  missileGroup: THREE.Group;
  dangerGroup: THREE.Group;
}

export class BattleKartEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremEnv: THREE.Texture;
  private textures: ProceduralTextures;
  private arena: ArenaData;
  private currentMap: MapId = 'royal_castle';
  private isSoftwareGl: boolean;

  private karts: KartEntity[] = [];
  private boxes: MysteryBoxEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private mines: LandmineEntity[] = [];
  private particles: ParticleEntity[] = [];
  private skeletons: SkeletonEffect[] = [];
  private nuclearStrikes: NuclearStrikeEntity[] = [];
  private ashMarks: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private nuclearUnlocked = false;

  private input: InputState = { throttle: 0, steer: 0, fire: false };
  private keysPressed = new Set<string>();
  private fireWasDown = false;

  private phase: MatchPhase = 'ready';
  private countdownTimer = 0;
  private lastCountdownInt = -1;
  private timeRemaining = MATCH_DURATION;
  private killFeed: KillFeedItem[] = [];
  private nextFeedId = 1;
  private bannerMessage: string | null = null;
  private bannerTimer = 0;

  private clock = new THREE.Clock();
  private elapsedTotal = 0;
  private frameId = 0;
  private disposed = false;
  private cameraShake = 0;
  private camCurrentPos = new THREE.Vector3(0, 54, 155);
  private camCurrentLook = new THREE.Vector3(0, 4, 0);
  private hudThrottleTimer = 0;
  private skyCanvas!: HTMLCanvasElement;
  private skyTex!: THREE.CanvasTexture;
  private skyDomeMesh!: THREE.Mesh;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private neonBoxLight: THREE.PointLight;
  private fxFlashLight: THREE.PointLight;
  private fxFlashIntensity = 0;

  private onHudUpdate: (state: GameHUDState) => void;
  private onContextLost: (lost: boolean) => void;
  private onHostSnapshot?: (snap: NetHostSnapshot) => void;
  private onGuestInputEmit?: (input: InputState) => void;

  private networkRole: NetworkRole = 'solo';
  private localPlayerSlot = 0;
  private hostSnapshotTimer = 0;
  private nextEntityUid = 1;
  private nextFxId = 1;
  private netFxBuffer: NetFxEvent[] = [];
  private lastAppliedFxId = 0;
  private localKillerAlertTimer = 0;

  // Shared projectile/particle geometries & materials
  private iceOrbGeo = new THREE.SphereGeometry(0.62, 14, 12);
  private iceOrbMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.4,
    roughness: 0.1,
    metalness: 0.1,
  });
  private bulletGeo = new THREE.SphereGeometry(0.28, 10, 8);
  private bulletMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  private particleBoxGeo = new THREE.BoxGeometry(0.45, 0.45, 0.45);
  private particleTetraGeo = new THREE.TetrahedronGeometry(0.42, 0);

  constructor(
    container: HTMLElement,
    onHudUpdate: (state: GameHUDState) => void,
    onContextLost: (lost: boolean) => void
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onContextLost = onContextLost;

    // 1. Software WebGL detection via GPU renderer string
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // 2. Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // WebGL context loss listeners
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    // 3. Scene, Atmospheric Sky, Fog & Studio Environment
    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x88b8e2);
    this.scene.background = skyColor;
    this.scene.fog = new THREE.FogExp2(0x88b8e2, 0.0022);

    // Atmospheric sky dome (large enough for 420m x 420m arenas)
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 4;
    this.skyCanvas.height = 128;
    this.skyTex = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;
    this.skyDomeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(850, 24, 16),
      new THREE.MeshBasicMaterial({ map: this.skyTex, side: THREE.BackSide, fog: false })
    );
    this.scene.add(this.skyDomeMesh);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremEnv = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.pmremEnv;
    pmremGenerator.dispose();

    // 4. Camera
    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(64, aspect, 0.4, 980);
    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);

    // 5. Three-Point Warm/Cool Lighting Rig + Dynamic Neon & FX PointLights
    this.hemiLight = new THREE.HemisphereLight(0xbbe0ff, 0x334155, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.6);
    this.sunLight.position.set(65, 110, 55);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    const d = 90;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x60a5fa, 0.5);
    this.rimLight.position.set(-120, 50, -110);
    this.scene.add(this.rimLight);

    this.neonBoxLight = new THREE.PointLight(0x22d3ee, 6.5, 26, 1.8);
    this.neonBoxLight.position.set(0, 3, 0);
    this.scene.add(this.neonBoxLight);

    this.fxFlashLight = new THREE.PointLight(0xff7b00, 0, 36, 1.6);
    this.scene.add(this.fxFlashLight);

    // 6. Procedural Textures & Initial 420m x 420m Arena
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.arena = buildArenaById(this.currentMap, this.textures);
    this.scene.add(this.arena.group);
    this.applyArenaAtmosphere(this.arena.atmosphere);

    // 7. Spawn 10 Karts & 24 Mystery Boxes
    this.initKarts();
    this.rebuildBoxesForArena();

    // 8. Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 9. Listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    this.emitHud();
    this.clock.start();
    this.tick();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLost(true);
  };

  private handleContextRestored = () => {
    this.onContextLost(false);
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.keysPressed.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keysPressed.delete(e.code);
  };

  public setTouchInput(throttle: number, steer: number, fire: boolean) {
    this.input.throttle = THREE.MathUtils.clamp(throttle, -1, 1);
    this.input.steer = THREE.MathUtils.clamp(steer, -1, 1);
    this.input.fire = fire;
  }

  public setNuclearUnlocked(unlocked: boolean) {
    this.nuclearUnlocked = unlocked;
  }

  private applyArenaAtmosphere(atmo: ArenaAtmosphere) {
    this.scene.background = new THREE.Color(atmo.fogColor);
    this.scene.fog = new THREE.FogExp2(atmo.fogColor, atmo.fogDensity);

    const sCtx = this.skyCanvas.getContext('2d')!;
    const skyGrad = sCtx.createLinearGradient(0, 0, 0, 128);
    skyGrad.addColorStop(0, atmo.skyTop);
    skyGrad.addColorStop(0.5, atmo.skyMid);
    skyGrad.addColorStop(1, atmo.skyHorizon);
    sCtx.fillStyle = skyGrad;
    sCtx.fillRect(0, 0, 4, 128);
    this.skyTex.needsUpdate = true;

    this.hemiLight.color.setHex(atmo.hemiSky);
    this.hemiLight.groundColor.setHex(atmo.hemiGround);
    this.hemiLight.intensity = atmo.hemiIntensity;
    this.sunLight.color.setHex(atmo.sunColor);
    this.sunLight.intensity = atmo.sunIntensity;
    this.rimLight.color.setHex(atmo.rimColor);
  }

  private disposeArenaGroupOnly(root: THREE.Object3D) {
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
        else m.material?.dispose();
      }
    });
  }

  public selectArena(mapId: MapId) {
    if (this.currentMap === mapId) {
      this.resetArenaState();
      this.emitHud();
      return;
    }

    this.currentMap = mapId;
    this.scene.remove(this.arena.group);
    this.disposeArenaGroupOnly(this.arena.group);

    this.arena = buildArenaById(mapId, this.textures);
    this.scene.add(this.arena.group);
    this.applyArenaAtmosphere(this.arena.atmosphere);

    this.rebuildBoxesForArena();
    this.resetArenaState();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.emitHud();
  }

  private getLocalPlayer(): KartEntity | undefined {
    return this.karts[this.localPlayerSlot] || this.karts[0];
  }

  public setNetworkCallbacks(
    onHostSnapshot?: (snap: NetHostSnapshot) => void,
    onGuestInputEmit?: (input: InputState) => void
  ) {
    this.onHostSnapshot = onHostSnapshot;
    this.onGuestInputEmit = onGuestInputEmit;
  }

  public setLocalPlayerName(name: string) {
    const clean = name.trim().slice(0, 14) || 'YOU';
    const k = this.getLocalPlayer();
    if (k && k.name !== clean) {
      k.name = clean;
      k.lastOverheadKey = '';
      this.refreshOverheadTag(k);
      this.emitHud();
    }
  }

  public setNetworkMode(role: NetworkRole, localSlot = 0, localName?: string) {
    this.networkRole = role;
    this.localPlayerSlot = Math.max(0, Math.min(this.karts.length - 1, localSlot));
    for (let i = 0; i < this.karts.length; i++) {
      const k = this.karts[i];
      k.isPlayer = i === this.localPlayerSlot;
      k.overheadSprite.visible = !k.isPlayer;
      k.lastOverheadKey = '';
      if (k.isPlayer && localName) {
        k.name = localName.trim().slice(0, 14) || (role === 'guest' ? `P${i + 1}` : 'YOU');
      }
      this.refreshOverheadTag(k);
    }
    if (role === 'guest') {
      this.lastAppliedFxId = 0;
    }
    this.emitHud();
  }

  public resetToSolo() {
    this.networkRole = 'solo';
    this.localPlayerSlot = 0;
    this.netFxBuffer = [];
    this.lastAppliedFxId = 0;
    for (let i = 0; i < this.karts.length; i++) {
      const k = this.karts[i];
      k.isPlayer = i === 0;
      k.isHuman = i === 0;
      k.peerId = null;
      k.name = i === 0 ? 'YOU' : k.defaultBotName;
      k.remoteInput = { throttle: 0, steer: 0, fire: false };
      k.remoteFireLatched = false;
      k.remoteNuclearUnlocked = false;
      k.lastOverheadKey = '';
    }
    this.syncActiveRosterSlots();
    this.refreshAllOverheadTags();
    if (this.phase !== 'ready') {
      this.phase = 'ready';
      this.resetArenaState();
    }
    this.emitHud();
  }

  private syncActiveRosterSlots() {
    const humanCount = this.karts.filter((k) => k.isHuman).length;
    const botsAllowed = Math.min(MAX_AI_BOTS, Math.max(0, MAX_ROOM_KARTS - humanCount));
    let botsUsed = 0;

    for (let i = 0; i < this.karts.length; i++) {
      const k = this.karts[i];
      const wasActive = k.activeSlot;
      if (k.isHuman) {
        k.activeSlot = true;
      } else if (botsUsed < botsAllowed) {
        k.activeSlot = true;
        botsUsed++;
      } else {
        k.activeSlot = false;
        k.alive = false;
        k.rig.root.visible = false;
        k.overheadSprite.visible = false;
      }

      if (k.activeSlot && !wasActive) {
        if (this.phase === 'playing' || this.phase === 'countdown') {
          this.respawnKart(k);
        } else {
          k.alive = true;
          k.hp = MAX_HP;
          k.rig.root.visible = true;
        }
      }
      if (k.activeSlot) {
        k.overheadSprite.visible = !k.isPlayer;
      }
    }
  }

  private refreshAllOverheadTags() {
    for (let i = 0; i < this.karts.length; i++) {
      this.refreshOverheadTag(this.karts[i]);
    }
  }

  public assignFriendToBotSlot(
    peerId: string,
    friendName: string,
    nuclearUnlocked: boolean
  ): number | null {
    // Idempotent check if already assigned
    const existing = this.karts.find((k) => k.peerId === peerId);
    if (existing) {
      existing.remoteNuclearUnlocked = nuclearUnlocked;
      return existing.slot;
    }

    // Prefer an inactive slot first (so 1 human + 4 bots becomes 2 humans + 4 bots = 6 total!)
    const botSlot =
      this.karts.find((k) => !k.activeSlot && !k.isHuman) ||
      this.karts.find((k) => k.slot > 0 && !k.isHuman);
    if (!botSlot) return null; // 6/6 human players in room

    const cleanName = friendName.trim().slice(0, 14) || `Friend ${botSlot.slot + 1}`;
    botSlot.isHuman = true;
    botSlot.activeSlot = true;
    botSlot.peerId = peerId;
    botSlot.name = cleanName;
    botSlot.remoteInput = { throttle: 0, steer: 0, fire: false };
    botSlot.remoteFireLatched = false;
    botSlot.remoteNuclearUnlocked = nuclearUnlocked;
    botSlot.lastOverheadKey = '';
    this.syncActiveRosterSlots();

    // Seamless mid-match spawn if match is already live
    if (this.phase === 'playing' || this.phase === 'countdown') {
      botSlot.kills = 0;
      botSlot.deaths = 0;
      botSlot.revenges = 0;
      botSlot.lastKillerName = null;
      botSlot.revengeTargetId = null;
      this.respawnKart(botSlot);
      botSlot.spawnShieldTimer = SPAWN_SHIELD_DURATION;
      this.killFeed.unshift({
        id: this.nextFeedId++,
        text: `${cleanName} joined!`,
        highlight: 'ice',
        timestamp: this.elapsedTotal,
      });
      if (this.killFeed.length > 4) this.killFeed.length = 4;
    } else {
      this.refreshOverheadTag(botSlot);
    }

    this.emitHud();
    return botSlot.slot;
  }

  public removeFriendBackfillBot(peerId: string): boolean {
    const k = this.karts.find((x) => x.peerId === peerId);
    if (!k) return false;

    const oldName = k.name;
    k.isHuman = false;
    k.peerId = null;
    k.name = k.defaultBotName;
    k.remoteInput = { throttle: 0, steer: 0, fire: false };
    k.remoteFireLatched = false;
    k.remoteNuclearUnlocked = false;
    k.lastKillerName = null;
    k.revengeTargetId = null;
    k.aiStuckTimer = 0;
    k.aiReverseTimer = 0;
    k.lastOverheadKey = '';
    this.syncActiveRosterSlots();
    this.refreshOverheadTag(k);

    if (this.phase === 'playing' || this.phase === 'countdown') {
      this.killFeed.unshift({
        id: this.nextFeedId++,
        text: `${oldName} left`,
        highlight: 'normal',
        timestamp: this.elapsedTotal,
      });
      if (this.killFeed.length > 4) this.killFeed.length = 4;
    }

    this.emitHud();
    return true;
  }

  public setFriendInput(peerId: string, input: InputState) {
    const k = this.karts.find((x) => x.peerId === peerId);
    if (!k) return;
    k.remoteInput.throttle = input.throttle;
    k.remoteInput.steer = input.steer;
    k.remoteInput.fire = input.fire;
  }

  public setFriendArmory(peerId: string, unlocked: boolean) {
    const k = this.karts.find((x) => x.peerId === peerId);
    if (k) k.remoteNuclearUnlocked = unlocked;
  }

  public getRoomSlots(): RoomSlotInfo[] {
    return this.karts
      .filter((k) => k.activeSlot)
      .map((k) => ({
        slot: k.slot,
        isHuman: k.isHuman,
        name: k.name,
        color: k.color,
      }));
  }

  private pushNetFx(
    kind: NetFxEvent['kind'],
    x: number,
    y: number,
    z: number,
    color = 0xffffff,
    slot?: number
  ) {
    if (this.networkRole !== 'host') return;
    this.netFxBuffer.push({
      id: this.nextFxId++,
      kind,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      z: Math.round(z * 100) / 100,
      color,
      slot,
    });
    if (this.netFxBuffer.length > 22) {
      this.netFxBuffer.splice(0, this.netFxBuffer.length - 22);
    }
  }

  public buildNetworkSnapshot(): NetHostSnapshot {
    return {
      t: Math.round(this.elapsedTotal * 1000),
      phase: this.phase,
      map: this.currentMap,
      countdownValue: Math.ceil(this.countdownTimer),
      timeRemaining: Math.round(this.timeRemaining * 10) / 10,
      bannerMessage: this.bannerMessage,
      karts: this.karts.map((k) => ({
        slot: k.slot,
        id: k.id,
        name: k.name,
        isHuman: k.isHuman,
        active: k.activeSlot,
        x: Math.round(k.pos.x * 100) / 100,
        y: Math.round(k.pos.y * 100) / 100,
        z: Math.round(k.pos.z * 100) / 100,
        yaw: Math.round(k.yaw * 1000) / 1000,
        speed: Math.round(k.speed * 10) / 10,
        steerAngle: Math.round(k.steerAngle * 100) / 100,
        hp: k.hp,
        alive: k.alive,
        respawnTimer: Math.round(k.respawnTimer * 10) / 10,
        spawnShieldTimer: Math.round(k.spawnShieldTimer * 10) / 10,
        frozenTimer: Math.round(k.frozenTimer * 10) / 10,
        sawShieldTimer: Math.round(k.sawShieldTimer * 10) / 10,
        weapon: k.weapon,
        ammo: k.ammo,
        kills: k.kills,
        deaths: k.deaths,
        revenges: k.revenges,
        deathReason: k.deathReason,
        lastKillerName: k.lastKillerName,
        revengeTargetId: k.revengeTargetId,
        hitFlash: k.hitFlashTimer > 0,
      })),
      boxes: this.boxes.map((b) => ({
        active: b.active,
        isSkull: b.isSkull,
      })),
      projectiles: this.projectiles.map((p) => ({
        uid: p.uid,
        type: p.type,
        x: Math.round(p.pos.x * 100) / 100,
        y: Math.round(p.pos.y * 100) / 100,
        z: Math.round(p.pos.z * 100) / 100,
        vx: Math.round(p.vel.x * 10) / 10,
        vz: Math.round(p.vel.z * 10) / 10,
        yaw: Math.round(p.mesh.rotation.y * 100) / 100,
      })),
      mines: this.mines.map((m) => ({
        uid: m.uid,
        x: Math.round(m.pos.x * 100) / 100,
        y: Math.round(m.pos.y * 100) / 100,
        z: Math.round(m.pos.z * 100) / 100,
      })),
      nukes: this.nuclearStrikes.map((n) => ({
        uid: n.uid,
        lx: Math.round(n.launchPos.x * 10) / 10,
        ly: Math.round(n.launchPos.y * 10) / 10,
        lz: Math.round(n.launchPos.z * 10) / 10,
        tx: Math.round(n.targetPos.x * 10) / 10,
        ty: Math.round(n.targetPos.y * 10) / 10,
        tz: Math.round(n.targetPos.z * 10) / 10,
        age: Math.round(n.age * 100) / 100,
        duration: n.duration,
        radius: n.radius,
      })),
      killFeed: [...this.killFeed],
      fxEvents: this.netFxBuffer.slice(-16),
    };
  }

  public applyHostSnapshot(snap: NetHostSnapshot) {
    if (this.networkRole !== 'guest') return;

    if (snap.map !== this.currentMap) {
      this.selectArena(snap.map);
    }

    const prevPhase = this.phase;
    const prevCountdown = Math.ceil(this.countdownTimer);
    this.phase = snap.phase;
    this.countdownTimer = snap.countdownValue;
    this.timeRemaining = snap.timeRemaining;
    this.killFeed = snap.killFeed;
    if (snap.bannerMessage) {
      this.bannerMessage = snap.bannerMessage;
      this.bannerTimer = 1.4;
    } else if (this.bannerTimer <= 0) {
      this.bannerMessage = null;
    }

    if (snap.phase === 'countdown' && snap.countdownValue !== prevCountdown && snap.countdownValue >= 1) {
      soundEngine.playCountdown(false);
    }
    if (prevPhase === 'countdown' && snap.phase === 'playing') {
      soundEngine.playCountdown(true);
    }
    if (prevPhase === 'playing' && snap.phase === 'ended') {
      soundEngine.playMatchEnd();
    }

    const localPlayerBefore = this.getLocalPlayer();
    const localWasAlive = localPlayerBefore ? localPlayerBefore.alive : true;

    const prevRevengeId = localPlayerBefore?.revengeTargetId ?? null;

    // 1. Update Karts target state
    for (let i = 0; i < snap.karts.length && i < this.karts.length; i++) {
      const sk = snap.karts[i];
      const k = this.karts[i];
      const nameChanged = k.name !== sk.name;
      const weaponChanged = k.weapon !== sk.weapon;
      const wasAlive = k.alive;

      k.name = sk.name;
      k.isHuman = sk.isHuman;
      k.activeSlot = sk.active ?? true;
      k.isPlayer = i === this.localPlayerSlot;
      k.overheadSprite.visible = k.activeSlot && !k.isPlayer;

      k.netTargetPos.set(sk.x, sk.y, sk.z);
      k.netTargetYaw = sk.yaw;
      if (!wasAlive && sk.alive) {
        // Snap immediately on respawn so kart doesn't slide across arena
        k.pos.set(sk.x, sk.y, sk.z);
        k.yaw = sk.yaw;
        if (k.isPlayer) soundEngine.playRespawn();
      }
      if (Math.hypot(sk.x - k.pos.x, sk.z - k.pos.z) > 28) {
        k.pos.set(sk.x, sk.y, sk.z);
        k.yaw = sk.yaw;
      }

      k.speed = sk.speed;
      k.steerAngle = sk.steerAngle;
      k.hp = sk.hp;
      k.alive = k.activeSlot && sk.alive;
      k.respawnTimer = sk.respawnTimer;
      k.spawnShieldTimer = sk.spawnShieldTimer;
      k.frozenTimer = sk.frozenTimer;
      k.sawShieldTimer = sk.sawShieldTimer;
      k.weapon = sk.weapon;
      k.ammo = sk.ammo;
      k.kills = sk.kills;
      k.deaths = sk.deaths;
      k.revenges = sk.revenges ?? 0;
      k.deathReason = sk.deathReason;
      k.lastKillerName = sk.lastKillerName ?? null;
      k.revengeTargetId = sk.revengeTargetId ?? null;
      k.hitFlashTimer = sk.hitFlash ? 0.14 : 0;

      k.rig.root.visible = k.activeSlot && sk.alive;
      k.rig.iceOverlay.visible = k.activeSlot && sk.alive && sk.frozenTimer > 0;
      k.rig.sawShieldGroup.visible = k.activeSlot && sk.alive && sk.sawShieldTimer > 0;
      k.rig.spawnShieldGroup.visible = k.activeSlot && sk.alive && sk.spawnShieldTimer > 0;
      if (weaponChanged) {
        this.updateWeaponVisualMount(k);
      }
      if (nameChanged) {
        k.lastOverheadKey = '';
      }
      this.refreshOverheadTag(k);
    }

    const localPlayerAfter = this.getLocalPlayer();
    if (localPlayerAfter && localWasAlive && !localPlayerAfter.alive && localPlayerAfter.lastKillerName) {
      this.localKillerAlertTimer = 3.0;
    }
    if ((localPlayerAfter?.revengeTargetId ?? null) !== prevRevengeId) {
      this.refreshAllOverheadTags();
    }

    // Snap camera immediately when transitioning into countdown or mid-match play
    if (prevPhase === 'ready' && (snap.phase === 'countdown' || snap.phase === 'playing')) {
      const localP = this.getLocalPlayer();
      if (localP) {
        localP.pos.copy(localP.netTargetPos);
        localP.yaw = localP.netTargetYaw;
        const fx = Math.sin(localP.yaw);
        const fz = Math.cos(localP.yaw);
        this.camCurrentPos.set(localP.pos.x - fx * 11, localP.pos.y + 5.2, localP.pos.z - fz * 11);
        this.camCurrentLook.set(localP.pos.x + fx * 5, localP.pos.y + 1.5, localP.pos.z + fz * 5);
      }
    }

    // 2. Sync Mystery Boxes
    for (let i = 0; i < snap.boxes.length && i < this.boxes.length; i++) {
      const sb = snap.boxes[i];
      const b = this.boxes[i];
      if (b.isSkull !== sb.isSkull) {
        this.rebuildBoxMesh(b, sb.isSkull);
      }
      b.active = sb.active;
      b.mesh.visible = sb.active;
    }

    // 3. Sync Projectiles by uid
    const seenProjUids = new Set<number>();
    for (const sp of snap.projectiles) {
      seenProjUids.add(sp.uid);
      let existing = this.projectiles.find((p) => p.uid === sp.uid);
      if (!existing) {
        const mesh =
          sp.type === 'ice_orb'
            ? new THREE.Mesh(this.iceOrbGeo, this.iceOrbMat)
            : sp.type === 'bullet'
            ? new THREE.Mesh(this.bulletGeo, this.bulletMat)
            : createHomingMissileMesh();
        mesh.position.set(sp.x, sp.y, sp.z);
        if (sp.type === 'missile') mesh.rotation.y = sp.yaw;
        this.scene.add(mesh);
        existing = {
          uid: sp.uid,
          type: sp.type,
          ownerId: '',
          targetId: null,
          pos: new THREE.Vector3(sp.x, sp.y, sp.z),
          vel: new THREE.Vector3(sp.vx, 0, sp.vz),
          life: 5,
          radius: 0.8,
          mesh,
        };
        this.projectiles.push(existing);
      } else {
        existing.pos.set(sp.x, sp.y, sp.z);
        existing.vel.set(sp.vx, 0, sp.vz);
        existing.mesh.position.copy(existing.pos);
        if (sp.type === 'missile') existing.mesh.rotation.y = sp.yaw;
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      if (!seenProjUids.has(this.projectiles[i].uid)) {
        this.removeProjectile(i);
      }
    }

    // 4. Sync Landmines by uid
    const seenMineUids = new Set<number>();
    for (const sm of snap.mines) {
      seenMineUids.add(sm.uid);
      let existing = this.mines.find((m) => m.uid === sm.uid);
      if (!existing) {
        const mesh = createLandmineMesh();
        mesh.position.set(sm.x, sm.y, sm.z);
        this.scene.add(mesh);
        existing = {
          uid: sm.uid,
          ownerId: '',
          pos: new THREE.Vector3(sm.x, sm.y, sm.z),
          age: 0,
          life: 45,
          mesh,
        };
        this.mines.push(existing);
      }
    }
    for (let i = this.mines.length - 1; i >= 0; i--) {
      if (!seenMineUids.has(this.mines[i].uid)) {
        this.scene.remove(this.mines[i].mesh);
        this.mines.splice(i, 1);
      }
    }

    // 5. Sync Nuclear Strikes by uid
    const seenNukeUids = new Set<number>();
    for (const sn of snap.nukes) {
      seenNukeUids.add(sn.uid);
      let existing = this.nuclearStrikes.find((n) => n.uid === sn.uid);
      if (!existing) {
        const missileGroup = createNuclearMissileMesh();
        missileGroup.position.set(sn.lx, sn.ly, sn.lz);
        this.scene.add(missileGroup);
        const dangerGroup = createNuclearDangerZoneMesh(sn.radius);
        dangerGroup.position.set(sn.tx, sn.ty, sn.tz);
        this.scene.add(dangerGroup);
        existing = {
          uid: sn.uid,
          ownerId: '',
          launchPos: new THREE.Vector3(sn.lx, sn.ly, sn.lz),
          targetPos: new THREE.Vector3(sn.tx, sn.ty, sn.tz),
          age: sn.age,
          duration: sn.duration,
          radius: sn.radius,
          missileGroup,
          dangerGroup,
        };
        this.nuclearStrikes.push(existing);
        soundEngine.playNukeLaunch();
        this.cameraShake = Math.max(this.cameraShake, 0.35);
      } else {
        existing.age = sn.age;
      }
    }
    for (let i = this.nuclearStrikes.length - 1; i >= 0; i--) {
      if (!seenNukeUids.has(this.nuclearStrikes[i].uid)) {
        const ns = this.nuclearStrikes[i];
        this.scene.remove(ns.missileGroup);
        this.scene.remove(ns.dangerGroup);
        this.disposeObject3D(ns.missileGroup);
        this.disposeObject3D(ns.dangerGroup);
        this.nuclearStrikes.splice(i, 1);
      }
    }

    // 6. Idempotent FX & Sound Events
    const localP = this.getLocalPlayer();
    for (const fx of snap.fxEvents) {
      if (fx.id <= this.lastAppliedFxId) continue;
      this.lastAppliedFxId = fx.id;

      const near = !localP || Math.hypot(fx.x - localP.pos.x, fx.z - localP.pos.z) < 75;
      const isMe = fx.slot !== undefined && fx.slot === this.localPlayerSlot;

      if (fx.kind === 'fire') {
        this.spawnFireExplosion(fx.x, fx.y, fx.z, 22);
        if (near) soundEngine.playExplosion();
        if (isMe) this.cameraShake = Math.max(this.cameraShake, 0.65);
      } else if (fx.kind === 'ice_shatter') {
        this.spawnIceShatterBurst(new THREE.Vector3(fx.x, fx.y, fx.z), `#${fx.color.toString(16).padStart(6, '0')}`);
        if (near) soundEngine.playIceShatter();
        if (isMe) this.cameraShake = Math.max(this.cameraShake, 0.6);
      } else if (fx.kind === 'ice_melt') {
        this.spawnMeltParticles(new THREE.Vector3(fx.x, fx.y, fx.z));
        if (isMe) soundEngine.playIceMelt();
      } else if (fx.kind === 'box_burst') {
        this.spawnBoxBurst({ x: fx.x, y: fx.y, z: fx.z }, fx.color);
        if (isMe) soundEngine.playPickup();
      } else if (fx.kind === 'pickup') {
        this.spawnBoxBurst({ x: fx.x, y: fx.y, z: fx.z }, fx.color);
        if (isMe) soundEngine.playPickup();
      } else if (fx.kind === 'skeleton') {
        this.spawnFireExplosion(fx.x, fx.y + 0.8, fx.z, 26);
        const skelGroup = createSkeletonPopupMesh();
        skelGroup.position.set(fx.x, fx.y + 0.6, fx.z);
        this.scene.add(skelGroup);
        this.skeletons.push({ group: skelGroup, age: 0, duration: 1.6 });
        if (near || isMe) soundEngine.playSkeletonBurn();
        if (isMe) this.cameraShake = 0.9;
      } else if (fx.kind === 'nuke_impact') {
        this.fxFlashLight.color.setHex(0xff9500);
        this.fxFlashLight.position.set(fx.x, 12, fx.z);
        this.fxFlashIntensity = 58;
        this.cameraShake = 1.65;
        soundEngine.playNukeImpact();
        const nukePalette = [0xff4500, 0xfacc15, 0xff8c00, 0xfef08a, 0x334155];
        for (let idx = 0; idx < 48; idx++) {
          const angle = (idx / 48) * Math.PI * 2;
          const isPillar = idx % 3 === 0;
          this.spawnSingleParticle(
            fx.x + Math.cos(angle) * (isPillar ? 2.5 : 4.5),
            1.2,
            fx.z + Math.sin(angle) * (isPillar ? 2.5 : 4.5),
            Math.cos(angle) * (isPillar ? 6 : 22),
            isPillar ? 24 : 8,
            Math.sin(angle) * (isPillar ? 6 : 22),
            nukePalette[idx % nukePalette.length],
            2.2,
            0.2,
            1.2,
            9
          );
        }
      } else if (fx.kind === 'saw_slice') {
        this.spawnBoxBurst({ x: fx.x, y: fx.y, z: fx.z }, 0x22d3ee);
        if (near || isMe) soundEngine.playSawSlice();
      } else if (fx.kind === 'ice_freeze') {
        this.spawnBoxBurst({ x: fx.x, y: fx.y + 1, z: fx.z }, 0x7dd3fc);
        if (near || isMe) soundEngine.playIceFreeze();
      } else if (fx.kind === 'rapid_hit') {
        this.spawnBoxBurst({ x: fx.x, y: fx.y + 1, z: fx.z }, 0xfbbf24);
        if (isMe) soundEngine.playRapidHit();
      }
    }

    this.emitHud();
  }

  public startMatch() {
    soundEngine.unlock();
    this.resetArenaState();
    this.phase = 'countdown';
    this.countdownTimer = 3.0;
    this.lastCountdownInt = 4;
    this.timeRemaining = MATCH_DURATION;
    this.killFeed = [];
    this.netFxBuffer = [];
    this.bannerMessage = null;
    this.bannerTimer = 0;

    // Snap camera behind local player kart
    const player = this.getLocalPlayer();
    if (player) {
      const fx = Math.sin(player.yaw);
      const fz = Math.cos(player.yaw);
      this.camCurrentPos.set(player.pos.x - fx * 11, player.pos.y + 5.2, player.pos.z - fz * 11);
      this.camCurrentLook.set(player.pos.x + fx * 5, player.pos.y + 1.5, player.pos.z + fz * 5);
    }
    this.emitHud();
  }

  private resetArenaState() {
    // Clear active projectiles, mines, particles, skeletons, ash
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
    for (const m of this.mines) this.scene.remove(m.mesh);
    this.mines = [];
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.particles = [];
    for (const sk of this.skeletons) this.scene.remove(sk.group);
    this.skeletons = [];
    for (const ns of this.nuclearStrikes) {
      this.scene.remove(ns.missileGroup);
      this.scene.remove(ns.dangerGroup);
      this.disposeObject3D(ns.missileGroup);
      this.disposeObject3D(ns.dangerGroup);
    }
    this.nuclearStrikes = [];
    for (const a of this.ashMarks) this.scene.remove(a.mesh);
    this.ashMarks = [];

    // Reset active karts (4 AI bots solo; up to 6 max when friends join)
    this.syncActiveRosterSlots();
    for (let i = 0; i < this.karts.length; i++) {
      const k = this.karts[i];
      const sp = this.arena.kartSpawns[i];
      k.pos.set(sp.x, sp.y, sp.z);
      k.vel.set(0, 0, 0);
      k.yaw = sp.yaw;
      k.speed = 0;
      k.steerAngle = 0;
      k.hp = MAX_HP;
      k.alive = k.activeSlot;
      k.respawnTimer = 0;
      k.spawnShieldTimer = 0;
      k.frozenTimer = 0;
      k.frozenBy = null;
      k.sawShieldTimer = 0;
      k.weapon = null;
      k.ammo = 0;
      k.fireCooldown = 0;
      k.rapidBurstActive = false;
      k.rapidBarrelIdx = 0;
      k.stickyLockId = null;
      k.stickyLockTimer = 0;
      k.kills = 0;
      k.deaths = 0;
      k.revenges = 0;
      k.deathReason = '';
      k.lastKillerName = null;
      k.revengeTargetId = null;
      k.hitFlashTimer = 0;
      this.localKillerAlertTimer = 0;
      k.rig.root.visible = k.activeSlot;
      k.rig.iceOverlay.visible = false;
      k.rig.sawShieldGroup.visible = false;
      k.rig.spawnShieldGroup.visible = false;
      k.overheadSprite.visible = k.activeSlot && !k.isPlayer;
      k.lastOverheadKey = '';
      this.updateWeaponVisualMount(k);
      this.syncKartVisual(k, 0.016);
      this.refreshOverheadTag(k);
    }

    // Reset all Mystery Boxes (guarantee 4 Skull Trap Boxes across the 24 spawns)
    const skullIndices = new Set<number>();
    const targetSkulls = Math.min(4, this.boxes.length);
    while (skullIndices.size < targetSkulls) {
      skullIndices.add(Math.floor(Math.random() * this.boxes.length));
    }
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      const shouldBeSkull = skullIndices.has(i);
      if (b.isSkull !== shouldBeSkull) {
        this.rebuildBoxMesh(b, shouldBeSkull);
      }
      b.active = true;
      b.respawnTimer = 0;
      b.mesh.visible = true;
    }
  }

  private initKarts() {
    for (let i = 0; i < RACER_ROSTER.length; i++) {
      const meta = RACER_ROSTER[i];
      const sp = this.arena.kartSpawns[i];
      const isPlayer = i === 0;
      const activeSlot = i <= MAX_AI_BOTS; // 1 player + 4 AI bots active initially (5th slot inactive until 2nd real player joins -> max 6)
      const rig = createKartRig(
        meta.primary,
        meta.accent,
        isPlayer,
        this.textures.contactShadow,
        this.isSoftwareGl
      );
      rig.root.position.set(sp.x, sp.y, sp.z);
      rig.root.rotation.y = sp.yaw;
      rig.root.visible = activeSlot;
      this.scene.add(rig.root);

      const canvas = document.createElement('canvas');
      canvas.width = 384;
      canvas.height = 112;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const spriteMat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.set(0, 3.25, 0);
      sprite.scale.set(5.4, 1.58, 1);
      sprite.renderOrder = 12;
      // Hide player's own overhead tag & inactive slots
      if (isPlayer || !activeSlot) sprite.visible = false;
      rig.root.add(sprite);

      const kart: KartEntity = {
        slot: i,
        id: meta.id,
        name: meta.name,
        defaultBotName: meta.name,
        color: meta.primary,
        isPlayer,
        isHuman: isPlayer,
        activeSlot,
        peerId: null,
        remoteInput: { throttle: 0, steer: 0, fire: false },
        remoteFireLatched: false,
        remoteNuclearUnlocked: false,
        netTargetPos: new THREE.Vector3(sp.x, sp.y, sp.z),
        netTargetYaw: sp.yaw,
        rig,
        pos: new THREE.Vector3(sp.x, sp.y, sp.z),
        vel: new THREE.Vector3(),
        yaw: sp.yaw,
        speed: 0,
        steerAngle: 0,
        hp: MAX_HP,
        alive: activeSlot,
        respawnTimer: 0,
        spawnShieldTimer: 0,
        frozenTimer: 0,
        frozenBy: null,
        sawShieldTimer: 0,
        weapon: null,
        ammo: 0,
        fireCooldown: 0,
        rapidBurstActive: false,
        rapidBarrelIdx: 0,
        stickyLockId: null,
        stickyLockTimer: 0,
        kills: 0,
        deaths: 0,
        revenges: 0,
        deathReason: '',
        lastKillerName: null,
        revengeTargetId: null,
        hitFlashTimer: 0,
        overheadSprite: sprite,
        overheadCanvas: canvas,
        overheadTex: tex,
        lastOverheadKey: '',
        aiSteerSmooth: 0,
        aiThrottleSmooth: 1,
        aiFireDelay: 0.4 + Math.random() * 0.6,
        aiStuckTimer: 0,
        aiReverseTimer: 0,
        aiTurnDir: Math.random() < 0.5 ? -1 : 1,
        aiSkullCaution: Math.random() < 0.65,
      };
      this.refreshOverheadTag(kart);
      this.karts.push(kart);
    }
  }

  private refreshOverheadTag(k: KartEntity) {
    if (k.isPlayer || !k.activeSlot) return;
    const localPlayer = this.getLocalPlayer();
    const isRevenge = Boolean(localPlayer && localPlayer.revengeTargetId === k.id);
    const key = `${k.name}|${k.hp}|${k.frozenTimer > 0 ? Math.ceil(k.frozenTimer) : 0}|${isRevenge ? 1 : 0}`;
    if (key === k.lastOverheadKey) return;
    k.lastOverheadKey = key;

    const ctx = k.overheadCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 384, 112);

    if (k.frozenTimer > 0) {
      ctx.fillStyle = 'rgba(8, 51, 68, 0.92)';
      ctx.beginPath();
      ctx.roundRect(24, 8, 336, 48, 12);
      ctx.fill();
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.font = 'bold 25px "Oxanium", sans-serif';
      ctx.fillStyle = '#67e8f9';
      ctx.textAlign = 'center';
      ctx.fillText(`FROZEN ${k.frozenTimer.toFixed(1)}s - RAM!`, 192, 41);
    } else if (isRevenge) {
      ctx.fillStyle = 'rgba(127, 29, 29, 0.92)';
      ctx.beginPath();
      ctx.roundRect(20, 6, 344, 52, 12);
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.font = 'bold 27px "Oxanium", sans-serif';
      ctx.fillStyle = '#fde047';
      ctx.textAlign = 'center';
      ctx.fillText(`REVENGE · ${k.name}`, 192, 42);
    } else {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
      ctx.beginPath();
      ctx.roundRect(42, 8, 300, 48, 12);
      ctx.fill();
      ctx.strokeStyle = k.color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(k.name, 192, 42);
    }

    // 3 HP pips
    const pipW = 54;
    const gap = 10;
    const totalW = pipW * 3 + gap * 2;
    const startX = (384 - totalW) / 2;
    for (let i = 0; i < MAX_HP; i++) {
      ctx.fillStyle = i < k.hp ? (k.hp === 1 ? '#ef4444' : '#22c55e') : 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath();
      ctx.roundRect(startX + i * (pipW + gap), 66, pipW, 18, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    k.overheadTex.needsUpdate = true;
  }

  private rebuildBoxesForArena() {
    for (const old of this.boxes) {
      this.scene.remove(old.mesh);
      this.disposeObject3D(old.mesh);
    }
    this.boxes = [];
    for (let i = 0; i < this.arena.boxSpawns.length; i++) {
      const sp = this.arena.boxSpawns[i];
      const isSkull = i === 3 || i === 9 || i === 15 || i === 21;
      const mesh = createMysteryBoxMesh(
        this.textures.mysteryQuestion,
        this.textures.mysterySkull,
        isSkull
      );
      mesh.position.set(sp.x, sp.y, sp.z);
      this.scene.add(mesh);
      this.boxes.push({
        spawn: sp,
        active: true,
        isSkull,
        respawnTimer: 0,
        mesh,
        phaseOffset: i * 0.7,
      });
    }
  }

  private rebuildBoxMesh(box: MysteryBoxEntity, isSkull: boolean) {
    this.scene.remove(box.mesh);
    box.mesh.traverse((child) => {
      if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
        else m.material?.dispose();
      }
    });
    box.isSkull = isSkull;
    box.mesh = createMysteryBoxMesh(
      this.textures.mysteryQuestion,
      this.textures.mysterySkull,
      isSkull
    );
    box.mesh.position.set(box.spawn.x, box.spawn.y, box.spawn.z);
    this.scene.add(box.mesh);
  }

  private updateWeaponVisualMount(k: KartEntity) {
    while (k.rig.weaponMount.children.length > 0) {
      const child = k.rig.weaponMount.children[0];
      k.rig.weaponMount.remove(child);
    }
    if (!k.weapon) return;

    if (k.weapon === 'ice_orb') {
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 10, 10),
        this.iceOrbMat
      );
      k.rig.weaponMount.add(orb);
    } else if (k.weapon === 'rapid_gun') {
      // 3-Barrel Tri-Gatling Cluster
      const gunMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.88,
        roughness: 0.2,
      });
      const collarMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.5,
        metalness: 0.65,
        roughness: 0.3,
      });
      const barrelOffsets = [
        [-0.17, 0.0],
        [0.0, 0.16],
        [0.17, 0.0],
      ];
      for (const [bx, by] of barrelOffsets) {
        const barrel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.055, 0.065, 0.82, 8),
          gunMat
        );
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(bx, by, 0.05);
        k.rig.weaponMount.add(barrel);
      }
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 0.18, 12),
        collarMat
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.05, 0.12);
      k.rig.weaponMount.add(collar);
    } else if (k.weapon === 'landmine') {
      const mini = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.3, 0.14, 10),
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xef4444,
          emissiveIntensity: 0.9,
        })
      );
      mini.position.set(0, -0.1, -2.75);
      k.rig.weaponMount.add(mini);
    } else if (k.weapon === 'homing_missile') {
      // Twin-Tube Homing Missile Launcher Pod
      const tubeMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.78,
        roughness: 0.28,
      });
      for (const tx of [-0.22, 0.22]) {
        const tube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.75, 10),
          tubeMat
        );
        tube.rotation.x = Math.PI / 2;
        tube.position.set(tx, 0.08, 0.02);
        k.rig.weaponMount.add(tube);

        const miniMissile = createHomingMissileMesh();
        miniMissile.scale.setScalar(0.32);
        miniMissile.position.set(tx, 0.08, 0.18);
        k.rig.weaponMount.add(miniMissile);
      }
    } else if (k.weapon === 'saw_shield') {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.08, 12),
        new THREE.MeshStandardMaterial({
          color: 0x22d3ee,
          emissive: 0x06b6d4,
          emissiveIntensity: 1.2,
          metalness: 0.85,
          roughness: 0.2,
        })
      );
      disc.position.set(0, 0.12, -0.15);
      k.rig.weaponMount.add(disc);
    } else if (k.weapon === 'nuclear_missile') {
      const miniNuke = createNuclearMissileMesh();
      miniNuke.scale.setScalar(0.32);
      miniNuke.rotation.x = Math.PI * 0.42;
      miniNuke.position.set(0, 0.12, -0.05);
      k.rig.weaponMount.add(miniNuke);
    }
  }

  private disposeObject3D(root: THREE.Object3D) {
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
        else m.material?.dispose();
      }
    });
  }

  private tick = () => {
    if (this.disposed) return;
    const rawDelta = this.clock.getDelta();
    const dt = Math.min(rawDelta, 0.05);
    this.elapsedTotal += dt;

    this.updateSceneAmbience(dt);

    if (this.networkRole === 'guest') {
      // Guest streams local inputs to Host and interpolates Host state
      if (this.phase === 'ready') {
        const orbitA = this.elapsedTotal * 0.16;
        this.camera.position.set(Math.cos(orbitA) * 155, 54, Math.sin(orbitA) * 155);
        this.camera.lookAt(0, 4, 0);
        this.sunLight.target.position.set(0, 0, 0);
        this.sunLight.position.set(65, 110, 55);
        soundEngine.updateEngineHum(0, false);
      } else if (this.phase === 'countdown' || this.phase === 'playing') {
        if (this.phase === 'playing' && this.onGuestInputEmit) {
          const kbThrottle =
            (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp') ? 1 : 0) -
            (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown') ? 1 : 0);
          const kbSteer =
            (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft') ? 1 : 0) -
            (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight') ? 1 : 0);
          const kbFire = this.keysPressed.has('Space');
          this.onGuestInputEmit({
            throttle: Math.abs(kbThrottle) > 0.05 ? kbThrottle : this.input.throttle,
            steer: Math.abs(kbSteer) > 0.05 ? kbSteer : this.input.steer,
            fire: kbFire || this.input.fire,
          });
        }
        this.stepGuestInterpolation(dt);
        this.updateCamera(dt);
        this.updateSunTracking();
      } else if (this.phase === 'ended') {
        const orbitA = this.elapsedTotal * 0.12;
        this.camera.position.set(Math.cos(orbitA) * 145, 56, Math.sin(orbitA) * 145);
        this.camera.lookAt(0, 4, 0);
        this.sunLight.target.position.set(0, 0, 0);
        this.sunLight.position.set(65, 110, 55);
        this.updateParticles(dt);
        this.updateSkeletons(dt);
        soundEngine.updateEngineHum(0, false);
      }
    } else {
      // Solo or Authoritative Host Loop
      if (this.phase === 'ready') {
        const orbitA = this.elapsedTotal * 0.16;
        this.camera.position.set(Math.cos(orbitA) * 155, 54, Math.sin(orbitA) * 155);
        this.camera.lookAt(0, 4, 0);
        this.sunLight.target.position.set(0, 0, 0);
        this.sunLight.position.set(65, 110, 55);
        soundEngine.updateEngineHum(0, false);
      } else if (this.phase === 'countdown') {
        this.countdownTimer -= dt;
        const curInt = Math.ceil(this.countdownTimer);
        if (curInt !== this.lastCountdownInt && curInt >= 1) {
          this.lastCountdownInt = curInt;
          soundEngine.playCountdown(false);
        }
        if (this.countdownTimer <= 0) {
          this.phase = 'playing';
          soundEngine.playCountdown(true);
          this.showBanner('BATTLE!', 1.2);
        }
        this.updateCamera(dt);
        this.updateSunTracking();
      } else if (this.phase === 'playing') {
        this.timeRemaining = Math.max(0, this.timeRemaining - dt);
        if (this.timeRemaining <= 0) {
          this.phase = 'ended';
          soundEngine.updateEngineHum(0, false);
          soundEngine.playMatchEnd();
          this.emitHud();
        } else {
          this.stepSimulation(dt);
          this.updateCamera(dt);
          this.updateSunTracking();
        }
      } else if (this.phase === 'ended') {
        const orbitA = this.elapsedTotal * 0.12;
        this.camera.position.set(Math.cos(orbitA) * 145, 56, Math.sin(orbitA) * 145);
        this.camera.lookAt(0, 4, 0);
        this.sunLight.target.position.set(0, 0, 0);
        this.sunLight.position.set(65, 110, 55);
        this.updateParticles(dt);
        this.updateSkeletons(dt);
        soundEngine.updateEngineHum(0, false);
      }

      if (this.networkRole === 'host' && this.onHostSnapshot) {
        this.hostSnapshotTimer += dt;
        if (this.hostSnapshotTimer >= 0.05) {
          this.hostSnapshotTimer = 0;
          this.onHostSnapshot(this.buildNetworkSnapshot());
        }
      }
    }

    if (this.localKillerAlertTimer > 0) {
      this.localKillerAlertTimer = Math.max(0, this.localKillerAlertTimer - dt);
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerMessage = null;
    }

    this.renderer.render(this.scene, this.camera);

    this.hudThrottleTimer += dt;
    if (this.hudThrottleTimer >= 0.08) {
      this.hudThrottleTimer = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private stepGuestInterpolation(dt: number) {
    for (let i = 0; i < this.karts.length; i++) {
      const k = this.karts[i];
      if (!k.activeSlot || !k.alive) continue;
      k.pos.x = THREE.MathUtils.damp(k.pos.x, k.netTargetPos.x, 18, dt);
      k.pos.y = THREE.MathUtils.damp(k.pos.y, k.netTargetPos.y, 18, dt);
      k.pos.z = THREE.MathUtils.damp(k.pos.z, k.netTargetPos.z, 18, dt);
      let diff = k.netTargetYaw - k.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      k.yaw += diff * Math.min(1, dt * 16);

      k.rig.paintMaterials[0].emissive.setHex(k.hitFlashTimer > 0 ? 0xff2222 : 0x000000);
      k.rig.paintMaterials[0].emissiveIntensity = k.hitFlashTimer > 0 ? 0.85 : 0;

      if (k.spawnShieldTimer > 0) {
        k.spawnShieldTimer = Math.max(0, k.spawnShieldTimer - dt);
        if (k.spawnShieldTimer <= 0) this.refreshOverheadTag(k);
      }
      if (k.sawShieldTimer > 0) {
        k.rig.sawShieldGroup.rotation.y += dt * 5.8;
        for (let bIdx = 0; bIdx < 3; bIdx++) {
          const blade = k.rig.sawShieldGroup.getObjectByName(`sawBlade_${bIdx}`);
          if (blade) blade.rotation.y += dt * 16;
        }
      }
      this.syncKartVisual(k, dt);
    }

    const localP = this.getLocalPlayer();
    if (localP) {
      soundEngine.updateEngineHum(localP.speed / 46, localP.alive && localP.frozenTimer <= 0);
    }

    // Visually advance projectiles & trails between snapshots
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      p.pos.x += p.vel.x * dt;
      p.pos.z += p.vel.z * dt;
      p.mesh.position.copy(p.pos);
      if (p.type === 'ice_orb' && Math.random() < 0.5) {
        this.spawnSingleParticle(p.pos.x, p.pos.y, p.pos.z, 0, 1.2, 0, 0x7dd3fc, 0.3, 0.02, 0.3, 0);
      } else if (p.type === 'missile') {
        this.spawnSingleParticle(p.pos.x, p.pos.y, p.pos.z, 0, 1.4, 0, Math.random() < 0.35 ? 0xf97316 : 0xe2e8f0, 0.5, 0.08, 0.38, -1.5);
      }
    }

    // Blink mines
    for (let i = 0; i < this.mines.length; i++) {
      const m = this.mines[i];
      const dome = m.mesh.getObjectByName('mineLight') as THREE.Mesh | undefined;
      const ring = m.mesh.getObjectByName('mineRing') as THREE.Mesh | undefined;
      const blink = Math.sin(this.elapsedTotal * 14) > 0;
      if (dome) (dome.material as THREE.MeshStandardMaterial).emissiveIntensity = blink ? 2.4 : 0.25;
      if (ring) (ring.material as THREE.MeshBasicMaterial).opacity = blink ? 0.75 : 0.2;
    }

    // Animate nuclear strikes visually
    for (let i = 0; i < this.nuclearStrikes.length; i++) {
      const s = this.nuclearStrikes[i];
      s.age = Math.min(s.duration, s.age + dt);
      const t = Math.min(1, s.age / s.duration);
      const fill = s.dangerGroup.getObjectByName('nukeFill') as THREE.Mesh | undefined;
      const outerRing = s.dangerGroup.getObjectByName('nukeOuterRing') as THREE.Mesh | undefined;
      const innerRing = s.dangerGroup.getObjectByName('nukeInnerRing') as THREE.Mesh | undefined;
      const pulse = 0.5 + 0.5 * Math.sin(s.age * 16);
      if (fill) (fill.material as THREE.MeshBasicMaterial).opacity = 0.1 + pulse * 0.16;
      if (outerRing) (outerRing.material as THREE.MeshBasicMaterial).opacity = 0.55 + pulse * 0.45;
      if (innerRing) {
        const shrink = Math.max(0.04, 1 - t);
        innerRing.scale.set(shrink, shrink, 1);
      }
      const apexY = 66;
      if (t < 0.42) {
        const upT = t / 0.42;
        const easeOut = 1 - (1 - upT) * (1 - upT);
        s.missileGroup.position.set(
          THREE.MathUtils.lerp(s.launchPos.x, s.targetPos.x, upT),
          THREE.MathUtils.lerp(s.launchPos.y, apexY, easeOut),
          THREE.MathUtils.lerp(s.launchPos.z, s.targetPos.z, upT)
        );
        s.missileGroup.rotation.set(0, s.age * 4, 0);
      } else {
        const downT = (t - 0.42) / 0.58;
        const easeIn = downT * downT;
        s.missileGroup.position.set(
          s.targetPos.x,
          THREE.MathUtils.lerp(apexY, s.targetPos.y + 0.5, easeIn),
          s.targetPos.z
        );
        s.missileGroup.rotation.set(Math.PI, s.age * 5, 0);
      }
    }

    this.updateParticles(dt);
    this.updateSkeletons(dt);
  }

  private updateSunTracking() {
    const player = this.getLocalPlayer();
    if (!player) return;
    this.sunLight.target.position.set(player.pos.x, 0, player.pos.z);
    this.sunLight.position.set(player.pos.x + 65, 110, player.pos.z + 55);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateSceneAmbience(dt: number) {
    // Animate castle torch flames & banners subtly
    for (let i = 0; i < this.arena.torchFlames.length; i++) {
      const f = this.arena.torchFlames[i];
      const s = 0.9 + Math.sin(this.elapsedTotal * 12 + i * 2.1) * 0.22;
      f.scale.set(1, s, 1);
    }
    for (let i = 0; i < this.arena.bannerMeshes.length; i++) {
      const b = this.arena.bannerMeshes[i];
      b.rotation.x = Math.sin(this.elapsedTotal * 2.5 + i) * 0.08;
    }

    // Rotate & bob active Mystery & Skull boxes + track nearest cyan glow light
    const player = this.getLocalPlayer();
    let nearestBoxDistSq = Infinity;
    let nearestBox: MysteryBoxEntity | null = null;
    for (let i = 0; i < this.boxes.length; i++) {
      const box = this.boxes[i];
      if (!box.active) continue;
      const t = this.elapsedTotal + box.phaseOffset;
      const core = box.mesh.getObjectByName('boxCore');
      const cage = box.mesh.getObjectByName('boxCage');
      const bobY = 1.35 + Math.sin(t * 2.8) * 0.22;
      if (core) {
        core.position.y = bobY;
        core.rotation.y += dt * 1.45;
        core.rotation.x = Math.sin(t * 1.5) * 0.14;
      }
      if (cage) {
        cage.position.y = bobY;
        cage.rotation.y -= dt * 1.1;
        cage.rotation.z = Math.cos(t * 1.3) * 0.18;
      }
      if (player) {
        const dx = box.spawn.x - player.pos.x;
        const dz = box.spawn.z - player.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < nearestBoxDistSq) {
          nearestBoxDistSq = dSq;
          nearestBox = box;
        }
      }
      // Occasional cyan neon sparkle rising from active Mystery Box
      if (Math.random() < 0.04) {
        this.spawnSingleParticle(
          box.spawn.x + (Math.random() - 0.5) * 1.4,
          box.spawn.y + 0.5,
          box.spawn.z + (Math.random() - 0.5) * 1.4,
          0,
          2.2 + Math.random() * 1.4,
          0,
          0x67f3ff,
          0.26,
          0.02,
          0.65,
          -1.5
        );
      }
    }

    if (nearestBox) {
      this.neonBoxLight.position.set(
        nearestBox.spawn.x,
        nearestBox.spawn.y + 1.8,
        nearestBox.spawn.z
      );
      this.neonBoxLight.intensity = 6.5 + Math.sin(this.elapsedTotal * 5) * 1.5;
    } else {
      this.neonBoxLight.intensity = 0;
    }

    if (this.fxFlashIntensity > 0.05) {
      this.fxFlashIntensity = THREE.MathUtils.damp(this.fxFlashIntensity, 0, 8, dt);
      this.fxFlashLight.intensity = this.fxFlashIntensity;
    } else {
      this.fxFlashLight.intensity = 0;
    }
  }

  private stepSimulation(dt: number) {
    // 1. Update Boxes (5-second respawn after pickup)
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (!b.active) {
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          const activeSkulls = this.boxes.filter((x) => x.active && x.isSkull).length;
          const makeSkull = activeSkulls < 3 ? Math.random() < 0.22 : activeSkulls < 4 ? Math.random() < 0.1 : false;
          if (b.isSkull !== makeSkull) {
            this.rebuildBoxMesh(b, makeSkull);
          }
          b.active = true;
          b.mesh.visible = true;
        }
      }
    }

    // 2. Player Keyboard + Touch merged input
    const kbThrottle =
      (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp') ? 1 : 0) -
      (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown') ? 1 : 0);
    const kbSteer =
      (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft') ? 1 : 0) -
      (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight') ? 1 : 0);
    const kbFire = this.keysPressed.has('Space');

    const pThrottle = Math.abs(kbThrottle) > 0.05 ? kbThrottle : this.input.throttle;
    const pSteer = Math.abs(kbSteer) > 0.05 ? kbSteer : this.input.steer;
    const pFire = kbFire || this.input.fire;

    // 3. Step active Karts
    for (let i = 0; i < this.karts.length; i++) {
      const k = this.karts[i];
      if (!k.activeSlot) continue;
      if (!k.alive) {
        k.respawnTimer -= dt;
        if (k.respawnTimer <= 0) {
          this.respawnKart(k);
        }
        continue;
      }

      if (k.spawnShieldTimer > 0) {
        k.spawnShieldTimer = Math.max(0, k.spawnShieldTimer - dt);
        if (k.spawnShieldTimer <= 0) {
          this.refreshOverheadTag(k);
        }
      }
      if (k.fireCooldown > 0) k.fireCooldown = Math.max(0, k.fireCooldown - dt);
      if (k.hitFlashTimer > 0) {
        k.hitFlashTimer = Math.max(0, k.hitFlashTimer - dt);
        k.rig.paintMaterials[0].emissive.setHex(k.hitFlashTimer > 0 ? 0xff2222 : 0x000000);
        k.rig.paintMaterials[0].emissiveIntensity = k.hitFlashTimer > 0 ? 0.85 : 0;
      }

      // Freeze countdown (5 seconds; melts safely if untouched!)
      if (k.frozenTimer > 0) {
        k.frozenTimer -= dt;
        if (k.frozenTimer <= 0) {
          k.frozenTimer = 0;
          k.frozenBy = null;
          k.rig.iceOverlay.visible = false;
          this.spawnMeltParticles(k.pos);
          this.pushNetFx('ice_melt', k.pos.x, k.pos.y, k.pos.z, 0xbae6fd, k.slot);
          if (k.isPlayer) {
            soundEngine.playIceMelt();
          }
        }
        this.refreshOverheadTag(k);
      }

      // Active Spinning Saw-Blade Shield (Chakri) - 8 seconds!
      if (k.sawShieldTimer > 0) {
        k.sawShieldTimer = Math.max(0, k.sawShieldTimer - dt);
        k.rig.sawShieldGroup.visible = k.sawShieldTimer > 0;
        if (k.sawShieldTimer > 0) {
          k.rig.sawShieldGroup.rotation.y += dt * 5.8;
          for (let bIdx = 0; bIdx < 3; bIdx++) {
            const blade = k.rig.sawShieldGroup.getObjectByName(`sawBlade_${bIdx}`);
            if (blade) blade.rotation.y += dt * 16;
          }
          // Slice nearby enemy karts!
          for (let eIdx = 0; eIdx < this.karts.length; eIdx++) {
            const enemy = this.karts[eIdx];
            if (!enemy.activeSlot || !enemy.alive || enemy.id === k.id || enemy.spawnShieldTimer > 0) continue;
            const dx = enemy.pos.x - k.pos.x;
            const dz = enemy.pos.z - k.pos.z;
            const dy = Math.abs(enemy.pos.y - k.pos.y);
            if (dx * dx + dz * dz < 3.45 * 3.45 && dy < 2.2) {
              this.spawnFireExplosion(enemy.pos.x, enemy.pos.y + 0.8, enemy.pos.z, 18);
              this.spawnBoxBurst({ x: enemy.pos.x, y: enemy.pos.y + 0.6, z: enemy.pos.z }, 0x22d3ee);
              this.pushNetFx('fire', enemy.pos.x, enemy.pos.y + 0.8, enemy.pos.z, 0x22d3ee, enemy.slot);
              if (k.isPlayer || enemy.isPlayer || enemy.pos.distanceTo(this.getLocalPlayer()?.pos || k.pos) < 55) {
                soundEngine.playSawSlice();
                if (k.isPlayer || enemy.isPlayer) this.cameraShake = 0.55;
              }
              this.eliminateKart(
                enemy,
                k,
                `Sliced by ${k.name}'s Saw-Blade Shield!`,
                `${k.name} sliced ${enemy.name} with Chakri!`,
                'normal'
              );
            }
          }
        }
      }

      if (k.stickyLockTimer > 0) {
        k.stickyLockTimer = Math.max(0, k.stickyLockTimer - dt);
        if (k.stickyLockTimer <= 0) k.stickyLockId = null;
      }

      // Determine controls (Local Player vs Remote Friend vs Smart AI Bot)
      let throttle = 0;
      let steer = 0;
      let wantFire = false;

      if (k.frozenTimer > 0) {
        // Frozen karts cannot drive or fire; friction slows them down
        throttle = 0;
        steer = 0;
        wantFire = false;
      } else if (k.isPlayer) {
        throttle = pThrottle;
        steer = pSteer;
        wantFire = pFire && !this.fireWasDown;
        this.fireWasDown = pFire;
      } else if (k.isHuman) {
        throttle = k.remoteInput.throttle;
        steer = k.remoteInput.steer;
        wantFire = k.remoteInput.fire && !k.remoteFireLatched;
        k.remoteFireLatched = k.remoteInput.fire;
      } else {
        const aiOut = this.computeSmartAI(k, dt);
        throttle = aiOut.throttle;
        steer = aiOut.steer;
        wantFire = aiOut.fire;
      }

      this.stepKartPhysics(k, throttle, steer, dt);

      if (k.frozenTimer <= 0 && k.weapon && k.ammo > 0) {
        // 1-tap triggers continuous 10-round auto-burst for Tri-Barrel Rapid Gun!
        if (k.weapon === 'rapid_gun') {
          if (wantFire) {
            k.rapidBurstActive = true;
          }
          if (k.rapidBurstActive) {
            k.rig.weaponMount.rotation.z += dt * 18;
            if (k.fireCooldown <= 0) {
              this.fireKartWeapon(k);
            }
          }
        } else if (wantFire && k.fireCooldown <= 0) {
          this.fireKartWeapon(k);
        }
      } else {
        k.rapidBurstActive = false;
        k.rig.weaponMount.rotation.z = 0;
      }

      // Check Mystery Box & Skull Trap pickups
      this.checkBoxPickups(k);

      // Update engine hum for player
      if (k.isPlayer) {
        soundEngine.updateEngineHum(k.speed / 46, k.alive && k.frozenTimer <= 0);
      }
    }

    // 4. Kart-to-Kart Collisions & Frozen Shatter Kills!
    this.resolveKartToKartCollisions();

    // 5. Update Projectiles
    this.updateProjectiles(dt);

    // 6. Update Landmines & Nuclear Strikes
    this.updateLandmines(dt);
    this.updateNuclearStrikes(dt);

    // 7. Update Particles, Skeleton Popups & Ash Marks
    this.updateParticles(dt);
    this.updateSkeletons(dt);
    for (let i = this.ashMarks.length - 1; i >= 0; i--) {
      const a = this.ashMarks[i];
      a.life -= dt;
      if (a.life <= 0) {
        this.scene.remove(a.mesh);
        a.mesh.geometry.dispose();
        (a.mesh.material as THREE.Material).dispose();
        this.ashMarks.splice(i, 1);
      } else if (a.life < 1.0) {
        (a.mesh.material as THREE.MeshBasicMaterial).opacity = a.life * 0.7;
      }
    }
  }

  private stepKartPhysics(k: KartEntity, throttle: number, steer: number, dt: number) {
    const maxSpeed = 46;
    const maxReverse = -16;
    const accel = 56;
    const brakeDecel = 60;
    const drag = 1.65;

    const fx = Math.sin(k.yaw);
    const fz = Math.cos(k.yaw);

    // Project current horizontal velocity onto forward vector
    let forwardSpeed = k.vel.x * fx + k.vel.z * fz;
    const rightX = Math.cos(k.yaw);
    const rightZ = -Math.sin(k.yaw);
    let lateralSpeed = k.vel.x * rightX + k.vel.z * rightZ;

    if (k.frozenTimer > 0) {
      forwardSpeed *= Math.exp(-3.8 * dt);
      lateralSpeed *= Math.exp(-4.0 * dt);
    } else {
      if (throttle > 0.05) {
        forwardSpeed += throttle * accel * dt;
      } else if (throttle < -0.05) {
        if (forwardSpeed > 1) {
          forwardSpeed += throttle * brakeDecel * dt;
        } else {
          forwardSpeed += throttle * accel * 0.72 * dt;
        }
      } else {
        forwardSpeed *= Math.exp(-drag * dt);
      }

      forwardSpeed = THREE.MathUtils.clamp(forwardSpeed, maxReverse, maxSpeed);

      // Grippy arcade steering (allows turning slightly even at low speed so mobile touch feels snappy)
      const speedTurnFactor = THREE.MathUtils.clamp(Math.abs(forwardSpeed) / 10, 0.34, 1.0);
      const reverseFlip = forwardSpeed < -1.0 ? -1 : 1;
      const turnRate = 2.8;
      k.yaw += steer * turnRate * speedTurnFactor * reverseFlip * dt;

      // Strong lateral grip to keep kart responsive without ice-skating
      lateralSpeed *= Math.exp(-8.5 * dt);
    }

    const newFx = Math.sin(k.yaw);
    const newFz = Math.cos(k.yaw);
    const newRx = Math.cos(k.yaw);
    const newRz = -Math.sin(k.yaw);

    k.vel.x = newFx * forwardSpeed + newRx * lateralSpeed;
    k.vel.z = newFz * forwardSpeed + newRz * lateralSpeed;
    k.speed = forwardSpeed;
    k.steerAngle = THREE.MathUtils.damp(k.steerAngle, steer * 0.44, 14, dt);

    // Vertical gravity & ramp height tracking
    const prevGroundY = this.arena.getGroundHeightAt(k.pos.x, k.pos.z, k.pos.y);
    k.pos.x += k.vel.x * dt;
    k.pos.z += k.vel.z * dt;

    const nextGroundY = this.arena.getGroundHeightAt(k.pos.x, k.pos.z, k.pos.y);
    const wasGrounded = k.pos.y <= prevGroundY + 0.14;

    if (wasGrounded && nextGroundY >= prevGroundY - 0.35) {
      // Climbing or descending gently along ramp
      const dy = nextGroundY - k.pos.y;
      k.pos.y = nextGroundY;
      // Preserve upward ramp launch velocity when approaching peak
      if (dy > 0.005) {
        k.vel.y = Math.max(k.vel.y, (dy / dt) * 0.88);
      } else {
        k.vel.y = 0;
      }
    } else {
      // Airborne (launched off ramp or dais!)
      k.vel.y -= 28 * dt;
      k.pos.y += k.vel.y * dt;
      if (k.pos.y <= nextGroundY) {
        k.pos.y = nextGroundY;
        k.vel.y = 0;
      }
    }

    // Static arena collisions (pillars, perimeter battlements, dais base)
    const col = this.arena.resolveStaticCollisions(k.pos, k.vel, KART_RADIUS);
    if (col.hitWall && col.hitStrength > 0.25) {
      if (k.isPlayer) soundEngine.playCollision(col.hitStrength);
      this.spawnBoxBurst({ x: k.pos.x, y: k.pos.y, z: k.pos.z }, 0xfbbf24);
    }

    // Tire speed dust & frozen mist particles
    if (k.frozenTimer > 0 && Math.random() < 0.22) {
      this.spawnSingleParticle(
        k.pos.x + (Math.random() - 0.5) * 2.2,
        k.pos.y + 0.8 + Math.random() * 1.2,
        k.pos.z + (Math.random() - 0.5) * 2.2,
        0,
        1.1,
        0,
        0xbae6fd,
        0.34,
        0.02,
        0.5,
        0.5
      );
    } else if (Math.abs(k.speed) > 20 && k.pos.y <= nextGroundY + 0.12 && Math.random() < 0.25) {
      const fx2 = Math.sin(k.yaw);
      const fz2 = Math.cos(k.yaw);
      this.spawnSingleParticle(
        k.pos.x - fx2 * 1.5 + (Math.random() - 0.5) * 1.1,
        k.pos.y + 0.22,
        k.pos.z - fz2 * 1.5 + (Math.random() - 0.5) * 1.1,
        -fx2 * 2,
        1.2 + Math.random(),
        -fz2 * 2,
        0xcbd5e1,
        0.38,
        0.05,
        0.35,
        -1
      );
    }

    this.syncKartVisual(k, dt);
  }

  private syncKartVisual(k: KartEntity, dt: number) {
    k.rig.root.position.copy(k.pos);
    k.rig.root.rotation.y = k.yaw;

    // Subtle body pitch/roll based on acceleration & steer
    const targetRoll = -k.steerAngle * Math.min(1, Math.abs(k.speed) / 22) * 0.16;
    k.rig.bodyGroup.rotation.z = THREE.MathUtils.damp(k.rig.bodyGroup.rotation.z, targetRoll, 10, dt);

    // Spin wheels & steer front wheel pivots
    const wheelSpin = (k.speed / 0.45) * dt;
    for (let i = 0; i < k.rig.wheels.length; i++) {
      k.rig.wheels[i].rotation.x += wheelSpin;
    }
    for (let i = 0; i < k.rig.frontSteerPivots.length; i++) {
      k.rig.frontSteerPivots[i].rotation.y = k.steerAngle;
    }

    // Exhaust flames when moving fast
    const boosting = k.speed > 18 && k.frozenTimer <= 0;
    for (let i = 0; i < k.rig.exhaustFlames.length; i++) {
      const f = k.rig.exhaustFlames[i];
      f.visible = boosting;
      if (boosting) {
        const s = 0.75 + Math.sin(this.elapsedTotal * 35 + i) * 0.3;
        f.scale.set(1, s, 1);
      }
    }

    // 3-Second Respawn Invincibility Dome + subtle final-second blink
    const shielded = k.spawnShieldTimer > 0;
    k.rig.spawnShieldGroup.visible = shielded;
    if (shielded) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsedTotal * 12);
      const dome = k.rig.spawnShieldGroup.getObjectByName('shieldDome') as THREE.Mesh | undefined;
      const wire = k.rig.spawnShieldGroup.getObjectByName('shieldWire') as THREE.Mesh | undefined;
      const ring = k.rig.spawnShieldGroup.getObjectByName('shieldRing') as THREE.Mesh | undefined;
      if (dome) {
        (dome.material as THREE.MeshBasicMaterial).opacity = 0.18 + pulse * 0.14;
      }
      if (wire) {
        wire.rotation.y += dt * 2.2;
        (wire.material as THREE.MeshBasicMaterial).opacity = 0.22 + pulse * 0.18;
      }
      if (ring) {
        const s = 0.96 + pulse * 0.08;
        ring.scale.set(s, s, 1);
      }
      // Subtle flicker only in final 0.65s to warn player shield is ending
      k.rig.bodyGroup.visible =
        k.spawnShieldTimer > 0.65 || Math.floor(this.elapsedTotal * 14) % 2 === 0;
    } else {
      k.rig.bodyGroup.visible = true;
    }

    // Ground contact shadow opacity fades slightly when jumping high
    const groundY = this.arena.getGroundHeightAt(k.pos.x, k.pos.z, k.pos.y);
    const heightAbove = Math.max(0, k.pos.y - groundY);
    (k.rig.shadowPlane.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0.15,
      0.62 - heightAbove * 0.1
    );
  }

  private computeSmartAI(
    k: KartEntity,
    dt: number
  ): { throttle: number; steer: number; fire: boolean } {
    // Handle unstuck reverse maneuver if blocked against a pillar/wall
    if (k.aiReverseTimer > 0) {
      k.aiReverseTimer -= dt;
      return { throttle: -0.9, steer: k.aiTurnDir, fire: false };
    }
    if (Math.abs(k.speed) < 2.2) {
      k.aiStuckTimer += dt;
      if (k.aiStuckTimer > 0.85) {
        k.aiStuckTimer = 0;
        k.aiReverseTimer = 0.65;
        k.aiTurnDir = Math.random() < 0.5 ? -1 : 1;
      }
    } else {
      k.aiStuckTimer = Math.max(0, k.aiStuckTimer - dt * 2);
    }

    let targetX = 0;
    let targetZ = 0;
    let targetChosen = false;

    // Priority 1: Charge any FROZEN enemy to steal the Shatter kill!
    let bestFrozenDist = 85 * 85;
    for (let i = 0; i < this.karts.length; i++) {
      const other = this.karts[i];
      if (!other.activeSlot || other.id === k.id || !other.alive || other.frozenTimer <= 0.3) continue;
      const dx = other.pos.x - k.pos.x;
      const dz = other.pos.z - k.pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestFrozenDist) {
        bestFrozenDist = dSq;
        targetX = other.pos.x;
        targetZ = other.pos.z;
        targetChosen = true;
      }
    }

    // Priority 2: If unarmed, seek nearest active Mystery Box (avoiding Skull Traps only when close & cautious)
    if (!targetChosen && !k.weapon) {
      let bestBoxDist = Infinity;
      for (let i = 0; i < this.boxes.length; i++) {
        const b = this.boxes[i];
        if (!b.active) continue;
        const dx = b.spawn.x - k.pos.x;
        const dz = b.spawn.z - k.pos.z;
        const dSq = dx * dx + dz * dz;
        if (b.isSkull && k.aiSkullCaution && dSq < 15 * 15) {
          continue; // Cautious AI recognizes skull up close
        }
        if (dSq < bestBoxDist) {
          bestBoxDist = dSq;
          targetX = b.spawn.x;
          targetZ = b.spawn.z;
          targetChosen = true;
        }
      }
    }

    // Priority 3: Hunt nearest living opponent
    let nearestEnemy: KartEntity | null = null;
    let nearestEnemyDistSq = Infinity;
    for (let i = 0; i < this.karts.length; i++) {
      const other = this.karts[i];
      if (!other.activeSlot || other.id === k.id || !other.alive) continue;
      const dx = other.pos.x - k.pos.x;
      const dz = other.pos.z - k.pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < nearestEnemyDistSq) {
        nearestEnemyDistSq = dSq;
        nearestEnemy = other;
      }
    }

    if (!targetChosen && nearestEnemy) {
      targetX = nearestEnemy.pos.x;
      targetZ = nearestEnemy.pos.z;
      targetChosen = true;
    }

    if (!targetChosen) {
      const wanderA = this.elapsedTotal * 0.25 + k.name.length;
      targetX = Math.cos(wanderA) * 120;
      targetZ = Math.sin(wanderA) * 120;
    }

    // Desired yaw toward target
    const toTargetX = targetX - k.pos.x;
    const toTargetZ = targetZ - k.pos.z;
    let desiredYaw = Math.atan2(toTargetX, toTargetZ);

    // Obstacle avoidance across any of the 5 arenas (pillars, containers, buildings, perimeter)
    const fx = Math.sin(k.yaw);
    const fz = Math.cos(k.yaw);
    const lookAheadX = k.pos.x + fx * 9.0;
    const lookAheadZ = k.pos.z + fz * 9.0;

    const avoidYaw = this.arena.getAiAvoidanceYaw(lookAheadX, lookAheadZ, k.pos.x, k.pos.z);
    if (avoidYaw !== null) {
      desiredYaw = avoidYaw;
    }

    // Angle difference wrapped to [-PI, PI]
    let diff = desiredYaw - k.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const rawSteer = THREE.MathUtils.clamp(diff * 1.9, -1, 1);
    const rawThrottle = Math.abs(diff) > 1.35 ? 0.58 : 0.98;

    k.aiSteerSmooth = THREE.MathUtils.damp(k.aiSteerSmooth, rawSteer, 8, dt);
    k.aiThrottleSmooth = THREE.MathUtils.damp(k.aiThrottleSmooth, rawThrottle, 8, dt);

    // Weapon firing logic
    let fire = false;
    k.aiFireDelay -= dt;
    if (k.weapon && k.ammo > 0 && k.fireCooldown <= 0 && k.aiFireDelay <= 0) {
      if (k.weapon === 'saw_shield') {
        if (nearestEnemy && nearestEnemyDistSq < 30 * 30) {
          fire = true;
        }
      } else if (k.weapon === 'landmine') {
        // Drop mine if an enemy is behind us or near arena center
        for (let i = 0; i < this.karts.length; i++) {
          const other = this.karts[i];
          if (other.id === k.id || !other.alive) continue;
          const dx = other.pos.x - k.pos.x;
          const dz = other.pos.z - k.pos.z;
          const dSq = dx * dx + dz * dz;
          const dot = dx * fx + dz * fz;
          if ((dot < 0 && dSq < 24 * 24) || Math.hypot(k.pos.x, k.pos.z) < 42) {
            fire = true;
            k.aiFireDelay = 0.85 + Math.random() * 0.9;
            break;
          }
        }
      } else if (k.weapon === 'homing_missile') {
        const locked = this.findHomingTarget(k);
        if (locked) {
          fire = true;
          k.aiFireDelay = 0.4;
        }
      } else if (nearestEnemy && nearestEnemyDistSq < 78 * 78) {
        const edx = nearestEnemy.pos.x - k.pos.x;
        const edz = nearestEnemy.pos.z - k.pos.z;
        const dist = Math.sqrt(nearestEnemyDistSq);
        const dot = (edx * fx + edz * fz) / Math.max(0.01, dist);
        // Shoot if enemy is within ~18 deg front cone
        if (dot > 0.94 && (k.weapon === 'rapid_gun' || nearestEnemy.frozenTimer <= 0)) {
          fire = true;
          k.aiFireDelay = k.weapon === 'rapid_gun' ? 0.22 : 0.45;
        }
      }
    }

    return { throttle: k.aiThrottleSmooth, steer: k.aiSteerSmooth, fire };
  }

  private findHomingTarget(shooter: KartEntity): KartEntity | null {
    const fx = Math.sin(shooter.yaw);
    const fz = Math.cos(shooter.yaw);

    // Revenge Priority Lock-On: lock straight onto the enemy who killed you!
    if (shooter.revengeTargetId) {
      const revengeKart = this.karts.find(
        (k) =>
          k.activeSlot &&
          k.id === shooter.revengeTargetId &&
          k.alive &&
          k.spawnShieldTimer <= 0
      );
      if (revengeKart) {
        const rdx = revengeKart.pos.x - shooter.pos.x;
        const rdz = revengeKart.pos.z - shooter.pos.z;
        const rd = Math.hypot(rdx, rdz);
        if (rd <= 210 && rd >= 1.2) {
          const rDot = (rdx * fx + rdz * fz) / rd;
          if (rDot > -0.35 || rd < 95) {
            shooter.stickyLockId = revengeKart.id;
            shooter.stickyLockTimer = 2.0;
            return revengeKart;
          }
        }
      }
    }

    // Maintain sticky lock if target is still valid & within 195m
    let stickyCandidate: KartEntity | null = null;
    if (shooter.stickyLockId && shooter.stickyLockTimer > 0) {
      const existing = this.karts.find(
        (k) => k.activeSlot && k.id === shooter.stickyLockId && k.alive && k.spawnShieldTimer <= 0
      );
      if (existing) {
        const sd = Math.hypot(existing.pos.x - shooter.pos.x, existing.pos.z - shooter.pos.z);
        if (sd <= 195 && sd >= 1.2) {
          stickyCandidate = existing;
        }
      }
    }

    let bestTarget: KartEntity | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.karts.length; i++) {
      const other = this.karts[i];
      if (!other.activeSlot || !other.alive || other.id === shooter.id || other.spawnShieldTimer > 0) continue;
      const dx = other.pos.x - shooter.pos.x;
      const dz = other.pos.z - shooter.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 175 || dist < 1.5) continue;
      const dot = (dx * fx + dz * fz) / dist;
      // Wide lock cone (any target in front ~200 deg, or very close within 45m)
      if (dot > -0.15 || dist < 45) {
        const score = dist * (1.55 - dot * 0.55);
        if (score < bestScore) {
          bestScore = score;
          bestTarget = other;
        }
      }
    }

    const chosen = stickyCandidate || bestTarget;
    if (chosen) {
      shooter.stickyLockId = chosen.id;
      shooter.stickyLockTimer = 1.8;
    }
    return chosen;
  }

  private checkBoxPickups(k: KartEntity) {
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (!b.active) continue;
      const dx = k.pos.x - b.spawn.x;
      const dz = k.pos.z - b.spawn.z;
      const dy = Math.abs(k.pos.y - b.spawn.y);
      if (dx * dx + dz * dz < 3.0 * 3.0 && dy < 2.6) {
        // Consume box & start 5-second respawn timer
        b.active = false;
        b.respawnTimer = BOX_RESPAWN_DELAY;
        b.mesh.visible = false;

        if (b.isSkull) {
          if (k.spawnShieldTimer > 0) {
            this.spawnBoxBurst(b.spawn, 0x38bdf8);
            this.pushNetFx('box_burst', b.spawn.x, b.spawn.y, b.spawn.z, 0x38bdf8, k.slot);
            if (k.isPlayer) soundEngine.playPickup();
          } else {
            this.triggerSkeletonBurn(k, b.spawn);
          }
        } else {
          // Regular ? Mystery Box -> Nuclear Missile is STRICTLY Premium-only!
          const pool: WeaponType[] = [
            'homing_missile',
            'saw_shield',
            'ice_orb',
            'rapid_gun',
            'landmine',
          ];
          if ((k.isPlayer && this.nuclearUnlocked) || (k.isHuman && k.remoteNuclearUnlocked)) {
            pool.push('nuclear_missile');
          }
          const weapon = pool[Math.floor(Math.random() * pool.length)];
          k.weapon = weapon;
          k.ammo =
            weapon === 'rapid_gun'
              ? 10
              : weapon === 'landmine'
              ? 4
              : weapon === 'homing_missile'
              ? 2
              : 1;
          k.rapidBurstActive = false;
          k.rapidBarrelIdx = 0;
          k.rig.weaponMount.rotation.z = 0;
          this.updateWeaponVisualMount(k);
          const burstCol = weapon === 'nuclear_missile' ? 0xfacc15 : 0x22d3ee;
          this.spawnBoxBurst(b.spawn, burstCol);
          this.pushNetFx('pickup', b.spawn.x, b.spawn.y, b.spawn.z, burstCol, k.slot);
          if (k.isPlayer) {
            soundEngine.playPickup();
          }
        }
        break;
      }
    }
  }

  private triggerSkeletonBurn(victim: KartEntity, atPos: BoxSpawnPoint) {
    // 1. Fiery explosion + ash cloud + scorch mark
    this.spawnFireExplosion(atPos.x, atPos.y + 0.8, atPos.z, 26);
    const ashGeo = new THREE.CircleGeometry(2.6, 18);
    ashGeo.rotateX(-Math.PI / 2);
    const ashMesh = new THREE.Mesh(
      ashGeo,
      new THREE.MeshBasicMaterial({
        color: 0x111827,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    ashMesh.position.set(atPos.x, atPos.y + 0.05, atPos.z);
    this.scene.add(ashMesh);
    this.ashMarks.push({ mesh: ashMesh, life: 6.5 });

    // 2. Pop-up 3D cartoon Skeleton/Skull in the flames!
    const skelGroup = createSkeletonPopupMesh();
    skelGroup.position.set(atPos.x, atPos.y + 0.6, atPos.z);
    this.scene.add(skelGroup);
    this.skeletons.push({ group: skelGroup, age: 0, duration: 1.6 });
    this.pushNetFx('skeleton', atPos.x, atPos.y, atPos.z, 0xff4500, victim.slot);

    if (victim.isPlayer) {
      soundEngine.playSkeletonBurn();
      this.cameraShake = 0.9;
    } else if (victim.pos.distanceTo(this.getLocalPlayer()?.pos || victim.pos) < 75) {
      soundEngine.playSkeletonBurn();
    }

    this.eliminateKart(
      victim,
      null,
      'Burned to ash by a Skull Trap!',
      `${victim.name} hit a Skull Trap!`,
      'skull'
    );
  }

  private fireKartWeapon(k: KartEntity) {
    const fx = Math.sin(k.yaw);
    const fz = Math.cos(k.yaw);

    if (k.weapon === 'ice_orb') {
      const mesh = new THREE.Mesh(this.iceOrbGeo, this.iceOrbMat);
      const startPos = new THREE.Vector3(k.pos.x + fx * 2.2, k.pos.y + 1.0, k.pos.z + fz * 2.2);
      mesh.position.copy(startPos);
      this.scene.add(mesh);
      this.projectiles.push({
        uid: this.nextEntityUid++,
        type: 'ice_orb',
        ownerId: k.id,
        targetId: null,
        pos: startPos,
        vel: new THREE.Vector3(fx * 68, 0, fz * 68),
        life: 4.2,
        radius: 0.9,
        mesh,
      });
      k.ammo -= 1;
      k.fireCooldown = 0.25;
      if (k.isPlayer) soundEngine.playIceFire();
    } else if (k.weapon === 'rapid_gun') {
      // Tri-Barrel Auto-Burst (10 continuous lock-assisted rounds across 3 pipes!)
      const locked = this.findHomingTarget(k);
      if (locked) {
        k.stickyLockId = locked.id;
        k.stickyLockTimer = 2.4;
      }
      const rx = Math.cos(k.yaw);
      const rz = -Math.sin(k.yaw);
      const barrelLateral = [-0.42, 0, 0.42][k.rapidBarrelIdx % 3];
      const barrelHeight = k.rapidBarrelIdx % 3 === 1 ? 1.2 : 1.02;
      k.rapidBarrelIdx = (k.rapidBarrelIdx + 1) % 3;

      const startPos = new THREE.Vector3(
        k.pos.x + fx * 2.15 + rx * barrelLateral,
        k.pos.y + barrelHeight,
        k.pos.z + fz * 2.15 + rz * barrelLateral
      );

      let vx = fx * 106;
      let vz = fz * 106;
      if (locked) {
        const dx = locked.pos.x - startPos.x;
        const dz = locked.pos.z - startPos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) {
          vx = (dx / d) * 106;
          vz = (dz / d) * 106;
        }
      }

      const mesh = new THREE.Mesh(this.bulletGeo, this.bulletMat);
      mesh.position.copy(startPos);
      this.scene.add(mesh);
      this.projectiles.push({
        uid: this.nextEntityUid++,
        type: 'bullet',
        ownerId: k.id,
        targetId: locked ? locked.id : null,
        pos: startPos,
        vel: new THREE.Vector3(vx, 0, vz),
        life: 3.6,
        radius: 0.78,
        mesh,
      });
      k.ammo -= 1;
      k.fireCooldown = 0.075;
      if (k.isPlayer) soundEngine.playRapidShot();
    } else if (k.weapon === 'landmine') {
      // Plant 4 Landmines anywhere (behind when driving forward, ahead when reversing!)
      const dropDir = k.speed < -2 ? 1 : -1;
      const mx = k.pos.x + fx * 2.6 * dropDir;
      const mz = k.pos.z + fz * 2.6 * dropDir;
      const my = this.arena.getGroundHeightAt(mx, mz, k.pos.y);
      const mesh = createLandmineMesh();
      mesh.position.set(mx, my, mz);
      this.scene.add(mesh);
      this.mines.push({
        uid: this.nextEntityUid++,
        ownerId: k.id,
        pos: new THREE.Vector3(mx, my, mz),
        age: 0,
        life: 45,
        mesh,
      });
      k.ammo -= 1;
      k.fireCooldown = 0.18;
      if (k.isPlayer) soundEngine.playMineDrop();
    } else if (k.weapon === 'homing_missile') {
      // Twin-Tube Sticky Lock-On Missile!
      const locked = this.findHomingTarget(k);
      if (locked) {
        k.stickyLockId = locked.id;
        k.stickyLockTimer = 2.4;
      }
      const rx = Math.cos(k.yaw);
      const rz = -Math.sin(k.yaw);
      const tubeSide = k.ammo === 2 ? -0.35 : 0.35;
      const startPos = new THREE.Vector3(
        k.pos.x + fx * 2.3 + rx * tubeSide,
        k.pos.y + 1.15,
        k.pos.z + fz * 2.3 + rz * tubeSide
      );

      let vx = fx * 96;
      let vz = fz * 96;
      let initialYaw = k.yaw;
      if (locked) {
        const dx = locked.pos.x - startPos.x;
        const dz = locked.pos.z - startPos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) {
          vx = (dx / d) * 96;
          vz = (dz / d) * 96;
          initialYaw = Math.atan2(dx, dz);
        }
      }

      const mesh = createHomingMissileMesh();
      mesh.position.copy(startPos);
      mesh.rotation.y = initialYaw;
      this.scene.add(mesh);
      this.projectiles.push({
        uid: this.nextEntityUid++,
        type: 'missile',
        ownerId: k.id,
        targetId: locked ? locked.id : null,
        pos: startPos,
        vel: new THREE.Vector3(vx, 0, vz),
        life: 6.5,
        radius: 1.35,
        mesh,
      });
      k.ammo -= 1;
      k.fireCooldown = 0.28;
      if (k.isPlayer) {
        soundEngine.playMissileLaunch();
      }
    } else if (k.weapon === 'saw_shield') {
      k.sawShieldTimer = 8.0;
      k.rig.sawShieldGroup.visible = true;
      k.ammo -= 1;
      k.fireCooldown = 0.3;
      if (k.isPlayer) {
        soundEngine.playSawActivate();
      }
    } else if (k.weapon === 'nuclear_missile') {
      let tx = k.pos.x + fx * 28;
      let tz = k.pos.z + fz * 28;
      const maxTargetBound = ARENA_HALF_EXTENT - 16;
      if (this.arena.isCircular) {
        const distFromCenter = Math.hypot(tx, tz);
        if (distFromCenter > maxTargetBound && distFromCenter > 0.001) {
          tx = (tx / distFromCenter) * maxTargetBound;
          tz = (tz / distFromCenter) * maxTargetBound;
        }
      } else {
        tx = THREE.MathUtils.clamp(tx, -maxTargetBound, maxTargetBound);
        tz = THREE.MathUtils.clamp(tz, -maxTargetBound, maxTargetBound);
      }
      const launchPos = new THREE.Vector3(k.pos.x, k.pos.y + 1.8, k.pos.z);
      const targetPos = new THREE.Vector3(tx, 0.06, tz);

      const missileGroup = createNuclearMissileMesh();
      missileGroup.position.copy(launchPos);
      this.scene.add(missileGroup);

      const dangerGroup = createNuclearDangerZoneMesh(50);
      dangerGroup.position.copy(targetPos);
      this.scene.add(dangerGroup);

      this.nuclearStrikes.push({
        uid: this.nextEntityUid++,
        ownerId: k.id,
        launchPos,
        targetPos,
        age: 0,
        duration: 2.5,
        radius: 50,
        missileGroup,
        dangerGroup,
      });

      k.ammo -= 1;
      k.fireCooldown = 0.5;
      soundEngine.playNukeLaunch();
      this.cameraShake = Math.max(this.cameraShake, 0.4);
      this.showBanner(`NUKE INCOMING · 2.5s`, 1.8);
    }

    if (k.ammo <= 0) {
      k.weapon = null;
      k.ammo = 0;
      k.rapidBurstActive = false;
      k.rig.weaponMount.rotation.z = 0;
    }
    this.updateWeaponVisualMount(k);
  }

  private resolveKartToKartCollisions() {
    const minDist = KART_RADIUS * 2.05;
    const minDistSq = minDist * minDist;

    for (let i = 0; i < this.karts.length; i++) {
      const a = this.karts[i];
      if (!a.activeSlot || !a.alive) continue;

      for (let j = i + 1; j < this.karts.length; j++) {
        const b = this.karts[j];
        if (!b.activeSlot || !b.alive) continue;

        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const dy = Math.abs(b.pos.y - a.pos.y);
        const dSq = dx * dx + dz * dz;

        if (dSq < minDistSq && dy < 2.2 && dSq > 0.0001) {
          // Check Frozen Shatter Kill! (Respect 3s spawn invincibility shield)
          if (a.frozenTimer > 0 && b.frozenTimer <= 0 && a.spawnShieldTimer <= 0) {
            this.shatterFrozenKart(a, b);
            continue;
          }
          if (b.frozenTimer > 0 && a.frozenTimer <= 0 && b.spawnShieldTimer <= 0) {
            this.shatterFrozenKart(b, a);
            continue;
          }

          // Standard elastic bumper bounce
          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const nz = dz / d;
          const overlap = (minDist - d) * 0.5;
          a.pos.x -= nx * overlap;
          a.pos.z -= nz * overlap;
          b.pos.x += nx * overlap;
          b.pos.z += nz * overlap;

          const rvx = b.vel.x - a.vel.x;
          const rvz = b.vel.z - a.vel.z;
          const velAlongNormal = rvx * nx + rvz * nz;
          if (velAlongNormal < 0) {
            const impulse = -0.78 * velAlongNormal;
            a.vel.x -= impulse * nx;
            a.vel.z -= impulse * nz;
            b.vel.x += impulse * nx;
            b.vel.z += impulse * nz;

            if ((a.isPlayer || b.isPlayer) && Math.abs(velAlongNormal) > 8) {
              soundEngine.playCollision(Math.abs(velAlongNormal) / 28);
            }
          }
        }
      }
    }
  }

  private shatterFrozenKart(victim: KartEntity, rammer: KartEntity) {
    // Ice + Kart shatter into 3D pieces! Kill credit goes strictly to rammer!
    this.spawnIceShatterBurst(victim.pos, victim.color);
    this.pushNetFx('ice_shatter', victim.pos.x, victim.pos.y, victim.pos.z, new THREE.Color(victim.color).getHex(), rammer.slot);

    if (rammer.isPlayer || victim.isPlayer) {
      soundEngine.playIceShatter();
      this.cameraShake = 0.65;
    }

    this.eliminateKart(
      victim,
      rammer,
      `Shattered in ice by ${rammer.name}!`,
      `${rammer.name} shattered ${victim.name}!`,
      'ice'
    );
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.removeProjectile(i);
        continue;
      }

      // Locked guidance for Homing Missiles & Lock-Assisted Rapid Gun Bullets
      if ((p.type === 'missile' || p.type === 'bullet') && p.targetId) {
        let tgt = this.karts.find(
          (k) => k.activeSlot && k.id === p.targetId && k.alive && k.spawnShieldTimer <= 0
        );
        if (!tgt) {
          // Re-acquire closest alive enemy if locked target was eliminated mid-flight
          let bestDistSq = 140 * 140;
          for (let j = 0; j < this.karts.length; j++) {
            const c = this.karts[j];
            if (!c.activeSlot || !c.alive || c.id === p.ownerId || c.spawnShieldTimer > 0) continue;
            const dSq =
              (c.pos.x - p.pos.x) * (c.pos.x - p.pos.x) +
              (c.pos.z - p.pos.z) * (c.pos.z - p.pos.z);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              tgt = c;
            }
          }
          p.targetId = tgt ? tgt.id : null;
        }
        if (tgt) {
          const dx = tgt.pos.x - p.pos.x;
          const dz = tgt.pos.z - p.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.2) {
            const desiredAngle = Math.atan2(dx, dz);
            const curAngle = Math.atan2(p.vel.x, p.vel.z);
            let diff = desiredAngle - curAngle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            const turnRate = p.type === 'missile' ? 15.5 : 14.0;
            const maxTurn = turnRate * dt;
            const newAngle = curAngle + THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);
            const speed = p.type === 'missile' ? 96 : 106;
            p.vel.x = Math.sin(newAngle) * speed;
            p.vel.z = Math.cos(newAngle) * speed;
          }
        }
      }

      p.pos.x += p.vel.x * dt;
      p.pos.z += p.vel.z * dt;
      // Follow arena floor/ramp elevation smoothly (locked projectiles arc slightly higher to clear cover)
      const groundH = this.arena.getGroundHeightAt(p.pos.x, p.pos.z, p.pos.y);
      const targetY =
        p.targetId !== null
          ? p.type === 'missile'
            ? groundH + 1.85
            : groundH + 1.4
          : groundH + 1.05;
      p.pos.y = THREE.MathUtils.damp(p.pos.y, targetY, 18, dt);
      p.mesh.position.copy(p.pos);
      if (p.type === 'missile') {
        p.mesh.rotation.y = Math.atan2(p.vel.x, p.vel.z);
      }

      // Trail particles (Ice Orb mist or Homing Missile thick smoke + flame trail)
      if (p.type === 'ice_orb' && Math.random() < 0.65) {
        this.spawnSingleParticle(
          p.pos.x,
          p.pos.y,
          p.pos.z,
          0,
          1.2,
          0,
          0x7dd3fc,
          0.3,
          0.02,
          0.32,
          0
        );
      } else if (p.type === 'missile') {
        const smokeColor = Math.random() < 0.35 ? 0xf97316 : 0xe2e8f0;
        this.spawnSingleParticle(
          p.pos.x - (p.vel.x / 76) * 1.1 + (Math.random() - 0.5) * 0.25,
          p.pos.y + (Math.random() - 0.5) * 0.2,
          p.pos.z - (p.vel.z / 76) * 1.1 + (Math.random() - 0.5) * 0.25,
          (Math.random() - 0.5) * 1.6,
          1.4 + Math.random(),
          (Math.random() - 0.5) * 1.6,
          smokeColor,
          0.52,
          0.08,
          0.42,
          -1.5
        );
      }

      // Locked missiles & locked rapid bullets bypass static arena cover so locked targets cannot escape behind walls
      const isLockedTracking = (p.type === 'missile' || p.type === 'bullet') && p.targetId !== null;
      const hitStatic = !isLockedTracking && this.arena.checkProjectileHit(p.pos, p.radius);
      if (hitStatic) {
        if (p.type === 'missile') {
          this.spawnFireExplosion(p.pos.x, p.pos.y, p.pos.z, 16);
          this.pushNetFx('fire', p.pos.x, p.pos.y, p.pos.z, 0xff6b00);
          if (p.pos.distanceTo(this.getLocalPlayer()?.pos || p.pos) < 75) soundEngine.playExplosion();
        } else {
          const col = p.type === 'ice_orb' ? 0x67e8f9 : 0xfbbf24;
          this.spawnBoxBurst({ x: p.pos.x, y: p.pos.y - 0.5, z: p.pos.z }, col);
          this.pushNetFx('box_burst', p.pos.x, p.pos.y - 0.5, p.pos.z, col);
        }
        this.removeProjectile(i);
        continue;
      }

      // Check kart hits
      let hitKart = false;
      for (let kIdx = 0; kIdx < this.karts.length; kIdx++) {
        const target = this.karts[kIdx];
        if (!target.activeSlot || !target.alive || target.id === p.ownerId || target.spawnShieldTimer > 0) continue;

        const dx = target.pos.x - p.pos.x;
        const dz = target.pos.z - p.pos.z;
        const dy = Math.abs(target.pos.y + 0.9 - p.pos.y);
        const hitR = KART_RADIUS + p.radius;

        if (dx * dx + dz * dz < hitR * hitR && dy < 1.8) {
          const shooter = this.karts.find((k) => k.id === p.ownerId) || null;
          if (target.sawShieldTimer > 0) {
            // Spinning Saw-Blade Shield (Chakri) blocks incoming attacks!
            this.spawnBoxBurst({ x: p.pos.x, y: p.pos.y, z: p.pos.z }, 0x22d3ee);
            this.pushNetFx('saw_slice', p.pos.x, p.pos.y, p.pos.z, 0x22d3ee, target.slot);
            if (target.isPlayer || shooter?.isPlayer || target.pos.distanceTo(this.getLocalPlayer()?.pos || target.pos) < 55) {
              soundEngine.playSawSlice();
            }
            hitKart = true;
            break;
          }
          if (p.type === 'ice_orb') {
            // Freeze target for EXACTLY 5.0 seconds!
            target.frozenTimer = FREEZE_DURATION;
            target.frozenBy = p.ownerId;
            target.rig.iceOverlay.visible = true;
            this.refreshOverheadTag(target);
            this.spawnBoxBurst(
              { x: target.pos.x, y: target.pos.y + 1.0, z: target.pos.z },
              0x7dd3fc
            );
            this.pushNetFx('ice_freeze', target.pos.x, target.pos.y, target.pos.z, 0x7dd3fc, target.slot);
            if (target.isPlayer || shooter?.isPlayer) {
              soundEngine.playIceFreeze();
            }
          } else if (p.type === 'missile') {
            // Homing Missile -> Instant fiery explosion kill!
            this.spawnFireExplosion(target.pos.x, target.pos.y + 0.8, target.pos.z, 26);
            this.pushNetFx('fire', target.pos.x, target.pos.y + 0.8, target.pos.z, 0xff4500, target.slot);
            if (shooter?.isPlayer || target.isPlayer || target.pos.distanceTo(this.getLocalPlayer()?.pos || target.pos) < 55) {
              soundEngine.playExplosion();
              if (shooter?.isPlayer || target.isPlayer) this.cameraShake = 0.72;
            }
            this.eliminateKart(
              target,
              shooter,
              `Blasted by ${shooter?.name || 'Homing Missile'}!`,
              `${shooter?.name || 'Missile'} blew up ${target.name}!`,
              'normal'
            );
          } else {
            // Tri-Barrel Rapid Gun bullet: 1 dmg (3 hits eliminate)
            target.hp -= 1;
            target.hitFlashTimer = 0.16;
            this.refreshOverheadTag(target);
            this.spawnBoxBurst(
              { x: target.pos.x, y: target.pos.y + 1.0, z: target.pos.z },
              0xfbbf24
            );
            if (target.hp <= 0) {
              this.spawnFireExplosion(target.pos.x, target.pos.y + 0.8, target.pos.z, 18);
              this.pushNetFx('fire', target.pos.x, target.pos.y + 0.8, target.pos.z, 0xff6b00, target.slot);
              if (shooter?.isPlayer || target.isPlayer) {
                soundEngine.playExplosion();
                this.cameraShake = 0.45;
              }
              this.eliminateKart(
                target,
                shooter,
                `Blasted by ${shooter?.name || 'Rapid Gun'}!`,
                `${shooter?.name || 'Someone'} blasted ${target.name}`,
                'normal'
              );
            } else {
              this.pushNetFx('rapid_hit', target.pos.x, target.pos.y, target.pos.z, 0xfbbf24, target.slot);
              if (target.isPlayer || shooter?.isPlayer) {
                soundEngine.playRapidHit();
              }
            }
          }
          hitKart = true;
          break;
        }
      }

      if (hitKart) {
        this.removeProjectile(i);
      }
    }
  }

  private removeProjectile(idx: number) {
    const p = this.projectiles[idx];
    this.scene.remove(p.mesh);
    this.projectiles.splice(idx, 1);
  }

  private updateLandmines(dt: number) {
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.age += dt;
      m.life -= dt;
      if (m.life <= 0) {
        this.scene.remove(m.mesh);
        this.mines.splice(i, 1);
        continue;
      }

      // Blinking red beacon animation
      const dome = m.mesh.getObjectByName('mineLight') as THREE.Mesh | undefined;
      const ring = m.mesh.getObjectByName('mineRing') as THREE.Mesh | undefined;
      const blink = Math.sin(this.elapsedTotal * 14) > 0;
      if (dome) {
        (dome.material as THREE.MeshStandardMaterial).emissiveIntensity = blink ? 2.4 : 0.25;
      }
      if (ring) {
        (ring.material as THREE.MeshBasicMaterial).opacity = blink ? 0.75 : 0.2;
      }

      // Check contact with karts
      for (let kIdx = 0; kIdx < this.karts.length; kIdx++) {
        const k = this.karts[kIdx];
        if (!k.activeSlot || !k.alive || k.spawnShieldTimer > 0) continue;
        // Grace period for mine owner so laying mines ahead/behind doesn't self-detonate immediately
        if (k.id === m.ownerId && m.age < 1.6) continue;

        const dx = k.pos.x - m.pos.x;
        const dz = k.pos.z - m.pos.z;
        const dy = Math.abs(k.pos.y - m.pos.y);
        if (dx * dx + dz * dz < 2.15 * 2.15 && dy < 1.8) {
          this.spawnFireExplosion(m.pos.x, m.pos.y + 0.7, m.pos.z, 24);
          this.pushNetFx('fire', m.pos.x, m.pos.y + 0.7, m.pos.z, 0xff4500, k.slot);
          const owner = this.karts.find((o) => o.id === m.ownerId) || null;
          const selfHit = owner?.id === k.id;
          if (k.isPlayer || owner?.isPlayer || k.pos.distanceTo(this.getLocalPlayer()?.pos || k.pos) < 55) {
            soundEngine.playExplosion();
            if (k.isPlayer || owner?.isPlayer) this.cameraShake = 0.75;
          }
          this.eliminateKart(
            k,
            selfHit ? null : owner,
            selfHit ? 'Ran over your own Landmine!' : `Blown up by ${owner?.name || 'Landmine'}!`,
            selfHit
              ? `${k.name} hit their own Landmine`
              : `${owner?.name || 'Landmine'} blew up ${k.name}`,
            'normal'
          );
          this.scene.remove(m.mesh);
          this.mines.splice(i, 1);
          break;
        }
      }
    }
  }

  private updateNuclearStrikes(dt: number) {
    for (let i = this.nuclearStrikes.length - 1; i >= 0; i--) {
      const s = this.nuclearStrikes[i];
      s.age += dt;
      const t = Math.min(1, s.age / s.duration);

      // Animate 50m pulsing red danger circle + shrinking impact ring
      const fill = s.dangerGroup.getObjectByName('nukeFill') as THREE.Mesh | undefined;
      const outerRing = s.dangerGroup.getObjectByName('nukeOuterRing') as THREE.Mesh | undefined;
      const innerRing = s.dangerGroup.getObjectByName('nukeInnerRing') as THREE.Mesh | undefined;
      const pulse = 0.5 + 0.5 * Math.sin(s.age * 16);

      if (fill) {
        (fill.material as THREE.MeshBasicMaterial).opacity = 0.1 + pulse * 0.16;
      }
      if (outerRing) {
        (outerRing.material as THREE.MeshBasicMaterial).opacity = 0.55 + pulse * 0.45;
      }
      if (innerRing) {
        const shrink = Math.max(0.04, 1 - t);
        innerRing.scale.set(shrink, shrink, 1);
      }

      // Rocket ascent (first 42%) -> apex flip -> dive onto 50m zone center
      const apexY = 66;
      if (t < 0.42) {
        const upT = t / 0.42;
        const easeOut = 1 - (1 - upT) * (1 - upT);
        s.missileGroup.position.set(
          THREE.MathUtils.lerp(s.launchPos.x, s.targetPos.x, upT),
          THREE.MathUtils.lerp(s.launchPos.y, apexY, easeOut),
          THREE.MathUtils.lerp(s.launchPos.z, s.targetPos.z, upT)
        );
        s.missileGroup.rotation.set(0, s.age * 4, 0);
      } else {
        const downT = (t - 0.42) / 0.58;
        const easeIn = downT * downT;
        s.missileGroup.position.set(
          s.targetPos.x,
          THREE.MathUtils.lerp(apexY, s.targetPos.y + 0.5, easeIn),
          s.targetPos.z
        );
        s.missileGroup.rotation.set(Math.PI, s.age * 5, 0);
      }

      // Thick rocket exhaust & smoke trail
      if (Math.random() < 0.85) {
        this.spawnSingleParticle(
          s.missileGroup.position.x + (Math.random() - 0.5) * 0.7,
          s.missileGroup.position.y + (t < 0.42 ? -1.8 : 1.8),
          s.missileGroup.position.z + (Math.random() - 0.5) * 0.7,
          (Math.random() - 0.5) * 2.5,
          t < 0.42 ? -3 : 3,
          (Math.random() - 0.5) * 2.5,
          Math.random() < 0.45 ? 0xf97316 : 0xfef08a,
          0.95,
          0.12,
          0.55,
          0
        );
      }

      // Detonate at 2.5s!
      if (s.age >= s.duration) {
        this.detonateNuclearStrike(s);
        this.scene.remove(s.missileGroup);
        this.scene.remove(s.dangerGroup);
        this.disposeObject3D(s.missileGroup);
        this.disposeObject3D(s.dangerGroup);
        this.nuclearStrikes.splice(i, 1);
      }
    }
  }

  private detonateNuclearStrike(s: NuclearStrikeEntity) {
    // Massive Nuclear Explosion FX
    this.fxFlashLight.color.setHex(0xff9500);
    this.fxFlashLight.position.set(s.targetPos.x, 12, s.targetPos.z);
    this.fxFlashIntensity = 58;
    this.cameraShake = 1.65;
    soundEngine.playNukeImpact();
    this.pushNetFx('nuke_impact', s.targetPos.x, 0, s.targetPos.z, 0xff9500);

    // Ground scorch crater mark
    const scorchGeo = new THREE.CircleGeometry(14, 28);
    scorchGeo.rotateX(-Math.PI / 2);
    const scorchMesh = new THREE.Mesh(
      scorchGeo,
      new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    scorchMesh.position.set(s.targetPos.x, 0.08, s.targetPos.z);
    this.scene.add(scorchMesh);
    this.ashMarks.push({ mesh: scorchMesh, life: 7.5 });

    // Expanding fiery shockwave ring + mushroom cloud particles
    const nukePalette = [0xff4500, 0xfacc15, 0xff8c00, 0xfef08a, 0x334155];
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2 + Math.random() * 0.2;
      const isPillar = i % 3 === 0;
      const radialSpeed = isPillar ? 3 + Math.random() * 9 : 14 + Math.random() * 28;
      const upSpeed = isPillar ? 18 + Math.random() * 22 : 4 + Math.random() * 11;
      this.spawnSingleParticle(
        s.targetPos.x + Math.cos(angle) * (isPillar ? 2.5 : 4.5),
        1.0 + Math.random() * 2.5,
        s.targetPos.z + Math.sin(angle) * (isPillar ? 2.5 : 4.5),
        Math.cos(angle) * radialSpeed,
        upSpeed,
        Math.sin(angle) * radialSpeed,
        nukePalette[i % nukePalette.length],
        2.2 + Math.random() * 1.8,
        0.2,
        1.1 + Math.random() * 0.65,
        9
      );
    }

    // Eliminate ALL enemy karts inside the 50m danger circle and award all kills to launcher
    const owner = this.karts.find((k) => k.id === s.ownerId) || null;
    let killCount = 0;

    for (let i = 0; i < this.karts.length; i++) {
      const enemy = this.karts[i];
      if (!enemy.activeSlot || !enemy.alive || enemy.id === s.ownerId || enemy.spawnShieldTimer > 0) continue;
      const distXZ = Math.hypot(enemy.pos.x - s.targetPos.x, enemy.pos.z - s.targetPos.z);
      if (distXZ <= s.radius) {
        this.spawnFireExplosion(enemy.pos.x, enemy.pos.y + 0.8, enemy.pos.z, 16);
        this.eliminateKart(
          enemy,
          owner,
          `Vaporized by ${owner?.name || 'Nuclear Missile'}!`,
          `${owner?.name || 'Nuke'} nuked ${enemy.name}!`,
          'normal'
        );
        killCount++;
      }
    }
    void killCount;
  }

  private eliminateKart(
    victim: KartEntity,
    killer: KartEntity | null,
    deathReason: string,
    feedText: string,
    highlightType: KillFeedItem['highlight']
  ) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.respawnTimer = RESPAWN_DELAY;
    victim.deaths += 1;
    victim.hp = 0;
    victim.spawnShieldTimer = 0;
    victim.frozenTimer = 0;
    victim.frozenBy = null;
    victim.sawShieldTimer = 0;
    victim.weapon = null;
    victim.ammo = 0;
    victim.deathReason = deathReason;
    victim.rig.iceOverlay.visible = false;
    victim.rig.sawShieldGroup.visible = false;
    victim.rig.spawnShieldGroup.visible = false;
    victim.rig.root.visible = false;
    this.updateWeaponVisualMount(victim);

    let isRevengeKill = false;
    let finalFeedText = feedText;

    if (killer && killer.id !== victim.id) {
      killer.kills += 1;
      // Record killer name & Revenge Target so victim knows who to hunt next!
      victim.lastKillerName = killer.name;
      victim.revengeTargetId = killer.id;

      // Did the killer just get REVENGE on their nemesis?
      if (killer.revengeTargetId === victim.id) {
        isRevengeKill = true;
        killer.revengeTargetId = null;
        killer.revenges += 1;
        finalFeedText = `REVENGE! ${killer.name} eliminated ${victim.name}!`;
        if (killer.isPlayer) {
          soundEngine.playPickup();
        }
      }
    } else {
      victim.lastKillerName = null;
    }

    if (victim.isPlayer) {
      if (killer && killer.id !== victim.id) {
        this.localKillerAlertTimer = 3.0;
      }
    }
    this.refreshAllOverheadTags();

    let hl = highlightType;
    if (isRevengeKill && killer?.isPlayer) hl = 'revenge';
    else if (killer?.isPlayer) hl = 'player_kill';
    else if (victim.isPlayer && hl === 'normal') hl = 'player_death';

    this.killFeed.unshift({
      id: this.nextFeedId++,
      text: finalFeedText,
      highlight: hl,
      timestamp: this.elapsedTotal,
    });
    if (this.killFeed.length > 4) this.killFeed.length = 4;
    this.emitHud();
  }

  private respawnKart(k: KartEntity) {
    // Pick the spawn point furthest from active karts & mines
    let bestSpawn = this.arena.kartSpawns[0];
    let bestScore = -1;
    for (let i = 0; i < this.arena.kartSpawns.length; i++) {
      const sp = this.arena.kartSpawns[i];
      let minD = Infinity;
      for (let j = 0; j < this.karts.length; j++) {
        const o = this.karts[j];
        if (!o.activeSlot || !o.alive || o.id === k.id) continue;
        const d = Math.hypot(o.pos.x - sp.x, o.pos.z - sp.z);
        if (d < minD) minD = d;
      }
      for (let m = 0; m < this.mines.length; m++) {
        const mn = this.mines[m];
        const d = Math.hypot(mn.pos.x - sp.x, mn.pos.z - sp.z);
        if (d < minD) minD = d;
      }
      if (minD > bestScore) {
        bestScore = minD;
        bestSpawn = sp;
      }
    }

    k.pos.set(bestSpawn.x, bestSpawn.y, bestSpawn.z);
    k.vel.set(0, 0, 0);
    k.yaw = bestSpawn.yaw;
    k.speed = 0;
    k.hp = MAX_HP;
    k.alive = true;
    k.respawnTimer = 0;
    k.spawnShieldTimer = SPAWN_SHIELD_DURATION;
    k.frozenTimer = 0;
    k.frozenBy = null;
    k.sawShieldTimer = 0;
    k.weapon = null;
    k.ammo = 0;
    k.rapidBurstActive = false;
    k.rapidBarrelIdx = 0;
    k.rig.root.visible = true;
    k.rig.iceOverlay.visible = false;
    k.rig.sawShieldGroup.visible = false;
    k.rig.spawnShieldGroup.visible = true;
    this.updateWeaponVisualMount(k);
    this.syncKartVisual(k, 0.016);
    this.refreshOverheadTag(k);
    this.spawnBoxBurst({ x: k.pos.x, y: k.pos.y + 0.8, z: k.pos.z }, 0x38bdf8);

    if (k.isPlayer) {
      soundEngine.playRespawn();
    }
  }

  private spawnSingleParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    startScale: number,
    endScale: number,
    life: number,
    gravity: number,
    isTetra = false
  ) {
    if (this.particles.length > 260) return;
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const mesh = new THREE.Mesh(
      isTetra ? this.particleTetraGeo : this.particleBoxGeo,
      mat
    );
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3(vx, vy, vz),
      rotVel: new THREE.Vector3(
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10
      ),
      life,
      maxLife: life,
      gravity,
      startScale,
      endScale,
    });
  }

  private spawnFireExplosion(x: number, y: number, z: number, count: number) {
    this.fxFlashLight.color.setHex(0xff6b00);
    this.fxFlashLight.position.set(x, y + 1.5, z);
    this.fxFlashIntensity = 24;

    const palette = [0xff4500, 0xff8c00, 0xfacc15, 0x1e293b];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 14;
      const color = palette[i % palette.length];
      this.spawnSingleParticle(
        x + (Math.random() - 0.5) * 0.8,
        y + Math.random() * 0.6,
        z + (Math.random() - 0.5) * 0.8,
        Math.cos(a) * spd,
        4 + Math.random() * 11,
        Math.sin(a) * spd,
        color,
        1.1 + Math.random() * 0.8,
        0.05,
        0.55 + Math.random() * 0.45,
        14
      );
    }
  }

  private spawnIceShatterBurst(pos: THREE.Vector3, kartColor: string) {
    this.fxFlashLight.color.setHex(0x38bdf8);
    this.fxFlashLight.position.set(pos.x, pos.y + 1.5, pos.z);
    this.fxFlashIntensity = 20;

    const kHex = new THREE.Color(kartColor).getHex();
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 15;
      const isIce = i < 18;
      this.spawnSingleParticle(
        pos.x + (Math.random() - 0.5) * 1.2,
        pos.y + 0.8 + Math.random() * 1.0,
        pos.z + (Math.random() - 0.5) * 1.2,
        Math.cos(a) * spd,
        5 + Math.random() * 10,
        Math.sin(a) * spd,
        isIce ? (i % 2 === 0 ? 0x7dd3fc : 0xe0f2fe) : kHex,
        isIce ? 1.15 : 0.9,
        0.1,
        0.7 + Math.random() * 0.4,
        24,
        true
      );
    }
  }

  private spawnMeltParticles(pos: THREE.Vector3) {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnSingleParticle(
        pos.x + Math.cos(a) * 1.1,
        pos.y + 1.0,
        pos.z + Math.sin(a) * 1.1,
        Math.cos(a) * 2.5,
        2.5,
        Math.sin(a) * 2.5,
        0xbae6fd,
        0.65,
        0.05,
        0.45,
        8
      );
    }
  }

  private spawnBoxBurst(pos: { x: number; y: number; z: number }, colorHex: number) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 7;
      this.spawnSingleParticle(
        pos.x,
        pos.y + 1.0,
        pos.z,
        Math.cos(a) * spd,
        4 + Math.random() * 5,
        Math.sin(a) * spd,
        colorHex,
        0.7,
        0.05,
        0.4,
        14
      );
    }
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      pt.vel.y -= pt.gravity * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.mesh.rotation.x += pt.rotVel.x * dt;
      pt.mesh.rotation.y += pt.rotVel.y * dt;
      const t = 1 - pt.life / pt.maxLife;
      const sc = THREE.MathUtils.lerp(pt.startScale, pt.endScale, t);
      pt.mesh.scale.setScalar(Math.max(0.01, sc));
    }
  }

  private updateSkeletons(dt: number) {
    for (let i = this.skeletons.length - 1; i >= 0; i--) {
      const sk = this.skeletons[i];
      sk.age += dt;
      if (sk.age >= sk.duration) {
        this.scene.remove(sk.group);
        sk.group.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) {
            const m = c as THREE.Mesh;
            m.geometry?.dispose();
          }
        });
        this.skeletons.splice(i, 1);
        continue;
      }
      const p = sk.age / sk.duration;
      // Pop up quickly, bob & spin in flames, then shrink out
      sk.group.position.y += dt * (p < 0.35 ? 6.5 : 1.2);
      sk.group.rotation.y += dt * 4.2;
      const popScale = p < 0.18 ? p / 0.18 : p > 0.8 ? (1 - p) / 0.2 : 1;
      sk.group.scale.setScalar(Math.max(0.01, popScale * 1.45));
      const jaw = sk.group.getObjectByName('jaw');
      if (jaw) {
        jaw.rotation.x = Math.abs(Math.sin(sk.age * 22)) * 0.42;
      }
    }
  }

  private updateCamera(dt: number) {
    const player = this.getLocalPlayer();
    if (!player) return;

    const fx = Math.sin(player.yaw);
    const fz = Math.cos(player.yaw);

    if (player.alive) {
      _camTargetPos.set(
        player.pos.x - fx * 10.8,
        player.pos.y + 4.9,
        player.pos.z - fz * 10.8
      );
      _camLookTarget.set(
        player.pos.x + fx * 6.0,
        player.pos.y + 1.5,
        player.pos.z + fz * 6.0
      );
    } else {
      // Hover slightly back watching the elimination flames/skeleton while waiting 2s
      _camTargetPos.set(
        player.pos.x - fx * 14.5,
        player.pos.y + 8.5,
        player.pos.z - fz * 14.5
      );
      _camLookTarget.set(player.pos.x, player.pos.y + 1.5, player.pos.z);
    }

    // Clamp camera inside outer wall bounds so wall geometry never clips lens
    const camLimit = ARENA_HALF_EXTENT - 2.0;
    if (this.arena.isCircular) {
      const camR = Math.hypot(_camTargetPos.x, _camTargetPos.z);
      if (camR > camLimit) {
        const s = camLimit / camR;
        _camTargetPos.x *= s;
        _camTargetPos.z *= s;
      }
    } else {
      _camTargetPos.x = THREE.MathUtils.clamp(_camTargetPos.x, -camLimit, camLimit);
      _camTargetPos.z = THREE.MathUtils.clamp(_camTargetPos.z, -camLimit, camLimit);
    }

    this.camCurrentPos.x = THREE.MathUtils.damp(this.camCurrentPos.x, _camTargetPos.x, 8.5, dt);
    this.camCurrentPos.y = THREE.MathUtils.damp(this.camCurrentPos.y, _camTargetPos.y, 7.5, dt);
    this.camCurrentPos.z = THREE.MathUtils.damp(this.camCurrentPos.z, _camTargetPos.z, 8.5, dt);

    this.camCurrentLook.x = THREE.MathUtils.damp(this.camCurrentLook.x, _camLookTarget.x, 11, dt);
    this.camCurrentLook.y = THREE.MathUtils.damp(this.camCurrentLook.y, _camLookTarget.y, 11, dt);
    this.camCurrentLook.z = THREE.MathUtils.damp(this.camCurrentLook.z, _camLookTarget.z, 11, dt);

    // Subtle speed FOV widening
    const targetFov = 63 + Math.max(0, player.speed / 46) * 9;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }

    // Apply camera shake if active
    _v1.copy(this.camCurrentPos);
    if (this.cameraShake > 0.01) {
      _v1.x += (Math.random() - 0.5) * this.cameraShake;
      _v1.y += (Math.random() - 0.5) * this.cameraShake;
      _v1.z += (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 9, dt);
    }

    this.camera.position.copy(_v1);
    this.camera.lookAt(this.camCurrentLook);
  }

  private showBanner(msg: string, duration: number) {
    this.bannerMessage = msg;
    this.bannerTimer = duration;
  }

  private getSortedLeaderboard(): LeaderboardEntry[] {
    const localPlayer = this.getLocalPlayer();
    const revengeId = localPlayer?.revengeTargetId || null;

    const entries: LeaderboardEntry[] = this.karts
      .filter((k) => k.activeSlot)
      .map((k) => ({
        id: k.id,
        name: k.name,
        color: k.color,
        isPlayer: k.isPlayer,
        isRevengeTarget: revengeId !== null && k.id === revengeId,
        kills: k.kills,
        deaths: k.deaths,
        netScore: k.kills * 2 - k.deaths,
        rank: 1,
        alive: k.alive,
        frozen: k.frozenTimer > 0,
      }));

    entries.sort((a, b) => {
      if (b.netScore !== a.netScore) return b.netScore - a.netScore;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      if (a.isPlayer !== b.isPlayer) return a.isPlayer ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    for (let i = 0; i < entries.length; i++) {
      entries[i].rank = i + 1;
    }
    return entries;
  }

  private emitHud() {
    const player = this.getLocalPlayer();
    const leaderboard = this.getSortedLeaderboard();
    const playerEntry = leaderboard.find((e) => e.isPlayer);

    // Project red lock-on reticle onto screen if player holds Homing Missile or Tri-Barrel Rapid Gun
    let lockReticle: LockReticle | null = null;
    if (
      this.phase === 'playing' &&
      player &&
      player.alive &&
      (player.weapon === 'homing_missile' || player.weapon === 'rapid_gun')
    ) {
      const locked = this.findHomingTarget(player);
      if (locked) {
        _v2.set(locked.pos.x, locked.pos.y + 1.3, locked.pos.z);
        _v2.project(this.camera);
        if (_v2.z < 1 && _v2.x >= -0.95 && _v2.x <= 0.95 && _v2.y >= -0.95 && _v2.y <= 0.95) {
          lockReticle = {
            x: (_v2.x * 0.5 + 0.5),
            y: (-_v2.y * 0.5 + 0.5),
            targetName: locked.name,
          };
        }
      }
    }

    let nuclearStrikeRemaining = 0;
    for (let i = 0; i < this.nuclearStrikes.length; i++) {
      const rem = Math.max(0, this.nuclearStrikes[i].duration - this.nuclearStrikes[i].age);
      if (rem > nuclearStrikeRemaining) nuclearStrikeRemaining = rem;
    }

    const activeKarts = this.karts.filter((k) => k.activeSlot);
    const humanCount = activeKarts.filter((k) => k.isHuman).length;
    const botCount = activeKarts.length - humanCount;
    const revengeTargetId = player?.revengeTargetId ?? null;
    const revengeKart = revengeTargetId
      ? this.karts.find((k) => k.id === revengeTargetId) || null
      : null;

    this.onHudUpdate({
      phase: this.phase,
      currentMap: this.currentMap,
      countdownValue: Math.ceil(this.countdownTimer),
      timeRemaining: this.timeRemaining,
      playerHp: player ? player.hp : 0,
      playerMaxHp: MAX_HP,
      playerWeapon: player ? player.weapon : null,
      playerAmmo: player ? player.ammo : 0,
      playerSawShieldRemaining: player ? player.sawShieldTimer : 0,
      playerSpeedKmh: player ? Math.round(Math.abs(player.speed) * 2.9) : 0,
      playerFrozenRemaining: player ? player.frozenTimer : 0,
      playerAlive: player ? player.alive : false,
      playerRespawnRemaining: player ? player.respawnTimer : 0,
      playerSpawnShieldRemaining: player ? player.spawnShieldTimer : 0,
      playerDeathReason: player ? player.deathReason : '',
      playerLastKillerName: player ? player.lastKillerName : null,
      playerKillerAlertRemaining: this.localKillerAlertTimer,
      playerRevengeTargetId: revengeTargetId,
      playerRevengeTargetName: revengeKart ? revengeKart.name : null,
      playerRevenges: player ? player.revenges : 0,
      playerRank: playerEntry ? playerEntry.rank : 1,
      playerKills: player ? player.kills : 0,
      playerDeaths: player ? player.deaths : 0,
      playerNetScore: player ? player.kills * 2 - player.deaths : 0,
      nuclearStrikeRemaining,
      lockReticle,
      leaderboard,
      killFeed: [...this.killFeed],
      bannerMessage: this.bannerMessage,
      localSlotIndex: this.localPlayerSlot,
      humanCount,
      botCount,
      slots: this.getRoomSlots(),
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);

    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    soundEngine.updateEngineHum(0, false);

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
        else m.material?.dispose();
      }
    });

    for (const k of this.karts) {
      k.overheadTex.dispose();
    }
    this.textures.dispose();
    this.pmremEnv.dispose();
    this.iceOrbGeo.dispose();
    this.iceOrbMat.dispose();
    this.bulletGeo.dispose();
    this.bulletMat.dispose();
    this.particleBoxGeo.dispose();
    this.particleTetraGeo.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}

// Keep unused vector helper referenced cleanly if needed
void _v2;
void _v3;
