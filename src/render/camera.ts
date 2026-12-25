import * as THREE from "three";
import type { PikeState } from "../sim/pike";
import type { Vec3 } from "../sim/math";
import type { World } from "../sim/world";
import { aboveBed, drawnBedY } from "./bedGrid";

export type CameraMode = "chase" | "close" | "wide" | "side" | "cinematic" | "eye";
export const CAMERA_MODES: CameraMode[] = ["chase", "close", "wide", "side", "cinematic", "eye"];
export const CAMERA_LABEL: Record<CameraMode, string> = {
  chase: "Chase",
  close: "Close",
  wide: "Wide",
  side: "Side",
  cinematic: "Cinematic",
  eye: "Pike's eye",
};

interface ModeSpec {
  /** distance in body lengths, and the floor in metres */
  distBL: number;
  minM: number;
  /** share of that distance on a phone held upright: the picture is narrow, so come in closer */
  tall: number;
  /** camera elevation above the body axis, radians (positive = above, looking down) */
  elev: number;
  /** horizontal angle from straight behind, radians (+ = to the fish's left) */
  angle: number;
  /** how fast the camera's heading follows the fish's (1/s); low = the fish swings in frame on turns */
  yawFollow: number;
  /** position smoothing (1/s) */
  posFollow: number;
  /** look-at point ahead of the head, body lengths */
  lead: number;
  /** follows mouse free-look */
  freeLook: boolean;
}

const SPECS: Record<Exclude<CameraMode, "eye">, ModeSpec> = {
  // raised three-quarter rear view: straight behind, a pike is a thin tail-on sliver and its heading is hard to read
  chase: { distBL: 1.85, minM: 0.41, tall: 1, elev: 0.3, angle: 0.45, yawFollow: 3, posFollow: 6, lead: 0.9, freeLook: true },
  close: { distBL: 1.15, minM: 0.25, tall: 0.8, elev: 0.1, angle: 0.5, yawFollow: 4, posFollow: 12, lead: 0.3, freeLook: true },
  wide: { distBL: 5, minM: 1.2, tall: 0.65, elev: 0.5, angle: 0.15, yawFollow: 1.2, posFollow: 4, lead: 2, freeLook: false },
  side: { distBL: 2.2, minM: 0.45, tall: 0.75, elev: 0.08, angle: Math.PI / 2, yawFollow: 1.5, posFollow: 4, lead: 0.2, freeLook: false },
  cinematic: { distBL: 2.5, minM: 0.5, tall: 0.75, elev: 0.18, angle: 0, yawFollow: 0.8, posFollow: 2.5, lead: 0, freeLook: false },
};

/** Where else to look from when something hides the fish: turned aside and raised (rad), the smallest change first. */
const LOOK_PAST: [number, number][] = [[0, 0], [0, 0.35], [0.45, 0.1], [-0.45, 0.1], [0, 0.75], [0.9, 0.2], [-0.9, 0.2], [0, 1.1], [1.6, 0.25], [-1.6, 0.25], [2.4, 0.3], [-2.4, 0.3]];

/** The same on a phone, where the view should stay in line with the stick: over it rather than round it. */
const LOOK_OVER = [...LOOK_PAST].sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]));

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * On a phone the fish is steered by a stick or by tilting, and "up" must be straight ahead on the screen: these views
 * then stand right behind it. They look down on it from higher up, or it would be a thin sliver seen from the tail.
 */
const PHONE: Partial<Record<CameraMode, { elev: number; upright: number; sideways: number }>> = {
  chase: { elev: 0.58, upright: 0.78, sideways: 0.62 },
  close: { elev: 0.42, upright: 0.88, sideways: 0.8 },
  wide: { elev: 0.75, upright: 0.8, sideways: 0.6 },
};
/** Share of the fish's own movement the camera goes along with at once on a phone: a fast fish does not shrink into the distance. */
const PHONE_CARRY = 0.75;
/** How fast the view swings round behind a turning fish on a phone (1/s). */
const PHONE_FOLLOW = 4;
/** Look-at point ahead of the fish on a phone, body lengths: it stays between the texts above and the buttons below at any speed. */
const PHONE_LEAD = 0.4;

/** From this length (m) on the camera backs off more slowly than the fish grows: the water is clear for metres, not for body lengths. */
const GIANT_M = 1.4;
/** The length (m) the picture is composed for: the fish's own, and for a giant less, so it fills the screen instead of melting into the haze. */
const framed = (L: number): number => (L <= GIANT_M ? L : Math.max(GIANT_M * Math.sqrt(L / GIANT_M), L * 0.4));

