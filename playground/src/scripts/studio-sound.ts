// Offline renders of the original synthesizer. Preloading the 1.4 KB click
// also lets the browser prepare media playback off the interaction path.
export class StudioSound {
  private click = new Audio("/sounds/clipClick.mp3");
  private effect?: HTMLAudioElement;
  private flip?: HTMLAudioElement;
  private ambience?: HTMLAudioElement;
  private lastNotchTs = 0;
  public enabled = true;

  constructor() {
    try {
      const saved = localStorage.getItem("studio-sound");
      if (saved !== null) this.enabled = saved === "on";
    } catch {
      // ignore storage errors
    }
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem("studio-sound", this.enabled ? "on" : "off");
    } catch {
      // ignore
    }
    if (this.enabled) {
      this.clipClick();
    } else {
      this.click.pause();
      this.effect?.pause();
      this.flip?.pause();
      this.setVinylAmbience(false);
    }
    return this.enabled;
  }

  private start(player: HTMLAudioElement): void {
    player.play().catch((error) => {
      // Rapid input may replace a pending effect. Autoplay can also be blocked.
      if (error.name !== "AbortError" && error.name !== "NotAllowedError") {
        console.warn("Studio sound unavailable", error);
      }
    });
  }

  private play(name: string, rate = 1, volume = 1): void {
    if (!this.enabled || document.hidden) return;
    const player = this.effect ??= new Audio();
    const src = `/sounds/${name}.mp3`;
    if (player.getAttribute("src") !== src) player.src = src;
    else if (player.currentTime) player.currentTime = 0;
    player.preservesPitch = false;
    player.playbackRate = rate;
    player.volume = volume;
    this.start(player);
  }

  public clipClick(): void {
    if (!this.enabled || document.hidden) return;
    if (this.click.currentTime) this.click.currentTime = 0;
    this.start(this.click);
  }

  public prepareBook(): void {
    if (this.enabled) this.flip ??= new Audio("/sounds/pageFlip.mp3");
  }

  public pageFlip(): void {
    if (!this.enabled || document.hidden) return;
    const player = this.flip ??= new Audio("/sounds/pageFlip.mp3");
    if (player.currentTime) player.currentTime = 0;
    this.start(player);
  }

  public vinylNeedleDrop(): void { this.play("vinylNeedleDrop"); }
  public copyGlint(): void { this.play("copyGlint"); }
  public cardFlip(): void { this.play("cardFlip"); }

  public ropePluck(u = 0.5, intensity = 0.6): void {
    const hz = 118 + Math.sin(u * Math.PI) * 58 + (Math.random() - 0.5) * 8;
    this.play("ropePluck", hz / 144, Math.max(0.15, Math.min(1, intensity)));
  }

  public tickNotch(pitchRatio = 0.5): void {
    const now = performance.now();
    if (now - this.lastNotchTs < 38) return;
    this.lastNotchTs = now;
    this.play("tickNotch", (620 + Math.max(0, Math.min(1, pitchRatio)) * 340) / 790);
  }

  public sheetSlide(opening = true): void {
    this.play(opening ? "sheetSlide" : "sheetSlide-back");
  }

  public lampSwitch(toDark = true): void {
    this.play(toDark ? "lampSwitch" : "lampSwitch-back");
  }

  public setVinylAmbience(active: boolean): void {
    if (!active || !this.enabled) {
      this.ambience?.pause();
      return;
    }
    const loop = this.ambience ??= new Audio("/sounds/setVinylAmbience.mp3");
    loop.loop = true;
    this.start(loop);
  }
}
