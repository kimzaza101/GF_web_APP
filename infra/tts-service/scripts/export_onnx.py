"""M10 spike: export F5-TTS-THAI v1 + Vocos to ONNX for in-browser inference.

Outputs (default D:\\GF_web_APP\\.cache\\m10\\out, never committed):
  f5_flow_<dtype>.onnx  one CFG flow-matching step: (x, cond, text, t, cfg) -> flow
  vocos_decode.onnx     mel [1,100,F] -> wav [1,L] (ISTFT done in-graph as matmul + conv_transpose)
  ref_mel.f32           precomputed mel of the reference voice [frames, 100], little-endian float32
  manifest.json         vocab, ref text, ref frames/rms, sampling constants, ipa-per-char ratio
  fixture/              deterministic noise + ORT-CPU expected wav for browser parity check
  sha256.txt            sizes + SHA-256 of every output file

The Euler ODE loop, sway schedule, tokenization and duration estimate run in JS
(apps/client/src/app/audio/f5-onnx-engine.ts), mirroring f5_tts_th.utils_infer.

Usage (sm120 venv, offline HF cache on D:):
  D:\\AML\\sm120-windows\\Scripts\\python.exe scripts\\export_onnx.py --ref-text-file D:\\...\\ref_text.txt
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

# D15: keep every cache/temp on D:, never hit the network.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ.setdefault("HF_HOME", r"D:\AML\model-cache\huggingface")
os.environ.setdefault("TORCH_HOME", r"D:\GF_web_APP\.cache\m10\torch")
os.environ["TEMP"] = os.environ["TMP"] = r"D:\GF_web_APP\.cache\m10\tmp"
Path(os.environ["TEMP"]).mkdir(parents=True, exist_ok=True)

_torch_lib = Path(r"D:\AML\sm120-windows\Lib\site-packages\torch\lib")
if _torch_lib.exists() and hasattr(os, "add_dll_directory"):
    os.environ["PATH"] = str(_torch_lib) + os.pathsep + os.environ.get("PATH", "")
    os.add_dll_directory(str(_torch_lib))

import numpy as np
import soundfile as sf
import torch
import torch.nn.functional as F
import torchaudio
from torch import nn

torch.backends.cudnn.enabled = False


def _safe_torchaudio_load(filepath, *args, **kwargs):
    data, sr = sf.read(str(filepath))
    t = torch.from_numpy(data).float()
    return (t.unsqueeze(0) if t.ndim == 1 else t.t()), sr


torchaudio.load = _safe_torchaudio_load

from cached_path import cached_path  # noqa: E402
from f5_tts_th import utils_infer as ui  # noqa: E402

SERVICE_ROOT = Path(__file__).resolve().parent.parent
V1_CFG = dict(dim=1024, depth=22, heads=16, ff_mult=2, text_dim=512, text_mask_padding=False, conv_layers=4, pe_attn_head=1)
CKPT = "hf://VIZINTZOR/F5-TTS-THAI/model_1000000.pt"
VOCAB = "hf://VIZINTZOR/F5-TTS-THAI/vocab.txt"

# Sentences used to calibrate len(th_to_g2p(text)) / len(text) for the JS duration estimate.
CALIBRATION = [
    "สวัสดีค่ะ ยินดีต้อนรับสู่ระบบเลขานุการส่วนตัว วันนี้มีอะไรให้ฉันช่วยเหลือไหมคะ",
    "พรุ่งนี้คุณมีประชุมตอนสิบโมงเช้า อย่าลืมเตรียมเอกสารด้วยนะคะ",
    "กำลังประมวลผลข้อมูลให้อยู่นะคะ กรุณารอสักครู่ค่ะ",
    "วันนี้อากาศดีมาก เหมาะกับการออกไปเดินเล่นที่สวนสาธารณะ",
    "ฉันได้บันทึกนัดหมายของคุณเรียบร้อยแล้วค่ะ",
    "ขอโทษที่ให้รอนะคะ งานแรกคือตรวจสอบเอกสาร งานที่สองคือส่งอีเมลถึงลูกค้า",
    "คุณต้องการให้ฉันเตือนก่อนเวลานัดกี่นาทีคะ",
    "เมื่อวานคุณนอนดึกมาก วันนี้พักผ่อนให้เพียงพอด้วยนะคะ",
]


class FlowStep(nn.Module):
    """One CFG-guided flow evaluation, same math as CFM.sample.fn (batch 1, mask None)."""

    def __init__(self, dit: nn.Module, dtype: torch.dtype):
        super().__init__()
        self.dit = dit
        self.dtype = dtype

    def forward(self, x, cond, text, t, cfg):
        d = self.dtype
        pred = self.dit(x=x.to(d), cond=cond.to(d), text=text, time=t.to(d), mask=None, cfg_infer=True, cache=False)
        p, null = torch.chunk(pred, 2, dim=0)
        return (p + (p - null) * cfg.to(d)).float()


class VocosDecode(nn.Module):
    """vocos.decode with ISTFT('same') rewritten as real-DFT matmul + conv_transpose overlap-add (ONNX-friendly)."""

    def __init__(self, vocos):
        super().__init__()
        self.backbone = vocos.backbone
        self.out = vocos.head.out
        istft = vocos.head.istft
        n, self.hop = istft.n_fft, istft.hop_length
        # charactr/vocos-mel-24khz uses padding="center" (torch.istft trims n_fft/2 each side).
        self.pad = n // 2 if istft.padding == "center" else (istft.win_length - self.hop) // 2
        k = torch.arange(n // 2 + 1, dtype=torch.float64)[:, None]
        m = torch.arange(n, dtype=torch.float64)[None, :]
        w = torch.full((n // 2 + 1, 1), 2.0, dtype=torch.float64)
        w[0] = w[-1] = 1.0
        ang = 2 * torch.pi * k * m / n
        self.register_buffer("cos_b", (w * torch.cos(ang) / n).T.float().contiguous())  # [n, n/2+1]
        self.register_buffer("sin_b", (-w * torch.sin(ang) / n).T.float().contiguous())
        self.register_buffer("window", istft.window.float()[None, :, None])  # [1, n, 1]
        self.register_buffer("ola", torch.eye(n)[:, None, :])  # [n, 1, n] identity overlap-add kernel

    def forward(self, mel):
        x = self.out(self.backbone(mel)).transpose(1, 2)
        mag, p = x.chunk(2, dim=1)
        mag = torch.clip(torch.exp(mag), max=1e2)
        re, im = mag * torch.cos(p), mag * torch.sin(p)  # [1, n/2+1, F]
        frames = (torch.matmul(self.cos_b, re) + torch.matmul(self.sin_b, im)) * self.window  # [1, n, F]
        y = F.conv_transpose1d(frames, self.ola, stride=self.hop)[:, 0]
        env = F.conv_transpose1d((self.window**2).expand_as(frames), self.ola, stride=self.hop)[:, 0]
        return (y / env)[:, self.pad : -self.pad]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=r"D:\GF_web_APP\.cache\m10\out")
    ap.add_argument("--ref-audio", default=str(SERVICE_ROOT / "voices" / "secretary_main.wav"))
    ap.add_argument("--ref-text-file", required=True, help="UTF-8 transcript of --ref-audio")
    ap.add_argument("--dtype", choices=["fp16", "fp32"], default="fp16")
    ap.add_argument("--fixture-text", default="สวัสดีค่ะ วันนี้มีนัดประชุมตอนบ่ายสองโมงนะคะ")
    ap.add_argument("--skip-flow", action="store_true", help="reuse an existing flow onnx")
    args = ap.parse_args()

    out = Path(args.out)
    (out / "fixture").mkdir(parents=True, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if args.dtype == "fp16" else torch.float32

    ckpt, vocab_path = str(cached_path(CKPT)), str(cached_path(VOCAB))
    print("ckpt", ckpt)
    model = ui.load_model(V1_CFG, ckpt, mel_spec_type="vocos", vocab_file=vocab_path, device=device)
    model = model.to(dtype).eval()
    vocoder = ui.load_vocoder("vocos", device=device).eval()

    # --- reference voice: same preprocessing as TTS.infer + infer_batch_process ---
    ref_text_raw = Path(args.ref_text_file).read_text(encoding="utf-8").strip()
    ref_wav_path, ref_text = ui.preprocess_ref_audio_text(args.ref_audio, ref_text_raw, device=device)
    audio, sr = torchaudio.load(ref_wav_path)
    if audio.shape[0] > 1:
        audio = audio.mean(dim=0, keepdim=True)
    rms = float(torch.sqrt(torch.mean(torch.square(audio))))
    if rms < ui.target_rms:
        audio = audio * ui.target_rms / rms
    if sr != ui.target_sample_rate:
        audio = torchaudio.transforms.Resample(sr, ui.target_sample_rate)(audio)
    ref_frames = audio.shape[-1] // ui.hop_length
    with torch.no_grad():
        ref_mel = model.mel_spec(audio.to(device)).permute(0, 2, 1)[0].float().cpu().numpy()  # [n, 100]
    ref_mel = ref_mel[:ref_frames] if ref_mel.shape[0] > ref_frames else ref_mel
    ref_mel.astype("<f4").tofile(out / "ref_mel.f32")
    print(f"ref: {ref_mel.shape} frames={ref_frames} rms={rms:.4f} text={ref_text!r}")

    ratios = [len(ui.th_to_g2p(s)) / len(ui.normalize_text(s)) for s in CALIBRATION]
    vocab = sorted(model.vocab_char_map.items(), key=lambda kv: kv[1])
    manifest = dict(
        model=CKPT, vocoder="charactr/vocos-mel-24khz", dtype=args.dtype,
        sampleRate=ui.target_sample_rate, hop=ui.hop_length, nMels=ui.n_mel_channels,
        nfeStep=ui.nfe_step, cfgStrength=ui.cfg_strength, swayCoef=ui.sway_sampling_coef, targetRms=ui.target_rms,
        maxChars=100, refText=ref_text, refFrames=int(ref_mel.shape[0]), refRms=rms,
        ipaPerChar=float(np.mean(ratios)), ipaPerCharSpread=[float(min(ratios)), float(max(ratios))],
        vocab=[c for c, _ in vocab],
    )
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")

    # --- export ---
    flow = FlowStep(model.transformer, dtype).eval()
    voc = VocosDecode(vocoder).to(device).eval()
    n, nt = 400, 120
    ex = (
        torch.randn(1, n, 100, device=device), torch.randn(1, n, 100, device=device),
        torch.randint(0, len(vocab), (1, nt), device=device), torch.tensor([0.5], device=device),
        torch.tensor([2.0], device=device),
    )
    flow_path = out / f"f5_flow_{args.dtype}.onnx"
    t0 = time.time()
    if not args.skip_flow:
        with torch.no_grad():
            torch.onnx.export(
                flow, ex, str(flow_path), dynamo=False, opset_version=17,
                input_names=["x", "cond", "text", "t", "cfg"], output_names=["flow"],
                dynamic_axes={"x": {1: "n"}, "cond": {1: "n"}, "text": {1: "nt"}, "flow": {1: "n"}},
            )
        print(f"flow exported in {time.time() - t0:.1f}s")
    voc_path = out / "vocos_decode.onnx"
    with torch.no_grad():
        torch.onnx.export(
            voc, (torch.randn(1, 100, n, device=device),), str(voc_path), dynamo=False, opset_version=17,
            input_names=["mel"], output_names=["wav"], dynamic_axes={"mel": {2: "f"}, "wav": {1: "l"}},
        )

    # --- parity vs torch (ORT CPU) ---
    import onnxruntime as ort

    so = ort.SessionOptions()
    flow_s = ort.InferenceSession(str(flow_path), so, providers=["CPUExecutionProvider"])
    voc_s = ort.InferenceSession(str(voc_path), so, providers=["CPUExecutionProvider"])
    feeds = dict(zip(["x", "cond", "text", "t", "cfg"], [e.cpu().numpy() for e in ex]))
    with torch.no_grad():
        ref_flow = flow(*ex).cpu().numpy()
        ref_wav = vocoder.decode(ex[0].permute(0, 2, 1)[:, :, :200]).cpu().numpy()
    flow_diff = float(np.abs(flow_s.run(None, feeds)[0] - ref_flow).max())
    voc_diff = float(np.abs(voc_s.run(None, {"mel": ex[0].permute(0, 2, 1)[:, :, :200].cpu().numpy()})[0] - ref_wav).max())
    print(f"parity: flow max|diff|={flow_diff:.4g} (|ref| max {np.abs(ref_flow).max():.3g}), vocos max|diff|={voc_diff:.4g}")

    # --- fixture: full JS-equivalent pipeline on ORT CPU with saved noise ---
    gen = ui.normalize_text(args.fixture_text)
    rt = ref_text + " " if len(ref_text[-1]) == 1 else ref_text
    full = rt + " " + gen
    vmap = model.vocab_char_map
    tokens = np.array([[vmap.get(c, 0) for c in full]], dtype=np.int64)
    gen_len = int(len(ui.th_to_g2p(gen)) * 5 / 1.0)
    gen_len = gen_len * 2 if gen_len < 50 else gen_len
    dur = max(ref_frames + gen_len, max(tokens.shape[1], ref_frames) + 1)
    rng = np.random.default_rng(0)
    noise = rng.standard_normal((1, dur, 100)).astype(np.float32)
    cond = np.zeros((1, dur, 100), np.float32)
    cond[0, :ref_frames] = ref_mel[:ref_frames]
    ts = np.linspace(0, 1, ui.nfe_step + 1)
    ts = (ts + ui.sway_sampling_coef * (np.cos(np.pi / 2 * ts) - 1 + ts)).astype(np.float32)
    x = noise.copy()
    t0 = time.time()
    for i in range(ui.nfe_step):
        fl = flow_s.run(None, dict(x=x, cond=cond, text=tokens, t=np.array([ts[i]], np.float32), cfg=np.array([2.0], np.float32)))[0]
        x = x + (ts[i + 1] - ts[i]) * fl
    cpu_flow_s = time.time() - t0
    mel = x[:, ref_frames:, :].transpose(0, 2, 1)
    wav = voc_s.run(None, {"mel": np.ascontiguousarray(mel)})[0][0]
    if rms < ui.target_rms:
        wav = wav * rms / ui.target_rms
    sf.write(out / "fixture" / "expected.wav", wav, ui.target_sample_rate)
    noise.astype("<f4").tofile(out / "fixture" / "noise.f32")
    wav.astype("<f4").tofile(out / "fixture" / "expected.f32")
    (out / "fixture" / "fixture.json").write_text(json.dumps(dict(
        text=args.fixture_text, normalized=gen, tokens=tokens[0].tolist(), duration=int(dur), refFrames=ref_frames,
        expectedSamples=int(wav.shape[0]), ortCpuFlowSeconds=cpu_flow_s,
    ), ensure_ascii=False), encoding="utf-8")
    print(f"fixture: dur={dur} frames, wav {wav.shape[0] / 24000:.2f}s, ORT-CPU 32 steps {cpu_flow_s:.1f}s")

    # Torch end-to-end reference on the same text (different noise) for a listening comparison.
    from f5_tts_th.tts import TTS  # noqa: E402
    tts = TTS.__new__(TTS)
    tts.model_type, tts.vocoder_name, tts.f5_model, tts.vocoder = "v1", "vocos", model, vocoder
    torch_wav = tts.infer(ref_audio=args.ref_audio, ref_text=ref_text_raw, gen_text=args.fixture_text)
    sf.write(out / "fixture" / "torch_reference.wav", torch_wav, ui.target_sample_rate)

    lines = []
    for p in sorted(out.rglob("*")):
        if p.is_file() and p.name != "sha256.txt":
            lines.append(f"{sha256(p)}  {p.stat().st_size:>12}  {p.relative_to(out).as_posix()}")
    (out / "sha256.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    print(json.dumps(dict(flow_diff=flow_diff, voc_diff=voc_diff, ipaPerChar=manifest["ipaPerChar"])))


if __name__ == "__main__":
    main()
