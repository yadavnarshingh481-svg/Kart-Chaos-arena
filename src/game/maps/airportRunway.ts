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

export function buildAirportRunwayArena(textures: ProceduralTextures): ArenaData {
  const group = new THREE.Group();
  const pillars: PillarCollider[] = [];
  const boxes: BoxCollider[] = [];
  const ramps: RampZone[] = [];
  const plateaus: PlateauZone[] = [];
  const torchFlames: THREE.Mesh[] = [];
  const bannerMeshes: THREE.Mesh[] = [];

  const tarmacMat = new THREE.MeshPhysicalMaterial({
    map: textures.asphaltFloor,
    roughness: 0.62,
    metalness: 0.1,
  });

  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grassGround,
    roughness: 0.92,
  });

  const hangarMetalMat = new THREE.MeshPhysicalMaterial({
    color: 0x64748b,
    roughness: 0.38,
    metalness: 0.72,
    anisotropy: 0.6,
  });

  const fuselageMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.22,
    metalness: 0.25,
    clearcoat: 0.9,
  });

  const airlineAccentMat = new THREE.MeshStandardMaterial({
    color: 0xea580c,
    roughness: 0.3,
    metalness: 0.25,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.45,
    roughness: 0.1,
    metalness: 0.4,
  });

  const stripeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const stripeYellowMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const runwayBeaconMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  // 1. Vast Outer Airfield Grass & 420m x 420m Tarmac Apron
  const outerGrass = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), grassMat);
  outerGrass.rotation.x = -Math.PI / 2;
  outerGrass.position.y = -0.35;
  outerGrass.receiveShadow = true;
  group.add(outerGrass);

  const tarmac = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_HALF_EXTENT * 2 + 6, 0.5, ARENA_HALF_EXTENT * 2 + 6),
    tarmacMat
  );
  tarmac.position.y = -0.25;
  tarmac.receiveShadow = true;
  group.add(tarmac);

  // Giant Intersecting Straight Runways (N-S & E-W) with White Dashed Centerlines & Piano Keys
  const nsRunway = new THREE.Mesh(new THREE.PlaneGeometry(46, 404), tarmacMat);
  nsRunway.rotation.x = -Math.PI / 2;
  nsRunway.position.y = 0.015;
  nsRunway.receiveShadow = true;
  group.add(nsRunway);

  // White dashed centerlines + yellow taxiway borders
  for (let z = -180; z <= 180; z += 20) {
    const dashNS = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 10), stripeWhiteMat);
    dashNS.rotation.x = -Math.PI / 2;
    dashNS.position.set(0, 0.03, z);
    group.add(dashNS);

    const dashEW = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.6), stripeWhiteMat);
    dashEW.rotation.x = -Math.PI / 2;
    dashEW.position.set(z, 0.03, 0);
    group.add(dashEW);
  }

  for (const side of [-22, 22]) {
    const borderNS = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 400), stripeYellowMat);
    borderNS.rotation.x = -Math.PI / 2;
    borderNS.position.set(side, 0.03, 0);
    group.add(borderNS);

    const borderEW = new THREE.Mesh(new THREE.PlaneGeometry(400, 0.9), stripeYellowMat);
    borderEW.rotation.x = -Math.PI / 2;
    borderEW.position.set(0, 0.03, side);
    group.add(borderEW);
  }

  // Runway Edge Blinking Lights
  for (let p = -170; p <= 170; p += 34) {
    for (const side of [-24, 24]) {
      const light = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.9, 8), runwayBeaconMat);
      light.position.set(side, 0.45, p);
      group.add(light);
      torchFlames.push(light);
    }
  }

  // 2. Perimeter Airfield Chain/Concrete Fence
  const fenceLen = ARENA_HALF_EXTENT * 2 + 4;
  for (const [fx, fz, w, d] of [
    [0, -ARENA_HALF_EXTENT - 1.5, fenceLen, 3],
    [0, ARENA_HALF_EXTENT + 1.5, fenceLen, 3],
    [-ARENA_HALF_EXTENT - 1.5, 0, 3, fenceLen],
    [ARENA_HALF_EXTENT + 1.5, 0, 3, fenceLen],
  ] as Array<[number, number, number, number]>) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 3.6, d), hangarMetalMat);
    wall.position.set(fx, 1.8, fz);
    group.add(wall);
  }

  // 3. 3 Open Aircraft Hangars (Drive-through tunnels with side walls & arched roofs!)
  const addOpenHangar = (cx: number, cz: number, rotY: number) => {
    const hLen = 42;
    const hSpan = 34;
    const sideThick = 3.5;

    // Colliders ONLY on left and right hangar walls so players can drive straight through the hangar!
    const sinR = Math.sin(rotY);
    const cosR = Math.cos(rotY);
    for (const side of [-1, 1]) {
      const offset = side * (hSpan * 0.5 - sideThick * 0.5);
      const wx = cx + offset * cosR;
      const wz = cz - offset * sinR;
      addBoxCollider(boxes, wx, wz, sideThick, hLen, 14, rotY);
    }

    const hg = new THREE.Group();
    hg.position.set(cx, 0, cz);
    hg.rotation.y = rotY;

    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(sideThick, 12.5, hLen),
        hangarMetalMat
      );
      wall.position.set(side * (hSpan * 0.5 - sideThick * 0.5), 6.25, 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      hg.add(wall);
    }

    // Curved corrugated roof arch spanning overhead
    const arch = new THREE.Mesh(
      new THREE.CylinderGeometry(hSpan * 0.5, hSpan * 0.5, hLen, 16, 1, true, 0, Math.PI),
      hangarMetalMat
    );
    arch.material.side = THREE.DoubleSide;
    arch.rotation.z = Math.PI / 2;
    arch.rotation.x = Math.PI / 2;
    arch.scale.set(0.45, 1, 1);
    arch.position.y = 12.5;
    hg.add(arch);

    const sign = new THREE.Mesh(new THREE.BoxGeometry(hSpan, 2.2, 1.2), airlineAccentMat);
    sign.position.set(0, 13.2, hLen * 0.5);
    hg.add(sign);

    group.add(hg);
  };

  addOpenHangar(-125, -110, 0);
  addOpenHangar(125, -110, 0);
  addOpenHangar(-125, 110, Math.PI / 2);

  // 4. 4 Parked Composite Passenger Jets (Fuselage + Swept Wings + Twin Engines + Tail Fin)
  const addParkedAirplane = (cx: number, cz: number, rotY: number) => {
    addBoxCollider(boxes, cx, cz, 8.5, 36, 9, rotY);
    // Wing box collider
    addBoxCollider(boxes, cx, cz, 34, 7.5, 4.5, rotY);

    const plane = new THREE.Group();
    plane.position.set(cx, 0, cz);
    plane.rotation.y = rotY;

    // Fuselage
    const body = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 2.8, 30, 16), fuselageMat);
    body.rotation.x = Math.PI / 2;
    body.position.y = 4.6;
    body.castShadow = true;
    plane.add(body);

    // Nose cone + Cockpit glass
    const nose = new THREE.Mesh(new THREE.ConeGeometry(3.2, 6.5, 16), fuselageMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 4.6, 18.2);
    plane.add(nose);

    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 3.0), glassMat);
    cockpit.position.set(0, 6.1, 15.2);
    plane.add(cockpit);

    // Swept Wings + Jet Engines
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(15, 0.7, 6.2), fuselageMat);
      wing.position.set(side * 9.5, 3.8, 1.0);
      wing.rotation.y = side * -0.22;
      wing.castShadow = true;
      plane.add(wing);

      const engine = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.2, 4.8, 12), airlineAccentMat);
      engine.rotation.x = Math.PI / 2;
      engine.position.set(side * 7.8, 2.6, 2.5);
      plane.add(engine);
    }

    // Tail Fin & Horizontal Stabilizers
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.2, 5.2), airlineAccentMat);
    tailFin.position.set(0, 9.5, -13.0);
    tailFin.rotation.x = -0.25;
    plane.add(tailFin);

    const hStab = new THREE.Mesh(new THREE.BoxGeometry(11, 0.5, 3.4), fuselageMat);
    hStab.position.set(0, 5.6, -13.5);
    plane.add(hStab);

    group.add(plane);
  };

  addParkedAirplane(120, 115, -Math.PI * 0.75);
  addParkedAirplane(-65, -145, Math.PI * 0.25);
  addParkedAirplane(65, 145, -Math.PI * 0.2);
  addParkedAirplane(145, -55, -Math.PI * 0.5);

  // 5. Air Traffic Control Tower
  pillars.push({ x: 68, z: -68, radius: 5.5 });
  const atc = new THREE.Group();
  atc.position.set(68, 0, -68);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.4, 34, 12), hangarMetalMat);
  shaft.position.y = 17;
  shaft.castShadow = true;
  atc.add(shaft);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 5.2, 6.5, 12), glassMat);
  cab.position.y = 36;
  atc.add(cab);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(8.2, 3.8, 12), airlineAccentMat);
  roof.position.y = 41;
  atc.add(roof);
  const radar = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.4, 0.8), stripeWhiteMat);
  radar.position.y = 44;
  atc.add(radar);
  torchFlames.push(radar);
  group.add(atc);

  // 6. Boarding / Stunt Ramps along the main runways
  for (const [rx, rz, dx, dz] of [
    [0, -68, 0, 1],
    [0, 68, 0, -1],
    [-68, 0, 1, 0],
    [68, 0, -1, 0],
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
        halfLen: 10.5,
        halfWidth: 6.5,
        baseHeight: 0,
        peakHeight: 3.8,
        isOneWayDrop: true,
      },
      hangarMetalMat,
      stripeYellowMat
    );
  }

  // 7. 24 Mystery Box Spawns across runways, hangars, and tarmac
  const rawBoxCoords: Array<[number, number, number]> = [
    [0, 0, 0],
    [0, 0, -40],
    [0, 0, 40],
    [-40, 0, 0],
    [40, 0, 0],
    [0, 0, -110],
    [0, 0, 110],
    [-110, 0, 0],
    [110, 0, 0],
    [-125, 0, -110], // Inside Hangar 1
    [125, 0, -110], // Inside Hangar 2
    [-125, 0, 110], // Inside Hangar 3
    [-65, 0, -65],
    [65, 0, 65],
    [-65, 0, 65],
    [112, 0, -32],
    [-165, 0, 0],
    [165, 0, 0],
    [0, 0, -165],
    [0, 0, 165],
    [-160, 0, -160],
    [160, 0, -160],
    [-160, 0, 160],
    [160, 0, 160],
  ];

  const boxSpawns: BoxSpawnPoint[] = rawBoxCoords.map(([x, y, z]) => {
    const safe = ensureClearPoint(x, z, 4.2, pillars, boxes, false, ARENA_HALF_EXTENT);
    return { x: safe.x, y, z: safe.z };
  });

  // 8. 10 Kart Spawns
  const kartSpawns: KartSpawnPoint[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = 175;
    const safe = ensureClearPoint(
      Math.cos(a) * r,
      Math.sin(a) * r,
      5.2,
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
    id: 'airport_runway',
    name: 'Airport Runway',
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
      skyTop: '#1e40af',
      skyMid: '#60a5fa',
      skyHorizon: '#fed7aa',
      fogColor: 0xdbeafe,
      fogDensity: 0.0018,
      hemiSky: 0xdbeafe,
      hemiGround: 0x334155,
      hemiIntensity: 0.85,
      sunColor: 0xfff3d6,
      sunIntensity: 1.75,
      rimColor: 0xf97316,
    },
    ...helpers,
  };
}
