"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");

const VERSION = "0.1.0";
const BIN_DIR = path.join(__dirname, "bin");
const DOWNLOADS_DIR = path.join(os.homedir(), "Downloads", "SIDECAR");
const TASKS_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
  "SIDECAR",
  "tasks"
);

let input = Buffer.alloc(0);

function send(message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([header, body]));
}

function respond(id, data) {
  send({ type: "response", id, ok: true, data });
}

function fail(id, error, code = "COMPANION_ERROR") {
  send({ type: "response", id, ok: false, error, code });
}

function stripAnsi(value) {
  return String(value || "").replace(/\x1b\[[0-9;]*m/g, "");
}

function tail(value, lines = 8) {
  return stripAnsi(value)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-lines)
    .join("\n");
}

function findTool(name) {
  const local = path.join(BIN_DIR, `${name}.exe`);
  if (fs.existsSync(local)) return local;

  const lookup = process.platform === "win32"
    ? spawnSync("where.exe", [name], { encoding: "utf8", windowsHide: true })
    : spawnSync("which", [name], { encoding: "utf8" });

  if (lookup.status === 0) {
    const found = lookup.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
    if (found) return found;
  }
  return null;
}

function toolPaths() {
  const ytdlp = findTool("yt-dlp");
  const ffmpeg = findTool("ffmpeg");
  return {
    ytdlp,
    ffmpeg,
    ffmpegDir: ffmpeg ? path.dirname(ffmpeg) : BIN_DIR,
  };
}

function health() {
  const tools = toolPaths();
  return {
    version: VERSION,
    hasYtDlp: Boolean(tools.ytdlp),
    hasFfmpeg: Boolean(tools.ffmpeg),
    ytdlpPath: tools.ytdlp,
    ffmpegPath: tools.ffmpeg,
    downloadsDir: DOWNLOADS_DIR,
    tasksDir: TASKS_DIR,
  };
}

function ensureDirs() {
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  fs.mkdirSync(TASKS_DIR, { recursive: true });
}

function statusPath(taskId) {
  return path.join(TASKS_DIR, `${taskId}.json`);
}

function cancelPath(taskId) {
  return path.join(TASKS_DIR, `${taskId}.cancel`);
}

function validTaskId(taskId) {
  return typeof taskId === "string" && /^[a-z0-9_]{8,80}$/i.test(taskId);
}

function readStatus(taskId) {
  if (!validTaskId(taskId)) return { state: "unknown" };
  try {
    return JSON.parse(fs.readFileSync(statusPath(taskId), "utf8"));
  } catch {
    return { state: "unknown" };
  }
}

function writeStatus(task) {
  ensureDirs();
  const target = statusPath(task.taskId);
  const temp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(task, null, 2), "utf8");
  fs.renameSync(temp, target);
}

function runYtDlp(args, timeout = 90000) {
  return new Promise((resolve, reject) => {
    const tools = toolPaths();
    if (!tools.ytdlp) {
      reject(Object.assign(new Error("yt-dlp is not installed. Run native/install.ps1."), { code: "YTDLP_MISSING" }));
      return;
    }

    const child = spawn(tools.ytdlp, args, {
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(Object.assign(new Error("yt-dlp timed out while reading this video."), { code: "INFO_TIMEOUT" }));
    }, timeout);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (stdout.length > 8_000_000) stdout = stdout.slice(-4_000_000);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      if (stderr.length > 500_000) stderr = stderr.slice(-250_000);
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(Object.assign(new Error(error.message), { code: "YTDLP_START_FAILED" }));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(
          Object.assign(
            new Error(tail(stderr) || tail(stdout) || `yt-dlp exited with code ${code}.`),
            { code: "INFO_FAILED" }
          )
        );
      }
    });
  });
}

