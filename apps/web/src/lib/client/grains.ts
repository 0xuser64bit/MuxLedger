/**
 * Draws a sum of money as grains, one for each hundredth. They start as a sheet
 * that covers the window, pour through one neck into lanes, and then move from
 * one stage to the next as the page scrolls. `money-stages.ts` makes the stages.
 *
 * A grain's position is a function of time and scrolling, and the GPU computes it.
 */

export interface GrainRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How a grain behaves while its stage is on screen. A block is `ROLLING` plus its number. */
export const STILL = 0;
/** Placed in the window and not on the page. */
export const IN_WINDOW = 1;
export const RESTLESS = 2;
/** `x` is the progress along the river, and `y` the place across it, from -1 to 1. */
export const SETTLING = 3;
export const REFUNDING = 4;
/** `x` and `y` are the place in the block, from -0.5 to 0.5. */
export const ROLLING = 5;

/** x, y, order of arrival, tint and behaviour of every grain. */
export const SPOT_SIZE = 5;
/** Tints from 0 to 1 darken the yellow. This one is white, for what is written down. */
export const WHITE = 2;

export interface GrainStage {
  readonly spots: Float32Array;
  /** The side of a grain. */
  readonly size: number;
  /** A second set of grains, for the stage that counts the money twice. */
  readonly copy?: Float32Array;
  /** The stage takes turns between these arrangements. The first equals `spots`. */
  readonly turns?: readonly Float32Array[];
}

/** All positions are relative to the scene, in CSS pixels. */
export interface GrainLayout {
  readonly view: { readonly width: number; readonly height: number };
  readonly pour: GrainRect;
  readonly stages: readonly GrainStage[];
  readonly settling: GrainRect;
  readonly refunding: GrainRect;
  /** The blocks roll along the bottom edge. */
  readonly rail: GrainRect;
  /** The side of each rolling block. */
  readonly blocks: readonly number[];
  /** The words on the last sheet, which its waves leave alone. */
  readonly calm: GrainRect;
  /** Where the scene ends, and the waves with it. */
  readonly end: number;
}

export interface GrainFrame {
  /** Seconds that the stream has been running. */
  readonly time: number;
  /** 0 is the sheet that covers the window, 1 is the stream. */
  readonly intro: number;
  /** 0 is the stream, 1 the first stage, 2 the second, and so on. */
  readonly progress: number;
  /** Which turn is shown. The fraction is the move to the next one. */
  readonly turn: number;
  /** How strong the waves in the last sheet are, from 0 to 1. */
  readonly waves: number;
  /** How far the canvas is below the top of the scene. */
  readonly top: number;
  readonly pointer: { readonly x: number; readonly y: number; readonly strength: number };
}

export interface GrainRenderer {
  resize: (layout: GrainLayout, pixelRatio: number) => void;
  draw: (frame: GrainFrame) => void;
  dispose: () => void;
}

