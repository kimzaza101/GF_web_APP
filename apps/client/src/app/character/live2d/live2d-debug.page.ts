import { Component, ElementRef, ViewChild, signal } from "@angular/core";
import type { AfterViewInit, OnDestroy } from "@angular/core";
import { RouterLink } from "@angular/router";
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

import type { LAppDelegate } from "@live2d-sample/lappdelegate";
import type { LAppModel } from "@live2d-sample/lappmodel";

type RuntimeState = "checking" | "loading" | "ready" | "unavailable";

type ModelManifest = {
  FileReferences?: {
    Moc?: string;
    Textures?: string[];
    Physics?: string;
    Pose?: string;
    UserData?: string;
    DisplayInfo?: string;
    Expressions?: Array<{ Name?: string; File?: string }>;
    Motions?: Record<string, Array<{ File?: string }>>;
  };
};

type CubismCoreGlobal = {
  Version?: { csmGetVersion?: () => number };
};

const MODEL_DIRECTORY = new URL(
  "assets/live2d/model/sparks/",
  document.baseURI,
);
const MODEL_MANIFEST_URL = new URL("sparks.model3.json", MODEL_DIRECTORY);
let coreLoadPromise: Promise<void> | null = null;

function getCubismCore(): CubismCoreGlobal | null {
  return (
    (
      window as Window & {
        Live2DCubismCore?: CubismCoreGlobal;
      }
    ).Live2DCubismCore ?? null
  );
}

function loadCubismCore(): Promise<void> {
  if (getCubismCore()) {
    return Promise.resolve();
  }
  if (coreLoadPromise) {
    return coreLoadPromise;
  }

  coreLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL(
      "assets/live2d/core/live2dcubismcore.min.js",
      document.baseURI,
    ).href;
    script.async = true;
    script.setAttribute("data-live2d-core", "true");
    script.onload = () => {
      if (getCubismCore()) {
        resolve();
      } else {
        reject(new Error("ไฟล์ Cubism Core โหลดแล้วแต่ไม่พบ runtime API"));
      }
    };
    script.onerror = () =>
      reject(
        new Error(
          "ไม่พบ Cubism Core ใน assets/live2d/core; ตรวจ SDK path D: แล้ว build ใหม่",
        ),
      );
    document.head.append(script);
  }).catch((error: unknown) => {
    coreLoadPromise = null;
    throw error;
  });

  return coreLoadPromise;
}

function listManifestFiles(manifest: ModelManifest): string[] {
  const refs = manifest.FileReferences;
  if (!refs?.Moc || !refs.Textures?.length) {
    throw new Error("manifest ขาดไฟล์ moc หรือ texture");
  }

  const files = [
    refs.Moc,
    ...refs.Textures,
    refs.Physics,
    refs.Pose,
    refs.UserData,
    refs.DisplayInfo,
    ...(refs.Expressions ?? []).map((expression) => expression.File),
    ...Object.values(refs.Motions ?? {}).flatMap((motions) =>
      motions.map((motion) => motion.File),
    ),
  ].filter((file): file is string => Boolean(file));

  for (const file of files) {
    const segments = file.replaceAll("\\", "/").split("/");
    if (
      file.startsWith("/") ||
      /^[a-z][a-z\d+.-]*:/i.test(file) ||
      segments.some((segment) => segment === ".." || segment === ".")
    ) {
      throw new Error(`manifest มี path ที่อยู่นอก model folder: ${file}`);
    }
  }
  return [...new Set(files)];
}

