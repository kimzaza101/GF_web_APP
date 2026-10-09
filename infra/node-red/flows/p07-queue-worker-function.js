const fetcher = global.get("fetch");
const AbortSignalApi = global.get("AbortSignal");
const BufferApi = global.get("Buffer");
const URLApi = global.get("URL");

const supabaseUrlValue = (env.get("SUPABASE_URL") || "").trim();
const publishableKey = (env.get("SUPABASE_PUBLISHABLE_KEY") || "").trim();
const workerEmail = (env.get("SUPABASE_WORKER_EMAIL") || "").trim();
const workerPassword = env.get("SUPABASE_WORKER_PASSWORD") || "";
const gatewayToken = env.get("GATEWAY_TOKEN") || "";
const gatewayUrl = (env.get("GATEWAY_URL") || "http://127.0.0.1:3002").trim();
const finalizerUrlValue = (env.get("API_FINALIZER_URL") || "http://127.0.0.1:3003/internal/ai-runs/finalize").trim();
const gatewayTimeoutMs = 300000;
const queueVisibilitySeconds = Number(env.get("P07_QUEUE_VISIBILITY_SECONDS") || 60);
const leaseSeconds = 180;
const leaseRenewEveryMs = 30000;
const maxAttempts = 3;
const maxResultBytes = 32768;
const faultSkipAckOnce = env.get("P07_FAULT_SKIP_ACK_ONCE") === "true";

function updateStatus(fill, text) {
  node.status({ fill: fill, shape: "dot", text: text });
}

function emit(status, requestId, runId, gatewayLatencyMs, details) {
  const payload = { event: "home_queue_worker", status: status };
  if (requestId) payload.request_id = requestId;
  if (runId) payload.run_id = runId;
  if (Number.isFinite(gatewayLatencyMs)) payload.gateway_latency_ms = gatewayLatencyMs;
  if (details && Number.isInteger(details.attempts)) payload.attempts = details.attempts;
  if (details && typeof details.error_code === "string") payload.error_code = details.error_code;
  if (details && typeof details.finalization_duplicate === "boolean") {
    payload.finalization_duplicate = details.finalization_duplicate;
  }
  if (["retry", "failed", "succeeded", "rejected", "error"].includes(status)) {
    node.log("P07 " + JSON.stringify(payload));
  }
  node.send({ payload: payload });
}

if (!fetcher || !AbortSignalApi || !BufferApi || !URLApi ||
    !supabaseUrlValue || !publishableKey || !workerEmail ||
    !workerPassword || !gatewayToken) {
  updateStatus("yellow", "waiting for worker credentials");
  return null;
}
if (!Number.isInteger(queueVisibilitySeconds) ||
    queueVisibilitySeconds < 30 || queueVisibilitySeconds > 180) {
  updateStatus("red", "invalid queue visibility setting");
  emit("rejected");
  return null;
}

let supabaseUrl;
try {
  supabaseUrl = new URLApi(supabaseUrlValue);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(supabaseUrl.hostname);
  if ((supabaseUrl.protocol !== "https:" &&
       !(supabaseUrl.protocol === "http:" && loopback)) ||
      supabaseUrl.username || supabaseUrl.password ||
      supabaseUrl.search || supabaseUrl.hash) {
    throw new Error("invalid_url");
  }
  supabaseUrl.pathname = supabaseUrl.pathname.replace(/\/+$/, "");
} catch {
  updateStatus("red", "invalid Supabase URL");
  return null;
}

let finalizerUrl;
try {
  finalizerUrl = new URLApi(finalizerUrlValue);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(finalizerUrl.hostname);
  if ((finalizerUrl.protocol !== "https:" &&
       !(finalizerUrl.protocol === "http:" && loopback)) ||
      finalizerUrl.username || finalizerUrl.password ||
      finalizerUrl.search || finalizerUrl.hash ||
      finalizerUrl.pathname !== "/internal/ai-runs/finalize") {
    throw new Error("invalid_url");
  }
  finalizerUrl = finalizerUrl.toString();
} catch {
  updateStatus("red", "invalid API finalizer URL");
  return null;
}

if (flow.get("queueCycleBusy") === true) return null;
flow.set("queueCycleBusy", true);

function endpoint(path) {
  return supabaseUrl.origin + supabaseUrl.pathname + path;
}

async function fetchJson(url, options, timeoutMs) {
  const response = await fetcher(url, {
    ...options,
    signal: options.signal || AbortSignalApi.timeout(timeoutMs)
  });
  const raw = await response.text();
  return { ok: response.ok, status: response.status, raw: raw };
}

