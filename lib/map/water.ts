import { DETECTIONS } from "@/lib/explorer/detection";
import type { Current } from "@/lib/map/current";
import type { MapMark } from "@/lib/map/layout";
import {
  CORE,
  CORE_INK,
  FLOW,
  INK,
  LINK,
  TEXTURE_WIDTH,
  WHIRL,
} from "@/lib/map/shaders";

/** Drawn on Reflex Blue: styles/base.css has the same colours for the page. */
const RED = "#ff6b5e";
const DEEP = "#e5352b";
const SUN = "#ffcc00";
const INK_BLUE = "#aebcff";

const FLOW_STRENGTH = 0.45;
/** Strokes in a line of the current. */
const FLOW_STROKES = 28;
/** Seconds a mark takes to its new place. */
const MOVE = 0.35;
/** Links past these are drawn by nobody's eye. */
const MOST_LINKS = 1000;
/** A frame that takes this many seconds is late, and this many of them in a row are enough. */
const LATE = 0.05;
const MOST_LATE = 8;
/** Milliseconds without a reader before the water comes to rest: a map can stay open all day. */
const REST = 20_000;

export interface MapLink {
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** The far end is detected. */
  detected: boolean;
}

interface Placed extends MapMark {
  slot: number;
  alpha: number;
  /** Where it comes from. */
  from: { x: number; y: number; radius: number; alpha: number };
  leaving: boolean;
}

interface Focus {
  /** Under the pointer. */
  hot: string | null;
  selected: string | null;
  /** What stays bright; the rest pales. Null keeps all. */
  lit: ReadonlySet<string> | null;
}

interface Program {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation>;
}

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compile(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): Program {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(
      gl.getProgramInfoLog(program) ?? "The map's shaders failed",
    );
  }
  const uniforms = new Map<string, WebGLUniformLocation>();
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i += 1) {
    const name = gl.getActiveUniform(program, i)!.name;
    uniforms.set(name, gl.getUniformLocation(program, name)!);
  }
  return { program, uniforms };
}

/** Everything WebGL holds; made again when the browser takes the context away. */
function createPaint(gl: WebGL2RenderingContext) {
  const texture = () => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
    }
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    }
    return made;
  };
  const paint = {
    whirl: compile(gl, WHIRL, INK),
    core: compile(gl, CORE, CORE_INK),
    flow: compile(gl, FLOW, INK),
    link: compile(gl, LINK, INK),
    marks: texture(),
    lines: texture(),
    links: texture(),
  };
  gl.bindVertexArray(gl.createVertexArray());
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return paint;
}

function stillMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The map's picture. Marks keep their place in the buffer from one layout to the next, so an
 * object travels to its new spot. Without WebGL 2 the same picture is drawn on a 2D canvas,
 * standing still; it stands still for reduced motion too.
 */