const VERTEX_SHADER = `#version 300 es
precision highp float;

in vec4 a_lane;  // place in its lane, length of the lane, side of the neck (-1 to 1), x in the lane
in vec4 a_rand;
in vec2 a_sheet;
in vec4 a_from;  // x, y, order of arrival, tint
in float a_fromKind;
in vec4 a_to;
in float a_toKind;
in vec2 a_turn;

uniform float u_time;
uniform float u_intro;
uniform float u_move;    // 0 is a_from, 1 is a_to
uniform float u_pouring; // 1 when the stream takes the place of a_from
uniform vec3 u_turning;  // whether a_from and a_to take turns, and how far this turn is
uniform float u_top;
uniform float u_ratio;
uniform vec2 u_view;
uniform vec4 u_pour;
uniform vec3 u_neck;     // x, y, width
uniform vec3 u_pointer;
uniform vec4 u_size;     // sheet, stream, a_from, a_to
uniform vec4 u_settling;
uniform vec4 u_refunding;
uniform vec4 u_rail;
uniform float u_blocks[8];
uniform vec3 u_calm;     // top and bottom of the words, end of the section
uniform float u_waves;

out vec3 v_color;

const float TAU = 6.2831853;
const vec3 MONEY = vec3(0.992, 0.855, 0.141);
const vec3 SHADE = vec3(0.45, 0.36, 0.05);

float ease(float t) {
  t = clamp(t, 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

/** A detour that is zero at both ends of a move. */
vec2 detour(float t, float reach) {
  float angle = a_rand.x * TAU + t * 4.0;
  return vec2(cos(angle), sin(angle)) * sin(t * 3.14159265) * reach * (0.25 + a_rand.y);
}

vec2 turned(vec2 point, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(point.x * c - point.y * s, point.x * s + point.y * c);
}

/** x and y on the page, and how much of its size the grain keeps. */
vec3 place(vec2 spot, float kind) {
  if (kind < 0.5) return vec3(spot, 1.0);
  if (kind < 1.5) {
    // The grains shrink and grow like the dots of a printed picture.
    float y = spot.y + u_top;
    float outside = smoothstep(0.0, 170.0, max(u_calm.x - y, y - u_calm.y));
    outside *= smoothstep(0.0, 130.0, u_calm.z - y);
    float wave = 0.5 + 0.5 * sin(
      spot.x * 0.006 + spot.y * 0.011 - u_time * 1.1 + 1.8 * sin(spot.x * 0.0043 - u_time * 0.45)
    );
    float near = length(spot - u_pointer.xy) / 130.0;
    float shrink = wave * wave * 0.72 + exp(-near * near) * 0.6 * u_pointer.z;
    return vec3(spot.x, y, 1.0 - min(shrink, 0.84) * outside * u_waves);
  }
  if (kind < 2.5) {
    vec2 phase = vec2(a_rand.y, a_rand.z) * TAU + u_time * (0.5 + a_rand.x);
    return vec3(spot + vec2(sin(phase.x), cos(phase.y)) * 7.0, 1.0);
  }
  if (kind < 3.5) {
    // Widens on its way out of the window.
    float along = fract(spot.x + u_time * 90.0 / u_settling.z);
    float wide = mix(0.2, 0.5, smoothstep(0.0, 0.7, along)) * u_settling.w;
    float middle = u_settling.y + u_settling.w * 0.5;
    float wave = sin(along * 8.0 - u_time * 1.3) * 7.0 * along;
    return vec3(u_settling.x + along * u_settling.z, middle + spot.y * wide + wave, 1.0);
  }
  if (kind < 4.5) {
    float along = fract(spot.x + u_time * 55.0 / u_refunding.z);
    float drop = mix(0.12, 0.88, ease(along));
    return vec3(
      u_refunding.x + along * u_refunding.z,
      u_refunding.y + drop * u_refunding.w + spot.y * u_refunding.w * 0.1,
      1.0 - smoothstep(0.96, 1.0, along)
    );
  }
  // A square that rolls falls over its lower right corner, a quarter turn at a time.
  int block = int(kind - 4.5);
  float side = u_blocks[block];
  float widest = u_blocks[7];
  float track = u_rail.z + widest * 3.0;
  float travelled = mod(u_time * 64.0 + track * (float(block) + 0.62) / 4.0, track);
  float quarters = floor(travelled / side);
  float tilt = pow(fract(travelled / side), 1.7) * TAU * 0.25;
  vec2 fromCorner = turned(spot, mod(quarters, 4.0) * TAU * 0.25) - 0.5;
  vec2 corner = vec2(
    u_rail.x - widest * 1.5 + (quarters + 1.0) * side,
    u_rail.y + u_rail.w
  );
  return vec3(corner + turned(fromCorner * side, tilt), 1.0);
}

vec3 tinted(float tint) {
  return tint > 1.5 ? vec3(1.0) : mix(MONEY, SHADE, tint);
}

void main() {
  float move = ease((u_move - a_to.z * 0.48 - a_rand.x * 0.12) / 0.4);
  float turn = ease((u_turning.z - a_rand.z * 0.45) / 0.55);

  vec3 to = place(mix(a_to.xy, a_turn, turn * u_turning.y), a_toKind);
  vec3 from;
  vec3 fromColor;
  bool exact = move >= 1.0 && a_toKind < 0.5;
  float exactSize = u_size.w;
  if (u_pouring > 0.5) {
    // The stream: loose above the neck, exact below it.
    float start = u_pour.y - 40.0;
    float y = start + mod(a_lane.x + u_time * 58.0, a_lane.y);
    float born = smoothstep(0.0, 110.0, y - start);
    float loose = 1.0 - clamp((y - start) / (u_neck.y - start), 0.0, 1.0);
    float sorted = ease((y - u_neck.y) / (u_pour.w * 0.34));
    float x = u_neck.x + a_lane.z * (u_neck.z * 0.5 + u_pour.z * 0.62 * pow(loose, 1.6));
    x += loose * sin(y * 0.008 + u_time * 0.8 + a_rand.x * TAU) * 44.0;
    x += loose * sin(y * 0.021 - u_time * 1.1 + a_rand.y * TAU) * 20.0;
    x += loose * sin(u_time * 0.4 + loose * 3.6) * u_pour.z * 0.11;
    x = mix(x, a_lane.w, sorted);
    y += loose * born * sin(u_time * 0.9 + a_rand.z * TAU) * 28.0;
    from = vec3(
      x,
      y,
      u_size.y * (1.0 + loose * (pow(a_rand.z, 9.0) * 2.8 - 0.25 * a_rand.w)) * born
    );
    fromColor = tinted(loose * a_rand.w * 0.8);
    if (sorted >= 1.0 && move <= 0.0) {
      exact = true;
      exactSize = u_size.y;
    }
  } else {
    from = place(mix(a_from.xy, a_turn, turn * u_turning.x), a_fromKind);
    from.z *= u_size.z;
    fromColor = tinted(a_from.w);
    if (move <= 0.0 && a_fromKind < 0.5) {
      exact = true;
      exactSize = u_size.z;
    }
  }
  to.z *= u_size.w;

  vec2 position = mix(from.xy, to.xy, move) + detour(move, 110.0);
  // Only what changes moves. The part that every address shares stays where it is.
  if (u_turning.x > 0.5 && distance(a_from.xy, a_turn) > 0.01) position += detour(turn, 26.0);
  if (u_turning.y > 0.5 && distance(a_to.xy, a_turn) > 0.01) position += detour(turn, 26.0);
  float size = mix(from.z, to.z, move);
  position.y -= u_top;

  // At rest every grain covers whole pixels, or the even gaps would shimmer.
  if (exact) {
    float odd = mod(floor(exactSize * u_ratio + 0.5), 2.0) * 0.5;
    position = (floor(position * u_ratio) + odd) / u_ratio;
  }

  // The sheet tears from the right, so the words appear last. A grain shrinks as
  // soon as it comes loose, which leaves a clean edge that sweeps across.
  float torn = (u_intro - (1.0 - a_sheet.x / u_view.x) * 0.46 - a_rand.z * 0.1) / 0.44;
  float away = ease(torn);
  position = mix(a_sheet, position, away) + detour(away, 300.0);
  size = mix(u_size.x, size, smoothstep(0.02, 0.3, torn));

  vec2 offset = position - u_pointer.xy;
  float gap = max(length(offset), 0.001);
  float reach = 120.0;
  bool inSheet = a_toKind > 0.5 && a_toKind < 1.5 && move > 0.5;
  if (gap < reach && !inSheet) {
    float push = (reach - gap) * (0.55 + 0.45 * a_rand.y) * u_pointer.z;
    position += offset / gap * push;
  }

  v_color = mix(MONEY, mix(fromColor, tinted(a_to.w), move), away);

  vec2 clip = position / u_view * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  gl_PointSize = max(size * u_ratio, 1.0);
  // A grain without a size is not there, although a point is a pixel at least.
  if (size <= 0.01) gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec3 v_color;
out vec4 color;
void main() {
  color = vec4(v_color, 1.0);
}`;

