import * as THREE from 'three';
import { MapId } from './types';

export const ARENA_HALF_EXTENT = 210; // 420m x 420m playable arena (>3x original 128m)
export const ARENA_RADIUS = 210;

export interface PillarCollider {
  x: number;
  z: number;
  radius: number;
  height?: number;
}

export interface BoxCollider {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  height: number;
  cosY: number;
  sinY: number;
}

export interface RampZone {
  cx: number;
  cz: number;
  dirX: number; // unit vector pointing UP the ramp
  dirZ: number;
  rightX: number;
  rightZ: number;
  halfLen: number;
  halfWidth: number;
  baseHeight: number;
  peakHeight: number;
  isOneWayDrop?: boolean;
}

export interface PlateauZone {
  cx: number;
  cz: number;
  radius?: number;
  halfW?: number;
  halfD?: number;
  height: number;
  rampCount?: number;
}

export interface BoxSpawnPoint {
  x: number;
  y: number;
  z: number;
}

export interface KartSpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ArenaAtmosphere {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fogColor: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  rimColor: number;
}

export interface ArenaData {
  id: MapId;
  name: string;
  halfExtent: number;
  isCircular: boolean;
  group: THREE.Group;
  pillars: PillarCollider[];
  boxes: BoxCollider[];
  ramps: RampZone[];
  boxSpawns: BoxSpawnPoint[];
  kartSpawns: KartSpawnPoint[];
  torchFlames: THREE.Mesh[];
  bannerMeshes: THREE.Mesh[];
  atmosphere: ArenaAtmosphere;
  getGroundHeightAt: (x: number, z: number, currentY?: number) => number;
  resolveStaticCollisions: (
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    kartRadius: number
  ) => { hitWall: boolean; hitStrength: number };
  checkProjectileHit: (pos: THREE.Vector3, radius: number) => boolean;
  getAiAvoidanceYaw: (lookX: number, lookZ: number, curX: number, curZ: number) => number | null;
}

export function addBoxCollider(
  boxes: BoxCollider[],
  cx: number,
  cz: number,
  width: number,
  depth: number,
  height: number,
  rotY = 0
) {
  boxes.push({
    cx,
    cz,
    halfW: width * 0.5,
    halfD: depth * 0.5,
    height,
    cosY: Math.cos(rotY),
    sinY: Math.sin(rotY),
  });
}

export function addRampMeshToGroup(
  group: THREE.Group,
  ramps: RampZone[],
  ramp: RampZone,
  surfaceMat: THREE.Material,
  trimMat: THREE.Material
) {
  ramps.push(ramp);
  const len = ramp.halfLen * 2;
  const width = ramp.halfWidth * 2;
  const h0 = ramp.baseHeight;
  const h1 = ramp.peakHeight;

  const shape = new THREE.Shape();
  shape.moveTo(-ramp.halfLen, 0);
  shape.lineTo(ramp.halfLen, 0);
  shape.lineTo(ramp.halfLen, h1);
  shape.lineTo(-ramp.halfLen, h0);
  shape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
  });
  extrudeGeo.translate(0, 0, -ramp.halfWidth);

  const mesh = new THREE.Mesh(extrudeGeo, surfaceMat);
  mesh.position.set(ramp.cx, 0, ramp.cz);
  mesh.rotation.y = Math.atan2(-ramp.dirZ, ramp.dirX);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  const slopeAngle = Math.atan2(h1 - h0, len);
  const slopeLen = Math.hypot(len, h1 - h0);
  for (const side of [-1, 1]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.34, 0.42), trimMat);
    const midH = (h0 + h1) * 0.5 + 0.14;
    curb.position.set(
      ramp.cx + ramp.rightX * side * (ramp.halfWidth - 0.21),
      midH,
      ramp.cz + ramp.rightZ * side * (ramp.halfWidth - 0.21)
    );
    curb.rotation.order = 'YXZ';
    curb.rotation.y = Math.atan2(-ramp.dirZ, ramp.dirX);
    curb.rotation.z = slopeAngle;
    curb.castShadow = true;
    group.add(curb);
  }
}

