/**
 * Hi-Fi Collector's Edition Analog Vinyl Turntable & NetEase Playlist Engine.
 * - Flywheel inertia and a pivoted tonearm that follows the playing groove.
 * - Living Apple-Music-style ambient album-cover backdrop aura.
 * - Dual warm-amber Analog VU Meter needles + 28-bar Harmonic Canvas Spectrum
 *   (zero-CORS multi-harmonic physics oscillator, automatically pauses when modal closed).
 * - Mechanical Hi-Fi switches: 33⅓ / 45 RPM speed + cozy analog vinyl crackle ambience.
 * - Immersive Apple-Music-style multi-line clickable synced lyrics + throttled lazy cover queue.
 */
import type { StudioSound } from "./studio-sound";

export interface VinylTrack {
  name: string;
  artist: string;
  url: string;
  pic: string;
  lrc: string;
}

interface LyricLine {
  time: number;
  text: string;
}

interface MusicBootConfig {
  playlistId: string;
  playlistTitle: string;
  playlistSubtitle: string;
  neteaseProfileUrl: string;
  neteaseNickname: string;
  apiMirrors: string[];
}

type PlayMode = "list" | "shuffle" | "single";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function parsePlaylistInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{5,15}$/.test(trimmed)) return trimmed;
  const match = /[?&]id=(\d{5,15})/.exec(trimmed) || /playlist\/(\d{5,15})/.exec(trimmed);
  return match ? match[1] : null;
}

function optimizePicUrl(pic: string, size: number): string {
  if (!pic) return "";
  if (/^https?:\/\/p\d+\.music\.126\.net\//i.test(pic) && !pic.includes("?")) {
    return `${pic}?param=${size}y${size}`;
  }
  return pic;
}