async function authWith(grant, body) {
  const response = await fetchJson(endpoint("/auth/v1/token?grant_type=" + grant), {
    method: "POST",
    headers: { apikey: publishableKey, "content-type": "application/json" },
    body: JSON.stringify(body)
  }, 15000);
  if (!response.ok || BufferApi.byteLength(response.raw, "utf8") > 32768) {
    throw new Error("worker_auth_failed");
  }
  let session;
  try { session = JSON.parse(response.raw); }
  catch { throw new Error("worker_auth_invalid_response"); }
  if (!session.access_token || !session.refresh_token) throw new Error("worker_auth_invalid_response");
  let claims;
  try {
    claims = JSON.parse(BufferApi.from(session.access_token.split(".")[1], "base64url").toString("utf8"));
  } catch { throw new Error("worker_auth_invalid_token"); }
  if (claims?.app_metadata?.ai_queue_worker !== true) throw new Error("worker_identity_not_authorized");
  const expiresAt = Number(session.expires_at) > 0
    ? Number(session.expires_at) * 1000
    : Date.now() + Math.max(60, Number(session.expires_in) || 3600) * 1000;
  flow.set("queueWorkerSession", {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: expiresAt
  });
  return session.access_token;
}

async function getAccessToken() {
  const current = flow.get("queueWorkerSession");
  if (current?.accessToken && current.expiresAt > Date.now() + 60000) return current.accessToken;
  if (current?.refreshToken) {
    try { return await authWith("refresh_token", { refresh_token: current.refreshToken }); }
    catch (error) { if (error.message === "worker_identity_not_authorized") throw error; }
  }
  return await authWith("password", { email: workerEmail, password: workerPassword });
}

async function rpc(name, body, token, timeoutMs) {
  const response = await fetchJson(endpoint("/rest/v1/rpc/" + name), {
    method: "POST",
    headers: {
      apikey: publishableKey,
      authorization: "Bearer " + token,
      "content-type": "application/json",
      "accept-profile": "public",
      "content-profile": "public"
    },
    body: JSON.stringify(body)
  }, timeoutMs);
  if (!response.ok || BufferApi.byteLength(response.raw, "utf8") > maxResultBytes) {
    throw new Error("queue_rpc_failed");
  }
  try { return JSON.parse(response.raw); }
  catch { throw new Error("queue_rpc_invalid_response"); }
}

async function ackJob(messageId, token) {
  const deleted = await rpc("ai_queue_worker_ack_job", { p_message_id: Number(messageId) }, token, 15000);
  if (deleted !== true) throw new Error("queue_ack_failed");
}

async function finalizeJob(message, status, token, attempts, result, errorCode) {
  const response = await fetchJson(finalizerUrl, {
    method: "POST",
    headers: {
      authorization: "Bearer " + message.run_token,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      run_id: message.run_id,
      request_id: message.request_id,
      status: status,
      result: result,
      error_code: errorCode,
      attempts: attempts
    })
  }, 20000);
  if (!response.ok || BufferApi.byteLength(response.raw, "utf8") > maxResultBytes) {
    throw new Error("run_finalize_failed");
  }
  let receipt;
  try { receipt = JSON.parse(response.raw); }
  catch { throw new Error("run_finalize_invalid_receipt"); }
  if (!receipt || receipt.run_id !== message.run_id ||
      !["succeeded", "failed"].includes(receipt.status)) {
    throw new Error("run_finalize_invalid_receipt");
  }
  if (faultSkipAckOnce && flow.get("p07FaultAckInjected") !== true) {
    flow.set("p07FaultAckInjected", true);
    throw new Error("injected_ack_loss");
  }
  await ackJob(message.msg_id, token);
  return receipt;
}

