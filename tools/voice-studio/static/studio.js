const $ = (id) => document.getElementById(id);
let profiles = [],
  selectedFile = null,
  previewURL = null,
  currentResult = null;
let engineReady = false,
  busy = false,
  recorder = null,
  recordingTimer = null;
let recordingStream = null,
  watchedJob = null,
  pollTimer = null;
const listened = new Set();

function notice(message, success = false) {
  $("notice").textContent = message;
  $("notice").className = `notice${success ? " success" : ""}`;
  $("notice").hidden = false;
}
async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "X-Voice-Studio": "1", ...options.headers },
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "ข้อมูลไม่ครบหรือไม่ถูกต้อง ลองตรวจแบบฟอร์มอีกครั้ง",
    );
  return data;
}
function post(path, payload) {
  return api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
function updateControls() {
  $("generate").disabled = !engineReady || busy || !$("voice-select").value;
  $("save-voice").disabled = busy || !!recorder;
  $("voice-select").disabled = busy;
  $("activate").disabled =
    busy || !currentResult || !listened.has(currentResult.id);
}
async function refreshStatus() {
  try {
    const data = await api("/api/status");
    engineReady = data.engine.ready;
    $("engine-dot").className = `status-dot${engineReady ? " ready" : ""}`;
    $("engine-label").textContent = engineReady
      ? "พร้อมสร้างเสียง"
      : "เครื่องสร้างเสียงยังไม่พร้อม";
    $("engine-hint").textContent = engineReady
      ? data.engine.loaded
        ? "F5-TTS · โมเดลพร้อมใช้งาน"
        : "F5-TTS · โหลดโมเดลเมื่อสร้างครั้งแรก"
      : data.engine.reason || "เปิดด้วย start.ps1 แล้วกดตรวจอีกครั้ง";
    $("generate").title = engineReady
      ? ""
      : data.engine.reason || "เครื่องสร้างเสียงยังไม่พร้อม";
    $("active-name").textContent = data.active_error || data.active_name;
    $("restore-original").disabled = !data.active_id && !data.active_error;
    updateControls();
  } catch (error) {
    engineReady = false;
    $("engine-label").textContent = "เชื่อมต่อเว็บไม่สำเร็จ";
    updateControls();
    notice(error.message);
  }
}
function selectVoice() {
  const voice = profiles.find((item) => item.id === $("voice-select").value);
  $("selected-description").textContent = voice
    ? `ต้นแบบ ${voice.duration} วินาที · ${voice.reference_text}`
    : "บันทึกเสียงต้นแบบของคุณก่อน";
  $("saved-reference").hidden = !voice;
  if (voice) $("saved-reference").src = `/api/voices/${voice.id}/reference.wav`;
  else $("saved-reference").removeAttribute("src");
  updateControls();
}
async function refreshVoices(selected) {
  profiles = await api("/api/voices");
  const previous = selected || $("voice-select").value;
  $("voice-select").replaceChildren();
  if (!profiles.length)
    $("voice-select").add(
      new Option("ยังไม่มีเสียง — บันทึกเสียงต้นแบบก่อน", ""),
    );
  for (const profile of profiles)
    $("voice-select").add(new Option(profile.name, profile.id));
  if (profiles.some((item) => item.id === previous))
    $("voice-select").value = previous;
  selectVoice();
}
function drawWaveform(audio) {
  const canvas = $("waveform"),
    ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor((canvas.clientWidth || 400) * ratio);
  canvas.height = 64 * ratio;
  const context = canvas.getContext("2d"),
    samples = audio.getChannelData(0);
  context.scale(ratio, ratio);
  context.strokeStyle = "#b5263a";
  context.lineWidth = 2;
  const width = canvas.width / ratio,
    bars = Math.floor(width / 4),
    step = Math.max(1, Math.floor(samples.length / bars));
  context.beginPath();
  for (let index = 0; index < bars; index++) {
    let peak = 0;
    for (let offset = 0; offset < step; offset++)
      peak = Math.max(peak, Math.abs(samples[index * step + offset] || 0));
    const height = Math.max(1, Math.min(29, peak * 29));
    context.moveTo(index * 4, 32 - height);
    context.lineTo(index * 4, 32 + height);
  }
  context.stroke();
}
async function chooseFile(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    notice("ไฟล์ใหญ่เกิน 10 MB เลือกเสียงสั้นลง");
    return;
  }
  if (!file.name.toLowerCase().endsWith(".wav")) {
    notice("ใช้ไฟล์ WAV หรืออัดเสียงผ่านปุ่มไมโครโฟน");
    return;
  }
  const audioContext = new AudioContext();
  try {
    const decoded = await audioContext.decodeAudioData(
      await file.arrayBuffer(),
    );
    if (decoded.duration < 3 || decoded.duration > 20)
      throw new Error("เลือกเสียงพูดต่อเนื่องความยาว 3–20 วินาที");
    selectedFile = file;
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = URL.createObjectURL(file);
    $("reference-player").src = previewURL;
    $("file-label").textContent = file.name;
    $("reference-preview").hidden = false;
    $("reference-info").textContent =
      `${decoded.duration.toFixed(1)} วินาที · ${(file.size / 1024).toFixed(0)} KB`;
    drawWaveform(decoded);
    $("notice").hidden = true;
  } catch (error) {
    notice(error.message || "อ่านไฟล์เสียงนี้ไม่ได้ ลองไฟล์ WAV อื่น");
  } finally {
    await audioContext.close();
  }
}
function encodeWav(buffer) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
    buffer.getChannelData(index),
  );
  const length = buffer.length,
    data = new ArrayBuffer(44 + length * 2),
    view = new DataView(data);
  function text(offset, value) {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  }
  text(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, length * 2, true);
  for (let i = 0; i < length; i++) {
    const sample = Math.max(
      -1,
      Math.min(
        1,
        channels.reduce((sum, channel) => sum + channel[i], 0) /
          channels.length,
      ),
    );
    view.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return new File([data], `recording-${Date.now()}.wav`, { type: "audio/wav" });
}
function stopRecording() {
  if (recorder?.state === "recording") recorder.stop();
}
$("record").addEventListener("click", async () => {
  if (recorder) {
    stopRecording();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    notice("เบราว์เซอร์นี้อัดเสียงไม่ได้ เลือกไฟล์ WAV แทน");
    return;
  }
  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    recorder = new MediaRecorder(recordingStream);
    const chunks = [],
      started = Date.now();
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener("stop", async () => {
      clearInterval(recordingTimer);
      recordingStream.getTracks().forEach((track) => track.stop());
      const mime = recorder.mimeType;
      recorder = null;
      recordingStream = null;
      $("record-label").textContent = "อัดเสียงใหม่";
      updateControls();
      const context = new AudioContext();
      try {
        const decoded = await context.decodeAudioData(
          await new Blob(chunks, { type: mime }).arrayBuffer(),
        );
        await chooseFile(encodeWav(decoded));
      } catch {
        notice("แปลงเสียงอัดไม่ได้ ลองใหม่หรือเลือก WAV");
      } finally {
        await context.close();
      }
    });
    recorder.start();
    updateControls();
    $("record-label").textContent = "หยุดอัด · 0 วินาที";
    recordingTimer = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      $("record-label").textContent = `หยุดอัด · ${seconds} วินาที`;
      if (seconds >= 15) stopRecording();
    }, 250);
  } catch {
    recordingStream?.getTracks().forEach((track) => track.stop());
    recorder = null;
    recordingStream = null;
    updateControls();
    notice("ใช้ไมโครโฟนไม่ได้ กรุณาอนุญาตสิทธิ์หรือลองเลือกไฟล์ WAV");
  }
});
$("audio-file").addEventListener("change", (event) =>
  chooseFile(event.target.files[0]),
);
for (const eventName of ["dragover", "dragleave", "drop"])
  $("dropzone").addEventListener(eventName, (event) => {
    event.preventDefault();
    $("dropzone").classList.toggle("dragover", eventName === "dragover");
    if (eventName === "drop") chooseFile(event.dataTransfer.files[0]);
  });
