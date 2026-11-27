const DEMO_INFO = {
  id: "dQw4w9WgXcQ",
  title: "The Video You're Already Watching",
  uploader: "LOCAL CHANNEL",
  duration: 754,
  thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg",
  webpageUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  isLive: false,
  viewCount: 1284000,
  videoHeights: [2160, 1440, 1080, 720, 480, 360],
  audioBitrates: [320, 256, 192, 128],
  defaultHeight: 1080,
};

const DEMO_HEALTH = {
  ok: true,
  version: "0.1.0",
  hasYtDlp: true,
  hasFfmpeg: true,
  downloadsDir: "C:\\Users\\you\\Downloads\\SIDECAR",
};

const params = new URLSearchParams(location.search);
const previewMode = params.has("preview") || !globalThis.chrome?.runtime?.id;
const previewState = params.get("preview") || "ready";
const previewFormat = params.get("format") === "mp4" ? "mp4" : "mp3";

const state = {
  preview: previewMode,
  context: null,
  info: null,
  health: null,
  format: previewFormat,
  selected: { mp3: 320, mp4: 1080 },
  taskId: null,
  poll: null,
  polling: false,
  unknownPolls: 0,
  lastFilePath: "",
  downloadsDir: "",
  errorAction: "retry",
};

const el = {
  companion: document.getElementById("companion"),
  companionLabel: document.getElementById("companion-label"),
  routeId: document.getElementById("route-id"),
  viewLoading: document.getElementById("view-loading"),
  viewReady: document.getElementById("view-ready"),
  viewProgress: document.getElementById("view-progress"),
  viewDone: document.getElementById("view-done"),
  viewError: document.getElementById("view-error"),
  viewSetup: document.getElementById("view-setup"),
  thumb: document.getElementById("thumb"),
  duration: document.getElementById("duration"),
  videoTitle: document.getElementById("video-title"),
  videoUploader: document.getElementById("video-uploader"),
  liveTag: document.getElementById("live-tag"),
  viewCount: document.getElementById("view-count"),
  downloadForm: document.getElementById("download-form"),
  formatInputs: [...document.querySelectorAll('input[name="format"]')],
  qualityList: document.getElementById("quality-list"),
  qualityUnit: document.getElementById("quality-unit"),
  downloadButton: document.getElementById("download-button"),
  downloadLabel: document.getElementById("download-label"),
  jobId: document.getElementById("job-id"),
  jobState: document.getElementById("job-state"),
  jobFile: document.getElementById("job-file"),
  jobPercent: document.getElementById("job-percent"),
  jobFormat: document.getElementById("job-format"),
  jobSpeed: document.getElementById("job-speed"),
  progressTrack: document.getElementById("progress-track"),
  progressFill: document.getElementById("progress-fill"),
  stageLine: document.getElementById("stage-line"),
  cancelButton: document.getElementById("cancel-button"),
  savedFormat: document.getElementById("saved-format"),
  savedTitle: document.getElementById("saved-title"),
  savedPath: document.getElementById("saved-path"),
  openFolder: document.getElementById("open-folder"),
  againButton: document.getElementById("again-button"),
  errorCode: document.getElementById("error-code"),
  errorTitle: document.getElementById("error-title"),
  errorMessage: document.getElementById("error-message"),
  errorAction: document.getElementById("error-action"),
  errorDismiss: document.getElementById("error-dismiss"),
  copySetup: document.getElementById("copy-setup"),
  retrySetup: document.getElementById("retry-setup"),
  setupCommand: document.getElementById("setup-command"),
  destinationPath: document.getElementById("destination-path"),
  changeFolder: document.getElementById("change-folder"),
  toast: document.getElementById("toast"),
  announcer: document.getElementById("announcer"),
};

let mockTask = null;
let mockStarted = 0;

