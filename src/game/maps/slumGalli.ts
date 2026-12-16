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

export function buildSlumGalliArena(textures: ProceduralTextures): ArenaData {
  const group = new THREE.Group();
  const pillars: PillarCollider[] = [];
  const boxes: BoxCollider[] = [];
  const ramps: RampZone[] = [];
  const plateaus: PlateauZone[] = [];
  const torchFlames: THREE.Mesh[] = [];
  const bannerMeshes: THREE.Mesh[] = [];

  const streetMat = new THREE.MeshPhysicalMaterial({
    map: textures.slumGround,
    bumpMap: textures.stoneBump,
    bumpScale: 0.045,
    roughness: 0.74,
    metalness: 0.06,
  });

  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltFloor,
    roughness: 0.68,
    metalness: 0.08,
  });

  const roofTinMat = new THREE.MeshPhysicalMaterial({
    color: 0x64748b,
    roughness: 0.42,
    metalness: 0.62,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x3f2e21,
    roughness: 0.85,
  });

  const waterTankMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.2,
  });

  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

  const houseColors = [
    0xe07a5f, // Terracotta
    0xf2cc8f, // Warm Ochre
    0x60a5fa, // Chalk Blue
    0x34d399, // Mint Green
    0xfb7185, // Coral Pink
    0xe2e8f0, // Limewash White
    0xfbbf24, // Marigold
  ];
  const wallMats = houseColors.map(
    (c) =>
      new THREE.MeshStandardMaterial({
        map: textures.stuccoWall,
        color: c,
        roughness: 0.82,
        metalness: 0.04,
      })
  );

  // 1. Sprawling City Outskirts + Main 420m x 420m Galli Neighborhood Pavement
  const outerGround = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), streetMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.35;
  group.add(outerGround);

  const arenaFloor = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_HALF_EXTENT * 2 + 6, 0.5, ARENA_HALF_EXTENT * 2 + 6),
    streetMat
  );
  arenaFloor.position.y = -0.25;
  arenaFloor.receiveShadow = true;
  group.add(arenaFloor);

  // Main Cross Bazaar Roads cutting cleanly across the 420m neighborhood
  for (const rot of [0, Math.PI / 2]) {
    const mainRoad = new THREE.Mesh(new THREE.PlaneGeometry(24, ARENA_HALF_EXTENT * 2), roadMat);
    mainRoad.rotation.x = -Math.PI / 2;
    mainRoad.rotation.z = rot;
    mainRoad.position.y = 0.02;
    mainRoad.receiveShadow = true;
    group.add(mainRoad);
  }

  // Perimeter Brick Boundary Walls
  const bLen = ARENA_HALF_EXTENT * 2 + 4;
  for (const [bx, bz, w, d] of [
    [0, -ARENA_HALF_EXTENT - 1.5, bLen, 3.5],
    [0, ARENA_HALF_EXTENT + 1.5, bLen, 3.5],
    [-ARENA_HALF_EXTENT - 1.5, 0, 3.5, bLen],
    [ARENA_HALF_EXTENT + 1.5, 0, 3.5, bLen],
  ] as Array<[number, number, number, number]>) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 9, d), wallMats[0]);
    wall.position.set(bx, 4.5, bz);
    wall.castShadow = true;
    group.add(wall);
  }

  // 2. Closely-Packed Multi-Story Neighborhood Houses (Composite 5-part structures)
  const addSlumHouse = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    floors: number,
    colorIdx: number
  ) => {
    const h = floors * 5.2 + 2.5;
    addBoxCollider(boxes, cx, cz, w, d, h, 0);

    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Lower floor
    const mat1 = wallMats[colorIdx % wallMats.length];
    const body1 = new THREE.Mesh(new THREE.BoxGeometry(w, 5.4, d), mat1);
    body1.position.y = 2.7;
    body1.castShadow = true;
    body1.receiveShadow = true;
    g.add(body1);

    // Upper floor (slightly offset / different paint color for authentic stacked look)
    if (floors >= 2) {
      const mat2 = wallMats[(colorIdx + 2) % wallMats.length];
      const body2 = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.92, (floors - 1) * 5.0, d * 0.92),
        mat2
      );
      body2.position.y = 5.4 + ((floors - 1) * 5.0) * 0.5;
      body2.castShadow = true;
      g.add(body2);
    }

    // Corrugated tin roof overhang + parapet
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, 0.8, d + 1.2), roofTinMat);
    roof.position.y = h - 1.8;
    roof.rotation.z = (colorIdx % 2 === 0 ? 1 : -1) * 0.05;
    g.add(roof);

    // Rooftop black water tank
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 2.2, 10), waterTankMat);
    tank.position.set(w * 0.22, h - 0.3, d * 0.2);
    g.add(tank);

    // Door & awning accent
    const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.48, 0.35, 1.8), darkTrimMat);
    awning.position.set(0, 3.5, d * 0.5 + 0.8);
    g.add(awning);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.45, 6, 6), lanternMat);
    bulb.position.set(0, 3.1, d * 0.5 + 1.2);
    g.add(bulb);
    torchFlames.push(bulb);

    group.add(g);
  };

  // Build 4 dense Urban Block Clusters (North-West, North-East, South-West, South-East)
  // Leaving tight 16-22m galli alleys & sharp 90-degree corners between houses!
  const quadrants: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  let houseCounter = 0;
  for (const [qx, qz] of quadrants) {
    // 3x3 cluster per quadrant spanning |x|,|z| from 42 to 176 with 16-20m galli lanes
    const coords = [56, 106, 158];
    for (let ix = 0; ix < coords.length; ix++) {
      for (let iz = 0; iz < coords.length; iz++) {
        // Leave outer corners open as plazas & spawn areas
        if (ix === 2 && iz === 2) continue;
        const cx = qx * coords[ix];
        const cz = qz * coords[iz];
        const w = 22 + ((houseCounter * 5) % 8);
        const d = 20 + ((houseCounter * 7) % 8);
        const floors = 1 + ((houseCounter + ix + iz) % 3);
        addSlumHouse(cx, cz, w, d, floors, houseCounter);
        houseCounter++;
      }
    }
  }

  // 3. Central Bustling Chowk Jump Platform & 4 Wooden/Concrete Alley Ramps
  const CHOWK_H = 2.6;
  const CHOWK_R = 14;
  plateaus.push({ cx: 0, cz: 0, radius: CHOWK_R, height: CHOWK_H });
  const chowk = new THREE.Mesh(
    new THREE.CylinderGeometry(CHOWK_R, CHOWK_R + 0.8, CHOWK_H, 16),
    roadMat
  );
  chowk.position.y = CHOWK_H * 0.5;
  chowk.receiveShadow = true;
  group.add(chowk);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const ox = Math.cos(a);
    const oz = Math.sin(a);
    addRampMeshToGroup(
      group,
      ramps,
      {
        cx: ox * (CHOWK_R + 9),
        cz: oz * (CHOWK_R + 9),
        dirX: -ox,
        dirZ: -oz,
        rightX: oz,
        rightZ: -ox,
        halfLen: 9.5,
        halfWidth: 5.5,
        baseHeight: 0,
        peakHeight: CHOWK_H,
      },
      roadMat,
      wallMats[1]
    );
  }

  // 4. 24 Mystery Box Spawns placed cleanly along Bazaar Roads & Galli Intersections
  const rawBoxCoords: Array<[number, number, number]> = [
    [0, CHOWK_H, 0],
    [0, 0, -56],
    [0, 0, 56],
    [-56, 0, 0],
    [56, 0, 0],
    [0, 0, -132],
    [0, 0, 132],
    [-132, 0, 0],
    [132, 0, 0],
    [-81, 0, -81],
    [81, 0, -81],
    [-81, 0, 81],
    [81, 0, 81],
    [-132, 0, -81],
    [132, 0, -81],
    [-132, 0, 81],
    [132, 0, 81],
    [-81, 0, -132],
    [81, 0, -132],
    [-81, 0, 132],
    [81, 0, 132],
    [-162, 0, -162],
    [162, 0, 162],
    [-162, 0, 162],
  ];

  const boxSpawns: BoxSpawnPoint[] = rawBoxCoords.map(([x, y, z]) => {
    if (y > 0) return { x, y, z };
    const safe = ensureClearPoint(x, z, 4.2, pillars, boxes, false, ARENA_HALF_EXTENT);
    return { x: safe.x, y, z: safe.z };
  });

  // 5. 10 Kart Spawns along main crossroads & outer plazas
  const rawKartSpawns: Array<[number, number]> = [
    [0, 178],
    [0, -178],
    [178, 0],
    [-178, 0],
    [164, 164],
    [-164, 164],
    [164, -164],
    [-164, -164],
    [81, -182],
    [-81, 182],
  ];

  const kartSpawns: KartSpawnPoint[] = rawKartSpawns.map(([x, z]) => {
    const safe = ensureClearPoint(x, z, 5.0, pillars, boxes, false, ARENA_HALF_EXTENT);
    return { x: safe.x, y: 0, z: safe.z, yaw: Math.atan2(-safe.x, -safe.z) };
  });

  const helpers = createArenaHelpers({
    isCircular: false,
    bound: ARENA_HALF_EXTENT,
    pillars,
    boxes,
    ramps,
    plateaus,
  });

  return {
    id: 'slum_galli',
    name: 'Slum (Galli)',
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
      skyTop: '#7c2d12',
      skyMid: '#f97316',
      skyHorizon: '#fde68a',
      fogColor: 0xfcd9a8,
      fogDensity: 0.0024,
      hemiSky: 0xfef3c7,
      hemiGround: 0x451a03,
      hemiIntensity: 0.8,
      sunColor: 0xffedd5,
      sunIntensity: 1.7,
      rimColor: 0xfb7185,
    },
    ...helpers,
  };
}
