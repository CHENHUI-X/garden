/**
 * Interactive 3D Hardcover Book & Auto-Pagination Engine for CHENHUI · 随想.
 * - Dynamically measures actual rendered book page box & splits arbitrarily long
 *   Astro Markdown posts into balanced print-style pages (zero inner scrollbars).
 * - Desktop: 2-page hardcover spread with centered closed-cover transition.
 * - Mobile (<= 767px): single-page paperback mode with touch swipe-to-turn.
 * - Real 3D rotateY turning leaf + dynamic crease lighting + SVG ink-blot frontispiece
 *   reveal + live Waline comments on the back spread.
 */
import { loadWaline } from "./waline";
import type { StudioSound } from "./studio-sound";
import { setRollingText } from "./rolling-digits";

export interface PostMeta {
  slug: string;
  title: string;
  description: string;
  published: string;
  category: string;
  tags: string[];
  charCount: number;
  content: DocumentFragment;
}

export interface MurmurBrief {
  date: string;
  excerpt: string;
  images?: { src: string; alt: string }[];
}

interface BookPage {
  kind: "cover" | "frontispiece" | "toc" | "chapter" | "appendix" | "comments" | "endpaper";
  chapterIdx?: number;
  offset?: number;
  chapterTitle?: string;
  slug?: string;
  html: string;
  folio?: number;
}

type Bookmark = { slug: string; offset: number };
const BOOKMARK_KEY = "studio:book:bookmark";

function readBookmark(): Bookmark | null {
  try {
    const saved = JSON.parse(localStorage.getItem(BOOKMARK_KEY) || "null");
    if (typeof saved?.slug === "string" && Number.isSafeInteger(saved.offset) && saved.offset >= 0) return saved;
  } catch {
    // Storage may be unavailable in private browsing, or contain an old format.
  }
  return null;
}

type BookSpread = { left: BookPage | null; right: BookPage | null };