function parseLrc(raw: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const regex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const row of raw.split(/\r?\n/)) {
    const matches = [...row.matchAll(regex)];
    if (!matches.length) continue;
    const text = row.replace(regex, "").trim();
    if (!text) continue;
    for (const m of matches) {
      const min = parseInt(m[1], 10);
      const sec = parseInt(m[2], 10);
      const frac = m[3] ? parseInt(m[3].padEnd(3, "0"), 10) / 1000 : 0;
      lines.push({ time: min * 60 + sec + frac, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

const PLAY_POLY_A: readonly [number, number][] = [
  [4.2, 2.6],
  [8.9, 5.35],
  [8.9, 10.65],
  [4.2, 13.4],
];
const PLAY_POLY_B: readonly [number, number][] = [
  [8.6, 5.2],
  [13.4, 8.0],
  [13.4, 8.0],
  [8.6, 10.8],
];
const PAUSE_POLY_A: readonly [number, number][] = [
  [3.5, 2.8],
  [6.7, 2.8],
  [6.7, 13.2],
  [3.5, 13.2],
];
const PAUSE_POLY_B: readonly [number, number][] = [
  [9.3, 2.8],
  [12.5, 2.8],
  [12.5, 13.2],
  [9.3, 13.2],
];

function lerpPolyPath(
  from: readonly [number, number][],
  to: readonly [number, number][],
  t: number
): string {
  let d = "";
  for (let i = 0; i < from.length; i++) {
    const x = from[i][0] + (to[i][0] - from[i][0]) * t;
    const y = from[i][1] + (to[i][1] - from[i][1]) * t;
    d += `${i === 0 ? "M" : " L"}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return `${d} Z`;
}

export class VinylPlayerEngine {
  private modal: HTMLElement;
  private sound: StudioSound;
  private config: MusicBootConfig;
  private audio: HTMLAudioElement;

  private playlistId = "";
  private tracks: VinylTrack[] = [];
  private currentIdx = 0;
  private isPlaying = false;
  private playMode: PlayMode = "list";
  private rpm45 = false;
  private crackleOn = false;
  private consecutiveErrors = 0;
  private playToken = 0;
  private playRequested = false;
  private skipTimer = 0;
  private lyricRequest: AbortController | null = null;
  private lyrics: LyricLine[] = [];
  private activeLyricIdx = -1;
  private loadingPromise: Promise<void> | null = null;
  private initialTrackPending = false;
  private renderGate: Promise<void> = Promise.resolve();
  private trackRenderToken = 0;
  private thumbObserver: IntersectionObserver | null = null;
  private thumbQueue: HTMLImageElement[] = [];
  private thumbActiveCount = 0;

  // Hi-Fi VU meter + Harmonic spectrum canvas loop (runs ONLY while modal is open!)
  private meterRaf = 0;
  private vuLeft = -42;
  private vuRight = -42;
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private specBars = new Float32Array(28);
  private readonly spectrumWeights = Array.from(this.specBars, (_, i) =>
    0.45 + Math.sin((i / (this.specBars.length - 1)) * Math.PI) * 0.72
  );
  private eqCanvas: HTMLCanvasElement | null = null;
  private eqCtx: CanvasRenderingContext2D | null = null;
  private eqW = 168;
  private eqH = 44;
  private lastMeterTs = -1;
  private platterAngle = 0;
  private platterVel = 0;
  private vinylLabelEl: HTMLElement | null = null;
  private lyricRowEls: HTMLElement[] = [];
  private readonly trackEq = document.createElement("span");
  private activeTrackRow: Element | null = null;
  private activeLyricRowEl: HTMLElement | null = null;
  private vuNeedleL: HTMLElement | null = null;
  private vuNeedleR: HTMLElement | null = null;
  private tonearmEl: SVGSVGElement | null = null;

  private static readonly FALLBACK_COVER =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'%3E%3Crect width='80' height='80' fill='%23201d1a'/%3E%3Ccircle cx='40' cy='40' r='30' fill='%23141312' stroke='%23332e29' stroke-width='2'/%3E%3Ccircle cx='40' cy='40' r='12' fill='%23c84b31'/%3E%3Ccircle cx='40' cy='40' r='3' fill='%23f5f3ee'/%3E%3C/svg%3E";

  // Cached DOM refs
  private topBtn: HTMLElement | null;
  private topLabel: HTMLElement | null;
  private hangCard: HTMLElement | null;
  private miniTitle: HTMLElement | null;
  private miniSub: HTMLElement | null;
  private miniPlayBtn: HTMLButtonElement | null;

  private platter: HTMLElement | null;
  private coverImgs: HTMLImageElement[] = [];
  private auraImg: HTMLImageElement | null;
  private trackTitleEl: HTMLElement | null;
  private trackArtistEl: HTMLElement | null;
  private lyricCurEl: HTMLElement | null;
  private lyricNextEl: HTMLElement | null;
  private lyricFullListEl: HTMLElement | null;
  private statusNoteEl: HTMLElement | null;
  private playBtn: HTMLButtonElement | null;
  private modeBtn: HTMLButtonElement | null;
  private rpmBtn: HTMLButtonElement | null;
  private crackleBtn: HTMLButtonElement | null;
  private rpmTextEl: HTMLElement | null;
  private curTimeEl: HTMLElement | null;
  private durTimeEl: HTMLElement | null;
  private progressBar: HTMLInputElement | null;
  private wakeWrap: HTMLElement | null = null;
  private wakeRect: DOMRect | null = null;
  private wakeBars: HTMLElement[] = [];
  private wakeEnergy = new Float32Array(36);
  private playedBarCount = 0;
  private wakeRaf = 0;
  private wakeLastTs = 0;
  private wakeLastBarIdx = -1;
  private wakeLastPx = -1;
  private morphRaf = 0;
  private morphProgress = 0;
  private pendingTrackHydrate = false;
  private morphTargets: Array<{ svg: SVGSVGElement | null; a: SVGPathElement | null; b: SVGPathElement | null }> = [];
  private volumeBar: HTMLInputElement | null;
  private trackListEl: HTMLElement | null;
  private trackCountEl: HTMLElement | null;
  private playlistLinkEl: HTMLAnchorElement | null;
  private switchBoxEl: HTMLElement | null;
  private switchInputEl: HTMLInputElement | null;

  constructor(modal: HTMLElement, sound: StudioSound) {
    this.modal = modal;
    this.sound = sound;
    this.audio = new Audio();
    this.audio.preload = "none";

    const dataEl = document.getElementById("studio-music-config");
    this.config = dataEl?.textContent
      ? JSON.parse(dataEl.textContent)
      : {
          playlistId: "2362187252",
          playlistTitle: "CHENHUI · 日常留声",
          playlistSubtitle: "骑车吹风、深夜读书、发呆时循环的歌",
          neteaseProfileUrl: "https://music.163.com/#/user/home?id=530882324",
          neteaseNickname: "CHENHUI",
          apiMirrors: [
            "https://api.injahow.cn/meting/?server=netease&type=playlist&id={id}",
            "https://api.qijieya.cn/meting/?server=netease&type=playlist&id={id}",
          ],
        };

    this.playlistId = this.config.playlistId;
    try {
      const savedId = localStorage.getItem("studio-netease-playlist-id");
      if (savedId && /^\d{5,15}$/.test(savedId) && savedId !== "2829883282") {
        this.playlistId = savedId;
      }
      const savedVol = localStorage.getItem("studio-bgm-vol");
      if (savedVol && Number.isFinite(Number(savedVol))) {
        this.audio.volume = Math.max(0, Math.min(1, Number(savedVol)));
      } else {
        this.audio.volume = 0.65;
      }
    } catch {
      this.audio.volume = 0.65;
    }

    // Grab DOM elements (hanging LP sleeve artifact + modal)
    this.topBtn = document.getElementById("btn-vinyl");
    this.topLabel = this.topBtn?.querySelector<HTMLElement>(".ctrl-label") || null;
    this.hangCard = document.getElementById("hang-vinyl-card");
    this.miniTitle = document.querySelector<HTMLElement>("[data-mini-title]");
    this.miniSub = document.querySelector<HTMLElement>("[data-mini-sub]");
    this.miniPlayBtn = document.querySelector<HTMLButtonElement>("[data-mini-toggle]");

    this.platter = modal.querySelector<HTMLElement>("[data-vinyl-deck]");
    this.vinylLabelEl = modal.querySelector<HTMLElement>(".vinyl-label");
    this.coverImgs = Array.from(modal.querySelectorAll<HTMLImageElement>("[data-vinyl-cover]"));
    this.auraImg = modal.querySelector<HTMLImageElement>("[data-vinyl-aura]");
    for (const image of [...this.coverImgs, this.auraImg]) {
      if (!image) continue;
      const fallback = image.src;
      image.dataset.sleeve = fallback;
      image.addEventListener("error", () => {
        if (image.src !== fallback) image.src = fallback;
      });
    }
    this.tonearmEl = modal.querySelector<SVGSVGElement>(".vinyl-tonearm");
    this.vuNeedleL = modal.querySelector<HTMLElement>("[data-vu-left]");
    this.vuNeedleR = modal.querySelector<HTMLElement>("[data-vu-right]");
    this.eqCanvas = modal.querySelector<HTMLCanvasElement>("#vinyl-eq-canvas");
    this.eqCtx = this.eqCanvas?.getContext("2d") || null;
    // Size the backing store after layout, before paint. Reading clientWidth
    // while opening would synchronously lay out the entire player.
    if (this.eqCanvas && "ResizeObserver" in window) {
      new ResizeObserver(() => {
        if (this.modal.classList.contains("is-open")) this.syncEqCanvas();
      }).observe(this.eqCanvas);
    }

    this.trackTitleEl = modal.querySelector<HTMLElement>("[data-vinyl-title]");
    this.trackArtistEl = modal.querySelector<HTMLElement>("[data-vinyl-artist]");
    this.lyricCurEl = modal.querySelector<HTMLElement>("[data-lyric-cur]");
    this.lyricNextEl = modal.querySelector<HTMLElement>("[data-lyric-next]");
    this.lyricFullListEl = modal.querySelector<HTMLElement>("[data-lyrics-stage]");
    this.statusNoteEl = modal.querySelector<HTMLElement>("[data-vinyl-status]");
    this.playBtn = modal.querySelector<HTMLButtonElement>("[data-vinyl-play]");
    this.modeBtn = modal.querySelector<HTMLButtonElement>("[data-vinyl-mode]");
    this.rpmBtn = modal.querySelector<HTMLButtonElement>("[data-vinyl-rpm]");
    this.crackleBtn = modal.querySelector<HTMLButtonElement>("[data-vinyl-crackle]");
    this.rpmTextEl = modal.querySelector<HTMLElement>("[data-rpm-readout]");
    this.curTimeEl = modal.querySelector<HTMLElement>("[data-vinyl-cur]");
    this.durTimeEl = modal.querySelector<HTMLElement>("[data-vinyl-dur]");
    this.progressBar = modal.querySelector<HTMLInputElement>("[data-vinyl-progress]");
    this.wakeWrap = modal.querySelector<HTMLElement>("[data-wake-wrap]");
    this.wakeBars = Array.from(modal.querySelectorAll<HTMLElement>("[data-wake-bars] .wake-bar"));
    if (this.wakeBars.length > 0 && this.wakeBars.length !== this.wakeEnergy.length) {
      this.wakeEnergy = new Float32Array(this.wakeBars.length);
    }
    this.volumeBar = modal.querySelector<HTMLInputElement>("[data-vinyl-volume]");
    // Only the selected song displays the animated indicator.
    this.trackEq.className = "track-eq";
    this.trackEq.setAttribute("aria-hidden", "true");
    this.trackEq.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));
    this.trackListEl = modal.querySelector<HTMLElement>("[data-vinyl-list]");
    this.trackCountEl = modal.querySelector<HTMLElement>("[data-vinyl-count]");
    this.playlistLinkEl = modal.querySelector<HTMLAnchorElement>("[data-netease-playlist-link]");
    this.switchBoxEl = modal.querySelector<HTMLElement>("[data-playlist-switch-box]");
    this.switchInputEl = modal.querySelector<HTMLInputElement>("[data-playlist-switch-input]");
    this.morphTargets = [this.playBtn, this.miniPlayBtn]
      .filter((btn): btn is HTMLButtonElement => Boolean(btn))
      .map((btn) => ({
        svg: btn.querySelector<SVGSVGElement>(".play-morph-svg"),
        a: btn.querySelector<SVGPathElement>("[data-morph-a]"),
        b: btn.querySelector<SVGPathElement>("[data-morph-b]"),
      }));

    if (this.volumeBar) {
      this.volumeBar.value = String(Math.round(this.audio.volume * 100));
    }

    this.bindAudioEvents();
    this.bindUiEvents();
    this.syncMiniDockVisibility();
  }

  public ensureLoaded(opening?: Animation): void {
    // A cancelled opening also releases the list. A slow frame must not
    // cause a fixed timer to fire halfway through the transition.
    this.renderGate = opening ? opening.finished.then(() => undefined, () => undefined) : Promise.resolve();
    if (this.tracks.length === 0 && !this.loadingPromise) {
      this.loadPlaylist(this.playlistId);
    }
    this.syncMiniDockVisibility();
  }

  private hydratePendingTrack(): void {
    if (!this.pendingTrackHydrate || !this.tracks.length) return;
    this.pendingTrackHydrate = false;
    const track = this.tracks[this.currentIdx];
    if (!track) return;
    const auraUrl = optimizePicUrl(track.pic, 480);
    if (this.auraImg) this.auraImg.src = auraUrl || this.auraImg.dataset.sleeve!;
    this.audio.src = track.url;
    this.audio.playbackRate = this.rpm45 ? 1.12 : 1.0;
    this.audio.load();
    if (track.lrc) {
      void this.loadLyrics(track.lrc);
    } else {
      this.renderImmersiveLyrics();
    }
  }

  private showTime(seconds: number): void {
    if (!this.curTimeEl) return;
    const text = formatTime(seconds);
    if (this.curTimeEl.textContent !== text) this.curTimeEl.textContent = text;
  }

  private syncTimeProgressUi(): void {
    const cur = this.audio.currentTime;
    const dur = this.audio.duration || 0;
    this.showTime(cur);
    if (this.progressBar && dur > 0) {
      const ratio = cur / dur;
      this.progressBar.value = String(Math.round(ratio * 1000));
      this.progressBar.style.setProperty("--prog", `${(ratio * 100).toFixed(1)}%`);
      this.updateTonearmAngle(ratio);
      this.syncWakeProgress(ratio);
    }
  }

  public syncMiniDockVisibility(): void {
    if (!this.modal.classList.contains("is-open")) {
      this.stopMeterLoop();
    } else {
      this.wakeRect = null;
      this.hydratePendingTrack();
      this.syncTimeProgressUi();
      this.syncActiveLyricUi(true);
      if (!("ResizeObserver" in window)) this.syncEqCanvas();
      this.startMeterLoop();
      // Resume any thumbnails left queued when the sheet closed.
      this.pumpThumbQueue();
    }
  }

  /** Match the spectrum canvas backing store to its CSS size x DPR (crisp on retina). */
  private syncEqCanvas(): void {
    const canvas = this.eqCanvas;
    const ctx = this.eqCtx;
    if (!canvas || !ctx) return;
    const cw = canvas.clientWidth || 168;
    const ch = canvas.clientHeight || 44;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.round(cw * scale));
    const bh = Math.max(1, Math.round(ch * scale));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    this.eqW = cw;
    this.eqH = ch;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }

  private startMeterLoop(): void {
    if (this.meterRaf || document.hidden) return;
    if (this.reducedMotion.matches) return;

    const draw = (now: number) => {
      if (!this.modal.classList.contains("is-open") || document.hidden) {
        this.meterRaf = 0;
        this.lastMeterTs = -1;
        return;
      }
      // Analog needles + 28 bars + platter are tuned for 60Hz; skip alternate 120Hz frames.
      if (this.lastMeterTs >= 0 && now - this.lastMeterTs < 12.5) {
        this.meterRaf = requestAnimationFrame(draw);
        return;
      }
      const frameDt = Math.min(0.05, Math.max(0.004, this.lastMeterTs >= 0 ? (now - this.lastMeterTs) / 1000 : 0.016));
      this.lastMeterTs = now;
      const t = now * 0.001;
      const volScale = 0.35 + this.audio.volume * 0.65;

      // 0. Smooth motor-torque angular velocity for the 12-inch vinyl platter (no 45 RPM jump)
      // Degrees per second. Keep the existing 45 mode audio behavior independent of the motor.
      const targetVel = this.isPlaying ? (this.rpm45 ? 270 : 200) : 0;
      const velEase = 1 - Math.exp((this.isPlaying ? -5.8 : -2.4) * frameDt);
      this.platterVel += (targetVel - this.platterVel) * velEase;
      if (!this.isPlaying && this.platterVel < 0.08) this.platterVel = 0;
      if (this.platterVel > 0) {
        this.platterAngle = (this.platterAngle + this.platterVel * frameDt) % 360;
        if (this.vinylLabelEl) {
          this.vinylLabelEl.style.transform = `rotate(${this.platterAngle.toFixed(2)}deg)`;
        }
      }

      // 1. Dual Warm-Amber Analog VU Needles (smooth analog ballistic inertia)
      let targetL = -42;
      let targetR = -42;
      if (this.isPlaying) {
        const beat = Math.pow(0.5 + 0.5 * Math.sin(t * 6.4), 1.8);
        const swell = 0.5 + 0.5 * Math.sin(t * 1.9 + 0.6);
        const flutterL = Math.sin(t * 17.3) * 6 + Math.cos(t * 11.1) * 4;
        const flutterR = Math.cos(t * 15.7) * 6 + Math.sin(t * 12.9) * 4;
        targetL = -34 + (beat * 34 + swell * 24 + flutterL) * volScale;
        targetR = -34 + (beat * 31 + swell * 26 + flutterR) * volScale;
        targetL = Math.max(-42, Math.min(34, targetL));
        targetR = Math.max(-42, Math.min(34, targetR));
      }

      const previousLeft = this.vuLeft;
      const previousRight = this.vuRight;
      this.vuLeft += (targetL - this.vuLeft) * (this.isPlaying ? 0.24 : 0.12);
      this.vuRight += (targetR - this.vuRight) * (this.isPlaying ? 0.24 : 0.12);
      if (Math.abs(targetL - this.vuLeft) < 0.05) this.vuLeft = targetL;
      if (Math.abs(targetR - this.vuRight) < 0.05) this.vuRight = targetR;
      let moving = this.isPlaying || this.platterVel > 0 || previousLeft !== this.vuLeft || previousRight !== this.vuRight;

      if (this.vuNeedleL) this.vuNeedleL.style.transform = `rotate(${this.vuLeft.toFixed(1)}deg)`;
      if (this.vuNeedleR) this.vuNeedleR.style.transform = `rotate(${this.vuRight.toFixed(1)}deg)`;

      // 2. 28-Bar Harmonic Spectrum Canvas (2-batch fill passes: accent + gold)
      if (this.eqCanvas && this.eqCtx) {
        const w = this.eqW;
        const h = this.eqH;
        const ctx = this.eqCtx;
        ctx.clearRect(0, 0, w, h);

        const count = this.specBars.length;
        const gap = 3;
        const barW = (w - gap * (count - 1)) / count;
        const isDark = document.documentElement.classList.contains("dark");
        const accentColor = isDark ? "#e56a52" : "#c84b31";
        const goldColor = isDark ? "rgba(235, 217, 189, 0.55)" : "rgba(140, 114, 78, 0.48)";
        let hasAccent = false;
        let hasGold = false;

        for (let i = 0; i < count; i++) {
          const u = i / (count - 1);
          let target = 0.08;
          if (this.isPlaying) {
            const wave1 = 0.5 + 0.5 * Math.sin(t * 5.2 + i * 0.45);
            const wave2 = 0.5 + 0.5 * Math.cos(t * 9.6 - i * 0.62);
            const pulse = 0.5 + 0.5 * Math.sin(t * 3.1 + u * 4.2);
            target = (0.16 + (wave1 * 0.42 + wave2 * 0.28 + pulse * 0.22) * this.spectrumWeights[i]) * volScale;
          }
          const previous = this.specBars[i];
          this.specBars[i] += (target - previous) * (this.isPlaying ? 0.22 : 0.12);
          if (Math.abs(target - this.specBars[i]) < 0.002) {
            this.specBars[i] = target;
          }
          if (this.specBars[i] !== previous) moving = true;
          if (this.specBars[i] > 0.56) hasAccent = true;
          else hasGold = true;
        }
        // Fill gold bars first, then accent bars, matching the original two-path order.
        if (hasGold) {
          ctx.fillStyle = goldColor;
          ctx.beginPath();
          for (let i = 0; i < count; i++) {
            if (this.specBars[i] > 0.56) continue;
            const bh = Math.max(3, this.specBars[i] * (h - 4));
            ctx.roundRect(i * (barW + gap), h - bh, barW, bh, 2);
          }
          ctx.fill();
        }
        if (hasAccent) {
          ctx.fillStyle = accentColor;
          ctx.beginPath();
          for (let i = 0; i < count; i++) {
            if (this.specBars[i] <= 0.56) continue;
            const bh = Math.max(3, this.specBars[i] * (h - 4));
            ctx.roundRect(i * (barW + gap), h - bh, barW, bh, 2);
          }
          ctx.fill();
        }
      }
      // Let the original decay run until another step would produce exactly the same state.
      this.meterRaf = moving ? requestAnimationFrame(draw) : 0;
    };

    this.meterRaf = requestAnimationFrame(draw);
  }

  private stopMeterLoop(): void {
    if (this.meterRaf) {
      cancelAnimationFrame(this.meterRaf);
      this.meterRaf = 0;
    }
    this.lastMeterTs = -1;
  }

  private setStatus(msg: string, isWarn = false): void {
    if (!this.statusNoteEl) return;
    this.statusNoteEl.textContent = msg;
    this.statusNoteEl.classList.toggle("is-warn", isWarn);
    this.statusNoteEl.classList.toggle("is-shown", Boolean(msg));
  }

  public async loadPlaylist(id: string): Promise<void> {
    this.cancelPlaybackRequest();
    this.playlistId = id;
    // Stop appending the previous playlist while the replacement is in flight.
    const token = ++this.trackRenderToken;
    this.initialTrackPending = false;
    this.activeTrackRow = null;
    this.thumbObserver?.disconnect();
    this.thumbQueue = [];
    const run = async () => {
      if (this.trackCountEl) this.trackCountEl.textContent = "载入中…";
      if (this.playlistLinkEl) {
        this.playlistLinkEl.href = `https://music.163.com/#/playlist?id=${encodeURIComponent(id)}`;
      }
      if (this.trackListEl) {
        this.trackListEl.innerHTML = `
          <div class="vinyl-loading">
            <span class="vinyl-spinner" aria-hidden="true"></span>
            <span>正在载入歌单…</span>
          </div>
        `;
      }
      this.setStatus("");

      const fetchMirror = async (tpl: string, ctrl: AbortController): Promise<VinylTrack[]> => {
        const apiUrl = tpl.replace("{id}", encodeURIComponent(id));
        const timer = window.setTimeout(() => ctrl.abort(), 5500);
        try {
          const res = await fetch(apiUrl, { signal: ctrl.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = await res.json();
          if (!Array.isArray(json) || json.length === 0) throw new Error("empty");
          const parsed: VinylTrack[] = json
            .map((item: Record<string, string>) => ({
              name: (item.name || item.title || "未知曲目").trim(),
              artist: (item.artist || item.author || "未知歌手").trim(),
              url: item.url || "",
              pic: item.pic || "",
              lrc: item.lrc || "",
            }))
            .filter((t) => Boolean(t.url));
          if (parsed.length === 0) throw new Error("no playable tracks");
          return parsed;
        } finally {
          window.clearTimeout(timer);
        }
      };

      const mirrors = this.config.apiMirrors;
      const controllers = mirrors.map(() => new AbortController());
      const hedgeTimers: number[] = [];
      let parsed: VinylTrack[] | null = null;
      if (mirrors.length > 0) {
        parsed = await new Promise<VinylTrack[] | null>((resolve) => {
          let settled = false;
          let remaining = mirrors.length;
          const finishSuccess = (tracks: VinylTrack[], winIdx: number) => {
            if (settled) return;
            settled = true;
            for (const tid of hedgeTimers) window.clearTimeout(tid);
            controllers.forEach((c, i) => {
              if (i !== winIdx) c.abort();
            });
            resolve(tracks);
          };
          const finishFailure = () => {
            if (settled) return;
            remaining--;
            if (remaining <= 0) {
              settled = true;
              resolve(null);
            }
          };
          mirrors.forEach((tpl, idx) => {
            const kick = () => {
              if (settled) return;
              fetchMirror(tpl, controllers[idx]).then(
                (tracks) => finishSuccess(tracks, idx),
                () => finishFailure()
              );
            };
            if (idx === 0) {
              kick();
            } else {
              hedgeTimers.push(window.setTimeout(kick, 900 * idx));
            }
          });
        });
      }

      if (token !== this.trackRenderToken) return;
      if (parsed && parsed.length > 0) {
        this.tracks = parsed;
        this.currentIdx = 0;
        this.consecutiveErrors = 0;
        if (this.trackCountEl) {
          this.trackCountEl.textContent = `共 ${parsed.length} 首`;
        }
        // Play/next can use the data immediately. Never reset a selection
        // made during the entrance when the list finally appears.
        this.initialTrackPending = true;
        void this.renderGate.then(() => {
          if (token !== this.trackRenderToken) return;
          if (this.initialTrackPending) this.selectTrack(0, false);
          this.renderTrackList();
        });
        return;
      }

      if (this.trackCountEl) this.trackCountEl.textContent = "暂未载入";
      if (this.trackListEl) {
        this.trackListEl.innerHTML = `
          <div class="vinyl-empty">
            <p>歌单暂时加载缓慢，可以稍后重试或前往网易云收听。</p>
            <div style="display:flex;gap:8px;justify-content:center;margin-top:12px">
              <button type="button" class="box lbl" data-retry-playlist>重试加载</button>
              <a class="box lbl" href="https://music.163.com/#/playlist?id=${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">去网易云打开 ↗</a>
            </div>
          </div>
        `;
        this.trackListEl.querySelector("[data-retry-playlist]")?.addEventListener("click", () => this.loadPlaylist(id));
      }
    };

    this.loadingPromise = run().finally(() => {
      if (token === this.trackRenderToken) this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  private pumpThumbQueue(): void {
    const isOpen = () => this.modal.classList.contains("is-open");
    if (!isOpen()) return;
    const MAX_CONCURRENT = 2;
    while (this.thumbActiveCount < MAX_CONCURRENT && this.thumbQueue.length > 0) {
      const img = this.thumbQueue.shift()!;
      const realSrc = img.dataset.pic;
      if (!realSrc) continue;
      delete img.dataset.pic;
      this.thumbActiveCount++;
      let finished = false;
      let timeoutId = 0;
      const release = () => {
        finished = true;
        window.clearTimeout(timeoutId);
        img.onload = null;
        img.onerror = null;
        this.thumbActiveCount = Math.max(0, this.thumbActiveCount - 1);
      };
      const done = () => {
        if (finished) return;
        release();
        // Closing the sheet stops the queue; the next open resumes it in order.
        if (!isOpen() || this.thumbQueue.length === 0) return;
        window.setTimeout(() => {
          if (!isOpen() || this.thumbQueue.length === 0) return;
          this.pumpThumbQueue();
        }, 70);
      };
      timeoutId = window.setTimeout(() => {
        if (finished) return;
        if (!isOpen()) {
          // Closed before the fallback could show: exit without touching the hidden image.
          release();
          return;
        }
        img.src = VinylPlayerEngine.FALLBACK_COVER;
        done();
      }, 4000);
      img.onload = done;
      img.onerror = () => {
        img.src = VinylPlayerEngine.FALLBACK_COVER;
        done();
      };
      img.src = realSrc;
    }
  }

  private trackRowHtml(t: VinylTrack, idx: number): string {
    const thumbSrc = optimizePicUrl(t.pic, 120);
    return `
        <button type="button" class="track-row ${idx === this.currentIdx ? "is-active" : ""}" data-track-idx="${idx}">
          <span class="track-num lbl">${String(idx + 1).padStart(2, "0")}</span>
          <img class="track-thumb" src="${VinylPlayerEngine.FALLBACK_COVER}" data-pic="${escapeHtml(thumbSrc)}" alt="" width="38" height="38" decoding="async" />
          <div class="track-meta">
            <span class="track-name">${escapeHtml(t.name)}</span>
            <span class="track-artist">${escapeHtml(t.artist)}</span>
          </div>
        </button>
      `;
  }

  private observeThumbs(group: HTMLElement): void {
    if ("IntersectionObserver" in window) {
      if (!this.thumbObserver) {
        this.thumbObserver = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting || !this.trackListEl?.contains(entry.target)) continue;
              this.thumbObserver?.unobserve(entry.target);
              if (entry.target instanceof HTMLImageElement) {
                this.thumbQueue.push(entry.target);
              } else {
                // Watch individual covers only once their group approaches the list viewport.
                for (const img of entry.target.querySelectorAll("img[data-pic]")) this.thumbObserver?.observe(img);
              }
            }
            this.pumpThumbQueue();
          },
          { root: this.trackListEl, rootMargin: "120px" }
        );
      }
      this.thumbObserver.observe(group);
    } else {
      const covers = group.querySelectorAll<HTMLImageElement>("img[data-pic]");
      this.thumbQueue.push(...Array.from(covers).slice(0, 12));
      this.pumpThumbQueue();
    }
  }

  private renderTrackList(): void {
    if (!this.trackListEl) return;
    const token = this.trackRenderToken;
    this.trackListEl.innerHTML = "";

    // Group layout and visibility checks so playback does not recheck
    // hundreds of offscreen rows on every frame. Keep all titles searchable.
    const groupSize = 16;
    const rowHeight = 38 + 2 * 8; // Thumbnail and vertical padding in .track-row.
    let idx = 0;
    const step = () => {
      if (token !== this.trackRenderToken || !this.trackListEl) return;
      const batchSize = idx === 0 ? groupSize : 2 * groupSize;
      const end = Math.min(this.tracks.length, idx + batchSize);
      for (let start = idx; start < end; start += groupSize) {
        const group = document.createElement("div");
        group.className = "track-group";
        const tracks = this.tracks.slice(start, start + groupSize);
        group.style.containIntrinsicBlockSize = `auto ${tracks.length * rowHeight}px`;
        group.innerHTML = tracks.map((t, i) => this.trackRowHtml(t, start + i)).join("");
        this.trackListEl.append(group);
        this.observeThumbs(group);
      }
      if (idx <= this.currentIdx && this.currentIdx < end) {
        this.highlightActiveRow();
      }
      idx = end;
      if (idx < this.tracks.length) window.setTimeout(step, 16);
    };
    step();
  }

  private renderImmersiveLyrics(): void {
    if (!this.lyricFullListEl) return;
    this.lyricRowEls = [];
    this.activeLyricRowEl = null;
    if (!this.lyrics.length) {
      this.lyricFullListEl.innerHTML = `<div class="lyrics-empty">暂无歌词</div>`;
      return;
    }
    this.lyricFullListEl.innerHTML = this.lyrics
      .map(
        (line, idx) => `
        <button type="button" class="lrc-line ${idx === this.activeLyricIdx ? "is-current" : ""}" data-lrc-idx="${idx}" data-lrc-time="${line.time.toFixed(2)}">
          ${escapeHtml(line.text)}
        </button>
      `
      )
      .join("");
    this.lyricRowEls = Array.from(this.lyricFullListEl.querySelectorAll<HTMLElement>(".lrc-line"));
    this.activeLyricRowEl = this.lyricRowEls[this.activeLyricIdx] ?? null;
  }

  private syncActiveLyricUi(scroll = false): void {
    const found = this.activeLyricIdx;
    if (!this.lyrics.length) return;
    const preview = Math.max(0, found);
    if (this.lyricCurEl) this.lyricCurEl.textContent = this.lyrics[preview].text;
    if (this.lyricNextEl) this.lyricNextEl.textContent = this.lyrics[preview + 1]?.text || "";
    if (this.lyricFullListEl) {
      const nextEl = this.lyricRowEls[found] ?? null;
      if (this.activeLyricRowEl && this.activeLyricRowEl !== nextEl) {
        this.activeLyricRowEl.classList.remove("is-current");
      }
      this.activeLyricRowEl = nextEl;
      if (nextEl) {
        nextEl.classList.add("is-current");
        if (scroll && !this.lyricFullListEl.classList.contains("is-hidden")) {
          const behavior = this.reducedMotion.matches ? "auto" : "smooth";
          nextEl.scrollIntoView({ behavior, block: "center" });
        }
      }
    }
  }

  private highlightActiveRow(): void {
    if (!this.trackListEl) return;
    const next = this.trackListEl.querySelector(`[data-track-idx="${this.currentIdx}"]`);
    if (this.activeTrackRow !== next) {
      this.activeTrackRow?.classList.remove("is-active", "is-playing");
      next?.classList.add("is-active");
      next?.append(this.trackEq);
      this.activeTrackRow = next;
    }
    next?.classList.toggle("is-playing", this.isPlaying);
  }

  public selectTrack(idx: number, autoPlay: boolean): void {
    if (!this.tracks.length) return;
    this.initialTrackPending = false;
    if (autoPlay) this.cancelPlaybackRequest();
    this.lyricRequest?.abort();
    this.lyricRequest = null;
    this.currentIdx = ((idx % this.tracks.length) + this.tracks.length) % this.tracks.length;
    const track = this.tracks[this.currentIdx];

    if (this.trackTitleEl) this.trackTitleEl.textContent = track.name;
    if (this.trackArtistEl) this.trackArtistEl.textContent = track.artist;
    const coverUrl = optimizePicUrl(track.pic, 480);
    for (const img of this.coverImgs) img.src = coverUrl || img.dataset.sleeve!;
    if (this.miniTitle) this.miniTitle.textContent = track.name;
    if (this.miniSub) this.miniSub.textContent = track.artist;
    if (this.progressBar) {
      this.progressBar.value = "0";
      this.progressBar.style.setProperty("--prog", "0%");
    }
    this.syncWakeProgress(0);
    this.showTime(0);
    if (this.durTimeEl) this.durTimeEl.textContent = "00:00";

    this.lyrics = [];
    this.activeLyricIdx = -1;
    if (this.lyricCurEl) this.lyricCurEl.textContent = track.name;
    if (this.lyricNextEl) this.lyricNextEl.textContent = track.artist;
    if (this.lyricFullListEl) {
      this.lyricFullListEl.innerHTML = `<div class="lyrics-empty">歌词载入中…</div>`;
    }

    this.pendingTrackHydrate = true;
    if (autoPlay || this.modal.classList.contains("is-open")) this.hydratePendingTrack();

    this.highlightActiveRow();
    this.updateTonearmAngle(0);

    if (autoPlay) {
      this.play();
    } else {
      this.syncPlayUi();
    }
  }

  private async loadLyrics(lrcUrl: string): Promise<void> {
    // A row index can refer to a different song after switching playlists.
    const request = new AbortController();
    this.lyricRequest = request;
    const timer = window.setTimeout(() => request.abort(), 4500);
    try {
      const res = await fetch(lrcUrl, { signal: request.signal });
      if (!res.ok) return;
      const text = await res.text();
      if (!request.signal.aborted) this.lyrics = parseLrc(text);
    } catch {
      // Offline, timeout and unavailable lyrics all use the empty state.
    } finally {
      window.clearTimeout(timer);
      if (this.lyricRequest === request) {
        this.lyricRequest = null;
        this.renderImmersiveLyrics();
        this.syncLyricTime(true);
      }
    }
  }

  /** Smoothly tracks the brass tonearm inward from outer groove -> inner groove as song plays */
  private updateTonearmAngle(progress01: number): void {
    if (!this.tonearmEl) return;
    if (!this.isPlaying) {
      this.tonearmEl.style.removeProperty("--arm-angle");
      return;
    }
    const clamped = Math.max(0, Math.min(1, progress01));
    // Turntable viewBox: spindle (153,145), pivot (338,74), parked stylus (330,240).
    // These endpoints put the stylus at radius 114 and 52, outside the label (42).
    const deg = 31.15 + clamped * (53.27 - 31.15);
    this.tonearmEl.style.setProperty("--arm-angle", `${deg.toFixed(2)}deg`);
  }

  private cancelPlaybackRequest(): void {
    this.playToken++;
    this.playRequested = false;
    window.clearTimeout(this.skipTimer);
  }

  public async play(): Promise<void> {
    const pending = this.loadingPromise ?? (!this.tracks.length ? this.loadPlaylist(this.playlistId) : null);
    window.clearTimeout(this.skipTimer);
    const token = ++this.playToken;
    this.playRequested = true;
    if (pending) await pending;
    if (token !== this.playToken) return;
    if (!this.tracks.length) {
      this.playRequested = false;
      return;
    }
    if (this.initialTrackPending) this.selectTrack(0, false);
    this.hydratePendingTrack();
    if (this.audio.error) this.audio.load();
    if (!this.isPlaying) {
      this.sound.vinylNeedleDrop();
    }
    try {
      this.audio.playbackRate = this.rpm45 ? 1.12 : 1.0;
      await this.audio.play();
      if (token !== this.playToken) return;
      this.consecutiveErrors = 0;
      this.setStatus("");
      // The play event normally starts the UI before buffering finishes.
      if (!this.isPlaying) this.onPlaybackStart();
    } catch {
      // Media errors have their own skip handler. Ignore superseded play attempts.
      if (token !== this.playToken || this.audio.error) return;
      this.playRequested = false;
      this.isPlaying = false;
      this.sound.setVinylAmbience(false);
      this.syncPlayUi();
      this.setStatus("请再点一次播放", false);
    }
  }

  public pause(): void {
    this.cancelPlaybackRequest();
    this.audio.pause();
    this.isPlaying = false;
    this.sound.setVinylAmbience(false);
    this.sound.clipClick();
    this.syncPlayUi();
  }

  public togglePlay(): void {
    if (this.isPlaying || this.playRequested) this.pause();
    else this.play();
  }

  public next(fromError = false): void {
    if (!this.tracks.length) return;
    if (this.playMode === "shuffle" && this.tracks.length > 1) {
      let nextIdx = this.currentIdx;
      while (nextIdx === this.currentIdx) {
        nextIdx = Math.floor(Math.random() * this.tracks.length);
      }
      this.selectTrack(nextIdx, true);
    } else if (this.playMode === "single" && !fromError) {
      this.audio.currentTime = 0;
      this.play();
    } else {
      this.selectTrack(this.currentIdx + 1, true);
    }
  }

  public prev(): void {
    if (!this.tracks.length) return;
    if (this.audio.currentTime > 3) {
      this.audio.currentTime = 0;
      return;
    }
    this.selectTrack(this.currentIdx - 1, true);
  }

  private syncPlayUi(): void {
    const track = this.tracks[this.currentIdx];
    this.platter?.classList.toggle("is-playing", this.isPlaying);
    this.platter?.classList.toggle("is-rpm45", this.rpm45);
    this.modal.classList.toggle("is-playing", this.isPlaying);
    this.topBtn?.classList.toggle("is-playing", this.isPlaying);
    this.hangCard?.classList.toggle("is-playing", this.isPlaying);
    document.querySelectorAll<HTMLElement>(".book-vinyl-btn").forEach((b) => {
      b.classList.toggle("is-playing", this.isPlaying);
    });

    const dur = this.audio.duration || 0;
    this.updateTonearmAngle(dur > 0 ? this.audio.currentTime / dur : 0);

    if (this.topLabel) {
      if (this.isPlaying && track) {
        this.topLabel.textContent = track.name.length > 8 ? `${track.name.slice(0, 8)}…` : track.name;
      } else {
        this.topLabel.textContent = "唱片机";
      }
    }

    this.animatePlayMorph(this.isPlaying ? 1 : 0);
    if (this.playBtn) {
      this.playBtn.setAttribute("aria-label", this.isPlaying ? "暂停播放" : "开始播放");
    }
    if (this.miniPlayBtn) {
      this.miniPlayBtn.setAttribute("aria-label", this.isPlaying ? "暂停播放" : "继续播放");
    }
    this.highlightActiveRow();
    if (this.modal.classList.contains("is-open") && !document.hidden) {
      this.startMeterLoop();
    }
  }

  private applyPlayMorph(t: number): void {
    const pathA = lerpPolyPath(PLAY_POLY_A, PAUSE_POLY_A, t);
    const pathB = lerpPolyPath(PLAY_POLY_B, PAUSE_POLY_B, t);
    const mid = Math.sin(t * Math.PI);
    const xform =
      mid > 0.005 ? `rotate(${(mid * 9).toFixed(2)}deg) scale(${(1 - mid * 0.08).toFixed(3)})` : "";

    for (const node of this.morphTargets) {
      if (node.a) node.a.setAttribute("d", pathA);
      if (node.b) node.b.setAttribute("d", pathB);
      if (node.svg) node.svg.style.transform = xform;
    }
  }

  private animatePlayMorph(target: 0 | 1): void {
    if (this.reducedMotion.matches || Math.abs(this.morphProgress - target) < 0.001) {
      if (this.morphRaf) {
        cancelAnimationFrame(this.morphRaf);
        this.morphRaf = 0;
      }
      this.morphProgress = target;
      this.applyPlayMorph(target);
      return;
    }

    if (this.morphRaf) {
      cancelAnimationFrame(this.morphRaf);
      this.morphRaf = 0;
    }
    const startVal = this.morphProgress;
    const startTs = performance.now();
    const duration = 260;

    const tick = (now: number) => {
      const p = Math.min(1, (now - startTs) / duration);
      // Smooth cubic ease-out for crisp tactile morph
      const eased = 1 - Math.pow(1 - p, 3);
      this.morphProgress = startVal + (target - startVal) * eased;
      this.applyPlayMorph(this.morphProgress);
      if (p < 1) {
        this.morphRaf = requestAnimationFrame(tick);
      } else {
        this.morphProgress = target;
        this.applyPlayMorph(target);
        this.morphRaf = 0;
      }
    };
    this.morphRaf = requestAnimationFrame(tick);
  }

  private syncWakeProgress(ratio: number): void {
    const n = this.wakeBars.length;
    if (!n) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    const played = clamped <= 0.0005 ? 0 : Math.max(1, Math.round(clamped * n));
    // A seek can move in either direction. Only the interval between the two heads changes.
    const previous = this.playedBarCount;
    this.playedBarCount = played;
    for (let i = Math.min(previous, played); i < Math.max(previous, played); i++) {
      this.wakeBars[i].classList.toggle("is-played", i < played);
    }
  }

  private exciteWakeBar(barIdx: number, impulse: number, withNotch = false): void {
    const n = this.wakeBars.length;
    if (!n) return;
    const center = Math.max(0, Math.min(n - 1, barIdx));
    if (withNotch && center !== this.wakeLastBarIdx) {
      this.wakeLastBarIdx = center;
      this.sound.tickNotch(center / Math.max(1, n - 1));
    }

    if (this.reducedMotion.matches) return;

    const weights = [0.22, 0.56, 1.0, 0.56, 0.22];
    for (let offset = -2; offset <= 2; offset++) {
      const idx = center + offset;
      if (idx < 0 || idx >= n) continue;
      const nextE = impulse * weights[offset + 2];
      if (nextE > this.wakeEnergy[idx]) {
        this.wakeEnergy[idx] = Math.min(1.55, nextE);
      }
    }

    if (!this.wakeRaf) {
      this.wakeLastTs = performance.now();
      this.wakeRaf = requestAnimationFrame((ts) => this.stepWakeLoop(ts));
    }
  }

  private stepWakeLoop(now: number): void {
    const dt = Math.min(0.05, Math.max(0.004, (now - this.wakeLastTs) / 1000));
    this.wakeLastTs = now;
    const decay = Math.exp(-8.2 * dt);
    const n = this.wakeBars.length;
    let moving = false;

    for (let i = 0; i < n; i++) {
      if (!this.wakeEnergy[i]) continue;
      const e = this.wakeEnergy[i] * decay;
      this.wakeEnergy[i] = e;
      if (e > 0.004) {
        moving = true;
        const sy = 1 + e * 1.35;
        this.wakeBars[i].style.transform = `scaleY(${sy.toFixed(3)})`;
      } else {
        this.wakeEnergy[i] = 0;
        if (this.wakeBars[i].style.transform) {
          this.wakeBars[i].style.transform = "";
        }
      }
    }

    if (moving) {
      this.wakeRaf = requestAnimationFrame((ts) => this.stepWakeLoop(ts));
    } else {
      this.wakeRaf = 0;
    }
  }

  private syncLyricTime(force = false): void {
    if (!this.lyrics.length) return;
    const cur = this.audio.currentTime;
    // parseLrc sorts timestamps. The last matching line wins, including ties and seeks.
    let lo = 0;
    let hi = this.lyrics.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cur >= this.lyrics[mid].time) lo = mid + 1;
      else hi = mid;
    }
    const found = lo - 1;
    if (!force && found === this.activeLyricIdx) return;
    this.activeLyricIdx = found;
    if (this.miniSub && this.isPlaying) {
      this.miniSub.textContent = this.lyrics[found]?.text ?? this.tracks[this.currentIdx].artist;
    }
    if (this.modal.classList.contains("is-open")) this.syncActiveLyricUi(true);
  }

  private onPlaybackStart(): void {
    if (this.audio.paused) return;
    this.isPlaying = true;
    if (this.miniSub && this.lyrics[this.activeLyricIdx]) {
      this.miniSub.textContent = this.lyrics[this.activeLyricIdx].text;
    }
    if (this.crackleOn) this.sound.setVinylAmbience(true);
    this.syncPlayUi();
    this.syncMiniDockVisibility();
  }

  private bindAudioEvents(): void {
    this.audio.addEventListener("loadedmetadata", () => {
      if (this.durTimeEl) this.durTimeEl.textContent = formatTime(this.audio.duration);
    });

    this.audio.addEventListener("timeupdate", () => {
      if (this.modal.classList.contains("is-open")) this.syncTimeProgressUi();
      this.syncLyricTime();
    });

    this.audio.addEventListener("ended", () => this.next(false));

    this.audio.addEventListener("pause", () => {
      if (this.isPlaying) {
        this.isPlaying = false;
        this.sound.setVinylAmbience(false);
        this.syncPlayUi();
      }
    });

    this.audio.addEventListener("play", () => this.onPlaybackStart());

    this.audio.addEventListener("error", () => {
      // A failed preload must never start music without a play action.
      if (!this.audio.error || !this.playRequested) return;
      this.consecutiveErrors++;
      if (this.consecutiveErrors <= Math.min(5, this.tracks.length)) {
        this.setStatus("当前曲目受版权/VIP 限制，已自动切至下一首 · 可去网易云听完整版 ↗", true);
        window.clearTimeout(this.skipTimer);
        this.skipTimer = window.setTimeout(() => this.next(true), 650);
      } else {
        this.cancelPlaybackRequest();
        this.isPlaying = false;
        this.sound.setVinylAmbience(false);
        this.syncPlayUi();
        this.setStatus("多首曲目受版权限制，可点击右侧「打开原歌单」前往网易云收听 ↗", true);
      }
    });
  }

  private bindUiEvents(): void {
    this.trackListEl?.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-track-idx]");
      if (!btn) return;
      const idx = Number(btn.dataset.trackIdx || "0");
      if (idx === this.currentIdx && this.audio.src) {
        this.togglePlay();
      } else {
        this.selectTrack(idx, true);
      }
    });

    this.lyricFullListEl?.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-lrc-time]");
      if (!btn) return;
      const sec = Number(btn.dataset.lrcTime || "0");
      if (Number.isFinite(sec)) {
        this.audio.currentTime = sec;
        if (!this.isPlaying) this.play();
      }
    });

    this.playBtn?.addEventListener("click", () => this.togglePlay());
    this.modal.querySelectorAll("[data-vinyl-disc-btn]").forEach((button) => {
      button.addEventListener("click", () => this.togglePlay());
    });
    this.modal.querySelector("[data-vinyl-prev]")?.addEventListener("click", () => {
      this.sound.clipClick();
      this.prev();
    });
    this.modal.querySelector("[data-vinyl-next]")?.addEventListener("click", () => {
      this.sound.clipClick();
      this.next(false);
    });

    this.modeBtn?.addEventListener("click", () => {
      this.sound.clipClick();
      const order: PlayMode[] = ["list", "shuffle", "single"];
      const next = order[(order.indexOf(this.playMode) + 1) % order.length];
      this.playMode = next;
      const labels: Record<PlayMode, string> = { list: "顺序", shuffle: "随机", single: "单曲" };
      if (this.modeBtn) this.modeBtn.textContent = labels[next];
    });

    // Mechanical 33⅓ / 45 RPM speed toggle
    this.rpmBtn?.addEventListener("click", () => {
      this.rpm45 = !this.rpm45;
      this.sound.clipClick();
      this.audio.playbackRate = this.rpm45 ? 1.12 : 1.0;
      this.rpmBtn?.setAttribute("aria-pressed", String(this.rpm45));
      if (this.rpmBtn) this.rpmBtn.textContent = this.rpm45 ? "45 RPM" : "33⅓ RPM";
      if (this.rpmTextEl) this.rpmTextEl.textContent = this.rpm45 ? "45 RPM · HI-FI" : "33⅓ RPM · HI-FI";
      this.platter?.classList.toggle("is-rpm45", this.rpm45);
    });

    // Analog vinyl surface crackle toggle
    this.crackleBtn?.addEventListener("click", () => {
      this.crackleOn = !this.crackleOn;
      this.sound.clipClick();
      this.crackleBtn?.setAttribute("aria-pressed", String(this.crackleOn));
      this.sound.setVinylAmbience(this.crackleOn && this.isPlaying);
    });

    // Right panel Tracklist <-> Immersive Lyrics tabs
    const panelTabs = this.modal.querySelectorAll<HTMLButtonElement>("[data-vinyl-tab]");
    const trackPane = this.modal.querySelector<HTMLElement>("[data-vinyl-pane='list']");
    const lyricPane = this.modal.querySelector<HTMLElement>("[data-vinyl-pane='lyrics']");
    panelTabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        this.sound.clipClick();
        const target = btn.dataset.vinylTab;
        panelTabs.forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", String(active));
        });
        trackPane?.classList.toggle("is-hidden", target !== "list");
        lyricPane?.classList.toggle("is-hidden", target !== "lyrics");
      });
    });

    this.progressBar?.addEventListener("input", () => {
      if (!this.progressBar) return;
      const ratio = Math.max(0, Math.min(1, Number(this.progressBar.value) / 1000));
      this.syncWakeProgress(ratio);
      if (this.wakeBars.length > 0) {
        const idx = Math.min(this.wakeBars.length - 1, Math.floor(ratio * this.wakeBars.length));
        this.exciteWakeBar(idx, 1.15, true);
      }
      const dur = this.audio.duration;
      if (Number.isFinite(dur) && dur > 0) {
        this.audio.currentTime = ratio * dur;
        this.showTime(ratio * dur);
        this.progressBar.style.setProperty("--prog", `${(ratio * 100).toFixed(1)}%`);
        this.updateTonearmAngle(ratio);
      }
    });

    this.progressBar?.addEventListener("change", () => {
      this.wakeLastBarIdx = -1;
    });

    this.wakeWrap?.addEventListener(
      "pointerenter",
      () => {
        this.wakeRect = this.wakeWrap?.getBoundingClientRect() || null;
      },
      { passive: true }
    );
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.stopMeterLoop();
      } else if (this.modal.classList.contains("is-open")) {
        this.startMeterLoop();
      }
    });

    window.addEventListener(
      "resize",
      () => {
        this.wakeRect = null;
        if (this.modal.classList.contains("is-open")) this.syncEqCanvas();
      },
      { passive: true }
    );

    this.wakeWrap?.addEventListener("pointermove", (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !this.wakeWrap || !this.wakeBars.length) return;
      const rect = this.wakeRect || (this.wakeRect = this.wakeWrap.getBoundingClientRect());
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(0.9999, (e.clientX - rect.left) / rect.width));
      const idx = Math.floor(ratio * this.wakeBars.length);
      const speed = this.wakeLastPx >= 0 ? Math.abs(e.clientX - this.wakeLastPx) : 8;
      this.wakeLastPx = e.clientX;
      const impulse = Math.min(1.4, 0.42 + speed * 0.045);
      this.exciteWakeBar(idx, impulse, (e.buttons & 1) === 1);
    });

    this.wakeWrap?.addEventListener("pointerleave", () => {
      this.wakeLastPx = -1;
      this.wakeLastBarIdx = -1;
    });

    this.volumeBar?.addEventListener("input", () => {
      if (!this.volumeBar) return;
      const v = Number(this.volumeBar.value) / 100;
      this.audio.volume = Math.max(0, Math.min(1, v));
      try {
        localStorage.setItem("studio-bgm-vol", String(this.audio.volume));
      } catch {
        // ignore
      }
    });

    // Mini toggle click is delegated via studio-main.ts to avoid duplicate toggles on lazy init

    // Custom NetEase playlist switcher
    const switchToggle = this.modal.querySelector<HTMLButtonElement>("[data-toggle-playlist-switch]");
    const isSwitchOpen = () => Boolean(this.switchBoxEl?.classList.contains("is-open"));
    const closeSwitch = (restoreFocus: boolean) => {
      if (!isSwitchOpen()) return;
      this.switchBoxEl?.classList.remove("is-open");
      switchToggle?.setAttribute("aria-expanded", "false");
      if (restoreFocus) switchToggle?.focus({ preventScroll: true });
    };

    switchToggle?.addEventListener("click", () => {
      this.sound.clipClick();
      const open = this.switchBoxEl?.classList.toggle("is-open") ?? false;
      switchToggle.setAttribute("aria-expanded", String(open));
      if (open) {
        this.switchInputEl?.focus();
      } else {
        switchToggle.focus({ preventScroll: true });
      }
    });

    // Escape closes only the switcher popover instead of the whole turntable.
    this.modal.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !isSwitchOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      closeSwitch(true);
    }, true);

    const applySwitch = () => {
      if (!this.switchInputEl) return;
      const parsed = parsePlaylistInput(this.switchInputEl.value);
      if (!parsed) {
        this.setStatus("没识别到有效歌单，请粘贴网易云歌单链接或编号", true);
        return;
      }
      this.sound.clipClick();
      try {
        localStorage.setItem("studio-netease-playlist-id", parsed);
      } catch {
        // ignore
      }
      closeSwitch(true);
      this.switchInputEl.value = "";
      this.loadPlaylist(parsed);
    };

    this.modal.querySelector("[data-apply-playlist-switch]")?.addEventListener("click", applySwitch);
    this.switchInputEl?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        applySwitch();
      }
    });

    this.modal.querySelector("[data-reset-playlist]")?.addEventListener("click", () => {
      this.sound.clipClick();
      try {
        localStorage.removeItem("studio-netease-playlist-id");
      } catch {
        // ignore
      }
      closeSwitch(true);
      this.loadPlaylist(this.config.playlistId);
    });
  }
}
