/**
 * M10 spike: F5-TTS-THAI v1 + Vocos running on-device via onnxruntime-web (WebGPU EP).
 * Mirrors f5_tts_th.utils_infer.infer_batch_process; graphs come from infra/tts-service/scripts/export_onnx.py.
 * Not wired into chat. Output is 24 kHz mono float PCM; `toWavBlob` makes a URL for AudioQueueItem.url.
 */

import { chunkThaiText, normalizeThaiText } from "./f5-thai-text";

/** Structural subset of `onnxruntime-web` so the module stays dependency-free until we commit to it. */
export interface OrtTensor {
  readonly data: unknown;
  readonly dims: readonly number[];
}
export interface OrtSession {
  run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
  release(): Promise<void>;
}
export interface OrtModule {
  Tensor: new (
    type: string,
    data: Float32Array | BigInt64Array,
    dims: number[],
  ) => OrtTensor;
  InferenceSession: {
    create(
      model: Uint8Array,
      options: Record<string, unknown>,
    ): Promise<OrtSession>;
  };
}

export interface F5Manifest {
  sampleRate: number;
  hop: number;
  nMels: number;
  nfeStep: number;
  cfgStrength: number;
  swayCoef: number;
  targetRms: number;
  maxChars: number;
  refText: string;
  refFrames: number;
  refRms: number;
  ipaPerChar: number;
  vocab: string[];
  dtype: string;
}

export type F5Support =
  | { status: "supported"; adapter: string }
  | { status: "unsupported"; reason: string };

export interface F5LoadTiming {
  fetchMs: number;
  sessionMs: number;
  modelBytes: number;
}

export interface F5Result {
  samples: Float32Array;
  sampleRate: number;
  synthMs: number;
  audioSeconds: number;
  rtf: number;
  chunks: { text: string; frames: number; flowMs: number; vocoderMs: number }[];
}

const MIN_DEVICE_MEMORY_GB = 4;
const MAX_DURATION_FRAMES = 4096;
const CROSS_FADE_SECONDS = 0.15;

/** Capability gate: never throws, so callers can fall back to text-only. */
export async function checkF5Support(): Promise<F5Support> {
  try {
    const gpu = (
      navigator as Navigator & {
        gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> };
      }
    ).gpu;
    if (!gpu)
      return {
        status: "unsupported",
        reason: "navigator.gpu missing (no WebGPU)",
      };
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { status: "unsupported", reason: "no WebGPU adapter" };
    if (!adapter.features.has("shader-f16"))
      return {
        status: "unsupported",
        reason: "adapter lacks shader-f16 (fp16 model)",
      };
    const deviceMemory = (navigator as Navigator & { deviceMemory?: number })
      .deviceMemory;
    if (deviceMemory !== undefined && deviceMemory < MIN_DEVICE_MEMORY_GB) {
      return {
        status: "unsupported",
        reason: `deviceMemory ${deviceMemory} GB < ${MIN_DEVICE_MEMORY_GB} GB`,
      };
    }
    const info = adapter.info;
    return {
      status: "supported",
      adapter: info
        ? `${info.vendor} ${info.architecture} ${info.description}`.trim()
        : "unknown",
    };
  } catch (error) {
    return {
      status: "unsupported",
      reason: `capability check failed: ${String(error)}`,
    };
  }
}

interface GpuAdapterLike {
  features: ReadonlySet<string>;
  info?: { vendor: string; architecture: string; description: string };
}

export class F5OnnxEngine {
  private readonly ort: OrtModule;
  private readonly manifest: F5Manifest;
  private readonly refMel: Float32Array;
  private readonly flow: OrtSession;
  private readonly vocos: OrtSession;
  readonly loadTiming: F5LoadTiming;

  // Plain fields (no parameter properties) so Node type-stripping can serve this file to the harness.
  private constructor(
    ort: OrtModule,
    manifest: F5Manifest,
    refMel: Float32Array,
    flow: OrtSession,
    vocos: OrtSession,
    loadTiming: F5LoadTiming,
  ) {
    this.ort = ort;
    this.manifest = manifest;
    this.refMel = refMel;
    this.flow = flow;
    this.vocos = vocos;
    this.loadTiming = loadTiming;
  }

