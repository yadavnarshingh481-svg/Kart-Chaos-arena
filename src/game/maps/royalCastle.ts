import * as THREE from 'three';
import {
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

export function buildRoyalCastleArena(textures: ProceduralTextures): ArenaData {
  const group = new THREE.Group();
  const pillars: PillarCollider[] = [];
  const boxes: BoxCollider[] = [];
  const ramps: RampZone[] = [];
  const plateaus: PlateauZone[] = [];
  const torchFlames: THREE.Mesh[] = [];
  const bannerMeshes: THREE.Mesh[] = [];

  const DAIS_RADIUS = 26;
  const DAIS_HEIGHT = 4.2;

  const floorMat = new THREE.MeshPhysicalMaterial({
    map: textures.stoneFloor,
    bumpMap: textures.stoneBump,
    bumpScale: 0.065,
    roughness: 0.44,
    metalness: 0.14,
    clearcoat: 0.28,
    clearcoatRoughness: 0.36,
    envMapIntensity: 1.25,
  });

  const wallStoneMat = new THREE.MeshStandardMaterial({
    map: textures.castleWall,
    bumpMap: textures.stoneBump,
    bumpScale: 0.04,
    roughness: 0.78,
    metalness: 0.08,
  });

  const darkSlateMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.52,
    metalness: 0.35,
  });

  const goldTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0xfacc15,
    roughness: 0.16,
    metalness: 0.94,
    anisotropy: 0.75,
    clearcoat: 0.55,
    envMapIntensity: 1.5,
  });

  const neonCyanMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x06b6d4,
    emissiveIntensity: 2.2,
    roughness: 0.15,
    metalness: 0.2,
  });

  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grassGround,
    roughness: 0.92,
    metalness: 0,
  });

  const bannerMat = new THREE.MeshStandardMaterial({
    map: textures.banner,
    roughness: 0.72,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  const ironMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e293b,
    roughness: 0.24,
    metalness: 0.9,
    anisotropy: 0.65,
    envMapIntensity: 1.35,
  });

  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9800 });

  // 1. Vast Outer Royal Grounds + Moat + Distant Mega Keep (420m+ expanse)
  const outerGround = new THREE.Mesh(new THREE.CircleGeometry(720, 56), grassMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.35;
  outerGround.receiveShadow = true;
  group.add(outerGround);

  const moatGeo = new THREE.RingGeometry(ARENA_RADIUS + 6, ARENA_RADIUS + 34, 64);
  moatGeo.rotateX(-Math.PI / 2);
  const moat = new THREE.Mesh(
    moatGeo,
    new THREE.MeshStandardMaterial({ color: 0x1d4e6b, roughness: 0.14, metalness: 0.35 })
  );
  moat.position.y = -0.22;
  group.add(moat);

  const hillMat = new THREE.MeshStandardMaterial({ color: 0x3b6641, roughness: 0.92 });
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2 + 0.18;
    const dist = 340 + (i % 3) * 60;
    const hRad = 52 + (i % 4) * 18;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(hRad, 44 + (i % 3) * 16, 8), hillMat);
    hill.position.set(Math.cos(angle) * dist, 15, Math.sin(angle) * dist);
    hill.scale.set(1.5, 1, 1.15);
    group.add(hill);
  }

  // Grand North Keep Citadel beyond perimeter
  const keepGroup = new THREE.Group();
  keepGroup.position.set(0, 0, -290);
  const keepBase = new THREE.Mesh(new THREE.BoxGeometry(92, 65, 60), wallStoneMat);
  keepBase.position.y = 32.5;
  keepGroup.add(keepBase);
  for (const sx of [-42, 42]) {
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 90, 12), wallStoneMat);
    spire.position.set(sx, 45, 22);
    keepGroup.add(spire);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(15, 28, 12), darkSlateMat);
    roof.position.set(sx, 102, 22);
    keepGroup.add(roof);
  }
  const centerSpire = new THREE.Mesh(new THREE.CylinderGeometry(14, 16, 115, 12), wallStoneMat);
  centerSpire.position.set(0, 57.5, 0);
  keepGroup.add(centerSpire);
  const centerRoof = new THREE.Mesh(new THREE.ConeGeometry(19, 36, 12), darkSlateMat);
  centerRoof.position.set(0, 132, 0);
  keepGroup.add(centerRoof);
  group.add(keepGroup);

  // 2. Main 420m Stone Fortress Courtyard Floor
  const arenaFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(ARENA_RADIUS + 2, ARENA_RADIUS + 2, 0.4, 64),
    floorMat
  );
  arenaFloor.position.y = -0.2;
  arenaFloor.receiveShadow = true;
  group.add(arenaFloor);

  for (const r of [68, 128, 174]) {
    const ringGeo = new THREE.RingGeometry(r, r + 1.6, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, goldTrimMat);
    ring.position.y = 0.025;
    ring.receiveShadow = true;
    group.add(ring);
  }

  const neonTrackGeo = new THREE.RingGeometry(102, 103.2, 64);
  neonTrackGeo.rotateX(-Math.PI / 2);
  const neonTrack = new THREE.Mesh(neonTrackGeo, neonCyanMat);
  neonTrack.position.y = 0.03;
  group.add(neonTrack);

  // 3. Central Fortress Dais + 4 Wide Stone Bridges (Ramps)
  plateaus.push({ cx: 0, cz: 0, radius: DAIS_RADIUS, height: DAIS_HEIGHT });

  const daisMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(DAIS_RADIUS, DAIS_RADIUS + 1.2, DAIS_HEIGHT, 24),
    wallStoneMat
  );
  daisMesh.position.y = DAIS_HEIGHT / 2;
  daisMesh.castShadow = true;
  daisMesh.receiveShadow = true;
  group.add(daisMesh);

  const daisTop = new THREE.Mesh(
    new THREE.CylinderGeometry(DAIS_RADIUS - 0.2, DAIS_RADIUS - 0.2, 0.14, 24),
    floorMat
  );
  daisTop.position.y = DAIS_HEIGHT - 0.03;
  daisTop.receiveShadow = true;
  group.add(daisTop);

  const daisRim = new THREE.Mesh(
    new THREE.TorusGeometry(DAIS_RADIUS - 0.25, 0.35, 8, 48),
    goldTrimMat
  );
  daisRim.rotation.x = Math.PI / 2;
  daisRim.position.y = DAIS_HEIGHT + 0.05;
  group.add(daisRim);

  const daisNeon = new THREE.Mesh(new THREE.RingGeometry(8.5, 9.3, 36), neonCyanMat);
  daisNeon.rotation.x = -Math.PI / 2;
  daisNeon.position.y = DAIS_HEIGHT + 0.06;
  group.add(daisNeon);

  // 4 Wide Royal Bridge Ramps leading to Dais
  const bridgeLen = 34;
  const bridgeHalfW = 7.5;
  const bridgeMidR = DAIS_RADIUS + bridgeLen * 0.5 - 0.8;
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const outX = Math.cos(angle);
    const outZ = Math.sin(angle);
    const dirX = -outX;
    const dirZ = -outZ;
    addRampMeshToGroup(
      group,
      ramps,
      {
        cx: outX * bridgeMidR,
        cz: outZ * bridgeMidR,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
        halfLen: bridgeLen * 0.5,
        halfWidth: bridgeHalfW,
        baseHeight: 0,
        peakHeight: DAIS_HEIGHT,
      },
      floorMat,
      goldTrimMat
    );
  }

  // 4 Outer Wide Launch Ramps (r = 128)
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const r = 128;
    const dirX = -Math.sin(angle);
    const dirZ = Math.cos(angle);
    addRampMeshToGroup(
      group,
      ramps,
      {
        cx: Math.cos(angle) * r,
        cz: Math.sin(angle) * r,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
        halfLen: 11,
        halfWidth: 6.5,
        baseHeight: 0,
        peakHeight: 4.2,
        isOneWayDrop: true,
      },
      floorMat,
      goldTrimMat
    );
  }

  // 4. Composite Grand Courtyard Towers / Pillars
  const createPillar = (x: number, z: number, radius: number, angleFacingCenter: number) => {
    pillars.push({ x, z, radius });
    const pGroup = new THREE.Group();
    pGroup.position.set(x, 0, z);

    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.08, radius * 1.18, 1.8, 8),
      wallStoneMat
    );
    plinth.position.y = 0.9;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    pGroup.add(plinth);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.84, radius * 0.92, 13.5, 12),
      wallStoneMat
    );
    shaft.position.y = 8.4;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pGroup.add(shaft);

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.9, 0.25, 8, 16),
      goldTrimMat
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 14.8;
    pGroup.add(collar);

    const capital = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.18, radius * 0.86, 2.2, 8),
      wallStoneMat
    );
    capital.position.y = 16.0;
    capital.castShadow = true;
    pGroup.add(capital);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(radius * 1.25, 4.5, 8), darkSlateMat);
    roof.position.y = 19.3;
    pGroup.add(roof);

    const banner = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 5.6, 1, 4), bannerMat);
    const bx = Math.cos(angleFacingCenter) * (radius * 0.9 + 0.2);
    const bz = Math.sin(angleFacingCenter) * (radius * 0.9 + 0.2);
    banner.position.set(bx, 10.5, bz);
    banner.rotation.y = Math.atan2(bx, bz);
    pGroup.add(banner);
    bannerMeshes.push(banner);

    const tx = -Math.cos(angleFacingCenter) * (radius * 0.94 + 0.5);
    const tz = -Math.sin(angleFacingCenter) * (radius * 0.94 + 0.5);
    const bowl = new THREE.Mesh(new THREE.ConeGeometry(0.65, 0.9, 8), ironMat);
    bowl.rotation.x = Math.PI;
    bowl.position.set(tx, 8.8, tz);
    pGroup.add(bowl);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.2, 7), flameMat);
    flame.position.set(tx, 9.7, tz);
    pGroup.add(flame);
    torchFlames.push(flame);

    group.add(pGroup);
  };

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    createPillar(Math.cos(a) * 76, Math.sin(a) * 76, 4.2, a + Math.PI);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    createPillar(Math.cos(a) * 150, Math.sin(a) * 150, 4.6, a + Math.PI);
  }

  // 5. Perimeter Castle Battlement Walls & 12 Grand Watchtowers
  const wallSegs = 48;
  const wallRadius = ARENA_RADIUS + 3.0;
  const segArc = (Math.PI * 2 * wallRadius) / wallSegs;
  for (let i = 0; i < wallSegs; i++) {
    const a = (i / wallSegs) * Math.PI * 2;
    const wx = Math.cos(a) * wallRadius;
    const wz = Math.sin(a) * wallRadius;

    const wallBlock = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 11, segArc + 0.8),
      wallStoneMat
    );
    wallBlock.position.set(wx, 5.5, wz);
    wallBlock.rotation.y = -a;
    wallBlock.castShadow = true;
    wallBlock.receiveShadow = true;
    group.add(wallBlock);

    const merlon = new THREE.Mesh(new THREE.BoxGeometry(5.8, 3.0, segArc * 0.45), wallStoneMat);
    merlon.position.set(wx, 12.5, wz);
    merlon.rotation.y = -a;
    group.add(merlon);
  }

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tx = Math.cos(a) * (wallRadius + 3.0);
    const tz = Math.sin(a) * (wallRadius + 3.0);
    const tower = new THREE.Group();
    tower.position.set(tx, 0, tz);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 8.2, 26, 12), wallStoneMat);
    body.position.y = 13;
    body.castShadow = true;
    tower.add(body);

    const trim = new THREE.Mesh(new THREE.TorusGeometry(7.4, 0.4, 8, 24), goldTrimMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 25.6;
    tower.add(trim);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(9.0, 12, 12), darkSlateMat);
    roof.position.y = 32;
    tower.add(roof);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 8), goldTrimMat);
    finial.position.y = 38.4;
    tower.add(finial);

    group.add(tower);
  }

  // 6. 24 Mystery Box Spawns across Dais, Bridges & Outer Courtyard
  const rawBoxCoords: Array<[number, number, number]> = [
    [-12, DAIS_HEIGHT, 0],
    [12, DAIS_HEIGHT, 0],
    [0, DAIS_HEIGHT, -12],
    [0, DAIS_HEIGHT, 12],
    [0, 0, -78],
    [0, 0, 78],
    [-78, 0, 0],
    [78, 0, 0],
    [52, 0, 52],
    [-52, 0, 52],
    [52, 0, -52],
    [-52, 0, -52],
    [108, 0, 0],
    [-108, 0, 0],
    [0, 0, 108],
    [0, 0, -108],
    [95, 0, 95],
    [-95, 0, 95],
    [95, 0, -95],
    [-95, 0, -95],
    [168, 0, 0],
    [-168, 0, 0],
    [0, 0, 168],
    [0, 0, -168],
  ];

  const boxSpawns: BoxSpawnPoint[] = rawBoxCoords.map(([x, y, z]) => {
    if (y > 0) return { x, y, z };
    const safe = ensureClearPoint(x, z, 4.0, pillars, boxes, true, ARENA_RADIUS);
    return { x: safe.x, y, z: safe.z };
  });

  // 7. 10 Kart Spawns around wide courtyard ring
  const kartSpawns: KartSpawnPoint[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i === 0 ? 172 : 165;
    const rawX = Math.cos(angle) * r;
    const rawZ = Math.sin(angle) * r;
    const safe = ensureClearPoint(rawX, rawZ, 4.5, pillars, boxes, true, ARENA_RADIUS);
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
    id: 'royal_castle',
    name: 'Royal Castle',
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
      skyTop: '#1d4ed8',
      skyMid: '#5b9bd5',
      skyHorizon: '#c4ddf2',
      fogColor: 0x99c2e8,
      fogDensity: 0.0022,
      hemiSky: 0xbbe0ff,
      hemiGround: 0x334155,
      hemiIntensity: 0.78,
      sunColor: 0xfff1d6,
      sunIntensity: 1.65,
      rimColor: 0x60a5fa,
    },
    ...helpers,
  };
}
