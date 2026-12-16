import * as THREE from 'three';
import {
  addBoxCollider,
  addRampMeshToGroup,
  ARENA_RADIUS,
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

export function buildHauntedGraveyardArena(textures: ProceduralTextures): ArenaData {
  const group = new THREE.Group();
  const pillars: PillarCollider[] = [];
  const boxes: BoxCollider[] = [];
  const ramps: RampZone[] = [];
  const plateaus: PlateauZone[] = [];
  const torchFlames: THREE.Mesh[] = [];
  const bannerMeshes: THREE.Mesh[] = [];

  const groundMat = new THREE.MeshStandardMaterial({
    map: textures.graveyardFloor,
    roughness: 0.92,
    metalness: 0.04,
  });

  const pathMat = new THREE.MeshPhysicalMaterial({
    map: textures.stoneFloor,
    bumpMap: textures.stoneBump,
    bumpScale: 0.05,
    color: 0x64748b,
    roughness: 0.52,
    metalness: 0.14,
  });

  const tombStoneMat = new THREE.MeshStandardMaterial({
    map: textures.castleWall,
    color: 0x6b7280,
    roughness: 0.85,
    metalness: 0.06,
  });

  const darkBarkMat = new THREE.MeshStandardMaterial({
    color: 0x2b211a,
    roughness: 0.95,
    metalness: 0.02,
  });

  const ironMat = new THREE.MeshPhysicalMaterial({
    color: 0x111827,
    roughness: 0.3,
    metalness: 0.88,
  });

  const eerieFlameMat = new THREE.MeshBasicMaterial({ color: 0x2dd4bf });
  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: 0x5eead4,
    emissive: 0x14b8a6,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  // 1. Dark Foggy Moor Expanse (650m outer ground + distant silhouette hills)
  const outerGround = new THREE.Mesh(new THREE.CircleGeometry(700, 48), groundMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.35;
  outerGround.receiveShadow = true;
  group.add(outerGround);

  const hillMat = new THREE.MeshStandardMaterial({ color: 0x162024, roughness: 0.95 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const d = 310 + (i % 3) * 55;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(65, 48, 7), hillMat);
    hill.position.set(Math.cos(a) * d, 16, Math.sin(a) * d);
    group.add(hill);
  }

  // Main 420m graveyard terrain
  const arenaFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(ARENA_RADIUS + 2, ARENA_RADIUS + 2, 0.4, 56),
    groundMat
  );
  arenaFloor.position.y = -0.2;
  arenaFloor.receiveShadow = true;
  group.add(arenaFloor);

  // Long Drifting Cobblestone Ring & Cross Paths
  for (const r of [68, 140]) {
    const ringGeo = new THREE.RingGeometry(r - 7, r + 7, 56);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, pathMat);
    ring.position.y = 0.02;
    ring.receiveShadow = true;
    group.add(ring);
  }

  for (let i = 0; i < 2; i++) {
    const cross = new THREE.Mesh(new THREE.PlaneGeometry(14, ARENA_RADIUS * 1.9), pathMat);
    cross.rotation.x = -Math.PI / 2;
    cross.rotation.z = (i * Math.PI) / 2;
    cross.position.y = 0.025;
    cross.receiveShadow = true;
    group.add(cross);
  }

  // 2. Central Haunted Crypt Plateau + 4 Ramps
  const CRYPT_H = 3.2;
  const CRYPT_HALF = 22;
  plateaus.push({ cx: 0, cz: 0, halfW: CRYPT_HALF, halfD: CRYPT_HALF, height: CRYPT_H });

  const cryptBase = new THREE.Mesh(
    new THREE.BoxGeometry(CRYPT_HALF * 2, CRYPT_H, CRYPT_HALF * 2),
    tombStoneMat
  );
  cryptBase.position.y = CRYPT_H * 0.5;
  cryptBase.castShadow = true;
  cryptBase.receiveShadow = true;
  group.add(cryptBase);

  // Central Haunted Shrine Pillar on top of Crypt Plateau
  pillars.push({ x: 0, z: 0, radius: 4.5, height: 18 });
  const shrineGroup = new THREE.Group();
  shrineGroup.position.set(0, CRYPT_H, 0);
  const shrineBody = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.4, 8.5, 8), tombStoneMat);
  shrineBody.position.y = 4.25;
  shrineBody.castShadow = true;
  shrineGroup.add(shrineBody);
  const shrineRoof = new THREE.Mesh(new THREE.ConeGeometry(5.2, 6.2, 8), ironMat);
  shrineRoof.position.y = 11.6;
  shrineGroup.add(shrineRoof);
  const shrineBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(1.5, 0), lanternGlowMat);
  shrineBeacon.position.y = 16.0;
  shrineGroup.add(shrineBeacon);
  group.add(shrineGroup);

  const rampLen = 28;
  const rampMid = CRYPT_HALF + rampLen * 0.5 - 0.5;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const ox = Math.cos(a);
    const oz = Math.sin(a);
    addRampMeshToGroup(
      group,
      ramps,
      {
        cx: ox * rampMid,
        cz: oz * rampMid,
        dirX: -ox,
        dirZ: -oz,
        rightX: oz,
        rightZ: -ox,
        halfLen: rampLen * 0.5,
        halfWidth: 6.5,
        baseHeight: 0,
        peakHeight: CRYPT_H,
      },
      pathMat,
      ironMat
    );
  }

  // 3. Composite Mausoleums & Giant Tombstones (3-5 part groups)
  const addMausoleum = (cx: number, cz: number, rotY: number) => {
    addBoxCollider(boxes, cx, cz, 11, 14, 10, rotY);
    const m = new THREE.Group();
    m.position.set(cx, 0, cz);
    m.rotation.y = rotY;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.0, 14.6), tombStoneMat);
    plinth.position.y = 0.5;
    m.add(plinth);

    const body = new THREE.Mesh(new THREE.BoxGeometry(10.2, 6.5, 13.2), tombStoneMat);
    body.position.y = 4.25;
    body.castShadow = true;
    body.receiveShadow = true;
    m.add(body);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(8.5, 4.8, 4), ironMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 9.9;
    m.add(roof);

    for (const side of [-1, 1]) {
      const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.4, 0.9), lanternGlowMat);
      lantern.position.set(side * 3.8, 4.5, 6.8);
      m.add(lantern);
      torchFlames.push(lantern);
    }

    group.add(m);
  };

  const mausoleumCoords: Array<[number, number, number]> = [
    [-95, -95, 0.4],
    [95, -95, -0.4],
    [-95, 95, -0.5],
    [95, 95, 0.5],
    [-150, 0, Math.PI / 2],
    [150, 0, Math.PI / 2],
    [0, -150, 0],
    [0, 150, 0],
  ];
  for (const [mx, mz, mr] of mausoleumCoords) {
    addMausoleum(mx, mz, mr);
  }

  // Giant Carved Tombstones & Stone Crosses scattered off the main drifting paths
  const addTombstone = (cx: number, cz: number, rotY: number, isCross: boolean) => {
    addBoxCollider(boxes, cx, cz, 5.2, 3.0, 7.0, rotY);
    const t = new THREE.Group();
    t.position.set(cx, 0, cz);
    t.rotation.y = rotY;

    const base = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.0, 3.0), tombStoneMat);
    base.position.y = 0.5;
    base.castShadow = true;
    t.add(base);

    const slab = new THREE.Mesh(new THREE.BoxGeometry(3.8, 5.0, 1.6), tombStoneMat);
    slab.position.y = 3.5;
    slab.castShadow = true;
    t.add(slab);

    if (isCross) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(5.0, 1.1, 1.3), tombStoneMat);
      arm.position.y = 4.6;
      t.add(arm);
    } else {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 1.6, 12), tombStoneMat);
      cap.rotation.x = Math.PI / 2;
      cap.position.y = 6.0;
      t.add(cap);
    }

    const candle = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.85, 6), eerieFlameMat);
    candle.position.set(0, 1.4, 1.1);
    t.add(candle);
    torchFlames.push(candle);

    group.add(t);
  };

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.22;
    const r = i % 2 === 0 ? 105 : 172;
    const tx = Math.cos(a) * r;
    const tz = Math.sin(a) * r;
    // Keep clear of main N/S/E/W straight paths
    if (Math.abs(tx) < 22 || Math.abs(tz) < 22) continue;
    addTombstone(tx, tz, a + Math.PI / 2, i % 3 === 0);
  }

  // 4. Gnarled Dead Trees (Composite multi-limb groups)
  const addDeadTree = (x: number, z: number, scale: number) => {
    pillars.push({ x, z, radius: 1.8 * scale });
    const tree = new THREE.Group();
    tree.position.set(x, 0, z);
    tree.scale.setScalar(scale);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.65, 10, 7), darkBarkMat);
    trunk.position.y = 5;
    trunk.castShadow = true;
    tree.add(trunk);

    for (let b = 0; b < 4; b++) {
      const ba = (b / 4) * Math.PI * 2 + x * 0.1;
      const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.7, 6.5, 6), darkBarkMat);
      limb.position.set(Math.cos(ba) * 2.2, 8.8 + (b % 2) * 1.4, Math.sin(ba) * 2.2);
      limb.rotation.z = -Math.cos(ba) * 0.85;
      limb.rotation.x = Math.sin(ba) * 0.85;
      limb.castShadow = true;
      tree.add(limb);
    }

    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), lanternGlowMat);
    lantern.position.set(1.8, 7.2, 0);
    tree.add(lantern);

    group.add(tree);
  };

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.11;
    const r = i % 2 === 0 ? 48 : 122;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.abs(x) < 18 || Math.abs(z) < 18) continue;
    addDeadTree(x, z, 1.1 + (i % 3) * 0.25);
  }

  // 5. Wrought-Iron Perimeter Fence & Stone Gate Posts
  const segs = 48;
  const wallR = ARENA_RADIUS + 2.5;
  const segArc = (Math.PI * 2 * wallR) / segs;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const wx = Math.cos(a) * wallR;
    const wz = Math.sin(a) * wallR;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(2.2, 5.5, segArc + 0.4), ironMat);
    wall.position.set(wx, 2.75, wz);
    wall.rotation.y = -a;
    group.add(wall);

    if (i % 3 === 0) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(4.2, 10.5, 4.2), tombStoneMat);
      post.position.set(wx, 5.25, wz);
      group.add(post);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 8), lanternGlowMat);
      lamp.position.set(wx, 11.4, wz);
      group.add(lamp);
    }
  }

  // 6. 24 Mystery Box Spawns along long drifting paths
  const rawBoxes: Array<[number, number, number]> = [
    [-10, CRYPT_H, 10],
    [10, CRYPT_H, -10],
    [0, 0, -68],
    [0, 0, 68],
    [-68, 0, 0],
    [68, 0, 0],
    [48, 0, 48],
    [-48, 0, 48],
    [48, 0, -48],
    [-48, 0, -48],
    [0, 0, -140],
    [0, 0, 140],
    [-140, 0, 0],
    [140, 0, 0],
    [99, 0, 99],
    [-99, 0, 99],
    [99, 0, -99],
    [-99, 0, -99],
    [176, 0, 0],
    [-176, 0, 0],
    [0, 0, 176],
    [0, 0, -176],
    [125, 0, 62],
    [-125, 0, -62],
  ];

  const boxSpawns: BoxSpawnPoint[] = rawBoxes.map(([x, y, z]) => {
    if (y > 0) return { x, y, z };
    const safe = ensureClearPoint(x, z, 4.2, pillars, boxes, true, ARENA_RADIUS);
    return { x: safe.x, y, z: safe.z };
  });

  // 7. 10 Kart Spawns
  const kartSpawns: KartSpawnPoint[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = 168;
    const safe = ensureClearPoint(
      Math.cos(a) * r,
      Math.sin(a) * r,
      4.8,
      pillars,
      boxes,
      true,
      ARENA_RADIUS
    );
    kartSpawns.push({ x: safe.x, y: 0, z: safe.z, yaw: Math.atan2(-safe.x, -safe.z) });
  }

  const helpers = createArenaHelpers({
    isCircular: true,
    bound: ARENA_RADIUS,
    pillars,
    boxes,
    ramps,
    plateaus,
  });

  return {
    id: 'haunted_graveyard',
    name: 'Haunted Graveyard',
    halfExtent: ARENA_RADIUS,
    isCircular: true,
    group,
    pillars,
    boxes,
    ramps,
    boxSpawns,
    kartSpawns,
    torchFlames,
    bannerMeshes,
    atmosphere: {
      skyTop: '#070b19',
      skyMid: '#132436',
      skyHorizon: '#233c47',
      fogColor: 0x1a2e38,
      fogDensity: 0.0042,
      hemiSky: 0x6ee7b7,
      hemiGround: 0x1e293b,
      hemiIntensity: 0.62,
      sunColor: 0xbae6fd,
      sunIntensity: 1.25,
      rimColor: 0x2dd4bf,
    },
    ...helpers,
  };
}
