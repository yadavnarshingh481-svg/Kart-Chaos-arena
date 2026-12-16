import * as THREE from 'three';

export interface KartRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  hullMesh: THREE.Mesh;
  paintMaterials: THREE.MeshPhysicalMaterial[];
  wheels: THREE.Group[];
  frontSteerPivots: THREE.Group[];
  exhaustFlames: THREE.Mesh[];
  iceOverlay: THREE.Group;
  sawShieldGroup: THREE.Group;
  spawnShieldGroup: THREE.Group;
  weaponMount: THREE.Group;
  shadowPlane: THREE.Mesh;
}

export function createKartRig(
  primaryColor: string,
  accentColor: string,
  isPlayer: boolean,
  shadowTexture: THREE.Texture,
  isSoftwareGl: boolean
): KartRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    roughness: 0.18,
    metalness: 0.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.4,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    roughness: 0.22,
    metalness: 0.72,
    anisotropy: 0.65,
    clearcoat: 0.6,
    envMapIntensity: 1.45,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    roughness: 0.65,
    metalness: 0.22,
  });

  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    roughness: 0.12,
    metalness: 0.96,
    anisotropy: 0.85,
    clearcoat: 0.5,
    envMapIntensity: 1.6,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x14171d,
    roughness: 0.88,
    metalness: 0.04,
  });

  // 1. Primary Silhouette: Sculpted Beveled Racing Chassis (local +Z = forward)
  const chassisShape = new THREE.Shape();
  chassisShape.moveTo(-0.92, -1.42);
  chassisShape.lineTo(0.92, -1.42);
  chassisShape.lineTo(0.98, -0.35);
  chassisShape.lineTo(0.76, 0.85);
  chassisShape.lineTo(0.45, 1.55);
  chassisShape.lineTo(-0.45, 1.55);
  chassisShape.lineTo(-0.76, 0.85);
  chassisShape.lineTo(-0.98, -0.35);
  chassisShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(chassisShape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  hullGeo.rotateX(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.position.y = 0.74;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);

  // 2. Front Nose Cowling & Reinforced Bumper
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.28, 0.72), accentMat);
  nose.position.set(0, 0.62, 1.32);
  nose.rotation.x = 0.14;
  nose.castShadow = true;
  bodyGroup.add(nose);

  const bumper = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.48, 8), chromeMat);
  bumper.rotation.z = Math.PI / 2;
  bumper.position.set(0, 0.42, 1.68);
  bodyGroup.add(bumper);

  // 3. Sidepods & Floor Pan
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 1.45), accentMat);
    pod.position.set(side * 0.96, 0.56, -0.15);
    pod.castShadow = true;
    bodyGroup.add(pod);
  }

  // 4. Rear Dual-Plane Spoiler Wing + Struts
  for (const sx of [-0.52, 0.52]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.52, 0.36), carbonMat);
    strut.position.set(sx, 1.0, -1.25);
    strut.rotation.x = -0.22;
    bodyGroup.add(strut);
  }
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.1, 0.46), paintMat);
  spoiler.position.set(0, 1.28, -1.36);
  spoiler.rotation.x = 0.12;
  spoiler.castShadow = true;
  bodyGroup.add(spoiler);

  // 5. Rear Engine Block + Twin Angled Chrome Exhaust Pipes
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.38, 0.64), carbonMat);
  engine.position.set(0, 0.85, -1.05);
  engine.castShadow = true;
  bodyGroup.add(engine);

  const exhaustFlames: THREE.Mesh[] = [];
  const exhaustFlameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  for (const ex of [-0.26, 0.26]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.55, 10), chromeMat);
    pipe.rotation.x = Math.PI / 2 - 0.25;
    pipe.position.set(ex, 0.92, -1.48);
    bodyGroup.add(pipe);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.48, 8), exhaustFlameMat);
    flame.rotation.x = -Math.PI / 2 + 0.25;
    flame.position.set(ex, 0.98, -1.85);
    flame.visible = false;
    bodyGroup.add(flame);
    exhaustFlames.push(flame);
  }

  // 6. Driver Cockpit, Seat, Steering Wheel & Helmet
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.52), carbonMat);
  seat.position.set(0, 0.92, -0.34);
  bodyGroup.add(seat);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.52, 10), paintMat);
  torso.position.set(0, 1.05, -0.1);
  torso.castShadow = true;
  bodyGroup.add(torso);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 14, 12),
    isPlayer
      ? new THREE.MeshPhysicalMaterial({
          color: 0xfacc15,
          roughness: 0.16,
          metalness: 0.5,
          clearcoat: 0.9,
        })
      : paintMat
  );
  helmet.position.set(0, 1.48, -0.08);
  helmet.castShadow = true;
  bodyGroup.add(helmet);

  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.16, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.9 })
  );
  visor.position.set(0, 1.49, 0.14);
  bodyGroup.add(visor);

  const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.035, 6, 14), carbonMat);
  steerWheel.position.set(0, 1.06, 0.42);
  steerWheel.rotation.x = -0.5;
  bodyGroup.add(steerWheel);

  // 7. Twin Headlights & Rear Tail Light
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  for (const hx of [-0.46, 0.46]) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), headMat);
    hl.position.set(hx, 0.66, 1.48);
    bodyGroup.add(hl);
  }

  // Player crown beacon ring above kart for effortless tracking in 10-kart chaos
  if (isPlayer) {
    const crownRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.045, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    crownRing.rotation.x = Math.PI / 2;
    crownRing.position.set(0, 2.08, -0.05);
    bodyGroup.add(crownRing);
  }

  // 8. 4 Wheels (Front two pivot for visible steering)
  const wheels: THREE.Group[] = [];
  const frontSteerPivots: THREE.Group[] = [];
  const wheelPositions: Array<{ x: number; z: number; isFront: boolean; radius: number }> = [
    { x: -1.06, z: 0.98, isFront: true, radius: 0.42 },
    { x: 1.06, z: 0.98, isFront: true, radius: 0.42 },
    { x: -1.12, z: -0.95, isFront: false, radius: 0.48 },
    { x: 1.12, z: -0.95, isFront: false, radius: 0.48 },
  ];

  for (const wp of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, wp.radius, wp.z);
    bodyGroup.add(pivot);
    if (wp.isFront) frontSteerPivots.push(pivot);

    const wheelSpinGroup = new THREE.Group();
    pivot.add(wheelSpinGroup);
    wheels.push(wheelSpinGroup);

    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wp.radius, wp.radius, 0.36, 14),
      rubberMat
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wheelSpinGroup.add(tire);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(wp.radius * 0.56, wp.radius * 0.56, 0.38, 10),
      chromeMat
    );
    rim.rotation.z = Math.PI / 2;
    wheelSpinGroup.add(rim);
  }

  // 9. Contact Shadow Plane (grounded beneath kart)
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 3.8),
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  // 10. Weapon Mount (front/top visual cue when holding weapon)
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, 1.02, 1.35);
  bodyGroup.add(weaponMount);

  // 11. Translucent Ice Block Overlay (hidden until frozen!)
  const iceOverlay = createIceBlockMesh(isSoftwareGl);
  iceOverlay.visible = false;
  root.add(iceOverlay);

  // 12. Spinning Saw-Blade Shield (Chakri) - 3 orbiting blades (hidden until activated!)
  const sawShieldGroup = createSawShieldGroup();
  sawShieldGroup.visible = false;
  root.add(sawShieldGroup);

  // 13. 3-Second Respawn Invincibility Energy Dome (hidden until reviving!)
  const spawnShieldGroup = createSpawnShieldGroup();
  spawnShieldGroup.visible = false;
  root.add(spawnShieldGroup);

  return {
    root,
    bodyGroup,
    hullMesh,
    paintMaterials: [paintMat],
    wheels,
    frontSteerPivots,
    exhaustFlames,
    iceOverlay,
    sawShieldGroup,
    spawnShieldGroup,
    weaponMount,
    shadowPlane,
  };
}

