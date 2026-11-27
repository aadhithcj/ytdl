const HOST_NAME = "com.sidecar.ytdl";
const REQUEST_TIMEOUT = 60000;

let port = null;
let sequence = 0;
const pending = new Map();

function lastErrorText() {
  return chrome.runtime.lastError?.message || "Native companion disconnected.";
}

function rejectAll(message, code = "NATIVE_DISCONNECTED") {
  for (const entry of pending.values()) {
    clearTimeout(entry.timer);
    entry.reject(Object.assign(new Error(message), { code }));
  }
  pending.clear();
}

function connect() {
  if (port) return port;
  port = chrome.runtime.connectNative(HOST_NAME);

  port.onMessage.addListener((message) => {
    if (!message || message.type !== "response" || !message.id) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(message.id);
    if (message.ok) {
      entry.resolve(message.data);
    } else {
      entry.reject(
        Object.assign(new Error(message.error || "Companion request failed."), {
          code: message.code || "COMPANION_ERROR",
        })
      );
    }
  });

  port.onDisconnect.addListener(() => {
    const message = lastErrorText();
    port = null;
    rejectAll(message, /not found|forbidden|access/i.test(message) ? "NATIVE_MISSING" : "NATIVE_DISCONNECTED");
  });

  return port;
}

function nativeRequest(type, payload = {}, timeout = REQUEST_TIMEOUT) {
  return new Promise((resolve, reject) => {
    let activePort;
    try {
      activePort = connect();
    } catch (error) {
      reject(Object.assign(new Error(error.message), { code: "NATIVE_MISSING" }));
      return;
    }

    const id = `req_${Date.now()}_${++sequence}`;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Object.assign(new Error("The local companion did not answer in time."), { code: "TIMEOUT" }));
    }, timeout);

    pending.set(id, { resolve, reject, timer });
    try {
      activePort.postMessage({ id, type, ...payload });
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      port = null;
      reject(Object.assign(new Error(error.message), { code: "NATIVE_DISCONNECTED" }));
    }
  });
}

function parseYouTubeUrl(rawUrl) {
  if (!rawUrl) return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, "");
  if (!["youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"].includes(host)) {
    return null;
  }

  let videoId = null;
  if (host === "youtu.be") {
    videoId = url.pathname.split("/").filter(Boolean)[0] || null;
  } else if (url.pathname === "/watch") {
    videoId = url.searchParams.get("v");
  } else {
    const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
    if (match) videoId = match[1];
  }

  if (!videoId || !/^[A-Za-z0-9_-]{6,}$/.test(videoId)) return null;

  return {
    videoId,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
  };
}

async function getContext() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) {
    return { ok: false, code: "NO_TAB", error: "No active tab is available." };
  }

  const parsed = parseYouTubeUrl(tab.url);
  if (!parsed) {
    return {
      ok: false,
      code: "NOT_YOUTUBE",
      error: "Open a YouTube watch page first.",
      tabTitle: tab.title || "",
    };
  }

  return {
    ok: true,
    ...parsed,
    tabTitle: tab.title || "",
  };
}

async function getHealth() {
  try {
    const health = await nativeRequest("health", {}, 10000);
    return { ok: true, ...health };
  } catch (error) {
    return {
      ok: false,
      code: error.code || "NATIVE_DISCONNECTED",
      error: error.message,
    };
  }
}

async function getInfo(url) {
  const health = await getHealth();
  if (!health.ok) {
    return {
      ok: false,
      code: health.code,
      error: health.error,
      setupRequired: true,
    };
  }
  if (!health.hasYtDlp || !health.hasFfmpeg) {
    return {
      ok: false,
      code: "TOOLS_MISSING",
      error: "The companion is installed but yt-dlp or ffmpeg is missing.",
      setupRequired: true,
      health,
    };
  }

  try {
    const info = await nativeRequest("info", { url }, 90000);
    return { ok: true, info };
  } catch (error) {
    return {
      ok: false,
      code: error.code || "INFO_FAILED",
      error: error.message,
    };
  }
}

async function startDownload(payload) {
  const health = await getHealth();
  if (!health.ok) {
    return { ok: false, code: health.code, error: health.error, setupRequired: true };
  }
  if (!health.hasYtDlp || !health.hasFfmpeg) {
    return {
      ok: false,
      code: "TOOLS_MISSING",
      error: "The companion is installed but yt-dlp or ffmpeg is missing.",
      setupRequired: true,
      health,
    };
  }

  try {
    const result = await nativeRequest("download", payload, 30000);
    if (result?.taskId) {
      await chrome.storage.local.set({ lastTaskId: result.taskId });
    }
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, code: error.code || "DOWNLOAD_FAILED", error: error.message };
  }
}

async function getTask(taskId) {
  if (!taskId) return { ok: false, code: "NO_TASK", error: "No task id." };
  try {
    const task = await nativeRequest("task", { taskId }, 10000);
    return { ok: true, task };
  } catch (error) {
    return { ok: false, code: error.code || "TASK_FAILED", error: error.message };
  }
}

async function cancelTask(taskId) {
  try {
    const result = await nativeRequest("cancel", { taskId }, 10000);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, code: error.code || "CANCEL_FAILED", error: error.message };
  }
}

async function openFolder(filePath, downloadsDir) {
  try {
    const result = await nativeRequest("open-folder", { filePath, downloadsDir }, 10000);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, code: error.code || "OPEN_FAILED", error: error.message };
  }
}

async function pickFolder(currentDir) {
  try {
    const result = await nativeRequest("pick-folder", { currentDir }, 130000);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, code: error.code || "PICK_FAILED", error: error.message };
  }
}

async function handle(message) {
  switch (message?.type) {
    case "GET_CONTEXT":
      return getContext();
    case "GET_HEALTH":
      return getHealth();
    case "GET_INFO":
      return getInfo(message.url);
    case "START_DOWNLOAD":
      return startDownload({
        url: message.url,
        format: message.format,
        quality: message.quality,
        title: message.title,
        videoId: message.videoId,
        downloadsDir: message.downloadsDir,
      });
    case "GET_TASK":
      return getTask(message.taskId);
    case "CANCEL_TASK":
      return cancelTask(message.taskId);
    case "OPEN_FOLDER":
      return openFolder(message.filePath, message.downloadsDir);
    case "PICK_FOLDER":
      return pickFolder(message.currentDir);
    case "GET_LAST_TASK":
      return chrome.storage.local.get("lastTaskId").then((value) => ({
        ok: true,
        taskId: value.lastTaskId || null,
      }));
    case "CLEAR_LAST_TASK":
      await chrome.storage.local.remove("lastTaskId");
      return { ok: true };
    default:
      return { ok: false, code: "UNKNOWN_MESSAGE", error: "Unknown request." };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handle(message)
    .then(sendResponse)
    .catch((error) => {
      sendResponse({
        ok: false,
        code: error.code || "UNEXPECTED_ERROR",
        error: error.message || "Something went wrong.",
      });
    });
  return true;
});

chrome.runtime.onSuspend.addListener(() => {
  rejectAll("The extension is suspending.", "NATIVE_DISCONNECTED");
  try {
    port?.disconnect();
  } catch {
    // The port is already gone.
  }
  port = null;
});
