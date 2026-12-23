import type { FishSpecies } from "./shaders/fishSkin.glsl";

/**
 * How a fish holds and moves its body, worked out every frame from nothing but where it is, where it points and how
 * fast it goes: the tail beat, the bend into a turn, the C of a startled fish, gliding between bursts, fins that
 * spread, scull, brake and fold, the coil and the open jaws of a strike. The shader (fishGeometry.ts) shapes the body.
 */
export interface BodyPlan {
  /** 0 supple (eel) .. 1 a stiff, deep body (bream, tench) */
  stiff: number;
  /** swims in bursts and glides between them */
  glides: boolean;
  /** a silver school fish: turns on its side for a moment now and then, which flashes */
  flashes: boolean;
  /** puts its front dorsal up when alarmed */
  spiny: boolean;
  /** how wide its jaws open on a strike, 0..1 */
  gape: number;
}

const PLAN: BodyPlan = { stiff: 0.5, glides: false, flashes: false, spiny: false, gape: 0.6 };
const PLANS: Partial<Record<FishSpecies, Partial<BodyPlan>>> = {
  pike: { stiff: 0.35, gape: 1 },
  perch: { glides: true, spiny: true, gape: 0.9 },
  ruffe: { glides: true, spiny: true, gape: 0.7 },
  zander: { stiff: 0.4, spiny: true, gape: 1 },
  roach: { glides: true, flashes: true, gape: 0.4 },
  rudd: { glides: true, flashes: true, gape: 0.4 },
  bream: { stiff: 0.8, glides: true, flashes: true, gape: 0.4 },
  asp: { stiff: 0.35, flashes: true, gape: 0.8 },
  tench: { stiff: 0.75, gape: 0.4 },
  burbot: { stiff: 0.15, gape: 0.9 },
  eel: { stiff: 0, gape: 0.6 },
  wels: { stiff: 0.1, gape: 1 },
};
export const bodyPlan = (species: FishSpecies): BodyPlan => ({ ...PLAN, ...PLANS[species] });

export interface SwimInput {
  /** m/s through the water */
  speed: number;
  /** where it is going, as sim yaw and pitch (rad) */
  yaw: number;
  pitch: number;
  lengthM: number;
  dt: number;
  /** 0..1: something frightens it */
  alarm?: number;
  /** 0..1: it has a target within reach and gathers itself */
  aim?: number;
  /** it is lunging at something */
  lunge?: boolean;
  /** the yaw is the animal's own (a pike steers its body): show it as it is instead of turning after it */
  exact?: boolean;
}

const TAU = Math.PI * 2;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const ramp = (lo: number, hi: number, x: number): number => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** The short way from a to b. */
const turnTo = (a: number, b: number): number => {
  const d = (b - a) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
};
/** Share of the way to go in dt with time constant tau. */
const toward = (dt: number, tau: number): number => 1 - Math.exp(-dt / tau);
const hash = (id: number, k: number): number => (((id * 2654435761 + k * 40503001) >>> 0) % 65536) / 65536;

/** Beats per second at `u` body lengths a second: Bainbridge's line, slower for bigger fish, capped where the eye (and 60 Hz) gives up. */
const beatHz = (u: number, L: number): number => Math.min((0.5 + 1.15 * u) * Math.pow(0.16 / L, 0.18), 9, 4.5 / Math.sqrt(Math.max(L, 0.05)));

export class SwimPose {
  /** tail beat (rad); grows without a jump, whatever the speed does */
  phase: number;
  /** size of the beat: 1 = a tail tip travelling 0.11 body lengths to each side */
  amp = 0.2;
  /** curve of the whole body (rad from head to tail), positive towards its own +z */
  bend = 0;
  /** static S before a strike, -1..1 */
  coil = 0;
  /** where it points as drawn (sim yaw and pitch, but it takes time to turn) */
  heading = 0;
  pitch = 0;
  /** lean about its own axis (rad): into a turn, or on its side to flash */
  roll = 0;
  /** dorsal, anal and pelvic fins: 0 folded .. 1 up */
  raise = 0.8;
  /** pectoral fins: 0 flat on the body .. 1 out */
  spread = 0.6;
  /** beat of the pectorals (rad), and of the gills */
  scull: number;
  /** jaws: 0 shut .. 1 wide open */
  gape = 0;
  /** which individual it is, 0..63: its own shade, markings and build */
  readonly look: number;

  private bendV = 0;
  private u = 0;
  private fresh = true;
  private clock: number;
  private burst = true;
  private flashIn: number;
  private flashAt = -1;
  private lungeFor = 0;

  constructor(
    private readonly id: number,
    private readonly plan: BodyPlan,
  ) {
    this.look = Math.floor(hash(id, 5) * 64);
    this.phase = hash(id, 1) * TAU;
    this.scull = hash(id, 2) * TAU;
    this.clock = hash(id, 3) * 1.4;
    this.flashIn = 2 + hash(id, 4) * 14;
  }

