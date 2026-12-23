const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/**
 * "Up" (minus gravity) as a unit vector in the screen frame: x to the screen's right, y to its top,
 * z out of the screen. From the W3C device rotation R = Rz(alpha)·Rx(beta)·Ry(gamma), up in device
 * coordinates is the third row of R: (-cos b·sin g, sin b, cos b·cos g). Alpha (compass heading)
 * drops out, so only beta and gamma are needed. The screen frame is the device frame turned by the
 * screen angle (counter-clockwise device rotation, screen.orientation.angle).
 */
export function screenUp(beta: number, gamma: number, screenAngle: number): { x: number; y: number; z: number } {
  const b = beta * RAD;
  const g = gamma * RAD;
  const a = screenAngle * RAD;
  const ux = -Math.cos(b) * Math.sin(g);
  const uy = Math.sin(b);
  const uz = Math.cos(b) * Math.cos(g);
  return { x: ux * Math.cos(a) - uy * Math.sin(a), y: ux * Math.sin(a) + uy * Math.cos(a), z: uz };
}

/**
 * Pose angles from the up vector, continuous through vertical in every screen orientation:
 * roll = how far the screen's right edge is below horizontal (asin of up.x, never wraps),
 * pitch = how far the screen top is tilted back from flat (0 flat, 90 upright, >90 leaning toward you).
 */
function pose(beta: number, gamma: number, screenAngle: number): { roll: number; pitch: number } {
  const u = screenUp(beta, gamma, screenAngle);
  return { roll: Math.asin(Math.max(-1, Math.min(1, -u.x))) * DEG, pitch: Math.atan2(u.y, u.z) * DEG };
}

export interface TiltCal {
  roll0: number;
  pitch0: number;
  screenAngle: number;
}

/** The current pose becomes neutral for the given screen angle. */
export function calibrate(beta: number, gamma: number, screenAngle: number): TiltCal {
  const a = ((screenAngle % 360) + 360) % 360;
  const p = pose(beta, gamma, a);
  return { roll0: p.roll, pitch0: p.pitch, screenAngle: a };
}

const wrap = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

function rate(deg: number, dead: number, full: number): number {
  const m = Math.abs(deg);
  if (m <= dead) return 0;
  return Math.sign(deg) * Math.min(1, (m - dead) / (full - dead));
}

// Positive yawRate = right (same as mouse-right): the screen's right edge tilted down.
// Negative pitchRate = dive: the top of the screen tilted away from you (toward flat).
export function tiltToRates(beta: number, gamma: number, cal: TiltCal, deadDeg = 4, fullDeg = 25): { yawRate: number; pitchRate: number } {
  const p = pose(beta, gamma, cal.screenAngle);
  return { yawRate: rate(p.roll - cal.roll0, deadDeg, fullDeg), pitchRate: rate(wrap(p.pitch - cal.pitch0), deadDeg, fullDeg) };
}

export const STICK_DEAD = 0.12;
/** A thumb pushed "straight up" is easily 15 degrees off: so much sideways (sine) is still straight ahead. */
const STICK_STRAIGHT = 0.26;

/**
 * Joystick: up swims straight on, sideways turns (a little at first, then hard), down turns round; the distance from the
 * centre sets the speed. The fish keeps the heading it has as soon as the stick is up again: steering towards where the
 * camera looks instead made every crooked thumb an endless circle, because the camera follows the fish.
 * Depth is separate: `vertical` +1 (Rise held) / -1 (Dive held) / 0 aims the nose up, down or level.
 */
export function stickToInput(dx: number, dy: number, pitch: number, vertical: -1 | 0 | 1): { yawRate: number; pitchRate: number; throttle: number } {
  const r = Math.min(1, Math.hypot(dx, dy));
  const pitchRate = Math.max(-1, Math.min(1, (vertical * 0.6 - pitch) * 3));
  if (r < STICK_DEAD) return { yawRate: 0, pitchRate, throttle: vertical !== 0 ? 0.35 : 0 }; // rising/diving needs a little way on
  const side = dy > 0 ? r : Math.abs(dx); // pulled back: all the way round, whatever the side
  const turn = Math.max(0, (side - STICK_STRAIGHT * r) / (1 - STICK_STRAIGHT)) ** 1.5;
  const speed = 0.15 + 0.85 * ((r - STICK_DEAD) / (1 - STICK_DEAD));
  return { yawRate: turn && (dx < 0 ? -turn : turn), pitchRate, throttle: speed * (dy > 0.25 * r ? 0.55 : 1) }; // ease off to turn round tightly
}

interface Point {
  x: number;
  y: number;
}
/**
 * The stick stands where the thumb lands (`base` null) and reaches full tilt `R` pixels from there; a thumb that goes on
 * past the rim pulls it along. Returns where it stands now and which way it leans, 0..1.
 */
export function pullStick(base: Point | null, thumb: Point, R: number): { base: Point; x: number; y: number } {
  if (!base) return { base: thumb, x: 0, y: 0 };
  const dx = thumb.x - base.x, dy = thumb.y - base.y, d = Math.hypot(dx, dy);
  if (d <= R) return { base, x: dx / R, y: dy / R };
  return { base: { x: thumb.x - (dx / d) * R, y: thumb.y - (dy / d) * R }, x: dx / d, y: dy / d };
}
