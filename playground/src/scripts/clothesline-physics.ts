/**
 * High-performance Canvas-rendered Verlet Physics Clothesline Engine.
 * - Zero SVG DOM mutations & zero CSS filter:blur per frame.
 * - Driven by a single unified rAF loop from studio-main.ts.
 * - Renders sunlit dust motes + rope cast shadow + braided linen rope + brass anchors
 *   in a single lightweight <canvas> pass (< 0.4ms/frame).
 * - Zero getBoundingClientRect() during pointermove (eliminates layout thrashing).
 */
import { dprCap } from "./quality";
import type { StudioSound } from "./studio-sound";

interface RopeNode {
  x: number;
  y: number;
  ox: number;
  oy: number;
  pinned: boolean;
  mass: number;
}

interface RopeLine {
  nodes: RopeNode[];
  segLen: number;
  geometry: RopeGeometry;
}

interface RopeGeometry {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  slack: number;
  floor: number;
}

interface HangingItem {
  el: HTMLElement;
  button: HTMLElement;
  innerEl: HTMLElement;
  sheenEl: HTMLElement | null;
  action: string;
  desktopNode: number;
  mobileRope: number;
  mobileNode: number;
  // Active anchor resolved during layout so hot loops never allocate lookups.
  anchorRopeIdx: number;
  anchorNodeIdx: number;
  baseTilt: number;
  angle: number;
  angVel: number;
  lastAnchorX: number;
  weight: number;
  hovered: boolean;
  // Cached hover box & smooth tilt targets (applied in rAF, never inside pointermove)
  cachedLeft: number;
  cachedTop: number;
  cachedW: number;
  cachedH: number;
  tiltRx: number;
  tiltRy: number;
  targetRx: number;
  targetRy: number;
  sheenX: number;
  sheenY: number;
  sheenDirty: boolean;
  tiltDirty: boolean;
  dispX: number;
  dispY: number;
  lastTx: number;
  lastTy: number;
  lastDeg: number;
}

interface DustMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
}

export interface ClotheslineCallbacks {
  onOpenArtifact: (action: string, sourceEl: HTMLElement) => void;
  onLayoutChange: () => void;
  onCursorState?: (state: "default" | "rope" | "open" | "book" | "btn", action?: string) => void;
  onFirstInteract?: () => void;
}

const SEGMENTS = 30;
const DESKTOP_PIN_TOP = 108; // Header, clothespin and a small gap.
const FOOTER_GAP = 20;

function useTwoRopes(width: number, height: number): boolean {
  return width <= 767 && (height >= width || height >= 600);
}

export class ClotheslineEngine {
  private stage: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sound: StudioSound;
  private cb: ClotheslineCallbacks;
  private ropes: RopeLine[] = [];
  private items: HangingItem[] = [];
  private motes: DustMote[] = [];
  private reducedMotion = false;
  private isMobile = false;
  private width = 1440;
  private height = 900;
  private readonly footer = document.querySelector<HTMLElement>(".bottom-strip")!;
  private dpr = 1;
  private time = 0;
  private isDark = false;

  // Pointer & drag state
  private px = -999;
  private py = -999;
  private prevPx = -999;
  private prevPy = -999;
  private dragRopeIdx = -1;
  private dragNodeIdx = -1;
  private dragPointerId = -1;
  private dragStartX = 0;
  private dragStartY = 0;
  private draggedDist = 0;
  private draggedHanger: HangingItem | null = null;
  private activeHanger: HangingItem | null = null;
  private lastPluckTime = 0;
  private paused = false;
  private resizePending = false;
  private tierGlideUntil = 0;
  private physAccum = 0;

  // Interactive spring dot-matrix state (offscreen static blit + O(1) active-dot deltas)
  private finePointer = false;
  private springDotsActive = false;
  private dotCount = 0;
  private dotCols = 0;
  private dotRows = 0;
  private dotGap = 28;
  private frameStamp = 0;
  private dotX = new Float32Array(0);
  private dotY = new Float32Array(0);
  private dotUx = new Float32Array(0);
  private dotUy = new Float32Array(0);
  private dotVx = new Float32Array(0);
  private dotVy = new Float32Array(0);
  private dotFx = new Float32Array(0);
  private dotFy = new Float32Array(0);
  private dotAlpha = new Float32Array(0);
  private dotAwake = new Uint8Array(0);
  private dotTouchStamp = new Uint32Array(0);
  private activeDots: number[] = [];
  private dotRipples: Array<{ x: number; y: number; age: number }> = [];