const PAPER_BACK = '<div class="curl-paper-back-wrap" aria-hidden="true" inert><div class="curl-paper-bleed"></div></div>';
const CN_NUMS = ["壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖", "拾"];

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class BookEngine {
  private modal: HTMLElement;
  private shell: HTMLElement;
  private stage: HTMLElement;
  private leftSlot: HTMLElement;
  private rightSlot: HTMLElement;
  private leftEdge: HTMLElement;
  private rightEdge: HTMLElement;
  private ribbon: HTMLElement | null;
  private castLeft: HTMLElement;
  private castRight: HTMLElement;
  private prevBtn: HTMLButtonElement;
  private nextBtn: HTMLButtonElement;
  private pageIndicator: HTMLElement;
  private progressFill: HTMLElement;
  private activeSlug = "";
  private bookmark = readBookmark();
  private savedSpread: number | null = null;
  private measureBox: HTMLElement;
  private sound: StudioSound;

  private posts: PostMeta[] = [];
  private murmurs: MurmurBrief[] = [];
  private pages: BookPage[] = [];
  private paginationKey = "";
  private chapterStartPage: number[] = [];
  private appendixPageIdx = -1;
  private walineServerUrl = "";
  private totalChars = 0;

  private spreadIndex = 0;
  private isTurning = false;
  private interruptedSpread = false;
  private isMobile = false;
  private fontSize = 15.8;
  private reducedMotion = false;
  private imageMetaCache = new Map<string, { w: number; h: number; ratio: number }>();
  private preloadedImageSrcs = new Set<string>();
  private closeLightbox: (() => void) | null = null;
  private imageRebuildTimer = 0;
  private openFontRebuildTimer = 0;
  private toastTimer = 0;

  private static readonly EDITORIAL_REACTIONS = [
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Ccircle cx='12' cy='12' r='11' fill='%23f7ece8' stroke='%23c84b31' stroke-width='1.1'/%3E%3Cpath d='M12 16.8s-4.7-2.9-4.7-6.3a2.7 2.7 0 0 1 4.7-1.8 2.7 2.7 0 0 1 4.7 1.8c0 3.4-4.7 6.3-4.7 6.3z' fill='%23c84b31'/%3E%3C/svg%3E",
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Ccircle cx='12' cy='12' r='11' fill='%23f6f1e4' stroke='%23b58134' stroke-width='1.1'/%3E%3Cpath d='M12 6.2l1.4 4.4 4.4 1.4-4.4 1.4L12 17.8l-1.4-4.4-4.4-1.4 4.4-1.4L12 6.2z' fill='%23b58134'/%3E%3C/svg%3E",
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Ccircle cx='12' cy='12' r='11' fill='%23edf1f7' stroke='%2323418f' stroke-width='1.1'/%3E%3Cpath d='M7 8.5c1.7 0 3.4.5 5 1.6 1.6-1.1 3.3-1.6 5-1.6v7.5c-1.7 0-3.4.5-5 1.5-1.6-1-3.3-1.5-5-1.5V8.5z' stroke='%2323418f' stroke-width='1.4' stroke-linejoin='round'/%3E%3Cpath d='M12 10.1v7.4' stroke='%2323418f' stroke-width='1.2'/%3E%3C/svg%3E",
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Ccircle cx='12' cy='12' r='11' fill='%23f3efe7' stroke='%23785d40' stroke-width='1.1'/%3E%3Cpath d='M7.5 11.2h7.6v3.2a3.3 3.3 0 0 1-3.3 3.3h-1a3.3 3.3 0 0 1-3.3-3.3v-3.2z' stroke='%23785d40' stroke-width='1.4' stroke-linejoin='round'/%3E%3Cpath d='M15.1 12h1.2a1.6 1.6 0 0 1 0 3.2h-1.2M9.8 8.7c0-.9.8-1 .8-1.9M12.4 8.7c0-.9.8-1 .8-1.9' stroke='%23785d40' stroke-width='1.3' stroke-linecap='round'/%3E%3C/svg%3E",
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Ccircle cx='12' cy='12' r='11' fill='%23efede9' stroke='%233d3a35' stroke-width='1.1'/%3E%3Cpath d='M14.7 14.8A4.8 4.8 0 0 1 9.4 7.7a5.1 5.1 0 1 0 6.9 6.8 4.6 4.6 0 0 1-1.6.3z' fill='%233d3a35'/%3E%3C/svg%3E",
  ];

  // Interactive drag state
  private dragActive = false;
  private dragPointerId = -1;
  private activeFlipRaf = 0;
  private prepareRaf = 0;
  private preparedCover: { leaf: HTMLElement | null; curl: BookEngine["dragCurl"] } | null = null;
  private preparedUnderlayNodes: ChildNode[] = [];
  private dragDir: 1 | -1 | 0 = 0;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragProgress = 0;
  private dragBiasY = 0;
  private dragLeaf: ReturnType<BookEngine["prepareLeafDrag"]> | null = null;
  private dragCurl: {
    root: HTMLElement;
    fold: { mask: HTMLElement; paper: HTMLElement } | null;
    desktopFold: {
      frontMask: HTMLElement;
      frontPaper: HTMLElement;
      backMask: HTMLElement;
      backPaper: HTMLElement;
    } | null;
    frontClip: HTMLElement;
    frontSheen: HTMLElement;
    underShadow: HTMLElement;
    flapShadow: HTMLElement;
    flapShadowSide: HTMLElement;
    flapShadowBot: HTMLElement;
    backSheet: HTMLElement;
    backContentHost: HTMLElement;
    backSheen: HTMLElement;
    mirror: boolean;
    reversePlay: boolean;
    pageW: number;
    pageH: number;
  } | null = null;
  private justDraggedUntil = 0;
  private wheelLock = 0;
  private queuedStep: 1 | -1 | null = null;
  private landingAt = 0;
  private rebuildId = 0;
  private rebuilding = false;
  private pendingSlug: string | null = null;
  private deferredRebuildTimer = 0;
  private preloadTimer = 0;
  private pagesGen = 0;
  private renderedKey = "";
  private shellMetrics: { key: string; width: number; height: number } | null = null;
  private appliedFontSize = 0;
  private fontLoadGen = 0;

  constructor(modal: HTMLElement, sound: StudioSound) {
    this.modal = modal;
    this.sound = sound;
    this.fontSize = window.innerWidth <= 767 ? 15 : 15.8;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.walineServerUrl = modal.dataset.walineServer || "";

    this.shell = modal.querySelector<HTMLElement>(".book-shell")!;
    this.stage = modal.querySelector<HTMLElement>(".book-stage")!;
    this.leftSlot = modal.querySelector<HTMLElement>(".book-slot-left")!;
    this.rightSlot = modal.querySelector<HTMLElement>(".book-slot-right")!;
    this.leftEdge = modal.querySelector<HTMLElement>(".book-edge-left")!;
    this.rightEdge = modal.querySelector<HTMLElement>(".book-edge-right")!;
    this.ribbon = modal.querySelector<HTMLElement>(".book-ribbon");
    this.castLeft = modal.querySelector<HTMLElement>(".flip-cast-left")!;
    this.castRight = modal.querySelector<HTMLElement>(".flip-cast-right")!;
    this.prevBtn = modal.querySelector<HTMLButtonElement>(".book-nav-prev")!;
    this.nextBtn = modal.querySelector<HTMLButtonElement>(".book-nav-next")!;
    this.pageIndicator = modal.querySelector<HTMLElement>("[data-book-indicator]")!;
    this.progressFill = modal.querySelector<HTMLElement>(".book-progress-fill")!;
    this.measureBox = document.getElementById("book-measure-sandbox")!;

    if (!this.reducedMotion) {
      this.shell.classList.add("ink-pending");
      const ink = new Image();
      ink.decoding = "async";
      ink.src = "/images/ink-print.webp";
      void ink.decode().catch(() => this.shell.classList.remove("ink-pending"));
    }
    const grain = new Image();
    grain.decoding = "async";
    grain.src = "/images/paper-grain.png";
    void grain.decode().catch(() => {});
    this.loadSourceData();
    this.bindControls();
    document.fonts.addEventListener("loadingdone", () => {
      this.fontLoadGen++;
      this.shellMetrics = null;
      if (this.modal.classList.contains("is-open")) {
        // A deferred rounded face can finish after a deep-linked book opens.
        // Re-paginate once fonts settle so the visible spread matches the sandbox.
        window.clearTimeout(this.openFontRebuildTimer);
        const run = () => {
          if (!this.modal.classList.contains("is-open")) return;
          // A page turn snapshots the current spread only when it lands; waiting for
          // it avoids cancelling the flip and stranding the reader on the old spread.
          if (this.isTurning || this.dragDir !== 0 || this.dragActive) {
            this.openFontRebuildTimer = window.setTimeout(run, 120);
            return;
          }
          void this.rebuild(true);
        };
        this.openFontRebuildTimer = window.setTimeout(run, 80);
      }
      // While closed, the font-loaded count in the pagination key makes the
      // next open re-paginate; no speculative background rebuild is needed.
    });
  }

  private loadSourceData(): void {
    const templates = Array.from(document.querySelectorAll<HTMLTemplateElement>("template.book-source-post"));
    this.posts = templates.map((tpl) => {
      const container = tpl.content.cloneNode(true) as DocumentFragment;

      // Upgrade Markdown image paragraphs into adaptive printed editorial <figure> frames
      container.querySelectorAll("p").forEach((p) => {
        const imgs = Array.from(p.querySelectorAll("img"));
        if (!imgs.length) return;
        const onlyMedia = Array.from(p.childNodes).every(
          (n) =>
            (n.nodeType === Node.TEXT_NODE && !n.textContent?.trim()) ||
            (n instanceof HTMLElement && (n.tagName === "IMG" || n.tagName === "BR"))
        );
        if (!onlyMedia) return;

        const figure = document.createElement("figure");
        figure.className = imgs.length > 1 ? "book-figure book-figure-grid" : "book-figure";
        const captions: string[] = [];

        imgs.forEach((img) => {
          img.setAttribute("loading", "eager");
          img.setAttribute("decoding", "async");
          img.setAttribute("draggable", "false");
          const src = img.getAttribute("src") || "";
          if (/^https?:\/\//i.test(src)) {
            img.setAttribute("referrerpolicy", "no-referrer");
          }
          const wAttr = Number(img.getAttribute("width") || "0");
          const hAttr = Number(img.getAttribute("height") || "0");
          if (wAttr > 0 && hAttr > 0) {
            const meta = { w: wAttr, h: hAttr, ratio: wAttr / hAttr };
            if (src) this.imageMetaCache.set(src, meta);
            this.applyImageAdaptiveSizing(figure, img, meta, imgs.length > 1);
          }
          const alt = (img.getAttribute("alt") || "").trim();
          if (alt) captions.push(alt);
          figure.appendChild(img);
        });

        if (imgs.length === 1 && captions[0]) {
          const cap = document.createElement("figcaption");
          cap.textContent = captions[0];
          figure.appendChild(cap);
        }
        p.replaceWith(figure);
      });

      const paragraphs = container.querySelectorAll("p");
      const lastParagraph = paragraphs[paragraphs.length - 1];
      if (lastParagraph) {
        const rawSignoff = (lastParagraph.textContent || "").trim();
        const isDashSignoff = /^(——|---|--)\s*/.test(rawSignoff);
        const isDateSignoff =
          rawSignoff.length <= 36 &&
          /^(于\s*)?20\d{2}\s*(?:年|[.\-/])\s*\d{1,2}\s*(?:月|[.\-/])?/.test(rawSignoff);
        if (isDashSignoff || isDateSignoff) {
          if (isDashSignoff) {
            lastParagraph.textContent = rawSignoff.replace(/^(——|---|--)\s*/, "");
          }
          lastParagraph.classList.add("article-signoff");
        }
      }
      const charCount = Number(tpl.dataset.chars || "0");
      this.totalChars += charCount;
      return {
        slug: tpl.dataset.slug || "",
        title: tpl.dataset.title || "无题",
        description: tpl.dataset.description || "",
        published: tpl.dataset.published || "",
        category: tpl.dataset.category || "随笔",
        tags: (tpl.dataset.tags || "").split(",").map((s) => s.trim()).filter(Boolean),
        charCount,
        content: container,
      };
    });

    const murmurScript = document.getElementById("studio-murmur-data");
    if (murmurScript?.textContent) {
      try {
        this.murmurs = JSON.parse(murmurScript.textContent);
      } catch {
        this.murmurs = [];
      }
    }
  }

  /** Cancel any in-flight drag curl or 3D page flip and clean up temporary overlays */
  public cancelActiveTurn(): void {
    // During a curl the slot already contains the next page. Never leave
    // that underlay paired with the current folio when a child sheet closes.
    if (this.isTurning || this.dragCurl || this.dragLeaf) {
      this.interruptedSpread = true;
      this.renderedKey = "";
    }
    this.closeLightbox?.();
    this.queuedStep = null;
    this.landingAt = 0;
    this.clearPreparedCover();
    if (this.activeFlipRaf) {
      cancelAnimationFrame(this.activeFlipRaf);
      this.activeFlipRaf = 0;
    }
    this.isTurning = false;
    this.dragActive = false;
    this.dragPointerId = -1;
    this.dragDir = 0;
    this.dragProgress = 0;
    this.dragBiasY = 0;
    this.dragCurl = null;
    this.dragLeaf = null;
    this.stage.classList.remove("is-dragging-page");
    this.shell.classList.remove("is-cover-opening");
    const leftovers = this.shell.querySelectorAll(".curl-stage, .flip-leaf");
    if (leftovers.length) this.renderedKey = "";
    leftovers.forEach((el) => el.remove());
    this.castLeft.style.opacity = "0";
    this.castLeft.style.transform = "";
    this.castRight.style.opacity = "0";
    this.castRight.style.transform = "";
    if (this.ribbon) this.ribbon.style.transform = "";
  }

  public resumeSpread(): void {
    if (this.interruptedSpread) this.renderCurrentSpread();
  }

  private scheduleDeferredRebuild(): void {
    window.clearTimeout(this.deferredRebuildTimer);
    this.deferredRebuildTimer = window.setTimeout(() => {
      // rebuild reschedules itself if the flip or drag is still in progress.
      if (this.modal.classList.contains("is-open")) void this.rebuild(true);
    }, 220);
  }

  private scheduleImagePreload(delayMs = 450): void {
    window.clearTimeout(this.preloadTimer);
    this.preloadTimer = window.setTimeout(() => {
      if (!this.modal.classList.contains("is-open")) return;
      if (this.isTurning || this.dragActive) this.scheduleImagePreload();
      else this.preloadUnknownImages();
    }, delayMs);
  }

  /** Build / rebuild pages whenever book opens or viewport/font size changes */
  public async rebuild(preserveRatio = false, slug?: string, background?: () => boolean): Promise<void> {
    if (preserveRatio) this.shellMetrics = null;
    if (!preserveRatio) this.pendingSlug = slug ?? null;
    window.clearTimeout(this.deferredRebuildTimer);
    if ((this.isTurning || this.dragActive) && this.paginationKey) {
      this.scheduleDeferredRebuild();
      return;
    }
    const id = ++this.rebuildId;
    this.rebuilding = true;
    let start = performance.now();
    try {
      for (const _ of this.layoutPages(preserveRatio)) {
        if (id !== this.rebuildId) return;
        if (this.isTurning || this.dragActive) {
          this.scheduleDeferredRebuild();
          return;
        }
        // Hover work shares frames with the moving clothesline. A click
        // promotes this same generator instead of restarting pagination.
        const idle = background?.() && "requestIdleCallback" in window;
        if (performance.now() - start >= (idle ? 2 : 6)) {
          await new Promise<void>((resolve) => {
            if (idle) window.requestIdleCallback(() => resolve(), { timeout: 32 });
            else window.setTimeout(resolve, 0);
          });
          if (id !== this.rebuildId) return;
          if (this.isTurning || this.dragActive) {
            this.scheduleDeferredRebuild();
            return;
          }
          start = performance.now();
        }
      }
    } finally {
      if (id === this.rebuildId) {
        this.rebuilding = false;
      }
    }
    if (id === this.rebuildId && this.pendingSlug) this.openChapterBySlug(this.pendingSlug);
  }

  /**
   * Measure the untransformed book box at most once per viewport / font-size /
   * font-load generation. Reusing the closed measuring pass when the modal
   * opens avoids flushing layout synchronously inside performOpen or pointermove.
   */
  private measureShellBox(): { width: number; height: number } {
    const key = `${window.innerWidth}x${window.innerHeight}|${this.fontSize}|${this.fontLoadGen}`;
    if (this.shellMetrics?.key === key) return this.shellMetrics;
    if (this.appliedFontSize !== this.fontSize) {
      this.shell.style.setProperty("--book-font-size", `${this.fontSize}px`);
      this.appliedFontSize = this.fontSize;
    }
    // Measure exact untransformed layout box (immune to modal open FLIP scale animation)
    // Read the actual CSS box while closed too. Fractional viewport units and
    // mobile browser chrome make estimated dimensions miss the open-page cache.
    const closed = !this.modal.classList.contains("is-open");
    if (closed) this.modal.classList.add("is-measuring");
    const width = this.shell.offsetWidth;
    const height = this.shell.offsetHeight;
    if (closed) this.modal.classList.remove("is-measuring");
    const measured = { key, width, height };
    if (width > 80 && height > 80) this.shellMetrics = measured;
    return measured;
  }

  private *layoutPages(preserveRatio: boolean): Generator<void> {
    this.cancelActiveTurn();
    const wasToc = this.spreadIndex === (this.isMobile ? 2 : 1);
    const prevTotal = Math.max(1, this.totalSpreads() - 1);
    const ratio = preserveRatio ? this.spreadIndex / prevTotal : 0;

    this.isMobile = window.innerWidth <= 767;
    const closed = !this.modal.classList.contains("is-open");
    const { width: rawW, height: rawH } = this.measureShellBox();
    const bookW = rawW > 80 ? rawW : (this.isMobile ? window.innerWidth - 28 : Math.min(window.innerWidth * (window.innerWidth <= 960 ? 0.84 : 0.86), 1080));
    const bookH = rawH > 80 ? rawH : (this.isMobile ? Math.min(window.innerHeight * 0.8, 640) : Math.min(window.innerHeight * 0.74, 690));

    const padX = this.isMobile ? (window.innerWidth <= 420 ? 36 : 40) : (window.innerWidth <= 960 ? 60 : 84);
    const padY = this.isMobile ? (window.innerWidth <= 420 ? 30 : 32) : (window.innerWidth <= 960 ? 48 : 60);
    const headerFootReserve = this.isMobile ? 58 : 76; // running head + folio + margins
    const pageW = (this.isMobile ? bookW : bookW / 2) - padX;
    const pageH = Math.max(220, bookH - padY - headerFootReserve);
    const imgMaxH = Math.max(144, Math.round(pageH * 0.46));
    // Opening the cover animates a transform. It doesn't change the page box.
    // Some CJK font subsets may finish while others are still downloading.
    // Reuse pagination until a face actually becomes available for layout.
    let loadedFonts = 0;
    document.fonts.forEach((font) => { if (font.status === "loaded") loadedFonts++; });
    const key = [window.innerWidth, window.innerHeight, pageW, pageH, this.fontSize, this.imageMetaCache.size, loadedFonts].join("/");
    if (key === this.paginationKey) {
      if (!closed) {
        // Defer image probing briefly so it never competes with modal open or first cover flip.
        this.scheduleImagePreload(450);
        if (!this.pendingSlug) this.renderCurrentSpread();
      }
      return;
    }
    this.shell.style.setProperty("--book-img-max-h", `${imgMaxH}px`);
    this.measureBox.style.setProperty("--book-img-max-h", `${imgMaxH}px`);
    if (!closed) this.scheduleImagePreload(450);

    // A resize can supersede this generator at any yield. Keep the cached book intact.
    const pages: BookPage[] = [];
    const chapterStartPage: number[] = [];

    // Page 0: Cover
    pages.push({
      kind: "cover",
      html: this.renderCoverHtml(),
    });

    // Page 1: Frontispiece (扉页)
    pages.push({
      kind: "frontispiece",
      html: this.renderFrontispieceHtml(),
      folio: 1,
    });

    // Placeholder Page 2: TOC (filled after chapter page numbers are known!)
    const tocPageIndex = pages.length;
    pages.push({
      kind: "toc",
      html: "",
      folio: 2,
    });

    // Paginate every real blog post into discrete print pages
    for (const [chIdx, post] of this.posts.entries()) {
      yield;
      const startFolio = pages.length;
      chapterStartPage.push(startFolio);
      const chunks = yield* this.paginatePost(post, chIdx, pageW, pageH, imgMaxH);
      chunks.forEach(({ html: chunkHtml, offset }, partIdx) => {
        const folio = pages.length;
        const isLastPart = partIdx === chunks.length - 1;
        pages.push({
          kind: "chapter",
          chapterIdx: chIdx,
          offset,
          chapterTitle: post.title,
          slug: post.slug,
          folio,
          html: this.wrapBookPage(
            partIdx === 0 ? "CHENHUI · 随想录" : post.title,
            post.published,
            chunkHtml + (isLastPart ? `<div class="end-divider"><span>本篇终</span></div>` : ""),
            folio,
            `本篇 ${partIdx + 1} / ${chunks.length}`
          ),
        });
      });
    }

    this.pages = pages;
    this.chapterStartPage = chapterStartPage;
    this.pagesGen++;
    const chaptersEnd = pages.length;

    // Ensure Appendix starts on a clean Left page on desktop (odd index in pages array)
    if (!this.isMobile && this.pages.length % 2 === 0) {
      const folio = this.pages.length;
      this.pages.push({
        kind: "endpaper",
        folio,
        html: this.wrapBookPage(
          "CHENHUI · 留白",
          "MARGINALIA",
          `<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;opacity:0.55;gap:10px">
            <span style="font-size:18px;color:var(--accent)">✦</span>
            <p class="no-indent" style="font-size:13px;letter-spacing:0.12em">此页留白，待下一篇故事落笔。</p>
          </div>`,
          folio,
          ""
        ),
      });
    }

    // Appendix Page: Murmur Excerpts & Colophon
    this.appendixPageIdx = this.pages.length;
    this.pages.push({
      kind: "appendix",
      folio: this.appendixPageIdx,
      html: this.renderAppendixHtml(this.appendixPageIdx),
    });

    // Dedicated colophon / closing page (opposite Appendix on desktop, final page on mobile)
    const totalWords = this.posts.reduce((sum, p) => sum + (p.charCount || 0), 0);
    const endFolio = this.pages.length;
    this.pages.push({
      kind: "endpaper",
      folio: endFolio,
      html: this.renderColophonHtml(endFolio, this.posts.length, totalWords),
    });

    // Fill TOC now that we have exact folio numbers for every chapter!
    this.pages[tocPageIndex].html = this.renderTocHtml(chaptersEnd);
    const restore = !this.paginationKey || this.savedSpread === this.spreadIndex;
    this.paginationKey = key;
    this.savedSpread = this.bookmarkSpread();
    if (restore && this.savedSpread !== null) {
      this.spreadIndex = this.savedSpread;
    } else if (preserveRatio && wasToc) {
      this.spreadIndex = this.pageIndexToSpread(2);
    } else if (preserveRatio) {
      this.spreadIndex = Math.min(this.totalSpreads() - 1, Math.round(ratio * (this.totalSpreads() - 1)));
    } else {
      this.spreadIndex = Math.min(this.spreadIndex, this.totalSpreads() - 1);
    }

    if (!closed && !this.pendingSlug) this.renderCurrentSpread();
  }

  /** Stamp deterministic pixel dimensions on cloned media inside #book-measure-sandbox so scrollHeight is exact before decode */
  private stampMeasureImageSizes(el: HTMLElement, pageW: number, imgMaxH: number, overrideMaxH?: number): void {
    const imgs = Array.from(el.querySelectorAll<HTMLImageElement>("img"));
    if (!imgs.length) return;

    if (el.classList.contains("book-figure-grid")) {
      const colW = Math.max(48, (pageW - 20) / 2);
      const isPortraitGrid = el.classList.contains("is-portrait-grid");
      const ratio = isPortraitGrid ? 3 / 4 : 4 / 3;
      const baseMaxH = imgMaxH * (isPortraitGrid ? 1.05 : 0.78);
      const maxH = overrideMaxH ? Math.min(baseMaxH, overrideMaxH) : baseMaxH;
      const estH = Math.max(24, Math.round(Math.min(colW / ratio, maxH)));
      imgs.forEach((img) => {
        img.dataset.measureSized = "1";
        img.style.height = `${estH}px`;
      });
      return;
    }

    const img = imgs[0];
    const src = img.getAttribute("src") || "";
    const cached = this.imageMetaCache.get(src);
    const natW = cached?.w || Number(img.getAttribute("width") || "0");
    const natH = cached?.h || Number(img.getAttribute("height") || "0");

    const isPortrait = el.classList.contains("is-portrait");
    const isLandscape = el.classList.contains("is-landscape");
    const isPanorama = el.classList.contains("is-panorama");
    const isCompact = el.classList.contains("is-compact");

    let maxW = Math.max(80, pageW - 14);
    if (isPortrait) maxW = Math.min(maxW, Math.floor(pageW * 0.74) - 14);
    if (isCompact && natW > 0) maxW = Math.min(maxW, natW);

    const baseMaxH = isPortrait
      ? imgMaxH * 1.32
      : isLandscape
        ? imgMaxH * 1.12
        : isPanorama
          ? imgMaxH * 0.9
          : imgMaxH;
    const maxH = overrideMaxH ? Math.min(baseMaxH, overrideMaxH) : baseMaxH;

    let estW: number;
    let estH: number;
    if (natW > 0 && natH > 0) {
      const scale = Math.min(1, maxW / natW, maxH / natH);
      estW = Math.max(24, Math.round(natW * scale));
      estH = Math.max(24, Math.round(natH * scale));
    } else {
      estW = Math.round(maxW * 0.72);
      estH = Math.round(Math.min(imgMaxH * 0.92, maxH));
    }
    img.dataset.measureSized = "1";
    img.style.width = `${estW}px`;
    img.style.height = `${estH}px`;
  }

  /** Split rendered HTML of a post into exact-height page chunks */
  private *paginatePost(post: PostMeta, chIdx: number, pageW: number, pageH: number, imgMaxH: number): Generator<void, { html: string; offset: number }[]> {
    const sandbox = document.createElement("div");
    sandbox.className = "page-body";
    sandbox.style.width = `${Math.floor(pageW)}px`;
    sandbox.style.fontSize = `${this.fontSize}px`;
    sandbox.style.lineHeight = this.isMobile ? "1.78" : "1.9";
    sandbox.style.overflow = "visible";
    sandbox.style.height = "auto";
    this.measureBox.innerHTML = "";
    this.measureBox.appendChild(sandbox);

    const src = post.content.cloneNode(true) as DocumentFragment;

    const queue: Node[] = [];
    // Insert Chapter Opener header block first
    const opener = document.createElement("div");
    opener.className = "chapter-opener";
    const cnNum = CN_NUMS[chIdx] || String(chIdx + 1).padStart(2, "0");
    opener.innerHTML = `
      <span class="chapter-badge">CHAPTER ${String(chIdx + 1).padStart(2, "0")} · 卷${cnNum}</span>
      <h1 class="chapter-h1">${escapeHtml(post.title)}</h1>
      <div class="chapter-meta">
        <span>${escapeHtml(post.published)}</span>
        <span>·</span>
        <span>${escapeHtml(post.category)}</span>
        ${post.tags.map((t) => `<span>#${escapeHtml(t)}</span>`).join("")}
        <span>· ${post.charCount} 字</span>
      </div>
    `;
    queue.push(opener);

    Array.from(src.childNodes).forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) return;
      queue.push(node);
    });

    const chunks: { html: string; offset: number }[] = [];
    let offset = 0;
    const safeH = pageH - 12;

    // Measure directly on the current page. No full-chapter layout before
    // the first page, and no estimated line heights for mixed CJK text.
    const flushPage = () => {
      sandbox.querySelectorAll<HTMLImageElement>("img[data-measure-sized]").forEach((img) => {
        img.style.removeProperty("width");
        img.style.removeProperty("height");
        delete img.dataset.measureSized;
      });
      const html = sandbox.innerHTML;
      if (html.trim()) {
        // Text and inline images retain their order across font and viewport changes.
        chunks.push({ html, offset });
        offset += (sandbox.textContent || "").replace(/\s/g, "").length + sandbox.querySelectorAll("img").length;
      }
      sandbox.innerHTML = "";
    };

    let i = 0;
    while (i < queue.length) {
      yield;
      let node = queue[i];
      // Read consecutive text blocks in a single layout. Once a paragraph
      // crosses the page edge, leave only that paragraph for the overflow
      // logic below. Media still uses its exact fit and caption measurements.
      const run: HTMLParagraphElement[] = [];
      for (let j = i; j < queue.length && run.length < 5; j++) {
        const block = queue[j];
        if (!(block instanceof HTMLParagraphElement) || block.childElementCount) break;
        run.push(block);
      }
      let measuredH: number;
      if (run.length > 1) {
        sandbox.append(...run);
        const top = sandbox.getBoundingClientRect().top;
        let overflow = 0;
        do {
          measuredH = Math.round(run[overflow].getBoundingClientRect().bottom - top);
          if (measuredH > safeH) break;
          overflow++;
        } while (overflow < run.length);
        i += overflow;
        if (overflow === run.length) continue;
        for (let j = overflow + 1; j < run.length; j++) run[j].remove();
        node = queue[i];
      } else {
        // Photo fitting may change dimensions on a failed attempt.
        if (node instanceof HTMLElement && node.querySelector("img")) {
          const copy = node.cloneNode(true) as HTMLElement;
          this.stampMeasureImageSizes(copy, pageW, imgMaxH);
          node = copy;
        }
        sandbox.appendChild(node);
        measuredH = sandbox.scrollHeight;
      }
      if (measuredH <= safeH) {
        i++;
        continue;
      }

      // Overflowed! Capture exact overflow delta (includes real margin collapse & caption wrap)
      const firstOverBy = measuredH - safeH;
      sandbox.removeChild(node);

      // Smart remaining-space adaptive photo fit: keep an illustration paired below its text
      // instead of leaving an awkward empty half-page when plenty of vertical space remains.
      if (
        sandbox.childNodes.length > 0 &&
        node instanceof HTMLElement &&
        node.classList.contains("book-figure") &&
        !node.classList.contains("book-figure-grid")
      ) {
        const img = node.querySelector<HTMLImageElement>("img");
        const curImgH = img ? parseFloat(img.style.height) || imgMaxH : 0;
        const minComfortH = this.isMobile ? 118 : 144;
        if (img && curImgH > minComfortH) {
          let fitImgH = Math.floor(curImgH - firstOverBy - 6);
          let fitted = false;
          for (let attempt = 0; attempt < 2 && fitImgH >= minComfortH; attempt++) {
            img.style.maxHeight = `${fitImgH}px`;
            this.stampMeasureImageSizes(node, pageW, imgMaxH, fitImgH);
            sandbox.appendChild(node);
            const overNow = sandbox.scrollHeight - safeH;
            if (overNow <= 0) {
              fitted = true;
              break;
            }
            sandbox.removeChild(node);
            fitImgH = Math.floor(fitImgH - overNow - 4);
          }
          if (fitted) {
            i++;
            continue;
          }
          img.style.removeProperty("max-height");
        }
      }

      // If a figure still overflows and follows >=2 blocks, keep its preceding paragraph paired
      // with it on the next page (classic book keep-with-next rule) instead of stranding the photo.
      if (
        sandbox.childNodes.length >= 2 &&
        node instanceof HTMLElement &&
        node.classList.contains("book-figure")
      ) {
        const lastEl = sandbox.lastElementChild;
        if (
          lastEl instanceof HTMLElement &&
          lastEl.tagName === "P" &&
          !lastEl.classList.contains("article-signoff") &&
          !lastEl.dataset.pairedFigure &&
          lastEl.getBoundingClientRect().height <= safeH * 0.62
        ) {
          sandbox.removeChild(lastEl);
          lastEl.dataset.pairedFigure = "1";
          if (sandbox.lastElementChild?.tagName === "HR") {
            sandbox.removeChild(sandbox.lastElementChild);
          }
          flushPage();
          queue.splice(i, 0, lastEl);
          continue;
        }
      }

      // If sandbox already has content, flush current page & retry this node on next page
      if (sandbox.childNodes.length > 0) {
        // Avoid trailing orphan <hr> at bottom of page
        if (sandbox.lastElementChild?.tagName === "HR") {
          sandbox.removeChild(sandbox.lastElementChild);
        }
        flushPage();
        // Skip leading <hr> at top of a brand-new page
        if (node instanceof HTMLElement && node.tagName === "HR") {
          i++;
        }
        continue;
      }

      // Single paragraph is taller than a whole page -> split cleanly preserving inline tags (Range binary search + CJK punctuation)
      if (node instanceof HTMLElement && node.tagName === "P" && !node.querySelector("img, figure")) {
        const textNodes: Text[] = [];
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let tn = walker.nextNode() as Text | null;
        while (tn) {
          if ((tn.nodeValue || "").length > 0) textNodes.push(tn);
          tn = walker.nextNode() as Text | null;
        }
        let totalLen = 0;
        const offsets = textNodes.map((n) => {
          const start = totalLen;
          totalLen += (n.nodeValue || "").length;
          return { node: n, start, end: totalLen };
        });
        const resolvePos = (idx: number): { node: Text; offset: number } | null => {
          if (!offsets.length) return null;
          const clamped = Math.max(0, Math.min(totalLen, idx));
          for (const seg of offsets) {
            if (clamped <= seg.end) return { node: seg.node, offset: clamped - seg.start };
          }
          const last = offsets[offsets.length - 1];
          return { node: last.node, offset: last.end - last.start };
        };

        if (totalLen > 1 && offsets.length > 0) {
          const fullText = node.textContent || "";
          const testP = document.createElement("p");
          if (node.classList.contains("no-indent")) testP.classList.add("no-indent");
          sandbox.appendChild(testP);

          let lo = 1;
          let hi = totalLen;
          let fit = 1;
          const probeRange = document.createRange();
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const pos = resolvePos(mid);
            if (!pos) break;
            probeRange.setStart(node, 0);
            probeRange.setEnd(pos.node, pos.offset);
            testP.replaceChildren(probeRange.cloneContents());
            if (sandbox.scrollHeight <= safeH) {
              fit = mid;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }

          // Prefer breaking after CJK/Latin punctuation if close, and avoid stranding closing punctuation on next page
          const slice = fullText.slice(0, fit);
          const punct = Math.max(
            slice.lastIndexOf("。"),
            slice.lastIndexOf("！"),
            slice.lastIndexOf("？"),
            slice.lastIndexOf("；"),
            slice.lastIndexOf("，"),
            slice.lastIndexOf("、"),
            slice.lastIndexOf(". ")
          );
          let cut = punct > fit * 0.55 ? punct + 1 : fit;
          while (cut > 1 && /[，。、；：！？）」』】》〉〕”’.,;:!?)]/.test(fullText[cut] || "")) {
            cut--;
          }
          cut = Math.max(1, cut);
          const cutPos = resolvePos(cut);
          if (cutPos) {
            const cutRange = document.createRange();
            cutRange.setStart(node, 0);
            cutRange.setEnd(cutPos.node, cutPos.offset);
            testP.replaceChildren(cutRange.extractContents());
          }
          if ((testP.textContent || "").trim().length > 0) {
            flushPage();
          } else {
            sandbox.innerHTML = "";
          }

          // Remove empty inline wrappers & leading whitespace before continuing with the remainder
          node.querySelectorAll("a, strong, em, span, code, s, del").forEach((el) => {
            if (!(el.textContent || "").length && !el.querySelector("img, br")) el.remove();
          });
          const remWalker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
          const firstRem = remWalker.nextNode() as Text | null;
          if (firstRem && firstRem.nodeValue) {
            firstRem.nodeValue = firstRem.nodeValue.replace(/^\s+/, "");
          }
          if ((node.textContent || "").trim().length > 0) {
            node.classList.add("no-indent");
            queue[i] = node;
          } else {
            i++;
          }
        } else {
          i++;
        }
      } else {
        // Non-splittable tall block (e.g., code/image): place gracefully on its own page
        if (node instanceof HTMLElement && node.classList.contains("book-figure")) {
          node.classList.add("book-figure-solo");
        }
        sandbox.appendChild(node);
        flushPage();
        i++;
      }
    }

    if (sandbox.childNodes.length > 0) {
      if (sandbox.lastElementChild?.tagName === "HR") {
        sandbox.removeChild(sandbox.lastElementChild);
      }
      flushPage();
    }

    this.measureBox.innerHTML = "";
    return chunks.length ? chunks : [{ html: "<p class='no-indent'>暂无内容。</p>", offset: 0 }];
  }

  private wrapBookPage(headLeft: string, headRight: string, bodyHtml: string, folio: number, footRight: string): string {
    return `
      <div class="page-sheet">
        <div class="page-running-head">
          <span>${escapeHtml(headLeft)}</span>
          <span>${escapeHtml(headRight)}</span>
        </div>
        <div class="page-body">${bodyHtml}</div>
        <div class="page-folio">
          <span>P.${String(folio).padStart(2, "0")}</span>
          <span>${escapeHtml(footRight)}</span>
        </div>
      </div>
    `;
  }

  private renderCoverHtml(): string {
    const count = this.posts.length;
    return `
      <div class="page-cover" data-book-open-cover>
        <div class="cover-head">
          <span class="cover-edition">ARCHIVAL EDITION · VOL.01</span>
          <span class="cover-seal-lg" aria-hidden="true">记</span>
        </div>
        <div class="cover-middle">
          <h2 class="cover-title">随想录</h2>
          <p class="cover-sub">CHENHUI — Everyday Essays &amp; Memories</p>
          <div class="cover-rule"></div>
          <p class="cover-motto">人无法同时拥有青春和对青春的感受。</p>
        </div>
        <div class="cover-bottom">
          <div class="cover-author">CHENHUI · ${count} 篇收录</div>
          <button type="button" class="cover-open-cta">
            <span>翻开此书</span>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
              <path d="M3 8h10M9 4l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>
    `;
  }

  private renderFrontispieceHtml(): string {
    return `
      <div class="page-sheet">
        <div class="page-running-head">
          <span>FRONTISPIECE</span>
          <span>扉页</span>
        </div>
        <div class="frontispiece">
          <div class="front-art-wrap" aria-hidden="true">
            <svg viewBox="0 0 240 210" width="210" height="190">
              <g>
                <!-- Minimalist northern plain horizon, sun & bicycle silhouette -->
                <circle cx="156" cy="58" r="24" fill="var(--accent)" opacity="0.18"/>
                <circle cx="156" cy="58" r="14" fill="var(--accent)" opacity="0.82"/>
                <path d="M18 148 Q75 132 126 144 T224 140" fill="none" stroke="var(--ink)" stroke-width="1.2" opacity="0.45"/>
                <path d="M26 158 L214 158" stroke="var(--ink)" stroke-width="0.9" stroke-dasharray="3 5" opacity="0.35"/>
                <!-- Minimalist bicycle -->
                <g stroke="var(--ink)" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round" transform="translate(66, 94)">
                  <circle cx="22" cy="48" r="17"/>
                  <circle cx="86" cy="48" r="17"/>
                  <path d="M22 48 L48 48 L68 22 L38 22 Z"/>
                  <path d="M68 22 L86 48"/>
                  <path d="M38 22 L34 14 M28 14 L42 14"/>
                  <path d="M68 22 L73 12 L82 12"/>
                </g>
                <!-- Distant village rooftop lines -->
                <path d="M158 134 L172 122 L186 134 M162 134 L162 146 M182 134 L182 146" fill="none" stroke="var(--ink)" stroke-width="1.2" opacity="0.55"/>
                <rect x="192" y="24" width="22" height="22" rx="2" fill="none" stroke="var(--accent)" stroke-width="1.2"/>
                <text x="203" y="39" text-anchor="middle" fill="var(--accent)" font-size="11" font-family="'LXGW 975 Yuan SC', 'Yuanti SC', 'Songti SC', serif">序</text>
              </g>
            </svg>
          </div>
          <div>
            <h2 class="front-title">随想录</h2>
            <div class="front-en">CHENHUI · Personal Monograph</div>
            <blockquote class="front-quote">
              「人无法同时拥有青春和对青春的感受」
            </blockquote>
          </div>
          <div class="front-colophon">
            <div>2026.05.01</div>
            <div>收录文章 ${this.posts.length} 篇 · 共计 ${this.totalChars.toLocaleString()} 字 · 著 / CHENHUI</div>
          </div>
        </div>
        <div class="page-folio">
          <span>P.01</span>
          <span>CHENHUI</span>
        </div>
      </div>
    `;
  }

  private renderTocHtml(chaptersEnd: number): string {
    const itemsHtml = this.posts
      .map((post, idx) => {
        const startPage = this.chapterStartPage[idx] ?? 3;
        const nextStart = this.chapterStartPage[idx + 1] ?? chaptersEnd;
        const pageSpan = Math.max(1, nextStart - startPage);
        return `
          <li>
            <button type="button" class="toc-entry" data-goto-page="${startPage}">
              <div class="toc-row">
                <span class="toc-ch-num">${String(idx + 1).padStart(2, "0")}</span>
                <span class="toc-ch-name">${escapeHtml(post.title)}</span>
                <span class="toc-dots" aria-hidden="true"></span>
                <span class="toc-pg-num">P.${String(startPage).padStart(2, "0")}</span>
              </div>
              <div class="toc-meta-row">
                <span>${escapeHtml(post.published)}</span>
                <span>·</span>
                <span>${escapeHtml(post.category)}</span>
                <span>·</span>
                <span>共 ${pageSpan} 页</span>
              </div>
            </button>
          </li>
        `;
      })
      .join("");

    const appendixRow =
      this.appendixPageIdx > 0
        ? `
          <li>
            <button type="button" class="toc-entry" data-goto-page="${this.appendixPageIdx}">
              <div class="toc-row">
                <span class="toc-ch-num">附</span>
                <span class="toc-ch-name">附录 · 碎碎念与评论</span>
                <span class="toc-dots" aria-hidden="true"></span>
                <span class="toc-pg-num">P.${String(this.appendixPageIdx).padStart(2, "0")}</span>
              </div>
              <div class="toc-desc">几条日常随记和评论区</div>
            </button>
          </li>
        `
        : "";

    return `
      <div class="page-sheet">
        <div class="page-running-head">
          <span>CONTENTS</span>
          <span>目录</span>
        </div>
        <div class="page-body" style="overflow-y:auto">
          <div class="toc-header">
            <span class="lbl toc-eyebrow">INDEX OF CHAPTERS</span>
            <h2 class="toc-title">目 录</h2>
          </div>
          <ul class="toc-list">
            ${itemsHtml}
            ${appendixRow}
          </ul>
        </div>
        <div class="page-folio">
          <span>P.02</span>
          <span>点击章节直达 →</span>
        </div>
      </div>
    `;
  }

  private renderAppendixHtml(folio: number): string {
    const snippets = this.murmurs
      .slice(0, 3)
      .map((m) => {
        const imgs = m.images || [];
        const gallery =
          imgs.length > 0
            ? `<div class="appendix-images" data-count="${Math.min(imgs.length, 3)}">${imgs
                .slice(0, 3)
                .map(
                  (img) =>
                    `<img src="${escapeHtml(img.src)}" alt="${escapeHtml(img.alt || "碎碎念附图")}" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
                )
                .join("")}</div>`
            : "";
        return `
        <div class="appendix-item">
          <time>${escapeHtml(m.date)}</time>
          <p>${escapeHtml(m.excerpt)}</p>
          ${gallery}
        </div>
      `;
      })
      .join("");

    return this.wrapBookPage(
      "APPENDIX · 附录",
      "MURMURS",
      `
        <div style="display:flex;flex-direction:column;height:100%;justify-content:flex-start;gap:14px">
          <div>
            <span class="chapter-badge">APPENDIX · 附录</span>
            <h2 style="margin:0 0 12px;font-size:22px">碎碎念</h2>
            <div class="appendix-murmurs">${snippets || "<p class='no-indent'>暂无内容。</p>"}</div>
          </div>
        </div>
      `,
      folio,
      "附录"
    );
  }

  private renderColophonHtml(folio: number, postCount: number, totalWords: number): string {
    return this.wrapBookPage(
      "COLOPHON",
      "终页",
      `
        <div class="colophon-page">
          <div class="colophon-top">
            <span class="colophon-kicker">FIN · 卷终</span>
            <h2 class="colophon-title">后记与版权</h2>
            <hr class="colophon-rule" />
            <p class="colophon-note no-indent">感谢你读到这里。<br />这一卷暂且写到此处，待下一篇故事落笔。</p>
          </div>

          <dl class="colophon-meta">
            <div><dt>书名</dt><dd>随想录 · VOL.01</dd></div>
            <div><dt>作者</dt><dd>CHENHUI</dd></div>
            <div><dt>收录</dt><dd>${postCount} 篇随笔 · ${totalWords.toLocaleString("zh-CN")} 字</dd></div>
            <div><dt>网址</dt><dd>life.xuchenhui.cc</dd></div>
            <div><dt>许可</dt><dd>CC BY-NC-SA 4.0</dd></div>
          </dl>

          <div class="colophon-actions">
            <button type="button" class="end-btn" data-goto-page="2">返回目录 ↺</button>
            <button type="button" class="end-btn colophon-btn-quiet" data-goto-page="0">合上书册</button>
          </div>
        </div>
      `,
      folio,
      "终页"
    );
  }

  private renderCommentsPageHtml(post: PostMeta | undefined, folio: number): string {
    const slug = post?.slug || "";
    const title = post?.title || "随想录";
    return `
      <div class="page-sheet page-comments">
        <div class="page-running-head">
          <span>COMMENTS</span>
          <span>评论</span>
        </div>
        <div class="book-guestbook-head">
          <div>
            <span class="chapter-badge">COMMENTS · 评论</span>
            <h2 class="guestbook-title">《${escapeHtml(title)}》</h2>
          </div>
          <button type="button" class="end-btn" data-goto-page="2">返回目录 ↺</button>
        </div>
        <div class="book-end-card">
          <div id="book-waline-mount" class="book-waline-wrap" data-slug="${escapeHtml(slug)}">
            <div class="waline-loading-note">评论加载中…</div>
          </div>
        </div>
        <div class="page-folio">
          <span>P.${String(folio).padStart(2, "0")}</span>
          <span>终页</span>
        </div>
      </div>
    `;
  }

  private totalSpreads(): number {
    if (this.isMobile) return this.pages.length;
    return 1 + Math.ceil(Math.max(0, this.pages.length - 1) / 2);
  }

  private getSpreadPages(spread: number): BookSpread {
    if (this.isMobile) {
      return { left: null, right: this.pages[spread] || null };
    }
    if (spread === 0) {
      return { left: null, right: this.pages[0] || null };
    }
    const leftIdx = spread * 2 - 1;
    const rightIdx = spread * 2;
    return {
      left: this.pages[leftIdx] || null,
      right: this.pages[rightIdx] || null,
    };
  }

  private pageIndexToSpread(pageIdx: number): number {
    if (this.isMobile) return Math.max(0, Math.min(this.pages.length - 1, pageIdx));
    if (pageIdx <= 0) return 0;
    return Math.ceil(pageIdx / 2);
  }

  private clearPreparedCover(): void {
    if (this.prepareRaf) cancelAnimationFrame(this.prepareRaf);
    this.prepareRaf = 0;
    if (!this.preparedCover) return;
    this.preparedCover.leaf?.remove();
    this.preparedCover.curl?.root.remove();
    this.preparedCover = null;
    for (const node of this.preparedUnderlayNodes) node.parentNode?.removeChild(node);
    this.preparedUnderlayNodes = [];
    this.rightSlot.querySelector(".page-cover + .page-sheet")?.remove();
  }

  // Only prepare the first spread. Split the reverse and the underlying
  // sheet across two frames so they don't compete with the opening animation.
  private prepareCover(): void {
    const next = this.getSpreadPages(1);
    const leaf = this.isMobile ? null : this.createFlipLeaf("", next.left!.html, 0, true);
    const curl = this.isMobile ? this.createCurlRig("", PAPER_BACK, false, false, true) : null;
    if (leaf) {
      leaf.classList.add("is-prepared");
    }
    if (curl) {
      this.updateCurlRig(curl, 0);
      curl.root.style.visibility = "hidden";
    }
    this.preparedCover = { leaf, curl };
    this.prepareRaf = requestAnimationFrame(() => this.prepareUnderlay());
  }

  private prepareUnderlay(): void {
    this.prepareRaf = 0;
    const page = this.getSpreadPages(1).right!;
    const cover = this.rightSlot.firstElementChild!;
    const anchor = cover.nextSibling;
    cover.insertAdjacentHTML("afterend", page.html);
    const inserted: ChildNode[] = [];
    for (let node = cover.nextSibling; node && node !== anchor; node = node.nextSibling) inserted.push(node);
    this.preparedUnderlayNodes = inserted;
    cover.nextElementSibling?.setAttribute("inert", "");
  }

  private startCover() {
    this.renderedKey = "";
    // Early input takes ownership of any work the scheduled frames haven't done.
    if (!this.preparedCover) {
      cancelAnimationFrame(this.prepareRaf);
      this.prepareCover();
    }
    if (this.prepareRaf) {
      cancelAnimationFrame(this.prepareRaf);
      this.prepareUnderlay();
    }
    const prepared = this.preparedCover!;
    this.preparedCover = null;
    this.preparedUnderlayNodes = [];
    const { leaf, curl } = prepared;
    const front = curl?.frontClip ?? leaf!.querySelector(".flip-face-front")!;
    front.prepend(this.rightSlot.firstElementChild!);
    if (leaf) leaf.classList.remove("is-prepared");
    if (curl) curl.root.style.visibility = "";
    return prepared;
  }

  private bookmarkSpread(): number | null {
    const mark = this.bookmark;
    if (!mark) return null;
    const chapter = this.posts.findIndex((post) => post.slug === mark.slug);
    let index = this.chapterStartPage[chapter];
    if (index == null) return null;
    while (this.pages[index + 1]?.chapterIdx === chapter && this.pages[index + 1].offset! <= mark.offset) index++;
    return this.pageIndexToSpread(index);
  }

  private rememberSpread(left: BookPage | null, right: BookPage | null): void {
    const page = left?.kind === "chapter" ? left : right;
    // Keep the original anchor when a wider spread also includes earlier text.
    if (!page?.slug || page.offset == null || this.savedSpread === this.spreadIndex) return;
    this.saveBookmark(page.slug, page.offset);
  }

  private saveBookmark(slug: string, offset: number): void {
    this.savedSpread = this.spreadIndex;
    if (this.bookmark?.slug === slug && this.bookmark.offset === offset) return;
    this.bookmark = { slug, offset };
    try {
      localStorage.setItem(BOOKMARK_KEY, JSON.stringify(this.bookmark));
    } catch {
      // Keep the in-memory bookmark if storage is blocked or full.
    }
  }

  private renderCurrentSpread(landedCover = false, landedCurl?: NonNullable<BookEngine["dragCurl"]>): void {
    this.interruptedSpread = false;
    const { left, right } = this.getSpreadPages(this.spreadIndex);
    const renderKey = `${this.spreadIndex}/${this.pagesGen}/${this.isMobile ? "m" : "d"}`;
    if (!landedCover && !landedCurl && this.renderedKey === renderKey) {
      // The slots already hold this exact spread; keep laid-out pages, bound
      // controls and rolling digits intact. Only the cover prepass is re-armed
      // after the close path cleared its temporary sheets.
      this.rightSlot.classList.remove("is-hover-left", "is-hover-right");
      if (!this.reducedMotion && this.spreadIndex === 0 && !this.preparedCover && !this.prepareRaf) {
        this.prepareRaf = requestAnimationFrame(() => {
          this.prepareRaf = requestAnimationFrame(() => this.prepareCover());
        });
      }
      return;
    }
    this.clearPreparedCover();
    if (!this.isTurning && !this.dragCurl && !this.dragLeaf) {
      this.shell.querySelectorAll(".curl-stage, .flip-leaf").forEach((el) => el.remove());
    }
    const isClosed = !this.isMobile && this.spreadIndex === 0;
    this.shell.classList.toggle("is-closed", isClosed);

    const canPrev = this.spreadIndex > 0;
    const canNext = this.spreadIndex < this.totalSpreads() - 1;

    const leftPeel = `<div class="corner-peel corner-peel-left ${canPrev ? "enabled" : ""}" aria-hidden="true"></div>`;
    const rightPeel = `<div class="corner-peel corner-peel-right ${canNext && !isClosed ? "enabled" : ""}" aria-hidden="true"></div>`;
    if (landedCover) {
      this.rightSlot.firstElementChild?.removeAttribute("inert");
      // The actual first pages are already in place. Keep their laid-out text and SVG.
      this.leftSlot.querySelector(".corner-peel-left")?.classList.add("enabled");
      if (this.isMobile) this.rightSlot.insertAdjacentHTML("beforeend", leftPeel);
      this.rightSlot.querySelector(".corner-peel-right")?.classList.add("enabled");
    } else if (landedCurl) {
      // The underlay is already in place. Only transfer the lifted sheet.
      if (this.isMobile) {
        if (landedCurl.reversePlay) this.rightSlot.replaceChildren(landedCurl.frontClip.firstElementChild!);
      } else {
        const slot = landedCurl.mirror ? this.rightSlot : this.leftSlot;
        slot.replaceChildren(landedCurl.backContentHost.firstElementChild!);
        this.leftSlot.insertAdjacentHTML("beforeend", leftPeel);
      }
      this.rightSlot.insertAdjacentHTML("beforeend", (this.isMobile && canPrev ? leftPeel : "") + rightPeel);
    } else {
      this.leftSlot.innerHTML = (left?.html || "") + leftPeel;
      this.rightSlot.innerHTML = (right?.html || "") + (this.isMobile && canPrev ? leftPeel : "") + rightPeel;
    }
    if (!this.reducedMotion && this.spreadIndex === 0) {
      this.prepareRaf = requestAnimationFrame(() => {
        this.prepareRaf = requestAnimationFrame(() => this.prepareCover());
      });
    }
    this.rightSlot.classList.remove("is-hover-left", "is-hover-right");

    this.prevBtn.disabled = !canPrev;
    this.nextBtn.disabled = !canNext;
    const mPrev = this.modal.querySelector<HTMLButtonElement>("[data-mobile-prev]");
    const mNext = this.modal.querySelector<HTMLButtonElement>("[data-mobile-next]");
    if (mPrev) mPrev.disabled = !canPrev;
    if (mNext) mNext.disabled = !canNext;

    // Update page counter & progress bar
    const total = this.totalSpreads();
    const pct = total > 1 ? this.spreadIndex / (total - 1) : 1;
    this.progressFill.style.transform = `scaleX(${pct.toFixed(3)})`;

    if (this.spreadIndex === 0) {
      setRollingText(this.pageIndicator, `封面 · 共 ${this.pages.length - 1} 页`, { immediate: true });
    } else if (this.isMobile) {
      setRollingText(
        this.pageIndicator,
        `全书 ${String(this.spreadIndex).padStart(2, "0")} / ${String(this.pages.length - 1).padStart(2, "0")}`
      );
    } else {
      const lFolio = left?.folio ?? 0;
      const rFolio = right?.folio ?? lFolio;
      setRollingText(
        this.pageIndicator,
        `全书 ${String(lFolio).padStart(2, "0")}–${String(rFolio).padStart(2, "0")} / ${String(this.pages.length - 1).padStart(2, "0")}`
      );
    }

    // Dynamic stacked paper fore-edge thickness (GPU scaleX, zero layout)
    const leftThickness = Math.round(3 + pct * 9);
    const rightThickness = Math.round(3 + (1 - pct) * 9);
    this.leftEdge.style.transform = `scaleX(${(leftThickness / 12).toFixed(3)})`;
    this.rightEdge.style.transform = `scaleX(${(rightThickness / 12).toFixed(3)})`;

    this.rememberSpread(left, right);

    // Track active slug for share button
    this.activeSlug = right?.slug || left?.slug || this.posts[0]?.slug || "";

    const tabs = this.modal.querySelectorAll<HTMLButtonElement>("[data-book-jump]");
    tabs.forEach((btn) => {
      const target = btn.dataset.bookJump;
      const active =
        (target === "cover" && this.spreadIndex === 0) ||
        (target === "toc" && (this.isMobile ? this.spreadIndex === 1 || this.spreadIndex === 2 : this.spreadIndex === 1)) ||
        (target === "read" && this.spreadIndex >= (this.isMobile ? 3 : 2));
      if (target === "read") btn.textContent = !active && this.savedSpread !== null ? "续读" : "正文";
      btn.classList.toggle("active", active);
      if (active) btn.setAttribute("aria-current", "location");
      else btn.removeAttribute("aria-current");
    });

    if (this.shell.classList.contains("ink-pending") &&
        (left?.kind === "frontispiece" || right?.kind === "frontispiece")) {
      if (this.reducedMotion) {
        this.shell.classList.remove("ink-pending", "ink-revealing");
      } else {
        // 32 alpha masks baked from the four original ink blots and their
        // displacement filter. Only apply the mask once the cover has landed.
        this.shell.classList.add("ink-revealing");
        const art = this.shell.querySelector<HTMLElement>(".front-art-wrap")!;
        const reveal = art.animate(
          [{ maskPosition: "0% 0%" }, { maskPosition: "0% 100%" }],
          { duration: 682, easing: "steps(31)", fill: "forwards" }
        );
        const finish = () => {
          this.shell.classList.remove("ink-pending", "ink-revealing");
          reveal.oncancel = null;
          reveal.cancel();
        };
        reveal.onfinish = reveal.oncancel = finish;
      }
    }

    // Re-bind inside-page interactive buttons (TOC jumps, Cover open)
    this.bindDynamicPageButtons();

    this.renderedKey = renderKey;
  }

  private bindDynamicPageButtons(): void {
    this.modal.querySelector("[data-book-open-cover]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.goToSpread(1);
    });

    this.modal.querySelectorAll<HTMLElement>("[data-goto-page]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pageIdx = Number(btn.dataset.gotoPage || "0");
        this.goToSpread(this.pageIndexToSpread(pageIdx));
      });
    });

    this.modal.querySelector<HTMLButtonElement>("[data-load-book-waline]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      const btn = e.currentTarget as HTMLButtonElement;
      const slug = btn.dataset.slug || "";
      void this.mountWalineInBook(slug);
    });

    // Click or activate any inline blog photo to open the full-resolution lightbox.
    this.modal.querySelectorAll<HTMLImageElement>(".page-body img").forEach((img) => {
      if (img.dataset.lbBound === "1") return;
      img.dataset.lbBound = "1";
      img.setAttribute("tabindex", "0");
      img.setAttribute("role", "button");
      const alt = img.alt?.trim();
      img.setAttribute("aria-label", alt ? `查看大图：${alt}` : "查看大图");
      const open = (e: Event) => {
        e.stopPropagation();
        const caption =
          img.closest(".book-figure")?.querySelector("figcaption")?.textContent?.trim() ||
          img.alt?.trim() ||
          "";
        this.openPhotoLightbox(img.currentSrc || img.src, caption);
      };
      img.addEventListener("click", open);
      img.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          open(e);
        }
      });
    });
  }

  /** Classify image by real pixel size & aspect ratio for tailored printed book framing */
  private applyImageAdaptiveSizing(
    figure: HTMLElement | null,
    img: HTMLImageElement,
    meta: { w: number; h: number; ratio: number },
    isGrid: boolean
  ): void {
    img.setAttribute("width", String(meta.w));
    img.setAttribute("height", String(meta.h));
    if (!isGrid) {
      img.style.aspectRatio = `${meta.w} / ${meta.h}`;
    }
    if (!figure) return;

    if (isGrid) {
      if (meta.ratio < 0.88) figure.classList.add("is-portrait-grid");
      return;
    }

    figure.classList.remove("is-landscape", "is-portrait", "is-panorama", "is-square", "is-compact");
    if (meta.w <= 260 && meta.h <= 260) {
      figure.classList.add("is-compact");
      img.style.maxWidth = `${meta.w}px`;
    } else if (meta.ratio >= 2.05) {
      figure.classList.add("is-panorama");
    } else if (meta.ratio >= 1.28) {
      figure.classList.add("is-landscape");
    } else if (meta.ratio < 0.85) {
      figure.classList.add("is-portrait");
    } else {
      figure.classList.add("is-square");
    }
  }

  /** Preload external Markdown images with bounded concurrency & timeout to detect true pixel size & aspect ratio */
  private preloadUnknownImages(): void {
    const queue: string[] = [];
    for (const post of this.posts) {
      post.content.querySelectorAll<HTMLImageElement>("img").forEach((img) => {
        const src = img.getAttribute("src") || "";
        if (!src) return;
        const fig = img.closest<HTMLElement>(".book-figure");
        const isGrid = Boolean(fig?.classList.contains("book-figure-grid"));
        const cached = this.imageMetaCache.get(src);
        if (cached) {
          this.applyImageAdaptiveSizing(fig, img, cached, isGrid);
          return;
        }
        if (this.preloadedImageSrcs.has(src)) return;
        this.preloadedImageSrcs.add(src);
        queue.push(src);
      });
    }
    if (queue.length === 0) return;

    let remaining = queue.length;
    let active = 0;
    let updatedAny = false;
    const MAX_CONCURRENT = 4;

    const pump = () => {
      while (active < MAX_CONCURRENT && queue.length > 0) {
        const src = queue.shift()!;
        active++;
        const probe = new Image();
        if (/^https?:\/\//i.test(src)) {
          probe.referrerPolicy = "no-referrer";
        }
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          probe.onload = null;
          probe.onerror = null;
          if (ok && probe.naturalWidth > 0 && probe.naturalHeight > 0) {
            this.imageMetaCache.set(src, {
              w: probe.naturalWidth,
              h: probe.naturalHeight,
              ratio: probe.naturalWidth / probe.naturalHeight,
            });
            updatedAny = true;
          }
          active = Math.max(0, active - 1);
          remaining--;
          if (remaining === 0 && updatedAny) {
            if (!this.modal.classList.contains("is-open")) return;
            const run = () => {
              if (!this.modal.classList.contains("is-open")) return;
              if (this.isTurning || this.dragDir !== 0 || this.dragActive) {
                this.imageRebuildTimer = window.setTimeout(run, 120);
                return;
              }
              void this.rebuild(true);
            };
            window.clearTimeout(this.imageRebuildTimer);
            this.imageRebuildTimer = window.setTimeout(run, 60);
          } else {
            pump();
          }
        };
        const timeoutId = window.setTimeout(() => finish(false), 4000);
        probe.onload = () => finish(true);
        probe.onerror = () => finish(false);
        probe.src = src;
      }
    };
    pump();
  }

  private openPhotoLightbox(src: string, caption: string): void {
    if (!src) return;
    this.closeLightbox?.();
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = document.createElement("div");
    box.className = "book-lightbox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.innerHTML = `
      <figure class="book-lightbox-frame">
        <img src="${escapeHtml(src)}" alt="${escapeHtml(caption)}" referrerpolicy="no-referrer" />
        ${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ""}
      </figure>
      <button type="button" class="book-lightbox-close box lbl" aria-label="关闭大图">CLOSE / 关闭</button>
    `;
    const close = () => {
      box.remove();
      if (this.closeLightbox === close) this.closeLightbox = null;
      window.removeEventListener("keydown", onKey, true);
      this.modal.inert = false;
      if (previousFocus?.isConnected && previousFocus.getClientRects().length > 0) {
        previousFocus.focus({ preventScroll: true });
      } else {
        const fallback = this.modal.querySelector<HTMLElement>("[data-close-modal]");
        fallback?.focus({ preventScroll: true });
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Tab") {
        const focusables = Array.from(box.querySelectorAll<HTMLElement>("button:not([disabled])")).filter(
          (el) => el.getClientRects().length > 0
        );
        if (focusables.length) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement;
          if (!box.contains(active)) {
            ev.preventDefault();
            first.focus();
          } else if (ev.shiftKey && active === first) {
            ev.preventDefault();
            last.focus();
          } else if (!ev.shiftKey && active === last) {
            ev.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        close();
      } else if (
        ev.key === "ArrowLeft" ||
        ev.key === "ArrowRight" ||
        ev.key === "PageUp" ||
        ev.key === "PageDown" ||
        ev.key === " "
      ) {
        // The book behind the lightbox must not turn pages while previewing a photo.
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    };
    box.addEventListener("click", close);
    box.querySelector(".book-lightbox-frame")?.addEventListener("click", (e) => e.stopPropagation());
    box.querySelector(".book-lightbox-close")?.addEventListener("click", close);
    window.addEventListener("keydown", onKey, true);
    document.body.appendChild(box);
    this.modal.inert = true;
    this.closeLightbox = close;
    box.querySelector<HTMLElement>(".book-lightbox-close")?.focus({ preventScroll: true });
    this.sound.clipClick();
  }

  private async mountWalineInBook(slug: string): Promise<void> {
    const mount = this.modal.querySelector<HTMLElement>("#book-waline-mount");
    if (!mount || !this.walineServerUrl) {
      if (mount) mount.innerHTML = `<div class="waline-loading-note">评论区暂未开启。</div>`;
      return;
    }
    if (mount.dataset.loaded === "true" || mount.dataset.loading === "true") return;

    mount.dataset.loading = "true";
    mount.innerHTML = `<div class="waline-loading-note">评论加载中…</div>`;
    try {
      const mod = await loadWaline();
      if (!mount.isConnected) return;
      mount.innerHTML = "";
      mod.init({
        el: "#book-waline-mount",
        serverURL: this.walineServerUrl,
        path: "/" + slug,
        lang: "zh-CN",
        reaction: BookEngine.EDITORIAL_REACTIONS,
        pageview: true,
        dark: "html.dark",
        requiredMeta: ["nick", "mail"],
        locale: {
          reactionTitle: "读完感觉如何",
          reaction0: "喜欢",
          reaction1: "共鸣",
          reaction2: "好文",
          reaction3: "暖心",
          reaction4: "不错",
          placeholder: "说点什么…",
          nick: "称呼",
          mail: "邮箱",
          link: "站点",
          submit: "发送",
          sofa: "还没有评论。",
        },
      });
      mount.dataset.loaded = "true";
      delete mount.dataset.loading;
    } catch {
      delete mount.dataset.loading;
      mount.innerHTML = `
        <div class="waline-loading-note">
          <p style="margin:0 0 10px;color:var(--accent)">评论加载失败，请稍后再试。</p>
          <button type="button" class="end-btn accent" data-load-book-waline data-slug="${escapeHtml(slug)}">重试</button>
        </div>
      `;
      this.bindDynamicPageButtons();
    }
  }

  /** Jump directly to a post chapter by its Astro slug (used by Search & /posts/* deep links) */
  public openChapterBySlug(slug: string): void {
    if (this.rebuilding) {
      this.pendingSlug = slug;
      return;
    }
    this.pendingSlug = null;
    this.cancelActiveTurn();
    const idx = this.posts.findIndex((p) => p.slug === slug);
    const pageIdx = idx >= 0 ? (this.chapterStartPage[idx] ?? 3) : 2;
    this.spreadIndex = this.pageIndexToSpread(pageIdx);
    if (idx >= 0) this.saveBookmark(slug, 0);
    this.renderCurrentSpread();
  }

  /** Jump to any spread with smooth 3D page flip animation */
  public goToSpread(targetSpread: number): void {
    const clamped = Math.max(0, Math.min(this.totalSpreads() - 1, targetSpread));
    if (clamped === this.spreadIndex || this.rebuilding || this.isTurning || this.dragDir !== 0) return;

    if (this.reducedMotion) {
      this.spreadIndex = clamped;
      this.renderCurrentSpread();
      return;
    }

    const dir: 1 | -1 = clamped > this.spreadIndex ? 1 : -1;
    if (this.spreadIndex === 0 && clamped === 1) {
      const { leaf, curl } = this.startCover();
      this.animateFlip(0, 1, dir, 0, leaf ?? undefined, curl ?? undefined);
      return;
    }
    this.clearPreparedCover();
    this.animateFlip(this.spreadIndex, clamped, dir, 0);
  }

  public step(delta: 1 | -1, queue = true): void {
    // Accept one deliberate tap near landing. Never chain trackpad inertia,
    // held keys or a cancelled drag into another page turn.
    if (this.isTurning) {
      if (queue && this.landingAt && performance.now() >= this.landingAt - 220) {
        this.queuedStep = delta;
      }
      return;
    }
    this.goToSpread(this.spreadIndex + delta);
  }

  private finishTurn(): void {
    this.landingAt = 0;
    const next = this.queuedStep;
    this.queuedStep = null;
    if (next && this.modal.classList.contains("is-open")) this.step(next, false);
  }

  /** Smooth velvety S-curve: effortless lift -> natural glide -> feather-soft landing */
  private softPaperEase(t: number): number {
    const sine = 0.5 - 0.5 * Math.cos(Math.PI * t);
    const outCubic = 1 - Math.pow(1 - t, 3);
    return sine * 0.8 + outCubic * 0.2;
  }

  private createFlipLeaf(frontHtml: string, backHtml: string, startAngle: number, isHardcover = false): HTMLElement {
    const leaf = document.createElement("div");
    leaf.className = isHardcover ? "flip-leaf is-hardcover" : "flip-leaf";
    leaf.style.transform = `translate3d(0, 0, 0.5px) rotateY(${startAngle}deg)`;
    leaf.innerHTML = `
      <div class="flip-face flip-face-front">
        ${frontHtml}
        <div class="flip-curl-sheen"></div>
        <div class="flip-shade"></div>
      </div>
      <div class="flip-face flip-face-back">
        ${backHtml}
        <div class="flip-curl-sheen"></div>
        <div class="flip-shade"></div>
      </div>
    `;
    this.shell.appendChild(leaf);
    return leaf;
  }

  /** Apply spine-locked 3D turn pose, cylindrical paper light sweep, and expanding cast shadows */
  private leafLighting(leaf: HTMLElement) {
    const frontShade = leaf.querySelector<HTMLElement>(".flip-face-front .flip-shade");
    const backShade = leaf.querySelector<HTMLElement>(".flip-face-back .flip-shade");
    const frontSheen = leaf.querySelector<HTMLElement>(".flip-face-front .flip-curl-sheen");
    const backSheen = leaf.querySelector<HTMLElement>(".flip-face-back .flip-curl-sheen");
    return [frontShade, backShade, frontSheen, backSheen] as const;
  }

  private prepareLeafDrag(leaf: HTMLElement) {
    const { width } = this.measureShellBox();
    return { leaf, lighting: this.leafLighting(leaf), span: Math.max(180, width * 0.45) };
  }

  private applyLeafPose(
    leaf: HTMLElement,
    frontShade: HTMLElement | null,
    backShade: HTMLElement | null,
    frontSheen: HTMLElement | null,
    backSheen: HTMLElement | null,
    dir: 1 | -1,
    p: number,
    isHardcover: boolean
  ): void {
    const lift = Math.sin(p * Math.PI); // 0 -> 1 -> 0
    const softLift = Math.pow(lift, 0.88);

    if (this.isMobile) {
      // Flush single-page turn on mobile (zero vertical drift or tilt misalignment)
      const angle = dir === 1 ? -124 * p : -124 * (1 - p);
      const slideX = dir === 1 ? -p * 12 : -(1 - p) * 12;
      leaf.style.transform = `translate3d(${slideX.toFixed(2)}%, 0, 0.5px) rotateY(${angle.toFixed(2)}deg)`;
      const fadeOut = dir === 1 ? (p > 0.65 ? 1 - (p - 0.65) / 0.35 : 1) : (p < 0.35 ? p / 0.35 : 1);
      leaf.style.opacity = Math.max(0, Math.min(1, fadeOut)).toFixed(3);
      if (frontShade) frontShade.style.opacity = (softLift * 0.38).toFixed(3);
      if (frontSheen) {
        const crestFrac = 0.88 - p * 0.76;
        frontSheen.style.transform = `translate3d(${((crestFrac - 1) * 100 / 1.16).toFixed(2)}%, 0, 0)`;
        frontSheen.style.opacity = (softLift * 0.72).toFixed(3);
      }
      this.castRight.style.opacity = (softLift * 0.42).toFixed(3);
      this.castRight.style.transform = `scaleX(${(0.35 + softLift * 0.65).toFixed(3)})`;
      this.castLeft.style.opacity = "0";
      return;
    }

    // Desktop 2-page spread: mathematically spine-locked pure rotateY (zero step/gap at center crease)
    const angle = dir === 1 ? -180 * p : -180 * (1 - p);
    const flexFactor = isHardcover ? 0.35 : 1;
    leaf.style.transform = `translate3d(0, 0, 0.5px) rotateY(${angle.toFixed(2)}deg)`;

    // Cylindrical paper light crest sweeps smoothly across the turning leaf
    const phase = dir === 1 ? p : 1 - p; // 0 = resting right, 0.5 = vertical, 1 = resting left
    if (frontSheen) {
      const frontPhase = Math.min(1, phase * 2);
      const crestFrac = 0.88 - frontPhase * 0.76;
      frontSheen.style.transform = `translate3d(${((crestFrac - 1) * 100 / 1.16).toFixed(2)}%, 0, 0)`;
      frontSheen.style.opacity = (Math.sin(frontPhase * Math.PI) * 0.88 * flexFactor).toFixed(3);
    }
    if (backSheen) {
      const backPhase = Math.max(0, (phase - 0.5) * 2);
      const crestFrac = 0.12 + backPhase * 0.76;
      backSheen.style.transform = `translate3d(${((crestFrac - 1) * 100 / 1.16).toFixed(2)}%, 0, 0)`;
      backSheen.style.opacity = (Math.sin(backPhase * Math.PI) * 0.88 * flexFactor).toFixed(3);
    }

    // Smooth progressive paper shading as the page turns away from overhead light
    if (frontShade) {
      const s = phase < 0.5 ? Math.sin(phase * Math.PI) * 0.48 : 0.48;
      frontShade.style.opacity = s.toFixed(3);
    }
    if (backShade) {
      const s = phase > 0.5 ? Math.sin((1 - phase) * Math.PI) * 0.44 : 0.44;
      backShade.style.opacity = s.toFixed(3);
    }

    // Dynamic angle-coupled cast shadows fanning outward & tapering inward from the spine
    const rightArc = phase < 0.72 ? Math.sin(Math.min(1, phase / 0.72) * Math.PI) : 0;
    const leftArc = phase > 0.28 ? Math.sin(Math.min(1, (phase - 0.28) / 0.72) * Math.PI) : 0;
    this.castRight.style.opacity = (rightArc * 0.58).toFixed(3);
    this.castRight.style.transform = `scaleX(${(0.28 + rightArc * 0.72).toFixed(3)})`;
    this.castLeft.style.opacity = (leftArc * 0.54).toFixed(3);
    this.castLeft.style.transform = `scaleX(${(0.28 + leftArc * 0.72).toFixed(3)})`;
  }

  /** Create a diagonal corner-peel flexible paper curl rig over the book spread */
  private createCurlRig(
    frontHtml: string,
    backHtml: string,
    mirror: boolean,
    reversePlay = false,
    preparingCover = false
  ): NonNullable<BookEngine["dragCurl"]> {
    const { width: boxW, height: boxH } = this.measureShellBox();
    const pageW = this.isMobile ? boxW : boxW * 0.5;
    const pageH = boxH;
    const diagLen = Math.ceil(Math.hypot(pageW, pageH) + 80);

    const outgoing = this.isMobile ? null : (mirror ? this.leftSlot : this.rightSlot).firstElementChild;
    const reuseFront = outgoing?.matches(".page-sheet:not(.page-comments)");
    const root = document.createElement("div");
    root.className = mirror ? "curl-stage is-mirror" : "curl-stage";
    root.style.setProperty("--reach", `${diagLen}px`);
    root.style.setProperty("--page-width", `${pageW}px`);
    root.style.setProperty("--page-height", `${pageH}px`);

    if (this.isMobile) {
      root.innerHTML = `
        <div class="curl-half curl-under-shadow">
          <div class="curl-under-shadow-band" style="height:${diagLen}px"></div>
        </div>
        <div class="curl-half curl-front-clip">
          ${reuseFront ? "" : frontHtml}
          <div class="curl-front-sheen" style="height:${diagLen}px"></div>
        </div>
        <div class="curl-half curl-back-wrap">
          <div class="curl-flap-shadow" aria-hidden="true">
            <div class="curl-flap-shadow-side"></div>
            <div class="curl-flap-shadow-bot"></div>
          </div>
          <div class="curl-back-sheet">
            ${backHtml}
            <div class="curl-back-sheen" style="height:${diagLen}px"></div>
          </div>
        </div>
      `;
    } else {
      root.innerHTML = `
        <div class="curl-half curl-under-shadow">
          <div class="curl-under-shadow-band" style="height:${diagLen}px"></div>
        </div>
        <div class="curl-half curl-front-clip">
          <div class="curl-front-mask">
            <div class="curl-front-paper">
              ${reuseFront ? "" : frontHtml}
              <div class="curl-front-sheen" style="height:${diagLen}px"></div>
            </div>
          </div>
        </div>
        <div class="curl-half curl-back-wrap">
          <div class="curl-flap-shadow" aria-hidden="true">
            <div class="curl-flap-shadow-side"></div>
            <div class="curl-flap-shadow-bot"></div>
          </div>
          <div class="curl-back-sheet">
            <div class="curl-back-mask">
              <div class="curl-back-paper">
                ${backHtml}
                <div class="curl-back-sheen" style="height:${diagLen}px"></div>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    const frontClip = root.querySelector<HTMLElement>(".curl-front-clip")!;
    const backSheet = root.querySelector<HTMLElement>(".curl-back-sheet")!;
    const frontMask = root.querySelector<HTMLElement>(".curl-front-mask");
    const frontPaper = root.querySelector<HTMLElement>(".curl-front-paper");
    const backMask = root.querySelector<HTMLElement>(".curl-back-mask");
    const backPaper = root.querySelector<HTMLElement>(".curl-back-paper");
    const desktopFold =
      frontMask && frontPaper && backMask && backPaper
        ? { frontMask, frontPaper, backMask, backPaper }
        : null;
    if (outgoing && reuseFront) (frontPaper ?? frontClip).prepend(outgoing);
    let fold = null;
    if (this.isMobile) {
      // Both faces lie on the same side of the fold in screen space. Rotate
      // one rectangular clip and undo its transform on the paper inside it.
      const mask = document.createElement("div");
      const paper = document.createElement("div");
      mask.className = "curl-mask";
      paper.className = "curl-paper";
      mask.style.setProperty("--reach", diagLen + "px");
      mask.style.setProperty("--page-width", pageW + "px");
      mask.style.setProperty("--page-height", pageH + "px");
      paper.append(frontClip, root.querySelector(".curl-back-wrap")!);
      mask.appendChild(paper);
      root.appendChild(mask);
      fold = { mask, paper };

      // The cover stays clickable during preparation; only move a page
      // into the mirrored ink layer when it is already leaving the slot.
      const source = reversePlay ? frontClip.firstElementChild! : this.rightSlot.firstElementChild!;
      const ink = reversePlay || preparingCover ? source.cloneNode(true) : source;
      root.querySelector(".curl-paper-bleed")!.appendChild(ink);
    }
    this.shell.appendChild(root);

    return {
      root,
      fold,
      desktopFold,
      frontClip,
      frontSheen: root.querySelector<HTMLElement>(".curl-front-sheen")!,
      underShadow: root.querySelector<HTMLElement>(".curl-under-shadow-band")!,
      flapShadow: root.querySelector<HTMLElement>(".curl-flap-shadow")!,
      flapShadowSide: root.querySelector<HTMLElement>(".curl-flap-shadow-side")!,
      flapShadowBot: root.querySelector<HTMLElement>(".curl-flap-shadow-bot")!,
      backSheet,
      backContentHost: backPaper ?? backSheet,
      backSheen: root.querySelector<HTMLElement>(".curl-back-sheen")!,
      mirror,
      reversePlay,
      pageW,
      pageH,
    };
  }

  /**
   * Compute exact analytical perpendicular-bisector paper fold geometry:
   * - Grabs bottom outer corner and curls diagonally across the spread without ever tearing the spine.
   * - 100% GPU compositor dual-mask transforms (zero per-frame clip-path polygon rasterization).
   */
  private updateCurlRig(
    rig: NonNullable<BookEngine["dragCurl"]>,
    progress: number,
    verticalBias = 0
  ): void {
    const W = rig.pageW;
    const H = rig.pageH;
    const s = Math.max(0, Math.min(1, progress));

    if (s <= 0.001 || (rig.fold && s >= 0.999)) {
      if (rig.fold) {
        // At the end the folded face has travelled past the single-page viewport.
        rig.fold.mask.style.transform = s < 0.5 ? "none" : "translateX(-100%)";
        rig.fold.paper.style.transform = "none";
      } else if (rig.desktopFold) {
        rig.desktopFold.frontMask.style.transform = "none";
        rig.desktopFold.frontPaper.style.transform = "none";
        rig.desktopFold.backMask.style.transform = "none";
        rig.desktopFold.backPaper.style.transform = "none";
      } else {
        rig.frontClip.style.clipPath = "none";
      }
      rig.backSheet.style.opacity = "0";
      rig.frontSheen.style.opacity = "0";
      rig.underShadow.style.opacity = "0";
      rig.flapShadow.style.opacity = "0";
      return;
    }

    if (s >= 0.999) {
      if (rig.desktopFold) {
        const shift = rig.mirror ? -W : W;
        rig.desktopFold.frontMask.style.transform = `translate3d(${(-shift).toFixed(2)}px, 0, 0)`;
        rig.desktopFold.frontPaper.style.transform = `translate3d(${shift.toFixed(2)}px, 0, 0)`;
        rig.desktopFold.backMask.style.transform = `translate3d(${shift.toFixed(2)}px, 0, 0)`;
        rig.desktopFold.backPaper.style.transform = `translate3d(${(-shift).toFixed(2)}px, 0, 0)`;
      } else {
        rig.frontClip.style.clipPath = "polygon(0px 0px, 0px 0px, 0px 0px)";
        rig.backSheet.style.clipPath = "none";
      }
      rig.frontSheen.style.opacity = "0";
      rig.underShadow.style.opacity = "0";
      rig.flapShadow.style.opacity = "0";
      rig.backSheet.style.opacity = "1";
      rig.backSheet.style.transform = rig.mirror
        ? `translate3d(${W.toFixed(2)}px, 0px, 0) rotate(0rad)`
        : `translate3d(${(-W).toFixed(2)}px, 0px, 0) rotate(0rad)`;
      rig.backSheen.style.opacity = "0";
      return;
    }

    // Grabbed corner P = (px, py) sweeps smoothly from (+W, H) -> (-W, H) in canonical right-page space
    const px = W * (1 - 2 * s);
    const mainArc = Math.sin(s * Math.PI);
    const earlyPeel = Math.sin(Math.min(1, s * 2.35) * Math.PI);
    const rawLift = H * (0.085 * mainArc + 0.055 * earlyPeel) * (1 - 0.24 * s) + verticalBias * mainArc;
    // Physical non-tearing spine constraint: dist((0, H), P) <= W
    const maxSpineLift = Math.sqrt(Math.max(0, W * W - px * px)) * 0.94;
    const lift = Math.max(0, Math.min(rawLift, maxSpineLift, H * 0.24));
    const py = H - lift;

    // Perpendicular bisector L of segment from C=(W, H) to P=(px, py): x*vx + y*vy = D
    const vx = Math.max(0.001, W - px);
    const vy = Math.max(0, H - py);
    const D = (W * W - px * px + H * H - py * py) * 0.5;
    const theta = Math.atan2(vy, vx); // angle of fold line from vertical (0..pi/2)

    const xBot = Math.max(0, Math.min(W, (D - H * vy) / vx));
    const xTopRaw = D / vx;
    const hitsRightEdge = xTopRaw > W;
    const yRight = hitsRightEdge && vy > 0.001
      ? Math.max(0, Math.min(H, (D - W * vx) / vy))
      : 0;

    const sign = rig.mirror ? -1 : 1;
    const offset = W - xBot;
    const angle = sign * theta;
    if (rig.fold) {
      rig.fold.mask.style.transform = `translate3d(${-offset}px,0,0) rotate(${theta}rad)`;
      rig.fold.paper.style.transform = `rotate(${-theta}rad) translate3d(${offset}px,0,0)`;
    } else if (rig.desktopFold) {
      const shift = sign * offset;
      rig.desktopFold.frontMask.style.transform = `translate3d(${(-shift).toFixed(2)}px,0,0) rotate(${angle.toFixed(5)}rad)`;
      rig.desktopFold.frontPaper.style.transform = `rotate(${(-angle).toFixed(5)}rad) translate3d(${shift.toFixed(2)}px,0,0)`;
      rig.desktopFold.backMask.style.transform = `translate3d(${shift.toFixed(2)}px,0,0) rotate(${(-angle).toFixed(5)}rad)`;
      rig.desktopFold.backPaper.style.transform = `rotate(${angle.toFixed(5)}rad) translate3d(${(-shift).toFixed(2)}px,0,0)`;
    } else {
      // Fallback clip-path path
      const inner = rig.mirror ? W : 0;
      const outer = W - inner;
      const bottom = inner + sign * xBot;
      const top = inner + sign * Math.min(W, xTopRaw);
      const edge = hitsRightEdge ? `${outer}px 0,` : "";
      const y = yRight.toFixed(1);
      rig.frontClip.style.clipPath = `polygon(${inner}px 0,${edge}${top.toFixed(1)}px ${y}px,${bottom.toFixed(1)}px ${H}px,${inner}px ${H}px)`;
      const corner = hitsRightEdge ? "" : `,${inner}px 0`;
      rig.backSheet.style.clipPath = `polygon(${inner}px ${H}px,${(W - bottom).toFixed(1)}px ${H}px,${(W - top).toFixed(1)}px ${y}px${corner})`;
    }

    const backTransform = `translate3d(${sign * px}px,${-lift}px,0) rotate(${2 * angle}rad)`;
    rig.backSheet.style.transform = backTransform;
    rig.backSheet.style.opacity = "1";

    // Pure GPU transform-driven cylindrical highlight, inner fold shade, and cast shadows (zero layout!)
    const intensity = Math.pow(mainArc, 0.72);
    const sheenScale = (34 + intensity * 62) / 96;
    const shadowScale = (24 + intensity * 80) / 104;

    if (!rig.mirror) {
      rig.underShadow.style.transform = `translate3d(${xBot.toFixed(1)}px, 0px, 0) rotate(${theta.toFixed(5)}rad) scaleX(${shadowScale.toFixed(3)})`;
      rig.frontSheen.style.transform = `translate3d(${(-(W - xBot)).toFixed(1)}px, 0px, 0) rotate(${theta.toFixed(5)}rad)`;
      rig.backSheen.style.transform = `translate3d(${(-xBot).toFixed(1)}px, 0px, 0) rotate(${(-theta).toFixed(5)}rad) scaleX(${sheenScale.toFixed(3)})`;
    } else {
      rig.underShadow.style.transform = `translate3d(${(-xBot).toFixed(1)}px, 0px, 0) rotate(${(-theta).toFixed(5)}rad) scaleX(${shadowScale.toFixed(3)})`;
      rig.frontSheen.style.transform = `translate3d(${(W - xBot).toFixed(1)}px, 0px, 0) rotate(${(-theta).toFixed(5)}rad)`;
      rig.backSheen.style.transform = `translate3d(${xBot.toFixed(1)}px, 0px, 0) rotate(${theta.toFixed(5)}rad) scaleX(${sheenScale.toFixed(3)})`;
    }

    rig.underShadow.style.opacity = (intensity * 0.92).toFixed(3);
    rig.frontSheen.style.opacity = (intensity * 0.85).toFixed(3);
    rig.backSheen.style.opacity = (0.18 + intensity * 0.82).toFixed(3);

    // Pure GPU contour-matched feathered shadow behind the floating curled flap (replaces heavy drop-shadow blur)
    const sideFrac = hitsRightEdge ? Math.max(0.01, (H - yRight) / H) : 1;
    const botFrac = Math.max(0.01, (W - xBot) / W);
    rig.flapShadow.style.transform = backTransform;
    rig.flapShadow.style.opacity = (intensity * 0.96).toFixed(3);
    rig.flapShadowSide.style.transform = `scaleY(${sideFrac.toFixed(4)})`;
    rig.flapShadowBot.style.transform = `scaleX(${botFrac.toFixed(4)})`;
  }

  // Both a live drag and a button turn need the same sheet and exposed page.
  private startPaperTurn(cur: BookSpread, nxt: BookSpread, dir: 1 | -1) {
    this.renderedKey = "";
    if (dir === 1) {
      const back = this.isMobile ? PAPER_BACK : (nxt.left?.html || "");
      const rig = this.createCurlRig(cur.right?.html || "", back, false);
      this.rightSlot.innerHTML = nxt.right?.html || "";
      return rig;
    }
    if (this.isMobile) return this.createCurlRig(nxt.right?.html || "", PAPER_BACK, false, true);
    const rig = this.createCurlRig(cur.left?.html || "", nxt.right?.html || "", true);
    this.leftSlot.innerHTML = nxt.left?.html || "";
    return rig;
  }

  private animateFlip(
    fromSpread: number,
    toSpread: number,
    dir: 1 | -1,
    initialProgress: number,
    existingLeaf?: HTMLElement,
    existingCurl?: NonNullable<BookEngine["dragCurl"]>,
    initialBiasY = 0
  ): void {
    this.renderedKey = "";
    this.isTurning = true;
    this.sound.pageFlip();

    const cur = this.getSpreadPages(fromSpread);
    const nxt = this.getSpreadPages(toSpread);
    const openingFromCover = !this.isMobile && fromSpread === 0 && toSpread > 0;
    const closingToCover = !this.isMobile && fromSpread > 0 && toSpread === 0;
    const isHardcover = openingFromCover || closingToCover;

    if (openingFromCover) {
      // Keep the left paper slot hidden while the front board swings open: the
      // frontispiece is printed on the board's back face and only lands on the
      // left half at the end. Showing an empty sheet behind it reads as a blank
      // page flash; the dark back board is the correct surface underneath.
      this.shell.classList.add("is-cover-opening");
      this.shell.classList.remove("is-closed");
    }
    if (closingToCover) this.shell.classList.add("is-closed");

    // Interior paper sheets use the realistic diagonal corner-peel curl engine!
    // Hardcover front cover retains stiff linen-board 3D hinge physics.
    if (!isHardcover && !existingLeaf) {
      const rig = existingCurl ?? this.startPaperTurn(cur, nxt, dir);
      const baseDuration = this.isMobile ? 740 : 760;
      const duration = Math.max(260, Math.round(baseDuration * (1 - initialProgress)));
      let startTs = 0;

      const frame = (now: number) => {
        this.activeFlipRaf = 0;
        if (!this.isTurning) return;
        if (!startTs) {
          startTs = now;
          this.landingAt = now + duration;
        }
        const raw = Math.max(0, Math.min(1, (now - startTs) / duration));
        const eased = this.softPaperEase(raw);
        const p = initialProgress + (1 - initialProgress) * eased;
        const curlS = rig.reversePlay ? 1 - p : p;
        const bias = initialBiasY * (1 - eased);

        if (raw < 1) {
          this.updateCurlRig(rig, curlS, bias);
          if (this.ribbon) {
            const liftSine = Math.sin(p * Math.PI);
            this.ribbon.style.transform = `rotate(${(dir * liftSine * 5.2).toFixed(2)}deg)`;
          }
          this.activeFlipRaf = requestAnimationFrame(frame);
        } else {
          // Transfer the landed sheet into the real slot BEFORE removing the curl
          // overlay so there is never an exposed blank/old-page frame at landing.
          this.spreadIndex = toSpread;
          this.isTurning = false;
          this.renderCurrentSpread(fromSpread === 0 && toSpread === 1, fromSpread === 0 ? undefined : rig);
          rig.root.remove();
          if (this.ribbon) this.ribbon.style.transform = "";
          this.finishTurn();
        }
      };

      this.activeFlipRaf = requestAnimationFrame(frame);
      return;
    }

    // Stiff Hardcover Front-Board 3D Hinge Animation
    let leaf = existingLeaf;
    if (!leaf) {
      if (dir === 1) {
        leaf = this.createFlipLeaf(cur.right?.html || "", nxt.left?.html || "", 0, true);
        this.rightSlot.innerHTML = nxt.right?.html || "";
      } else {
        const frontHtml = nxt.right?.html || "";
        const backHtml = cur.left?.html || "";
        leaf = this.createFlipLeaf(frontHtml, backHtml, -180, true);
        this.leftSlot.innerHTML = nxt.left?.html || "";
      }
    }

    const lighting = this.leafLighting(leaf);

    const duration = Math.max(280, Math.round(820 * (1 - initialProgress)));
    let startTs = 0;

    const frame = (now: number) => {
      this.activeFlipRaf = 0;
      if (!this.isTurning) return;
      if (!startTs) {
        startTs = now;
        this.landingAt = now + duration;
      }
      const raw = Math.max(0, Math.min(1, (now - startTs) / duration));
      const eased = this.softPaperEase(raw);
      const p = initialProgress + (1 - initialProgress) * eased;

      this.applyLeafPose(leaf!, ...lighting, dir, p, true);

      if (this.ribbon) {
        const liftSine = Math.sin(p * Math.PI);
        this.ribbon.style.transform = `rotate(${(dir * liftSine * 5.5).toFixed(2)}deg)`;
      }

      if (raw < 1) {
        this.activeFlipRaf = requestAnimationFrame(frame);
      } else {
        const landedCover = openingFromCover && toSpread === 1;
        if (landedCover) this.leftSlot.prepend(leaf!.querySelector(".flip-face-back > .page-sheet")!);
        leaf!.remove();
        this.shell.classList.remove("is-cover-opening");
        this.castLeft.style.opacity = "0";
        this.castLeft.style.transform = "";
        this.castRight.style.opacity = "0";
        this.castRight.style.transform = "";
        if (this.ribbon) this.ribbon.style.transform = "";
        this.spreadIndex = toSpread;
        this.isTurning = false;
        this.renderCurrentSpread(landedCover);
        this.finishTurn();
      }
    };

    this.activeFlipRaf = requestAnimationFrame(frame);
  }

  /** Smooth elastic lay-back when user releases a partial paper drag before threshold */
  private settleCancelledCurl(rig: NonNullable<BookEngine["dragCurl"]>, fromProgress: number, biasY: number): void {
    this.isTurning = true;
    const duration = 240 + Math.round(260 * fromProgress);
    let startTs = 0;
    const frame = (now: number) => {
      this.activeFlipRaf = 0;
      if (!this.isTurning) return;
      if (!startTs) startTs = now;
      const raw = Math.max(0, Math.min(1, (now - startTs) / duration));
      // Smooth easeOutCubic release with gentle settle
      const eased = 1 - Math.pow(1 - raw, 3);
      const p = fromProgress * (1 - eased);
      const curlS = rig.reversePlay ? 1 - p : p;
      this.updateCurlRig(rig, curlS, biasY * (1 - eased));
      if (raw < 1) {
        this.activeFlipRaf = requestAnimationFrame(frame);
      } else {
        rig.root.remove();
        this.isTurning = false;
        this.renderCurrentSpread();
      }
    };
    this.activeFlipRaf = requestAnimationFrame(frame);
  }

  private settleCancelledLeaf(leaf: HTMLElement, dir: 1 | -1, fromProgress: number): void {
    this.isTurning = true;
    const lighting = this.leafLighting(leaf);
    const duration = 220 + Math.round(220 * fromProgress);
    let startTs = 0;
    const frame = (now: number) => {
      this.activeFlipRaf = 0;
      if (!this.isTurning) return;
      if (!startTs) startTs = now;
      const raw = Math.max(0, Math.min(1, (now - startTs) / duration));
      const eased = 1 - Math.pow(1 - raw, 3);
      const p = fromProgress * (1 - eased);
      this.applyLeafPose(leaf, ...lighting, dir, p, true);
      if (raw < 1) {
        this.activeFlipRaf = requestAnimationFrame(frame);
      } else {
        leaf.remove();
        this.shell.classList.remove("is-cover-opening");
        this.castLeft.style.opacity = "0";
        this.castLeft.style.transform = "";
        this.castRight.style.opacity = "0";
        this.castRight.style.transform = "";
        this.isTurning = false;
        this.renderCurrentSpread();
      }
    };
    this.activeFlipRaf = requestAnimationFrame(frame);
  }

  private showToast(message: string): void {
    const toast = this.modal.querySelector<HTMLElement>("[data-book-toast]");
    if (!toast) return;
    window.clearTimeout(this.toastTimer);
    toast.textContent = message;
    toast.classList.add("show");
    this.toastTimer = window.setTimeout(() => {
      toast.classList.remove("show");
    }, 1900);
  }

  private bindControls(): void {
    this.prevBtn.addEventListener("click", () => this.step(-1));
    this.nextBtn.addEventListener("click", () => this.step(1));
    this.modal.querySelector("[data-mobile-prev]")?.addEventListener("click", () => this.step(-1));
    this.modal.querySelector("[data-mobile-next]")?.addEventListener("click", () => this.step(1));

    // Top bar jump tabs (封面 / 目录 / 正文)
    this.modal.querySelectorAll<HTMLButtonElement>("[data-book-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.bookJump;
        if (target === "cover") this.goToSpread(0);
        else if (target === "toc") this.goToSpread(this.isMobile ? 2 : 1);
        else if (target === "read") {
          const ch0 = this.chapterStartPage[0] ?? 3;
          this.goToSpread(this.savedSpread ?? this.pageIndexToSpread(ch0));
        }
      });
    });

    // Font size A- / A+ controls -> dynamically re-paginates!
    this.modal.querySelector("[data-font-dec]")?.addEventListener("click", () => {
      this.fontSize = Math.max(13.5, +(this.fontSize - 1).toFixed(1));
      this.shellMetrics = null;
      this.sound.tickNotch((this.fontSize - 13.5) / 6);
      this.showToast(`正文字号 ${this.fontSize.toFixed(1)} px`);
      this.rebuild(true);
    });
    this.modal.querySelector("[data-font-inc]")?.addEventListener("click", () => {
      this.fontSize = Math.min(19.5, +(this.fontSize + 1).toFixed(1));
      this.shellMetrics = null;
      this.sound.tickNotch((this.fontSize - 13.5) / 6);
      this.showToast(`正文字号 ${this.fontSize.toFixed(1)} px`);
      this.rebuild(true);
    });

    // Share current chapter deep-link
    let shareResetTimer = 0;
    this.modal.querySelector("[data-copy-book-link]")?.addEventListener("click", async () => {
      const shareUrl = this.activeSlug
        ? `${window.location.origin}/posts/${this.activeSlug}`
        : `${window.location.origin}/?open=book`;
      const lbl = this.modal.querySelector<HTMLElement>("[data-copy-book-label]");
      const status = this.modal.querySelector<HTMLElement>("[data-copy-book-status]");
      let copied = false;
      try {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      } catch {
        const ta = document.createElement("textarea");
        ta.value = shareUrl;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try {
          copied = document.execCommand("copy");
        } catch {
          copied = false;
        } finally {
          ta.remove();
        }
      }
      if (copied) {
        this.sound.copyGlint();
        if (lbl) lbl.textContent = "已复制";
        if (status) status.textContent = "已复制当前书册链接";
        this.showToast("链接已复制到剪贴板");
      } else {
        this.sound.clipClick();
        if (lbl) lbl.textContent = "复制失败";
        if (status) status.textContent = "复制失败，请手动复制地址栏链接";
        this.showToast("复制失败，请手动复制地址栏链接");
      }
      window.clearTimeout(shareResetTimer);
      shareResetTimer = window.setTimeout(() => {
        if (lbl) lbl.textContent = "分享";
        if (status) status.textContent = "";
      }, 1800);
    });

    const interactiveSelector =
      "button, a, input, textarea, label, #book-waline-mount, .wl-panel, .wl-reaction, .book-end-card, pre, code, .book-figure, .page-body img";

    // Click right/left side of book to flip (desktop: left page = prev, right page = next;
    // mobile single-page: reserve center 56% for scroll/selection — outer 22% edges flip)
    this.rightSlot.addEventListener("click", (e) => {
      if (performance.now() < this.justDraggedUntil) return;
      if ((e.target as HTMLElement).closest(interactiveSelector)) return;
      if (window.getSelection()?.toString()) return;
      if (this.isMobile) {
        const rect = this.rightSlot.getBoundingClientRect();
        const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 1;
        if (relX < 0.22) {
          if (this.spreadIndex > 0) this.step(-1);
        } else if (relX > 0.78) {
          if (this.spreadIndex < this.totalSpreads() - 1) this.step(1);
        }
        return;
      }
      if (this.spreadIndex < this.totalSpreads() - 1) this.step(1);
    });

    this.leftSlot.addEventListener("click", (e) => {
      if (performance.now() < this.justDraggedUntil) return;
      if ((e.target as HTMLElement).closest(interactiveSelector)) return;
      if (window.getSelection()?.toString()) return;
      if (this.spreadIndex > 0) this.step(-1);
    });

    // Hover feedback for single-page narrow/mobile mode: lift bottom-left peel on left side, bottom-right on right side
    this.rightSlot.addEventListener(
      "pointermove",
      (e) => {
        if (!this.isMobile || e.pointerType === "touch") return;
        const rect = this.rightSlot.getBoundingClientRect();
        const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 1;
        const overLeft = relX < 0.22 && this.spreadIndex > 0;
        const overRight = relX > 0.78 && this.spreadIndex < this.totalSpreads() - 1;
        this.rightSlot.classList.toggle("is-hover-left", overLeft);
        this.rightSlot.classList.toggle("is-hover-right", overRight);
      },
      { passive: true }
    );

    this.rightSlot.addEventListener("pointerleave", () => {
      this.rightSlot.classList.remove("is-hover-left", "is-hover-right");
    });

    // Real-time Drag / Touch Swipe to peel flexible paper corner live under pointer!
    this.stage.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || e.button !== 0 || this.rebuilding || this.dragActive || this.isTurning || this.reducedMotion) return;
      if ((e.target as HTMLElement).closest("button, a, input, textarea, #book-waline-mount, .book-end-card, pre, code, .toc-entry, .book-figure, .page-body img")) return;
      this.dragActive = true;
      this.dragPointerId = e.pointerId;
      this.dragDir = 0;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragProgress = 0;
      this.dragBiasY = 0;
    });

    const paintDrag = () => {
      this.activeFlipRaf = 0;
      if (this.dragCurl) {
        const progress = this.dragCurl.reversePlay ? 1 - this.dragProgress : this.dragProgress;
        this.updateCurlRig(this.dragCurl, progress, this.dragBiasY);
      } else if (this.dragLeaf && this.dragDir) {
        const { leaf, lighting } = this.dragLeaf;
        this.applyLeafPose(leaf, ...lighting, this.dragDir, this.dragProgress, true);
      }
    };

    window.addEventListener("pointermove", (e) => {
      if (!this.dragActive || this.isTurning || e.pointerId !== this.dragPointerId) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      if (this.dragDir === 0) {
        if (Math.abs(dx) < 18 || Math.abs(dy) > Math.abs(dx) * 1.35) return;
        const wantedDir: 1 | -1 = dx < 0 ? 1 : -1;
        const target = this.spreadIndex + wantedDir;
        if (target < 0 || target >= this.totalSpreads()) {
          this.dragActive = false;
          this.dragPointerId = -1;
          return;
        }
        this.dragDir = wantedDir;
        this.renderedKey = "";
        try {
          this.stage.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this.stage.classList.add("is-dragging-page");
        window.getSelection()?.removeAllRanges();
        const cur = this.getSpreadPages(this.spreadIndex);
        const nxt = this.getSpreadPages(target);
        const isHardcover = !this.isMobile && (this.spreadIndex === 0 || target === 0);

        if (this.spreadIndex === 0) {
          const { leaf, curl } = this.startCover();
          this.dragLeaf = leaf && this.prepareLeafDrag(leaf);
          this.dragCurl = curl;
        } else if (isHardcover) {
          const leaf = this.createFlipLeaf(nxt.right?.html || "", cur.left?.html || "", -180, true);
          this.dragLeaf = this.prepareLeafDrag(leaf);
          this.leftSlot.innerHTML = nxt.left?.html || "";
        } else {
          this.dragCurl = this.startPaperTurn(cur, nxt, this.dragDir);
        }
      }

      if (this.dragCurl) {
        const span = Math.max(220, this.dragCurl.pageW * 1.48);
        this.dragProgress = Math.max(0.02, Math.min(0.96, Math.abs(dx) / span));
        this.dragBiasY = Math.max(-28, Math.min(48, -dy * 0.36));
      } else if (this.dragLeaf) {
        this.dragProgress = Math.max(0.02, Math.min(0.95, Math.abs(dx) / this.dragLeaf.span));
      }
      // Keep every input for release thresholds, but only paint the last pose before vsync.
      if (!this.activeFlipRaf) this.activeFlipRaf = requestAnimationFrame(paintDrag);
    });

    const finishDrag = (cancelled: boolean) => {
      if (!this.dragActive) return;
      try {
        if (this.dragPointerId >= 0 && this.stage.hasPointerCapture?.(this.dragPointerId)) {
          this.stage.releasePointerCapture(this.dragPointerId);
        }
      } catch {
        // ignore
      }
      this.dragActive = false;
      this.dragPointerId = -1;
      this.stage.classList.remove("is-dragging-page");
      if ((!this.dragLeaf && !this.dragCurl) || this.dragDir === 0) return;

      // Hand the latest pose to the release animation even when up precedes the queued paint.
      if (this.activeFlipRaf) cancelAnimationFrame(this.activeFlipRaf);
      const leaf = this.dragLeaf?.leaf;
      const curl = this.dragCurl;
      const dir = this.dragDir;
      const p = this.dragProgress;
      const biasY = this.dragBiasY;
      this.dragLeaf = null;
      this.dragCurl = null;
      this.dragDir = 0;
      this.justDraggedUntil = performance.now() + 220;

      if (curl) {
        if ((!cancelled && p > 0.16) || (cancelled && p > 0.34)) {
          this.animateFlip(this.spreadIndex, this.spreadIndex + dir, dir, p, undefined, curl, biasY);
        } else {
          this.settleCancelledCurl(curl, p, biasY);
        }
      } else if (leaf) {
        if ((!cancelled && p > 0.22) || (cancelled && p > 0.36)) {
          this.animateFlip(this.spreadIndex, this.spreadIndex + dir, dir, p, leaf);
        } else {
          this.settleCancelledLeaf(leaf, dir, p);
        }
      }
    };

    window.addEventListener("pointerup", (e) => {
      if (e.pointerId === this.dragPointerId) finishDrag(false);
    });
    window.addEventListener("pointercancel", (e) => {
      if (e.pointerId === this.dragPointerId) finishDrag(true);
    });
    window.addEventListener("blur", () => {
      if (this.dragActive) finishDrag(true);
    });

    // Wheel page turning when book is open (avoid hijacking inner scroll containers)
    this.stage.addEventListener(
      "wheel",
      (e) => {
        if (!this.modal.classList.contains("is-open")) return;
        if (e.ctrlKey || e.metaKey) return;
        const target = e.target as Element;
        if (target.closest("#book-waline-mount, .book-end-card, pre")) return;
        const body = target.closest<HTMLElement>(".page-body");
        if (body && Math.abs(e.deltaY) >= Math.abs(e.deltaX) && body.scrollHeight > body.clientHeight &&
            getComputedStyle(body).overflowY === "auto") return;
        const now = performance.now();
        if (now - this.wheelLock < 420) return;
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(d) > 22) {
          this.wheelLock = now;
          this.step(d > 0 ? 1 : -1, false);
        }
      },
      { passive: true }
    );

    // Resize re-pagination
    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      this.shellMetrics = null;
      if (!this.modal.classList.contains("is-open")) return;
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => this.rebuild(true), 160);
    });
    window.addEventListener("orientationchange", () => {
      this.shellMetrics = null;
    });
  }
}