async function getInfo(url) {
  const args = [
    "--dump-single-json",
    "--no-playlist",
    "--skip-download",
    "--no-warnings",
    "--no-call-home",
    "--socket-timeout",
    "20",
    url,
  ];

  const raw = await runYtDlp(args);
  let info;
  try {
    info = JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("yt-dlp returned an unreadable response."), { code: "INFO_PARSE_FAILED" });
  }

  const formats = Array.isArray(info.formats) ? info.formats : [];
  const heights = [
    ...new Set(
      formats
        .filter((format) => format && format.vcodec && format.vcodec !== "none" && Number(format.height) > 0)
        .map((format) => Number(format.height))
    ),
  ]
    .filter((height) => height >= 144 && height <= 4320)
    .sort((a, b) => b - a);

  if (!heights.length && Number(info.height) > 0) heights.push(Number(info.height));
  const videoHeights = heights.length ? heights : [1080, 720, 480, 360];
  const defaultHeight = videoHeights.includes(1080)
    ? 1080
    : videoHeights.find((height) => height <= 1080) || videoHeights[0];

  const videoId = info.id || "";
  return {
    id: videoId,
    title: info.title || "Untitled video",
    uploader: info.uploader || info.channel || "Unknown channel",
    duration: Number(info.duration) || 0,
    thumbnail:
      info.thumbnail ||
      (videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg` : ""),
    webpageUrl: info.webpage_url || url,
    isLive: Boolean(info.is_live || info.live_status === "is_live"),
    viewCount: Number(info.view_count) || 0,
    videoHeights,
    audioBitrates: [320, 256, 192, 128],
    defaultHeight,
  };
}

function normalizeDownloadsDir(value) {
  if (typeof value !== "string" || !value.trim()) return DOWNLOADS_DIR;
  const resolved = path.resolve(value.trim());
  return resolved;
}

function startDownload(payload) {
  ensureDirs();

  const { url, format, quality, title, videoId } = payload || {};
  if (!url || !["mp3", "mp4"].includes(format)) {
    throw Object.assign(new Error("A valid video URL and format are required."), { code: "INVALID_REQUEST" });
  }
  const numericQuality = Number(quality);
  if (!Number.isFinite(numericQuality) || numericQuality < 64 || numericQuality > 4320) {
    throw Object.assign(new Error("A valid quality is required."), { code: "INVALID_QUALITY" });
  }

  const downloadsDir = normalizeDownloadsDir(payload.downloadsDir);
  fs.mkdirSync(downloadsDir, { recursive: true });

  const taskId = `${Date.now().toString(36)}_${crypto.randomBytes(5).toString("hex")}`;
  const tools = toolPaths();
  if (!tools.ytdlp) {
    throw Object.assign(new Error("yt-dlp is not installed. Run native/install.ps1."), { code: "YTDLP_MISSING" });
  }
  if (!tools.ffmpeg) {
    throw Object.assign(new Error("ffmpeg is not installed. Run native/install.ps1."), { code: "FFMPEG_MISSING" });
  }

  const task = {
    taskId,
    state: "queued",
    phase: "fetching",
    progress: 0,
    format,
    quality: numericQuality,
    title: title || "YouTube video",
    videoId: videoId || "",
    filePath: "",
    fileName: "",
    speed: "",
    eta: "",
    error: "",
    downloadsDir,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  writeStatus(task);

  const workerPayload = {
    ...task,
    url,
    ytdlpPath: tools.ytdlp,
    ffmpegPath: tools.ffmpeg,
    ffmpegDir: tools.ffmpegDir,
    downloadsDir,
    tasksDir: TASKS_DIR,
  };

  const encoded = Buffer.from(JSON.stringify(workerPayload), "utf8").toString("base64");
  const child = spawn(process.execPath, [path.join(__dirname, "worker.js"), encoded], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: __dirname,
  });
  child.on("error", (error) => {
    writeStatus({
      ...task,
      state: "error",
      error: error.message,
      updatedAt: new Date().toISOString(),
    });
  });
  child.unref();

  return { taskId, downloadsDir };
}

function cancel(taskId) {
  if (!validTaskId(taskId)) {
    throw Object.assign(new Error("Invalid task."), { code: "INVALID_TASK" });
  }
  ensureDirs();
  fs.writeFileSync(cancelPath(taskId), "cancel", "utf8");
  return { taskId, cancelling: true };
}

function openFolder(filePath, downloadsDir) {
  ensureDirs();
  const root = path.resolve(normalizeDownloadsDir(downloadsDir));
  fs.mkdirSync(root, { recursive: true });
  let target = root;
  let select = "";

  if (typeof filePath === "string" && filePath.trim()) {
    const resolved = path.resolve(filePath.trim());
    const defaultRoot = path.resolve(DOWNLOADS_DIR);
    const inRoot =
      resolved.toLowerCase() === root.toLowerCase() ||
      resolved.toLowerCase().startsWith(`${root.toLowerCase()}${path.sep}`);
    const inDefault =
      resolved.toLowerCase() === defaultRoot.toLowerCase() ||
      resolved.toLowerCase().startsWith(`${defaultRoot.toLowerCase()}${path.sep}`);
    if (!inRoot && !inDefault && !fs.existsSync(resolved)) {
      throw Object.assign(new Error("That file is outside the configured download folder."), { code: "INVALID_PATH" });
    }
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      target = resolved;
    } else if (fs.existsSync(resolved)) {
      target = path.dirname(resolved);
      select = resolved;
    } else {
      target = fs.existsSync(path.dirname(resolved)) ? path.dirname(resolved) : root;
    }
  }

  const args = select ? [`/select,${select}`] : [target];
  const child = spawn("explorer.exe", args, {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();
  return { opened: select || target };
}

function pickFolder(currentDir) {
  const initial = normalizeDownloadsDir(currentDir);
  const script = [
    "Add-Type -AssemblyName System.Windows.Forms | Out-Null",
    "$d = New-Object System.Windows.Forms.FolderBrowserDialog",
    "$d.Description = 'Choose SIDECAR download folder'",
    "$d.ShowNewFolderButton = $true",
    `$d.SelectedPath = '${initial.replace(/'/g, "''")}'`,
    "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }",
  ].join("; ");
  const result = spawnSync("powershell.exe", ["-NoProfile", "-STA", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
  });
  if (result.error) throw result.error;
  const selected = String(result.stdout || "").trim();
  return { path: selected || null, cancelled: !selected };
}