export function createSpawnShieldGroup(): THREE.Group {
  const group = new THREE.Group();

  const domeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.15, 18, 12), domeMat);
  dome.position.y = 0.92;
  dome.scale.set(1.0, 0.72, 1.32);
  dome.name = 'shieldDome';
  dome.renderOrder = 7;
  group.add(dome);

  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    wireframe: true,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const wire = new THREE.Mesh(new THREE.SphereGeometry(2.18, 10, 8), wireMat);
  wire.position.y = 0.92;
  wire.scale.set(1.0, 0.72, 1.32);
  wire.name = 'shieldWire';
  group.add(wire);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.05, 2.38, 28),
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  ring.name = 'shieldRing';
  group.add(ring);

  return group;
}

export function createIceBlockMesh(isSoftwareGl: boolean): THREE.Group {
  const group = new THREE.Group();

  const iceMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 0.25,
    roughness: 0.1,
    metalness: 0.05,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.58 : 0.86,
    ior: 1.31,
    thickness: 1.2,
    depthWrite: false,
  });

  const block = new THREE.Mesh(new THREE.BoxGeometry(2.75, 2.25, 3.85), iceMat);
  block.position.y = 1.15;
  block.renderOrder = 5;
  group.add(block);

  // Jagged crystal edge spikes
  const spikeGeo = new THREE.ConeGeometry(0.32, 0.95, 5);
  const spikeOffsets = [
    [-1.1, 2.2, 1.2, 0.3, -0.3],
    [1.1, 2.25, -1.1, -0.3, 0.3],
    [0.95, 2.3, 1.1, 0.25, 0.25],
    [-0.95, 2.15, -1.2, -0.35, -0.25],
  ];
  for (const [sx, sy, sz, rx, rz] of spikeOffsets) {
    const spike = new THREE.Mesh(spikeGeo, iceMat);
    spike.position.set(sx, sy, sz);
    spike.rotation.set(rx, 0, rz);
    spike.renderOrder = 6;
    group.add(spike);
  }

  return group;
}