async function runOneCycle() {
  const workerToken = await getAccessToken();
  const jobs = await rpc("ai_queue_worker_read_job", {
    p_visibility_seconds: queueVisibilitySeconds
  }, workerToken, 20000);
  if (!Array.isArray(jobs)) throw new Error("queue_read_invalid_response");
  if (jobs.length === 0) {
    updateStatus("green", "queue idle");
    emit("idle");
    return;
  }

  const job = jobs[0];
  const message = job && job.message;
  const messageId = job && String(job.msg_id || "");
  if (!/^\d+$/.test(messageId)) {
    updateStatus("red", "invalid queue message");
    emit("rejected");
    return;
  }
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    await ackJob(messageId, workerToken);
    updateStatus("yellow", "rejected malformed queue message");
    emit("rejected");
    return;
  }
  message.msg_id = messageId;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const validJob = message && message.version === "2" &&
    uuid.test(message.run_id || "") && uuid.test(message.request_id || "") &&
    uuid.test(message.user_id || "") && typeof message.run_token === "string" &&
    message.run_token.length > 100 && Array.isArray(message.allowed_tools) &&
    message.allowed_tools.length === 0 && message.gateway_request &&
    typeof message.gateway_request === "object" && !Array.isArray(message.gateway_request) &&
    message.gateway_request.request_id === message.request_id &&
    typeof message.expires_at === "string" && Number.isFinite(Date.parse(message.expires_at));
  if (!validJob) {
    await ackJob(messageId, workerToken);
    updateStatus("yellow", "rejected malformed queue message");
    emit("rejected");
    return;
  }

  const readCount = Math.max(1, Math.min(3, Number(job.read_ct) || 1));
  if (Date.parse(message.expires_at) <= Date.now()) {
    const receipt = await finalizeJob(message, "failed", workerToken, readCount, null, "request_expired");
    updateStatus("yellow", "expired run finalized");
    emit("failed", message.request_id, message.run_id, undefined, {
      attempts: readCount,
      error_code: "request_expired",
      finalization_duplicate: receipt.duplicate === true,
    });
    return receipt;
  }

  let leaseStopped = false;
  let leaseLost = false;
  let pendingLeaseWake = null;
  function waitLeaseInterval() {
    return new Promise(function (resolve) {
      let settled = false;
      const timer = setTimeout(function () {
        settled = true;
        pendingLeaseWake = null;
        resolve();
      }, leaseRenewEveryMs);
      pendingLeaseWake = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        pendingLeaseWake = null;
        resolve();
      };
    });
  }
  let gatewayLatencyMs;
  const leaseHeartbeat = (async function () {
    while (!leaseStopped) {
      await waitLeaseInterval();
      if (leaseStopped) return;
      try {
        const renewed = await rpc("ai_queue_worker_renew_job", {
          p_message_id: Number(messageId),
          p_visibility_seconds: leaseSeconds
        }, workerToken, 15000);
        if (renewed !== true) { leaseLost = true; return; }
      } catch { leaseLost = true; return; }
    }
  })();

  let finalStatus = "succeeded";
  let result;
  let errorCode;
  const startedAt = Date.now();
  try {
    const response = await fetchJson(gatewayUrl + "/v1/assistant/chat", {
      method: "POST",
      headers: { authorization: "Bearer " + gatewayToken, "content-type": "application/json" },
      body: JSON.stringify(message.gateway_request)
    }, gatewayTimeoutMs);
    gatewayLatencyMs = Date.now() - startedAt;
    if (!response.ok) {
      const transient = [408, 429, 502, 503, 504].includes(response.status);
      if (transient && readCount < maxAttempts) {
        updateStatus("yellow", "gateway retry pending");
        emit("retry", message.request_id, message.run_id, gatewayLatencyMs, { attempts: readCount });
        return;
      }
      finalStatus = "failed";
      errorCode = transient ? "retry_exhausted" : "gateway_rejected";
    } else if (BufferApi.byteLength(response.raw, "utf8") > maxResultBytes) {
      finalStatus = "failed";
      errorCode = "gateway_result_too_large";
    } else {
      let gatewayResponse;
      try { gatewayResponse = JSON.parse(response.raw); }
      catch { gatewayResponse = null; }
      if (!gatewayResponse || gatewayResponse.intent !== "conversation" ||
          !Array.isArray(gatewayResponse.tool_calls) || gatewayResponse.tool_calls.length !== 0) {
        finalStatus = "failed";
        errorCode = "worker_rejected";
      } else {
        result = gatewayResponse;
      }
    }
  } catch {
    gatewayLatencyMs = Date.now() - startedAt;
    if (readCount < maxAttempts) {
      updateStatus("yellow", "gateway retry pending");
      emit("retry", message.request_id, message.run_id, gatewayLatencyMs, { attempts: readCount });
      return;
    }
    finalStatus = "failed";
    errorCode = "retry_exhausted";
  } finally {
    leaseStopped = true;
    if (pendingLeaseWake) pendingLeaseWake();
    await leaseHeartbeat;
  }

  if (leaseLost && Date.parse(message.expires_at) <= Date.now()) {
    finalStatus = "failed";
    result = null;
    errorCode = "request_expired";
  }
  if (result && BufferApi.byteLength(JSON.stringify(result), "utf8") > maxResultBytes) {
    finalStatus = "failed";
    result = null;
    errorCode = "gateway_result_too_large";
  }
  const receipt = await finalizeJob(message, finalStatus, workerToken, readCount, result, errorCode);
  updateStatus(receipt.status === "succeeded" ? "green" : "red", "job " + receipt.status);
  emit(receipt.status, message.request_id, message.run_id, gatewayLatencyMs, {
    attempts: readCount,
    error_code: errorCode,
    finalization_duplicate: receipt.duplicate === true,
  });
}

(async function () {
  try { await runOneCycle(); }
  catch {
    updateStatus("red", "worker request failed; retrying");
    emit("error");
  } finally {
    flow.set("queueCycleBusy", false);
    node.done();
  }
})();

return null;
