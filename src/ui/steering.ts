import { angleDiff, clamp } from "../sim/math";
import type { PikeInput, PikeState } from "../sim/pike";
import type { ControlMode, TouchInput } from "./touch";

const INVERT_KEY = "pike.invertMouse.v1";
/** Mouse sensitivity, relative to the original 0.0025 rad/px (playtest: too twitchy, so the default is lower). */
const SENS_KEY = "pike.mouseSens.v1";
const MOUSE_RAD_PER_PX = 0.0025;
/** How far the wanted heading may run ahead of the body (rad): a big flick no longer queues a long spin. */
const MAX_LEAD = 0.8;
/** Turn command per radian of heading error (was 3: snappy but jerky). */
const STEER_GAIN = 2.2;
/** A/D or Left/Right arrow turn speed of the wanted heading (rad/s). */
const KB_TURN_RAD_S = 1.6;
/** The fastest turn by thumb or tilt (rad/s): small fish can spin twice as fast, and neither the eye nor the camera keeps up. */
const TOUCH_TURN_MAX = 2.4;
/** Within this height over the lakebed (m) a dive flattens out, so the pike glides along the bottom instead of ploughing into it. */
const BOTTOM_ASSIST_M = 0.6;
/** Keyboard / gamepad pitch: hold to dive or rise (up to this angle), the pike levels out again on release. */
const HOLD_PITCH = 0.75;
const HOLD_PITCH_RATE = 2;
const LEVEL_RATE = 1.5;

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function readSens(): number {
  try {
    const v = Number(localStorage.getItem(SENS_KEY));
    return v >= 0.2 && v <= 2 ? v : 0.6;
  } catch {
    return 0.6;
  }
}

/** Keyboard and gamepad state the steering reads each frame. */
export interface SteerKeys {
  /** -1 left .. 1 right, from the keyboard (0 when no turn key is down) */
  kbTurn: number;
  /** -1 dive .. 1 rise, from the keyboard (0 when no pitch key is down) */
  kbPitch: number;
  padTurn: number;
  padPitch: number;
  /** a standard-layout pad honours "Invert mouse" */
  padStandard: boolean;
}

/** Inputs for one sim step. */
export interface StepInput {
  kbThrottle: number;
  burst: boolean;
  touch: TouchInput | null;
  controlMode: ControlMode;
  /** the pike's height over the lakebed (m), or null when unknown */
  clearance: number | null;
  /** how fast this fish can turn (rad/s) */
  maxTurn?: number;
}

/**
 * Turns mouse, keyboard, gamepad and touch input into the pike's control inputs. The mouse sets a desired heading
 * (`wantYaw`, `wantPitch`) and the body turns toward it at its own rate; the renderer reads the same wanted heading
 * to lead the camera.
 */
export class Steering {
  wantYaw = 0;
  wantPitch = 0;
  invertMouse = readFlag(INVERT_KEY);
  mouseSens = readSens();
  /** Body attitude at the last input step: a lunge turns the body, and the wanted heading turns with it (mouse input kept). */
  private lastBodyYaw = 0;
  private lastBodyPitch = 0;
  /** true while the pitch comes from keys or a stick (it then levels out on release); mouse movement clears it */
  private pitchHeld = false;

  /** Settings-menu binding for the mouse options. */
  readonly pref = ((self: Steering) => ({
    get invertY(): boolean {
      return self.invertMouse;
    },
    get sens(): number {
      return self.mouseSens;
    },
    onSens: (v: number): void => self.setSens(v),
    onChange: (v: boolean): void => self.setInvert(v),
  }))(this);

  /** Face the way the pike faces (a new life or a respawn). */
  reset(pl: PikeState): void {
    this.wantYaw = this.lastBodyYaw = pl.yaw;
    this.wantPitch = 0;
    this.lastBodyPitch = pl.pitch;
  }

  setSens(v: number): void {
    this.mouseSens = v;
    try {
      localStorage.setItem(SENS_KEY, String(v));
    } catch {
      /* storage blocked: applies for this visit only */
    }
  }