function mockSend(message) {
  switch (message.type) {
    case "GET_CONTEXT":
      return Promise.resolve({
        ok: true,
        videoId: DEMO_INFO.id,
        url: DEMO_INFO.webpageUrl,
        tabTitle: DEMO_INFO.title,
      });
    case "GET_HEALTH":
      return Promise.resolve(DEMO_HEALTH);
    case "GET_INFO":
      return Promise.resolve({ ok: true, info: DEMO_INFO });
    case "GET_LAST_TASK":
      return Promise.resolve({ ok: true, taskId: null });
    case "START_DOWNLOAD":
      mockStarted = Date.now();
      mockTask = {
        taskId: "preview_task_001",
        state: "downloading",
        phase: "fetching",
        progress: 0,
        format: message.format,
        quality: message.quality,
        title: message.title,
        filePath: "",
        speed: "",
        eta: "",
        error: "",
      };
      return Promise.resolve({ ok: true, taskId: mockTask.taskId, downloadsDir: DEMO_HEALTH.downloadsDir });
    case "GET_TASK": {
      if (!mockTask) return Promise.resolve({ ok: true, task: { state: "unknown" } });
      const elapsed = (Date.now() - mockStarted) / 1000;
      const progress = Math.min(100, Math.round(elapsed * 14));
      const task = { ...mockTask, progress };
      if (progress < 15) {
        task.phase = "fetching";
        task.state = "downloading";
      } else if (progress < 88) {
        task.phase = "downloading";
        task.state = "downloading";
        task.speed = "4.8 MiB/s";
        task.eta = "00:14";
      } else if (progress < 100) {
        task.phase = "processing";
        task.state = "processing";
      } else {
        task.state = "done";
        task.phase = "done";
        task.filePath = `${DEMO_HEALTH.downloadsDir}\\The Video You're Already Watching [dQw4w9WgXcQ].${task.format}`;
        task.fileName = `The Video You're Already Watching [dQw4w9WgXcQ].${task.format}`;
      }
      return Promise.resolve({ ok: true, task });
    }
    case "CANCEL_TASK":
      if (mockTask) mockTask = { ...mockTask, state: "cancelled" };
      return Promise.resolve({ ok: true });
    case "OPEN_FOLDER":
      showToast("Preview: folder action is native-only.");
      return Promise.resolve({ ok: true });
    case "CLEAR_LAST_TASK":
      return Promise.resolve({ ok: true });
    default:
      return Promise.resolve({ ok: false, code: "UNKNOWN", error: "Preview does not support that." });
  }
}

async function send(message) {
  if (state.preview) return mockSend(message);
  return chrome.runtime.sendMessage(message);
}

function setView(name) {
  const views = {
    loading: el.viewLoading,
    ready: el.viewReady,
    progress: el.viewProgress,
    done: el.viewDone,
    error: el.viewError,
    setup: el.viewSetup,
  };
  for (const [key, view] of Object.entries(views)) {
    view.hidden = key !== name;
  }
  document.body.dataset.view = name;
}

function announce(message) {
  el.announcer.textContent = "";
  requestAnimationFrame(() => {
    el.announcer.textContent = message;
  });
}

function setCompanion(status, label) {
  el.companion.dataset.state = status;
  el.companionLabel.textContent = label;
}

function setRoute(videoId) {
  el.routeId.textContent = videoId || "—";
}

function formatDuration(seconds) {
  if (!seconds || !Number.isFinite(seconds)) return "--:--";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours) return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

