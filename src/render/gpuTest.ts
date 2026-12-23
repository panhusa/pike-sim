/** How fast is this graphics chip? One small, sum-heavy picture drawn over and over, timed until the chip has really finished. */

const SIZE = 512;
/** Long enough for a sleeping chip to wake up, and for a laptop's to end its first sprint. */
const RUN_MS = 220;

/** The speed kept up at the end of the run: the median of its last third. null when nothing was measured. */
export function sustainedMs(times: readonly number[]): number | null {
  const last = times.slice(-Math.ceil(times.length / 3)).sort((a, b) => a - b);
  return last[Math.floor(last.length / 2)] ?? null;
}

const VERTEX = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
// the same kind of sums as the water light in the game
const FRAGMENT = `#version 300 es
precision highp float;
uniform float t;
out vec4 c;
void main() {
  vec2 q = gl_FragCoord.xy * 0.02, i = q;
  float s = 0.0;
  for (int n = 0; n < 24; n++) {
    float k = t * (1.0 - 3.5 / float(n + 1));
    i = q + vec2(cos(k - i.x) + sin(k + i.y), sin(k - i.y) + cos(k + i.x));
    s += 1.0 / length(vec2(q.x / (sin(i.x + k) + 1.5), q.y / (cos(i.y + k) + 1.5)));
  }
  c = vec4(fract(s), i, 1.0);
}`;

/** Milliseconds the graphics chip needs for the test picture (GPU_REFERENCE_MS on an Intel HD 4400), or null when it cannot be measured. */
export function measureGpu(): number | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false });
  if (!gl) return null;
  try {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const t = gl.getUniformLocation(program, "t"), pixel = new Uint8Array(4);
    const draw = (n: number): void => {
      gl.uniform1f(t, n * 0.1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits until it is drawn
    };
    draw(0); // drivers finish compiling on the first draw
    const times: number[] = [];
    const start = performance.now();
    for (let n = 1, from = start; n < 600 && (n < 4 || from - start < RUN_MS); n++) {
      draw(n);
      const now = performance.now();
      times.push(now - from);
      from = now;
    }
    // a browser that rounds its clock to whole milliseconds can report 0
    const ms = sustainedMs(times);
    return gl.isContextLost() || ms === null ? null : Math.max(ms, 0.1);
  } catch {
    return null;
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
