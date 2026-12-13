/**
 * The session recorder as the game drives it: F9 (or ?rec=1) records video + a JSON log of inputs and
 * play, F9 again saves both. Owns the on-screen REC badge, the mouse movement since the last sample and
 * the last input the player sent.
 */
import type { PikeScene } from "../render/scene";
import type { GfxSettings } from "../render/gfxSettings";
import type { PikeInput, PikeState } from "../sim/pike";
import type { Simulation, SimEvent } from "../sim/simulation";
import { GamepadInput, type PadState } from "./gamepad";
import { say } from "./hud";
import { SessionRecorder } from "./recorder";
import type { Steering } from "./steering";
import type { TouchInput } from "./touch";

/** What one recorder sample reads from the game. */
export interface RecFrame {
  mode: string;
  sim: Simulation;
  pl: PikeState;
  view: PikeScene | null;
  frameDt: number;
  keys: ReadonlySet<string>;
  pad: PadState;
  touchIn: TouchInput | null;
  gfx: GfxSettings;
  steer: Steering;
}

export class RecControl {
  readonly rec = new SessionRecorder();
  /** Mouse movement since the last sample. */
  readonly mouse = { dx: 0, dy: 0 };
  /** The last input sent for the player's pike. */
  lastInput: PikeInput = { throttle: 0, yawRate: 0, pitchRate: 0, burst: false };
  private mode = "";
  private readonly badge: HTMLDivElement;

  constructor() {
    this.badge = Object.assign(document.createElement("div"), { textContent: "● REC  (F9 to stop and save)" });
    this.badge.style.cssText = "position:fixed;left:50%;bottom:8px;transform:translateX(-50%);color:#ff5b4f;font:600 12px system-ui;text-shadow:0 1px 3px #000;pointer-events:none;display:none;z-index:25";
    document.body.append(this.badge);
    addEventListener("error", (e) => this.rec.event("error", { message: e.message, at: `${e.filename}:${e.lineno}` }));
    addEventListener("unhandledrejection", (e) => this.rec.event("error", { message: String(e.reason) }));
  }

  get active(): boolean {
    return this.rec.active;
  }

  event(type: string, data: Record<string, unknown> = {}): void {
    this.rec.event(type, data);
  }

  start(canvas: HTMLCanvasElement, ctx: { sim: Simulation | null; touch: boolean; gfx: GfxSettings; steer: Steering }): void {
    if (this.rec.active) return;
    this.rec.start(canvas, {
      url: location.href,
      userAgent: navigator.userAgent,
      screen: [innerWidth, innerHeight, devicePixelRatio],
      touch: ctx.touch,
      pad: GamepadInput.first()?.id ?? null,
      gfx: { ...ctx.gfx },
      settings: ctx.sim ? { ...ctx.sim.settings } : null,
      mouseSens: ctx.steer.mouseSens,
      invertMouse: ctx.steer.invertMouse,
    });
    this.badge.style.display = "block";
    say("Recording: F9 to stop and save", 2500);
  }

  async stop(): Promise<void> {
    if (!this.rec.active) return;
    this.badge.style.display = "none";
    const r = await this.rec.stop();
    if (r) say(r.video ? "Saved pike-….json and .webm to Downloads" : "Saved pike-….json to Downloads (no video in this browser)", 4000);
  }

  /** Sim events about the player (or the hunter after them) go into the recording. */
  simEvent(e: SimEvent, pl: PikeState): void {
    if (!this.rec.active) return;
    const r = e as unknown as Record<string, unknown>;
    const mine = r.pikeId === pl.id || r.targetId === pl.id || e.type === "milestone";
    if (!mine) return;
    const { t, type: _type, ...rest } = r;
    this.rec.event(`sim-${e.type}`, { ...rest, simT: Math.round((t as number) * 100) / 100 });
  }

  /** One recorder sample (REC_HZ): the pike, what the player asked for, the camera and the frame rate. */
  frame(f: RecFrame): void {
    if (!this.rec.active) return;
    if (f.mode !== this.mode) {
      this.rec.event("mode", { mode: f.mode });
      this.mode = f.mode;
    }
    const { view, pl, pad, touchIn, steer } = f;
    if (!this.rec.due() || !view) return;
    const r2 = (v: number): number => Math.round(v * 100) / 100;
    const r3 = (v: number): number => Math.round(v * 1000) / 1000;
    const held = [...f.keys].filter((k) => /^(Key[WASDFRQE]|Arrow|Shift|Space)/.test(k));
    const inp = this.lastInput;
    this.rec.sample({
      mode: f.mode,
      pos: [r2(pl.pos.x), r2(pl.pos.y), r2(pl.pos.z)],
      floor: r2(f.sim.world.bottomY(pl.pos.x, pl.pos.z)),
      yaw: r3(pl.yaw),
      pitch: r3(pl.pitch),
      wantYaw: r3(steer.wantYaw),
      wantPitch: r3(steer.wantPitch),
      speed: r2(pl.speed),
      lengthCm: r2(pl.lengthCm),
      energy: Math.round(pl.energy),
      burst: pl.burstTimeLeft > 0,
      lock: pl.lockId,
      in: { th: r2(inp.throttle), yr: r2(inp.yawRate), pr: r2(inp.pitchRate), b: inp.burst },
      mouse: [this.mouse.dx, this.mouse.dy],
      keys: held,
      pad: pad.connected ? { turn: r2(pad.turn), pitch: r2(pad.pitch), th: r2(pad.throttle), rest: pad.rest } : null,
      touch: touchIn ? { yr: r2(touchIn.yawRate), pr: r2(touchIn.pitchRate), th: r2(touchIn.throttle) } : null,
      cam: { mode: view.rig.mode, zoom: r2(view.rig.zoom), orbit: r2(view.rig.orbit), pos: [r2(view.rig.position.x), r2(view.rig.position.y), r2(view.rig.position.z)] },
      fps: f.frameDt > 0 ? Math.round(1 / f.frameDt) : 0,
      quality: f.gfx.quality,
    });
    this.mouse.dx = this.mouse.dy = 0;
  }
}
