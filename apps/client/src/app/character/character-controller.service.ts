import { Injectable, NgZone, inject, signal } from "@angular/core";
import type { OnDestroy } from "@angular/core";
import { Capacitor } from "@capacitor/core";

import type { LAppDelegate } from "@live2d-sample/lappdelegate";
import type { LAppModel } from "@live2d-sample/lappmodel";
import { LipSyncService } from "../audio/lip-sync.service";

import type {
  CharacterCommand,
  CharacterController,
  Emotion,
} from "./character-controller.contract";
import {
  MAX_PRIORITY,
  clampIntensity,
  clampPriority,
  resolveEmotion,
  resolveMotion,
  resolveSpeakingMotion,
  runWithRequestThinking,
} from "./character-controller.policy.mjs";

export type CharacterRuntimeState =
  "checking" | "loading" | "ready" | "unavailable";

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

const MODEL_DIRECTORY = new URL(
  "assets/live2d/model/sparks/",
  document.baseURI,
);
const MODEL_MANIFEST_URL = new URL("sparks.model3.json", MODEL_DIRECTORY);
export const DEFAULT_CHARACTER_MODEL_URL = MODEL_MANIFEST_URL.href;
const MODEL_LOAD_TIMEOUT_MS = Capacitor.isNativePlatform() ? 90_000 : 30_000;

type CubismCoreGlobal = {
  Version?: { csmGetVersion?: () => number };
};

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
      const response = await fetch(new URL(file, MODEL_DIRECTORY), {
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`${file} โหลดไม่สำเร็จ (HTTP ${response.status})`);
      }
      await response.body?.cancel();
    }),
  );
  return manifest;
}