  setInvert(v: boolean): void {
    this.invertMouse = v;
    try {
      localStorage.setItem(INVERT_KEY, v ? "1" : "0");
    } catch {
      /* storage blocked: applies for this visit only */
    }
  }

  /** Mouse movement while the pointer is locked. */
  mouseMove(dx: number, dy: number, pl: PikeState | undefined): void {
    const k = MOUSE_RAD_PER_PX * this.mouseSens;
    this.wantYaw += dx * k;
    if (dy) this.pitchHeld = false;
    if (pl) this.wantYaw = pl.yaw + clamp(angleDiff(this.wantYaw, pl.yaw), -MAX_LEAD, MAX_LEAD);
    this.wantPitch = clamp(this.wantPitch - dy * k * (this.invertMouse ? -1 : 1), -0.9, 0.9);
  }

  /** Keyboard and stick steering, once per rendered frame. */
  keysAndPad(pl: PikeState, frameDt: number, k: SteerKeys): void {
    const turn = k.kbTurn || k.padTurn * 1.3;
    if (turn) this.wantYaw = pl.yaw + clamp(angleDiff(this.wantYaw + turn * KB_TURN_RAD_S * frameDt, pl.yaw), -MAX_LEAD, MAX_LEAD);
    const pitch = k.kbPitch || k.padPitch * (k.padStandard && this.invertMouse ? -1 : 1);
    const move = (target: number, rate: number): void => {
      this.wantPitch += clamp(target - this.wantPitch, -rate * frameDt, rate * frameDt);
    };
    if (pitch) {
      this.pitchHeld = true;
      move(pitch * HOLD_PITCH, HOLD_PITCH_RATE);
    } else if (this.pitchHeld) {
      move(0, LEVEL_RATE);
      if (this.wantPitch === 0) this.pitchHeld = false;
    }
  }

  /** The control input for one sim step. */
  input(pl: PikeState, o: StepInput): PikeInput {
    const { kbThrottle, burst, touch } = o;
    if (touch) {
      // joystick: no pitch axis, so the pike levels out (as the desktop mouse does at wantPitch 0)
      const pitchRate = touch.level ? clamp(-pl.pitch * 3, -1, 1) : touch.pitchRate;
      // keep the camera lead (render uses wantYaw/wantPitch) consistent with the touch-driven turn
      // tilt: the camera leads into the turn; joystick: it stays right behind, so that up on the stick is up on the screen
      const lead = o.controlMode === "joystick" ? 0 : 1 / 3;
      const yawRate = touch.yawRate * Math.min(1, TOUCH_TURN_MAX / (o.maxTurn ?? TOUCH_TURN_MAX));
      this.wantYaw = pl.yaw + yawRate * lead;
      this.wantPitch = clamp(pl.pitch + pitchRate * lead, -0.9, 0.9);
      return { throttle: Math.max(kbThrottle, touch.throttle), yawRate, pitchRate, burst };
    }
    if (pl.lockId !== null) {
      // a committed lunge steers the body; the wanted heading turns by the same amount, so the pike does not swing back
      // afterwards and mouse movement during the lunge is kept rather than thrown away
      this.wantYaw += angleDiff(pl.yaw, this.lastBodyYaw);
      this.wantPitch = clamp(this.wantPitch + pl.pitch - this.lastBodyPitch, -0.9, 0.9);
    }
    this.lastBodyYaw = pl.yaw;
    this.lastBodyPitch = pl.pitch;
    if (o.clearance !== null && this.wantPitch < 0 && o.clearance < BOTTOM_ASSIST_M) {
      this.wantPitch = Math.max(this.wantPitch, (-0.9 * Math.max(0, o.clearance - 0.15)) / (BOTTOM_ASSIST_M - 0.15));
    }
    this.wantYaw = pl.yaw + clamp(angleDiff(this.wantYaw, pl.yaw), -MAX_LEAD, MAX_LEAD);
    return {
      throttle: kbThrottle,
      yawRate: clamp(angleDiff(this.wantYaw, pl.yaw) * STEER_GAIN, -1, 1),
      pitchRate: clamp((this.wantPitch - pl.pitch) * STEER_GAIN, -1, 1),
      burst,
    };
  }
}
