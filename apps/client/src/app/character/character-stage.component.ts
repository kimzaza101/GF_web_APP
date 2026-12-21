import {
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  Input,
  ViewChild,
  inject,
  signal,
} from "@angular/core";
import type { AfterViewInit, OnDestroy, OnChanges } from "@angular/core";

import {
  DEFAULT_CHARACTER_MODEL_URL,
  CharacterControllerService,
} from "./character-controller.service";
import type { Emotion } from "./character-controller.contract";
import { LipSyncService } from "../audio/lip-sync.service";

@Component({
  selector: "app-character-stage",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="character-stage" aria-label="ตัวละคร Live2D">
      <canvas #modelCanvas aria-label="โมเดล Live2D Sparks"></canvas>
      @if (
        controller.state() === "checking" || controller.state() === "loading"
      ) {
        <div class="stage-status" role="status" aria-live="polite">
          {{
            controller.state() === "checking"
              ? "กำลังตรวจโมเดล…"
              : "กำลังโหลดตัวละคร…"
          }}
        </div>
      } @else if (controller.state() === "unavailable") {
        <div class="stage-fallback" role="status">
          <span>แสดงตัวละครไม่ได้</span>
          <span>{{ controller.errorMessage() }}</span>
          <button type="button" (click)="retry()">ลองอีกครั้ง</button>
        </div>
      } @else {
        <button
          type="button"
          class="stage-label"
          aria-label="แสดงค่าตรวจปากกับเสียง"
          [attr.aria-pressed]="diagnosticsVisible"
          (click)="toggleDiagnostics()"
        >
          <span class="presence-dot" aria-hidden="true"></span>
          <strong>Sparks</strong>
          <span>{{
            speaking
              ? "กำลังพูด"
              : emotion === "thinking"
                ? "กำลังคิด…"
                : "พร้อมคุยกับคุณ"
          }}</span>
        </button>
        @if (diagnosticsVisible) {
          <output class="stage-diagnostics">
            RMS {{ (lipSync.rawRms() * 100).toFixed(2) }}% · target
            {{ lipSync.mouthOpen().toFixed(3) }} · model
            {{ renderedMouth().toFixed(3) }} · {{ lipSync.analysisState() }} ·
            speaking {{ controller.speaking() }}
          </output>
        }
      }
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        min-width: 0;
      }
      .character-stage {
        position: relative;
        width: 100%;
        height: 184px;
        overflow: hidden;
        border: 1px solid #dbe3eb;
        border-radius: 16px;
        background: radial-gradient(ellipse at 50% 45%, #e9f5f1, #dbe8e8);
      }
      canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        touch-action: pan-y;
      }
      .stage-label,
      .stage-status,
      .stage-fallback {
        position: absolute;
        z-index: 1;
        right: 10px;
        bottom: 8px;
        left: 10px;
        color: #334155;
        font-size: 12px;
        text-align: center;
      }
      .stage-label {
        display: flex;
        align-items: center;
        gap: 7px;
        top: 8px;
        bottom: auto;
        left: 10px;
        right: auto;
        min-height: 36px;
        border: 0;
        padding: 6px 10px;
        color: #654354;
        background: #fffcfb;
        font: inherit;
        font-size: 11px;
      }
      .presence-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #8c3049;
      }
      .stage-label:focus-visible {
        outline: 2px solid #b5263a;
        outline-offset: 2px;
      }
      .stage-diagnostics {
        position: absolute;
        pointer-events: none;
        z-index: 2;
        top: 4px;
        right: 4px;
        left: 4px;
        padding: 4px;
        color: #17252b;
        background: #fffffff0;
        font: 11px monospace;
      }
      .stage-status,
      .stage-fallback {
        top: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        flex-direction: column;
        padding: 12px;
        background: #eef4f2dd;
      }
      .stage-fallback span:nth-child(2) {
        max-width: 100%;
        overflow-wrap: anywhere;
      }
      button {
        border: 1px solid #64748b;
        border-radius: 999px;
        padding: 5px 12px;
        color: #1e293b;
        background: white;
      }
    `,
  ],
})
export class CharacterStageComponent
  implements AfterViewInit, OnChanges, OnDestroy
{
  @Input() active = true;
  @Input() emotion: Emotion = "neutral";
  @Input() speaking = false;
  @ViewChild("modelCanvas") private modelCanvas?: ElementRef<HTMLCanvasElement>;

  readonly controller = inject(CharacterControllerService);
  readonly lipSync = inject(LipSyncService);
  diagnosticsVisible = false;
  readonly renderedMouth = signal(0);
  private diagnosticTimer: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;
  private viewReady = false;
  private inView = true;
  private visibilityObserver: IntersectionObserver | null = null;

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.controller.attachCanvas(this.modelCanvas!.nativeElement);
    this.visibilityObserver = new IntersectionObserver(([entry]) => {
      this.inView = entry.isIntersecting;
      if (
        this.inView &&
        this.active &&
        (!this.controller.isAttachedTo(this.modelCanvas!.nativeElement) ||
          this.controller.state() === "checking")
      ) {
        this.controller.attachCanvas(this.modelCanvas!.nativeElement);
        void this.loadRuntime();
      } else if (this.controller.state() === "ready") {
        this.syncActivity();
      }
    });
    this.visibilityObserver.observe(this.modelCanvas!.nativeElement);
    document.addEventListener("visibilitychange", this.syncActivity);
    void this.loadRuntime();
  }

  ngOnChanges(): void {
    if (
      this.viewReady &&
      this.active &&
      (!this.controller.isAttachedTo(this.modelCanvas!.nativeElement) ||
        this.controller.state() === "checking")
    ) {
      this.controller.attachCanvas(this.modelCanvas!.nativeElement);
      void this.loadRuntime();
      return;
    }
    if (this.viewReady && this.controller.state() === "ready") {
      void this.applyIntent();
      this.syncActivity();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.visibilityObserver?.disconnect();
    document.removeEventListener("visibilitychange", this.syncActivity);
    if (this.diagnosticTimer !== null) clearInterval(this.diagnosticTimer);
    this.controller.setSpeaking(false);
    void this.controller.unload();
  }

  retry(): void {
    if (this.modelCanvas) {
      this.controller.attachCanvas(this.modelCanvas.nativeElement);
      void this.loadRuntime();
    }
  }

  toggleDiagnostics(): void {
    this.diagnosticsVisible = !this.diagnosticsVisible;
    if (this.diagnosticTimer !== null) clearInterval(this.diagnosticTimer);
    this.diagnosticTimer = null;
    if (this.diagnosticsVisible) {
      const sample = () =>
        this.renderedMouth.set(this.controller.getMouthOpenValue());
      sample();
      this.diagnosticTimer = setInterval(sample, 100);
    }
  }

  private async loadRuntime(): Promise<void> {
    try {
      await this.controller.load(DEFAULT_CHARACTER_MODEL_URL);
      if (!this.destroyed) {
        await this.applyIntent();
        this.syncActivity();
      }
    } catch {
      // The controller exposes a safe static status and retry action.
    }
  }

  private readonly syncActivity = (): void => {
    if (this.destroyed || !this.active || !this.inView || document.hidden) {
      this.controller.pause();
    } else {
      this.controller.resume();
    }
  };

  private async applyIntent(): Promise<void> {
    await this.controller.setEmotion(this.emotion);
    if (!this.destroyed) {
      this.controller.setSpeaking(this.speaking);
    }
  }
}