/** Multi-mode camera: chase (lagging, so the fish moves in frame), close, wide, side, cinematic orbit, pike's eye. */
export class CameraRig {
  mode: CameraMode = "chase";
  /** steered by thumb or tilt (see PHONE) */
  phone = false;
  /** distance multiplier (mouse wheel / pinch) */
  zoom = 1;
  private readonly last = new THREE.Vector3();
  private readonly ride = new THREE.Vector3();
  /** extra orbit angle around the fish (Q/E) */
  orbit = 0;
  private pos = new THREE.Vector3();
  private want = new THREE.Vector3();
  private target = new THREE.Vector3();
  private lookAt = new THREE.Vector3();
  private camYaw = 0;
  private cineAngle = 0;
  private init = false;
  private ceil = -0.12;
  private burstPull = 0;
  /** camera-to-pike distance last frame (m): the scene scales the near plane with it for tiny fish */
  lastDist = 1;

  constructor(private cam: THREE.PerspectiveCamera) {}

  get position(): THREE.Vector3 {
    return this.pos;
  }

  /** The player's own mesh is hidden in the eye view. */
  get hidesPlayer(): boolean {
    return this.mode === "eye";
  }

  setMode(m: CameraMode): void {
    this.mode = m;
    this.init = false; // snap, so the switch reads as a cut
  }

  next(): CameraMode {
    this.setMode(CAMERA_MODES[(CAMERA_MODES.indexOf(this.mode) + 1) % CAMERA_MODES.length]!);
    return this.mode;
  }

  /** Out of the stones, above the bed as drawn, below the surface and any moss, off the shore; closer to all of them with a tiny fish. */
  private keepInside(world: World, room: number): void {
    const { pos } = this;
    for (let k = 0; k < (world.solids.length ? 3 : 1); k++) {
      if (world.solids.length) world.keepOut(pos, 0.09 * room);
      pos.y = Math.min(this.ceil, Math.max(drawnBedY(world, pos.x, pos.z) + 0.15 * room, pos.y));
      world.clampXZ(pos, world.basin ? 0.7 : 1);
    }
    const roof = pos.y < 0 ? world.roofAt(pos.x, pos.z) : 0;
    if (roof > 0) pos.y = Math.min(pos.y, -roof - 0.1 * room);
  }

  /** Sets `want` to the spot `dist` from the fish in that direction. */
  private stand(p: Vec3, heading: number, elev: number, dist: number): void {
    const e = Math.min(1.35, elev);
    this.want.set(p.x + Math.cos(heading) * Math.cos(e) * dist, p.y + Math.sin(e) * dist, p.z + Math.sin(heading) * Math.cos(e) * dist);
  }