export function createMysteryBoxMesh(
  texQuestion: THREE.Texture,
  texSkull: THREE.Texture,
  isSkull: boolean
): THREE.Group {
  const group = new THREE.Group();

  // Inner Glowing Cube (exact same cyan glow whether ? or ☠️!)
  const faceMat = new THREE.MeshStandardMaterial({
    map: isSkull ? texSkull : texQuestion,
    emissive: new THREE.Color(0x00e5ff),
    emissiveMap: isSkull ? texSkull : texQuestion,
    emissiveIntensity: 0.72,
    roughness: 0.2,
    metalness: 0.15,
  });
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.65, 1.65), faceMat);
  cube.position.y = 1.35;
  cube.castShadow = true;
  cube.name = 'boxCore';
  group.add(cube);

  // Outer Energy Wireframe Cage (identical cyan glow from afar!)
  const cageGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(2.05, 2.05, 2.05));
  const cageMat = new THREE.LineBasicMaterial({ color: 0x67f3ff });
  const cage = new THREE.LineSegments(cageGeo, cageMat);
  cage.position.y = 1.35;
  cage.name = 'boxCage';
  group.add(cage);

  // Ground Glow Ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.28, 24),
    new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  group.add(ring);

  return group;
}

export function createSkeletonPopupMesh(): THREE.Group {
  const group = new THREE.Group();

  const boneMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.45,
    metalness: 0.05,
    emissive: 0x331100,
    emissiveIntensity: 0.2,
  });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const glowEyeMat = new THREE.MeshBasicMaterial({ color: 0xff5722 });

  // Cranium
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.72, 14, 12), boneMat);
  cranium.position.y = 0.55;
  cranium.scale.set(1.0, 0.95, 0.92);
  group.add(cranium);

  // Cheekbone / Upper jaw block
  const upperJaw = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.42, 0.72), boneMat);
  upperJaw.position.set(0, 0.05, 0.14);
  group.add(upperJaw);

  // Eye sockets + glowing fiery pupils
  for (const ex of [-0.26, 0.26]) {
    const socket = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), darkMat);
    socket.position.set(ex, 0.5, 0.58);
    socket.scale.set(1, 1, 0.45);
    group.add(socket);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), glowEyeMat);
    pupil.position.set(ex, 0.5, 0.66);
    group.add(pupil);
  }

  // Nose cavity
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 3), darkMat);
  nose.position.set(0, 0.26, 0.64);
  group.add(nose);

  // Lower hinged jaw (for laughing chatter!)
  const lowerJaw = new THREE.Group();
  lowerJaw.name = 'jaw';
  lowerJaw.position.set(0, -0.18, 0.05);
  const jawBone = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.24, 0.66), boneMat);
  jawBone.position.set(0, -0.12, 0.12);
  lowerJaw.add(jawBone);
  for (const tx of [-0.2, -0.07, 0.07, 0.2]) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.08), boneMat);
    tooth.position.set(tx, 0.03, 0.4);
    lowerJaw.add(tooth);
  }
  group.add(lowerJaw);

  // Crossed femur bones below
  for (const rot of [0.55, -0.55]) {
    const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.1, 8), boneMat);
    bone.position.set(0, -0.68, 0);
    bone.rotation.z = rot;
    group.add(bone);
  }

  return group;
}