export function isPointClear(
  x: number,
  z: number,
  clearance: number,
  pillars: PillarCollider[],
  boxes: BoxCollider[],
  isCircular: boolean,
  bound: number
): boolean {
  if (isCircular) {
    if (Math.hypot(x, z) > bound - clearance - 2) return false;
  } else {
    if (Math.abs(x) > bound - clearance - 2 || Math.abs(z) > bound - clearance - 2) return false;
  }

  for (let i = 0; i < pillars.length; i++) {
    const p = pillars[i];
    if (Math.hypot(x - p.x, z - p.z) < p.radius + clearance) return false;
  }

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.cosY + dz * b.sinY;
    const lz = -dx * b.sinY + dz * b.cosY;
    if (Math.abs(lx) < b.halfW + clearance && Math.abs(lz) < b.halfD + clearance) {
      return false;
    }
  }

  return true;
}

export function ensureClearPoint(
  x: number,
  z: number,
  clearance: number,
  pillars: PillarCollider[],
  boxes: BoxCollider[],
  isCircular: boolean,
  bound: number
): { x: number; z: number } {
  if (isPointClear(x, z, clearance, pillars, boxes, isCircular, bound)) {
    return { x, z };
  }
  for (let r = 4; r <= 44; r += 4) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      const nx = x + Math.cos(ang) * r;
      const nz = z + Math.sin(ang) * r;
      if (isPointClear(nx, nz, clearance, pillars, boxes, isCircular, bound)) {
        return { x: nx, z: nz };
      }
    }
  }
  return { x, z };
}