  update(player: PikeState, look: { yaw: number; pitch: number }, world: World, dt: number): void {
    const L = player.lengthCm / 100;
    const p = { x: player.pos.x, y: aboveBed(world, player.pos, L * 0.06), z: player.pos.z }; // where it is drawn
    const fx = Math.cos(player.yaw);
    const fz = Math.sin(player.yaw);

    if (this.mode === "eye") {
      const yaw = player.yaw + look.yaw;
      const pitch = Math.max(-1.2, Math.min(1.2, player.pitch + look.pitch));
      this.pos.set(p.x + fx * L * 0.38, p.y + L * 0.03, p.z + fz * L * 0.38);
      this.cam.position.copy(this.pos);
      this.lookAt.set(this.pos.x + Math.cos(yaw) * Math.cos(pitch), this.pos.y + Math.sin(pitch), this.pos.z + Math.sin(yaw) * Math.cos(pitch));
      this.cam.lookAt(this.lookAt);
      this.camYaw = player.yaw;
      this.init = false;
      return;
    }

    const F = framed(L), keepUp = L / F; // a giant swims faster in metres and has less room in the picture
    const s = SPECS[this.mode], held = this.phone ? PHONE[this.mode] : undefined;
    // a crayfish flicking backwards takes the camera along, or it would slip out of the picture
    if (this.init && (player.flick || held)) {
      this.ride.set(p.x, p.y, p.z).sub(this.last);
      if (this.ride.length() < 1) {
        const k = player.flick ? 1 : PHONE_CARRY;
        this.pos.addScaledVector(this.ride, k);
        this.target.addScaledVector(this.ride, k);
      }
    }
    this.last.set(p.x, p.y, p.z);

    const wantYaw = player.yaw + (s.freeLook ? look.yaw : 0);
    if (!this.init) this.camYaw = wantYaw;
    else this.camYaw += wrap(wantYaw - this.camYaw) * (1 - Math.exp(-(held ? Math.max(PHONE_FOLLOW, s.yawFollow) : s.yawFollow) * dt));
    if (this.mode === "cinematic") this.cineAngle += dt * 0.18;

    const portrait = this.cam.aspect < 1, near = portrait ? s.tall : 1;
    // pull back a little during a burst, so the lunge reads as fast and the target stays in frame
    const burst = player.burstTimeLeft > 0 ? 1 : 0;
    this.burstPull += (burst - this.burstPull) * (1 - Math.exp(-(burst ? 5 : 2) * dt));
    // the metre floor shrinks for tiny fish (a 1 cm larva would vanish at 0.6 m); unchanged from 22 cm up
    const small = Math.min(1, L / 0.22);
    const floor = s.minM * Math.max(0.05, small);
    const dist = Math.max(floor * near, s.distBL * F) * this.zoom * near * (held ? (portrait ? held.upright : held.sideways) : 1) * (1 + 0.25 * this.burstPull);
    this.lastDist = dist;
    const angle = (held ? 0 : s.angle) + this.orbit + (this.mode === "cinematic" ? this.cineAngle : 0);
    const heading = this.camYaw + Math.PI + angle; // direction from fish to camera
    const pitchLook = s.freeLook ? Math.max(-0.9, Math.min(0.9, look.pitch * 0.8 + player.pitch * 0.4)) : 0;
    const elev = (held?.elev ?? s.elev) - pitchLook + (this.mode === "cinematic" ? 0.12 * Math.sin(this.cineAngle * 1.7) : 0);
    const room = Math.max(0.2, small);
    this.stand(p, heading, elev, dist);
    if (world.solids.length) {
      // a stone or a wall in the way: look over it or past it, and come closer if neither helps
      let best = 0, at = [0, 0, 1];
      for (const [turn, lift] of held ? LOOK_OVER : LOOK_PAST) {
        this.stand(p, heading + turn, elev + lift, dist);
        // in shallow water the view from above ends at the surface
        this.want.y = Math.min(p.y < 0 ? -0.12 * room : Infinity, Math.max(this.want.y, drawnBedY(world, this.want.x, this.want.z) + 0.15 * room));
        const free = world.freeSight(p, this.want, 0.12 * room), good = free * Math.min(1, Math.hypot(this.want.x - p.x, this.want.y - p.y, this.want.z - p.z) / dist);
        if (good > best + 0.1) [best, at] = [good, [turn, lift, free]];
        if (best > 0.9) break;
      }
      this.stand(p, heading + at[0]!, elev + at[1]!, dist * Math.max(0.4, at[2]! < 1 ? at[2]! * 0.92 : 1));
    }
    if (!this.init) {
      this.pos.copy(this.want);
      this.target.set(p.x, p.y, p.z);
      this.init = true;
    }
    this.pos.lerp(this.want, 1 - Math.exp(-s.posFollow * keepUp * dt));
    // out of the water during a leap the camera may follow it up; back under as soon as it splashes in
    const ceilWant = player.pos.y > -0.05 * room ? 2.5 : -0.12 * room;
    this.ceil += (ceilWant - this.ceil) * (1 - Math.exp(-(ceilWant > this.ceil ? 6 : 14) * dt));
    this.keepInside(world, room);
    // wedged between stones: in towards the fish until it is clear
    for (let k = 0; k < 6 && world.solids.length && world.inSolid(this.pos); k++) {
      this.pos.lerp(this.last, 0.25);
      this.keepInside(world, room);
    }
    this.cam.position.copy(this.pos);
    // look ahead of the head in the swimming direction, smoothed: on turns the fish slides off-centre
    const lead = held ? PHONE_LEAD * F : s.lead * F * Math.min(1.5, 0.4 + player.speed / Math.max(L, 0.05) / 4);
    // aim along the body's pitch too, so a dive or climb stays in the middle of the frame
    const cp = Math.cos(player.pitch);
    this.lookAt.set(p.x + fx * cp * lead, p.y + Math.sin(player.pitch) * lead, p.z + fz * cp * lead);
    this.target.lerp(this.lookAt, 1 - Math.exp(-4 * keepUp * dt));
    this.cam.lookAt(this.target);
  }
}

/** Backwards-compatible name used by older code and tests. */
export { CameraRig as ChaseCamera };