export class Water {
  private readonly gl: WebGL2RenderingContext | null;
  private readonly flat: CanvasRenderingContext2D | null;
  private paint: ReturnType<typeof createPaint> | null = null;
  private marks = new Map<string, Placed>();
  private slots = 0;
  private current: Current | null = null;
  private links: readonly MapLink[] = [];
  private focus: Focus = { hot: null, selected: null, lit: null };
  private width = 0;
  private height = 0;
  private ratio = 1;
  private scroll = 0;
  /** Seconds the water has run; it starts in the middle of its way. */
  private time = 40;
  /** How far the marks are from their last place to this one. */
  private mixed = 1;
  private frame = 0;
  private last = 0;
  private awake = 0;
  private running = false;
  private late = 0;
  /** This computer draws too slowly for the water to move: it stands still. */
  private tired = false;
  private readonly listening = new AbortController();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext("webgl2", {
      premultipliedAlpha: true,
      antialias: false,
    });
    this.flat = this.gl ? null : canvas.getContext("2d");
    if (this.gl) this.paint = createPaint(this.gl);
    const { signal } = this.listening;
    canvas.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        this.paint = null;
      },
      { signal },
    );
    canvas.addEventListener(
      "webglcontextrestored",
      () => {
        if (!this.gl) return;
        this.paint = createPaint(this.gl);
        this.uploadMarks();
        this.uploadCurrent();
        this.uploadLinks();
        this.wake();
      },
      { signal },
    );
    for (const type of ["pointermove", "keydown", "visibilitychange"]) {
      document.addEventListener(type, () => this.wake(), {
        signal,
        passive: true,
      });
    }
  }

  resize(width: number, height: number): void {
    // A large picture is drawn a little coarser, so that every frame is on time.
    const coarse = width * height > 1.6e6 ? 0.8 : 1;
    const ratio = Math.min(2, window.devicePixelRatio || 1) * coarse;
    if (
      width === this.width &&
      height === this.height &&
      ratio === this.ratio
    ) {
      return;
    }
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.wake();
  }

  scrollTo(top: number): void {
    this.scroll = top;
    this.wake();
  }

  /** Put the marks in their places. `at once` skips the way there: a resize, a first drawing. */
  setMarks(marks: readonly MapMark[], atOnce: boolean): void {
    const instant = atOnce || this.tired || stillMotion() || !this.gl;
    const before = this.marks;
    const now = (mark: Placed) => {
      const { from } = mark;
      const m = this.mixed;
      return {
        x: from.x + (mark.x - from.x) * m,
        y: from.y + (mark.y - from.y) * m,
        radius: from.radius + (mark.radius - from.radius) * m,
        alpha: from.alpha + (mark.alpha - from.alpha) * m,
      };
    };
    const next = new Map<string, Placed>();
    for (const mark of marks) {
      const known = instant ? undefined : before.get(mark.id);
      next.set(mark.id, {
        ...mark,
        slot: next.size,
        alpha: 1,
        leaving: false,
        from: known
          ? now(known)
          : { x: mark.x, y: mark.y, radius: mark.radius * 0.2, alpha: 0 },
      });
    }
    if (!instant) {
      for (const [id, mark] of before) {
        if (next.has(id) || mark.leaving) continue;
        const from = now(mark);
        next.set(id, {
          ...mark,
          x: from.x,
          y: from.y,
          radius: from.radius * 0.3,
          alpha: 0,
          slot: next.size,
          leaving: true,
          from,
        });
      }
    }
    this.marks = next;
    this.slots = next.size;
    this.mixed = instant ? 1 : 0;
    this.uploadMarks();
    this.wake();
  }

  setCurrent(current: Current): void {
    this.current = current;
    this.uploadCurrent();
    this.wake();
  }

  setLinks(links: readonly MapLink[]): void {
    this.links = links.slice(0, MOST_LINKS);
    this.uploadLinks();
    this.wake();
  }

  setFocus(focus: Focus): void {
    this.focus = focus;
    this.uploadMarks();
    this.wake();
  }

  /** The mark at a point of the map, or the one it is nearly on. */
  near(x: number, y: number): MapMark | null {
    let best: MapMark | null = null;
    let least = Infinity;
    for (const mark of this.marks.values()) {
      if (mark.leaving) continue;
      const away = Math.hypot(mark.x - x, mark.y - y) - mark.radius * 0.6;
      if (away < least && away < Math.max(12, mark.radius * 1.4)) {
        least = away;
        best = mark;
      }
    }
    return best;
  }

  /** Draw again, and go on for as long as somebody is there. */
  wake(): void {
    this.awake = performance.now();
    this.frame ||= requestAnimationFrame((now) => this.tick(now));
  }

  destroy(): void {
    this.listening.abort();
    cancelAnimationFrame(this.frame);
    this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private tick(now: number): void {
    this.frame = 0;
    if (!this.width || document.hidden) return;
    const passed = Math.min(0.2, (now - this.last) / 1000);
    this.last = now;
    if (this.running) this.late = passed > LATE ? this.late + 1 : 0;
    // Without a graphics card a moving picture would take the whole processor.
    if (this.late >= MOST_LATE) this.tired = true;
    const still = this.tired || stillMotion() || !this.gl;
    // After a pause the water goes on from where it was, and does not jump.
    if (!still) this.time += Math.min(0.05, passed);
    if (this.mixed < 1) this.mixed = Math.min(1, this.mixed + passed / MOVE);
    if (this.gl) this.draw(this.gl);
    else this.drawFlat();
    this.running = this.mixed < 1 || (!still && now - this.awake < REST);
    if (this.running) {
      this.frame = requestAnimationFrame((next) => this.tick(next));
    }
  }

  private uploadMarks(): void {
    const { gl, paint } = this;
    if (!gl || !paint) return;
    const { hot, selected, lit } = this.focus;
    const rows = Math.max(1, Math.ceil((this.slots * 4) / TEXTURE_WIDTH));
    const data = new Float32Array(TEXTURE_WIDTH * rows * 4);
    for (const mark of this.marks.values()) {
      const { from, slot, id } = mark;
      const pale = lit !== null && !lit.has(id);
      const share = pale ? 0.35 : 1;
      const kind = DETECTIONS.indexOf(mark.detection);
      const turn = slot % 2 ? 1 : -1;
      data.set([from.x, from.y, from.radius, from.alpha * share], slot * 16);
      data.set(
        [mark.x, mark.y, mark.radius, mark.alpha * share],
        slot * 16 + 4,
      );
      data.set([kind], slot * 16 + 8);
      data.set(
        [+(id === hot), turn, pale ? 0.6 : 0, +(id === selected)],
        slot * 16 + 12,
      );
    }
    gl.bindTexture(gl.TEXTURE_2D, paint.marks);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      TEXTURE_WIDTH,
      rows,
      0,
      gl.RGBA,
      gl.FLOAT,
      data,
    );
  }

  private uploadCurrent(): void {
    const { gl, paint, current } = this;
    if (!gl || !paint || !current) return;
    gl.bindTexture(gl.TEXTURE_2D, paint.lines);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG32F,
      current.steps,
      current.lines,
      0,
      gl.RG,
      gl.FLOAT,
      current.points,
    );
  }

  private uploadLinks(): void {
    const { gl, paint, links } = this;
    if (!gl || !paint || !links.length) return;
    const data = new Float32Array(links.length * 8);
    links.forEach(({ from, to, detected }, i) => {
      data.set([from.x, from.y, to.x, to.y, 0.12, +detected], i * 8);
    });
    gl.bindTexture(gl.TEXTURE_2D, paint.links);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      links.length * 2,
      1,
      0,
      gl.RGBA,
      gl.FLOAT,
      data,
    );
  }

  private draw(gl: WebGL2RenderingContext): void {
    const { paint, current } = this;
    if (!paint) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const strokes = (count: number) =>
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    /** Each program has the uniforms it reads, and no others. */
    const begin = ({ program, uniforms }: Program, per = 0) => {
      gl.useProgram(program);
      const set = (name: string, write: (at: WebGLUniformLocation) => void) => {
        const at = uniforms.get(name);
        if (at) write(at);
      };
      set("size", (at) => gl.uniform2f(at, this.width, this.height));
      set("scroll", (at) => gl.uniform1f(at, this.scroll));
      set("time", (at) => gl.uniform1f(at, this.time));
      set("mixed", (at) => gl.uniform1f(at, this.mixed));
      set("thick", (at) => gl.uniform1f(at, this.ratio < 1.5 ? 1.5 : 1.25));
      set("per", (at) => gl.uniform1i(at, per));
      set("red", (at) => gl.uniform3fv(at, rgb(RED)));
      set("deep", (at) => gl.uniform3fv(at, rgb(DEEP)));
      set("sun", (at) => gl.uniform3fv(at, rgb(SUN)));
      set("ink", (at) => gl.uniform3fv(at, rgb(INK_BLUE)));
      set("strength", (at) => gl.uniform1f(at, FLOW_STRENGTH));
      set("extent", (at) =>
        gl.uniform2i(at, current?.steps ?? 0, current?.lines ?? 0),
      );
      [paint.marks, paint.lines, paint.links].forEach((texture, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      });
      set("marks", (at) => gl.uniform1i(at, 0));
      set("lines", (at) => gl.uniform1i(at, 1));
      set("links", (at) => gl.uniform1i(at, 2));
      gl.activeTexture(gl.TEXTURE0);
    };
    if (current) {
      begin(paint.flow, FLOW_STROKES);
      strokes(current.lines * FLOW_STROKES);
    }
    if (this.links.length) {
      const per = this.links.length > 60 ? 24 : 44;
      begin(paint.link, per);
      strokes(this.links.length * per);
    }
    if (this.slots) {
      const per = this.slots > 1500 ? 12 : this.slots > 600 ? 26 : 54;
      begin(paint.whirl, per);
      strokes(this.slots * per);
      begin(paint.core);
      strokes(this.slots);
    }
  }

  /** Without WebGL: the same picture, standing still. */
  private drawFlat(): void {
    const { flat, current, focus } = this;
    if (!flat) return;
    const { ratio } = this;
    flat.setTransform(ratio, 0, 0, ratio, 0, -this.scroll * ratio);
    flat.clearRect(0, this.scroll, this.width, this.height);
    if (current) {
      flat.lineWidth = 0.7;
      flat.strokeStyle = INK_BLUE;
      flat.globalAlpha = 0.22;
      const { points, lines, steps } = current;
      for (let line = 0; line < lines; line += 2) {
        flat.beginPath();
        for (let i = 0; i < steps; i += 1) {
          const at = (line * steps + i) * 2;
          flat.lineTo(points[at]!, points[at + 1]!);
        }
        flat.stroke();
      }
    }
    flat.lineWidth = 1.2;
    flat.globalAlpha = 0.9;
    for (const { from, to, detected } of this.links) {
      flat.strokeStyle = detected ? SUN : "#fff";
      flat.beginPath();
      flat.moveTo(from.x, from.y);
      flat.lineTo(to.x, to.y);
      flat.stroke();
    }
    for (const {
      id,
      x,
      y,
      radius,
      detection,
      leaving,
    } of this.marks.values()) {
      if (leaving) continue;
      flat.globalAlpha = focus.lit && !focus.lit.has(id) ? 0.35 : 1;
      flat.strokeStyle = flat.fillStyle = detection === "none" ? RED : SUN;
      flat.lineWidth = 1.6;
      for (const share of [0.45, 0.75, 1]) {
        flat.beginPath();
        flat.arc(x, y, radius * share, share * 7, share * 7 + 4.6);
        flat.stroke();
      }
      if (detection === "rule") {
        flat.beginPath();
        flat.arc(x, y, radius * 0.42, 0, 7);
        flat.fill();
      }
      if (id === focus.selected || id === focus.hot) {
        flat.strokeStyle = "#fff";
        flat.lineWidth = id === focus.selected ? 3 : 1.5;
        flat.beginPath();
        flat.arc(x, y, Math.max(radius, 5) * 1.42, 0, 7);
        flat.stroke();
      }
    }
    flat.globalAlpha = 1;
  }
}
