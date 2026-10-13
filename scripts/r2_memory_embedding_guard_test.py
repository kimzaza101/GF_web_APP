from __future__ import annotations

import unittest

from r2_memory_embedding_guard import (
    ISOLATED_OLLAMA_ENDPOINT,
    MIN_FREE_MEMORY_BYTES,
    ResourcePreflightError,
    check_preflight,
    validate_endpoint,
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


if __name__ == "__main__":
    unittest.main()
