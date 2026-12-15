// Keep a short tap visible for one press cycle without delaying its action.
let held: HTMLElement | null = null;
let pointer = -1;
let started = 0;
let timer = 0;

function release() {
  clearTimeout(timer);
  held?.removeAttribute("data-press");
  held = null;
  pointer = -1;
}

document.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  release();
  if (event.pointerType === "mouse" || !(event.target instanceof Element)) return;
  const control = event.target.closest<HTMLElement>(".box, .ctrl-btn, .quick-pill, .book-tab, .mobile-turn-btn, .hw-chip, .vinyl-pane-tab");
  if (!control || control.matches(':disabled, [aria-disabled="true"]')) return;
  held = control;
  pointer = event.pointerId;
  started = event.timeStamp;
  held.setAttribute("data-press", "");
});

document.addEventListener("pointerup", (event) => {
  if (event.pointerId !== pointer) return;
  const remaining = 95 - (event.timeStamp - started);
  if (remaining > 0) timer = window.setTimeout(release, remaining);
  else release();
});

document.addEventListener("pointercancel", (event) => {
  if (event.pointerId === pointer) release();
});
window.addEventListener("blur", release);
window.addEventListener("pagehide", release);

export {};
