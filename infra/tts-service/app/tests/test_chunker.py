"""Tests for Text Chunker."""

from app.core.chunker import TextChunker


def test_chunker_punctuation_split() -> None:
    chunker = TextChunker(soft_limit_chars=80, hard_limit_chars=140)
    text = "สวัสดีครับ. วันนี้มีงานสองอย่างนะ! พร้อมเริ่มไหม?"
    chunks = chunker.split_text(text)

    assert len(chunks) == 3
    assert chunks[0] == "สวัสดีครับ."
    assert chunks[1] == "วันนี้มีงานสองอย่างนะ!"
    assert chunks[2] == "พร้อมเริ่มไหม?"


def test_chunker_newline_and_ellipsis() -> None:
    chunker = TextChunker(soft_limit_chars=80, hard_limit_chars=140)
    text = "ข้อความแรก…\nข้อความที่สอง\r\nข้อความที่สาม"
    chunks = chunker.split_text(text)

    assert len(chunks) == 3
    assert chunks[0] == "ข้อความแรก…"
    assert chunks[1] == "ข้อความที่สอง"
    assert chunks[2] == "ข้อความที่สาม"


def test_chunker_hard_limit_force_split() -> None:
    chunker = TextChunker(soft_limit_chars=40, hard_limit_chars=60)
    # 100 character long sentence with no punctuation
    long_text = "ก" * 100
    chunks = chunker.split_text(long_text)

    assert len(chunks) >= 2
    for chunk in chunks:
        assert len(chunk) <= 60
    assert "".join(chunks) == long_text


def test_chunker_soft_limit_whitespace_split() -> None:
    chunker = TextChunker(soft_limit_chars=20, hard_limit_chars=50)
    text = "นี่คือข้อความที่ยาวพอสมควร เพื่อทดสอบการตัดคำตามช่องว่าง เมื่อเกิน soft limit"
    chunks = chunker.split_text(text)

    assert len(chunks) >= 2
    assert all(len(c) <= 50 for c in chunks)


def test_chunker_empty_and_whitespace() -> None:
    chunker = TextChunker()
    assert chunker.split_text("") == []
    assert chunker.split_text("   \n\t  ") == []


def test_chunker_stream_push_and_flush() -> None:
    chunker = TextChunker(soft_limit_chars=50, hard_limit_chars=100)
    emitted1 = chunker.push("สวัสดีครับ! ")
    assert emitted1 == ["สวัสดีครับ!"]

    emitted2 = chunker.push("กำลังคิดอยู่นะครับ")
    assert emitted2 == []

    emitted3 = chunker.push("…")
    assert emitted3 == ["กำลังคิดอยู่นะครับ…"]

    emitted4 = chunker.push(" ส่วนนี้ยังไม่มีเครื่องหมาย")
    emitted_final = chunker.flush()
    assert emitted_final == ["ส่วนนี้ยังไม่มีเครื่องหมาย"]
