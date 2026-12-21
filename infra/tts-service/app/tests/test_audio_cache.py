from pathlib import Path

from app.core.cache import AudioCache, AudioObjectStore


def test_audio_cache_is_bounded_and_never_persists_to_disk(tmp_path: Path) -> None:
    clock = [100.0]
    cache = AudioCache(
        cache_dir=tmp_path / "cache",
        ttl_seconds=10,
        enabled=True,
        max_items=1,
        max_bytes=16,
        clock=lambda: clock[0],
    )
    first = b"first"
    second = b"second"
    cache.set("first", first, 50)
    assert cache.get("first") == (first, 50)
    cache.set("second", second, 60)
    assert cache.get("first") is None
    assert cache.get("second") == (second, 60)
    assert not (tmp_path / "cache").exists()

    clock[0] += 11
    assert cache.get("second") is None


def test_audio_object_store_expires_and_evicts_within_limits() -> None:
    clock = [0.0]
    store = AudioObjectStore(
        ttl_seconds=5,
        max_items=1,
        max_bytes=128,
        clock=lambda: clock[0],
    )
    first = store.put(b"first")
    assert store.get(first) == b"first"
    second = store.put(b"second")
    assert store.get(first) is None
    assert store.get(second) == b"second"
    clock[0] = 6.0
    assert store.get(second) is None
