"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const encoded = process.argv[2];
if (!encoded) process.exit(1);

let task;
try {
  task = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
} catch {
  process.exit(1);
}

const {
  taskId,
  url,
  format,
  quality,
  title,
  videoId,
  ytdlpPath,
  ffmpegPath,
  ffmpegDir,
  downloadsDir,
  tasksDir,
} = task;

const statusFile = path.join(tasksDir, `${taskId}.json`);
const cancelFile = path.join(tasksDir, `${taskId}.cancel`);
const printFile = path.join(tasksDir, `${taskId}.path`);

fs.mkdirSync(downloadsDir, { recursive: true });
fs.mkdirSync(tasksDir, { recursive: true });

let current = {
  ...task,
  state: "downloading",
  phase: "fetching",
  progress: 0,
  speed: "",
  eta: "",
  error: "",
  filePath: "",
  fileName: "",
  startedAt: task.startedAt || new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

let child = null;
let lastWrite = 0;
let writeTimer = null;
let cancelPoll = null;
let cancelled = false;
let settled = false;
let stderrTail = [];
let stdoutTail = [];

function writeStatus(force = false) {
  const now = Date.now();
  if (!force && now - lastWrite < 220) {
    if (!writeTimer) {
      writeTimer = setTimeout(() => {
        writeTimer = null;
        writeStatus(true);
      }, 240);
    }
    return;
  }
  lastWrite = now;
  current.updatedAt = new Date().toISOString();
  const temp = `${statusFile}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(current, null, 2), "utf8");
  fs.renameSync(temp, statusFile);
}

function killTree() {
  if (!child?.pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill.exe", ["/pid", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
    } else {
      child.kill("SIGTERM");
    }
  } catch {
    // The process is already gone.
  }
}

function finish(state, error = "") {
  if (settled) return;
  settled = true;
  clearInterval(cancelPoll);
  clearTimeout(writeTimer);
  current.state = state;
  current.phase = state === "done" ? "done" : current.phase;
  current.error = error;
  if (state === "done") current.progress = 100;
  writeStatus(true);
  setTimeout(() => process.exit(0), 50);
}

function appendTail(store, chunk) {
  const text = chunk.toString("utf8");
  store.push(text);
  const joined = store.join("");
  if (joined.length > 20000) store.splice(0, store.length, joined.slice(-12000));
}

function parseProgress(line) {
  const clean = line.replace(/\x1b\[[0-9;]*m/g, "");
  const match = clean.match(
    /\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+([^\s]+))?(?:\s+at\s+([^\s]+))?(?:\s+ETA\s+([0-9:]+))?/
  );
  if (!match) return false;

  const percent = Number(match[1]);
  current.phase = "downloading";
  current.progress = Math.min(92, Math.round(percent * 0.92));
  current.speed = match[3] || "";
  current.eta = match[4] || "";
  if (percent >= 99.5) {
    current.phase = "processing";
    current.progress = Math.max(current.progress, 94);
    current.speed = "";
    current.eta = "";
  }
  writeStatus();
  return true;
}

function parseStage(line) {
  if (/\[(Merger|ExtractAudio|VideoConvertor|FixupM4a|FixupM3u8|Metadata|EmbedThumbnail)\]/i.test(line)) {
    current.phase = "processing";
    current.progress = Math.max(current.progress, 94);
    current.speed = "";
    current.eta = "";
    writeStatus();
  }
}

function buildArgs() {
  const common = [
    "--no-playlist",
    "--newline",
    "--no-warnings",
    "--no-call-home",
    "--windows-filenames",
    "--trim-filenames",
    "180",
    "--no-mtime",
    "--embed-metadata",
    "--socket-timeout",
    "25",
    "--retries",
    "3",
    "--ffmpeg-location",
    ffmpegDir,
    "-o",
    path.join(downloadsDir, "%(title)s [%(id)s].%(ext)s"),
    "--print-to-file",
    "after_move:filepath",
    printFile,
    url,
  ];

  if (format === "mp3") {
    return [
      ...common,
      "-f",
      "ba/b",
      "-x",
      "--audio-format",
      "mp3",
      "--audio-quality",
      `${quality}K`,
    ];
  }

  return [
    ...common,
    "-f",
    `bv*[height<=${quality}][vcodec^=avc1]+ba[acodec^=mp4a]/bv*[height<=${quality}]+ba/b[height<=${quality}]`,
    "--merge-output-format",
    "mp4",
    "--remux-video",
    "mp4",
  ];
}

function resolveOutputPath() {
  try {
    const lines = fs
      .readFileSync(printFile, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length) return lines[lines.length - 1];
  } catch {
    // Fall through to a directory scan.
  }

  try {
    const candidates = fs
      .readdirSync(downloadsDir)
      .filter((name) => (videoId ? name.includes(`[${videoId}]`) : true))
      .map((name) => {
        const full = path.join(downloadsDir, name);
        return { full, time: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.time - a.time);
    if (candidates.length) return candidates[0].full;
  } catch {
    // The folder may not exist yet.
  }

  return "";
}

const args = buildArgs();
current.state = "downloading";
current.phase = "fetching";
writeStatus(true);

try {
  child = spawn(ytdlpPath, args, {
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
} catch (error) {
  finish("error", error.message);
}

cancelPoll = setInterval(() => {
  if (settled) return;
  if (fs.existsSync(cancelFile)) {
    cancelled = true;
    killTree();
    finish("cancelled", "Download cancelled.");
  }
}, 450);

if (child) {
  child.stdout.on("data", (chunk) => {
    appendTail(stdoutTail, chunk);
    const lines = chunk.toString("utf8").split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      if (!parseProgress(line)) parseStage(line);
    }
  });

  child.stderr.on("data", (chunk) => {
    appendTail(stderrTail, chunk);
    const lines = chunk.toString("utf8").split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) parseStage(line);
    }
  });

  child.on("error", (error) => {
    if (cancelled) return;
    finish("error", error.message);
  });

  child.on("close", (code) => {
    if (settled) return;
    if (cancelled) {
      finish("cancelled", "Download cancelled.");
      return;
    }
    if (code === 0) {
      const filePath = resolveOutputPath();
      current.filePath = filePath;
      current.fileName = filePath ? path.basename(filePath) : "";
      current.phase = "done";
      finish("done");
    } else {
      const detail =
        stderrTail.join("").trim() ||
        stdoutTail.join("").trim() ||
        `yt-dlp exited with code ${code}.`;
      const lines = detail
        .replace(/\x1b\[[0-9;]*m/g, "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-6)
        .join("\n");
      finish("error", lines || `yt-dlp exited with code ${code}.`);
    }
  });
}

process.on("uncaughtException", (error) => {
  finish("error", error.message);
});
