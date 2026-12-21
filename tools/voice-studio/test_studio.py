"""Isolated HTTP/voice-selection tests. Never load a model or Owner recordings."""
import io
import ast
import json
import os
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import Mock, patch
from types import SimpleNamespace

import httpx
import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import server
from app.core import voice_selection
from app.api import routes_tts
from app.core.config import Settings
from app.core.queue import TTSQueueManager


def wav(seconds=4, silent=False):
    data = np.zeros(int(24000 * seconds)) if silent else 0.2 * np.sin(np.arange(int(24000 * seconds)) * 2 * np.pi * 220 / 24000)
    output = io.BytesIO()
    sf.write(output, data, 24000, format="WAV", subtype="PCM_16")
    return output.getvalue()


class StudioTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.references = self.root / "voices"
        self.references.mkdir()
        self.patches = [patch.object(server, "DATA", self.root / "data"), patch.object(server, "REFERENCES", self.references), patch.object(voice_selection, "VOICE_ROOT", self.references), patch.dict(os.environ, {"VOICE_STUDIO_DATA": str(self.root / "data")})]
        for item in self.patches:
            item.start()
        self.client = TestClient(server.app, headers={"X-Voice-Studio": "1"})

    def tearDown(self):
        self.client.close()
        for item in reversed(self.patches):
            item.stop()
        self.temp.cleanup()

    def upload(self, **kwargs):
        return self.client.post("/api/voices", data={"name": "เสียงทดสอบ", "reference_text": "ข้อความจำลองสำหรับทดสอบ", "consent": kwargs.get("consent", "yes")}, files={"audio": ("../fixture.wav", kwargs.get("audio", wav()), "audio/wav")})

    def test_save_and_reload_reference_without_activation(self):
        response = self.upload()
        self.assertEqual(response.status_code, 201)
        profile = response.json()
        self.assertEqual(len(self.client.get("/api/voices").json()), 1)
        self.assertTrue(self.client.get(f"/api/voices/{profile['id']}/reference.wav").content.startswith(b"RIFF"))
        self.assertIsNone(voice_selection.selected_voice())
        self.assertFalse((self.root / "fixture.wav").exists())

    def test_reject_silence_invalid_file_duration_and_no_consent(self):
        for kwargs in [{"audio": wav(silent=True)}, {"audio": b"not wav"}, {"audio": wav(1)}, {"consent": "no"}]:
            with self.subTest(kwargs=list(kwargs)):
                self.assertEqual(self.upload(**kwargs).status_code, 400)
        self.assertEqual(self.client.get("/api/voices").json(), [])

    def test_reject_cross_origin_and_missing_mutation_header(self):
        self.assertEqual(self.client.post("/api/active", json={}, headers={"Origin": "https://untrusted.example"}).status_code, 403)
        with TestClient(server.app) as client:
            self.assertEqual(client.post("/api/active", json={}).status_code, 403)
        self.assertEqual(self.client.get("/", headers={"Host": "attacker.example"}).status_code, 400)

    def test_generation_activation_restore_and_download(self):
        profile = self.upload().json()
        captured = []

        def transport(request):
            captured.append(json.loads(request.content))
            return httpx.Response(200, content=wav(), headers={"content-type": "audio/wav"})

        real_client = httpx.Client
        with patch.object(server, "status", return_value={"engine": {"ready": True}}), patch.object(server.httpx, "Client", side_effect=lambda **kw: real_client(transport=httpx.MockTransport(transport), **kw)):
            response = self.client.post("/api/generate", json={"voice_id": profile["id"], "text": "ประโยคทดสอบใหม่", "speed": 1.1, "step": 48, "cfg": 2.7})
        self.assertEqual(response.status_code, 202)
        job = self.client.get(f"/api/jobs/{response.json()['id']}").json()
        self.assertEqual(job["status"], "complete")
        self.assertEqual(captured[0]["ref_audio"], profile["reference_audio"])
        self.assertEqual(captured[0]["ref_text"], profile["reference_text"])
        self.assertEqual(captured[0]["step"], 48)
        self.assertEqual(captured[0]["cfg"], 2.7)
        self.assertEqual(job["speed"], 1.1)
        self.assertTrue(self.client.get(f"/api/jobs/{job['id']}/audio.wav").content.startswith(b"RIFF"))
        self.assertEqual(self.client.post("/api/active", json={"voice_id": profile["id"], "preview_id": job["id"]}).status_code, 200)
        self.assertEqual(voice_selection.selected_voice()["id"], profile["id"])
        self.assertEqual(voice_selection.selected_voice()["synthesis"], {"speed": 1.1, "step": 48, "cfg": 2.7})
        self.assertEqual(self.client.post("/api/active", json={"voice_id": None}).status_code, 200)
        self.assertIsNone(voice_selection.selected_voice())
        self.assertTrue((self.references / profile["reference_audio"]).exists())

    def test_activation_requires_matching_completed_preview(self):
        first, second = self.upload().json(), self.upload().json()
        self.assertEqual(self.client.post("/api/active", json={"voice_id": first["id"]}).status_code, 400)
        job_id = uuid.uuid4().hex
        server.atomic_json(server.object_path("jobs", job_id), {"id": job_id, "voice_id": second["id"], "status": "complete"})
        server.object_path("jobs", job_id, ".wav").write_bytes(wav())
        self.assertEqual(self.client.post("/api/active", json={"voice_id": first["id"], "preview_id": job_id}).status_code, 409)
        self.assertIsNone(voice_selection.selected_voice())

    def test_unready_engine_and_busy_job_are_not_success(self):
        profile = self.upload().json()
        payload = {"voice_id": profile["id"], "text": "ทดสอบ"}
        with patch.object(server, "status", return_value={"engine": {"ready": False}}):
            self.assertEqual(self.client.post("/api/generate", json=payload).status_code, 503)
        with patch.object(server, "status", return_value={"engine": {"ready": True}}):
            server.MODEL_LOCK.acquire()
            try:
                self.assertEqual(self.client.post("/api/generate", json=payload).status_code, 409)
            finally:
                server.MODEL_LOCK.release()

    def test_corrupt_selection_fails_closed(self):
        server.atomic_json(voice_selection.selection_path(), {"id": "../other", "reference_audio": "../other.wav", "reference_text": "x"})
        with self.assertRaises(ValueError):
            voice_selection.selected_voice()
        self.assertEqual(self.client.post("/api/active", json={"voice_id": None}).status_code, 200)

    def test_parameter_bounds_are_validated(self):
        for tuning in [{"step": 0}, {"step": 65}, {"cfg": -1}, {"cfg": 5.1}, {"speed": 2}]:
            self.assertEqual(self.client.post("/api/generate", json={"voice_id": uuid.uuid4().hex, "text": "x", **tuning}).status_code, 422)

    def test_resource_failure_preserves_actionable_code(self):
        profile = self.upload().json()
        real_client = httpx.Client
        transport = httpx.MockTransport(lambda request: httpx.Response(503, json={"detail": {"code": "TTS_RESOURCE_LIMIT", "message": "upstream text must not be copied"}}))
        with patch.object(server, "status", return_value={"engine": {"ready": True}}), patch.object(server.httpx, "Client", side_effect=lambda **kw: real_client(transport=transport, **kw)):
            response = self.client.post("/api/generate", json={"voice_id": profile["id"], "text": "ทดสอบ"})
        job = self.client.get(f"/api/jobs/{response.json()['id']}").json()
        self.assertEqual(job["error_code"], "TTS_RESOURCE_LIMIT")
        self.assertIn("RAM", job["error"])
        self.assertNotIn("upstream text", job["error"])
        self.assertFalse(server.MODEL_LOCK.locked())

    def test_health_uses_exact_cold_and_loaded_memory_guards(self):
        tree = ast.parse((server.TTS_ROOT / "scripts" / "f5_service.py").read_text(encoding="utf-8"))
        nodes = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "_inference_memory_state"]
        namespace = {"torch": SimpleNamespace(cuda=SimpleNamespace(mem_get_info=lambda: (8 * 1024**3, 16 * 1024**3))), "_available_physical_memory_bytes": lambda: 5 * 1024**3}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "memory_guard", "exec"), namespace)
        check = namespace["_inference_memory_state"]
        self.assertTrue(check(False)["memory_ready"])
        namespace["_available_physical_memory_bytes"] = lambda: 4 * 1024**3
        self.assertFalse(check(False)["memory_ready"])
        self.assertTrue(check(True)["memory_ready"])
        namespace["_available_physical_memory_bytes"] = lambda: None
        self.assertFalse(check(True)["memory_ready"])

    def test_aria_cache_changes_per_voice_and_restores_original(self):
        profile = self.upload().json()
        server.atomic_json(voice_selection.selection_path(), profile)
        cache = Mock()
        cache.compute_key.side_effect = lambda **kw: kw["voice_id"]
        cache.get.return_value = None
        manager = Mock()
        manager.synthesize.return_value = (wav(), "f5_thai", False, None)
        payload = routes_tts.TTSRequest(text="ทดสอบแคช", voice_id="secretary_main")
        settings = Settings(base_dir=self.root)
        routes_tts.synthesize_text(payload, settings, cache, TTSQueueManager(), manager, None)
        self.assertEqual(cache.compute_key.call_args.kwargs["voice_id"], f"secretary_main@{profile['id']}")
        self.assertEqual(manager.synthesize.call_args.kwargs["reference_audio"], profile["reference_audio"])
        voice_selection.selection_path().unlink()
        routes_tts.synthesize_text(payload, settings, cache, TTSQueueManager(), manager, None)
        self.assertEqual(cache.compute_key.call_args.kwargs["voice_id"], "secretary_main")
        self.assertIsNone(manager.synthesize.call_args.kwargs["reference_audio"])
        tuned = {**profile, "preview_id": uuid.uuid4().hex, "synthesis": {"speed": 1.1, "step": 48, "cfg": 2.7}}
        server.atomic_json(voice_selection.selection_path(), tuned)
        routes_tts.synthesize_text(payload, settings, cache, TTSQueueManager(), manager, None)
        self.assertEqual(cache.compute_key.call_args.kwargs["voice_id"], f"secretary_main@{profile['id']}@{tuned['preview_id']}")
        self.assertEqual(manager.synthesize.call_args.kwargs["sampling_steps"], 48)
        self.assertEqual(manager.synthesize.call_args.kwargs["cfg_strength"], 2.7)
        self.assertAlmostEqual(manager.synthesize.call_args.kwargs["speed"], 1.1)
        payload.voice_id = "other_voice"
        server.atomic_json(voice_selection.selection_path(), profile)
        routes_tts.synthesize_text(payload, settings, cache, TTSQueueManager(), manager, None)
        self.assertEqual(cache.compute_key.call_args.kwargs["voice_id"], "other_voice")
        self.assertIsNone(manager.synthesize.call_args.kwargs["reference_audio"])


if __name__ == "__main__":
    unittest.main()