  /** `baseUrl` serves manifest.json, ref_mel.f32, f5_flow_<dtype>.onnx, vocos_decode.onnx. */
  static async load(
    ort: OrtModule,
    baseUrl: string,
    dtype = "fp16",
  ): Promise<F5OnnxEngine> {
    const t0 = performance.now();
    const get = async (name: string) => {
      const res = await fetch(`${baseUrl}/${name}`);
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    };
    const [manifestBytes, refMelBytes, flowBytes, vocosBytes] =
      await Promise.all([
        get("manifest.json"),
        get("ref_mel.f32"),
        get(`f5_flow_${dtype}.onnx`),
        get("vocos_decode.onnx"),
      ]);
    const t1 = performance.now();
    const options = {
      executionProviders: ["webgpu"],
      graphOptimizationLevel: "all",
    };
    const flow = await ort.InferenceSession.create(flowBytes, options);
    const vocos = await ort.InferenceSession.create(vocosBytes, options);
    const manifest = JSON.parse(
      new TextDecoder().decode(manifestBytes),
    ) as F5Manifest;
    const refMel = new Float32Array(
      refMelBytes.buffer,
      refMelBytes.byteOffset,
      refMelBytes.byteLength / 4,
    );
    return new F5OnnxEngine(ort, manifest, refMel, flow, vocos, {
      fetchMs: t1 - t0,
      sessionMs: performance.now() - t1,
      modelBytes: flowBytes.byteLength + vocosBytes.byteLength,
    });
  }

  /** `parity` pins noise + duration of the first chunk to the Python fixture (export_onnx.py); tests only. */
  async synthesize(
    text: string,
    opts: {
      speed?: number;
      nfeStep?: number;
      parity?: { noise: Float32Array; duration: number };
    } = {},
  ): Promise<F5Result> {
    const m = this.manifest;
    const t0 = performance.now();
    const pieces = chunkThaiText(normalizeThaiText(text), m.maxChars);
    const waves: Float32Array[] = [];
    const chunks: F5Result["chunks"] = [];
    for (const [i, piece] of pieces.entries()) {
      const r = await this.synthesizeChunk(
        piece,
        opts.speed ?? 1,
        opts.nfeStep ?? m.nfeStep,
        i === 0 ? opts.parity : undefined,
      );
      waves.push(r.wave);
      chunks.push({
        text: piece,
        frames: r.frames,
        flowMs: r.flowMs,
        vocoderMs: r.vocoderMs,
      });
    }
    const samples = crossFade(
      waves,
      Math.round(CROSS_FADE_SECONDS * m.sampleRate),
    );
    const synthMs = performance.now() - t0;
    const audioSeconds = samples.length / m.sampleRate;
    return {
      samples,
      sampleRate: m.sampleRate,
      synthMs,
      audioSeconds,
      rtf: synthMs / 1000 / audioSeconds,
      chunks,
    };
  }

  /** Text ids as CFM.sample sees them: infer_batch_process always appends " " to ref_text, then joins with " ". */
  tokenize(genText: string): BigInt64Array {
    const index = new Map(this.manifest.vocab.map((c, i) => [c, i]));
    return BigInt64Array.from(
      [...`${this.manifest.refText}  ${genText}`],
      (c) => BigInt(index.get(c) ?? 0),
    );
  }

  durationFrames(genText: string, tokenCount: number, speed: number): number {
    const m = this.manifest;
    // shortcut: len(th_to_g2p(text)) approximated by a calibrated ratio; port THG2P if durations drift.
    let genLen = Math.trunc(
      Math.round(genText.length * m.ipaPerChar) * (5 / speed),
    );
    if (genLen < 50) genLen *= 2;
    return Math.min(
      MAX_DURATION_FRAMES,
      Math.max(m.refFrames + genLen, Math.max(tokenCount, m.refFrames) + 1),
    );
  }