async function handleMessage(message) {
  const id = message?.id;
  if (!id) return;

  try {
    switch (message.type) {
      case "health":
        respond(id, health());
        break;
      case "info":
        respond(id, await getInfo(message.url));
        break;
      case "download":
        respond(id, startDownload(message));
        break;
      case "task":
        respond(id, readStatus(message.taskId));
        break;
      case "cancel":
        respond(id, cancel(message.taskId));
        break;
      case "open-folder":
        respond(id, openFolder(message.filePath, message.downloadsDir));
        break;
      case "pick-folder":
        respond(id, pickFolder(message.currentDir));
        break;
      default:
        fail(id, "Unknown companion request.", "UNKNOWN_REQUEST");
    }
  } catch (error) {
    fail(id, error.message || "The companion failed.", error.code || "COMPANION_ERROR");
  }
}

process.stdin.on("data", (chunk) => {
  input = Buffer.concat([input, chunk]);
  while (input.length >= 4) {
    const length = input.readUInt32LE(0);
    if (length > 1024 * 1024) {
      input = Buffer.alloc(0);
      break;
    }
    if (input.length < 4 + length) break;
    const body = input.subarray(4, 4 + length).toString("utf8");
    input = input.subarray(4 + length);
    try {
      handleMessage(JSON.parse(body));
    } catch {
      // Malformed messages are ignored; Chrome owns the other end of the pipe.
    }
  }
});

process.stdin.on("end", () => process.exit(0));
process.stdin.on("error", () => process.exit(0));
process.on("uncaughtException", (error) => {
  process.stderr.write(`[sidecar host] ${error.stack || error.message}\n`);
  process.exit(1);
});
