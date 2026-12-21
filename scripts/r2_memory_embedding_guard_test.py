from __future__ import annotations

import unittest

from r2_memory_embedding_guard import (
    ISOLATED_OLLAMA_ENDPOINT,
    MIN_FREE_MEMORY_BYTES,
    ResourcePreflightError,
    check_preflight,
    validate_endpoint,
    validate_expected_model_digest,
    validate_loaded_model_digest,
    validate_model_tag_digest,
)


class MemoryEmbeddingGuardTests(unittest.TestCase):
    def test_accepts_only_the_isolated_loopback_endpoint(self) -> None:
        self.assertEqual(validate_endpoint(ISOLATED_OLLAMA_ENDPOINT), ISOLATED_OLLAMA_ENDPOINT)
        for endpoint in (
            "http://127.0.0.1:11434",
            "http://localhost:11435",
            "https://127.0.0.1:11435",
            "http://127.0.0.1:11435/",
            "http://192.168.1.20:11435",
        ):
            with self.subTest(endpoint=endpoint), self.assertRaises(ResourcePreflightError):
                validate_endpoint(endpoint)

    def test_requires_eight_gib_before_any_probe(self) -> None:
        with self.assertRaisesRegex(ResourcePreflightError, "No Ollama request was sent"):
            check_preflight(
                ISOLATED_OLLAMA_ENDPOINT,
                available_bytes=MIN_FREE_MEMORY_BYTES - 1,
            )

    def test_accepts_exactly_eight_gib_and_reports_sample(self) -> None:
        self.assertEqual(
            check_preflight(
                ISOLATED_OLLAMA_ENDPOINT,
                available_bytes=MIN_FREE_MEMORY_BYTES,
            ),
            {
                "endpoint": ISOLATED_OLLAMA_ENDPOINT,
                "available_memory_bytes": MIN_FREE_MEMORY_BYTES,
                "minimum_memory_bytes": MIN_FREE_MEMORY_BYTES,
            },
        )

    def test_rejects_invalid_resource_samples(self) -> None:
        for value in (-1, True, 1.5):
            with self.subTest(value=value), self.assertRaises(ResourcePreflightError):
                check_preflight(ISOLATED_OLLAMA_ENDPOINT, available_bytes=value)

    def test_requires_a_pinned_sha256_model_digest(self) -> None:
        for value in (None, "", "a" * 63, "g" * 64):
            with self.subTest(value=value), self.assertRaises(ResourcePreflightError):
                validate_expected_model_digest(value)
        self.assertEqual(validate_expected_model_digest("A" * 64), "a" * 64)

    def test_tag_digest_must_match_before_inference(self) -> None:
        model = {"name": "embeddinggemma:latest", "digest": "a" * 64}
        self.assertEqual(
            validate_model_tag_digest("embeddinggemma:latest", [model], "A" * 64),
            "a" * 64,
        )
        with self.assertRaisesRegex(ResourcePreflightError, "tag does not match"):
            validate_model_tag_digest("embeddinggemma:latest", [model], "b" * 64)
        for entries in ([], [model, model]):
            with self.subTest(entries=entries), self.assertRaises(ResourcePreflightError):
                validate_model_tag_digest("embeddinggemma:latest", entries, "a" * 64)

    def test_loaded_model_must_match_pinned_digest(self) -> None:
        model = {"name": "embeddinggemma:latest", "digest": "a" * 64}
        self.assertEqual(
            validate_loaded_model_digest("embeddinggemma:latest", [model], "a" * 64),
            "a" * 64,
        )
        with self.assertRaisesRegex(ResourcePreflightError, "loaded model does not match"):
            validate_loaded_model_digest(
                "embeddinggemma:latest", [{**model, "digest": "b" * 64}], "a" * 64
            )


if __name__ == "__main__":
    unittest.main()
