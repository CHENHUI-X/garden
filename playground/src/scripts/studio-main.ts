/**
 * CHENHUI Studio Homepage Main Orchestrator (Performance-tuned Single-rAF Build).
 * - Single unified requestAnimationFrame loop driving Canvas clothesline + dust + magnetic cursor.
 * - Pure GPU-composited FLIP transform modal open/close & lazy code-split Book/Vinyl engines.
 * - Pointer target & rect caching (avoids redundant closest()/getBoundingClientRect() walks).
 */
import "./control-press";
import { loadWaline } from "./waline";
import { StudioSound } from "./studio-sound";
import { ClotheslineEngine } from "./clothesline-physics";
import type { BookEngine } from "./book-engine";
import type { VinylPlayerEngine } from "./vinyl-player";
import { setRollingText, rollStatNumber } from "./rolling-digits";
import { lazyStylesheet } from "./lazy-stylesheet";
import vinylHifiCssUrl from "../styles/vinyl-hifi.css?url";
import modalsCssUrl from "../styles/clothesline-modals.css?url";
import { lowPower } from "./quality";
import { currentSolarTerm } from "./solar-term";

// Keep the pointer-tracking shader and textures out of the first-paint chunk.
type GazeModule = typeof import("./gaze-avatar");
let gazeModule: GazeModule | null = null;
let gazePromise: Promise<GazeModule> | null = null;

function loadGaze(): Promise<GazeModule> {
  if (gazeModule) return Promise.resolve(gazeModule);
  if (!gazePromise) {
    gazePromise = import("./gaze-avatar").then(
      (mod) => {
        gazeModule = mod;
        return mod;
      },
      (err) => {
        gazePromise = null;
        throw err;
      }
    );
  }
  return gazePromise;
}

const ensureVinylCss = lazyStylesheet("studio-vinyl-css", vinylHifiCssUrl);
const loadModalsCss = lazyStylesheet("studio-modals-css", modalsCssUrl);
let modalsCssReady = false;
const LOAD_TIMEOUT_MS = 9000;