/** The attributes that no stage changes. */
const ATTRIBUTES = [
  ['a_lane', 4],
  ['a_rand', 4],
  ['a_sheet', 2],
] as const;

/** Room between two lanes of the stream. */
const LANE_GAP = 16;

/** Repeatable, so that every visit shows the same arrangement. */
export function randomSource(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The numbers below `length`, in a random order. */
export function shuffle(length: number, random: () => number): Uint32Array {
  const order = Uint32Array.from({ length }, (_, index) => index);
  for (let index = length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    const kept = order[index] ?? 0;
    order[index] = order[other] ?? 0;
    order[other] = kept;
  }
  return order;
}

interface Packing {
  /** The centre of grain `index`, filling the rectangle column by column. */
  readonly at: (index: number) => { readonly x: number; readonly y: number };
  readonly cell: number;
}

export function pack(rect: GrainRect, count: number): Packing {
  const rows = Math.max(1, Math.round(rect.height / Math.sqrt((rect.width * rect.height) / count)));
  const columns = Math.max(1, Math.ceil(count / rows));
  const width = rect.width / columns;
  return {
    // The columns differ by one grain at most, and each spans the full height.
    at: (index) => {
      const column = Math.floor((index * columns) / count);
      const first = Math.ceil((column * count) / columns);
      const next = Math.ceil(((column + 1) * count) / columns);
      return {
        x: rect.x + (column + 0.5) * width,
        y: rect.y + ((index - first + 0.5) * rect.height) / (next - first),
      };
    },
    cell: Math.max(width, rect.height / Math.floor(count / columns)),
  };
}

function link(gl: WebGL2RenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** `counts` has the number of grains of each invoice. Returns null without WebGL 2. */
export function createGrains(
  canvas: HTMLCanvasElement,
  counts: readonly number[],
): GrainRenderer | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false });
  const program = gl && link(gl);
  if (!gl || !program) return null;

  const total = counts.reduce((sum, count) => sum + count, 0);
  const vertexArray = gl.createVertexArray();
  gl.bindVertexArray(vertexArray);
  const data = ATTRIBUTES.map(([name, size]) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    return { buffer, values: new Float32Array(total * size) };
  });
  const [lane, rand, sheet] = data.map(({ values }) => values) as [
    Float32Array,
    Float32Array,
    Float32Array,
  ];
  const random = randomSource(6_397_439);
  for (let index = 0; index < rand.length; index += 1) rand[index] = random();

  const attribute = (name: string) => {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    return location;
  };
  const from = [attribute('a_from'), attribute('a_fromKind')] as const;
  const to = [attribute('a_to'), attribute('a_toKind')] as const;
  const turned = attribute('a_turn');
  const stride = SPOT_SIZE * Float32Array.BYTES_PER_ELEMENT;
  const point = ([spot, kind]: readonly [number, number], buffer: WebGLBuffer) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(spot, 4, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(kind, 1, gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
  };

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = {
    time: uniform('u_time'),
    intro: uniform('u_intro'),
    move: uniform('u_move'),
    pouring: uniform('u_pouring'),
    turning: uniform('u_turning'),
    top: uniform('u_top'),
    ratio: uniform('u_ratio'),
    view: uniform('u_view'),
    pour: uniform('u_pour'),
    neck: uniform('u_neck'),
    pointer: uniform('u_pointer'),
    size: uniform('u_size'),
    settling: uniform('u_settling'),
    refunding: uniform('u_refunding'),
    rail: uniform('u_rail'),
    blocks: uniform('u_blocks'),
    calm: uniform('u_calm'),
    waves: uniform('u_waves'),
  };

  interface LoadedStage {
    readonly size: number;
    readonly turns: readonly WebGLBuffer[];
    readonly copy: WebGLBuffer | null;
  }
  let stages: readonly LoadedStage[] = [];
  let sheetSize = 1;
  let streamSize = 1;

  const load = (values: Float32Array): WebGLBuffer => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    return buffer;
  };
  const unload = () => {
    for (const { turns, copy } of stages) {
      for (const buffer of turns) gl.deleteBuffer(buffer);
      gl.deleteBuffer(copy);
    }
    stages = [];
  };

  return {
    resize({ view, pour, stages: next, settling, refunding, rail, blocks, calm, end }, pixelRatio) {
      canvas.width = Math.round(view.width * pixelRatio);
      canvas.height = Math.round(view.height * pixelRatio);

      // As far apart along the lanes as across them, so the stream reads as a grid.
      const gaps = LANE_GAP * (counts.length - 1);
      const widest = Math.min(pour.width * 0.78, 500) - gaps;
      const wanted = Math.sqrt((widest * pour.height * 1.3) / total);
      // Whole pixels, for the same reason as in the shader.
      const pitch = Math.max(2, Math.round(wanted * pixelRatio)) / pixelRatio;
      streamSize = Math.max(1, Math.round(pitch * pixelRatio * 0.74)) / pixelRatio;
      const columnsInAll = (total * pitch) / (pour.height * 1.3);
      const columnsOf = (count: number) => Math.max(1, Math.round((columnsInAll * count) / total));
      const lanesWidth = counts.reduce((sum, count) => sum + columnsOf(count) * pitch, gaps);
      const neckX = pour.x + pour.width / 2;

      const shuffled = randomSource(34_525);
      let grain = 0;
      let laneX = Math.round(neckX - lanesWidth / 2);
      for (const count of counts) {
        const columns = columnsOf(count);
        const laneLength = Math.ceil(count / columns) * pitch;
        for (let index = 0; index < count; index += 1, grain += 1) {
          lane.set(
            [
              Math.floor(index / columns) * pitch,
              laneLength,
              ((shuffled() + shuffled() + shuffled()) / 1.5 - 1) * 1.15,
              laneX + ((index % columns) + 0.5) * pitch,
            ],
            grain * 4,
          );
        }
        laneX += columns * pitch + LANE_GAP;
      }

      // Any grain can start anywhere on the sheet.
      const inSheet = pack({ x: 0, y: 0, width: view.width, height: view.height }, total);
      sheetSize = inSheet.cell + 1.5;
      shuffle(total, shuffled).forEach((place, index) => {
        const { x, y } = inSheet.at(place);
        sheet.set([x, y], index * 2);
      });

      for (const { buffer, values } of data) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
      }
      unload();
      stages = next.map(({ spots, size, copy, turns }) => ({
        size,
        turns: (turns ?? [spots]).map(load),
        copy: copy ? load(copy) : null,
      }));

      gl.useProgram(program);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(uniforms.ratio, pixelRatio);
      gl.uniform2f(uniforms.view, view.width, view.height);
      gl.uniform4f(uniforms.pour, pour.x, pour.y, pour.width, pour.height);
      gl.uniform3f(uniforms.neck, neckX, pour.y + pour.height * 0.52, Math.min(74, pour.width / 6));
      for (const [location, rect] of [
        [uniforms.settling, settling],
        [uniforms.refunding, refunding],
        [uniforms.rail, rail],
      ] as const) {
        gl.uniform4f(location, rect.x, rect.y, rect.width, rect.height);
      }
      const sides = new Float32Array(8);
      sides.set(blocks.slice(0, 7));
      sides[7] = Math.max(...blocks);
      gl.uniform1fv(uniforms.blocks, sides);
      gl.uniform3f(uniforms.calm, calm.y, calm.y + calm.height, end);
    },

    draw({ time, intro, progress, turn, waves, top, pointer }) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // Stage 0 is the stream, which has no buffer.
      const index = Math.min(Math.floor(progress), stages.length - 1);
      const next = stages[index];
      if (!next) return;
      const current = stages[index - 1];
      const shown = ({ turns }: LoadedStage) => turns[Math.floor(turn) % turns.length] ?? null;

      gl.uniform1f(uniforms.time, time);
      gl.uniform1f(uniforms.intro, intro);
      gl.uniform1f(uniforms.move, progress - index);
      gl.uniform1f(uniforms.pouring, current ? 0 : 1);
      gl.uniform1f(uniforms.top, top);
      gl.uniform1f(uniforms.waves, waves);
      gl.uniform3f(uniforms.pointer, pointer.x, pointer.y, pointer.strength);
      gl.uniform4f(uniforms.size, sheetSize, streamSize, current?.size ?? streamSize, next.size);

      const fromSpots = shown(current ?? next);
      const toSpots = shown(next);
      if (!fromSpots || !toSpots) return;
      const turning = [current, next].find((stage) => stage && stage.turns.length > 1);
      const nextTurn = turning?.turns[(Math.floor(turn) + 1) % turning.turns.length] ?? toSpots;
      gl.bindBuffer(gl.ARRAY_BUFFER, nextTurn);
      gl.vertexAttribPointer(turned, 2, gl.FLOAT, false, stride, 0);
      gl.uniform3f(
        uniforms.turning,
        turning && turning === current ? 1 : 0,
        turning && turning === next ? 1 : 0,
        turn % 1,
      );

      if (current?.copy || next.copy) {
        point(from, current?.copy ?? fromSpots);
        point(to, next.copy ?? toSpots);
        gl.drawArrays(gl.POINTS, 0, total);
      }
      point(from, fromSpots);
      point(to, toSpots);
      gl.drawArrays(gl.POINTS, 0, total);
    },

    dispose() {
      unload();
      for (const { buffer } of data) gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vertexArray);
      gl.deleteProgram(program);
    },
  };
}