export function createArenaHelpers(config: {
  isCircular: boolean;
  bound: number;
  pillars: PillarCollider[];
  boxes: BoxCollider[];
  ramps: RampZone[];
  plateaus: PlateauZone[];
}) {
  const { isCircular, bound, pillars, boxes, ramps, plateaus } = config;

  const getGroundHeightAt = (x: number, z: number, currentY = 0): number => {
    let bestH = 0;

    for (let i = 0; i < plateaus.length; i++) {
      const pl = plateaus[i];
      let inside = false;
      if (pl.radius !== undefined) {
        const dx = x - pl.cx;
        const dz = z - pl.cz;
        inside = dx * dx + dz * dz <= pl.radius * pl.radius;
      } else if (pl.halfW !== undefined && pl.halfD !== undefined) {
        inside = Math.abs(x - pl.cx) <= pl.halfW && Math.abs(z - pl.cz) <= pl.halfD;
      }
      if (inside && currentY >= pl.height - 1.1) {
        bestH = Math.max(bestH, pl.height);
      }
    }

    for (let i = 0; i < ramps.length; i++) {
      const rp = ramps[i];
      const dx = x - rp.cx;
      const dz = z - rp.cz;
      const along = dx * rp.dirX + dz * rp.dirZ;
      const across = dx * rp.rightX + dz * rp.rightZ;
      if (Math.abs(along) <= rp.halfLen + 0.2 && Math.abs(across) <= rp.halfWidth + 0.2) {
        const t = THREE.MathUtils.clamp((along + rp.halfLen) / (rp.halfLen * 2), 0, 1);
        const h = THREE.MathUtils.lerp(rp.baseHeight, rp.peakHeight, t);
        if (currentY >= h - 1.35 || h < 0.85) {
          bestH = Math.max(bestH, h);
        }
      }
    }

    return bestH;
  };

  const resolveStaticCollisions = (
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    kartRadius: number
  ): { hitWall: boolean; hitStrength: number } => {
    let hitWall = false;
    let hitStrength = 0;

    // 1. Arena Perimeter
    if (isCircular) {
      const distFromCenter = Math.hypot(pos.x, pos.z);
      const maxR = bound - kartRadius;
      if (distFromCenter > maxR && distFromCenter > 0.001) {
        const nx = pos.x / distFromCenter;
        const nz = pos.z / distFromCenter;
        pos.x = nx * maxR;
        pos.z = nz * maxR;
        const vn = vel.x * nx + vel.z * nz;
        if (vn > 0) {
          hitStrength = Math.max(hitStrength, vn / 25);
          vel.x -= 1.35 * vn * nx;
          vel.z -= 1.35 * vn * nz;
          hitWall = true;
        }
      }
    } else {
      const maxE = bound - kartRadius;
      if (pos.x > maxE) {
        pos.x = maxE;
        if (vel.x > 0) {
          hitStrength = Math.max(hitStrength, vel.x / 25);
          vel.x *= -0.35;
          hitWall = true;
        }
      } else if (pos.x < -maxE) {
        pos.x = -maxE;
        if (vel.x < 0) {
          hitStrength = Math.max(hitStrength, -vel.x / 25);
          vel.x *= -0.35;
          hitWall = true;
        }
      }
      if (pos.z > maxE) {
        pos.z = maxE;
        if (vel.z > 0) {
          hitStrength = Math.max(hitStrength, vel.z / 25);
          vel.z *= -0.35;
          hitWall = true;
        }
      } else if (pos.z < -maxE) {
        pos.z = -maxE;
        if (vel.z < 0) {
          hitStrength = Math.max(hitStrength, -vel.z / 25);
          vel.z *= -0.35;
          hitWall = true;
        }
      }
    }

    // 2. Cylindrical Pillars / Towers / Trees
    for (let i = 0; i < pillars.length; i++) {
      const p = pillars[i];
      if (p.height !== undefined && pos.y >= p.height - 0.25) continue;
      const dx = pos.x - p.x;
      const dz = pos.z - p.z;
      const minD = p.radius + kartRadius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        pos.x = p.x + nx * minD;
        pos.z = p.z + nz * minD;
        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) {
          hitStrength = Math.max(hitStrength, -vn / 25);
          vel.x -= 1.4 * vn * nx;
          vel.z -= 1.4 * vn * nz;
          hitWall = true;
        }
      }
    }

    // 3. Oriented Box Colliders (Containers, Houses, Hangars, Planes, Crypts)
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (pos.y >= b.height - 0.3) continue;
      const dx = pos.x - b.cx;
      const dz = pos.z - b.cz;
      const lx = dx * b.cosY + dz * b.sinY;
      const lz = -dx * b.sinY + dz * b.cosY;

      const clx = THREE.MathUtils.clamp(lx, -b.halfW, b.halfW);
      const clz = THREE.MathUtils.clamp(lz, -b.halfD, b.halfD);
      const dlx = lx - clx;
      const dlz = lz - clz;
      const dSq = dlx * dlx + dlz * dlz;

      if (dSq < kartRadius * kartRadius) {
        let nlx = 0;
        let nlz = 0;
        let pushDist = 0;

        if (dSq > 0.00001) {
          const d = Math.sqrt(dSq);
          nlx = dlx / d;
          nlz = dlz / d;
          pushDist = kartRadius - d;
        } else {
          // Inside box center fallback: eject toward closest face
          const px = b.halfW - Math.abs(lx);
          const pz = b.halfD - Math.abs(lz);
          if (px < pz) {
            nlx = lx >= 0 ? 1 : -1;
            pushDist = px + kartRadius;
          } else {
            nlz = lz >= 0 ? 1 : -1;
            pushDist = pz + kartRadius;
          }
        }

        // Transform local normal back to world space
        const wx = nlx * b.cosY - nlz * b.sinY;
        const wz = nlx * b.sinY + nlz * b.cosY;

        pos.x += wx * pushDist;
        pos.z += wz * pushDist;

        const vn = vel.x * wx + vel.z * wz;
        if (vn < 0) {
          hitStrength = Math.max(hitStrength, -vn / 25);
          vel.x -= 1.32 * vn * wx;
          vel.z -= 1.32 * vn * wz;
          hitWall = true;
        }
      }
    }

    // 4. Elevated Plateaus side walls (when below plateau top and off ramp)
    for (let i = 0; i < plateaus.length; i++) {
      const pl = plateaus[i];
      if (pos.y >= pl.height - 0.85) continue;

      // Skip side collision if currently driving on one of the leading ramps
      let onRamp = false;
      for (let r = 0; r < ramps.length; r++) {
        const rp = ramps[r];
        if (rp.isOneWayDrop) continue;
        const dx = pos.x - rp.cx;
        const dz = pos.z - rp.cz;
        const across = Math.abs(dx * rp.rightX + dz * rp.rightZ);
        const along = dx * rp.dirX + dz * rp.dirZ;
        if (across <= rp.halfWidth + 0.35 && along >= -rp.halfLen - 0.6) {
          onRamp = true;
          break;
        }
      }
      if (onRamp) continue;

      if (pl.radius !== undefined) {
        const dx = pos.x - pl.cx;
        const dz = pos.z - pl.cz;
        const d = Math.hypot(dx, dz);
        const minR = pl.radius + kartRadius;
        if (d < minR && d > 0.001) {
          const nx = dx / d;
          const nz = dz / d;
          pos.x = pl.cx + nx * minR;
          pos.z = pl.cz + nz * minR;
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) {
            hitStrength = Math.max(hitStrength, -vn / 25);
            vel.x -= 1.3 * vn * nx;
            vel.z -= 1.3 * vn * nz;
            hitWall = true;
          }
        }
      } else if (pl.halfW !== undefined && pl.halfD !== undefined) {
        const dx = pos.x - pl.cx;
        const dz = pos.z - pl.cz;
        const clx = THREE.MathUtils.clamp(dx, -pl.halfW, pl.halfW);
        const clz = THREE.MathUtils.clamp(dz, -pl.halfD, pl.halfD);
        const dlx = dx - clx;
        const dlz = dz - clz;
        const dSq = dlx * dlx + dlz * dlz;
        if (dSq < kartRadius * kartRadius && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          const nx = dlx / d;
          const nz = dlz / d;
          pos.x += nx * (kartRadius - d);
          pos.z += nz * (kartRadius - d);
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) {
            vel.x -= 1.3 * vn * nx;
            vel.z -= 1.3 * vn * nz;
            hitWall = true;
          }
        }
      }
    }

    return { hitWall, hitStrength };
  };

  const checkProjectileHit = (pos: THREE.Vector3, radius: number): boolean => {
    if (isCircular) {
      if (Math.hypot(pos.x, pos.z) >= bound - 0.5) return true;
    } else {
      if (Math.abs(pos.x) >= bound - 0.5 || Math.abs(pos.z) >= bound - 0.5) return true;
    }

    for (let i = 0; i < pillars.length; i++) {
      const p = pillars[i];
      if (p.height !== undefined && pos.y > p.height + radius) continue;
      const dx = pos.x - p.x;
      const dz = pos.z - p.z;
      if (dx * dx + dz * dz < (p.radius + radius) * (p.radius + radius)) return true;
    }

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (pos.y > b.height + radius) continue;
      const dx = pos.x - b.cx;
      const dz = pos.z - b.cz;
      const lx = dx * b.cosY + dz * b.sinY;
      const lz = -dx * b.sinY + dz * b.cosY;
      if (Math.abs(lx) < b.halfW + radius && Math.abs(lz) < b.halfD + radius) return true;
    }

    return false;
  };

  const getAiAvoidanceYaw = (
    lookX: number,
    lookZ: number,
    curX: number,
    curZ: number
  ): number | null => {
    if (isCircular) {
      if (Math.hypot(lookX, lookZ) > bound - 10) {
        return Math.atan2(-curX, -curZ);
      }
    } else {
      if (Math.abs(lookX) > bound - 10 || Math.abs(lookZ) > bound - 10) {
        return Math.atan2(-curX, -curZ);
      }
    }

    for (let i = 0; i < pillars.length; i++) {
      const p = pillars[i];
      const dx = lookX - p.x;
      const dz = lookZ - p.z;
      if (dx * dx + dz * dz < (p.radius + 4.2) * (p.radius + 4.2)) {
        return Math.atan2(curX - p.x, curZ - p.z);
      }
    }

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const dx = lookX - b.cx;
      const dz = lookZ - b.cz;
      const lx = dx * b.cosY + dz * b.sinY;
      const lz = -dx * b.sinY + dz * b.cosY;
      if (Math.abs(lx) < b.halfW + 4.4 && Math.abs(lz) < b.halfD + 4.4) {
        return Math.atan2(curX - b.cx, curZ - b.cz);
      }
    }

    return null;
  };

  return {
    getGroundHeightAt,
    resolveStaticCollisions,
    checkProjectileHit,
    getAiAvoidanceYaw,
  };
}