/** Reject a hung network request instead of leaving the entry point silent forever. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`${label} timeout`)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function initStudio(): void {
  if (document.documentElement.hasAttribute("data-arriving")) {
    document.addEventListener("studio-reveal", initStudio, { once: true });
    return;
  }
  const stage = document.getElementById("clothesline-stage");
  const ropeCanvas = document.getElementById("rope-canvas") as HTMLCanvasElement | null;
  const bookModal = document.getElementById("modal-book");
  if (!stage || !ropeCanvas || !bookModal) return;

  // The static portrait is already painted; compile the gaze shader after the
  // first idle window on devices with a pointer to track.
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const setGazePaused = (root: HTMLElement | null, paused: boolean) => {
    if (!root || !finePointer || reducedMotion) return;
    if (paused) {
      gazeModule?.setGazeAvatarsPaused(root, true);
      return;
    }
    // A deep link may open a dialog before idle, or while the shader module is loading.
    // Mount on resume too, and check the active layer again after the import resolves.
    void loadGaze().then((mod) => {
      if (root !== (activeModal ?? stage) || root.inert) return;
      mod.initGazeAvatars(root);
      mod.setGazeAvatarsPaused(root, false);
    }).catch((error) => console.warn("Using the static portrait", error));
  };
  const bootGaze = () => {
    if (activeModal) return;
    if (pendingLoad?.key === "vinyl") {
      // Recheck after a cancelled or failed open, when the portrait is visible again.
      window.setTimeout(bootGaze, 200);
      return;
    }
    setGazePaused(stage, false);
  };
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(bootGaze, { timeout: lowPower ? 1400 : 600 });
  } else {
    setTimeout(bootGaze, lowPower ? 600 : 150);
  }

  const sound = new StudioSound();

  // ==========================================================================
  // 1. Custom Magnetic Cursor (interpolated inside unified rAF loop!)
  // ==========================================================================
  const cursorEl = document.getElementById("studio-cursor");
  // Keep every label laid out. Swapping text on entry would force a fresh hit test
  // while the pointer, rope and magnetic cursor are moving.
  const cursorLabels = cursorEl?.querySelectorAll<HTMLElement>("[data-cursor-label]");
  let cursorAction: string | undefined;

  let mx = window.innerWidth * 0.5;
  let my = window.innerHeight * 0.5;
  let cx = mx;
  let cy = my;
  let cursorVisible = false;
  let cursorActive = false;
  let cursorMode = "default";
  let pointerTarget: Element | null = null;
  let lastPointerTarget: Element | null = null;

  const setCursorState = (
    mode: "default" | "rope" | "open" | "book" | "btn",
    action?: string
  ) => {
    if (!cursorEl) return;
    if (mode !== cursorMode) {
      cursorEl.classList.remove("is-rope", "is-open", "is-book", "is-btn");
      if (mode !== "default") cursorEl.classList.add(`is-${mode}`);
      cursorMode = mode;
    }
    // Keep the last caption during the exit animation.
    if (action && action !== cursorAction) {
      cursorAction = action;
      cursorLabels?.forEach((label) => {
        label.classList.toggle("is-current", label.dataset.cursorLabel === action);
      });
    }
  };

  if (finePointer && !reducedMotion && cursorEl) {
    cursorActive = true;
    document.documentElement.classList.add("has-custom-cursor");
    cursorEl.classList.add("is-hidden");

    window.addEventListener(
      "pointermove",
      (e) => {
        mx = e.clientX;
        my = e.clientY;
        if (!cursorVisible) {
          cx = mx;
          cy = my;
          cursorVisible = true;
        }
        pointerTarget = e.target as Element;
        wakeMainLoop();
      },
      { passive: true }
    );

    document.addEventListener("pointerleave", () => {
      cursorVisible = false;
      lastPointerTarget = null;
      cursorEl.classList.add("is-hidden");
    });
  }

  // ==========================================================================
  // 2. Lazy Engines: Code-split Book Reader & Vinyl Player + Canvas Clothesline
  // ==========================================================================
  const vinylModal = document.getElementById("modal-vinyl");
  let preparedBook: BookEngine | null = null;
  let bookInst: BookEngine | null = null;
  let bookPromise: Promise<BookEngine | null> | null = null;
  let vinylInst: VinylPlayerEngine | null = null;
  let vinylPromise: Promise<VinylPlayerEngine | null> | null = null;

  const loadBookModule = () => import("./book-engine");
  const loadVinylModule = () => import("./vinyl-player");

  // A settled hover, press and direct open share a single pagination pass.
  const prepareBook = async () => {
    const { BookEngine } = await loadBookModule();
    preparedBook ??= new BookEngine(bookModal, sound);
    return preparedBook;
  };

  const ensureBook = (onHover = false): Promise<BookEngine | null> => {
    if (bookInst) return Promise.resolve(bookInst);
    if (!bookPromise) {
      // Only a measured book may enter the opening transition.
      bookPromise = (async () => {
        try {
          const [styled, engine] = await Promise.all([
            withTimeout(loadModalsCss(), LOAD_TIMEOUT_MS, "modals stylesheet"),
            withTimeout(prepareBook(), LOAD_TIMEOUT_MS, "book engine"),
          ]);
          if (!styled) throw new Error("modals stylesheet unavailable");
          const background = onHover ? () => pendingLoad?.key !== "book" : undefined;
          await withTimeout(engine.rebuild(false, undefined, background), LOAD_TIMEOUT_MS, "book pagination");
          // The opening animation and its audio get their own browser task.
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
          bookInst = engine;
          return engine;
        } catch (error) {
          // Never cache a rejected promise: the next tap should retry cleanly.
          bookPromise = null;
          throw error;
        }
      })();
    }
    return bookPromise;
  };

  const ensureVinyl = (): Promise<VinylPlayerEngine | null> => {
    if (!vinylModal) return Promise.resolve(null);
    if (vinylInst) return Promise.resolve(vinylInst);
    if (!vinylPromise) {
      vinylPromise = (async () => {
        try {
          const [styled, { VinylPlayerEngine }] = await Promise.all([
            withTimeout(ensureVinylCss(), LOAD_TIMEOUT_MS, "vinyl stylesheet"),
            withTimeout(loadVinylModule(), LOAD_TIMEOUT_MS, "vinyl engine"),
          ]);
          if (!styled) throw new Error("vinyl stylesheet unavailable");
          vinylInst = new VinylPlayerEngine(vinylModal, sound);
          return vinylInst;
        } catch (error) {
          vinylPromise = null;
          throw error;
        }
      })();
    }
    return vinylPromise;
  };

  const params = new URLSearchParams(location.search);
  const openParam = params.get("open");
  const slugParam = params.get("slug") || undefined;
  // Overlap a direct link's requests with the initial clothesline layout.
  // startPendingLoad shares both promises and handles failures.
  if (openParam === "vinyl") {
    void ensureVinyl().catch(() => {}); // The route below owns the error UI.
    void loadModalsCss();
  }

  document.querySelector<HTMLButtonElement>("[data-mini-toggle]")?.addEventListener("click", async (e) => {
    e.stopPropagation();
    try {
      const v = await ensureVinyl();
      v?.togglePlay();
    } catch {
      setLoadStatus("唱片机加载失败，请再点一次重试", 4000);
    }
  });

  let activeModal: HTMLElement | null = null;
  let closingModal: HTMLElement | null = null;
  const modalParents: { modal: HTMLElement; focus: HTMLElement | null }[] = [];
  let lastTriggerEl: HTMLElement | null = null;
  let lastFocusEl: HTMLElement | null = null;
  let activeAnim: Animation | null = null;
  let modalToken = 0;
  const loadStatus = document.getElementById("studio-load-status")!;
  let loadStatusClearTimer = 0;
  let pendingLoad: {
    key: string;
    sourceEl: HTMLElement | null;
    slug?: string;
    showTimer: number;
  } | null = null;

  const setLoadStatus = (text: string, clearAfter = 0): void => {
    window.clearTimeout(loadStatusClearTimer);
    loadStatus.textContent = text;
    if (clearAfter > 0) {
      loadStatusClearTimer = window.setTimeout(() => {
        if (loadStatus.textContent === text) loadStatus.textContent = "";
      }, clearAfter);
    }
  };

  const cancelPendingLoad = (): void => {
    if (!pendingLoad) return;
    window.clearTimeout(pendingLoad.showTimer);
    pendingLoad = null;
    setLoadStatus("");
  };

  const stopModalAnim = (): void => {
    if (!activeAnim) return;
    const anim = activeAnim;
    activeAnim = null;
    anim.onfinish = null;
    anim.oncancel = null;
    try {
      anim.cancel();
    } catch {
      // already finished or cancelled
    }
  };

  const readVisual = (el: HTMLElement): { opacity: number; transform: string } => {
    const cs = getComputedStyle(el);
    return {
      opacity: Number.parseFloat(cs.opacity) || 0,
      transform: cs.transform && cs.transform !== "none" ? cs.transform : "translate3d(0, 0, 0) scale(1)",
    };
  };

  // Shared FLIP origin: expand from / collapse toward a trigger element's center.
  const flipOrigin = (el: HTMLElement | null, defTy: number): { tx: number; ty: number; scale: number } => {
    if (el?.isConnected) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        return {
          tx: (r.left + r.width * 0.5 - vw * 0.5) * 0.42,
          ty: (r.top + r.height * 0.5 - vh * 0.5) * 0.42,
          scale: Math.max(0.28, Math.min(0.62, r.width / vw)),
        };
      }
    }
    return { tx: 0, ty: defTy, scale: 0.94 };
  };

  // Background regions are made inert while a dialog is open so Tab / screen
  // readers cannot wander behind the modal.
  const backgroundEls = [
    document.querySelector<HTMLElement>(".top-bar"),
    document.getElementById("clothesline-stage"),
    document.querySelector<HTMLElement>(".bottom-strip"),
  ].filter((el): el is HTMLElement => Boolean(el));

  const setBackgroundInert = (on: boolean): void => {
    for (const el of backgroundEls) {
      if (on) el.setAttribute("inert", "");
      else el.removeAttribute("inert");
    }
  };

  const FOCUSABLE_SELECTOR =
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const getFocusables = (root: HTMLElement): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => el.tabIndex >= 0 && !el.closest("[inert]") && el.getClientRects().length > 0
    );

  const isVisibleEl = (el: HTMLElement | null): el is HTMLElement =>
    Boolean(el?.isConnected && !el.closest("[inert]") && el.getClientRects().length > 0);

  // A trigger may be a non-focusable wrapper (e.g. .hanger); fall back to its
  // first focusable child so closing a dialog can return focus sensibly.
  const focusTarget = (el: HTMLElement | null): HTMLElement | null => {
    if (!el) return null;
    if (el.matches(FOCUSABLE_SELECTOR)) return el;
    return el.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  };

  const hintEl = document.getElementById("gesture-hint");

  const clothesline = new ClotheslineEngine(stage, ropeCanvas, sound, {
    onOpenArtifact: (action, sourceEl) => openModal(action, sourceEl),
    onLayoutChange: wakeMainLoop,
    onCursorState: (mode, action) => {
      if (!activeModal) setCursorState(mode, action);
    },
    onFirstInteract: () => {
      hintEl?.classList.add("quiet");
    },
  });

  // ==========================================================================
  // 3. Demand-Driven Unified 60/120fps Loop (0% CPU/GPU when reading or hidden)
  // ==========================================================================
  let lastFrameTs = performance.now();
  let lastTickTs = 0;
  let loopRafId = 0;
  let lastActivityTs = performance.now();
  let idleCleared = false;

  function wakeMainLoop(): void {
    lastActivityTs = performance.now();
    idleCleared = false;
    if (activeModal) {
      // Physics stays paused behind dialogs; only keep the magnetic cursor alive.
      if (loopRafId || document.hidden || !cursorActive || !cursorVisible || reducedMotion) return;
      lastFrameTs = performance.now();
      lastTickTs = 0;
      loopRafId = requestAnimationFrame(mainLoop);
      return;
    }
    if (loopRafId || document.hidden) return;
    lastFrameTs = performance.now();
    lastTickTs = 0;
    loopRafId = requestAnimationFrame(mainLoop);
  }

  function mainLoop(now: number): void {
    loopRafId = 0;
    if (document.hidden) return;

    // The frame timestamp can precede a wake-up in the same vsync.
    // Negative deltas would reverse the easing and stall the fixed-step rope.
    const dt = now > lastFrameTs ? Math.min(0.032, (now - lastFrameTs) / 1000) : 0.016;
    lastFrameTs = now;

    // After a quiet spell, drop the pointer so the dot grid stops waking dots,
    // and let physics settle without wind before the loop goes to sleep.
    const idleMode = now - lastActivityTs > (lowPower ? 1200 : 2000);
    if (idleMode && !idleCleared) {
      idleCleared = true;
      clothesline.clearPointer();
    }

    // 1) Clothesline physics + dust + canvas (automatically pauses when modal open).
    // Physics is fixed at 60Hz, so every tier steps at 60Hz: 120Hz/144Hz displays
    // redraw every 2nd/3rd frame with the elapsed dt, cutting canvas work ~90%.
    if (!activeModal && now - lastTickTs >= 12.5) {
      const tickDt = Math.min(0.032, (now - (lastTickTs || now - 16)) / 1000 || 0.016);
      lastTickTs = now;
      clothesline.tick(tickDt, now, idleMode);
    }

    // 2) Magnetic cursor (only writes style when delta > 0.2px)
    let cursorMoving = false;
    if (cursorActive && cursorVisible && cursorEl) {
      // Apply only the most recent hover state, even with high-rate mice.
      if (pointerTarget && pointerTarget !== lastPointerTarget) {
        const first = !lastPointerTarget;
        lastPointerTarget = pointerTarget;
        const editable = pointerTarget.closest("input, textarea, [contenteditable='true']");
        cursorEl.classList.toggle("is-hidden", Boolean(editable));
        if (!editable && !pointerTarget.closest(".hanger")) {
          if (pointerTarget.closest("button, a, .toc-entry")) setCursorState("btn");
          else if (activeModal) setCursorState("default");
        }
        if (first) cursorEl.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      }
      const dx = mx - cx;
      const dy = my - cy;
      if (dx * dx + dy * dy > 0.04) {
        const factor = 1 - Math.exp(-18 * dt);
        cx += dx * factor;
        cy += dy * factor;
        cursorEl.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
        cursorMoving = true;
      }
    }

    // Idle sleep: everything settled, so stop scheduling frames entirely.
    const canSleep =
      !activeModal &&
      !reducedMotion &&
      !cursorMoving &&
      idleMode &&
      now - lastActivityTs > (lowPower ? 2600 : 3800) &&
      clothesline.isSettled();

    if (!canSleep && ((!activeModal && !reducedMotion) || cursorMoving)) {
      loopRafId = requestAnimationFrame(mainLoop);
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (loopRafId) {
        cancelAnimationFrame(loopRafId);
        loopRafId = 0;
      }
    } else {
      updateTime();
      wakeMainLoop();
    }
  });

  window.addEventListener("resize", () => wakeMainLoop(), { passive: true });
  window.addEventListener("pointerdown", wakeMainLoop, { passive: true });
  window.addEventListener("scroll", wakeMainLoop, { passive: true });

  wakeMainLoop();

  // ==========================================================================
  // 4. GPU-Composited FLIP Modal Open / Close (zero software clip-path jank!)
  // ==========================================================================
  const modalMap: Record<string, HTMLElement | null> = {
    about: document.getElementById("modal-about"),
    book: bookModal,
    murmur: document.getElementById("modal-murmur"),
    friends: document.getElementById("modal-friends"),
    search: document.getElementById("modal-search"),
    vinyl: vinylModal,
  };

  const modalKeyOf = (el: HTMLElement | null): string | null => {
    if (!el) return null;
    for (const [key, modal] of Object.entries(modalMap)) {
      if (modal === el) return key;
    }
    return null;
  };

  const syncModalTriggers = (key: string | null, open: boolean): void => {
    const modal = key ? modalMap[key] : null;
    if (!modal) return;
    document.querySelectorAll<HTMLElement>(`[aria-controls="${modal.id}"]`).forEach((el) => {
      el.setAttribute("aria-expanded", String(open));
    });
  };

  function runCountUp(container: HTMLElement): void {
    const nums = container.querySelectorAll<HTMLElement>("[data-count-target]");
    nums.forEach((el) => {
      const target = Number(el.dataset.countTarget || "0");
      rollStatNumber(el, target);
    });
  }

  // Tactile 3D tilt + 180° flip interaction for the About Dossier Card (auto-sleeping rAF)
  const dossierCard = document.getElementById("about-dossier-card");
  if (dossierCard) {
    const tiltWrap = dossierCard.querySelector<HTMLElement>(".dossier-tilt");
    const glows: HTMLElement[] = [];
    let glowFrontPos = "";
    let glowBackPos = "";
    let curRx = 0;
    let curRy = 0;
    let tgtRx = 0;
    let tgtRy = 0;
    let tiltRaf = 0;
    let lastTs = 0;

    const stepTilt = (now: number) => {
      tiltRaf = 0;
      if (glowFrontPos) {
        if (glows[0]) glows[0].style.transform = glowFrontPos;
        if (glows[1]) glows[1].style.transform = glowBackPos;
        glowFrontPos = "";
        glowBackPos = "";
      }
      const dt = Math.min(0.05, (now - lastTs) / 1000 || 0.016);
      lastTs = now;
      const k = 1 - Math.pow(0.0018, dt);
      curRx += (tgtRx - curRx) * k;
      curRy += (tgtRy - curRy) * k;
      if (tiltWrap) {
        tiltWrap.style.transform = `rotateX(${curRx.toFixed(2)}deg) rotateY(${curRy.toFixed(2)}deg)`;
      }
      if (Math.abs(tgtRx - curRx) > 0.02 || Math.abs(tgtRy - curRy) > 0.02) {
        tiltRaf = requestAnimationFrame(stepTilt);
      } else if (tgtRx === 0 && tgtRy === 0 && tiltWrap) {
        tiltWrap.style.transform = "";
      }
    };

    const wakeTilt = () => {
      if (tiltRaf || reducedMotion) return;
      lastTs = performance.now();
      tiltRaf = requestAnimationFrame(stepTilt);
    };

    let dossierRect: DOMRect | null = null;
    if (finePointer && !reducedMotion) {
      for (const sheen of dossierCard.querySelectorAll(".dossier-sheen")) {
        const glow = document.createElement("span");
        glow.className = "dossier-glow";
        glows.push(sheen.appendChild(glow));
      }
      dossierCard.addEventListener(
        "pointerenter",
        () => {
          dossierRect = dossierCard.getBoundingClientRect();
          dossierCard.classList.add("is-hovering");
        },
        { passive: true }
      );
      window.addEventListener(
        "resize",
        () => {
          dossierRect = null;
        },
        { passive: true }
      );
      dossierCard.addEventListener(
        "pointermove",
        (e) => {
          const r = dossierRect || (dossierRect = dossierCard.getBoundingClientRect());
          if (r.width <= 0 || r.height <= 0) return;
          const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
          const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
          tgtRx = (0.5 - ny) * 11;
          tgtRy = (nx - 0.5) * 13;
          const gy = (ny * r.height).toFixed(1);
          glowFrontPos = `translate3d(${(nx * r.width).toFixed(1)}px, ${gy}px, 0)`;
          glowBackPos = `translate3d(${((1 - nx) * r.width).toFixed(1)}px, ${gy}px, 0)`;
          wakeTilt();
        },
        { passive: true }
      );

      dossierCard.addEventListener("pointerleave", () => {
        tgtRx = 0;
        tgtRy = 0;
        dossierCard.classList.remove("is-hovering");
        wakeTilt();
      });
    }

    const toggleFlip = () => {
      const flipped = dossierCard.classList.toggle("is-flipped");
      dossierCard.setAttribute("aria-pressed", String(flipped));
      // Keep the hidden face out of the accessibility tree, mirroring the 3D flip.
      dossierCard.querySelector<HTMLElement>(".dossier-front")?.setAttribute("aria-hidden", String(flipped));
      dossierCard.querySelector<HTMLElement>(".dossier-back")?.setAttribute("aria-hidden", String(!flipped));
      sound.cardFlip();
    };

    dossierCard.addEventListener("click", toggleFlip);
    dossierCard.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleFlip();
      }
    });
  }

  function startPendingLoad(key: string, sourceEl?: HTMLElement | null, slug?: string): void {
    const entry = {
      key,
      sourceEl: sourceEl ?? null,
      slug,
      showTimer: 0,
    };
    pendingLoad = entry;
    entry.showTimer = window.setTimeout(() => {
      if (pendingLoad === entry) setLoadStatus("正在加载…");
    }, 220);
    setLoadStatus("");
    const engine = key === "book" ? ensureBook() : key === "vinyl" ? ensureVinyl() : Promise.resolve(true);
    void Promise.all([loadModalsCss(), engine]).then(
      ([styled, ready]) => {
        if (pendingLoad !== entry) return;
        window.clearTimeout(entry.showTimer);
        pendingLoad = null;
        modalsCssReady = modalsCssReady || Boolean(styled);
        if (styled && ready) {
          setLoadStatus("");
          loadModal(key, entry.sourceEl, entry.slug);
        } else {
          backToParent();
          setLoadStatus("加载失败，点一下入口重试", 4500);
        }
      },
      () => {
        if (pendingLoad !== entry) return;
        window.clearTimeout(entry.showTimer);
        pendingLoad = null;
        backToParent();
        setLoadStatus("加载失败，点一下入口重试", 4500);
      }
    );
  }

  function finalizeClose(modal: HTMLElement, mode: "top" | "nested" | "abort"): void {
    if (closingModal === modal) closingModal = null;
    modal.classList.remove("is-open", "is-opening");
    modal.setAttribute("aria-hidden", "true");
    modal.inert = false;
    if (mode === "abort") return;
    if (mode === "top") {
      modalParents.length = 0;
      document.documentElement.classList.remove("has-modal-open");
      return;
    }
    const entry = modalParents.pop();
    if (entry) {
      const { modal: parent, focus } = entry;
      parent.classList.add("is-open");
      parent.setAttribute("aria-hidden", "false");
      activeModal = parent;
      syncModalTriggers(modalKeyOf(parent), true);
      if (parent === modalMap.about) setGazePaused(parent, false);
      if (parent === bookModal) bookInst?.resumeSpread();
      vinylInst?.syncMiniDockVisibility();
      const target = isVisibleEl(focus) ? focus : (getFocusables(parent)[0] ?? null);
      target?.focus({ preventScroll: true });
      return;
    }
    // Parent vanished while the child was open: fall back to a clean homepage state.
    document.documentElement.classList.remove("has-modal-open");
    setBackgroundInert(false);
    clothesline.setPaused(false);
    setGazePaused(stage, false);
    clothesline.sendBreezeWave(0.5);
    wakeMainLoop();
    vinylInst?.syncMiniDockVisibility();
    if (isVisibleEl(lastFocusEl)) lastFocusEl.focus({ preventScroll: true });
  }

  function performOpen(key: string, modal: HTMLElement, sourceEl?: HTMLElement | null, slug?: string): void {
    if (activeModal === modal) {
      if (key === "book" && slug) bookInst?.openChapterBySlug(slug);
      return;
    }
    setLoadStatus("");

    const resumed = closingModal === modal;
    const prevClosing = closingModal && closingModal !== modal ? closingModal : null;
    const visual = resumed ? readVisual(modal) : null;
    // A trigger inside the outgoing sheet used to be hidden at measurement
    // time. Keep that centered transition without flushing the new layout.
    const trigger = sourceEl && !activeModal?.contains(sourceEl) ? sourceEl : null;
    const origin = flipOrigin(visual || reducedMotion ? null : trigger, 28);
    const token = ++modalToken;
    stopModalAnim();
    if (prevClosing) finalizeClose(prevClosing, "abort");

    const wasOpen = Boolean(activeModal);
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!wasOpen && !resumed && !modalParents.length) {
      const fromActive = activeEl && activeEl !== document.body ? focusTarget(activeEl) : null;
      lastFocusEl = fromActive ?? focusTarget(sourceEl ?? null);
      lastTriggerEl = sourceEl ?? null;
    }

    if (wasOpen && activeModal) {
      const prev = activeModal;
      const prevKey = modalKeyOf(prev);
      if (prev === modalMap.about) {
        setGazePaused(prev, true);
      } else if (prev === bookModal) {
        bookInst?.cancelActiveTurn();
      }
      modalParents.push({ modal: prev, focus: prev.contains(activeEl) ? activeEl : null });
      activeModal = null;
      if (prevKey) syncModalTriggers(prevKey, false);
      prev.classList.remove("is-open", "is-opening");
      if (document.activeElement instanceof HTMLElement && prev.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      prev.setAttribute("aria-hidden", "true");
    }
    // Revisiting an ancestor (e.g. book → search → book) must not create a cycle.
    const ancestor = modalParents.findIndex((entry) => entry.modal === modal);
    if (ancestor >= 0) modalParents.length = ancestor;

    closingModal = null;
    activeModal = modal;
    document.documentElement.classList.add("has-modal-open");
    modal.inert = false;
    syncModalTriggers(key, true);
    clothesline.setPaused(true);
    setGazePaused(stage, true);
    setCursorState("default");
    if (!resumed) sound.sheetSlide(true);

    // The FLIP starts at zero opacity. Shape the first rows now and the
    // remaining rows on the next frame, before the sheet is fully visible.
    if (!reducedMotion && modal.classList.contains("sheet-modal") && !resumed) {
      modal.classList.add("is-opening");
    }
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    setBackgroundInert(true);

    if (key === "book") {
      sound.prepareBook();
      void bookInst?.rebuild(false, slug);
    } else if (key === "search") {
      ensureSearchReady(true);
    }
    if (key !== "vinyl") vinylInst?.syncMiniDockVisibility();

    // Let the first frame lay out the sheet once. Don't steal focus from
    // someone who has already tapped a control or tabbed into the dialog.
    const finishLayout = (): void => {
      if (token !== modalToken || activeModal !== modal) return;
      if (!modal.contains(document.activeElement)) {
        const selector = key === "search" ? "#studio-search-input" : "[data-close-modal]";
        modal.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
      }
      if (key === "about") {
        runCountUp(modal);
        setGazePaused(modal, false);
      }
    };
    if (reducedMotion || resumed) {
      modal.classList.remove("is-opening");
      finishLayout();
    } else {
      requestAnimationFrame(() => requestAnimationFrame(finishLayout));
    }
    if (reducedMotion) {
      if (key === "vinyl") vinylInst?.ensureLoaded();
      return;
    }

    const from = visual
      ? { opacity: visual.opacity, transform: visual.transform }
      : {
          opacity: 0,
          transform: `translate3d(${origin.tx.toFixed(1)}px, ${origin.ty.toFixed(1)}px, 0) scale(${origin.scale.toFixed(3)})`,
        };
    const anim = modal.animate(
      [from, { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }],
      {
        duration: resumed ? 280 : 400,
        easing: "cubic-bezier(0.25, 0.68, 0.22, 1)",
        fill: "both",
      }
    );
    activeAnim = anim;
    if (key === "vinyl") vinylInst?.ensureLoaded(anim);
    const revealOpeningFallback = window.setTimeout(() => {
      if (token === modalToken && activeModal === modal) {
        modal.classList.remove("is-opening");
      }
    }, (resumed ? 280 : 400) + 60);
    const finishOpenAnim = () => {
      window.clearTimeout(revealOpeningFallback);
      if (token === modalToken && activeModal === modal) {
        modal.classList.remove("is-opening");
      }
      if (activeAnim !== anim) return;
      activeAnim = null;
      anim.onfinish = null;
      anim.oncancel = null;
      try {
        anim.cancel();
      } catch {
        // ignore
      }
    };
    anim.onfinish = finishOpenAnim;
    anim.oncancel = finishOpenAnim;
  }

  // History owns navigation. Loading a route (including a cold import finishing)
  // must never push another entry, otherwise Back can reopen the same sheet.
  let depth = history.state?.studioDepth ?? 0;
  let navigating = false;
  let requestedSlug: string | undefined;

  function writeRoute(key: string, slug?: string, replace = false): void {
    const url = new URL(location.href);
    if (key) url.searchParams.set("open", key);
    else url.searchParams.delete("open");
    if (key === "book" && slug) url.searchParams.set("slug", slug);
    else url.searchParams.delete("slug");
    if (!replace) depth++;
    const state = { ...history.state, studioDepth: depth };
    if (replace) history.replaceState(state, "", url);
    else history.pushState(state, "", url);
  }

  function backToParent(steps = 1): void {
    if (!depth || navigating) return;
    navigating = true;
    history.go(-steps);
  }

  // A second navigation can land before the first exit animation finishes.
  function settleNestedExit(): void {
    if (!closingModal || !modalParents.length) return;
    ++modalToken;
    stopModalAnim();
    finalizeClose(closingModal, "nested");
  }

  function openModal(key: string, sourceEl?: HTMLElement | null, slug?: string): void {
    const modal = modalMap[key];
    if (!(modal instanceof HTMLElement) || navigating) return;
    settleNestedExit();
    const ancestor = modalParents.findIndex((entry) => entry.modal === modal);
    if (ancestor >= 0) {
      requestedSlug = slug;
      backToParent(modalParents.length - ancestor + Number(!!pendingLoad));
      return;
    }
    if (activeModal === modal && pendingLoad) {
      closeActiveModal();
      return;
    }
    writeRoute(key, slug, !!pendingLoad || activeModal === modal);
    loadModal(key, sourceEl, slug);
  }

  function loadModal(key: string, sourceEl?: HTMLElement | null, slug?: string): void {
    const modal = modalMap[key];
    if (!(modal instanceof HTMLElement)) return;
    if (pendingLoad?.key === key) {
      pendingLoad.sourceEl = sourceEl ?? null;
      pendingLoad.slug = slug;
      return;
    }
    // A ready dialog supersedes an outstanding import just like a cold one.
    cancelPendingLoad();
    const needsBook = key === "book" && !bookInst;
    const needsVinyl = key === "vinyl" && !vinylInst;
    if (!modalsCssReady || needsBook || needsVinyl) {
      startPendingLoad(key, sourceEl, slug);
      return;
    }
    performOpen(key, modal, sourceEl, slug);
  }

  function closeActiveModal(): void {
    if (!activeModal && !pendingLoad) return;
    cancelPendingLoad();
    backToParent();
  }

  function dismissModal(): void {
    if (!activeModal) return;
    const modal = activeModal;
    const isNested = modalParents.length > 0;
    // Read the live visual state first so an interrupted open/close continues
    // from where it is instead of snapping.
    const visual = activeAnim ? readVisual(modal) : null;
    // Measure the trigger before dropping is-opening; that class change would
    // otherwise invalidate the layout this rect read needs.
    const closeOrigin = isNested || reducedMotion ? null : flipOrigin(lastTriggerEl, 24);
    const token = ++modalToken;
    stopModalAnim();
    modal.classList.remove("is-opening");
    activeModal = null;
    closingModal = modal;
    sound.sheetSlide(false);

    const closingKey = modalKeyOf(modal);
    if (closingKey) syncModalTriggers(closingKey, false);

    if (modal === bookModal) {
      // Runs before inert so a book lightbox can clean up its own inert state.
      bookInst?.cancelActiveTurn();
    } else if (modal === modalMap.about) {
      setGazePaused(modal, true);
    }
    modal.inert = true;

    if (!isNested) {
      document.documentElement.classList.remove("has-modal-open");
      // Release the page as soon as closing starts: clicks, Esc and tabbing
      // work immediately, and the exit animation renders above the live page.
      setBackgroundInert(false);
      clothesline.setPaused(false);
      setGazePaused(stage, false);
      clothesline.sendBreezeWave(0.5);
      wakeMainLoop();
      if (document.activeElement instanceof HTMLElement && modal.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      if (isVisibleEl(lastFocusEl)) lastFocusEl.focus({ preventScroll: true });
    }
    vinylInst?.syncMiniDockVisibility();

    if (reducedMotion) {
      finalizeClose(modal, isNested ? "nested" : "top");
      return;
    }

    const to = closeOrigin ?? { tx: 0, ty: 0, scale: 0.96 };
    const from = visual ?? { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" };
    const anim = modal.animate(
      [
        { opacity: from.opacity, transform: from.transform },
        {
          opacity: 0,
          transform: `translate3d(${to.tx.toFixed(1)}px, ${to.ty.toFixed(1)}px, 0) scale(${to.scale.toFixed(3)})`,
        },
      ],
      {
        duration: 340,
        easing: "cubic-bezier(0.36, 0.06, 0.24, 1)",
        fill: "both",
      }
    );
    activeAnim = anim;
    let fallbackTimer = 0;
    const settle = (): void => {
      if (token !== modalToken) return;
      window.clearTimeout(fallbackTimer);
      if (activeAnim === anim) {
        activeAnim = null;
        anim.onfinish = null;
        anim.oncancel = null;
        try {
          anim.cancel();
        } catch {
          // ignore
        }
      }
      finalizeClose(modal, isNested ? "nested" : "top");
    };
    // Deadline guard: even if WAAPI events are throttled, the dialog still settles.
    fallbackTimer = window.setTimeout(settle, 560);
    anim.onfinish = settle;
    anim.oncancel = () => {
      if (token !== modalToken) return;
      window.clearTimeout(fallbackTimer);
      if (activeAnim === anim) activeAnim = null;
      finalizeClose(modal, isNested ? "nested" : "top");
    };
  }

  document.querySelectorAll<HTMLElement>("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeActiveModal());
  });

  document.querySelectorAll<HTMLElement>("[data-open-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.openModal;
      if (!target) return;
      sound.clipClick();
      const hanger = stage.querySelector<HTMLElement>(`.hanger[data-action="${target}"]`);
      // Inside an open dialog, flips should originate from the tapped button, not the covered hanger.
      openModal(target, activeModal ? btn : (hanger || btn));
    });
  });

  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    // Trap Tab inside the open dialog. Lightboxes installed inside modals run
    // their own trap (and handle Escape / arrows in capture phase).
    if (e.key === "Tab" && activeModal && !document.querySelector(".book-lightbox")) {
      const focusables = getFocusables(activeModal);
      if (focusables.length) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (!activeModal.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (activeModal === modalMap.search) closeActiveModal();
      else openModal("search", null);
      return;
    }
    if (e.key === "Escape") {
      if (activeModal || pendingLoad) {
        e.preventDefault();
        closeActiveModal();
        return;
      }
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.toLowerCase() === "t") {
      e.preventDefault();
      toggleTheme();
      return;
    }
    if (activeModal === bookModal) {
      if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        const controls = bookModal.querySelectorAll<HTMLElement>('[data-open-modal="vinyl"]');
        openModal("vinyl", Array.from(controls).find(isVisibleEl));
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        bookInst?.step(1, !e.repeat);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        bookInst?.step(-1, !e.repeat);
      }
      return;
    }
    if (!activeModal) {
      if (e.key === "/") {
        e.preventDefault();
        openModal("search", null);
      } else if (e.key.toLowerCase() === "m" || e.key === "5") {
        e.preventDefault();
        openModal("vinyl", stage?.querySelector<HTMLElement>('.hanger[data-action="vinyl"]'));
      } else if (e.key === "1") openModal("about", stage?.querySelector<HTMLElement>('.hanger[data-action="about"]'));
      else if (e.key === "2" || e.key.toLowerCase() === "b") openModal("book", stage?.querySelector<HTMLElement>('.hanger[data-action="book"]'));
      else if (e.key === "3") openModal("murmur", stage?.querySelector<HTMLElement>('.hanger[data-action="murmur"]'));
      else if (e.key === "4") openModal("friends", stage?.querySelector<HTMLElement>('.hanger[data-action="friends"]'));
    }
  });

  // ==========================================================================
  // 5. Top Bar Controls: Theme, Sound, Optional Anime BG, Live Clock
  // ==========================================================================
  const themeBtn = document.getElementById("btn-theme");
  const themeToggles = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]"));
  const syncThemeBtn = () => {
    const isDark = document.documentElement.classList.contains("dark");
    themeBtn?.setAttribute("aria-pressed", String(isDark));
    const lbl = themeBtn?.querySelector<HTMLElement>(".ctrl-label");
    if (lbl) lbl.textContent = isDark ? "台灯" : "晴日";
    for (const btn of themeToggles) {
      btn.setAttribute("aria-pressed", String(isDark));
      btn.setAttribute("aria-label", isDark ? "切换到明亮主题" : "切换到暗色主题");
      btn.setAttribute("title", isDark ? "切换明亮主题 (T)" : "切换暗色主题 (T)");
    }
    clothesline.syncTheme();
    vinylInst?.syncMiniDockVisibility();
  };
  syncThemeBtn();

  const toggleTheme = () => {
    const isDark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem("theme", isDark ? "dark" : "light");
    } catch {
      // ignore
    }
    syncThemeBtn();
    sound.lampSwitch(isDark);
    clothesline.sendBreezeWave(0.45);
    wakeMainLoop();
  };
  themeBtn?.addEventListener("click", toggleTheme);
  for (const btn of themeToggles) btn.addEventListener("click", toggleTheme);

  const soundBtn = document.getElementById("btn-sound");
  const syncSoundBtn = () => {
    soundBtn?.setAttribute("aria-pressed", String(sound.enabled));
  };
  syncSoundBtn();

  soundBtn?.addEventListener("click", () => {
    sound.toggle();
    syncSoundBtn();
  });

  const bgBtn = document.getElementById("btn-anime-bg");
  let resumeAnime: (() => void) | undefined;
  let pauseAnime: (() => void) | undefined;
  const enableAnimeLayer = () => {
    if (resumeAnime) return resumeAnime();
    const imgA = document.getElementById("studio-bg-a") as HTMLImageElement | null;
    const imgB = document.getElementById("studio-bg-b") as HTMLImageElement | null;
    if (!imgA || !imgB) return;
    const pickUrl = (fallback = false) => {
      const portrait = window.innerHeight > window.innerWidth;
      if (fallback) return `https://api.horosama.com/random.php?_t=${Date.now()}`;
      return (portrait ? "https://api.yppp.net/pe.php" : "https://api.yppp.net/pc.php") + "?_t=" + Date.now();
    };
    const canRotate = () =>
      document.documentElement.classList.contains("anime-on") &&
      !document.hidden && !activeModal && !document.querySelector(".book-lightbox");
    let current: HTMLImageElement | null = null;
    let ready: HTMLImageElement | null = null;
    let loading = false;
    const preload = () => {
      if (loading || ready) return;
      const el = current === imgA ? imgB : imgA;
      loading = true;
      el.decoding = "async";
      el.setAttribute("fetchpriority", "low");
      let triedFallback = false;
      const finish = (ok: boolean) => {
        loading = false;
        el.onload = el.onerror = null;
        if (!ok) return;
        if (current) {
          ready = el;
        } else {
          current = el;
          el.classList.add("visible");
          scheduleNext();
        }
      };
      const failed = () => {
        if (triedFallback) return finish(false);
        triedFallback = true;
        el.src = pickUrl(true);
      };
      el.onload = () => {
        if (typeof el.decode === "function") el.decode().then(() => finish(true), failed);
        else finish(true);
      };
      el.onerror = failed;
      el.src = pickUrl();
    };
    // Wait through the fade before decoding a second full-size image, including on first use.
    let nextTimer = 0;
    let rotateTimer = 0;
    const scheduleNext = () => {
      window.clearTimeout(nextTimer);
      nextTimer = window.setTimeout(() => {
        if (canRotate()) preload();
      }, 1600);
    };
    const rotate = () => {
      if (!canRotate()) return;
      // Keep the last frame if the next image failed or is still decoding.
      if (!ready) return preload();
      ready.classList.add("visible");
      current?.classList.remove("visible");
      current = ready;
      ready = null;
      scheduleNext();
    };
    const startRotation = () => {
      if (rotateTimer || document.hidden) return;
      rotateTimer = window.setInterval(rotate, lowPower ? 60000 : 30000);
    };
    const stopRotation = () => {
      window.clearInterval(rotateTimer);
      rotateTimer = 0;
      window.clearTimeout(nextTimer);
      nextTimer = 0;
    };
    pauseAnime = stopRotation;
    resumeAnime = () => {
      startRotation();
      return current ? scheduleNext() : preload();
    };
    startRotation();
    preload();
  };

  try {
    if (localStorage.getItem("studio-anime-bg") === "1") {
      document.documentElement.classList.add("anime-on");
      bgBtn?.setAttribute("aria-pressed", "true");
      enableAnimeLayer();
    }
  } catch {}

  bgBtn?.addEventListener("click", () => {
    const on = document.documentElement.classList.toggle("anime-on");
    bgBtn.setAttribute("aria-pressed", String(on));
    try {
      localStorage.setItem("studio-anime-bg", on ? "1" : "0");
    } catch {}
    sound.clipClick();
    if (on) enableAnimeLayer();
    else pauseAnime?.();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      pauseAnime?.();
    } else if (document.documentElement.classList.contains("anime-on")) {
      enableAnimeLayer();
    }
  });

  const clockEl = document.getElementById("live-clock");
  const daysEl = document.getElementById("live-days");
  const mottoDaysEl = document.getElementById("motto-days");
  const mottoTermEl = document.getElementById("motto-term");
  const FOUNDED_MS = new Date("2026-05-01T00:00:00+08:00").getTime();
  const cnTimeFmt = (() => {
    try {
      return new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
    } catch {
      return null;
    }
  })();
  let lastMinute = NaN;
  let lastDay = NaN;
  const updateTime = () => {
    const now = new Date();
    const minute = Math.floor(now.getTime() / 60000);
    if (minute === lastMinute) return;
    lastMinute = minute;
    if (clockEl) {
      let timeText = "";
      if (cnTimeFmt) {
        timeText = cnTimeFmt.format(now);
      } else {
        timeText = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      }
      setRollingText(clockEl, timeText, { staggerMs: 28 });
    }
    // The founding timestamp is midnight in Beijing, also the solar term day boundary.
    const day = Math.floor((now.getTime() - FOUNDED_MS) / 86400000);
    if (day === lastDay) return;
    lastDay = day;
    const diff = Math.max(1, day + 1);
    if (daysEl) {
      setRollingText(daysEl, String(diff), { staggerMs: 28 });
      const statDays = document.getElementById("stat-days-num");
      if (statDays) statDays.dataset.countTarget = String(diff);
    }
    if (mottoDaysEl) mottoDaysEl.textContent = String(diff);
    if (mottoTermEl) mottoTermEl.textContent = currentSolarTerm(now);
  };
  updateTime();
  window.setInterval(() => {
    if (!document.hidden) updateTime();
  }, 15000);

  // ==========================================================================
  // 6. Murmur Inline Waline Comments & Friends Email Copy
  // ==========================================================================
  const murmurModal = document.getElementById("modal-murmur");
  const walineUrl = bookModal.dataset.walineServer || "";
  const fillMurmurWaline = async (date: string, slot: HTMLElement): Promise<void> => {
    if (!walineUrl || slot.dataset.loading) return;
    slot.dataset.loading = "true";
    slot.innerHTML = `<p class="pin-waline-state">评论加载中...</p>`;
    try {
      const mod = await loadWaline();
      slot.innerHTML = "";
      mod.init({
        el: `#murmur-wl-${date}`,
        serverURL: walineUrl,
        path: `/murmur/${date}`,
        lang: "zh-CN",
        dark: "html.dark",
        requiredMeta: ["nick", "mail"],
        locale: {
          placeholder: "说点什么…",
          nick: "称呼",
          mail: "邮箱",
          link: "站点",
          submit: "发送",
          sofa: "还没有评论。",
        },
      });
      slot.dataset.loaded = "true";
    } catch {
      slot.innerHTML = `<p class="pin-waline-state is-error">评论加载失败，请检查网络后重试。</p><button type="button" class="pin-waline-retry box lbl">重新加载评论</button>`;
      slot.querySelector<HTMLButtonElement>(".pin-waline-retry")?.addEventListener("click", () => {
        void fillMurmurWaline(date, slot);
      });
    } finally {
      delete slot.dataset.loading;
    }
  };
  murmurModal?.querySelectorAll<HTMLButtonElement>("[data-murmur-cmt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const date = btn.dataset.murmurCmt || "";
      const slot = document.getElementById(`murmur-wl-${date}`);
      if (!slot) return;
      const opening = !slot.classList.contains("open");
      slot.classList.toggle("open", opening);
      btn.setAttribute("aria-expanded", String(opening));
      const label = btn.querySelector("span");
      if (label) label.textContent = opening ? "收起评论" : "展开评论";
      sound.clipClick();

      if (opening && !slot.dataset.loaded && !slot.dataset.loading && walineUrl) {
        void fillMurmurWaline(date, slot);
      }
    });
  });

  // Murmur Photo Gallery Lightbox (supports A/B Prev/Next & Esc/Arrow keys)
  let closeMurmurLightbox: (() => void) | null = null;
  const openMurmurLightbox = (
    items: { src: string; caption: string }[],
    startIndex: number
  ) => {
    if (!items.length) return;
    closeMurmurLightbox?.();
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const hostModal = activeModal;
    if (hostModal) hostModal.inert = true;
    let current = ((startIndex % items.length) + items.length) % items.length;

    const box = document.createElement("div");
    box.className = "book-lightbox murmur-lightbox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "图片预览");

    const fig = document.createElement("figure");
    fig.className = "book-lightbox-frame";
    const imgEl = document.createElement("img");
    imgEl.referrerPolicy = "no-referrer";
    const capEl = document.createElement("figcaption");
    fig.append(imgEl, capEl);
    fig.addEventListener("click", (e) => e.stopPropagation());

    const controls = document.createElement("div");
    controls.className = "book-lightbox-controls";
    controls.addEventListener("click", (e) => e.stopPropagation());

    let counterEl: HTMLSpanElement | null = null;
    if (items.length > 1) {
      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "book-lightbox-nav box lbl";
      prevBtn.dataset.lbPrev = "1";
      prevBtn.setAttribute("aria-label", "上一张");
      prevBtn.textContent = "上一张";

      counterEl = document.createElement("span");
      counterEl.className = "book-lightbox-counter lbl";
      counterEl.dataset.lbCounter = "1";

      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "book-lightbox-nav box lbl";
      nextBtn.dataset.lbNext = "1";
      nextBtn.setAttribute("aria-label", "下一张");
      nextBtn.textContent = "下一张";

      prevBtn.addEventListener("click", () => step(-1));
      nextBtn.addEventListener("click", () => step(1));
      controls.append(prevBtn, counterEl, nextBtn);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "book-lightbox-close box lbl";
    closeBtn.setAttribute("aria-label", "关闭大图");
    closeBtn.textContent = "CLOSE / 关闭";
    controls.append(closeBtn);

    const renderSlide = () => {
      const item = items[current];
      imgEl.src = item.src;
      imgEl.alt = item.caption || "碎碎念附图";
      capEl.textContent = item.caption;
      capEl.style.display = item.caption ? "" : "none";
      if (counterEl) {
        counterEl.textContent = `${current + 1} / ${items.length}`;
      }
    };

    const step = (delta: number) => {
      if (items.length <= 1) return;
      current = (current + delta + items.length) % items.length;
      renderSlide();
      sound.clipClick();
    };

    const close = () => {
      box.remove();
      if (closeMurmurLightbox === close) closeMurmurLightbox = null;
      window.removeEventListener("keydown", onKey, true);
      if (hostModal && activeModal === hostModal) hostModal.inert = false;
      if (previousFocus?.isConnected && previousFocus.getClientRects().length > 0) {
        previousFocus.focus({ preventScroll: true });
      } else if (hostModal) {
        getFocusables(hostModal)[0]?.focus({ preventScroll: true });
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
      } else if (ev.key === "ArrowLeft" && items.length > 1) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        step(-1);
      } else if (ev.key === "ArrowRight" && items.length > 1) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        step(1);
      }
    };

    closeBtn.addEventListener("click", close);
    box.addEventListener("click", close);
    window.addEventListener("keydown", onKey, true);
    renderSlide();
    box.append(fig, controls);
    document.body.appendChild(box);
    closeMurmurLightbox = close;
    closeBtn.focus({ preventScroll: true });
    sound.clipClick();
  };

  murmurModal?.addEventListener("click", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest<HTMLButtonElement>(".pin-photo-btn[data-lightbox-src]");
    if (!btn) return;
    const gallery = btn.closest(".pin-gallery");
    const galleryBtns = gallery
      ? Array.from(gallery.querySelectorAll<HTMLButtonElement>(".pin-photo-btn[data-lightbox-src]"))
      : [btn];
    const items = galleryBtns.map((el) => ({
      src: el.dataset.lightboxSrc || "",
      caption: el.dataset.lightboxCaption || "",
    }));
    const startIdx = Math.max(0, galleryBtns.indexOf(btn));
    openMurmurLightbox(items, startIdx);
  });

  // ==========================================================================
  // 6b. Built-in Paper Archive Search (Posts + Murmurs)
  // ==========================================================================
  const searchInput = document.getElementById("studio-search-input") as HTMLInputElement | null;
  const searchResults = document.getElementById("studio-search-results");
  const searchMeta = document.getElementById("studio-search-meta");
  const SEARCH_INDEX_URL = "/search-index.json";

  interface SearchPost {
    slug: string;
    title: string;
    description: string;
    published: string;
    category: string;
    tags: string[];
    text: string;
  }
  interface SearchMurmur {
    date: string;
    text: string;
  }

  interface PreparedPost extends SearchPost {
    hay: { title: string; description: string; category: string; tags: string[]; text: string };
  }
  interface PreparedMurmur extends SearchMurmur {
    hay: string;
  }

  let searchPosts: PreparedPost[] = [];
  let searchMurmurs: PreparedMurmur[] = [];
  let searchState: "idle" | "loading" | "ready" | "error" = "idle";
  let searchLoad: Promise<string> | null = null;

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  let murmurLocateTimer = 0;
  const locateMurmur = (date: string): void => {
    const modal = modalMap.murmur;
    if (!modal) return;
    const note = Array.from(modal.querySelectorAll<HTMLElement>("[data-murmur-date]")).find(
      (el) => el.dataset.murmurDate === date
    );
    if (!note) return;
    modal.querySelectorAll(".pin-note.is-located").forEach((el) => el.classList.remove("is-located"));
    note.classList.add("is-located");
    window.clearTimeout(murmurLocateTimer);
    // Wait one frame so the pin board has been unfurled before measuring scroll.
    requestAnimationFrame(() => {
      note.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
      murmurLocateTimer = window.setTimeout(() => note.classList.remove("is-located"), 2600);
    });
  };

  const fetchSearchText = (): Promise<string> => {
    if (searchLoad) return searchLoad;
    const request = fetch(SEARCH_INDEX_URL, { headers: { Accept: "application/json" } })
      .then((response) => {
        if (!response.ok) throw new Error(`search index ${response.status}`);
        return response.text();
      })
      .catch((error) => {
        if (searchLoad === request) searchLoad = null;
        throw error;
      });
    searchLoad = request;
    // A hover prefetch may never be awaited; keep its failure off the console.
    request.catch(() => {});
    return request;
  };

  // Warm the index bytes on intent; parsing waits until the search sheet is used.
  const prefetchSearch = (): void => {
    if (searchState === "ready" || searchState === "loading") return;
    void fetchSearchText().catch(() => {});
  };

  const renderSearch = (rawQuery: string) => {
    if (!searchResults || !searchMeta) return;
    if (searchState === "loading") {
      searchMeta.textContent = "正在加载检索档案…";
      searchResults.innerHTML = `<div class="search-empty">正在加载检索档案…</div>`;
      return;
    }
    if (searchState === "error") {
      searchMeta.textContent = "检索数据加载失败，请检查网络后重试";
      searchResults.innerHTML = `
        <button type="button" class="search-card" data-search-retry>
          <div class="search-card-top">
            <span class="search-badge">检索档案</span>
          </div>
          <h3 class="search-card-title">加载失败，点击重试</h3>
          <p class="search-card-excerpt">未能读取搜索索引，请检查网络后再试一次。</p>
        </button>
      `;
      return;
    }
    if (searchState !== "ready") return;
    const q = rawQuery.trim().toLowerCase();

    const postMatches = q
      ? searchPosts.filter(
          (p) =>
            p.hay.title.includes(q) ||
            p.hay.description.includes(q) ||
            p.hay.category.includes(q) ||
            p.hay.tags.some((t) => t.includes(q)) ||
            p.hay.text.includes(q)
        )
      : searchPosts;
    const murmurMatches = q
      ? searchMurmurs.filter((m) => m.date.includes(q) || m.hay.includes(q))
      : searchMurmurs;

    const postLimit = q ? 24 : 12;
    const murmurLimit = q ? 24 : 8;
    const shownPosts = postMatches.slice(0, postLimit);
    const shownMurmurs = murmurMatches.slice(0, murmurLimit);
    const total = postMatches.length + murmurMatches.length;
    const hidden = postMatches.length - shownPosts.length + (murmurMatches.length - shownMurmurs.length);
    const baseMeta = q
      ? `找到 ${total} 条结果 · 随笔 ${postMatches.length} 篇 / 碎碎念 ${murmurMatches.length} 条`
      : `共收录 ${searchPosts.length} 篇随笔 · ${searchMurmurs.length} 条碎碎念（输入关键词搜索全部）`;
    searchMeta.textContent = hidden > 0 ? `${baseMeta} · 先展示前 ${shownPosts.length + shownMurmurs.length} 条` : baseMeta;

    if (!shownPosts.length && !shownMurmurs.length) {
      searchResults.innerHTML = `<div class="search-empty">没有找到与「${esc(rawQuery.trim())}」相关的内容。</div>`;
      return;
    }

    const postCards = shownPosts
      .map((p) => {
        let excerpt = p.description || p.text.slice(0, 86);
        if (q) {
          const idx = p.hay.text.indexOf(q);
          if (idx >= 0) {
            const start = Math.max(0, idx - 24);
            excerpt = (start > 0 ? "…" : "") + p.text.slice(start, start + 96) + "…";
          }
        }
        return `
          <button type="button" class="search-card" data-search-post="${esc(p.slug)}">
            <div class="search-card-top">
              <span class="search-badge">随笔 · 书册</span>
              <span class="lbl" style="color:var(--muted)">${esc(p.published)}</span>
            </div>
            <h3 class="search-card-title">${esc(p.title)}</h3>
            <p class="search-card-excerpt">${esc(excerpt)}</p>
          </button>
        `;
      })
      .join("");

    const murmurCards = shownMurmurs
      .map(
        (m) => `
        <button type="button" class="search-card" data-search-murmur="${esc(m.date)}">
          <div class="search-card-top">
            <span class="search-badge cobalt">碎碎念</span>
            <span class="lbl" style="color:var(--muted)">${esc(m.date)}</span>
          </div>
          <p class="search-card-excerpt">${esc(m.text)}</p>
        </button>
      `
      )
      .join("");

    searchResults.innerHTML = postCards + murmurCards;
  };

  // Results are replaced on each query. Keep one handler on their stable parent.
  searchResults?.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest("[data-search-retry]")) {
      ensureSearchReady(true);
      return;
    }
    const card = event.target.closest<HTMLButtonElement>(".search-card");
    if (!card) return;
    const { searchPost, searchMurmur } = card.dataset;
    if (searchPost !== undefined) {
      openModal("book", card, searchPost);
    } else if (searchMurmur !== undefined) {
      openModal("murmur", card);
      locateMurmur(searchMurmur);
    }
  });

  function ensureSearchReady(retry = false): void {
    if (searchState === "ready" || searchState === "loading") return;
    if (searchState === "error" && !retry) return;
    searchState = "loading";
    renderSearch(searchInput?.value || "");
    fetchSearchText().then(
      (text) => {
        try {
          const raw = JSON.parse(text) as {
            posts?: SearchPost[];
            murmurs?: SearchMurmur[];
          };
          // Precompute lowercase haystacks once instead of on every keystroke.
          searchPosts = (raw.posts || []).map((p) => ({
            ...p,
            hay: {
              title: (p.title || "").toLowerCase(),
              description: (p.description || "").toLowerCase(),
              category: (p.category || "").toLowerCase(),
              tags: (p.tags || []).map((t) => t.toLowerCase()),
              text: (p.text || "").toLowerCase(),
            },
          }));
          searchMurmurs = (raw.murmurs || []).map((m) => ({
            ...m,
            hay: (m.text || "").toLowerCase(),
          }));
          searchState = "ready";
        } catch {
          searchPosts = [];
          searchMurmurs = [];
          searchLoad = null;
          searchState = "error";
        }
        renderSearch(searchInput?.value || "");
      },
      () => {
        searchPosts = [];
        searchMurmurs = [];
        searchState = "error";
        renderSearch(searchInput?.value || "");
      }
    );
  }

  let searchTimer = 0;
  searchInput?.addEventListener("input", () => {
    ensureSearchReady();
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      searchTimer = 0;
      renderSearch(searchInput.value);
    }, 120);
  });

  window.addEventListener("popstate", () => {
    const oldDepth = depth;
    depth = history.state?.studioDepth ?? 0;
    navigating = false;
    cancelPendingLoad();
    const params = new URLSearchParams(location.search);
    const key = params.get("open") || "";
    const jump = requestedSlug;
    const slug = jump ?? (params.get("slug") || undefined);
    if (jump && key === "book") writeRoute(key, jump, true);
    requestedSlug = undefined;

    settleNestedExit();
    closeMurmurLightbox?.();
    const target = modalMap[key];
    if (!(target instanceof HTMLElement)) {
      modalParents.length = 0;
      dismissModal();
      return;
    }
    if (target === activeModal) return;
    const ancestor = modalParents.findIndex((entry) => entry.modal === target);
    if (ancestor >= 0) {
      modalParents.length = ancestor + 1;
      if (key === "book" && jump) bookInst?.openChapterBySlug(jump);
      dismissModal();
      return;
    }
    if (depth < oldDepth) {
      // After a reload the parent may exist in history but not in memory.
      modalParents.length = 0;
      dismissModal();
    }
    loadModal(key, null, slug);
  });

  // Seed one home entry under direct links, but never add entries on reload.
  if (openParam && modalMap[openParam] instanceof HTMLElement) {
    if (!depth) {
      writeRoute("", undefined, true);
      writeRoute(openParam, slugParam);
    }
    loadModal(openParam, null, slugParam);
  }

  const copyBtn = document.getElementById("btn-copy-email");
  const copyToast = document.getElementById("copy-email-toast");
  let copyToastTimer = 0;
  const showCopyToast = () => {
    if (!copyToast) return;
    window.clearTimeout(copyToastTimer);
    copyToast.textContent = "";
    copyToast.classList.remove("show");
    // Restart the enter transition and re-announce the live region on repeated copies.
    void copyToast.offsetWidth;
    copyToast.textContent = "已复制到剪贴板";
    copyToast.classList.add("show");
    copyToastTimer = window.setTimeout(() => {
      copyToast.classList.remove("show");
    }, 2200);
  };
  copyBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText("chenhui2422.xu@gmail.com");
      sound.copyGlint();
      showCopyToast();
    } catch {
      sound.clipClick();
      window.location.href = "mailto:chenhui2422.xu@gmail.com";
    }
  });

  const ghChart = document.querySelector<HTMLImageElement>("[data-ghchart]");
  if (ghChart) {
    const ghPanel = ghChart.closest(".gh-panel");
    ghChart.addEventListener("error", () => ghPanel?.classList.add("is-fallback"));
    ghChart.addEventListener("load", () => {
      if (ghChart.naturalWidth > 0) ghPanel?.classList.remove("is-fallback");
    });
    if (ghChart.complete && ghChart.naturalWidth === 0) ghPanel?.classList.add("is-fallback");
  }

  if (!reducedMotion) setTimeout(() => clothesline.sendBreezeWave(0.7), 280);

  const netConn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  const saveData = Boolean(netConn?.saveData);

  // Fetch on entry, but keep pagination and player setup off a moving pointer's path.
  const dwellMs = 140;
  let warmTimer = 0;
  let intentId = 0;
  const onIntent = (event: PointerEvent | FocusEvent) => {
    if (!(event.target instanceof Element)) return;
    const trigger = event.target.closest<HTMLElement>(".hanger, [data-open-modal]");
    if (!trigger) return;
    const hovering = event.type === "pointerover";
    if (hovering && event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget)) return;

    const intent = ++intentId;
    window.clearTimeout(warmTimer);
    const styles = loadModalsCss();
    const key = trigger.dataset.action ?? trigger.dataset.openModal;
    if (key === "search") {
      if (!saveData) prefetchSearch();
      return;
    }
    if (saveData || (key !== "book" && key !== "vinyl")) return;
    if (key === "book") sound.prepareBook();
    if (key === "book" ? bookPromise : vinylPromise) return;

    // A press or keyboard focus always bypasses the hover delay. The actual
    // open action shares these promises and handles retries and error messages.
    const warmEngine = () => {
      const engine = key === "book" ? ensureBook(hovering) : ensureVinyl();
      void engine.catch(() => {});
    };
    if (!hovering) {
      warmEngine();
      return;
    }

    const entered = performance.now();
    const whenStill = () => {
      // A slow prefetch can finish after the visitor has entered another control.
      if (intent !== intentId || document.hidden || !trigger.matches(":hover")) return;
      if (key === "book" ? bookPromise : vinylPromise) return;
      const remaining = dwellMs - (performance.now() - Math.max(entered, lastActivityTs));
      if (remaining > 0) warmTimer = window.setTimeout(whenStill, Math.ceil(remaining));
      else warmEngine();
    };
    const resources = key === "book"
      ? Promise.all([styles, loadBookModule()])
      : Promise.all([ensureVinylCss(), loadVinylModule()]);
    void resources.then(([styled]) => {
      if (styled) whenStill();
    }).catch(() => {});
  };
  document.addEventListener("pointerover", onIntent, { passive: true });
  document.addEventListener("pointerdown", onIntent, { passive: true });
  document.addEventListener("focusin", onIntent);

  document.dispatchEvent(new Event("studio-ready"));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initStudio);
} else {
  initStudio();
}