  constructor(stage: HTMLElement, canvas: HTMLCanvasElement, sound: StudioSound, cb: ClotheslineCallbacks) {
    this.stage = stage;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true })!;
    this.sound = sound;
    this.cb = cb;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    this.syncTheme();

    this.motes = Array.from({ length: 18 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.8 + 0.7,
      vx: (Math.random() - 0.35) * 0.00016,
      vy: (Math.random() - 0.5) * 0.00011,
      phase: Math.random() * Math.PI * 2,
    }));

    this.collectItems();
    this.setupLayout();
    this.stage.classList.add("is-positioned");
    this.bindEvents();
    const observer = new ResizeObserver(() => {
      this.resizePending = true;
      this.cb.onLayoutChange();
    });
    observer.observe(this.footer, { box: "border-box" });
    for (const item of this.items) observer.observe(item.button, { box: "border-box" });
  }

  public syncTheme(): void {
    this.isDark = document.documentElement.classList.contains("dark");
  }

  private cancelDrag(): void {
    this.dragRopeIdx = -1;
    this.dragNodeIdx = -1;
    this.dragPointerId = -1;
    this.activeHanger?.el.classList.remove("is-pressed");
    this.activeHanger = null;
    this.draggedDist = 0;
  }

  public setPaused(val: boolean): void {
    this.paused = val;
    if (val) this.cancelDrag();
  }

  /** Gentle impulse wave along the rope (intro & theme switch) */
  public sendBreezeWave(strength = 1): void {
    if (this.reducedMotion) return;
    for (const rope of this.ropes) {
      for (let i = 2; i < rope.nodes.length - 2; i++) {
        const n = rope.nodes[i];
        n.oy -= Math.sin((i / rope.nodes.length) * Math.PI) * 3.6 * strength;
        n.ox -= 1.3 * strength;
      }
    }
    for (const item of this.items) {
      item.angVel += (Math.random() * 0.11 + 0.07) * strength;
    }
  }

  /** Called once per frame by the single unified rAF loop in studio-main.ts */
  public tick(dt: number, nowMs: number, idle = false): void {
    if (this.paused) return;
    if (this.resizePending) {
      this.syncResizeInFrame();
    }
    this.time += dt;

    if (!this.reducedMotion) {
      const FIXED_DT = 1 / 60;
      this.physAccum = Math.min(FIXED_DT * 3, this.physAccum + dt);
      let steps = 0;
      while (this.physAccum >= FIXED_DT && steps < 3) {
        this.stepPhysics(FIXED_DT, !idle);
        this.physAccum -= FIXED_DT;
        steps++;
      }
      this.stepDotGrid(dt);
      this.stepHoverTilts(dt);
      this.renderDOM(dt);
      this.renderCanvas(nowMs);
    }
  }

  /** Drop the pointer so the spring dot grid can go back to sleep after idle. */
  public clearPointer(): void {
    this.px = -999;
    this.py = -999;
  }

  /** True when ropes, hangers, dot springs and ripples have all come to rest. */
  public isSettled(): boolean {
    if (this.dragRopeIdx >= 0 || this.dragPointerId >= 0) return false;
    if (this.resizePending) return false;
    if (this.activeDots.length > 0 || this.dotRipples.length > 0) return false;
    if (performance.now() < this.tierGlideUntil) return false;
    for (const item of this.items) {
      if (item.tiltDirty || Math.abs(item.angVel) > 0.02) return false;
    }
    for (const rope of this.ropes) {
      const nodes = rope.nodes;
      for (let i = 1; i < nodes.length - 1; i++) {
        const n = nodes[i];
        if (Math.abs(n.x - n.ox) > 0.06 || Math.abs(n.y - n.oy) > 0.06) return false;
      }
    }
    return true;
  }

  private collectItems(): void {
    const els = Array.from(this.stage.querySelectorAll<HTMLElement>(".hanger"));
    // 5 balanced artifacts across the 30-segment desktop rope; 2 (top) + 3 (bottom) on mobile
    const desktopNodes = [4, 9, 15, 21, 26];
    const mobileMap = [
      { rope: 0, node: 9 },
      { rope: 0, node: 21 },
      { rope: 1, node: 5 },
      { rope: 1, node: 15 },
      { rope: 1, node: 25 },
    ];
    const baseTilts = [-2.2, 0.6, -1.5, 1.8, -2.0];
    const weights = [1.35, 2.0, 1.35, 1.3, 1.45];

    els.forEach((el, idx) => {
      const innerEl = el.querySelector<HTMLElement>(".hanger-inner") || el;
      const sheenEl = el.querySelector<HTMLElement>(".card-sheen > span");
      const m = mobileMap[idx] || { rope: 0, node: 13 };
      this.items.push({
        el,
        button: el.querySelector<HTMLElement>(".hanger-btn")!,
        innerEl,
        sheenEl,
        action: el.dataset.action || "book",
        desktopNode: desktopNodes[idx] ?? 13,
        mobileRope: m.rope,
        mobileNode: m.node,
        anchorRopeIdx: 0,
        anchorNodeIdx: 0,
        baseTilt: baseTilts[idx] ?? 0,
        angle: baseTilts[idx] ?? 0,
        angVel: 0,
        lastAnchorX: 0,
        weight: weights[idx] ?? 1.5,
        hovered: false,
        cachedLeft: 0,
        cachedTop: 0,
        cachedW: 180,
        cachedH: 220,
        tiltRx: 0,
        tiltRy: 0,
        targetRx: 0,
        targetRy: 0,
        sheenDirty: false,
        sheenX: 50,
        sheenY: 50,
        tiltDirty: false,
        dispX: Number.NaN,
        dispY: Number.NaN,
        lastTx: Number.NaN,
        lastTy: Number.NaN,
        lastDeg: Number.NaN,
      });
    });
  }

  private buildRope(geometry: RopeGeometry): RopeLine {
    const { x0: startX, y0: startY, x1: endX, y1: endY, slack } = geometry;
    const nodes: RopeNode[] = [];
    const totalDx = endX - startX;
    const totalDy = endY - startY;
    const straightDist = Math.hypot(totalDx, totalDy);
    const segLen = (straightDist * slack) / SEGMENTS;

    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      const x = startX + totalDx * t;
      const sag = Math.sin(t * Math.PI) * (this.isMobile ? 18 : 48);
      const y = startY + totalDy * t + sag;
      nodes.push({
        x,
        y,
        ox: x,
        oy: this.reducedMotion ? y : y - sag * 0.12,
        pinned: i === 0 || i === SEGMENTS,
        mass: 1,
      });
    }

    return { nodes, segLen, geometry };
  }

  private layoutRopes(w: number, h: number, mobile: boolean): RopeGeometry[] {
    // An item's lower corners rotate around its top midpoint. Measure before transforms and entrance animations.
    const cards = this.items.map(({ button, mobileRope, desktopNode }) => {
      const width = button.offsetWidth;
      return { width, depth: Math.hypot(button.offsetHeight, width / 2), row: mobileRope, t: desktopNode / SEGMENTS };
    });
    const widest = Math.max(...cards.map(card => card.width));
    const footerTop = h - this.footer.offsetHeight;
    if (mobile) {
      const rowDepth = (row: number) => Math.max(...cards.filter(card => card.row === row).map(card => card.depth));
      const topDepth = rowDepth(0);
      const lowerDepth = rowDepth(1);
      const usable = Math.max(360, footerTop - 56);
      const y1 = Math.round(56 + Math.min(34, Math.max(12, usable * .048)));
      const rowGap = 28; // Clothespins extend above each rope.
      const sagRoom = (w - 24) * .15 + 18;
      // Both rows sag together. Only their difference in height needs space between the cards.
      const rowDrift = sagRoom * .12;
      const available = footerTop - FOOTER_GAP - y1;
      const zoom = Math.max(.1, Math.min(1, (available - sagRoom - rowDrift - rowGap) / (topDepth + lowerDepth)));
      this.stage.style.setProperty("--hanger-zoom", String(zoom));
      const lowerFloor = footerTop - FOOTER_GAP - lowerDepth * zoom;
      const rowSpacing = Math.max(topDepth * zoom + rowGap + rowDrift, Math.min(290, usable * .49));
      const y2 = Math.round(Math.min(y1 + rowSpacing, lowerFloor - sagRoom));
      const lowerPad = Math.max(12, widest * zoom * .5 + 46 - w / 6);
      return [
        { x0: 12, y0: y1, x1: w - 12, y1: y1 + 3, slack: 1.012, floor: y2 - rowGap },
        { x0: lowerPad, y0: y2 + 3, x1: w - lowerPad, y1: y2 - 2, slack: 1.012, floor: lowerFloor },
      ];
    }
    const yLeft = Math.max(138, h * .245);
    const yRight = Math.max(150, h * .262);
    const pinTop = Math.min(DESKTOP_PIN_TOP, footerTop * .24);
    const available = footerTop - FOOTER_GAP - pinTop - (yRight - yLeft);
    const depth = Math.max(...cards.map(card => card.depth));
    // A short landscape window needs room for both the swing and legible cards between pins.
    const pinSpacing = widest * SEGMENTS / 5;
    const compactZoom = Math.max(.1, Math.min(.5, (available - 40) / (depth + .19 * pinSpacing)));
    const span = Math.min(w - 64, Math.max(1, (available - 40 - depth * compactZoom) / .19));
    const pad = (w - span) / 2;
    const sagRoom = span * .19 + 40;
    // The envelope is only for placing the anchors. The physics engine draws every frame.
    const swings = cards.map(({ t }) => sagRoom * 4 * t * (1 - t));
    const zoom = Math.max(.1, Math.min(1, span / pinSpacing,
      ...cards.map((card, i) => (available - swings[i]) / card.depth)));
    this.stage.style.setProperty("--hanger-zoom", String(zoom));
    const bottom = Math.max(...cards.map((card, i) =>
      yLeft + (yRight - yLeft) * card.t + swings[i] + card.depth * zoom));
    const lift = Math.min(yLeft - pinTop, Math.max(0, bottom + FOOTER_GAP - footerTop));
    const floor = footerTop - FOOTER_GAP - depth * zoom;
    return [{ x0: pad, y0: yLeft - lift, x1: w - pad, y1: yRight - lift, slack: 1.036, floor }];
  }

  /**
   * Device pixel ratio capped by both the quality tier and a total pixel budget.
   * A 1440x900@2 canvas is 5.2M px cleared every tick; capping the backing store
   * at ~2.6M px keeps ropes crisp while cutting fill-rate on high-DPI desktops.
   */
  private computeDpr(w: number, h: number): number {
    const tierCap = Math.min(window.devicePixelRatio || 1, dprCap);
    const area = w * h;
    if (area <= 0) return tierCap;
    const budget = Math.sqrt(2_600_000 / area);
    return Math.max(1, Math.min(tierCap, budget));
  }

  private setupLayout(preserveDisplayPos = false): void {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.isMobile = useTwoRopes(this.width, this.height);
    this.dpr = this.computeDpr(this.width, this.height);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const specs = this.layoutRopes(this.width, this.height, this.isMobile);
    this.ropes = specs.map((sp) => this.buildRope(sp));

    for (const item of this.items) {
      const ropeIdx = this.isMobile ? item.mobileRope : 0;
      const nodeIdx = this.isMobile ? item.mobileNode : item.desktopNode;
      const rope = this.ropes[ropeIdx];
      item.anchorRopeIdx = rope ? ropeIdx : 0;
      item.anchorNodeIdx = nodeIdx;
      if (rope && rope.nodes[nodeIdx]) {
        rope.nodes[nodeIdx].mass = this.isMobile ? Math.min(1.55, item.weight) : item.weight;
        item.lastAnchorX = rope.nodes[nodeIdx].x;
        if (!preserveDisplayPos) {
          item.dispX = Number.NaN;
          item.dispY = Number.NaN;
        } else {
          item.dispY = Math.min(item.dispY, rope.geometry.floor);
        }
      }
    }

    const steps = this.reducedMotion ? 48 : (preserveDisplayPos ? 14 : 32);
    for (let s = 0; s < steps; s++) {
      this.stepPhysics(0.016, false);
    }
    this.rebuildDotGrid();
    this.renderDOM(preserveDisplayPos ? 0.016 : 1);
    this.renderCanvas(performance.now());
  }

  /** Pre-allocate 28px stationery dot grid on fine-pointer desktop and bake static offscreen buffer */
  private rebuildDotGrid(): void {
    const enable = this.finePointer && !this.reducedMotion && !this.isMobile;
    this.springDotsActive = enable;
    this.activeDots = [];
    this.dotRipples = [];
    if (!enable) {
      this.dotCount = 0;
      this.dotCols = 0;
      this.dotRows = 0;
      return;
    }

    const gap = this.dotGap;
    const cols = Math.floor((this.width - 14) / gap) + 1;
    const rows = Math.floor((this.height - 14) / gap) + 1;
    const count = Math.max(0, cols * rows);
    this.dotCount = count;
    this.dotCols = cols;
    this.dotRows = rows;
    this.dotX = new Float32Array(count);
    this.dotY = new Float32Array(count);
    this.dotUx = new Float32Array(count);
    this.dotUy = new Float32Array(count);
    this.dotVx = new Float32Array(count);
    this.dotVy = new Float32Array(count);
    this.dotFx = new Float32Array(count);
    this.dotFy = new Float32Array(count);
    this.dotAlpha = new Float32Array(count);
    this.dotAwake = new Uint8Array(count);
    this.dotTouchStamp = new Uint32Array(count);

    const cx = this.width * 0.5;
    const cy = this.height * 0.48;
    const rx = Math.max(200, this.width * 0.46);
    const ry = Math.max(180, this.height * 0.44);

    let k = 0;
    for (let r = 0; r < rows; r++) {
      const y = 14 + r * gap;
      const ny = (y - cy) / ry;
      for (let c = 0; c < cols; c++) {
        const x = 14 + c * gap;
        const nx = (x - cx) / rx;
        const dist = Math.sqrt(nx * nx + ny * ny);
        const mask = Math.max(0.08, Math.min(1, 1.05 - dist * 0.72));
        this.dotX[k] = x;
        this.dotY[k] = y;
        this.dotAlpha[k] = mask;
        k++;
      }
    }
  }

  /** Step damped spring physics ONLY over O(1) spatial bounds near pointer, ripples, and settling dots */
  private stepDotGrid(dt: number): void {
    if (!this.springDotsActive || this.dotCount === 0) return;

    for (let i = this.dotRipples.length - 1; i >= 0; i--) {
      this.dotRipples[i].age += dt;
      if (this.dotRipples[i].age > 0.88) {
        this.dotRipples.splice(i, 1);
      }
    }

    const px = this.px;
    const py = this.py;
    const pointerOn = px > -100 && py > -100;
    const hasRipples = this.dotRipples.length > 0;
    if (!pointerOn && !hasRipples && this.activeDots.length === 0) return;

    const stamp = ++this.frameStamp;
    const gap = this.dotGap;
    const cols = this.dotCols;
    const rows = this.dotRows;

    if (pointerOn) {
      const radius = 116;
      const radiusSq = radius * radius;
      const r0 = Math.max(0, Math.floor((py - radius - 14) / gap));
      const r1 = Math.min(rows - 1, Math.ceil((py + radius - 14) / gap));
      const c0 = Math.max(0, Math.floor((px - radius - 14) / gap));
      const c1 = Math.min(cols - 1, Math.ceil((px + radius - 14) / gap));
      for (let r = r0; r <= r1; r++) {
        const rowOff = r * cols;
        for (let c = c0; c <= c1; c++) {
          const idx = rowOff + c;
          const dx = this.dotX[idx] - px;
          const dy = this.dotY[idx] - py;
          const dSq = dx * dx + dy * dy;
          if (dSq < radiusSq && dSq > 0.5) {
            const d = Math.sqrt(dSq);
            const falloff = 1 - d / radius;
            const push = falloff * falloff * 14.5;
            this.dotFx[idx] += (dx / d) * push;
            this.dotFy[idx] += (dy / d) * push;
            this.dotTouchStamp[idx] = stamp;
            if (!this.dotAwake[idx]) {
              this.dotAwake[idx] = 1;
              this.activeDots.push(idx);
            }
          }
        }
      }
    }

    if (hasRipples) {
      for (let ri = 0; ri < this.dotRipples.length; ri++) {
        const rp = this.dotRipples[ri];
        const ringR = rp.age * 285;
        const band = 44;
        const maxCheck = ringR + band;
        const maxCheckSq = maxCheck * maxCheck;
        const r0 = Math.max(0, Math.floor((rp.y - maxCheck - 14) / gap));
        const r1 = Math.min(rows - 1, Math.ceil((rp.y + maxCheck - 14) / gap));
        const c0 = Math.max(0, Math.floor((rp.x - maxCheck - 14) / gap));
        const c1 = Math.min(cols - 1, Math.ceil((rp.x + maxCheck - 14) / gap));
        const ageFade = 1 - rp.age / 0.88;
        for (let r = r0; r <= r1; r++) {
          const rowOff = r * cols;
          for (let c = c0; c <= c1; c++) {
            const idx = rowOff + c;
            const dx = this.dotX[idx] - rp.x;
            const dy = this.dotY[idx] - rp.y;
            const dSq = dx * dx + dy * dy;
            if (dSq < maxCheckSq && dSq > 4) {
              const d = Math.sqrt(dSq);
              const diff = Math.abs(d - ringR);
              if (diff < band) {
                const push = ageFade * (1 - diff / band) * 16;
                this.dotFx[idx] += (dx / d) * push;
                this.dotFy[idx] += (dy / d) * push;
                this.dotTouchStamp[idx] = stamp;
                if (!this.dotAwake[idx]) {
                  this.dotAwake[idx] = 1;
                  this.activeDots.push(idx);
                }
              }
            }
          }
        }
      }
    }

    const stiff = 135;
    const damp = Math.exp(-12.5 * dt);

    for (let a = this.activeDots.length - 1; a >= 0; a--) {
      const idx = this.activeDots[a];
      const fx = this.dotFx[idx];
      const fy = this.dotFy[idx];
      this.dotFx[idx] = 0;
      this.dotFy[idx] = 0;
      const excited = this.dotTouchStamp[idx] === stamp;

      let ux = this.dotUx[idx];
      let uy = this.dotUy[idx];
      let vx = (this.dotVx[idx] + ((fx - ux) * stiff) * dt) * damp;
      let vy = (this.dotVy[idx] + ((fy - uy) * stiff) * dt) * damp;
      ux += vx * dt;
      uy += vy * dt;

      if (!excited && Math.abs(ux) + Math.abs(uy) + Math.abs(vx) + Math.abs(vy) < 0.04) {
        this.dotUx[idx] = 0;
        this.dotUy[idx] = 0;
        this.dotVx[idx] = 0;
        this.dotVy[idx] = 0;
        this.dotAwake[idx] = 0;
        const last = this.activeDots.pop()!;
        if (a < this.activeDots.length) {
          this.activeDots[a] = last;
        }
      } else {
        this.dotUx[idx] = ux;
        this.dotUy[idx] = uy;
        this.dotVx[idx] = vx;
        this.dotVy[idx] = vy;
      }
    }
  }

  /** VSync-aligned live resize: smoothly rescales existing rope nodes in-place (zero freeze/stutter!) */
  private syncResizeInFrame(): void {
    this.resizePending = false;
    const newW = window.innerWidth;
    const newH = window.innerHeight;
    const newMobile = useTwoRopes(newW, newH);
    const newDpr = this.computeDpr(newW, newH);

    // Preserve relative screen positions while cards glide between one and two ropes.
    if (newMobile !== this.isMobile || this.ropes.length === 0) {
      for (const item of this.items) {
        item.dispX *= newW / this.width;
        item.dispY *= newH / this.height;
      }
      this.tierGlideUntil = performance.now() + 260;
      this.setupLayout(true);
      // A hanger can switch ropes on rotation. A bare rope has no matching
      // node on the new layout, so release that drag instead.
      if (this.activeHanger) {
        const item = this.activeHanger;
        this.dragRopeIdx = item.anchorRopeIdx;
        this.dragNodeIdx = item.anchorNodeIdx;
      } else {
        this.cancelDrag();
      }
      return;
    }

    const viewportChanged = newW !== this.width || newH !== this.height || newDpr !== this.dpr;
    const newSpecs = this.layoutRopes(newW, newH, newMobile);
    if (!viewportChanged && newSpecs.every((sp, i) => {
      const prev = this.ropes[i].geometry;
      return sp.floor === prev.floor && sp.y0 === prev.y0 && sp.x0 === prev.x0;
    })) return;

    this.width = newW;
    this.height = newH;
    this.dpr = newDpr;

    const targetW = Math.floor(newW * newDpr);
    const targetH = Math.floor(newH * newDpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.ctx.setTransform(newDpr, 0, 0, newDpr, 0, 0);
    }

    // Proportionally stretch/shrink existing Verlet nodes without resetting physics momentum
    for (let r = 0; r < this.ropes.length; r++) {
      const rope = this.ropes[r];
      const oldSp = rope.geometry;
      const newSp = newSpecs[r];

      const oldSpanX = Math.max(1, oldSp.x1 - oldSp.x0);
      const newSpanX = Math.max(1, newSp.x1 - newSp.x0);
      const scaleX = newSpanX / oldSpanX;
      const oldMidY = (oldSp.y0 + oldSp.y1) * 0.5;
      const newMidY = (newSp.y0 + newSp.y1) * 0.5;
      const dyBase = newMidY - oldMidY;
      rope.geometry = newSp;
      rope.segLen = (Math.hypot(newSp.x1 - newSp.x0, newSp.y1 - newSp.y0) * newSp.slack) / SEGMENTS;

      const nodes = rope.nodes;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (i === 0) {
          n.x = n.ox = newSp.x0;
          n.y = n.oy = newSp.y0;
        } else if (i === nodes.length - 1) {
          n.x = n.ox = newSp.x1;
          n.y = n.oy = newSp.y1;
        } else {
          n.x = newSp.x0 + (n.x - oldSp.x0) * scaleX;
          n.ox = newSp.x0 + (n.ox - oldSp.x0) * scaleX;
          n.y += dyBase;
          n.oy += dyBase;
        }
      }
    }

    this.syncItemAnchors();
    for (const item of this.items) {
      const rope = this.ropes[item.anchorRopeIdx];
      const nodeIdx = item.anchorNodeIdx;
      if (rope && rope.nodes[nodeIdx]) {
        item.lastAnchorX = rope.nodes[nodeIdx].x;
        if (Number.isFinite(item.dispX)) {
          item.dispX = rope.nodes[nodeIdx].x;
          item.dispY = rope.nodes[nodeIdx].y;
        }
      }
    }

    // Brief 3-pass tension settle for crisp tautness during live window drag
    if (viewportChanged) {
      for (let s = 0; s < 3; s++) this.stepPhysics(0.016, false);
      this.rebuildDotGrid();
    }
    if (this.reducedMotion) {
      this.renderDOM(1);
      this.renderCanvas(performance.now());
    }
  }

  /** Refresh the per-item rope/node indices after the active layout changes. */
  private syncItemAnchors(): void {
    for (const item of this.items) {
      const ropeIdx = this.isMobile ? item.mobileRope : 0;
      item.anchorRopeIdx = this.ropes[ropeIdx] ? ropeIdx : 0;
      item.anchorNodeIdx = this.isMobile ? item.mobileNode : item.desktopNode;
    }
  }

  private findNearestRopeNode(x: number, y: number, maxDist: number): { ropeIdx: number; nodeIdx: number } | null {
    let best: { ropeIdx: number; nodeIdx: number } | null = null;
    let bestSq = maxDist * maxDist;
    for (let r = 0; r < this.ropes.length; r++) {
      const nodes = this.ropes[r].nodes;
      for (let i = 1; i < nodes.length - 1; i++) {
        const n = nodes[i];
        const dx = n.x - x;
        const dy = n.y - y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestSq) {
          bestSq = dSq;
          best = { ropeIdx: r, nodeIdx: i };
        }
      }
    }
    return best;
  }

  private bindEvents(): void {
    window.addEventListener(
      "resize",
      () => {
        this.resizePending = true;
      },
      { passive: true }
    );

    window.addEventListener(
      "pointermove",
      (e) => {
        if (this.paused || (this.dragPointerId >= 0 && e.pointerId !== this.dragPointerId)) return;
        this.prevPx = this.px < 0 ? e.clientX : this.px;
        this.prevPy = this.py < 0 ? e.clientY : this.py;
        this.px = e.clientX;
        this.py = e.clientY;
        const vx = this.px - this.prevPx;
        const vy = this.py - this.prevPy;

        if (this.dragRopeIdx >= 0 && this.dragNodeIdx >= 0) {
          this.draggedDist = Math.hypot(this.px - this.dragStartX, this.py - this.dragStartY);
          // Remember a real tug even if the pointer returns to its start.
          if (this.activeHanger) {
            if (this.draggedDist < 12) return;
            this.draggedHanger = this.activeHanger;
          }
          const rope = this.ropes[this.dragRopeIdx];
          const n = rope?.nodes[this.dragNodeIdx];
          if (n && !n.pinned) {
            const minY = this.isMobile ? 66 : 92;
            const maxPullY = this.isMobile ? 80 : 120;
            const targetY = Math.max(minY, Math.min(rope.geometry.floor, this.py));
            const dxPull = (this.px - n.x) * 0.32;
            const dyPull = (Math.min(targetY, n.y + maxPullY) - n.y) * 0.42;
            n.x += dxPull;
            n.y += dyPull;
            // Sympathetic pull on immediate neighbors keeps the quadratic Bezier smooth & welded to clips
            const prev = rope.nodes[this.dragNodeIdx - 1];
            const next = rope.nodes[this.dragNodeIdx + 1];
            if (prev && !prev.pinned) {
              prev.x += dxPull * 0.42;
              prev.y += dyPull * 0.42;
            }
            if (next && !next.pinned) {
              next.x += dxPull * 0.42;
              next.y += dyPull * 0.42;
            }
          }
          return;
        }

        // Aerodynamic cursor wind wake (capped impulse keeps lively bounce without whipping into topbar)
        if (!this.reducedMotion && vx * vx + vy * vy > 4) {
          const cvx = Math.max(-22, Math.min(22, vx));
          const cvy = Math.max(-18, Math.min(18, vy));
          for (let r = 0; r < this.ropes.length; r++) {
            const nodes = this.ropes[r].nodes;
            for (let i = 1; i < nodes.length - 1; i++) {
              const n = nodes[i];
              const dx = n.x - this.px;
              const dy = n.y - this.py;
              const distSq = dx * dx + dy * dy;
              if (distSq < 12100) {
                const force = (1 - Math.sqrt(distSq) / 110) * 0.14;
                n.x += cvx * force;
                n.y += cvy * force * 0.55;
              }
            }
          }
        }

        // Update hovered item tilt targets using CACHED rect (zero reflow!)
        let anyHovered = false;
        for (const item of this.items) {
          if (item.hovered) {
            anyHovered = true;
            if (!this.reducedMotion && !this.isMobile && item.cachedW > 0 && item.cachedH > 0) {
              const nx = Math.max(0, Math.min(1, (this.px - item.cachedLeft) / item.cachedW));
              const ny = Math.max(0, Math.min(1, (this.py - item.cachedTop) / item.cachedH));
              item.targetRx = (0.5 - ny) * 10;
              item.targetRy = (nx - 0.5) * 12;
              item.sheenX = (nx - 0.5) * 160;
              item.sheenY = (ny - 0.5) * 180;
              item.sheenDirty = true;
              item.tiltDirty = true;
            }
          }
        }

        if (!anyHovered) {
          const hit = this.findNearestRopeNode(this.px, this.py, 26);
          if (hit) {
            this.cb.onCursorState?.("rope");
          } else {
            const target = e.target as HTMLElement | null;
            if (!target?.closest("button, a, [role='button']")) {
              this.cb.onCursorState?.("default");
            }
          }
        }
      },
      { passive: true }
    );

    this.stage.addEventListener("pointerdown", (e) => {
      if (this.paused || !e.isPrimary || e.button !== 0) return;
      if ((e.target as HTMLElement).closest(".hanger")) return;
      const hit = this.findNearestRopeNode(e.clientX, e.clientY, 36);
      if (hit) {
        this.dragRopeIdx = hit.ropeIdx;
        this.dragNodeIdx = hit.nodeIdx;
        this.dragPointerId = e.pointerId;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.draggedDist = 0;
        this.cb.onFirstInteract?.();
      } else if (this.springDotsActive && !(e.target as HTMLElement).closest("button, a, header, footer")) {
        // Gentle ripple wave on blank studio paper click + faint breeze impulse
        this.dotRipples.push({ x: e.clientX, y: e.clientY, age: 0 });
        if (this.dotRipples.length > 3) this.dotRipples.shift();
        this.sendBreezeWave(0.24);
        this.sound.tickNotch(0.35);
      }
    });

    window.addEventListener("pointerup", (e) => {
      if (this.dragPointerId >= 0 && e.pointerId !== this.dragPointerId) return;
      if (this.dragRopeIdx >= 0) {
        const rope = this.ropes[this.dragRopeIdx];
        const u = rope ? this.dragNodeIdx / rope.nodes.length : 0.5;
        const now = performance.now();
        if (this.draggedDist > 14 && now - this.lastPluckTime > 120) {
          this.sound.ropePluck(u, Math.min(1, this.draggedDist / 65));
          this.lastPluckTime = now;
        }
      }
      this.cancelDrag();
    });

    window.addEventListener("pointercancel", (e) => {
      if (e.pointerId === this.dragPointerId) this.cancelDrag();
    });
    window.addEventListener("blur", () => {
      this.cancelDrag();
      this.clearPointer();
    });
    window.addEventListener(
      "pointerout",
      (e) => {
        // relatedTarget === null means the pointer left the document entirely.
        if (!e.relatedTarget) this.clearPointer();
      },
      { passive: true }
    );

    for (const item of this.items) {
      const btn = item.button;

      item.el.addEventListener("pointerenter", () => {
        if (this.paused) return;
        item.hovered = true;
        // Measure ONCE on enter instead of every pointermove
        const rect = item.innerEl.getBoundingClientRect();
        item.cachedLeft = rect.left;
        item.cachedTop = rect.top;
        item.cachedW = rect.width;
        item.cachedH = rect.height;

        const rope = this.ropes[item.anchorRopeIdx];
        const nodeIdx = item.anchorNodeIdx;
        if (rope?.nodes[nodeIdx] && !this.reducedMotion) {
          rope.nodes[nodeIdx].oy += 1.5;
          item.angVel += this.px < rope.nodes[nodeIdx].x ? 0.13 : -0.13;
        }
        this.cb.onCursorState?.(item.action === "book" ? "book" : "open", item.action);
      });

      item.el.addEventListener("pointerleave", () => {
        item.hovered = false;
        item.el.classList.remove("is-tilting");
        item.targetRx = 0;
        item.targetRy = 0;
        item.tiltRx = 0;
        item.tiltRy = 0;
        item.tiltDirty = false;
        item.innerEl.style.transform = "";
        this.cb.onCursorState?.("default");
      });

      item.el.addEventListener("pointerdown", (e) => {
        if (this.paused || !e.isPrimary || e.button !== 0) return;
        if ((e.target as HTMLElement).closest("[data-mini-toggle]")) return;
        const ropeIdx = this.isMobile ? item.mobileRope : 0;
        const nodeIdx = this.isMobile ? item.mobileNode : item.desktopNode;
        this.dragRopeIdx = ropeIdx;
        this.dragNodeIdx = nodeIdx;
        this.dragPointerId = e.pointerId;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.draggedDist = 0;
        this.draggedHanger = null;
        this.activeHanger = item;
        if (e.pointerType === "touch") item.el.classList.add("is-pressed");
      });

      btn.addEventListener("click", (e) => {
        if (this.paused) return;
        if ((e.target as HTMLElement).closest("[data-mini-toggle]")) return;
        // Suppress only the click generated by this drag, not the next tap or keyboard action.
        if (this.draggedHanger === item && e.detail > 0) {
          this.draggedHanger = null;
          e.preventDefault();
          return;
        }
        this.sound.clipClick();
        this.cb.onFirstInteract?.();
        this.cb.onOpenArtifact(item.action, item.el);
      });

      btn.addEventListener("keydown", (e) => {
        if (e.target !== btn) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          this.sound.clipClick();
          this.cb.onFirstInteract?.();
          this.cb.onOpenArtifact(item.action, item.el);
        }
      });
    }
  }

  private stepHoverTilts(dt: number): void {
    const ease = 1 - Math.exp(-12 * dt);
    for (const item of this.items) {
      if (!item.hovered || !item.tiltDirty) continue;
      item.tiltRx += (item.targetRx - item.tiltRx) * ease;
      item.tiltRy += (item.targetRy - item.tiltRy) * ease;
      // Follow the pointer directly: the CSS lift transition would otherwise
      // restart every frame and fight the inline transform.
      item.el.classList.toggle("is-tilting", true);
      item.innerEl.style.transform = `translate3d(0,-7px,0) scale(1.03) rotateX(${item.tiltRx.toFixed(2)}deg) rotateY(${item.tiltRy.toFixed(2)}deg)`;
      // The highlight follows the pointer, not the spring's settling frames.
      if (item.sheenEl && item.sheenDirty) {
        item.sheenDirty = false;
        item.sheenEl.style.transform = `translate3d(${item.sheenX.toFixed(1)}px, ${item.sheenY.toFixed(1)}px, 0)`;
      }
      if (Math.abs(item.targetRx - item.tiltRx) < 0.04 && Math.abs(item.targetRy - item.tiltRy) < 0.04) {
        item.tiltDirty = false;
        item.el.classList.remove("is-tilting");
      }
    }
  }

  private stepPhysics(dt: number, withWind: boolean): void {
    // Idle frames use stronger damping so the rope settles quickly and the loop can sleep.
    const damping = withWind ? 0.986 : 0.94;
    const gravity = this.isMobile ? 0.34 : 0.44;

    for (let r = 0; r < this.ropes.length; r++) {
      const rope = this.ropes[r];
      const nodes = rope.nodes;

      for (let i = 1; i < nodes.length - 1; i++) {
        const n = nodes[i];
        const vx = (n.x - n.ox) * damping;
        const vy = (n.y - n.oy) * damping;
        n.ox = n.x;
        n.oy = n.y;

        let windX = 0;
        let windY = 0;
        if (withWind && !this.reducedMotion) {
          const swell = Math.sin(this.time * 0.42 + r * 0.9) * 0.5 + 0.5;
          const gustRipple = Math.sin(this.time * 1.15 + i * 0.28 + r * 1.7);
          const fineFlutter = Math.sin(this.time * 2.35 - i * 0.41 + r * 2.3) * 0.35;
          windX = (gustRipple + fineFlutter) * 0.036 * (0.45 + swell * 0.85);
          windY = (Math.cos(this.time * 0.9 + i * 0.35 + r) * 0.015) + Math.sin(this.time * 1.8 + i * 0.2) * 0.006;
        }

        n.x += vx + windX;
        n.y += vy + gravity * n.mass + windY;
      }

      const minY = this.isMobile ? 64 : 88;
      const maxY = this.height - 130;

      // 8 iterations with fast Math.sqrt gives crisp taut linen at minimal CPU cost
      for (let iter = 0; iter < 8; iter++) {
        for (let i = 0; i < nodes.length - 1; i++) {
          const p1 = nodes[i];
          const p2 = nodes[i + 1];
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 0.0001;
          const diff = (rope.segLen - dist) / dist;

          if (!p1.pinned && !p2.pinned) {
            const invMass = 1 / (p1.mass + p2.mass);
            const w1 = p2.mass * invMass;
            const w2 = p1.mass * invMass;
            p1.x -= dx * diff * w1;
            p1.y -= dy * diff * w1;
            p2.x += dx * diff * w2;
            p2.y += dy * diff * w2;
          } else if (!p1.pinned) {
            p1.x -= dx * diff;
            p1.y -= dy * diff;
          } else if (!p2.pinned) {
            p2.x += dx * diff;
            p2.y += dy * diff;
          }
        }
      }

      // Soft vertical ceiling keeps the rope below the top header brand even during hard shakes
      for (let i = 1; i < nodes.length - 1; i++) {
        const n = nodes[i];
        if (n.y < minY) {
          n.y = minY;
          if (n.oy > n.y) n.oy = n.y + (n.oy - n.y) * 0.35;
        } else if (n.y > maxY) {
          n.y = maxY;
          if (n.oy < n.y) n.oy = n.y - (n.y - n.oy) * 0.35;
        }
      }
    }

    const scaleDt = dt * 60;
    for (const item of this.items) {
      const rope = this.ropes[item.anchorRopeIdx];
      if (!rope) continue;
      const nodeIdx = item.anchorNodeIdx;
      const n = rope.nodes[nodeIdx];
      const prev = rope.nodes[Math.max(0, nodeIdx - 1)];
      const next = rope.nodes[Math.min(rope.nodes.length - 1, nodeIdx + 1)];

      const slopeDeg = Math.atan2(next.y - prev.y, next.x - prev.x) * 57.2958 * 0.48;
      const accelX = n.x - item.lastAnchorX;
      item.lastAnchorX = n.x;

      if (this.reducedMotion) {
        item.angle = item.baseTilt + slopeDeg;
        continue;
      }

      const windTorque = withWind ? Math.sin(this.time * 1.45 + nodeIdx * 0.7) * 0.055 : 0;
      const targetAngle = item.baseTilt + slopeDeg;
      const restoring = (targetAngle - item.angle) * 0.065;
      item.angVel = (item.angVel + restoring - accelX * 0.17 + windTorque) * 0.935;
      item.angle += item.angVel * scaleDt;
      if (item.angle > 18) item.angle = 18;
      else if (item.angle < -18) item.angle = -18;
    }
  }

  private renderDOM(dt = 0.016): void {
    const gliding = performance.now() < this.tierGlideUntil && !this.reducedMotion && dt < 0.5;
    const glide = gliding ? 1 - Math.exp(-15 * dt) : 1;
    for (const item of this.items) {
      const rope = this.ropes[item.anchorRopeIdx];
      if (!rope) continue;
      const nodeIdx = item.anchorNodeIdx;
      const n = rope.nodes[nodeIdx];
      const prev = rope.nodes[Math.max(0, nodeIdx - 1)];
      const next = rope.nodes[Math.min(rope.nodes.length - 1, nodeIdx + 1)];
      // Exact point on the drawn quadratic Bezier curve (B(0.5) = 0.125*prev + 0.75*n + 0.125*next)
      const curveX = 0.125 * prev.x + 0.75 * n.x + 0.125 * next.x;
      const curveY = 0.125 * prev.y + 0.75 * n.y + 0.125 * next.y;

      if (!Number.isFinite(item.dispX) || glide >= 1) {
        item.dispX = curveX;
        item.dispY = curveY;
      } else {
        const dx = curveX - item.dispX;
        const dy = curveY - item.dispY;
        if (dx * dx + dy * dy < 0.04) {
          item.dispX = curveX;
          item.dispY = curveY;
        } else {
          item.dispX += dx * glide;
          item.dispY += dy * glide;
        }
      }

      if (
        Math.abs(item.dispX - item.lastTx) < 0.04 &&
        Math.abs(item.dispY - item.lastTy) < 0.04 &&
        Math.abs(item.angle - item.lastDeg) < 0.02
      ) {
        continue;
      }
      item.lastTx = item.dispX;
      item.lastTy = item.dispY;
      item.lastDeg = item.angle;
      item.el.style.transform = `translate3d(${item.dispX.toFixed(1)}px, ${item.dispY.toFixed(1)}px, 0) translateX(-50%) rotate(${item.angle.toFixed(2)}deg)`;
    }
  }

  /** Trace the rope onto the context's current path (no per-frame Path2D allocation). */
  private traceRope(ctx: CanvasRenderingContext2D, nodes: RopeNode[]): void {
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let i = 1; i < nodes.length - 1; i++) {
      const xc = (nodes[i].x + nodes[i + 1].x) * 0.5;
      const yc = (nodes[i].y + nodes[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(nodes[i].x, nodes[i].y, xc, yc);
    }
    const last = nodes[nodes.length - 1];
    ctx.lineTo(last.x, last.y);
  }

  private renderCanvas(nowMs: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    // 0. Interactive spring stationery dot-matrix.
    // Only paint the dots displaced by the pointer.
    if (this.springDotsActive && this.activeDots.length > 0) {
      ctx.fillStyle = this.isDark ? "rgb(229, 106, 82)" : "rgb(200, 75, 49)";
      for (let a = 0; a < this.activeDots.length; a++) {
        const i = this.activeDots[a];
        const ux = this.dotUx[i];
        const uy = this.dotUy[i];
        const disp = Math.abs(ux) + Math.abs(uy);
        if (disp <= 1.2) continue;
        const x = this.dotX[i] + ux;
        const y = this.dotY[i] + uy;
        ctx.globalAlpha = Math.min(0.45, this.dotAlpha[i] * (0.11 + disp * 0.025));
        const s = disp > 4 ? 2.4 : 2;
        ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s);
      }
      ctx.globalAlpha = 1;
    }

    // 1. Subtle drifting sunlit dust motes (single fillStyle + globalAlpha, zero per-mote string alloc)
    if (!this.reducedMotion) {
      ctx.fillStyle = this.isDark ? "#ffe0b2" : "#b48258";
      for (let i = 0; i < this.motes.length; i++) {
        const m = this.motes[i];
        m.x = (m.x + m.vx + 1) % 1;
        m.y = (m.y + m.vy + Math.sin(nowMs * 0.0006 + m.phase) * 0.00007 + 1) % 1;
        ctx.globalAlpha = 0.12 + 0.14 * (0.5 + 0.5 * Math.sin(nowMs * 0.0011 + m.phase));
        ctx.beginPath();
        ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // 2. Hardware-fast Verlet ropes (soft double-stroke shadow, NO Gaussian blur pass!)
    const shadowOuter = this.isDark ? "rgba(0, 0, 0, 0.28)" : "rgba(35, 27, 18, 0.065)";
    const shadowInner = this.isDark ? "rgba(0, 0, 0, 0.42)" : "rgba(35, 27, 18, 0.11)";
    const ropeMain = this.isDark ? "#a49077" : "#6b5b49";
    const ropeBraid = this.isDark ? "rgba(255, 245, 225, 0.22)" : "rgba(255, 248, 236, 0.34)";
    const anchorDot = this.isDark ? "rgba(235, 229, 218, 0.65)" : "rgba(22, 21, 19, 0.65)";
    const anchorRing = this.isDark ? "rgba(229, 106, 82, 0.72)" : "rgba(200, 75, 49, 0.72)";

    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let r = 0; r < this.ropes.length; r++) {
      const nodes = this.ropes[r].nodes;
      if (nodes.length < 2) continue;

      // Soft cast shadow (2 crisp alpha strokes replace expensive SVG filter:blur)
      // Trace inside the translated state so the shadow offsets the current path itself.
      ctx.save();
      ctx.translate(0, 14);
      ctx.setLineDash([]);
      this.traceRope(ctx, nodes);
      ctx.lineWidth = 8;
      ctx.strokeStyle = shadowOuter;
      ctx.stroke();

      ctx.lineWidth = 3.5;
      ctx.strokeStyle = shadowInner;
      ctx.stroke();
      ctx.restore();

      // Main linen rope
      this.traceRope(ctx, nodes);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = ropeMain;
      ctx.stroke();

      // Static twisted braid highlight along the linen fibre (no moving ant-march)
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = ropeBraid;
      ctx.setLineDash([5, 7]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Left & right brass wall anchors
      const endpoints = [nodes[0], nodes[nodes.length - 1]];
      for (const pt of endpoints) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = anchorRing;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = anchorDot;
        ctx.fill();
      }
    }
  }
}
