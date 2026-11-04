import { DestroyRef, Injectable, inject, signal } from "@angular/core";

@Injectable({ providedIn: "root" })
export class MobileViewportService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly media = window.matchMedia("(max-width: 1023px)");
  readonly mobile = signal(this.media.matches);
  readonly keyboardOpen = signal(false);
  private expandedHeight = window.innerHeight;

  constructor() {
    const update = () => {
      this.mobile.set(this.media.matches);
      const viewport = window.visualViewport;
      const height = viewport?.height ?? window.innerHeight;
      const focused = document.activeElement;
      const editing =
        focused instanceof HTMLElement &&
        (focused.matches("input,textarea,ion-input,ion-textarea") ||
          focused.isContentEditable);
      if (!editing) this.expandedHeight = window.innerHeight;
      const open =
        this.mobile() &&
        editing &&
        Math.max(this.expandedHeight, window.innerHeight) - height > 120;
      this.keyboardOpen.set(open);
      document.documentElement.style.setProperty(
        "--aria-visible-height",
        open ? `${height + (viewport?.offsetTop ?? 0)}px` : "100%",
      );
    };
    this.media.addEventListener("change", update);
    window.visualViewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    this.destroyRef.onDestroy(() => {
      this.media.removeEventListener("change", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      document.documentElement.style.removeProperty("--aria-visible-height");
    });
  }
}
