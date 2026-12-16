import * as THREE from 'three';
import {
  addBoxCollider,
  addRampMeshToGroup,
  ARENA_HALF_EXTENT,
  ArenaData,
  BoxCollider,
  BoxSpawnPoint,
  createArenaHelpers,
  ensureClearPoint,
  KartSpawnPoint,
  PillarCollider,
  PlateauZone,
  RampZone,
} from '../arenaCore';
import { ProceduralTextures } from '../textures';

export function buildShippingPortArena(textures: ProceduralTextures): ArenaData {
  const group = new THREE.Group();
  const pillars: PillarCollider[] = [];
  const boxes: BoxCollider[] = [];
  const ramps: RampZone[] = [];
  const plateaus: PlateauZone[] = [];
  const torchFlames: THREE.Mesh[] = [];
  const bannerMeshes: THREE.Mesh[] = [];

  const dockMat = new THREE.MeshPhysicalMaterial({
    map: textures.asphaltFloor,
    bumpMap: textures.stoneBump,
    bumpScale: 0.03,
    roughness: 0.56,
    metalness: 0.12,
  });

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.8,
    metalness: 0.1,
  });

  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x0369a1,
    roughness: 0.14,
    metalness: 0.42,
    clearcoat: 0.85,
  });

  const steelYellowMat = new THREE.MeshPhysicalMaterial({
    color: 0xfacc15,
    roughness: 0.35,
    metalness: 0.65,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.45,
    metalness: 0.3,
  });

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const containerColors = [
    0xdc2626, // Crimson Red
    0x2563eb, // Cobalt Blue
    0x059669, // Cargo Green
    0xea580c, // Industrial Orange
    0x0891b2, // Teal
    0xca8a04, // Mustard Yellow
  ];
  const containerMats = containerColors.map(
    (c) =>
      new THREE.MeshStandardMaterial({
        map: textures.corrugatedMetal,
        color: c,
        roughness: 0.46,
        metalness: 0.38,
      })
  );

  // 1. Vast Ocean surrounding the 420m x 420m Waterfront Dock
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), oceanMat);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = -1.8;
  group.add(ocean);

  // Distant Cargo Ships moored off the dock edge
  for (const [sx, sz, rot] of [
    [-265, -80, 0],
    [270, 90, Math.PI],
    [40, -275, Math.PI / 2],
  ] as Array<[number, number, number]>) {
    const ship = new THREE.Group();
    ship.position.set(sx, 0, sz);
    ship.rotation.y = rot;
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(34, 16, 130),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.4 })
    );
    hull.position.y = 5;
    ship.add(hull);
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(26, 22, 18),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 })
    );
    bridge.position.set(0, 22, -45);
    ship.add(bridge);
    for (let c = 0; c < 4; c++) {
      const stack = new THREE.Mesh(
        new THREE.BoxGeometry(24, 10, 18),
        containerMats[c % containerMats.length]
      );
      stack.position.set(0, 18, -10 + c * 22);
      ship.add(stack);
    }
    group.add(ship);
  }

  // 2. Main 420m x 420m Dock Platform + Yellow Safety Lanes
  const dockDeck = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_HALF_EXTENT * 2 + 8, 2.2, ARENA_HALF_EXTENT * 2 + 8),
    dockMat
  );
  dockDeck.position.y = -1.1;
  dockDeck.receiveShadow = true;
  group.add(dockDeck);

  // Painted Dock Safety Lines
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  for (const pos of [-110, 0, 110]) {
    const hLine = new THREE.Mesh(new THREE.PlaneGeometry(390, 1.4), lineMat);
    hLine.rotation.x = -Math.PI / 2;
    hLine.position.set(0, 0.02, pos);
    group.add(hLine);

    const vLine = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 390), lineMat);
    vLine.rotation.x = -Math.PI / 2;
    vLine.position.set(pos, 0.02, 0);
    group.add(vLine);
  }

  // Dock Perimeter Jersey Concrete Barriers + Bollards
  const wallLen = ARENA_HALF_EXTENT * 2 + 4;
  for (const [bx, bz, w, d] of [
    [0, -ARENA_HALF_EXTENT - 1.5, wallLen, 3],
    [0, ARENA_HALF_EXTENT + 1.5, wallLen, 3],
    [-ARENA_HALF_EXTENT - 1.5, 0, 3, wallLen],
    [ARENA_HALF_EXTENT + 1.5, 0, 3, wallLen],
  ] as Array<[number, number, number, number]>) {
    const barrier = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, d), concreteMat);
    barrier.position.set(bx, 1.6, bz);
    barrier.castShadow = true;
    barrier.receiveShadow = true;
    group.add(barrier);
  }

  // 3. Tactical Maze of Colorful Shipping Containers (4-part stacks with corner posts & roof trim)
  const addContainerBlock = (
    cx: number,
    cz: number,
    len: number,
    wid: number,
    levels: number,
    rotY: number,
    colorIdx: number
  ) => {
    const hPerLevel = 4.6;
    const totalH = levels * hPerLevel;
    addBoxCollider(boxes, cx, cz, len, wid, totalH, rotY);

    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = rotY;

    for (let lv = 0; lv < levels; lv++) {
      const mat = containerMats[(colorIdx + lv * 2) % containerMats.length];
      const box = new THREE.Mesh(new THREE.BoxGeometry(len, hPerLevel - 0.15, wid), mat);
      box.position.y = lv * hPerLevel + hPerLevel * 0.5;
      box.castShadow = true;
      box.receiveShadow = true;
      g.add(box);

      // Steel corner framing accents
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(len + 0.25, 0.35, wid + 0.25),
        concreteMat
      );
      frame.position.y = lv * hPerLevel + hPerLevel - 0.1;
      g.add(frame);
    }
    group.add(g);
  };

  // Tactical Grid Maze with wide 22-30m drifting channels between container rows!
  const containerLayout: Array<[number, number, number, number, number, number, number]> = [
    // Inner quadrant maze blocks
    [-46, -46, 26, 7.5, 2, 0, 0],
    [46, -46, 26, 7.5, 2, 0, 1],
    [-46, 46, 26, 7.5, 2, 0, 2],
    [46, 46, 26, 7.5, 2, 0, 3],
    // Perpendicular chicane walls
    [-82, -18, 7.5, 28, 2, 0, 4],
    [82, 18, 7.5, 28, 2, 0, 5],
    [-18, 84, 28, 7.5, 1, 0, 1],
    [18, -84, 28, 7.5, 1, 0, 0],
    // Mid-outer tactical stacks (angled & straight corridors)
    [-135, -72, 32, 8.0, 2, 0.35, 2],
    [135, -72, 32, 8.0, 2, -0.35, 3],
    [-135, 72, 32, 8.0, 2, -0.35, 0],
    [135, 72, 32, 8.0, 2, 0.35, 4],
    [-72, -142, 34, 8.0, 2, 0, 5],
    [72, -142, 34, 8.0, 2, 0, 1],
    [-72, 142, 34, 8.0, 2, 0, 3],
    [72, 142, 34, 8.0, 2, 0, 2],
    // Outer flank container depots
    [-165, 0, 8.5, 36, 2, 0, 0],
    [165, 0, 8.5, 36, 2, 0, 1],
    [0, -165, 36, 8.5, 2, 0, 4],
    [0, 165, 36, 8.5, 2, 0, 5],
  ];

  for (const [cx, cz, len, wid, lv, rot, col] of containerLayout) {
    addContainerBlock(cx, cz, len, wid, lv, rot, col);
  }

  // 4. Giant Overhead Port Gantry Cranes (legs placed clear of lanes, high crossbeams overhead)
  for (const [gx, gz, rotY] of [
    [-108, -108, 0],
    [108, 108, 0],
    [-108, 108, Math.PI / 2],
    [108, -108, Math.PI / 2],
  ] as Array<[number, number, number]>) {
    const crane = new THREE.Group();
    crane.position.set(gx, 0, gz);
    crane.rotation.y = rotY;

    for (const lx of [-18, 18]) {
      for (const lz of [-10, 10]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(2.4, 34, 2.4), steelYellowMat);
        leg.position.set(lx, 17, lz);
        leg.castShadow = true;
        crane.add(leg);
        // Compute world position for pillar collider
        const wx = gx + lx * Math.cos(rotY) + lz * Math.sin(rotY);
        const wz = gz - lx * Math.sin(rotY) + lz * Math.cos(rotY);
        pillars.push({ x: wx, z: wz, radius: 1.8 });
      }
    }
    const boom = new THREE.Mesh(new THREE.BoxGeometry(46, 3.5, 24), steelYellowMat);
    boom.position.y = 35;
    crane.add(boom);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 8), hazardMat);
    cabin.position.set(0, 31, 0);
    crane.add(cabin);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), beaconMat);
    beacon.position.set(0, 38, 0);
    crane.add(beacon);
    torchFlames.push(beacon);

    group.add(crane);
  }

  // 5. Central Loading Dock Platform + 4 Steel Ramps
  const DOCK_H = 3.2;
  const DOCK_HALF = 16;
  plateaus.push({ cx: 0, cz: 0, halfW: DOCK_HALF, halfD: DOCK_HALF, height: DOCK_H });
  const centerPlat = new THREE.Mesh(
    new THREE.BoxGeometry(DOCK_HALF * 2, DOCK_H, DOCK_HALF * 2),
    concreteMat
  );
  centerPlat.position.y = DOCK_H * 0.5;
  centerPlat.receiveShadow = true;
  group.add(centerPlat);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const ox = Math.cos(a);
    const oz = Math.sin(a);
    addRampMeshToGroup(
      group,
      ramps,
      {
        cx: ox * (DOCK_HALF + 11),
        cz: oz * (DOCK_HALF + 11),
        dirX: -ox,
        dirZ: -oz,
        rightX: oz,
        rightZ: -ox,
        halfLen: 11.5,
        halfWidth: 6.2,
        baseHeight: 0,
        peakHeight: DOCK_H,
      },
      concreteMat,
      steelYellowMat
    );
  }

  // 4 Outer Steel Jump Ramps in mid-lanes
  for (const [rx, rz, dx, dz] of [
    [0, -112, 1, 0],
    [0, 112, -1, 0],
    [-112, 0, 0, -1],
    [112, 0, 0, 1],
  ] as Array<[number, number, number, number]>) {
    addRampMeshToGroup(
      group,
      ramps,
      {
        cx: rx,
        cz: rz,
        dirX: dx,
        dirZ: dz,
        rightX: -dz,
        rightZ: dx,
        halfLen: 9.5,
        halfWidth: 5.5,
        baseHeight: 0,
        peakHeight: 3.6,
        isOneWayDrop: true,
      },
      concreteMat,
      hazardMat
    );
  }

  // 6. 24 Mystery Box Spawns across tactical corridors
  const rawBoxCoords: Array<[number, number, number]> = [
    [-8, DOCK_H, -8],
    [8, DOCK_H, 8],
    [0, 0, -52],
    [0, 0, 52],
    [-52, 0, 0],
    [52, 0, 0],
    [-64, 0, -64],
    [64, 0, -64],
    [-64, 0, 64],
    [64, 0, 64],
    [-110, 0, -36],
    [110, 0, 36],
    [-36, 0, 110],
    [36, 0, -110],
    [-135, 0, 0],
    [135, 0, 0],
    [0, 0, -135],
    [0, 0, 135],
    [-145, 0, -145],
    [145, 0, -145],
    [-145, 0, 145],
    [145, 0, 145],
    [-186, 0, -90],
    [186, 0, 90],
  ];

  const boxSpawns: BoxSpawnPoint[] = rawBoxCoords.map(([x, y, z]) => {
    if (y > 0) return { x, y, z };
    const safe = ensureClearPoint(x, z, 4.2, pillars, boxes, false, ARENA_HALF_EXTENT);
    return { x: safe.x, y, z: safe.z };
  });

  // 7. 10 Kart Spawns
  const kartSpawns: KartSpawnPoint[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = 178;
    const safe = ensureClearPoint(
      Math.cos(a) * r,
      Math.sin(a) * r,
      5.0,
      pillars,
      boxes,
      false,
      ARENA_HALF_EXTENT
    );
    kartSpawns.push({ x: safe.x, y: 0, z: safe.z, yaw: Math.atan2(-safe.x, -safe.z) });
  }

  const helpers = createArenaHelpers({
    isCircular: false,
    bound: ARENA_HALF_EXTENT,
    pillars,
    boxes,
    ramps,
    plateaus,
  });

  return {
    id: 'shipping_port',
    name: 'Shipping Port',
    halfExtent: ARENA_HALF_EXTENT,
    isCircular: false,
    group,
    pillars,
    boxes,
    ramps,
    boxSpawns,
    kartSpawns,
    torchFlames,
    bannerMeshes,
    atmosphere: {
      skyTop: '#0284c7',
      skyMid: '#38bdf8',
      skyHorizon: '#bae6fd',
      fogColor: 0xaadcf7,
      fogDensity: 0.002,
      hemiSky: 0xe0f2fe,
      hemiGround: 0x1e3a5f,
      hemiIntensity: 0.85,
      sunColor: 0xfff8e7,
      sunIntensity: 1.75,
      rimColor: 0x38bdf8,
    },
    ...helpers,
  };
}