  private async synthesizeChunk(
    genText: string,
    speed: number,
    nfeStep: number,
    parity?: { noise: Float32Array; duration: number },
  ) {
    const { ort, manifest: m } = this;
    const tokens = this.tokenize(genText);
    const dur =
      parity?.duration ?? this.durationFrames(genText, tokens.length, speed);
    const size = dur * m.nMels;
    const cond = new Float32Array(size);
    cond.set(this.refMel.subarray(0, m.refFrames * m.nMels));
    const x = parity ? parity.noise.slice(0, size) : gaussian(size);

    const ts = timesteps(nfeStep).map(
      (t) => t + m.swayCoef * (Math.cos((Math.PI / 2) * t) - 1 + t),
    );
    const condT = new ort.Tensor("float32", cond, [1, dur, m.nMels]);
    const textT = new ort.Tensor("int64", tokens, [1, tokens.length]);
    const cfgT = new ort.Tensor("float32", Float32Array.of(m.cfgStrength), [1]);
    const tf = performance.now();
    for (let i = 0; i < nfeStep; i++) {
      const out = await this.flow.run({
        x: new ort.Tensor("float32", x, [1, dur, m.nMels]),
        cond: condT,
        text: textT,
        t: new ort.Tensor("float32", Float32Array.of(ts[i]), [1]),
        cfg: cfgT,
      });
      const flow = out["flow"].data as Float32Array;
      const dt = ts[i + 1] - ts[i];
      for (let j = 0; j < size; j++) x[j] += dt * flow[j];
    }
    const flowMs = performance.now() - tf;

    // Drop the reference frames, [frames, mels] -> [1, mels, frames] for Vocos.
    const frames = dur - m.refFrames;
    const mel = new Float32Array(frames * m.nMels);
    for (let f = 0; f < frames; f++) {
      for (let c = 0; c < m.nMels; c++)
        mel[c * frames + f] = x[(m.refFrames + f) * m.nMels + c];
    }
    const tv = performance.now();
    const wav = (
      await this.vocos.run({
        mel: new ort.Tensor("float32", mel, [1, m.nMels, frames]),
      })
    )["wav"].data as Float32Array;
    const wave = Float32Array.from(wav);
    if (m.refRms < m.targetRms) {
      const k = m.refRms / m.targetRms;
      for (let j = 0; j < wave.length; j++) wave[j] *= k;
    }
    return { wave, frames, flowMs, vocoderMs: performance.now() - tv };
  }

  async release(): Promise<void> {
    await Promise.all([this.flow.release(), this.vocos.release()]);
  }
}

/** utils.get_epss_timesteps: empirically pruned schedule for low NFE, else uniform. */
const EPSS: Record<number, number[]> = {
  5: [0, 2, 4, 8, 16, 32],
  6: [0, 2, 4, 6, 8, 16, 32],
  7: [0, 2, 4, 6, 8, 16, 24, 32],
  10: [0, 2, 4, 6, 8, 12, 16, 20, 24, 28, 32],
  12: [0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32],
  16: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 28, 32],
};
function timesteps(n: number): number[] {
  return (
    EPSS[n]?.map((k) => k / 32) ??
    Array.from({ length: n + 1 }, (_, i) => i / n)
  );
}

function gaussian(n: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const r = Math.sqrt(-2 * Math.log(1 - Math.random()));
    const a = 2 * Math.PI * Math.random();
    out[i] = r * Math.cos(a);
    if (i + 1 < n) out[i + 1] = r * Math.sin(a);
  }
  return out;
}

function crossFade(waves: Float32Array[], fade: number): Float32Array {
  if (waves.length === 0) return new Float32Array(0);
  let acc = waves[0];
  for (const next of waves.slice(1)) {
    const n = Math.min(fade, acc.length, next.length);
    const merged = new Float32Array(acc.length + next.length - n);
    merged.set(acc.subarray(0, acc.length - n));
    for (let i = 0; i < n; i++) {
      const w = n === 1 ? 1 : i / (n - 1);
      merged[acc.length - n + i] =
        acc[acc.length - n + i] * (1 - w) + next[i] * w;
    }
    merged.set(next.subarray(n), acc.length);
    acc = merged;
  }
  return acc;
}

/** 16-bit PCM WAV; `URL.createObjectURL(toWavBlob(...))` is a valid AudioQueueItem.url. */
export function toWavBlob(samples: Float32Array, sampleRate: number): Blob {
  const buf = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const str = (o: number, s: string) =>
    [...s].forEach((c, i) => buf.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  buf.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVEfmt ");
  buf.setUint32(16, 16, true);
  buf.setUint16(20, 1, true);
  buf.setUint16(22, 1, true);
  buf.setUint32(24, sampleRate, true);
  buf.setUint32(28, sampleRate * 2, true);
  buf.setUint16(32, 2, true);
  buf.setUint16(34, 16, true);
  str(36, "data");
  buf.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) =>
    buf.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true),
  );
  return new Blob([buf.buffer], { type: "audio/wav" });
}