@Injectable({ providedIn: "root" })
export class CharacterControllerService
  implements CharacterController, OnDestroy
{
  readonly state = signal<CharacterRuntimeState>("checking");
  readonly errorMessage = signal("");
  readonly warningMessage = signal("");
  readonly coreReady = signal(false);
  readonly physicsReady = signal(false);
  readonly textureCount = signal(0);
  readonly expressions = signal<string[]>([]);
  readonly motionGroups = signal<string[]>([]);
  readonly currentEmotion = signal<Emotion>("neutral");
  readonly currentMotion = signal("");
  readonly intensity = signal(1);
  readonly speaking = signal(false);
  readonly lipSyncValue = signal(0);

  private readonly lipSync = inject(LipSyncService, { optional: true });
  private readonly zone = inject(NgZone);
  private manualLipSyncActive = false;
  private unsubscribeLipSync: (() => void) | null = null;

  private canvas: HTMLCanvasElement | null = null;
  private delegate: LAppDelegate | null = null;
  private delegateClass: typeof LAppDelegate | null = null;
  private loadPromise: Promise<void> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private loadTimeout: ReturnType<typeof setTimeout> | null = null;
  private readinessReject: ((error: Error) => void) | null = null;
  private invalidMotionQueueEntryHandle: unknown = -1;
  private generation = 0;

  constructor() {
    if (this.lipSync) {
      this.unsubscribeLipSync = this.lipSync.onFrame((frame) => {
        this.lipSyncValue.set(frame.mouthOpen);
        if (this.speaking() || this.manualLipSyncActive) {
          this.delegate?.setLipSyncValue(frame.mouthOpen, true);
        }
      });
    }
  }

  ngOnDestroy(): void {
    this.unsubscribeLipSync?.();
    this.unsubscribeLipSync = null;
  }

  attachCanvas(canvas: HTMLCanvasElement): void {
    if (this.canvas && this.canvas !== canvas) {
      // The debug route and cached Chat must never share a stale canvas owner.
      void this.unload();
    }
    this.canvas = canvas;
  }

  isAttachedTo(canvas: HTMLCanvasElement): boolean {
    return this.canvas === canvas;
  }

  async load(modelUrl: string): Promise<void> {
    if (this.loadPromise) {
      return this.loadPromise;
    }
    if (this.state() === "ready") {
      return;
    }
    if (!this.canvas) {
      throw new Error("ยังไม่ได้ผูก canvas สำหรับแสดงตัวละคร");
    }

    const requestedUrl = new URL(modelUrl, document.baseURI);
    if (requestedUrl.href !== MODEL_MANIFEST_URL.href) {
      throw new Error("อนุญาตให้โหลดเฉพาะ model ที่อยู่ใน asset allow-list");
    }

    const generation = ++this.generation;
    const loadPromise = this.startRuntime(generation);
    this.loadPromise = loadPromise;
    try {
      await loadPromise;
    } finally {
      if (this.loadPromise === loadPromise) {
        this.loadPromise = null;
      }
    }
  }

  async setEmotion(emotion: Emotion): Promise<void> {
    const resolved = resolveEmotion(emotion);
    this.currentEmotion.set(resolved.emotion as Emotion);
    this.warningMessage.set(
      resolved.fallback
        ? `ยังไม่มี visual mapping สำหรับ ${String(emotion)} จึงใช้ neutral`
        : "",
    );

    const expressionApplied = await this.applyExpressionByName(
      resolved.visual.expression,
    );
    let motionPlayed = true;
    if (resolved.visual.motion) {
      motionPlayed = await this.startMotion(
        resolved.visual.motion,
        resolved.visual.priority,
      );
      if (!motionPlayed && this.activeModel()) {
        // A state change must replace the previous state's same-priority motion.
        // Cubism's PriorityForce value is the controller's supported maximum.
        motionPlayed = await this.startMotion(
          resolved.visual.motion,
          MAX_PRIORITY,
        );
      }
    }
    if (!expressionApplied || !motionPlayed) {
      this.warningMessage.set(
        "visual บางส่วนใช้ไม่ได้ จึงคงสถานะที่พร้อมแสดงผล",
      );
    } else {
      this.warningMessage.set(
        resolved.fallback
          ? `ยังไม่มี visual mapping สำหรับ ${String(emotion)} จึงใช้ neutral`
          : "",
      );
    }
  }

  async playMotion(name: string, priority = 2): Promise<void> {
    await this.startMotion(name, priority);
  }

  private async startMotion(name: string, priority: number): Promise<boolean> {
    const model = this.activeModel();
    const resolved = resolveMotion(name, this.motionGroups());
    if (resolved.fallback) {
      this.warningMessage.set(`ไม่รู้จัก motion ${name}; ใช้ idle fallback`);
    }
    if (!model || !resolved.group) {
      return false;
    }

    const normalizedPriority = clampPriority(priority);
    const handle = model.startMotion(resolved.group, 0, normalizedPriority);
    if (handle === this.invalidMotionQueueEntryHandle) {
      this.warningMessage.set(
        `motion ${resolved.group} ถูกปฏิเสธตาม priority ปัจจุบัน`,
      );
      return false;
    }

    this.currentMotion.set(resolved.group);
    return true;
  }

  setSpeaking(active: boolean): void {
    this.speaking.set(active);
    const motion = resolveSpeakingMotion(active, this.currentEmotion());
    void this.playMotion(motion.name, motion.priority);
    if (!active) {
      this.manualLipSyncActive = false;
      this.lipSync?.reset();
      this.delegate?.setLipSyncValue(0, false);
    } else {
      const current = this.lipSync?.mouthOpen() ?? 0;
      this.delegate?.setLipSyncValue(current, true);
    }
  }

  setLipSync(value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.lipSyncValue.set(clamped);
    this.manualLipSyncActive = clamped > 0;
    this.delegate?.setLipSyncValue(clamped, this.speaking() || clamped > 0);
  }

  getMouthOpenValue(): number {
    return this.delegate?.getMouthOpenValue() ?? 0;
  }

  async applyCommand(command: CharacterCommand): Promise<void> {
    this.intensity.set(clampIntensity(command.intensity));
    await this.setEmotion(command.emotion);
    if (command.motion) {
      await this.playMotion(command.motion);
    }
    if (command.speaking !== undefined) {
      this.setSpeaking(command.speaking);
    }
  }

  async runWithThinking<T>(operation: () => Promise<T>): Promise<T> {
    return runWithRequestThinking(
      operation,
      () => this.currentEmotion(),
      (emotion) => this.setEmotion(emotion as Emotion),
    );
  }

  async applyExpressionByName(name: string | null): Promise<boolean> {
    const model = this.activeModel();
    if (!model) {
      return false;
    }
    if (name === null) {
      model.clearExpression();
      return true;
    }
    if (!this.expressions().includes(name)) {
      this.warningMessage.set(
        `ไม่รู้จัก expression ${name}; ใช้ neutral fallback`,
      );
      model.clearExpression();
      return false;
    }
    model.setExpression(name);
    return true;
  }

  async reset(): Promise<void> {
    this.speaking.set(false);
    this.manualLipSyncActive = false;
    this.lipSync?.reset();
    this.delegate?.setLipSyncValue(0, false);
    this.intensity.set(1);
    await this.setEmotion("neutral");
    await this.playMotion("idle", 3);
    this.warningMessage.set("");
  }

  pause(): void {
    this.delegate?.pause();
  }

  resume(): void {
    this.zone.runOutsideAngular(() => this.delegate?.resume());
  }

  async unload(): Promise<void> {
    this.generation += 1;
    this.readinessReject?.(new Error("โหลดตัวละครถูกยกเลิก"));
    this.readinessReject = null;
    this.clearTimers();
    this.releaseRuntime();
    this.state.set("checking");
    this.coreReady.set(false);
    this.physicsReady.set(false);
    this.textureCount.set(0);
    this.expressions.set([]);
    this.motionGroups.set([]);
    this.currentMotion.set("");
    this.speaking.set(false);
    this.loadPromise = null;
  }

  reportUnavailable(message: string): void {
    this.errorMessage.set(message);
    this.state.set("unavailable");
    this.generation += 1;
    this.readinessReject?.(new Error(message));
    this.readinessReject = null;
    this.clearTimers();
    this.releaseRuntime();
    this.loadPromise = null;
  }

  private async startRuntime(generation: number): Promise<void> {
    this.state.set("checking");
    this.errorMessage.set("");
    this.warningMessage.set("");
    try {
      await loadCubismCore();
      if (generation !== this.generation) {
        return;
      }
      this.coreReady.set(true);
      const manifest = await checkModelAssets();
      if (generation !== this.generation) {
        return;
      }
      this.textureCount.set(manifest.FileReferences?.Textures?.length ?? 0);
      this.state.set("loading");

      const [
        { LAppDelegate: Live2DDelegate },
        { InvalidMotionQueueEntryHandleValue },
      ] = await Promise.all([
        import("@live2d-sample/lappdelegate"),
        import("@framework/motion/cubismmotionqueuemanager"),
      ]);
      if (generation !== this.generation) {
        return;
      }
      this.invalidMotionQueueEntryHandle = InvalidMotionQueueEntryHandleValue;
      this.delegateClass = Live2DDelegate;
      const delegate = Live2DDelegate.getInstance();
      this.delegate = delegate;
      const initialized = this.zone.runOutsideAngular(() =>
        delegate.initialize(this.canvas ?? undefined),
      );
      if (!initialized) {
        throw new Error("WebGL2 หรือ Cubism Framework เริ่มต้นไม่สำเร็จ");
      }
      this.zone.runOutsideAngular(() => delegate.run());
      await this.waitForModelReady(generation);
      if (generation === this.generation) {
        await this.setEmotion(this.currentEmotion());
        if (this.speaking()) {
          this.setSpeaking(true);
        }
      }
    } catch (error) {
      if (generation === this.generation) {
        this.reportUnavailable(
          error instanceof Error ? error.message : String(error),
        );
      }
      throw error;
    }
  }

  private waitForModelReady(generation: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: Error): void => {
        this.clearTimers();
        this.readinessReject = null;
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };
      this.readinessReject = (error) => finish(error);
      const poll = (): void => {
        if (generation !== this.generation) {
          finish(new Error("โหลดตัวละครถูกยกเลิก"));
          return;
        }
        const model = this.activeModel();
        if (!model) {
          return;
        }
        if (model.getLoadState() === "error") {
          finish(
            new Error(model.getLoadError() ?? "Cubism โหลดโมเดลไม่สำเร็จ"),
          );
          return;
        }
        if (model.getLoadState() !== "ready") {
          return;
        }

        this.expressions.set(model.getExpressionNames());
        this.motionGroups.set(model.getMotionGroups());
        this.physicsReady.set(model.isPhysicsLoaded());
        this.state.set("ready");
        finish();
      };

      this.pollTimer = setInterval(poll, 120);
      this.loadTimeout = setTimeout(
        () =>
          finish(
            new Error(
              "โมเดลใช้เวลาโหลดนานเกินไป ตรวจไฟล์ model, texture และ physics",
            ),
          ),
        MODEL_LOAD_TIMEOUT_MS,
      );
      poll();
    });
  }

  private activeModel(): LAppModel | null {
    return (
      this.delegate?.getSubdelegate()?.getLive2DManager().getActiveModel() ??
      null
    );
  }

  private releaseRuntime(): void {
    this.delegate?.pause();
    this.delegateClass?.releaseInstance(true);
    this.delegate = null;
    this.delegateClass = null;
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
