import {
  Component,
  ElementRef,
  ViewChild,
  inject,
  signal,
} from "@angular/core";
import type { AfterViewInit, OnDestroy } from "@angular/core";
import { NavigationStart, Router, RouterLink } from "@angular/router";
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonNote,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";

import type { Emotion } from "../character-controller.contract";
import {
  CharacterControllerService,
  DEFAULT_CHARACTER_MODEL_URL,
} from "../character-controller.service";

@Component({
  selector: "app-live2d-debug-page",
  standalone: true,
  imports: [
    IonBackButton,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonNote,
    IonTitle,
    IonToolbar,
    RouterLink,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/home" text="กลับ" />
        </ion-buttons>
        <ion-title>Live2D · Sparks</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <main class="debug-page">
        <header class="page-intro">
          <div>
            <p class="eyebrow">ASSET WORKBENCH · CUBISM 5-R.5</p>
            <h1>Sparks, on stage</h1>
            <p class="intro-copy">
              พรีวิว model ต้นฉบับ ตรวจ physics และลองสลับ motion กับ expression
            </p>
          </div>
          <div class="runtime-pill" [class.is-ready]="state() === 'ready'">
            <span class="status-dot" aria-hidden="true"></span>
            <span>{{ stateLabel() }}</span>
          </div>
        </header>

        <div class="workbench">
          <section class="stage-card" aria-label="พื้นที่แสดงโมเดล Sparks">
            <div class="stage-head">
              <span class="file-path">model / sparks.model3.json</span>
              <span class="stage-index">WEBGL2 · ALPHA CANVAS</span>
            </div>
            <div class="stage">
              <canvas
                #modelCanvas
                aria-label="โมเดล Live2D Sparks"
                [hidden]="!characterVisible()"
              ></canvas>
              @if (state() === "unavailable") {
                <div class="stage-fallback" role="status">
                  <div class="fallback-mark" aria-hidden="true">✳</div>
                  <strong>ยังเปิดเวทีไม่ได้</strong>
                  <p>{{ errorMessage() }}</p>
                  <a routerLink="/home">กลับไปหน้าแรก</a>
                </div>
              }
              @if (state() === "checking" || state() === "loading") {
                <div class="stage-loading" role="status" aria-live="polite">
                  <span class="loading-orbit" aria-hidden="true"></span>
                  <span>{{
                    state() === "checking"
                      ? "ตรวจไฟล์ต้นฉบับ"
                      : "กำลังประกอบโมเดล"
                  }}</span>
                </div>
              }
              <div class="stage-corner" aria-hidden="true">SPARKS / 01</div>
            </div>
            <div class="stage-foot">
              <span>Texture × {{ textureCount() }}</span>
              <span>
                Physics
                {{
                  physicsReady()
                    ? "พร้อม"
                    : state() === "ready"
                      ? "ไม่พร้อม"
                      : "รอโหลด"
                }}
              </span>
              <span>{{ motionGroups().length }} motions</span>
              <span>{{ expressions().length }} expressions</span>
            </div>
          </section>

          <aside class="inspector" aria-label="เครื่องมือทดสอบโมเดล">
            <section class="control-block">
              <p class="section-tag">MOTION</p>
              <h2>ท่าทาง</h2>
              <label for="motion-choice">Motion group</label>
              <select
                id="motion-choice"
                [value]="selectedMotion()"
                [disabled]="state() !== 'ready'"
                (change)="onMotionChange($event)"
              >
                @for (motion of motionGroups(); track motion) {
                  <option [value]="motion">{{ motion }}</option>
                }
              </select>
              <ion-button
                expand="block"
                [disabled]="state() !== 'ready' || !selectedMotion()"
                (click)="playMotion()"
                >เล่น motion</ion-button
              >
            </section>

            <section class="control-block emotion-block">
              <p class="section-tag">EMOTION</p>
              <h2>อารมณ์</h2>
              <label for="emotion-choice">สถานะตัวละคร</label>
              <select
                id="emotion-choice"
                [value]="selectedEmotion()"
                [disabled]="state() !== 'ready'"
                (change)="onEmotionChange($event)"
              >
                @for (emotion of mappedEmotions; track emotion) {
                  <option [value]="emotion">{{ emotion }}</option>
                }
              </select>
              <ion-button
                expand="block"
                [disabled]="state() !== 'ready'"
                (click)="applyEmotion()"
                >ใช้สถานะ</ion-button
              >
              <ion-button
                expand="block"
                fill="outline"
                [disabled]="state() !== 'ready'"
                [attr.aria-pressed]="speaking()"
                (click)="toggleSpeaking()"
                >{{ speaking() ? "หยุดสถานะพูด" : "ลองสถานะพูด" }}</ion-button
              >
              <ion-button
                expand="block"
                fill="clear"
                [disabled]="state() !== 'ready'"
                (click)="toggleCharacter()"
                >{{
                  characterVisible() ? "ซ่อนตัวละคร" : "แสดงตัวละคร"
                }}</ion-button
              >
            </section>

            <section class="control-block expression-block">
              <p class="section-tag">EXPRESSION</p>
              <h2>สีหน้า</h2>
              <label for="expression-choice">Expression</label>
              <select
                id="expression-choice"
                [value]="selectedExpression()"
                [disabled]="state() !== 'ready'"
                (change)="onExpressionChange($event)"
              >
                <option value="">Neutral · ล้างสีหน้า</option>
                @for (expression of expressions(); track expression) {
                  <option [value]="expression">{{ expression }}</option>
                }
              </select>
              <ion-button
                expand="block"
                fill="outline"
                [disabled]="state() !== 'ready'"
                (click)="applyExpression()"
                >ใช้ expression</ion-button
              >
            </section>

            <section class="control-block lipsync-block">
              <p class="section-tag">LIP SYNC</p>
              <h2>ขยับปาก (ParamMouthOpenY)</h2>
              <div class="lipsync-readout">
                <span>ระดับอ้าปาก:</span>
                <strong>{{ (lipSyncValue() * 100).toFixed(0) }}%</strong>
              </div>
              <label for="lipsync-range">ระดับการอ้าปาก (0.0 - 1.0)</label>
              <input
                id="lipsync-range"
                type="range"
                min="0"
                max="1"
                step="0.05"
                [value]="lipSyncValue()"
                [disabled]="state() !== 'ready'"
                (input)="onLipSyncInput($event)"
              />
              <div class="preset-row">
                <ion-button
                  size="small"
                  fill="outline"
                  [disabled]="state() !== 'ready'"
                  (click)="setLipSyncPreset(0)"
                  >ปิด (0.0)</ion-button
                >
                <ion-button
                  size="small"
                  fill="outline"
                  [disabled]="state() !== 'ready'"
                  (click)="setLipSyncPreset(0.5)"
                  >ครึ่ง (0.5)</ion-button
                >
                <ion-button
                  size="small"
                  fill="outline"
                  [disabled]="state() !== 'ready'"
                  (click)="setLipSyncPreset(1)"
                  >เต็ม (1.0)</ion-button
                >
              </div>
              <ion-button
                expand="block"
                [fill]="simulatingSpeech() ? 'solid' : 'outline'"
                [disabled]="state() !== 'ready'"
                (click)="toggleSpeechSimulation()"
                >{{
                  simulatingSpeech()
                    ? "หยุดจำลองพูด"
                    : "ลองจำลองพูด (Sine wave)"
                }}</ion-button
              >
            </section>

            <section class="diagnostics" aria-labelledby="diagnostics-title">
              <p class="section-tag">RUNTIME READOUT</p>
              <h2 id="diagnostics-title">สถานะไฟล์</h2>
              <dl>
                <div>
                  <dt>Cubism Core</dt>
                  <dd>{{ coreReady() ? "พร้อม" : "รอโหลด" }}</dd>
                </div>
                <div>
                  <dt>Model + moc</dt>
                  <dd>{{ state() === "ready" ? "พร้อม" : stateLabel() }}</dd>
                </div>
                <div>
                  <dt>Physics</dt>
                  <dd>
                    {{
                      state() === "ready"
                        ? physicsReady()
                          ? "กำลังทำงาน"
                          : "โหลดไม่สำเร็จ"
                        : "รอโหลด"
                    }}
                  </dd>
                </div>
                <div>
                  <dt>Motion groups</dt>
                  <dd>{{ motionGroups().length }}</dd>
                </div>
                <div>
                  <dt>Expressions</dt>
                  <dd>{{ expressions().length }}</dd>
                </div>
                <div>
                  <dt>LipSync (MouthOpen)</dt>
                  <dd>{{ (lipSyncValue() * 100).toFixed(0) }}%</dd>
                </div>
              </dl>
              @if (lastAction()) {
                <p class="last-action" aria-live="polite">{{ lastAction() }}</p>
              }
              @if (warningMessage()) {
                <ion-note
                  color="warning"
                  class="failure-note"
                  aria-live="polite"
                >
                  {{ warningMessage() }}
                </ion-note>
              }
              @if (state() === "unavailable") {
                <ion-note
                  color="danger"
                  class="failure-note"
                  aria-live="polite"
                >
                  {{ errorMessage() }}
                </ion-note>
              }
            </section>
          </aside>
        </div>

        <p class="license-note">
          ใช้ SDK ในเครื่องนี้เพื่อพัฒนาเท่านั้น
          ตรวจสิทธิ์โมเดลและเงื่อนไขเผยแพร่ก่อนนำขึ้น production
        </p>
      </main>
    </ion-content>
  `,
  styles: `
    :host {
      --ink: #1d3035;
      --muted: #69797a;
      --line: #dce4df;
      --teal: #117878;
      --mint: #a5d1c7;
      --coral: #c55c42;
      display: block;
    }
    ion-content {
      --background: #f3f6f1;
    }
    ion-toolbar {
      --background: #f3f6f1;
      --color: var(--ink);
    }
    .debug-page {
      width: min(100% - 32px, 1180px);
      margin: 0 auto;
      padding: 28px 0 42px;
      color: var(--ink);
    }
    .page-intro {
      display: flex;
      align-items: end;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 22px;
    }
    .eyebrow,
    .section-tag {
      margin: 0 0 8px;
      color: var(--teal);
      font-size: 0.68rem;
      font-weight: 800;
      letter-spacing: 0.13em;
    }
    h1,
    h2 {
      margin: 0;
      font-family: Georgia, "Noto Serif Thai", serif;
      font-weight: 600;
      letter-spacing: -0.025em;
    }
    h1 {
      font-size: clamp(1.9rem, 4vw, 2.8rem);
    }
    h2 {
      font-size: 1.2rem;
    }
    .intro-copy {
      margin: 8px 0 0;
      color: var(--muted);
      line-height: 1.65;
    }
    .runtime-pill {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      flex: 0 0 auto;
      padding: 9px 12px;
      border: 1px solid var(--line);
      border-radius: 999px;
      color: var(--muted);
      background: #fbfcf8;
      font-size: 0.8rem;
    }
    .runtime-pill.is-ready {
      color: var(--teal);
      border-color: #b6d6ce;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #c98a48;
    }
    .is-ready .status-dot {
      background: #39a386;
      box-shadow: 0 0 0 4px #39a38622;
    }
    .workbench {
      display: grid;
      grid-template-columns: minmax(0, 1.55fr) minmax(270px, 0.72fr);
      gap: 16px;
      align-items: start;
    }
    .stage-card,
    .inspector {
      border: 1px solid var(--line);
      border-radius: 10px;
      background: #fbfcf8;
    }
    .stage-card {
      overflow: hidden;
    }
    .stage-head,
    .stage-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px 16px;
      padding: 13px 16px;
      color: var(--muted);
      font-size: 0.73rem;
    }
    .stage-head {
      border-bottom: 1px solid var(--line);
    }
    .file-path {
      color: var(--ink);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    .stage-index {
      font-size: 0.62rem;
      letter-spacing: 0.12em;
    }
    .stage {
      position: relative;
      display: grid;
      min-height: 410px;
      aspect-ratio: 1.35;
      place-items: center;
      overflow: hidden;
      background: radial-gradient(
        ellipse at 52% 45%,
        #315253 0,
        #223b40 45%,
        #1b3035 100%
      );
    }
    .stage::before {
      position: absolute;
      inset: 7% 9%;
      border: 1px solid #b4d9ce25;
      border-radius: 48% 48% 44% 44%;
      content: "";
      pointer-events: none;
    }
    .stage::after {
      position: absolute;
      inset: 50% 8% auto;
      border-top: 1px dashed #c0ded322;
      content: "";
      pointer-events: none;
    }
    canvas {
      position: absolute;
      z-index: 1;
      width: 100%;
      height: 100%;
    }
    canvas[hidden] {
      display: none;
    }
    .stage-corner {
      position: absolute;
      z-index: 2;
      right: 16px;
      bottom: 14px;
      color: #d2e1da85;
      font:
        600 0.62rem ui-monospace,
        SFMono-Regular,
        Consolas,
        monospace;
      letter-spacing: 0.12em;
    }
    .stage-foot {
      justify-content: flex-start;
      gap: 8px 18px;
      border-top: 1px solid var(--line);
      font-variant-numeric: tabular-nums;
    }
    .stage-foot span + span {
      padding-left: 18px;
      border-left: 1px solid var(--line);
    }
    .stage-loading,
    .stage-fallback {
      position: absolute;
      z-index: 3;
      inset: 0;
      display: grid;
      align-content: center;
      justify-items: center;
      gap: 10px;
      padding: 24px;
      color: #f2f7f1;
      text-align: center;
    }
    .stage-loading {
      background: #1b3035b8;
      font-size: 0.83rem;
    }
    .loading-orbit {
      width: 26px;
      height: 26px;
      border: 2px solid #a5d1c733;
      border-top-color: var(--mint);
      border-radius: 50%;
      animation: orbit 0.9s linear infinite;
    }
    .stage-fallback {
      background: #1b3035ed;
    }
    .fallback-mark {
      display: grid;
      width: 62px;
      height: 62px;
      place-items: center;
      border: 1px solid #a5d1c766;
      border-radius: 50%;
      color: var(--mint);
      font-size: 1.8rem;
    }
    .stage-fallback p {
      max-width: 44ch;
      margin: 0;
      color: #d5e1dd;
      line-height: 1.6;
    }
    .stage-fallback a {
      color: var(--mint);
    }
    .inspector {
      display: grid;
      gap: 0;
      overflow: hidden;
    }
    .control-block,
    .diagnostics {
      padding: 18px;
    }
    .control-block + .control-block,
    .diagnostics {
      border-top: 1px solid var(--line);
    }
    .control-block h2,
    .diagnostics h2 {
      margin-bottom: 13px;
    }
    label {
      display: block;
      margin-bottom: 7px;
      color: var(--muted);
      font-size: 0.76rem;
    }
    select {
      width: 100%;
      min-height: 42px;
      padding: 8px 34px 8px 10px;
      border: 1px solid #cbd7d0;
      border-radius: 6px;
      background: #fff;
      color: var(--ink);
      font: inherit;
    }
    select:focus-visible,
    a:focus-visible {
      outline: 3px solid #11787855;
      outline-offset: 2px;
    }
    ion-button {
      margin: 10px 0 0;
      --border-radius: 6px;
      --background: var(--teal);
      --background-hover: #0f6667;
      font-weight: 650;
    }
    .expression-block ion-button {
      --background: transparent;
      --background-hover: #11787812;
      --background-activated: #11787824;
      --color: var(--teal);
      --border-color: #b7cfc7;
    }
    .lipsync-readout {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
      padding: 6px 10px;
      border-radius: 6px;
      background: #f0f7f5;
      font-size: 0.82rem;
      color: var(--teal);
    }
    .lipsync-block input[type="range"] {
      width: 100%;
      margin: 4px 0 10px;
      accent-color: var(--teal);
    }
    .preset-row {
      display: flex;
      gap: 6px;
      margin-bottom: 6px;
    }
    .preset-row ion-button {
      flex: 1;
      margin: 0;
      --background: transparent;
      --background-hover: #11787812;
      --color: var(--teal);
      --border-color: #b7cfc7;
      font-size: 0.72rem;
    }
    .diagnostics dl {
      display: grid;
      gap: 9px;
      margin: 0;
    }
    .diagnostics dl div {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 0.78rem;
    }
    dt {
      color: var(--muted);
    }
    dd {
      margin: 0;
      color: var(--ink);
      font-weight: 650;
      text-align: right;
    }
    .last-action {
      margin: 14px 0 0;
      border-left: 2px solid var(--coral);
      padding-left: 10px;
      color: var(--muted);
      font-size: 0.78rem;
      line-height: 1.5;
    }
    .failure-note {
      display: block;
      margin-top: 12px;
      line-height: 1.55;
    }
    .license-note {
      margin: 14px 0 0;
      color: var(--muted);
      font-size: 0.72rem;
      line-height: 1.6;
    }
    @keyframes orbit {
      to {
        transform: rotate(360deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .loading-orbit {
        animation-duration: 2.5s;
      }
    }
    @media (max-width: 760px) {
      .debug-page {
        width: min(100% - 20px, 560px);
        padding-top: 18px;
      }
      .page-intro {
        align-items: start;
        flex-direction: column;
      }
      .workbench {
        grid-template-columns: 1fr;
      }
      .stage {
        min-height: 300px;
      }
      .stage-foot {
        gap: 8px 12px;
      }
      .stage-foot span + span {
        padding-left: 12px;
      }
    }
    @media (max-width: 420px) {
      .stage {
        min-height: 265px;
      }
      .stage-head,
      .stage-foot {
        padding: 11px;
        font-size: 0.66rem;
      }
      .stage-foot span + span {
        padding-left: 8px;
      }
    }
  `,
})
export class Live2dDebugPageComponent implements AfterViewInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly controller = inject(CharacterControllerService);
  private readonly routeChangeSubscription = this.router.events.subscribe(
    (event) => {
      if (
        event instanceof NavigationStart &&
        event.url.split(/[?#]/u, 1)[0] !== "/debug/live2d"
      ) {
        this.activeView = false;
        this.controller.pause();
      }
    },
  );

  @ViewChild("modelCanvas", { static: true })
  private readonly modelCanvas!: ElementRef<HTMLCanvasElement>;
  private activeCanvas!: HTMLCanvasElement;

  readonly state = this.controller.state;
  readonly errorMessage = this.controller.errorMessage;
  readonly warningMessage = this.controller.warningMessage;
  readonly coreReady = this.controller.coreReady;
  readonly physicsReady = this.controller.physicsReady;
  readonly textureCount = this.controller.textureCount;
  readonly expressions = this.controller.expressions;
  readonly motionGroups = this.controller.motionGroups;
  readonly speaking = this.controller.speaking;
  readonly mappedEmotions: Emotion[] = [
    "neutral",
    "happy",
    "excited",
    "thinking",
    "annoyed",
    "sleepy",
  ];
  readonly selectedEmotion = signal<Emotion>("neutral");
  readonly selectedMotion = signal("");
  readonly selectedExpression = signal("");
  readonly characterVisible = signal(true);
  readonly lastAction = signal("");
  readonly lipSyncValue = this.controller.lipSyncValue;
  readonly simulatingSpeech = signal(false);
  private speechSimTimer: ReturnType<typeof setInterval> | null = null;
  private speechSimAngle = 0;

  private initializedView = false;
  private activeView = false;
  private runtimeEpoch = 0;
  private startingEpoch: number | null = null;

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.controller.pause();
    } else if (this.state() === "ready") {
      this.controller.resume();
    }
  };

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.controller.reportUnavailable(
      "WebGL context หยุดทำงาน โมเดลถูกปล่อย resource แล้ว",
    );
  };

  private readonly onContextRestored = (): void => {
    if (this.initializedView && this.activeView) {
      void this.startRuntime();
    }
  };

  ngAfterViewInit(): void {
    this.initializedView = true;
    this.activeView = true;
    this.activeCanvas = this.modelCanvas.nativeElement;
    (
      window as unknown as { __live2dDebugComponent?: unknown }
    ).__live2dDebugComponent = this;
    (
      window as unknown as { __characterController?: unknown }
    ).__characterController = this.controller;
    this.controller.attachCanvas(this.activeCanvas);
    this.attachCanvasListeners(this.activeCanvas);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    void this.startRuntime();
  }

  async startRuntime(): Promise<void> {
    if (this.startingEpoch !== null || this.state() === "ready") {
      return;
    }
    const epoch = ++this.runtimeEpoch;
    this.startingEpoch = epoch;
    this.controller.attachCanvas(this.activeCanvas);
    try {
      await this.controller.load(DEFAULT_CHARACTER_MODEL_URL);
    } catch {
      // Runtime status and the static fallback are owned by the controller.
    } finally {
      if (this.startingEpoch === epoch) {
        this.startingEpoch = null;
      }
    }
  }

  ionViewDidEnter(): void {
    this.activeView = true;
    this.attachCanvasListeners(this.activeCanvas);
    if (
      this.initializedView &&
      this.state() !== "ready" &&
      this.startingEpoch === null
    ) {
      void this.startRuntime();
    } else if (this.state() === "ready") {
      this.controller.resume();
    }
  }

  ionViewWillLeave(): void {
    this.stopSpeechSimulation();
    this.activeView = false;
    this.stopRuntime(true);
  }

  ngOnDestroy(): void {
    delete (window as unknown as { __live2dDebugComponent?: unknown })
      .__live2dDebugComponent;
    delete (window as unknown as { __characterController?: unknown })
      .__characterController;
    this.stopSpeechSimulation();
    this.initializedView = false;
    this.activeView = false;
    this.routeChangeSubscription.unsubscribe();
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.stopRuntime(true);
  }

  onMotionChange(event: Event): void {
    this.selectedMotion.set((event.target as HTMLSelectElement).value);
  }

  onEmotionChange(event: Event): void {
    this.selectedEmotion.set(
      (event.target as HTMLSelectElement).value as Emotion,
    );
  }

  onExpressionChange(event: Event): void {
    this.selectedExpression.set((event.target as HTMLSelectElement).value);
  }

  playMotion(): void {
    const group = this.selectedMotion();
    if (group) {
      void this.controller.playMotion(group);
      this.lastAction.set(`กำลังเล่น ${group}`);
    }
  }

  applyExpression(): void {
    const expression = this.selectedExpression();
    if (expression) {
      void this.controller.applyExpressionByName(expression);
      this.lastAction.set(`ใช้ expression: ${expression}`);
    } else {
      void this.controller.applyExpressionByName(null);
      this.lastAction.set("คืนสีหน้าเป็น neutral");
    }
  }

  applyEmotion(): void {
    const emotion = this.selectedEmotion();
    void this.controller.setEmotion(emotion);
    this.lastAction.set(`ใช้สถานะ: ${emotion}`);
  }

  toggleSpeaking(): void {
    this.controller.setSpeaking(!this.speaking());
    this.lastAction.set(
      this.speaking() ? "เปิดสถานะ speaking" : "ปิดสถานะ speaking",
    );
  }

  onLipSyncInput(event: Event): void {
    const value = parseFloat((event.target as HTMLInputElement).value);
    this.stopSpeechSimulation();
    this.controller.setLipSync(value);
    this.lastAction.set(`ปรับขยับปาก: ${(value * 100).toFixed(0)}%`);
  }

  setLipSyncPreset(value: number): void {
    this.stopSpeechSimulation();
    this.controller.setLipSync(value);
    this.lastAction.set(`ตั้งระดับขยับปาก: ${(value * 100).toFixed(0)}%`);
  }

  toggleSpeechSimulation(): void {
    if (this.simulatingSpeech()) {
      this.stopSpeechSimulation();
      this.lastAction.set("หยุดจำลองพูด");
    } else {
      this.startSpeechSimulation();
      this.lastAction.set("เริ่มจำลองพูด (Sine wave)");
    }
  }

  private startSpeechSimulation(): void {
    this.stopSpeechSimulation();
    this.simulatingSpeech.set(true);
    this.controller.setSpeaking(true);
    this.speechSimAngle = 0;
    this.speechSimTimer = setInterval(() => {
      this.speechSimAngle += 0.28;
      // Simulated speech cadence: oscillating mouth opening between 0.0 and 0.85
      const raw =
        Math.sin(this.speechSimAngle) * 0.55 +
        Math.sin(this.speechSimAngle * 2.3) * 0.25;
      const mouthVal = Math.max(0, Math.min(1, raw));
      this.controller.setLipSync(mouthVal);
    }, 50);
  }

  private stopSpeechSimulation(): void {
    if (this.speechSimTimer !== null) {
      clearInterval(this.speechSimTimer);
      this.speechSimTimer = null;
    }
    if (this.simulatingSpeech()) {
      this.simulatingSpeech.set(false);
      this.controller.setSpeaking(false);
      this.controller.setLipSync(0);
    }
  }

  toggleCharacter(): void {
    const visible = !this.characterVisible();
    this.characterVisible.set(visible);
    if (visible) {
      this.controller.resume();
    } else {
      this.controller.pause();
    }
  }

  stateLabel(): string {
    switch (this.state()) {
      case "checking":
        return "ตรวจ assets";
      case "loading":
        return "กำลังโหลด";
      case "ready":
        return "พร้อมแสดงผล";
      case "unavailable":
        return "ใช้ static fallback";
    }
  }

  private attachCanvasListeners(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("webglcontextlost", this.onContextLost, false);
    canvas.addEventListener(
      "webglcontextrestored",
      this.onContextRestored,
      false,
    );
  }

  private detachCanvasListeners(canvas: HTMLCanvasElement): void {
    canvas.removeEventListener("webglcontextlost", this.onContextLost, false);
    canvas.removeEventListener(
      "webglcontextrestored",
      this.onContextRestored,
      false,
    );
  }

  private stopRuntime(detachCanvasListeners = false): void {
    this.runtimeEpoch += 1;
    this.startingEpoch = null;
    void this.controller.unload();
    if (detachCanvasListeners && this.activeCanvas) {
      this.detachCanvasListeners(this.activeCanvas);
    }
  }
}
