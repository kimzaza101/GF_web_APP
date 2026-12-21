import {
  ApplicationRef,
  Component,
  DestroyRef,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { SwUpdate } from "@angular/service-worker";
import { concat, filter, first, fromEvent, interval, throttleTime } from "rxjs";

@Component({
  selector: "app-update-notice",
  standalone: true,
  template: `
    @if (available()) {
      <aside class="update-notice" role="status" aria-live="polite">
        <div>
          <strong>มีเวอร์ชันใหม่พร้อมใช้งาน</strong>
          <p>บันทึกสิ่งที่แก้ไขและรอให้แชตตอบเสร็จก่อนอัปเดต</p>
        </div>
        <div class="update-actions">
          <button type="button" class="update-now" (click)="reload()">
            อัปเดตตอนนี้
          </button>
          <button type="button" (click)="available.set(false)">
            ไว้ภายหลัง
          </button>
        </div>
      </aside>
    }
  `,
  styles: `
    .update-notice {
      position: fixed;
      z-index: 10001;
      inset: auto 16px calc(84px + env(safe-area-inset-bottom));
      max-width: 520px;
      margin-inline: auto;
      padding: 16px;
      border: 1px solid var(--aria-line, #ecdce2);
      border-radius: 16px;
      background: var(--aria-surface, #fffcfb);
      color: var(--aria-ink, #1f1b23);
      font-family: inherit;
      font-size: 14px;
      line-height: 1.5;
    }
    strong {
      font-size: 16px;
    }
    p {
      margin: 4px 0 12px;
    }
    .update-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    button {
      min-height: 44px;
      padding: 10px 16px;
      border: 1px solid var(--aria-line, #ecdce2);
      border-radius: 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid var(--aria-primary, #b5263a);
      outline-offset: 3px;
    }
    .update-now {
      background: var(--aria-primary, #b5263a);
      border-color: var(--aria-primary, #b5263a);
      color: white;
    }
    @media (min-width: 1024px) {
      .update-notice {
        bottom: 80px;
      }
    }
  `,
})
export class AppUpdateNoticeComponent {
  readonly available = signal(false);
  private readonly updates = inject(SwUpdate);
  private readonly app = inject(ApplicationRef);
  private readonly destroyRef = inject(DestroyRef);
  private checking = false;

  constructor() {
    // Native releases use packaged assets and keep Service Workers disabled.
    if (!this.updates.isEnabled) return;
    this.updates.versionUpdates
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        if (event.type === "VERSION_READY") this.available.set(true);
      });
    concat(
      this.app.isStable.pipe(first((stable) => stable)),
      interval(30 * 60 * 1000),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => void this.check());
    fromEvent(document, "visibilitychange")
      .pipe(
        filter(() => document.visibilityState === "visible"),
        throttleTime(60_000),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => void this.check());
  }

  reload(): void {
    // Reload the complete shell rather than mixing new lazy chunks into it.
    window.location.reload();
  }

  private async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      await this.updates.checkForUpdate();
    } catch {
      // Offline/update-server failures must not block the current app.
    } finally {
      this.checking = false;
    }
  }
}