$("voice-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedFile) {
    notice("เลือกไฟล์เสียงหรืออัดเสียงก่อนบันทึก");
    return;
  }
  const data = new FormData();
  data.append("name", $("voice-name").value);
  data.append("reference_text", $("reference-text").value);
  data.append("consent", $("consent").checked ? "yes" : "no");
  data.append("audio", selectedFile);
  busy = true;
  updateControls();
  $("save-voice").textContent = "กำลังบันทึก…";
  try {
    const voice = await api("/api/voices", { method: "POST", body: data });
    await refreshVoices(voice.id);
    notice(
      `บันทึก “${voice.name}” แล้ว ลองสร้างตัวอย่างเพื่อฟังก่อนเลือกใช้`,
      true,
    );
  } catch (error) {
    notice(error.message);
  } finally {
    busy = false;
    $("save-voice").textContent = "บันทึกเสียงต้นแบบ";
    updateControls();
  }
});
$("voice-select").addEventListener("change", selectVoice);
$("speed").addEventListener("input", () => {
  $("speed-value").textContent = `${Number($("speed").value).toFixed(2)}×`;
});
$("speech-text").addEventListener("input", () => {
  $("text-count").textContent = `${$("speech-text").value.length} / 500`;
});
$("sample-text").addEventListener("click", () => {
  $("speech-text").value =
    "สวัสดีค่ะ วันนี้อยากให้ช่วยอะไรดีคะ ฉันพร้อมอยู่ข้าง ๆ และช่วยให้ทุกอย่างเป็นเรื่องง่ายขึ้นค่ะ";
  $("speech-text").dispatchEvent(new Event("input"));
});
function showResult(job) {
  currentResult = job;
  $("result").hidden = false;
  $("empty-result").hidden = true;
  $("result-text").textContent =
    `${job.voice_name} · ${job.duration} วินาที · ความเร็ว ${job.speed}× · Steps ${job.step ?? 32} · CFG ${job.cfg ?? 2}\n${job.text}`;
  $("result-player").src = `/api/jobs/${job.id}/audio.wav`;
  $("download-audio").href = `/api/jobs/${job.id}/audio.wav`;
  $("listen-hint").textContent = listened.has(job.id)
    ? "ถูกใจแล้ว เลือกให้ ARIA ใช้ได้เลย"
    : "กดเล่นเพื่อฟังตัวอย่าง ก่อนเลือกใช้";
  updateControls();
}
async function refreshHistory() {
  const jobs = await api("/api/jobs");
  $("history-list").replaceChildren();
  if (!jobs.length) {
    const empty = document.createElement("p");
    empty.className = "help";
    empty.textContent = "ยังไม่มีตัวอย่างเสียง";
    $("history-list").append(empty);
  }
  for (const job of jobs) {
    const row = document.createElement("div"),
      name = document.createElement("strong"),
      text = document.createElement("p"),
      action = document.createElement("button");
    row.className = "history-row";
    name.textContent = job.voice_name;
    text.textContent = job.text;
    text.title = job.text;
    action.className = "text-button";
    action.type = "button";
    action.textContent =
      job.status === "complete"
        ? "ฟังตัวอย่าง"
        : job.status === "failed"
          ? "ไม่สำเร็จ"
          : "กำลังสร้าง…";
    action.disabled = job.status !== "complete" || busy;
    action.addEventListener("click", () => {
      showResult(job);
      $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    row.append(name, text, action);
    $("history-list").append(row);
  }
  return jobs;
}
async function watchJob(id) {
  watchedJob = id;
  try {
    const job = await api(`/api/jobs/${id}`);
    if (job.status === "complete" || job.status === "failed") {
      busy = false;
      watchedJob = null;
      $("generation-progress").hidden = true;
      updateControls();
      if (job.status === "complete") showResult(job);
      else notice(job.error || "สร้างเสียงไม่สำเร็จ ลองใหม่อีกครั้ง");
      await refreshHistory();
      await refreshStatus();
      return;
    }
    pollTimer = setTimeout(() => watchJob(id), 1800);
  } catch (error) {
    // Keep the job id and resume after a transient disconnect.
    notice(`${error.message} · จะลองเชื่อมต่ออีกครั้ง`);
    pollTimer = setTimeout(() => watchJob(id), 5000);
  }
}
$("generate-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  updateControls();
  $("notice").hidden = true;
  $("generation-progress").hidden = false;
  try {
    const job = await post("/api/generate", {
      voice_id: $("voice-select").value,
      text: $("speech-text").value,
      speed: Number($("speed").value),
      step: Number($("sampling-steps").value),
      cfg: Number($("cfg-strength").value),
    });
    await watchJob(job.id);
  } catch (error) {
    busy = false;
    $("generation-progress").hidden = true;
    updateControls();
    notice(error.message);
    await refreshStatus();
  }
});
$("sampling-steps").addEventListener("input", () => {
  $("steps-value").textContent = $("sampling-steps").value;
});
$("cfg-strength").addEventListener("input", () => {
  $("cfg-value").textContent = Number($("cfg-strength").value).toFixed(1);
});
$("reset-tuning").addEventListener("click", () => {
  for (const [id, value] of [
    ["speed", "1"],
    ["sampling-steps", "32"],
    ["cfg-strength", "2"],
  ]) {
    $(id).value = value;
    $(id).dispatchEvent(new Event("input"));
  }
});
$("result-player").addEventListener("timeupdate", () => {
  if (
    currentResult &&
    $("result-player").currentTime >= Math.min(2, currentResult.duration * 0.5)
  ) {
    listened.add(currentResult.id);
    $("listen-hint").textContent = "ถูกใจแล้ว เลือกให้ ARIA ใช้ได้เลย";
    updateControls();
  }
});
$("activate").addEventListener("click", async () => {
  if (!currentResult || !listened.has(currentResult.id)) return;
  const result = currentResult;
  busy = true;
  updateControls();
  try {
    const active = await post("/api/active", {
      voice_id: result.voice_id,
      preview_id: result.id,
    });
    notice(
      `เลือก “${active.name}” ให้ ARIA แล้ว คำขอสร้างเสียงครั้งถัดไปจะใช้เสียงนี้`,
      true,
    );
    await refreshStatus();
  } catch (error) {
    notice(error.message);
  } finally {
    busy = false;
    updateControls();
  }
});
$("restore-original").addEventListener("click", async () => {
  try {
    await post("/api/active", { voice_id: null });
    notice("กลับไปใช้เสียงเดิมของ ARIA แล้ว", true);
    await refreshStatus();
  } catch (error) {
    notice(error.message);
  }
});
$("refresh-status").addEventListener("click", refreshStatus);
window.addEventListener("beforeunload", () => {
  clearInterval(statusTimer);
  recordingStream?.getTracks().forEach((track) => track.stop());
  clearInterval(recordingTimer);
  clearTimeout(pollTimer);
  if (previewURL) URL.revokeObjectURL(previewURL);
});
async function init() {
  await refreshStatus();
  try {
    await refreshVoices();
    const jobs = await refreshHistory();
    const pending = jobs.find((job) =>
      ["queued", "generating"].includes(job.status),
    );
    if (pending) {
      busy = true;
      $("generation-progress").hidden = false;
      updateControls();
      await watchJob(pending.id);
    }
  } catch (error) {
    notice(error.message);
  }
}
init();
const statusTimer = setInterval(() => {
  if (!document.hidden) refreshStatus();
}, 10000);
