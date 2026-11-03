import { Component, ElementRef, Input, ViewChild, inject } from "@angular/core";
import type { AfterViewInit, OnDestroy, OnChanges } from "@angular/core";

import {
  DEFAULT_CHARACTER_MODEL_URL,
  CharacterControllerService,
} from "./character-controller.service";
import type { Emotion } from "./character-controller.contract";

@Component({
  selector: "app-character-stage",
  standalone: true,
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
        <span class="stage-label" aria-live="polite">
          {{ speaking ? "กำลังพูด" : "พร้อม" }} · {{ emotionLabel }}
        </span>
      }
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        /* Fill the parent even in grids with justify-items: start; the
           absolutely positioned canvas gives the host no intrinsic width. */
        width: 100%;
      }
      .character-stage {
        position: relative;
        width: 100%;
        height: 190px;
        overflow: hidden;
        border: 1px solid #dbe3eb;
        border-radius: 14px;
        background: radial-gradient(ellipse at 50% 45%, #e9f5f1, #dbe8e8);
      }
      canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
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
  @Input() emotion: Emotion = "neutral";
  @Input() speaking = false;
  @ViewChild("modelCanvas") private modelCanvas?: ElementRef<HTMLCanvasElement>;

  readonly controller = inject(CharacterControllerService);
  private destroyed = false;
  private viewReady = false;

  get emotionLabel(): string {
    return this.emotion;
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.controller.attachCanvas(this.modelCanvas!.nativeElement);
    void this.loadRuntime();
  }

  ngOnChanges(): void {
    if (this.viewReady && this.controller.state() === "ready") {
      void this.applyIntent();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.controller.setSpeaking(false);
    void this.controller.unload();
  }

  retry(): void {
    if (this.modelCanvas) {
      this.controller.attachCanvas(this.modelCanvas.nativeElement);
      void this.loadRuntime();
    }
  }

  private async loadRuntime(): Promise<void> {
    try {
      await this.controller.load(DEFAULT_CHARACTER_MODEL_URL);
      if (!this.destroyed) {
        await this.applyIntent();
      }
    } catch {
      // The controller exposes a safe static status and retry action.
    }
  }

  private async applyIntent(): Promise<void> {
    await this.controller.setEmotion(this.emotion);
    if (!this.destroyed) {
      this.controller.setSpeaking(this.speaking);
    }
  }
}
