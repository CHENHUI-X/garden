/**
 * CHENHUI Studio Homepage Main Orchestrator (Performance-tuned Single-rAF Build).
 * - Single unified requestAnimationFrame loop driving Canvas clothesline + dust + magnetic cursor.
 * - Pre-baked static 128x128 paper grain PNG tile in CSS (zero runtime canvas or SVG lag).
 * - Pure GPU-composited FLIP transform modal open/close & lazy code-split Book/Vinyl engines.
 * - Pointer target & rect caching (avoids redundant closest()/getBoundingClientRect() walks).
 */
import { StudioSound } from "./studio-sound";
import { ClotheslineEngine } from "./clothesline-physics";
import type { BookEngine } from "./book-engine";
import type { VinylPlayerEngine } from "./vinyl-player";
import { setRollingText, rollStatNumber } from "./rolling-digits";
import modalsCssUrl from "../styles/clothesline-modals.css?url";
import { lowPower } from "./quality";
import { currentSolarTerm } from "./solar-term";

// The WebGL gaze rig is heavy (shaders + textures) and is never used on low-power
// or touch devices, so keep it out of the first-paint chunk and load it on demand.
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

function initGaze(root: HTMLElement): void {
  void loadGaze()
    .then((mod) => mod.initGazeAvatars(root))
    .catch(() => {});
}

function setGazePaused(root: HTMLElement, paused: boolean): void {
  gazeModule?.setGazeAvatarsPaused(root, paused);
}

let modalsCssPromise: Promise<void> | null = null;
let modalsCssReady = false;

/** 弹窗样式按需加载，避免首屏下载/解析整块弹窗 CSS。 */
function ensureModalsCss(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  const existing = document.getElementById("studio-modals-css") as HTMLLinkElement | null;
  if (existing?.dataset.loaded === "1" || existing?.sheet) {
    modalsCssReady = true;
    return Promise.resolve();
  }
  if (!modalsCssPromise) {
    modalsCssPromise = new Promise<void>((resolve) => {
      const link = existing ?? document.createElement("link");
      link.id = "studio-modals-css";
      link.rel = "stylesheet";
      link.href = modalsCssUrl;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        link.dataset.loaded = "1";
        modalsCssReady = true;
        resolve();
      };
      link.addEventListener("load", finish, { once: true });
      link.addEventListener("error", finish, { once: true });
      window.setTimeout(finish, 1500);
      if (!existing) document.head.appendChild(link);
    });
  }
  return modalsCssPromise;
}

function ensureWalineCss(): void {
  if (document.getElementById("studio-waline-css")) return;
  const link = document.createElement("link");
  link.id = "studio-waline-css";
  link.rel = "stylesheet";
  link.href = "https://cdn.jsdelivr.net/npm/@waline/client@3/dist/waline.css";
  document.head.appendChild(link);
}