export function createLandmineMesh(): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.35,
    metalness: 0.85,
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.76, 0.26, 14), bodyMat);
  base.position.y = 0.13;
  base.castShadow = true;
  group.add(base);

  // 4 metallic prongs
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const prong = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.32), bodyMat);
    prong.position.set(Math.cos(a) * 0.56, 0.22, Math.sin(a) * 0.56);
    prong.rotation.y = -a;
    group.add(prong);
  }

  // Blinking red dome
  const domeMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xff0000,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), domeMat);
  dome.position.y = 0.28;
  dome.name = 'mineLight';
  group.add(dome);

  // Warning ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.78, 0.92, 20),
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.name = 'mineRing';
  group.add(ring);

  return group;
}

export function createHomingMissileMesh(): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    metalness: 0.85,
    roughness: 0.2,
    clearcoat: 0.5,
  });
  const warheadMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xb91c1c,
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.3,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.35,
    metalness: 0.5,
  });

  // Fuselage aligned along +Z forward
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 1.35, 12), bodyMat);
  body.rotation.x = Math.PI / 2;
  group.add(body);

  // Red pointed nose cone
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.58, 12), warheadMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 0.96;
  group.add(nose);

  // 4 tail fins
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.36), finMat);
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    fin.position.set(Math.cos(a) * 0.24, Math.sin(a) * 0.24, -0.5);
    fin.rotation.z = a + Math.PI / 2;
    group.add(fin);
  }

  // Thruster glow cone
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 0.72, 8),
    new THREE.MeshBasicMaterial({ color: 0xff8c00 })
  );
  flame.rotation.x = -Math.PI / 2;
  flame.position.z = -1.02;
  group.add(flame);

  return group;
}

export function createSawShieldGroup(): THREE.Group {
  const orbitGroup = new THREE.Group();

  const steelMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    metalness: 0.94,
    roughness: 0.14,
    anisotropy: 0.85,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const toothMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.9,
    metalness: 0.8,
    roughness: 0.2,
  });

  // Ground energy aura ring
  const aura = new THREE.Mesh(
    new THREE.RingGeometry(2.55, 2.8, 32),
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.08;
  orbitGroup.add(aura);

  // 3 evenly spaced spinning Chakri saw blades
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const bladePivot = new THREE.Group();
    bladePivot.position.set(Math.cos(angle) * 2.68, 0.92, Math.sin(angle) * 2.68);
    bladePivot.name = `sawBlade_${i}`;

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.09, 16), steelMat);
    bladePivot.add(disc);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.13, 12), hubMat);
    bladePivot.add(hub);

    // 8 razor teeth around disc perimeter
    for (let t = 0; t < 8; t++) {
      const ta = (t * Math.PI * 2) / 8;
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 4), toothMat);
      tooth.position.set(Math.cos(ta) * 0.72, 0, Math.sin(ta) * 0.72);
      tooth.rotation.z = -Math.PI / 2;
      tooth.rotation.y = -ta;
      bladePivot.add(tooth);
    }

    orbitGroup.add(bladePivot);
  }

  return orbitGroup;
}

export function createNuclearMissileMesh(): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xfacc15,
    metalness: 0.75,
    roughness: 0.22,
    clearcoat: 0.7,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.5,
    roughness: 0.4,
  });
  const warheadMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  // Heavy cylindrical fuselage aligned vertically along +Y for sky launch/descent
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 2.8, 14), bodyMat);
  group.add(body);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.45, 14), hazardMat);
  band.position.y = 0.4;
  group.add(band);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.1, 14), warheadMat);
  nose.position.y = 1.95;
  group.add(nose);

  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.75, 0.65), warheadMat);
    const a = (i * Math.PI) / 2;
    fin.position.set(Math.sin(a) * 0.52, -1.0, Math.cos(a) * 0.52);
    fin.rotation.y = a;
    group.add(fin);
  }

  const exhaust = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 1.4, 10),
    new THREE.MeshBasicMaterial({ color: 0xff6b00 })
  );
  exhaust.rotation.x = Math.PI;
  exhaust.position.y = -2.0;
  group.add(exhaust);

  return group;
}

export function createNuclearDangerZoneMesh(radius = 50): THREE.Group {
  const group = new THREE.Group();

  // Translucent pulsing red 50m danger fill
  const fill = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 64),
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  fill.rotation.x = -Math.PI / 2;
  fill.position.y = 0.09;
  fill.name = 'nukeFill';
  group.add(fill);

  // Bright pulsing outer 50m perimeter ring
  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(radius - 1.1, radius, 64),
    new THREE.MeshBasicMaterial({
      color: 0xff2222,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.11;
  outerRing.name = 'nukeOuterRing';
  group.add(outerRing);

  // Inner shrinking target ring
  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(radius - 0.8, radius, 64),
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.12;
  innerRing.name = 'nukeInnerRing';
  group.add(innerRing);

  return group;
}