  step(o: SwimInput): void {
    const dt = clamp(o.dt, 0, 0.1);
    const L = Math.max(o.lengthM, 0.005);
    const u = clamp(o.speed / L, 0, 30);
    const alarm = clamp(o.alarm ?? 0, 0, 1);
    const { plan } = this;
    if (this.fresh) {
      this.fresh = false;
      this.heading = o.yaw;
      this.u = u;
    }
    if (dt <= 0) return;
    const accel = (u - this.u) / dt;
    this.u += (u - this.u) * toward(dt, 0.12);

    // --- heading: drawn turning towards where it goes; a fish that stands still keeps the one it had ---
    const was = this.heading;
    if (o.exact) this.heading = o.yaw;
    else if (o.speed > Math.max(0.01, 0.12 * L)) {
      const most = clamp(12 / Math.sqrt(L / 0.12), 6, 30);
      this.heading += clamp(turnTo(this.heading, o.yaw) / 0.055, -most, most) * dt;
    }
    const omega = clamp(turnTo(was, this.heading) / dt, -30, 30);
    const steep = ramp(0.1, 0.9, u);
    this.pitch = o.exact ? o.pitch : mix(this.pitch, clamp(o.pitch, -0.9, 0.9) * steep, toward(dt, 0.14));

    // --- bend: the body lies along the path it turns on; a spring, so it swings a little past straight ---
    const most = 2 - 0.9 * plan.stiff;
    const want = clamp((omega / (this.u + 1.4)) * (1.45 - 0.6 * plan.stiff), -most, most);
    const w0 = clamp(13 / Math.sqrt(L / 0.25), 9, 34);
    for (let k = 0; k < 2; k++) {
      this.bendV += ((want - this.bend) * w0 * w0 - this.bendV * 1.5 * w0) * (dt / 2);
      this.bend = clamp(this.bend + this.bendV * (dt / 2), -most * 1.08, most * 1.08);
    }

    // --- tail beat ---
    this.clock -= dt;
    if (this.clock <= 0) {
      this.burst = !this.burst;
      this.clock = (this.burst ? 0.45 + 0.14 * u : 0.75 - 0.12 * Math.min(u, 3)) * (0.7 + 0.6 * hash(this.id, Math.floor(this.phase)));
    }
    const pushing = accel > 1.5 || alarm > 0.5 || !!o.lunge;
    const glides = plan.glides && u > 0.25 && u < 3.2 && !pushing;
    const working = glides ? this.burst : u > 0.15;
    const size = u < 0.15 && !pushing ? 0.16 : glides ? (working ? 0.95 : 0.06) : clamp(0.62 + 0.13 * u, 0.62, 1.05);
    this.amp += (size * (pushing ? 1.25 : 1) - this.amp) * toward(dt, 0.09);
    const hz = beatHz(this.u, L) * (glides ? (working ? 1.3 : 0.5) : 1);
    this.phase += TAU * Math.min(hz, 9) * dt;

    // --- lean ---
    let lean = clamp(omega * Math.min(u, 4) * 0.03, -0.45, 0.45);
    if (plan.flashes) {
      if (alarm > 0.2 || u > 3) this.flashAt = -1;
      else if (this.flashAt >= 0) {
        this.flashAt += dt;
        if (this.flashAt > 0.55) this.flashAt = -1;
      } else if ((this.flashIn -= dt) <= 0) {
        this.flashAt = 0;
        this.flashIn = 6 + 12 * hash(this.id, Math.floor(this.phase));
      }
      if (this.flashAt >= 0) lean += (hash(this.id, Math.floor(this.flashIn * 10)) < 0.5 ? -1 : 1) * 1.15 * Math.sin((this.flashAt / 0.55) * Math.PI);
    }
    this.roll += (lean - this.roll) * toward(dt, 0.07);

    // --- fins ---
    const braking = accel < -1.2 ? clamp(-accel * 0.25, 0, 1) : 0;
    const up = 0.92 - 0.72 * ramp(0.8, 3.6, u) + Math.min(0.5, Math.abs(omega) * 0.1) + braking * 0.4 + (plan.spiny ? 0.7 * alarm - 0.25 : 0);
    this.raise += (clamp(up, 0.1, 1) - this.raise) * toward(dt, 0.12);
    const out = mix(mix(0.85, 0.3, ramp(0.1, 1, u)), 0.03, ramp(1.4, 3.4, u)) + braking * 0.9 + Math.min(0.35, Math.abs(omega) * 0.06) * (u < 3 ? 1 : 0);
    this.spread += (clamp(out, 0.02, 1.2) - this.spread) * toward(dt, 0.08);
    this.scull += TAU * 1.25 * Math.pow(0.16 / L, 0.2) * (1 + 0.5 * alarm) * dt;

    // --- strike: gather into an S, throw the jaws open on the way, shut them on the prey ---
    this.coil += ((o.lunge ? 0 : clamp(o.aim ?? 0, 0, 1) * 0.9) - this.coil) * toward(dt, o.lunge ? 0.04 : 0.22);
    this.lungeFor = o.lunge ? this.lungeFor + dt : 0;
    const open = o.lunge && this.lungeFor > 0.05 ? plan.gape : 0;
    this.gape += (open - this.gape) * toward(dt, open ? 0.045 : 0.07);
  }
}
