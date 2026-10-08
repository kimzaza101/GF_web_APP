"""Tests for TTS FIFO Queue and Interruption Model."""

from app.core.queue import JobStatus, TTSJob, TTSQueueManager


def test_queue_fifo_and_chunk_ordering() -> None:
    queue = TTSQueueManager()

    job1 = TTSJob(
        request_id="conv1-msg1-chunk0",
        text="สวัสดีครับ",
        conversation_id="conv1",
        message_id="msg1",
        chunk_index=0,
    )
    job2 = TTSJob(
        request_id="conv1-msg1-chunk1",
        text="วันนี้มีงานสองอย่าง",
        conversation_id="conv1",
        message_id="msg1",
        chunk_index=1,
    )
    job3 = TTSJob(
        request_id="conv1-msg1-chunk2",
        text="พร้อมเริ่มเลยไหมครับ",
        conversation_id="conv1",
        message_id="msg1",
        chunk_index=2,
    )

    queue.submit_job(job1)
    queue.submit_job(job2)
    queue.submit_job(job3)

    conv_jobs = queue.get_conversation_jobs("conv1")
    assert len(conv_jobs) == 3
    assert [j.chunk_index for j in conv_jobs] == [0, 1, 2]
    assert [j.request_id for j in conv_jobs] == [
        "conv1-msg1-chunk0",
        "conv1-msg1-chunk1",
        "conv1-msg1-chunk2",
    ]


def test_queue_interruption_cancels_pending_jobs() -> None:
    queue = TTSQueueManager()

    job1 = TTSJob(
        request_id="conv1-chunk0",
        text="กำลังพูดอยู่",
        conversation_id="conv1",
        status=JobStatus.READY,
    )
    job2 = TTSJob(
        request_id="conv1-chunk1",
        text="ประโยคถัดไป",
        conversation_id="conv1",
        status=JobStatus.SYNTHESIZING,
    )
    job3 = TTSJob(
        request_id="conv1-chunk2",
        text="ประโยคสุดท้าย",
        conversation_id="conv1",
        status=JobStatus.PENDING,
    )

    queue.submit_job(job1)
    queue.submit_job(job2)
    queue.submit_job(job3)

    # User interrupts conversation
    cancelled = queue.interrupt_conversation("conv1")
    assert cancelled == 2  # job2 and job3 were synthesizing/pending

    assert queue.get_job("conv1-chunk0").status == JobStatus.READY
    assert queue.get_job("conv1-chunk1").status == JobStatus.CANCELLED
    assert queue.get_job("conv1-chunk2").status == JobStatus.CANCELLED


def test_queue_cancel_single_request() -> None:
    queue = TTSQueueManager()
    job = TTSJob(request_id="req-single", text="ข้อความเดียว")
    queue.submit_job(job)

    assert queue.cancel_request("req-single") is True
    assert queue.get_job("req-single").status == JobStatus.CANCELLED