function formatCount(value) {
  if (!value) return "";
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace(/\.0$/, "")}B VIEWS`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M VIEWS`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}K VIEWS`;
  return `${value} VIEWS`;
}

function shortTaskId(taskId) {
  if (!taskId) return "—";
  return taskId.replace(/^task_/, "").slice(-10).toUpperCase();
}

function qualityFor(format) {
  return state.selected[format];
}

function ensureSelectedQuality() {
  if (!state.info) return;
  if (state.format === "mp3") {
    const bitrates = state.info.audioBitrates?.length ? state.info.audioBitrates : [320, 256, 192, 128];
    if (!bitrates.includes(state.selected.mp3)) state.selected.mp3 = bitrates[0];
  } else {
    const heights = state.info.videoHeights?.length ? state.info.videoHeights : [1080, 720, 480, 360];
    if (!heights.includes(state.selected.mp4)) {
      state.selected.mp4 = heights.includes(1080) ? 1080 : heights[0];
    }
  }
}

function renderQuality() {
  ensureSelectedQuality();
  el.qualityList.replaceChildren();
  el.qualityUnit.textContent = state.format === "mp3" ? "BITRATE" : "RESOLUTION";

  const values =
    state.format === "mp3"
      ? state.info?.audioBitrates || [320, 256, 192, 128]
      : state.info?.videoHeights || [1080, 720, 480, 360];

  for (const value of values) {
    const label = document.createElement("label");
    label.className = "quality-row";
    label.dataset.value = String(value);

    const input = document.createElement("input");
    input.className = "sr-only";
    input.type = "radio";
    input.name = "quality";
    input.value = String(value);
    input.checked = Number(value) === Number(qualityFor(state.format));
    input.setAttribute("aria-label", qualityLabel(value, state.format));

    const valueNode = document.createElement("span");
    valueNode.className = "quality-value";
    valueNode.textContent = String(value);

    const copy = document.createElement("span");
    copy.className = "quality-copy";
    const note = document.createElement("span");
    note.className = "quality-note";
    note.textContent = qualityNote(value, state.format);
    const code = document.createElement("span");
    code.className = "quality-code";
    code.textContent = state.format === "mp3" ? "KBPS" : "PIXELS";
    copy.append(note, code);

    const mark = document.createElement("span");
    mark.className = "quality-mark";
    mark.setAttribute("aria-hidden", "true");

    label.append(input, valueNode, copy, mark);
    el.qualityList.append(label);
  }

  updateFormatUI();
  updateDownloadLabel();
}

function qualityLabel(value, format) {
  return format === "mp3" ? `${value} kilobits per second MP3` : `${value} pixel MP4`;
}

function qualityNote(value, format) {
  if (format === "mp3") return "MP3 / CBR";
  const height = Number(value);
  if (height >= 2160) return "MP4 / 4K";
  if (height >= 1440) return "MP4 / QHD";
  if (height >= 1080) return "MP4 / FULL HD";
  if (height >= 720) return "MP4 / HD";
  return "MP4 / SD";
}

function updateFormatUI() {
  for (const input of el.formatInputs) {
    const plate = input.closest(".format-plate");
    if (plate) plate.classList.toggle("is-selected", input.checked);
  }
}

function updateDownloadLabel() {
  el.downloadLabel.textContent = `DOWNLOAD ${state.format.toUpperCase()}`;
}

function renderReady() {
  const info = state.info;
  if (!info) return;
  setView("ready");
  renderDestination();
  el.videoTitle.textContent = info.title || "Untitled video";
  el.videoUploader.textContent = info.uploader || "Unknown channel";
  el.duration.textContent = formatDuration(info.duration);
  el.liveTag.hidden = !info.isLive;
  el.viewCount.textContent = formatCount(info.viewCount);
  el.viewCount.hidden = !info.viewCount;

  el.thumb.onerror = () => {
    el.thumb.onerror = null;
    el.thumb.src = "../assets/thumb-fallback.svg";
  };
  el.thumb.src = info.thumbnail || "../assets/thumb-fallback.svg";
  el.thumb.alt = info.title ? `Thumbnail for ${info.title}` : "Video thumbnail";

  for (const input of el.formatInputs) {
    input.checked = input.value === state.format;
  }
  renderQuality();
  announce(`Ready to download ${info.title}.`);
}

function updateCompanion(health) {
  if (health?.ok && health.hasYtDlp && health.hasFfmpeg) {
    setCompanion("ready", "READY");
    return;
  }
  if (health?.ok && (!health.hasYtDlp || !health.hasFfmpeg)) {
    setCompanion("missing", "NO TOOLS");
    return;
  }
  setCompanion("missing", "OFFLINE");
}

function showProgress(task) {
  setView("progress");
  state.taskId = task.taskId || state.taskId;
  state.lastFilePath = task.filePath || state.lastFilePath;
  updateProgress(task);
  announce(`Download ${task.state || "active"}.`);
}

function updateProgress(task) {
  if (!task) return;
  const progress = Math.max(0, Math.min(100, Number(task.progress) || 0));
  const stateName = String(task.state || "downloading");
  const phase = String(task.phase || "fetching");
  const format = task.format || state.format;
  const quality = task.quality || qualityFor(format);

  el.jobId.textContent = shortTaskId(task.taskId || state.taskId);
  el.jobFile.textContent = task.title || state.info?.title || "YouTube video";
  el.jobPercent.innerHTML = `${Math.round(progress)}<span>%</span>`;
  el.progressFill.style.width = `${progress}%`;
  el.progressTrack.setAttribute("aria-valuenow", String(Math.round(progress)));
  el.jobFormat.textContent = `${format.toUpperCase()} / ${quality}${format === "mp3" ? " KBPS" : "P"}`;

  let stateLabel = "FETCHING";
  let activeStage = "fetching";
  if (stateName === "queued") {
    stateLabel = "QUEUED";
    activeStage = "fetching";
  } else if (stateName === "downloading" && phase === "processing") {
    stateLabel = "CONVERTING";
    activeStage = "processing";
  } else if (stateName === "downloading") {
    stateLabel = "DOWNLOADING";
    activeStage = "fetching";
  } else if (stateName === "processing") {
    stateLabel = "CONVERTING";
    activeStage = "processing";
  } else if (stateName === "done") {
    stateLabel = "SAVED";
    activeStage = "done";
  } else if (stateName === "cancelled") {
    stateLabel = "CANCELLED";
    activeStage = "processing";
  } else if (stateName === "error") {
    stateLabel = "FAILED";
    activeStage = "processing";
  }

  el.jobState.textContent = stateLabel;
  const speed = task.speed ? String(task.speed) : "";
  const eta = task.eta ? `ETA ${task.eta}` : "";
  el.jobSpeed.textContent = speed && eta ? `${speed} / ${eta}` : speed || eta || "—";

  const stages = [...el.stageLine.querySelectorAll(".stage")];
  const stageOrder = ["ready", "fetching", "processing", "done"];
  const activeIndex = stageOrder.indexOf(activeStage);
  stages.forEach((stage, index) => {
    stage.classList.toggle("is-active", index === activeIndex);
    stage.classList.toggle("is-complete", index < activeIndex);
  });

  if (stateName === "done") {
    showDone(task);
  } else if (stateName === "error") {
    stopPolling();
    showError({
      code: "JOB FAILED",
      title: "DOWNLOAD FAILED",
      message: task.error || "The companion could not finish this download.",
      action: "retry",
    });
  } else if (stateName === "cancelled") {
    stopPolling();
    showToast("Job aborted.");
    clearLastTask();
    showReadyOrRetry();
  }
}

function showDone(task) {
  stopPolling();
  const format = task.format || state.format;
  const quality = task.quality || qualityFor(format);
  state.lastFilePath = task.filePath || "";
  setView("done");
  const savedQuality = format === "mp3" ? `${quality} KBPS` : `${quality}P`;
  el.savedFormat.textContent = `${format.toUpperCase()} / ${savedQuality}`;
  el.savedTitle.textContent = state.info?.title || task.title || "YouTube video";
  el.savedPath.textContent = task.filePath || state.health?.downloadsDir || "Downloads / SIDECAR";
  announce("Download saved.");
  clearLastTask();
}

function showReadyOrRetry() {
  if (state.info) {
    renderReady();
  } else {
    init();
  }
}

function showError({ code = "ERROR", title = "JOB BLOCKED", message = "Something went wrong.", action = "retry" }) {
  stopPolling();
  state.errorAction = action;
  setView("error");
  el.errorCode.textContent = code;
  el.errorTitle.textContent = title;
  el.errorMessage.textContent = message;
  el.errorAction.textContent = action === "open-youtube" ? "OPEN YOUTUBE" : action === "setup" ? "SHOW SETUP" : "RETRY";
  announce(`${title}. ${message}`);
}

function showSetup() {
  stopPolling();
  setView("setup");
  setCompanion("missing", "OFFLINE");
  announce("Companion setup required.");
}

function showToast(message, duration = 2200) {
  el.toast.textContent = message;
  el.toast.classList.add("is-visible");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    el.toast.classList.remove("is-visible");
  }, duration);
}

async function clearLastTask() {
  try {
    await send({ type: "CLEAR_LAST_TASK" });
  } catch {
    // The task is already complete; this is only a convenience.
  }
}

async function getStoredDownloadsDir() {
  if (state.preview) return "";
  try {
    const value = await chrome.storage.local.get("downloadsDir");
    return typeof value.downloadsDir === "string" ? value.downloadsDir : "";
  } catch {
    return "";
  }
}

async function setStoredDownloadsDir(dir) {
  state.downloadsDir = dir || "";
  renderDestination();
  if (state.preview) return;
  try {
    if (dir) await chrome.storage.local.set({ downloadsDir: dir });
    else await chrome.storage.local.remove("downloadsDir");
  } catch {
    // Storage is a convenience; the next request still carries the dir.
  }
}

function effectiveDownloadsDir() {
  return state.downloadsDir || state.health?.downloadsDir || DEMO_HEALTH.downloadsDir || "";
}

function renderDestination() {
  const dir = effectiveDownloadsDir();
  if (el.destinationPath) {
    el.destinationPath.textContent = dir || "—";
    el.destinationPath.title = dir || "";
  }
}

function stopPolling() {
  if (state.poll) clearInterval(state.poll);
  state.poll = null;
  state.polling = false;
}

function startPolling() {
  stopPolling();
  state.unknownPolls = 0;
  state.poll = setInterval(async () => {
    if (!state.taskId || state.polling) return;
    state.polling = true;
    try {
      const response = await send({ type: "GET_TASK", taskId: state.taskId });
      if (!response?.ok) {
        showError({
          code: "COMPANION LOST",
          title: "CONNECTION DROPPED",
          message: response?.error || "The local companion stopped responding.",
          action: "retry",
        });
        return;
      }
      const task = response.task;
      if (!task || task.state === "unknown") {
        state.unknownPolls += 1;
        if (state.unknownPolls > 8) {
          showError({
            code: "TASK LOST",
            title: "JOB LOST",
            message: "The companion cannot find this job. It may have been cancelled or the companion restarted.",
            action: "retry",
          });
        }
        return;
      }
      state.unknownPolls = 0;
      updateProgress(task);
    } catch (error) {
      showError({
        code: "COMPANION LOST",
        title: "CONNECTION DROPPED",
        message: error.message || "The local companion stopped responding.",
        action: "retry",
      });
    } finally {
      state.polling = false;
    }
  }, 700);
}

async function startDownload(event) {
  event.preventDefault();
  if (!state.info || !state.context) return;
  const format = state.format;
  const quality = qualityFor(format);

  el.downloadButton.disabled = true;
  el.downloadLabel.textContent = "QUEUING...";

  try {
    const response = await send({
      type: "START_DOWNLOAD",
      url: state.context.url,
      format,
      quality,
      title: state.info.title,
      videoId: state.info.id,
      downloadsDir: effectiveDownloadsDir(),
    });

    if (!response?.ok) {
      el.downloadButton.disabled = false;
      updateDownloadLabel();
      if (response?.setupRequired) {
        showSetup();
      } else {
        showError({
          code: response?.code || "DOWNLOAD FAILED",
          title: "COULD NOT START",
          message: response?.error || "The companion refused this job.",
          action: "retry",
        });
      }
      return;
    }

    state.taskId = response.taskId;
    showProgress({
      taskId: response.taskId,
      state: "queued",
      phase: "fetching",
      progress: 0,
      format,
      quality,
      title: state.info.title,
      speed: "",
      eta: "",
    });
    startPolling();
  } catch (error) {
    el.downloadButton.disabled = false;
    updateDownloadLabel();
    showError({
      code: "COMPANION LOST",
      title: "COULD NOT START",
      message: error.message || "The local companion is not available.",
      action: "setup",
    });
  }
}

async function cancelTask() {
  if (!state.taskId) return;
  el.cancelButton.disabled = true;
  el.cancelButton.textContent = "ABORTING...";
  try {
    await send({ type: "CANCEL_TASK", taskId: state.taskId });
  } catch {
    // The poll will surface the state.
  }
  el.cancelButton.disabled = false;
  el.cancelButton.textContent = "ABORT JOB";
}

async function openFolder() {
  const filePath = state.lastFilePath;
  try {
    const response = await send({
      type: "OPEN_FOLDER",
      filePath,
      downloadsDir: effectiveDownloadsDir(),
    });
    if (!response?.ok) {
      showToast(response?.error || "Could not open the folder.");
    }
  } catch (error) {
    showToast(error.message || "Could not open the folder.");
  }
}

async function changeFolder() {
  if (state.preview) {
    showToast("Preview mode: folder picker unavailable.");
    return;
  }
  el.changeFolder.disabled = true;
  el.changeFolder.textContent = "...";
  try {
    const response = await send({ type: "PICK_FOLDER", currentDir: effectiveDownloadsDir() });
    if (response?.ok && response.path) {
      await setStoredDownloadsDir(response.path);
      showToast("Download folder updated.");
    } else if (response?.ok && response.cancelled) {
      // No change.
    } else if (!response?.ok) {
      showToast(response?.error || "Could not change the folder.");
    }
  } catch (error) {
    showToast(error.message || "Could not change the folder.");
  } finally {
    el.changeFolder.disabled = false;
    el.changeFolder.textContent = "CHANGE";
  }
}

function resetToReady() {
  stopPolling();
  state.taskId = null;
  clearLastTask();
  if (state.info) {
    renderReady();
  } else {
    init();
  }
}

async function retryFromError() {
  if (state.errorAction === "open-youtube") {
    if (state.preview) {
      showToast("Preview: would open YouTube.");
    } else {
      await chrome.tabs.create({ url: "https://www.youtube.com" });
    }
    return;
  }
  if (state.errorAction === "setup") {
    showSetup();
    return;
  }
  await init();
}

async function copySetupCommand() {
  const command = el.setupCommand.textContent.trim();
  try {
    await navigator.clipboard.writeText(command);
    el.copySetup.textContent = "COPIED";
    showToast("Setup command copied.");
    setTimeout(() => {
      el.copySetup.textContent = "COPY COMMAND";
    }, 1800);
  } catch {
    showToast("Select the command and copy it manually.");
  }
}

function bindEvents() {
  for (const input of el.formatInputs) {
    input.addEventListener("change", () => {
      if (!input.checked) return;
      state.format = input.value;
      renderQuality();
    });
  }

  el.qualityList.addEventListener("change", (event) => {
    const input = event.target.closest('input[name="quality"]');
    if (!input) return;
    state.selected[state.format] = Number(input.value);
    updateDownloadLabel();
  });

  el.downloadForm.addEventListener("submit", startDownload);
  el.cancelButton.addEventListener("click", cancelTask);
  el.openFolder.addEventListener("click", openFolder);
  el.changeFolder.addEventListener("click", changeFolder);
  el.againButton.addEventListener("click", resetToReady);
  el.errorAction.addEventListener("click", retryFromError);
  el.errorDismiss.addEventListener("click", resetToReady);
  el.copySetup.addEventListener("click", copySetupCommand);
  el.retrySetup.addEventListener("click", init);
}

async function loadPreviewState() {
  if (!state.preview) return;
  if (previewState === "progress") {
    showProgress({
      taskId: "preview_task_001",
      state: "downloading",
      phase: "downloading",
      progress: 47,
      format: state.format,
      quality: qualityFor(state.format),
      title: DEMO_INFO.title,
      speed: "4.8 MiB/s",
      eta: "00:14",
    });
    return;
  }
  if (previewState === "done") {
    showDone({
      taskId: "preview_task_001",
      state: "done",
      phase: "done",
      progress: 100,
      format: state.format,
      quality: qualityFor(state.format),
      title: DEMO_INFO.title,
      filePath: `${DEMO_HEALTH.downloadsDir}\\The Video You're Already Watching [dQw4w9WgXcQ].${state.format}`,
    });
    return;
  }
  if (previewState === "error") {
    showError({
      code: "YTDLP ERROR",
      title: "VIDEO UNAVAILABLE",
      message: "This video is private or has been removed.\nTry another watch page.",
      action: "retry",
    });
    return;
  }
  if (previewState === "setup") {
    showSetup();
    return;
  }
  if (previewState === "loading") {
    setView("loading");
  }
}