function initStudio(): void {
  const stage = document.getElementById("clothesline-stage");
  const ropeCanvas = document.getElementById("rope-canvas") as HTMLCanvasElement | null;
  const bookModal = document.getElementById("modal-book");
  if (!stage || !ropeCanvas || !bookModal) return;

  // The static portrait is already painted; compile the gaze shader after the
  // first idle window so it never delays the first frame. Low-memory devices
  // and touch screens (no cursor to track) keep the static image.
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const bootGaze = () => {
    if (!lowPower && finePointer && !activeModal) initGaze(stage);
  };
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(bootGaze, { timeout: lowPower ? 1400 : 600 });
  } else {
    setTimeout(bootGaze, lowPower ? 600 : 150);
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sound = new StudioSound();

  // ==========================================================================
  // 1. Custom Magnetic Cursor (interpolated inside unified rAF loop!)
  // ==========================================================================
  const cursorEl = document.getElementById("studio-cursor");
  const cursorTop = cursorEl?.querySelector<HTMLElement>("[data-cursor-top]");
  const cursorSub = cursorEl?.querySelector<HTMLElement>("[data-cursor-sub]");

  let mx = window.innerWidth * 0.5;
  let my = window.innerHeight * 0.5;
  let cx = mx;
  let cy = my;
  let cursorVisible = false;
  let cursorActive = false;
  let cursorMode = "default";
  let lastPointerTarget: EventTarget | null = null;

  const setCursorState = (
    mode: "default" | "rope" | "open" | "book" | "btn",
    topText = "OPEN",
    subText = "展开"
  ) => {
    if (!cursorEl) return;
    if (mode !== cursorMode) {
      cursorEl.classList.remove("is-rope", "is-open", "is-book", "is-btn");
      if (mode !== "default") cursorEl.classList.add(`is-${mode}`);
      cursorMode = mode;
    }
    if (mode === "open" || mode === "book") {
      if (cursorTop && cursorTop.textContent !== topText) cursorTop.textContent = topText;
      if (cursorSub && cursorSub.textContent !== subText) cursorSub.textContent = subText;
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
          cursorEl.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
          cursorVisible = true;
          cursorEl.classList.remove("is-hidden");
        }
        wakeMainLoop();
        // Only walk DOM when target element actually changes!
        if (e.target !== lastPointerTarget) {
          lastPointerTarget = e.target;
          const target = e.target as HTMLElement | null;
          const overEditable = Boolean(target?.closest("input, textarea, [contenteditable='true']"));
          cursorEl.classList.toggle("is-hidden", overEditable);
          if (overEditable) return;
          if (
            target?.closest(
              "button, a, .toc-entry"
            ) &&
            !target.closest(".hanger")
          ) {
            setCursorState("btn");
          } else if (activeModal && !target?.closest(".hanger")) {
            setCursorState("default");
          }
        }
      },
      { passive: true }
    );

    document.addEventListener("pointerleave", () => {
      cursorVisible = false;
      cursorEl.classList.add("is-hidden");
    });
  }

  // ==========================================================================
  // 2. Lazy Engines: Code-split Book Reader & Vinyl Player + Canvas Clothesline
  // ==========================================================================
  const vinylModal = document.getElementById("modal-vinyl");
  let bookInst: BookEngine | null = null;
  let bookPromise: Promise<BookEngine> | null = null;
  let vinylInst: VinylPlayerEngine | null = null;
  let vinylPromise: Promise<VinylPlayerEngine | null> | null = null;

  const ensureBook = (): Promise<BookEngine> => {
    if (bookInst) return Promise.resolve(bookInst);
    if (!bookPromise) {
      bookPromise = import("./book-engine").then(
        ({ BookEngine: BookCls }) => {
          bookInst = new BookCls(bookModal, sound);
          return bookInst;
        },
        (err) => {
          bookPromise = null;
          throw err;
        }
      );
    }
    return bookPromise;
  };

  const ensureVinyl = (): Promise<VinylPlayerEngine | null> => {
    if (!vinylModal) return Promise.resolve(null);
    if (vinylInst) return Promise.resolve(vinylInst);
    if (!vinylPromise) {
      vinylPromise = import("./vinyl-player").then(
        async ({ VinylPlayerEngine: VinylCls, ensureVinylCss }) => {
          await ensureVinylCss();
          vinylInst = new VinylCls(vinylModal, sound);
          return vinylInst;
        },
        (err) => {
          vinylPromise = null;
          throw err;
        }
      );
    }
    return vinylPromise;
  };

  document.querySelector<HTMLButtonElement>("[data-mini-toggle]")?.addEventListener("click", async (e) => {
    e.stopPropagation();
    const v = await ensureVinyl();
    v?.togglePlay();
  });

  let activeModal: HTMLElement | null = null;
  let returnToModalKey: string | null = null;
  let lastTriggerEl: HTMLElement | null = null;
  let lastFocusEl: HTMLElement | null = null;
  let nestedFocusEl: HTMLElement | null = null;
  let modalAnimating = false;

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
      (el) => el.getClientRects().length > 0
    );

  const isVisibleEl = (el: HTMLElement | null): el is HTMLElement =>
    Boolean(el?.isConnected && el.getClientRects().length > 0);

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
    onCursorState: (mode, top, sub) => {
      if (!activeModal) setCursorState(mode, top, sub);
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

    const dt = Math.min(0.032, (now - lastFrameTs) / 1000 || 0.016);
    lastFrameTs = now;

    // After a quiet spell, drop the pointer so the dot grid stops waking dots,
    // and let physics settle without wind before the loop goes to sleep.
    const idleMode = now - lastActivityTs > (lowPower ? 1200 : 2000);
    if (idleMode && !idleCleared) {
      idleCleared = true;
      clothesline.clearPointer();
    }

    // 1) Clothesline physics + dust + canvas (automatically pauses when modal open).
    // Low-memory devices step at 60Hz; the rope swing is slow enough that this is invisible.
    if (!activeModal && (!lowPower || now - lastTickTs >= 16)) {
      const tickDt = lowPower
        ? Math.min(0.032, (now - (lastTickTs || now - 16)) / 1000 || 0.016)
        : dt;
      lastTickTs = now;
      clothesline.tick(tickDt, now, idleMode);
    }

    // 2) Magnetic cursor (only writes style when delta > 0.2px)
    let cursorMoving = false;
    if (cursorActive && cursorVisible && cursorEl) {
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
    let curRx = 0;
    let curRy = 0;
    let tgtRx = 0;
    let tgtRy = 0;
    let tiltRaf = 0;
    let lastTs = 0;

    const stepTilt = (now: number) => {
      tiltRaf = 0;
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
      dossierCard.addEventListener(
        "pointerenter",
        () => {
          dossierRect = dossierCard.getBoundingClientRect();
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
          dossierCard.style.setProperty("--px", `${(nx * 100).toFixed(1)}%`);
          dossierCard.style.setProperty("--py", `${(ny * 100).toFixed(1)}%`);
          dossierCard.classList.add("is-hovering");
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

  function openModal(key: string, sourceEl?: HTMLElement | null, slug?: string): void {
    const modal = modalMap[key];
    if (!modal || modalAnimating) return;
    // 弹窗样式未就绪时先等 CSS，避免打开瞬间出现无样式内容
    if (!modalsCssReady) {
      modalAnimating = true;
      void ensureModalsCss().then(() => {
        modalAnimating = false;
        openModal(key, sourceEl, slug);
      });
      return;
    }
    if (key === "vinyl" && !vinylInst) {
      modalAnimating = true;
      void ensureVinyl().then(
        (v) => {
          modalAnimating = false;
          if (v) openModal(key, sourceEl, slug);
        },
        () => {
          modalAnimating = false;
        }
      );
      return;
    }
    // Remember where focus came from so closing the dialog can restore it.
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!activeModal) {
      const fromActive = activeEl && activeEl !== document.body ? focusTarget(activeEl) : null;
      lastFocusEl = fromActive ?? focusTarget(sourceEl ?? null);
      nestedFocusEl = null;
    } else if (activeModal !== modal) {
      if (activeEl && activeEl !== document.body) nestedFocusEl = activeEl;
    }

    if (activeModal && activeModal !== modal) {
      if (activeModal === modalMap.about) {
        setGazePaused(activeModal, true);
      } else if (activeModal === bookModal) {
        bookInst?.cancelActiveTurn();
      }
      // Remember if vinyl turntable was opened from inside the Book so closing returns to the Book!
      if (key === "vinyl" && activeModal === bookModal) {
        returnToModalKey = "book";
      } else {
        returnToModalKey = null;
      }
      activeModal.classList.remove("is-open");
      if (
        document.activeElement instanceof HTMLElement &&
        activeModal.contains(document.activeElement)
      ) {
        document.activeElement.blur();
      }
      activeModal.setAttribute("aria-hidden", "true");
    } else if (key !== "vinyl") {
      returnToModalKey = null;
    }

    modalAnimating = true;
    activeModal = modal;
    lastTriggerEl = sourceEl || null;
    clothesline.setPaused(true);
    setGazePaused(stage, true);
    setCursorState("default");
    sound.sheetSlide(true);

    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    setBackgroundInert(true);
    if (key !== "search") {
      // Move focus into the dialog; search keeps its own input focus below.
      getFocusables(modal)[0]?.focus({ preventScroll: true });
    }

    if (key === "book") {
      void ensureBook().then((b) => {
        if (activeModal !== bookModal) return;
        // Pages are usually pre-built during idle; if not, build now so the
        // cover is painted in the same frame instead of showing a blank spread.
        b.rebuild(false);
        if (slug) b.openChapterBySlug(slug);
      });
    } else if (key === "about") {
      if (!lowPower && finePointer) initGaze(modal);
      setGazePaused(modal, false);
      runCountUp(modal);
    } else if (key === "search") {
      ensureSearchReady();
      const input = document.getElementById("studio-search-input") as HTMLInputElement | null;
      setTimeout(() => input?.focus(), 60);
    } else if (key === "vinyl") {
      void ensureVinyl().then((v) => {
        // Fetch may start now; the DOM render waits for the FLIP to finish.
        v?.holdRenderFor(reducedMotion ? 0 : 480);
        v?.ensureLoaded();
        v?.syncMiniDockVisibility();
      });
    }
    vinylInst?.syncMiniDockVisibility();

    if (reducedMotion) {
      modalAnimating = false;
      return;
    }

    // Pure GPU transform FLIP from clicked artifact center -> full screen
    let fromTx = 0;
    let fromTy = 28;
    let fromScale = 0.94;
    if (sourceEl) {
      const r = sourceEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      fromTx = (r.left + r.width * 0.5 - vw * 0.5) * 0.42;
      fromTy = (r.top + r.height * 0.5 - vh * 0.5) * 0.42;
      fromScale = Math.max(0.28, Math.min(0.62, r.width / vw));
    }

    const anim = modal.animate(
      [
        {
          opacity: 0,
          transform: `translate3d(${fromTx.toFixed(1)}px, ${fromTy.toFixed(1)}px, 0) scale(${fromScale.toFixed(3)})`,
        },
        {
          opacity: 1,
          transform: "translate3d(0, 0, 0) scale(1)",
        },
      ],
      {
        duration: 460,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "both",
      }
    );

    anim.onfinish = () => {
      anim.cancel();
      modalAnimating = false;
    };
  }

  function closeActiveModal(): void {
    if (!activeModal || modalAnimating) return;
    const modal = activeModal;
    modalAnimating = true;
    sound.sheetSlide(false);

    const finish = () => {
      if (modal === bookModal) {
        bookInst?.cancelActiveTurn();
      }
      modal.classList.remove("is-open");
      if (
        document.activeElement instanceof HTMLElement &&
        modal.contains(document.activeElement)
      ) {
        document.activeElement.blur();
      }
      modal.setAttribute("aria-hidden", "true");
      if (modal === modalMap.about) {
        setGazePaused(modal, true);
      }
      activeModal = null;
      modalAnimating = false;

      if (modal === vinylModal && returnToModalKey === "book") {
        returnToModalKey = null;
        bookModal.classList.add("is-open");
        bookModal.setAttribute("aria-hidden", "false");
        activeModal = bookModal;
        vinylInst?.syncMiniDockVisibility();
        // Stay inert: the book is still open underneath.
        const target = isVisibleEl(nestedFocusEl) ? nestedFocusEl : (getFocusables(bookModal)[0] ?? null);
        target?.focus({ preventScroll: true });
        return;
      }

      setBackgroundInert(false);
      clothesline.setPaused(false);
      setGazePaused(stage, false);
      clothesline.sendBreezeWave(0.5);
      wakeMainLoop();
      vinylInst?.syncMiniDockVisibility();
      if (isVisibleEl(lastFocusEl)) lastFocusEl.focus({ preventScroll: true });
      if (window.location.search) {
        try {
          window.history.replaceState(null, "", "/");
        } catch {
          // ignore
        }
      }
    };

    if (reducedMotion) {
      finish();
      return;
    }

    let toTx = 0;
    let toTy = 24;
    let toScale = 0.94;
    if (lastTriggerEl) {
      const r = lastTriggerEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      toTx = (r.left + r.width * 0.5 - vw * 0.5) * 0.42;
      toTy = (r.top + r.height * 0.5 - vh * 0.5) * 0.42;
      toScale = Math.max(0.28, Math.min(0.62, r.width / vw));
    }

    const anim = modal.animate(
      [
        { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
        {
          opacity: 0,
          transform: `translate3d(${toTx.toFixed(1)}px, ${toTy.toFixed(1)}px, 0) scale(${toScale.toFixed(3)})`,
        },
      ],
      {
        duration: 340,
        easing: "cubic-bezier(0.4, 0, 0.2, 1)",
        fill: "both",
      }
    );

    anim.onfinish = () => {
      anim.cancel();
      finish();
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
      openModal(target, hanger || btn);
    });
  });

  window.addEventListener("keydown", (e) => {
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
    if (e.key === "Escape" && activeModal) {
      e.preventDefault();
      closeActiveModal();
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (activeModal === bookModal) {
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        bookInst?.step(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        bookInst?.step(-1);
      }
      return;
    }
    if (!activeModal) {
      if (e.key === "/") {
        e.preventDefault();
        openModal("search", null);
      } else if (e.key.toLowerCase() === "m" || e.key === "5") {
        e.preventDefault();
        openModal("vinyl", stage.querySelector('.hanger[data-action="vinyl"]'));
      } else if (e.key === "1") openModal("about", stage.querySelector('.hanger[data-action="about"]'));
      else if (e.key === "2" || e.key.toLowerCase() === "b") openModal("book", stage.querySelector('.hanger[data-action="book"]'));
      else if (e.key === "3") openModal("murmur", stage.querySelector('.hanger[data-action="murmur"]'));
      else if (e.key === "4") openModal("friends", stage.querySelector('.hanger[data-action="friends"]'));
    }
  });

  // ==========================================================================
  // 5. Top Bar Controls: Theme, Sound, Optional Anime BG, Live Clock
  // ==========================================================================
  const themeBtn = document.getElementById("btn-theme");
  const syncThemeBtn = () => {
    const isDark = document.documentElement.classList.contains("dark");
    themeBtn?.setAttribute("aria-pressed", String(isDark));
    const lbl = themeBtn?.querySelector<HTMLElement>(".ctrl-label");
    if (lbl) lbl.textContent = isDark ? "台灯" : "晴日";
    clothesline.syncTheme();
    vinylInst?.syncMiniDockVisibility();
  };
  syncThemeBtn();

  themeBtn?.addEventListener("click", () => {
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
  });

  const soundBtn = document.getElementById("btn-sound");
  const syncSoundBtn = () => {
    soundBtn?.setAttribute("aria-pressed", String(sound.enabled));
    const lbl = soundBtn?.querySelector<HTMLElement>(".ctrl-label");
    if (lbl) lbl.textContent = sound.enabled ? "声效开" : "静音";
  };
  syncSoundBtn();

  soundBtn?.addEventListener("click", () => {
    sound.toggle();
    syncSoundBtn();
  });

  const bgBtn = document.getElementById("btn-anime-bg");
  let animeBooted = false;
  const enableAnimeLayer = () => {
    if (animeBooted) return;
    animeBooted = true;
    const imgA = document.getElementById("studio-bg-a") as HTMLImageElement | null;
    const imgB = document.getElementById("studio-bg-b") as HTMLImageElement | null;
    if (!imgA || !imgB) return;
    const pickUrl = (fallback = false) => {
      const portrait = window.innerHeight > window.innerWidth;
      if (fallback) return `https://api.horosama.com/random.php?_t=${Date.now()}`;
      return (portrait ? "https://api.yppp.net/pe.php" : "https://api.yppp.net/pc.php") + "?_t=" + Date.now();
    };
    const load = (el: HTMLImageElement, cb?: () => void) => {
      let triedFallback = false;
      el.decoding = "async";
      el.setAttribute("fetchpriority", "low");
      const done = () => {
        cb?.();
        el.onload = null;
        el.onerror = null;
      };
      el.onload = () => {
        // 解码完成后再切换可见，避免整屏图片解码阻塞合成帧
        if (typeof el.decode === "function") {
          el.decode().then(done, done);
        } else {
          done();
        }
      };
      el.onerror = () => {
        if (!triedFallback) {
          triedFallback = true;
          el.src = pickUrl(true);
        } else {
          el.onerror = null;
        }
      };
      el.src = pickUrl(false);
    };
    load(imgA, () => {
      imgA.classList.add("visible");
      load(imgB);
    });
    let cur = "a";
    window.setInterval(() => {
      if (!document.documentElement.classList.contains("anime-on") || document.hidden) return;
      // The wallpaper sits behind an opaque modal: don't fetch/decode full-screen
      // art that nobody can see.
      if (activeModal || document.querySelector(".book-lightbox")) return;
      if (cur === "a") {
        imgB.classList.add("visible");
        imgA.classList.remove("visible");
        cur = "b";
        setTimeout(() => {
          if (document.documentElement.classList.contains("anime-on") && !document.hidden && !activeModal) load(imgA);
        }, 1600);
      } else {
        imgA.classList.add("visible");
        imgB.classList.remove("visible");
        cur = "a";
        setTimeout(() => {
          if (document.documentElement.classList.contains("anime-on") && !document.hidden && !activeModal) load(imgB);
        }, 1600);
      }
    }, lowPower ? 60000 : 30000);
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
  const updateTime = () => {
    if (clockEl) {
      let timeText = "";
      if (cnTimeFmt) {
        timeText = cnTimeFmt.format(new Date());
      } else {
        const d = new Date();
        timeText = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      }
      setRollingText(clockEl, timeText, { staggerMs: 28 });
    }
    const diff = Math.max(1, Math.floor((Date.now() - FOUNDED_MS) / 86400000) + 1);
    if (daysEl) {
      setRollingText(daysEl, String(diff), { staggerMs: 28 });
      const statDays = document.getElementById("stat-days-num");
      if (statDays) statDays.dataset.countTarget = String(diff);
    }
    if (mottoDaysEl) mottoDaysEl.textContent = String(diff);
    if (mottoTermEl) mottoTermEl.textContent = currentSolarTerm(new Date());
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
  let walineModPromise: Promise<{ init: (opts: Record<string, unknown>) => void }> | null = null;

  murmurModal?.querySelectorAll<HTMLButtonElement>("[data-murmur-cmt]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const date = btn.dataset.murmurCmt || "";
      const slot = document.getElementById(`murmur-wl-${date}`);
      if (!slot) return;
      const opening = !slot.classList.contains("open");
      slot.classList.toggle("open", opening);
      btn.setAttribute("aria-expanded", String(opening));
      sound.clipClick();

      if (opening && !slot.dataset.loaded && walineUrl) {
        ensureWalineCss();
        slot.innerHTML = `<p style="font-size:12px;color:var(--muted)">评论加载中...</p>`;
        try {
          if (!walineModPromise) {
            walineModPromise = import(/* @vite-ignore */ "https://cdn.jsdelivr.net/npm/@waline/client@3/dist/waline.js");
          }
          const mod = await walineModPromise;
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
          slot.innerHTML = `<p style="font-size:12px;color:var(--accent)">评论服务连接超时，请稍后再试。</p>`;
        }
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
      if (previousFocus?.isConnected && previousFocus.getClientRects().length > 0) {
        previousFocus.focus({ preventScroll: true });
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
  const searchDataEl = document.getElementById("studio-search-data");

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

  let searchData: { posts: SearchPost[]; murmurs: SearchMurmur[] } = { posts: [], murmurs: [] };
  let searchReady = false;

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const renderSearch = (rawQuery: string) => {
    if (!searchResults || !searchMeta) return;
    const q = rawQuery.trim().toLowerCase();

    const matchedPosts = searchData.posts.filter((p) => {
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        p.text.toLowerCase().includes(q)
      );
    });

    const matchedMurmurs = searchData.murmurs.filter((m) => {
      if (!q) return true;
      return m.date.includes(q) || m.text.toLowerCase().includes(q);
    });

    const total = matchedPosts.length + matchedMurmurs.length;
    searchMeta.textContent = q
      ? `找到 ${total} 条结果 · 随笔 ${matchedPosts.length} 篇 / 碎碎念 ${matchedMurmurs.length} 条`
      : `共收录 ${searchData.posts.length} 篇随笔 · ${searchData.murmurs.length} 条碎碎念`;

    if (total === 0) {
      searchResults.innerHTML = `<div class="search-empty">没有找到与「${esc(rawQuery.trim())}」相关的内容。</div>`;
      return;
    }

    const postCards = matchedPosts
      .map((p) => {
        let excerpt = p.description || p.text.slice(0, 86);
        if (q) {
          const idx = p.text.toLowerCase().indexOf(q);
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

    const murmurCards = matchedMurmurs
      .map(
        (m) => `
        <button type="button" class="search-card" data-search-murmur="1">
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

    searchResults.querySelectorAll<HTMLButtonElement>("[data-search-post]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slug = btn.dataset.searchPost || "";
        modalAnimating = false;
        openModal("book", null, slug);
      });
    });

    searchResults.querySelectorAll<HTMLButtonElement>("[data-search-murmur]").forEach((btn) => {
      btn.addEventListener("click", () => {
        modalAnimating = false;
        openModal("murmur", null);
      });
    });
  };

  function ensureSearchReady(): void {
    if (searchReady) return;
    searchReady = true;
    if (searchDataEl?.textContent) {
      try {
        searchData = JSON.parse(searchDataEl.textContent);
      } catch {
        // ignore
      }
    }
    renderSearch(searchInput?.value || "");
  }

  let searchTimer = 0;
  searchInput?.addEventListener("input", () => {
    ensureSearchReady();
    // 防抖：每次按键都对全文做 toLowerCase + 过滤 + 重建 innerHTML 成本较高
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      searchTimer = 0;
      renderSearch(searchInput.value);
    }, 120);
  });

  // Auto-open modal when arriving via deep link (/?open=murmur, /posts/..., /about, etc.)
  const params = new URLSearchParams(window.location.search);
  const openParam = params.get("open");
  const slugParam = params.get("slug") || undefined;
  if (openParam && modalMap[openParam]) {
    requestAnimationFrame(() => openModal(openParam, null, slugParam));
  }

  const copyBtn = document.getElementById("btn-copy-email");
  const copyToast = document.getElementById("copy-email-toast");
  copyBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText("chenhui2422.xu@gmail.com");
      sound.copyGlint();
      copyToast?.classList.add("show");
      setTimeout(() => copyToast?.classList.remove("show"), 2000);
    } catch {
      sound.clipClick();
      window.location.href = "mailto:chenhui2422.xu@gmail.com";
    }
  });

  if (!reducedMotion) setTimeout(() => clothesline.sendBreezeWave(0.7), 280);

  // 弹窗 CSS：仅在首次悬停可交互元素时预取，空闲时兜底；不阻塞首屏
  const prefetchModals = () => { void ensureModalsCss(); };
  const onModalsIntent = (e: Event) => {
    if ((e.target as Element | null)?.closest("button, a, .hanger, [data-open-modal]")) {
      document.removeEventListener("pointerover", onModalsIntent);
      prefetchModals();
    }
  };
  document.addEventListener("pointerover", onModalsIntent, { passive: true });
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(prefetchModals, { timeout: 2200 });
  } else {
    window.setTimeout(prefetchModals, 1400);
  }

  // 首次点击前预热音频上下文：new AudioContext() 在部分设备上要 ~100ms，
  // 放在 click 处理器里会拖慢首次开窗。悬停意图 / 滚动时提前建好。
  let audioWarmed = false;
  const warmAudio = () => {
    if (audioWarmed) return;
    audioWarmed = true;
    sound.warm();
  };
  const onAudioIntent = (e: Event) => {
    if ((e.target as Element | null)?.closest("button, a, .hanger, [data-open-modal]")) {
      document.removeEventListener("pointerover", onAudioIntent);
      warmAudio();
    }
  };
  document.addEventListener("pointerover", onAudioIntent, { passive: true });
  window.addEventListener("scroll", warmAudio, { once: true, passive: true });
  if (window.matchMedia("(hover: none)").matches) {
    // 触屏没有 hover 意图；等首屏动画结束后再预热，避免和入场动画抢主线程
    window.setTimeout(() => {
      if ("requestIdleCallback" in window) window.requestIdleCallback(warmAudio, { timeout: 1800 });
      else warmAudio();
    }, 2200);
  }

  // 留声机引擎与样式：悬停/点按入口或空闲时预取；低功耗、省流与慢速网络
  // 交给首次点击时的动态 import，避免首屏白付 27.6KB JS + 20.2KB CSS。
  const netConn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  const prefetchVinyl = () => { void ensureVinyl(); };
  const onVinylIntent = (e: Event) => {
    if (
      (e.target as Element | null)?.closest(
        '[data-action="vinyl"], [data-open-modal="vinyl"], [data-mini-toggle]'
      )
    ) {
      document.removeEventListener("pointerover", onVinylIntent);
      document.removeEventListener("pointerdown", onVinylIntent);
      prefetchVinyl();
    }
  };
  document.addEventListener("pointerover", onVinylIntent, { passive: true });
  document.addEventListener("pointerdown", onVinylIntent, { passive: true });
  if (!lowPower && !netConn?.saveData && (!netConn?.effectiveType || netConn.effectiveType === "4g")) {
    window.setTimeout(() => {
      if ("requestIdleCallback" in window) window.requestIdleCallback(prefetchVinyl, { timeout: 2000 });
      else prefetchVinyl();
    }, 2600);
  }

  // 书册引擎与分页：悬停/点按先取模块，空闲时把页面预先排好（低功耗档延后但不再跳过），
  // 首次打开直接显示封面，不再出现空白书页。
  const prefetchBook = () => { void ensureBook(); };
  const onBookIntent = (e: Event) => {
    if (
      (e.target as Element | null)?.closest(
        '[data-action="book"], [data-open-modal="book"]'
      )
    ) {
      document.removeEventListener("pointerover", onBookIntent);
      document.removeEventListener("pointerdown", onBookIntent);
      prefetchBook();
    }
  };
  document.addEventListener("pointerover", onBookIntent, { passive: true });
  document.addEventListener("pointerdown", onBookIntent, { passive: true });
  if (!lowPower && !netConn?.saveData) {
    window.setTimeout(() => {
      const prebuild = () => {
        void ensureBook().then((b) => {
          if (!activeModal) b.rebuild(false);
        });
      };
      if ("requestIdleCallback" in window) {
        window.requestIdleCallback(prebuild, { timeout: 2000 });
      } else {
        prebuild();
      }
    }, 3000);
  }

  document.dispatchEvent(new Event("studio-ready"));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initStudio);
} else {
  initStudio();
}