async function checkModelAssets(): Promise<ModelManifest> {
  const manifestResponse = await fetch(MODEL_MANIFEST_URL, {
    cache: "no-store",
  });
  if (!manifestResponse.ok) {
    throw new Error(
      `โหลด sparks.model3.json ไม่สำเร็จ (HTTP ${manifestResponse.status})`,
    );
  }

  const manifest = (await manifestResponse.json()) as ModelManifest;
  const files = listManifestFiles(manifest);
  await Promise.all(
    files.map(async (file) => {
      const url = new URL(file, MODEL_DIRECTORY);
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`${file} โหลดไม่สำเร็จ (HTTP ${response.status})`);
      }
      await response.body?.cancel();
    }),
  );
  return manifest;
}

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
              <canvas #modelCanvas aria-label="โมเดล Live2D Sparks"></canvas>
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
              </dl>
              @if (lastAction()) {
                <p class="last-action" aria-live="polite">{{ lastAction() }}</p>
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
      --color: var(--teal);
      --border-color: #b7cfc7;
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
  @ViewChild("modelCanvas", { static: true })
  private readonly modelCanvas!: ElementRef<HTMLCanvasElement>;

  readonly state = signal<RuntimeState>("checking");
  readonly errorMessage = signal("");
  readonly coreReady = signal(false);
  readonly physicsReady = signal(false);
  readonly textureCount = signal(0);
  readonly expressions = signal<string[]>([]);
  readonly motionGroups = signal<string[]>([]);
  readonly selectedMotion = signal("");
  readonly selectedExpression = signal("");
  readonly lastAction = signal("");

  private delegate: LAppDelegate | null = null;
  private delegateClass: typeof LAppDelegate | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private loadTimeout: ReturnType<typeof setTimeout> | null = null;
  private initializedView = false;
  private runtimeEpoch = 0;
  private startingEpoch: number | null = null;

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.delegate?.pause();
    } else if (this.state() === "ready") {
      this.delegate?.resume();
    }
  };

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.fail("WebGL context หยุดทำงาน โมเดลถูกปล่อย resource แล้ว");
  };

  private readonly onContextRestored = (): void => {
    if (this.initializedView) {
      void this.startRuntime();
    }
  };

  ngAfterViewInit(): void {
    this.initializedView = true;
    this.modelCanvas.nativeElement.addEventListener(
      "webglcontextlost",
      this.onContextLost,
      false,
    );
    this.modelCanvas.nativeElement.addEventListener(
      "webglcontextrestored",
      this.onContextRestored,
      false,
    );
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    void this.startRuntime();
  }

  async startRuntime(): Promise<void> {
    if (this.startingEpoch !== null || this.state() === "ready") {
      return;
    }
    const epoch = ++this.runtimeEpoch;
    this.startingEpoch = epoch;
    this.state.set("checking");
    this.errorMessage.set("");
    try {
      await loadCubismCore();
      if (!this.isCurrentRuntime(epoch)) {
        return;
      }
      this.coreReady.set(true);
      const { LAppDelegate: Live2DDelegate } =
        await import("@live2d-sample/lappdelegate");
      if (!this.isCurrentRuntime(epoch)) {
        return;
      }
      const manifest = await checkModelAssets();
      if (!this.isCurrentRuntime(epoch)) {
        return;
      }
      this.textureCount.set(manifest.FileReferences?.Textures?.length ?? 0);
      this.physicsReady.set(false);

      this.delegateClass = Live2DDelegate;
      const delegate = Live2DDelegate.getInstance();
      this.delegate = delegate;
      if (!delegate.initialize(this.modelCanvas.nativeElement)) {
        throw new Error("WebGL2 หรือ Cubism Framework เริ่มต้นไม่สำเร็จ");
      }

      this.state.set("loading");
      delegate.run();
      this.pollTimer = setInterval(() => this.syncModelState(), 120);
      this.loadTimeout = setTimeout(() => {
        if (this.state() === "loading") {
          this.fail(
            "โมเดลใช้เวลาโหลดนานเกินไป ตรวจไฟล์ model, texture และ physics",
          );
        }
      }, 30_000);
    } catch (error) {
      if (this.isCurrentRuntime(epoch)) {
        this.fail(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (this.startingEpoch === epoch) {
        this.startingEpoch = null;
      }
    }
  }

  ionViewDidEnter(): void {
    if (this.initializedView && !this.delegate && this.startingEpoch === null) {
      void this.startRuntime();
    } else if (this.state() === "ready") {
      this.delegate?.resume();
    }
  }

  ionViewWillLeave(): void {
    this.stopRuntime();
    this.state.set("checking");
  }

  ngOnDestroy(): void {
    this.initializedView = false;
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.modelCanvas.nativeElement.removeEventListener(
      "webglcontextlost",
      this.onContextLost,
    );
    this.modelCanvas.nativeElement.removeEventListener(
      "webglcontextrestored",
      this.onContextRestored,
    );
    this.stopRuntime();
  }

  onMotionChange(event: Event): void {
    this.selectedMotion.set((event.target as HTMLSelectElement).value);
  }

  onExpressionChange(event: Event): void {
    this.selectedExpression.set((event.target as HTMLSelectElement).value);
  }

  playMotion(): void {
    const model = this.activeModel();
    const group = this.selectedMotion();
    if (model && group && model.playMotionGroup(group)) {
      this.lastAction.set(`กำลังเล่น ${group}`);
    } else if (group) {
      this.lastAction.set(`เริ่ม ${group} ไม่สำเร็จ`);
    }
  }

  applyExpression(): void {
    const model = this.activeModel();
    if (!model) {
      return;
    }
    const expression = this.selectedExpression();
    if (expression) {
      model.setExpression(expression);
      this.lastAction.set(`ใช้ expression: ${expression}`);
    } else {
      model.clearExpression();
      this.lastAction.set("คืนสีหน้าเป็น neutral");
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

  private activeModel(): LAppModel | null {
    return (
      this.delegate?.getSubdelegate()?.getLive2DManager().getActiveModel() ??
      null
    );
  }

  private isCurrentRuntime(epoch: number): boolean {
    return this.initializedView && this.runtimeEpoch === epoch;
  }

  private syncModelState(): void {
    const model = this.activeModel();
    if (!model) {
      return;
    }
    if (model.getLoadState() === "error") {
      this.fail(model.getLoadError() ?? "Cubism โหลดโมเดลไม่สำเร็จ");
      return;
    }
    if (model.getLoadState() !== "ready") {
      return;
    }

    this.expressions.set(model.getExpressionNames());
    this.motionGroups.set(model.getMotionGroups());
    this.physicsReady.set(model.isPhysicsLoaded());
    if (!this.selectedMotion() && model.getMotionGroups().length) {
      this.selectedMotion.set(model.getMotionGroups()[0]);
    }
    if (!this.selectedExpression() && model.getExpressionNames().length) {
      this.selectedExpression.set(model.getExpressionNames()[0]);
    }
    this.state.set("ready");
    this.clearTimers();
  }

  private fail(message: string): void {
    this.errorMessage.set(message);
    this.state.set("unavailable");
    this.stopRuntime();
  }

  private stopRuntime(): void {
    this.runtimeEpoch += 1;
    this.startingEpoch = null;
    this.clearTimers();
    if (this.delegate) {
      this.delegate.pause();
      this.delegateClass?.releaseInstance();
      this.delegate = null;
      this.delegateClass = null;
    }
  }

  private clearTimers(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.loadTimeout) {
      clearTimeout(this.loadTimeout);
      this.loadTimeout = null;
    }
  }
}