async function init() {
  bindEventsOnce();
  stopPolling();
  state.taskId = null;
  state.info = null;
  state.lastFilePath = "";
  setView("loading");
  setCompanion("checking", "CHECKING");

  if (state.preview) {
    setCompanion("ready", "READY");
  }

  const context = await send({ type: "GET_CONTEXT" });
  if (!context?.ok) {
    setRoute("—");
    if (context?.code === "NOT_YOUTUBE") {
      showError({
        code: "NO SERVICE",
        title: "NO VIDEO ON THIS TAB",
        message: "Open a YouTube watch page, then click the SIDECAR mark again.",
        action: "open-youtube",
      });
    } else {
      showError({
        code: context?.code || "TAB ERROR",
        title: "CAN'T READ THIS TAB",
        message: context?.error || "The active tab is not available.",
        action: "retry",
      });
    }
    return;
  }

  state.context = context;
  setRoute(context.videoId);

  const health = await send({ type: "GET_HEALTH" });
  state.health = health;
  updateCompanion(health);
  state.downloadsDir = (await getStoredDownloadsDir()) || health?.downloadsDir || "";
  renderDestination();

  if (!health?.ok || !health.hasYtDlp || !health.hasFfmpeg) {
    showSetup();
    return;
  }

  const last = await send({ type: "GET_LAST_TASK" });
  if (last?.taskId) {
    const lastResponse = await send({ type: "GET_TASK", taskId: last.taskId });
    if (lastResponse?.ok && ["queued", "downloading", "processing"].includes(lastResponse.task?.state)) {
      state.taskId = last.taskId;
      showProgress(lastResponse.task);
      startPolling();
      return;
    }
  }

  const response = await send({ type: "GET_INFO", url: context.url });
  if (!response?.ok) {
    if (response?.setupRequired) {
      showSetup();
      return;
    }
    showError({
      code: response?.code || "READ FAILED",
      title: "COULDN'T READ THIS VIDEO",
      message: response?.error || "The companion could not read this watch page.",
      action: "retry",
    });
    return;
  }

  state.info = response.info;
  state.selected.mp4 = response.info.defaultHeight || state.selected.mp4;
  state.selected.mp3 = response.info.audioBitrates?.[0] || state.selected.mp3;
  renderReady();
  await loadPreviewState();
}

let bound = false;
function bindEventsOnce() {
  if (bound) return;
  bound = true;
  bindEvents();
}

init().catch((error) => {
  showError({
    code: "STARTUP ERROR",
    title: "SIDECAR STALLED",
    message: error.message || "The popup could not start.",
    action: "retry",
  });
});
