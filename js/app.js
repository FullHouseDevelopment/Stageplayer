import { createPlayer } from "./player.js";
import { createLocalApi } from "./api.js";
import { createShowMode } from "./showMode.js";
import { analyzeBlob, drawWaveform, clearAnalysisCache, getAnalysis } from "./waveform.js";
import { getSettings, loadSettings, saveSettings } from "./settings.js";
import { installNumberDrag } from "./numberDrag.js";

const player = createPlayer();
const api = createLocalApi(player);
const showMode = createShowMode();

const els = {
  list: document.getElementById("playlist"),
  file: document.getElementById("file-input"),
  add: document.getElementById("add-btn"),
  now: document.getElementById("now-label"),
  status: document.getElementById("status"),
  error: document.getElementById("error"),
  installHint: document.getElementById("install-hint"),
  installDismiss: document.getElementById("install-dismiss"),
  playlistName: document.getElementById("playlist-name"),
  savePlaylist: document.getElementById("save-playlist"),
  playlistSelect: document.getElementById("playlist-select"),
  loadPlaylist: document.getElementById("load-playlist"),
  deletePlaylist: document.getElementById("delete-playlist"),
  playlistToggle: document.getElementById("playlist-toggle"),
  playlistBar: document.getElementById("playlist-bar"),
  showMode: document.getElementById("show-mode"),
  optionsToggle: document.getElementById("options-toggle"),
  optionsBar: document.getElementById("options-bar"),
  optTransient: document.getElementById("opt-transient"),
  optVolStep: document.getElementById("opt-vol-step"),
};

let tracks = [];
const openOptions = new Set();
let pendingReplaceId = null;

function icon(kind) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("fill", "currentColor");
  const d = {
    play: "M8 4.5v15l12-7.5z",
    pause: "M6 5h4.5v14H6zm7.5 0H18v14h-4.5z",
    zoomIn: "M15.5 14h-.79l-.28-.27A6.5 6.5 0 1 0 9.5 16a6.5 6.5 0 0 0 5.23-2.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zM9.5 14C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zM10 7H9v2H7v1h2v2h1v-2h2V9h-2z",
    zoomOut: "M15.5 14h-.79l-.28-.27A6.5 6.5 0 1 0 9.5 16a6.5 6.5 0 0 0 5.23-2.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zM9.5 14C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zM7 9h5v1H7z",
    gear: "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94L14.4 2.81a.5.5 0 0 0-.49-.41h-3.82a.5.5 0 0 0-.49.41l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.72 8.87c.11.2-.06.47.12.61l2.03 1.58c-.05.3-.07.62-.07.94 0 .32.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.2.37.27.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.25.41.49.41h3.82c.24 0 .44-.17.49-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.05.47-.02.59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z",
  };
  path.setAttribute("d", d[kind]);
  svg.append(path);
  return svg;
}

function setPlayLabel(play, track) {
  const { playingId, pausedId } = api.status();
  const playing = playingId === track.id;
  play.classList.toggle("is-active", playing);
  play.replaceChildren(icon(playing ? "pause" : "play"));
  if (playing) play.setAttribute("aria-label", "Pause. Halten: von vorne");
  else if (pausedId === track.id) play.setAttribute("aria-label", "Weiter. Halten: von vorne");
  else play.setAttribute("aria-label", "Play. Halten: von vorne");
}

function showError(message) {
  els.error.textContent = message;
  els.error.classList.toggle("is-visible", Boolean(message));
}

let confirmWait = null;

function confirmRemove() {
  if (confirmWait) return confirmWait;
  const dialog = document.getElementById("confirm-remove");
  const yope = document.getElementById("confirm-yope");
  const nope = document.getElementById("confirm-nope");
  dialog.hidden = false;
  confirmWait = new Promise((resolve) => {
    const close = (ok) => {
      dialog.hidden = true;
      yope.removeEventListener("click", onYes);
      nope.removeEventListener("click", onNo);
      dialog.removeEventListener("click", onBack);
      confirmWait = null;
      resolve(ok);
    };
    const onYes = () => close(true);
    const onNo = () => close(false);
    const onBack = (event) => {
      if (event.target === dialog) close(false);
    };
    yope.addEventListener("click", onYes);
    nope.addEventListener("click", onNo);
    dialog.addEventListener("click", onBack);
  });
  return confirmWait;
}

let loopMaxWait = null;

function askLoopMax(current) {
  if (loopMaxWait) return loopMaxWait;
  const dialog = document.getElementById("loop-max-dialog");
  const input = document.getElementById("loop-max-input");
  const ok = document.getElementById("loop-max-ok");
  const cancel = document.getElementById("loop-max-cancel");
  input.value = String(Math.max(0, Math.round(Number(current) || 0)));
  dialog.hidden = false;
  loopMaxWait = new Promise((resolve) => {
    const close = (value) => {
      dialog.hidden = true;
      ok.removeEventListener("click", onOk);
      cancel.removeEventListener("click", onCancel);
      dialog.removeEventListener("click", onBack);
      input.removeEventListener("keydown", onKey);
      loopMaxWait = null;
      resolve(value);
    };
    const onOk = () => {
      const n = Math.round(Number(input.value));
      close(Number.isFinite(n) ? Math.max(0, Math.min(99, n)) : 0);
    };
    const onCancel = () => close(null);
    const onBack = (event) => {
      if (event.target === dialog) close(null);
    };
    const onKey = (event) => {
      if (event.key === "Enter") onOk();
      if (event.key === "Escape") onCancel();
    };
    ok.addEventListener("click", onOk);
    cancel.addEventListener("click", onCancel);
    dialog.addEventListener("click", onBack);
    input.addEventListener("keydown", onKey);
    requestAnimationFrame(() => input.focus());
  });
  return loopMaxWait;
}

function loopCaption(track) {
  if (!track.loop) return "Loop aus";
  if (track.loopMax > 0) return `Loop ×${track.loopMax}`;
  return "Loop an";
}

function labelFor(track) {
  return track.cue.trim() || track.title.trim() || track.filename;
}

function formatTime(sec) {
  const value = Number(sec);
  if (!Number.isFinite(value) || value < 0) return "0.00";
  return value.toFixed(2);
}

const DB_MIN = -60;

function volToDb(volume) {
  const value = Number(volume);
  if (!Number.isFinite(value) || value <= 0) return DB_MIN;
  return Math.max(DB_MIN, Math.min(0, 20 * Math.log10(value)));
}

function dbToVol(db) {
  const value = Number(db);
  if (!Number.isFinite(value) || value <= DB_MIN) return 0;
  return Math.min(1, 10 ** (value / 20));
}

function formatDb(db) {
  if (db <= DB_MIN) return "–∞ dB";
  return `${(Math.round(db * 10) / 10).toFixed(1)} dB`;
}

function nudgeButton(label, aria) {
  const btn = document.createElement("button");
  btn.className = "nudge";
  btn.type = "button";
  btn.textContent = label;
  btn.setAttribute("aria-label", aria);
  return btn;
}

function nudgeIcon(kind, aria) {
  const btn = nudgeButton("", aria);
  btn.replaceChildren(icon(kind));
  return btn;
}

const timelineViews = new Map();

function viewOf(track) {
  const duration = track.duration || 0;
  const saved = timelineViews.get(track.id);
  if (!duration) return { start: 0, end: 0 };
  if (!saved) return { start: 0, end: duration };
  const start = Math.max(0, Math.min(duration, saved.start));
  const end = Math.max(start + 0.2, Math.min(duration, saved.end));
  return { start, end };
}

function followView(track, time) {
  const duration = track.duration || 0;
  if (!duration) return null;
  const view = viewOf(track);
  let span = Math.min(duration, Math.max(0.25, view.end - view.start));
  if (span >= duration - 0.02) span = Math.min(duration, 12);
  if (span >= duration - 0.02) return null;
  let start = time - span / 2;
  let end = time + span / 2;
  if (start < 0) {
    start = 0;
    end = span;
  }
  if (end > duration) {
    end = duration;
    start = Math.max(0, duration - span);
  }
  const prev = timelineViews.get(track.id);
  const redraw = !prev || Math.abs(prev.start - start) >= span * 0.003;
  timelineViews.set(track.id, { start, end });
  return { start, end, redraw };
}

function rangeEndValue(track) {
  if (track.end != null) return formatTime(track.end);
  if (track.duration) return formatTime(track.duration);
  return "";
}

function timelinePercents(track, startTime, endTime) {
  const duration = track.duration || 0;
  const view = viewOf(track);
  const span = view.end - view.start;
  if (!duration || span <= 0) return { start: 0, width: 100 };
  const start = startTime != null ? startTime : Math.max(0, track.start || 0);
  const end = endTime != null ? endTime : track.end == null ? duration : Math.min(duration, track.end);
  return {
    start: ((start - view.start) / span) * 100,
    width: Math.max(0.4, ((end - start) / span) * 100),
  };
}

function viewPercent(track, time) {
  const view = viewOf(track);
  const span = view.end - view.start;
  if (span <= 0) return 0;
  return ((time - view.start) / span) * 100;
}

function timeInView(track, time) {
  const view = viewOf(track);
  return time >= view.start && time <= view.end;
}

function paintTimelineSelection(track, windowEl, startHandle, endHandle, startTime, endTime) {
  const duration = track.duration || 0;
  const start = startTime != null ? startTime : Math.max(0, track.start || 0);
  const end = endTime != null ? endTime : track.end == null ? duration : Math.min(duration, track.end);
  const percents = timelinePercents(track, start, end);
  windowEl.style.left = `${percents.start}%`;
  windowEl.style.width = `${percents.width}%`;
  if (startHandle) {
    startHandle.style.left = `${viewPercent(track, start)}%`;
    startHandle.classList.toggle("is-offview", !duration || !timeInView(track, start));
  }
  if (endHandle) {
    endHandle.style.left = `${viewPercent(track, end)}%`;
    endHandle.classList.toggle("is-offview", !duration || !timeInView(track, end));
  }
}

const TAP_SLOP = 16;

function bindTimelineRange(track, elsRange) {
  const {
    bar,
    windowEl,
    startHandle,
    endHandle,
    startInput,
    endInput,
    startLabel,
    endLabel,
    wave,
    prevBtn,
    nextBtn,
    fitBtn,
    allBtn,
    zoomInBtn,
    zoomOutBtn,
    details,
  } = elsRange;
  const minLen = 0.1;
  let lastEdge = "start";
  let analysis = null;

  function durationOf() {
    return track.duration || 0;
  }

  function timeAt(clientX) {
    const box = bar.getBoundingClientRect();
    const duration = durationOf();
    const view = viewOf(track);
    const span = view.end - view.start;
    if (!duration || span <= 0 || box.width <= 0) return 0;
    const ratio = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    return Math.round((view.start + ratio * span) * 100) / 100;
  }

  function currentEnd() {
    const duration = durationOf();
    return track.end == null ? duration : track.end;
  }

  function arm(edge) {
    lastEdge = edge;
    startHandle.classList.toggle("is-armed", edge === "start");
    endHandle.classList.toggle("is-armed", edge === "end");
  }

  function paint(start, end) {
    const duration = durationOf();
    if (!duration) return;
    paintTimelineSelection(track, windowEl, startHandle, endHandle, start, end);
    startInput.value = formatTime(start);
    endInput.value = formatTime(end);
    startLabel.textContent = `In ${formatTime(start)}`;
    endLabel.textContent = `Out ${formatTime(end)}`;
  }

  function setView(start, end) {
    const duration = durationOf();
    if (!duration) return;
    const minSpan = Math.max(0.25, duration * 0.02);
    let from = Math.max(0, start);
    let to = Math.min(duration, end);
    if (to - from < minSpan) {
      const mid = (from + to) / 2;
      from = mid - minSpan / 2;
      to = mid + minSpan / 2;
      if (from < 0) {
        from = 0;
        to = Math.min(duration, minSpan);
      }
      if (to > duration) {
        to = duration;
        from = Math.max(0, duration - minSpan);
      }
    }
    timelineViews.set(track.id, { start: from, end: to });
    paint(track.start || 0, currentEnd());
    paintWave();
  }

  function zoomBy(factor) {
    const view = viewOf(track);
    const mid = (view.start + view.end) / 2;
    const span = (view.end - view.start) * factor;
    setView(mid - span / 2, mid + span / 2);
  }

  function bindHandle(el, mode) {
    let drag = null;
    el.addEventListener("pointerdown", (event) => {
      if (event.button && event.button !== 0) return;
      event.stopPropagation();
      if (mode === "start" || mode === "end") arm(mode);
      const duration = durationOf();
      if (!duration) {
        showError("Keine Dauer – Track einmal abspielen, dann In/Out ziehen.");
        return;
      }
      el.setPointerCapture(event.pointerId);
      drag = {
        pointerId: event.pointerId,
        mode,
        start0: track.start || 0,
        end0: currentEnd(),
        origin: timeAt(event.clientX),
        x: event.clientX,
        y: event.clientY,
        moved: false,
      };
    });
    el.addEventListener("pointermove", (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > TAP_SLOP) {
        drag.moved = true;
      }
      if (!drag.moved) return;
      const duration = durationOf();
      const time = timeAt(event.clientX);
      let start = drag.start0;
      let end = drag.end0;
      if (mode === "start") {
        start = Math.min(Math.max(0, time), end - minLen);
      } else if (mode === "end") {
        end = Math.max(Math.min(duration, time), start + minLen);
      } else {
        const delta = time - drag.origin;
        start = drag.start0 + delta;
        end = drag.end0 + delta;
        const span = drag.end0 - drag.start0;
        if (start < 0) {
          start = 0;
          end = span;
        }
        if (end > duration) {
          end = duration;
          start = duration - span;
        }
      }
      drag.start = start;
      drag.end = end;
      paint(start, end);
    });
    const finish = async (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      const wasDrag = drag;
      drag = null;
      if (!wasDrag.moved) {
        if (mode === "move") await api.seek(track.id, timeAt(event.clientX));
        return;
      }
      const start = wasDrag.start ?? wasDrag.start0;
      const end = wasDrag.end ?? wasDrag.end0;
      track.start = start;
      track.end = end;
      await api.updateItem(track.id, { start, end });
    };
    el.addEventListener("pointerup", finish);
    el.addEventListener("pointercancel", finish);
  }

  async function snap(dir) {
    const points = analysis?.transients || [];
    if (!points.length) {
      showError("Keine Transienten in der Datei gefunden.");
      return;
    }
    const duration = durationOf();
    let start = track.start || 0;
    let end = currentEnd();
    const current = lastEdge === "end" ? end : start;
    const next =
      dir > 0
        ? points.find((time) => time > current + 0.012)
        : [...points].reverse().find((time) => time < current - 0.012);
    if (next == null) return;
    if (lastEdge === "end") end = Math.max(Math.min(duration, next), start + minLen);
    else start = Math.min(Math.max(0, next), end - minLen);
    track.start = start;
    track.end = end;
    paint(start, end);
    await api.updateItem(track.id, { start, end });
  }

  bindHandle(startHandle, "start");
  bindHandle(endHandle, "end");
  bindHandle(windowEl, "move");
  arm("start");
  startInput.addEventListener("focus", () => arm("start"));
  endInput.addEventListener("focus", () => arm("end"));
  prevBtn.addEventListener("click", () => snap(-1));
  nextBtn.addEventListener("click", () => snap(1));
  fitBtn.addEventListener("click", () => {
    const start = track.start || 0;
    const end = currentEnd();
    const pad = Math.max(0.08, (end - start) * 0.08);
    setView(start - pad, end + pad);
  });
  allBtn.addEventListener("click", () => setView(0, durationOf()));
  zoomInBtn.addEventListener("click", () => zoomBy(0.5));
  zoomOutBtn.addEventListener("click", () => zoomBy(2));

  bar.addEventListener("pointerup", (event) => {
    if (event.target !== bar && event.target !== wave) return;
    if (!durationOf()) return;
    api.seek(track.id, timeAt(event.clientX));
  });

  function paintWave() {
    if (!analysis) return;
    const view = viewOf(track);
    const duration = durationOf() || analysis.duration || 0;
    drawWaveform(wave, analysis.peaks, { start: view.start, end: view.end, duration });
  }

  let loading = false;
  async function ensureWave() {
    if (analysis || loading) {
      paintWave();
      return;
    }
    loading = true;
    try {
      const blob = await api.getBlob(track.id);
      if (!blob) return;
      analysis = await analyzeBlob(track.id, blob);
      if (!track.duration && analysis.duration) {
        await api.updateItem(track.id, { duration: analysis.duration });
        track.duration = analysis.duration;
      }
      paint(track.start || 0, currentEnd());
      paintWave();
    } catch {
      /* decode kann bei manchen Formaten scheitern */
    } finally {
      loading = false;
    }
  }

  if (!details.hidden) ensureWave();
  new MutationObserver(() => {
    if (!details.hidden) ensureWave();
  }).observe(details, { attributes: true, attributeFilter: ["hidden"] });
  new ResizeObserver(() => {
    if (!details.hidden) paintWave();
  }).observe(bar);
}

function bindReorder(handle, card) {
  const shell = document.querySelector(".playlist-shell");
  const edge = 64;
  const maxStep = 6.4;
  let pointerY = 0;
  let scrolling = false;
  let raf = 0;

  function markDrop(clientY) {
    const cards = [...els.list.querySelectorAll(".track")];
    const over = cards.find((item) => {
      const box = item.getBoundingClientRect();
      return clientY >= box.top && clientY <= box.bottom;
    });
    cards.forEach((item) => {
      item.classList.toggle("drop-target", Boolean(over) && item === over && item !== card);
    });
  }

  function tick() {
    if (!scrolling || !shell) return;
    const box = shell.getBoundingClientRect();
    const topDist = pointerY - box.top;
    const bottomDist = box.bottom - pointerY;
    let step = 0;
    if (topDist < edge) {
      const t = Math.max(0, 1 - Math.max(0, topDist) / edge);
      step = -Math.max(1, t * maxStep);
    } else if (bottomDist < edge) {
      const t = Math.max(0, 1 - Math.max(0, bottomDist) / edge);
      step = Math.max(1, t * maxStep);
    }
    if (step) {
      shell.scrollTop += step;
      markDrop(pointerY);
    }
    raf = requestAnimationFrame(tick);
  }

  function stopScroll() {
    scrolling = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  handle.addEventListener("pointerdown", (event) => {
    if (event.button && event.button !== 0) return;
    handle.setPointerCapture(event.pointerId);
    card.classList.add("is-dragging");
    handle.dataset.pointer = String(event.pointerId);
    pointerY = event.clientY;
    scrolling = true;
    raf = requestAnimationFrame(tick);
  });
  handle.addEventListener("pointermove", (event) => {
    if (handle.dataset.pointer !== String(event.pointerId)) return;
    pointerY = event.clientY;
    markDrop(event.clientY);
  });
  const finish = async (event) => {
    if (handle.dataset.pointer !== String(event.pointerId)) return;
    stopScroll();
    const cards = [...els.list.querySelectorAll(".track")];
    const toIndex = cards.findIndex((item) => {
      const box = item.getBoundingClientRect();
      return event.clientY >= box.top && event.clientY <= box.bottom;
    });
    const fromIndex = tracks.findIndex((item) => item.id === card.dataset.id);
    handle.dataset.pointer = "";
    card.classList.remove("is-dragging");
    cards.forEach((item) => item.classList.remove("drop-target"));
    if (toIndex >= 0 && fromIndex >= 0 && toIndex !== fromIndex) {
      await api.moveItem(card.dataset.id, toIndex);
    }
  };
  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
  handle.addEventListener("keydown", async (event) => {
    const index = tracks.findIndex((item) => item.id === card.dataset.id);
    if (event.key === "ArrowUp" && index > 0) {
      event.preventDefault();
      await api.moveItem(card.dataset.id, index - 1);
    }
    if (event.key === "ArrowDown" && index < tracks.length - 1) {
      event.preventDefault();
      await api.moveItem(card.dataset.id, index + 1);
    }
  });
}

function meterPercent(db) {
  const value = Number(db);
  if (!Number.isFinite(value) || value <= DB_MIN) return 0;
  return Math.min(100, Math.max(0, ((value - DB_MIN) / -DB_MIN) * 100));
}

function paintPlayheads() {
  const pos = player.position();
  const meter = player.level();
  const loopPass = player.loopProgress();
  els.list.querySelectorAll(".track").forEach((card) => {
    const head = card.querySelector(".timeline-playhead");
    const now = card.querySelector(".timeline-now");
    const bar = card.querySelector(".handle-meter");
    const track = tracks.find((item) => item.id === card.dataset.id);
    const duration = (pos.currentId === card.dataset.id && pos.duration) || track?.duration || 0;
    const time = pos.currentId === card.dataset.id ? pos.currentTime : track?.start || 0;
    const playingHere = Boolean(track && pos.currentId === track.id && meter.playing);
    if (playingHere) {
      const moved = followView(track, time);
      if (moved?.redraw) {
        const analysis = getAnalysis(track.id);
        const wave = card.querySelector(".timeline-wave");
        const details = card.querySelector(".track-details");
        if (analysis && wave && details && !details.hidden) {
          drawWaveform(wave, analysis.peaks, { start: moved.start, end: moved.end, duration });
        }
        const windowEl = card.querySelector(".timeline-window");
        if (windowEl) {
          paintTimelineSelection(
            track,
            windowEl,
            card.querySelector(".timeline-handle.start"),
            card.querySelector(".timeline-handle.end"),
          );
        }
      }
    }
    if (head && duration && track) {
      const view = viewOf(track);
      const span = view.end - view.start;
      const inView = span > 0 && time >= view.start && time <= view.end;
      head.style.display = inView ? "" : "none";
      if (inView) head.style.left = `${((time - view.start) / span) * 100}%`;
    }
    if (now) now.textContent = pos.currentId === card.dataset.id ? formatTime(time) : "–";
    const live = meter.id === card.dataset.id;
    const peak = live ? meter.peakDb : DB_MIN;
    const hold = live ? meter.holdDb : DB_MIN;
    if (bar) {
      bar.style.setProperty("--level", `${meterPercent(peak)}%`);
      bar.style.setProperty("--hold", `${meterPercent(hold)}%`);
      bar.classList.toggle("is-live", live && hold > DB_MIN + 0.5);
    }
    const loopBtn = card.querySelector(".mode-row .mode[data-loop]");
    if (loopBtn && track) {
      const progress = live && track.loop && track.loopMax > 0;
      loopBtn.textContent = progress
        ? `Loop ${Math.min(loopPass.current, track.loopMax)}/${track.loopMax}`
        : loopCaption(track);
    }
  });
}

function bindAction(el, fn, holdFn, tapOnDown) {
  const HOLD_MS = 480;
  let origin = null;
  let moved = false;
  let held = false;
  let timer = 0;

  function clearTimer() {
    if (timer) clearTimeout(timer);
    timer = 0;
  }

  el.addEventListener("pointerdown", (event) => {
    if (event.button && event.button !== 0) return;
    origin = { x: event.clientX, y: event.clientY };
    moved = false;
    held = false;
    clearTimer();
    if (tapOnDown?.()) {
      held = true;
      fn(event);
      return;
    }
    if (!holdFn) return;
    timer = setTimeout(() => {
      timer = 0;
      if (moved) return;
      held = true;
      holdFn(event);
    }, HOLD_MS);
  });
  el.addEventListener("pointermove", (event) => {
    if (!origin) return;
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > TAP_SLOP) {
      moved = true;
      clearTimer();
    }
  });
  el.addEventListener("pointerup", () => {
    origin = null;
    clearTimer();
  });
  el.addEventListener("pointercancel", () => {
    origin = null;
    moved = true;
    clearTimer();
  });
  el.addEventListener("contextmenu", (event) => {
    if (holdFn) event.preventDefault();
  });
  el.addEventListener("click", (event) => {
    if (moved || held) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    fn(event);
  });
}

function showPrefix(text) {
  return showMode.isEnabled() ? `Show · ${text}` : text;
}

function paintShowButton(status) {
  if (!els.showMode) return;
  const on = Boolean(status?.enabled);
  els.showMode.classList.toggle("is-on", on);
  els.showMode.setAttribute("aria-pressed", String(on));
  document.body.classList.toggle("is-show-mode", on);
  const dndHint = "Bitte Stageplay unter „Nicht stören“ zulassen, dann zurück. Showmodus bleibt an.";
  if (status?.needDndAccess) showError(dndHint);
  else if (els.error.textContent === dndHint) showError("");
}

function renderStatus() {
  const { playingId, pausedId, lastPlayedId } = api.status();
  const playing = tracks.find((t) => t.id === playingId);
  const paused = tracks.find((t) => t.id === pausedId);
  const last = tracks.find((t) => t.id === lastPlayedId);
  els.status.classList.toggle("is-playing", Boolean(playing));
  els.status.classList.toggle("is-paused", Boolean(paused));
  els.status.classList.toggle("is-idle", !playing && !paused && Boolean(last));
  if (playing) {
    els.now.textContent = showPrefix(`Spielt: ${labelFor(playing)}`);
    return;
  }
  if (paused) {
    els.now.textContent = showPrefix(`Pause: ${labelFor(paused)}`);
    return;
  }
  if (last) {
    els.now.textContent = showPrefix(`Zuletzt: ${labelFor(last)}`);
    return;
  }
  els.now.textContent = showMode.isEnabled() ? "Showmodus an" : "Bereit";
}

function trackClass(track) {
  const { playingId, pausedId, lastPlayedId } = api.status();
  if (track.id === playingId) return "track is-playing";
  if (track.id === pausedId) return "track is-paused";
  if (track.id === lastPlayedId) return "track is-last";
  return "track";
}

function layoutKey(items) {
  return items.map((item) => item.id).join("\n");
}

function syncCard(card, track) {
  const opened = card.classList.contains("is-open") || openOptions.has(track.id);
  card.className = trackClass(track);
  if (opened) {
    card.classList.add("is-open");
    openOptions.add(track.id);
  }
  const play = card.querySelector(".play");
  if (play) setPlayLabel(play, track);
  const options = card.querySelector(".btn-options");
  if (options) options.setAttribute("aria-expanded", String(opened));
  const filename = card.querySelector(".filename");
  if (filename) filename.textContent = track.filename;
  const active = document.activeElement;
  const num = card.querySelector(".track-num");
  if (num) {
    const index = tracks.findIndex((item) => item.id === track.id);
    num.textContent = String(index + 1);
  }
  const titleInput = card.querySelector(".title");
  if (titleInput && active !== titleInput) titleInput.value = track.title;
  const cue = card.querySelector(".cue");
  if (cue && active !== cue) cue.value = track.cue;
  const slider = card.querySelector(".volume input[type='range']");
  if (slider && active !== slider) {
    const db = volToDb(track.volume);
    slider.value = String(db);
    slider.setAttribute("aria-valuetext", formatDb(db));
    const readout = card.querySelector(".volume-now");
    if (readout) readout.textContent = formatDb(db);
  }
  const rangeInputs = card.querySelectorAll(".range-field input");
  if (rangeInputs[0] && active !== rangeInputs[0] && !rangeInputs[0].classList.contains("is-scrubbing")) {
    rangeInputs[0].value = formatTime(track.start);
  }
  if (rangeInputs[1] && active !== rangeInputs[1] && !rangeInputs[1].classList.contains("is-scrubbing")) {
    rangeInputs[1].value = rangeEndValue(track);
  }
  const windowEl = card.querySelector(".timeline-window");
  if (windowEl) {
    paintTimelineSelection(
      track,
      windowEl,
      card.querySelector(".timeline-handle.start"),
      card.querySelector(".timeline-handle.end"),
    );
  }
  const meta = card.querySelectorAll(".timeline-meta span");
  if (meta[0]) meta[0].textContent = `In ${formatTime(track.start)}`;
  if (meta[2]) meta[2].textContent = `Out ${rangeEndValue(track) || "Ende"}`;
  const mode = card.querySelector(".mode-row .mode[data-mode]");
  if (mode) {
    mode.dataset.mode = track.autoNext ? "next" : "stop";
    mode.textContent = track.autoNext ? "Dann weiter" : "Dann stop";
  }
  const loop = card.querySelector(".mode-row .mode[data-loop]");
  if (loop) {
    loop.dataset.loop = track.loop ? "on" : "off";
    loop.textContent = loopCaption(track);
  }
  const fadeInputs = card.querySelectorAll(".fade-row .range-field input");
  if (fadeInputs[0] && active !== fadeInputs[0] && !fadeInputs[0].classList.contains("is-scrubbing")) {
    fadeInputs[0].value = formatTime(track.fadeIn);
  }
  if (fadeInputs[1] && active !== fadeInputs[1] && !fadeInputs[1].classList.contains("is-scrubbing")) {
    fadeInputs[1].value = formatTime(track.fadeOut);
  }
  const details = card.querySelector(".track-details");
  if (details) details.hidden = !opened;
}

function patchList() {
  renderStatus();
  const cards = [...els.list.querySelectorAll(".track")];
  if (!tracks.length || cards.length !== tracks.length) return false;
  for (let i = 0; i < tracks.length; i += 1) {
    if (cards[i].dataset.id !== tracks[i].id) return false;
    syncCard(cards[i], tracks[i]);
  }
  return true;
}

function renderList() {
  renderStatus();
  if (!tracks.length) {
    els.list.innerHTML = `<p class="empty">Tracks hinzufügen: mp3, wav, flac, ogg.</p>`;
    return;
  }

  els.list.replaceChildren(
    ...tracks.map((track) => {
      const card = document.createElement("article");
      card.className = trackClass(track);
      card.dataset.id = track.id;

      const handle = document.createElement("div");
      handle.className = "handle";
      handle.tabIndex = 0;
      handle.setAttribute("role", "button");
      handle.setAttribute("aria-label", "Ziehen zum Sortieren. Pegelanzeige");
      const meter = document.createElement("div");
      meter.className = "handle-meter";
      meter.setAttribute("aria-hidden", "true");
      const scale = document.createElement("div");
      scale.className = "handle-meter-scale";
      const cover = document.createElement("div");
      cover.className = "handle-meter-cover";
      const hold = document.createElement("div");
      hold.className = "handle-meter-hold";
      meter.append(scale, cover, hold);
      const grip = document.createElement("span");
      grip.className = "handle-grip";
      grip.textContent = "⋮⋮";
      const index = tracks.findIndex((item) => item.id === track.id);
      const num = document.createElement("span");
      num.className = "track-num";
      num.textContent = String(index + 1);
      handle.append(meter, grip, num);
      bindReorder(handle, card);

      const body = document.createElement("div");
      body.className = "track-body";
      const details = document.createElement("div");
      details.className = "track-details";
      details.hidden = !openOptions.has(track.id);

      const top = document.createElement("div");
      top.className = "track-top";

      const title = document.createElement("input");
      title.className = "title";
      title.type = "text";
      title.placeholder = "Titel";
      title.value = track.title;
      title.addEventListener("change", async () => {
        await api.updateItem(track.id, { title: title.value.trim() });
      });

      const cue = document.createElement("input");
      cue.className = "cue";
      cue.type = "text";
      cue.placeholder = "Stichwort / Cue";
      cue.value = track.cue;
      cue.addEventListener("change", async () => {
        await api.updateItem(track.id, { cue: cue.value });
      });

      const options = document.createElement("button");
      options.className = "btn-options";
      options.type = "button";
      options.setAttribute("aria-expanded", String(openOptions.has(track.id)));
      options.setAttribute("aria-label", "Optionen");
      options.append(icon("gear"));
      options.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const open = !openOptions.has(track.id);
        if (open) openOptions.add(track.id);
        else openOptions.delete(track.id);
        card.classList.toggle("is-open", open);
        details.hidden = !open;
        options.setAttribute("aria-expanded", String(open));
      });

      const remove = document.createElement("button");
      remove.className = "remove";
      remove.type = "button";
      remove.setAttribute("aria-label", "Track entfernen");
      remove.textContent = "×";
      remove.addEventListener("click", async () => {
        if (!(await confirmRemove())) return;
        await api.removeItem(track.id);
      });

      top.append(title, options, remove);

      const fileRow = document.createElement("div");
      fileRow.className = "file-row";
      const filename = document.createElement("p");
      filename.className = "filename";
      filename.textContent = track.filename;
      const replaceBtn = document.createElement("button");
      replaceBtn.className = "btn btn-replace";
      replaceBtn.type = "button";
      replaceBtn.textContent = "Datei ändern";
      replaceBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        pendingReplaceId = track.id;
        els.file.click();
      });
      fileRow.append(filename, replaceBtn);

      const controls = document.createElement("div");
      controls.className = "track-controls";

      const volumeWrap = document.createElement("div");
      volumeWrap.className = "volume";
      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = String(DB_MIN);
      slider.max = "0";
      slider.step = "0.1";
      slider.value = String(volToDb(track.volume));
      slider.setAttribute("aria-label", "Lautstärke in dB");
      slider.setAttribute("aria-valuetext", formatDb(volToDb(track.volume)));
      const applyDb = async (db, persist = true) => {
        const clamped = Math.min(0, Math.max(DB_MIN, db));
        track.volume = dbToVol(clamped);
        slider.value = String(clamped);
        slider.setAttribute("aria-valuetext", formatDb(clamped));
        volumeNow.textContent = formatDb(clamped);
        api.liveVolume(track.id, track.volume);
        if (persist) await api.updateItem(track.id, { volume: track.volume });
      };
      slider.addEventListener("input", () => {
        applyDb(Number(slider.value), false);
      });
      slider.addEventListener("change", async () => {
        await applyDb(Number(slider.value), true);
      });
      const step = getSettings().volumeStepDb;
      const volDown = nudgeButton("-dB", `${step} dB leiser`);
      const volUp = nudgeButton("+dB", `${step} dB lauter`);
      volDown.addEventListener("click", () => applyDb(volToDb(track.volume) - getSettings().volumeStepDb));
      volUp.addEventListener("click", () => applyDb(volToDb(track.volume) + getSettings().volumeStepDb));
      const volumeMeta = document.createElement("div");
      volumeMeta.className = "volume-meta";
      const volumeLabel = document.createElement("span");
      volumeLabel.textContent = "Pegel";
      const volumeNow = document.createElement("span");
      volumeNow.className = "volume-now now";
      volumeNow.textContent = formatDb(volToDb(track.volume));
      const volumePad = document.createElement("span");
      volumeMeta.append(volumeLabel, volumeNow, volumePad);
      volumeWrap.append(volDown, slider, volUp, volumeMeta);

      const mode = document.createElement("button");
      mode.className = "mode";
      mode.type = "button";
      const setMode = (autoNext) => {
        mode.dataset.mode = autoNext ? "next" : "stop";
        mode.textContent = autoNext ? "Dann weiter" : "Dann stop";
      };
      setMode(track.autoNext);
      mode.addEventListener("click", async () => {
        const next = !track.autoNext;
        track.autoNext = next;
        setMode(next);
        await api.updateItem(track.id, { autoNext: next });
      });

      controls.append(volumeWrap);

      const rangeRow = document.createElement("div");
      rangeRow.className = "range-row";

      const startField = document.createElement("label");
      startField.className = "range-field";
      const startInput = document.createElement("input");
      startInput.type = "number";
      startInput.min = "0";
      startInput.step = "0.1";
      startInput.value = formatTime(track.start);
      if (track.duration) startInput.max = formatTime(track.duration);
      startInput.title = "Zahl tippen oder senkrecht ziehen";
      startInput.addEventListener("change", async () => {
        await api.updateItem(track.id, { start: Number(startInput.value) });
      });
      startField.append("Start (s)", startInput);

      const endField = document.createElement("label");
      endField.className = "range-field";
      const endInput = document.createElement("input");
      endInput.type = "number";
      endInput.min = "0";
      endInput.step = "0.1";
      endInput.value = rangeEndValue(track);
      if (track.duration) endInput.max = formatTime(track.duration);
      endInput.title = "Zahl tippen oder senkrecht ziehen";
      endInput.addEventListener("change", async () => {
        await api.updateItem(track.id, { end: endInput.value === "" ? null : Number(endInput.value) });
      });
      endField.append("Ende (s)", endInput);

      const loop = document.createElement("button");
      loop.className = "mode";
      loop.type = "button";
      const setLoop = (on) => {
        loop.dataset.loop = on ? "on" : "off";
        loop.textContent = loopCaption(track);
        loop.setAttribute("aria-label", `${loopCaption(track)}. Halten: max. Durchläufe`);
      };
      setLoop(track.loop);
      bindAction(
        loop,
        async () => {
          const next = !track.loop;
          track.loop = next;
          setLoop(next);
          await api.updateItem(track.id, { loop: next });
        },
        async () => {
          const value = await askLoopMax(track.loopMax || 0);
          if (value == null) return;
          track.loopMax = value;
          if (value > 0) track.loop = true;
          setLoop(track.loop);
          await api.updateItem(track.id, { loop: track.loop, loopMax: value });
        }
      );

      rangeRow.append(startField, endField);

      const modeRow = document.createElement("div");
      modeRow.className = "mode-row";
      modeRow.append(mode, loop);

      const fadeRow = document.createElement("div");
      fadeRow.className = "range-row fade-row";
      const fadeInField = document.createElement("label");
      fadeInField.className = "range-field";
      const fadeInInput = document.createElement("input");
      fadeInInput.type = "number";
      fadeInInput.min = "0";
      fadeInInput.step = "0.1";
      fadeInInput.value = formatTime(track.fadeIn);
      fadeInInput.title = "Zahl tippen oder senkrecht ziehen";
      fadeInInput.addEventListener("change", async () => {
        await api.updateItem(track.id, { fadeIn: Number(fadeInInput.value) || 0 });
      });
      fadeInField.append("Fade in (s)", fadeInInput);
      const fadeOutField = document.createElement("label");
      fadeOutField.className = "range-field";
      const fadeOutInput = document.createElement("input");
      fadeOutInput.type = "number";
      fadeOutInput.min = "0";
      fadeOutInput.step = "0.1";
      fadeOutInput.value = formatTime(track.fadeOut);
      fadeOutInput.title = "Zahl tippen oder senkrecht ziehen";
      fadeOutInput.addEventListener("change", async () => {
        await api.updateItem(track.id, { fadeOut: Number(fadeOutInput.value) || 0 });
      });
      fadeOutField.append("Fade out (s)", fadeOutInput);
      fadeRow.append(fadeInField, fadeOutField);

      const timeline = document.createElement("div");
      timeline.className = "timeline";
      const timelineRow = document.createElement("div");
      timelineRow.className = "timeline-row";
      const snapPrev = nudgeButton("<", "Vorheriger Transient");
      snapPrev.classList.add("timeline-snap-prev");
      const snapNext = nudgeButton(">", "Nächster Transient");
      snapNext.classList.add("timeline-snap-next");
      const fitBtn = nudgeButton("()", "Selektion anzeigen");
      fitBtn.classList.add("timeline-fit");
      const allBtn = nudgeButton("–", "Alles ansehen");
      allBtn.classList.add("timeline-all");
      const zoomInBtn = nudgeIcon("zoomIn", "Hineinzoomen");
      zoomInBtn.classList.add("timeline-zoom-in");
      const zoomOutBtn = nudgeIcon("zoomOut", "Herauszoomen");
      zoomOutBtn.classList.add("timeline-zoom-out");
      const trackBar = document.createElement("div");
      trackBar.className = "timeline-track";
      const wave = document.createElement("canvas");
      wave.className = "timeline-wave";
      const windowEl = document.createElement("div");
      windowEl.className = "timeline-window";
      const playhead = document.createElement("div");
      playhead.className = "timeline-playhead";
      const startHandle = document.createElement("div");
      startHandle.className = "timeline-handle start";
      startHandle.setAttribute("role", "slider");
      startHandle.setAttribute("aria-label", "Start ziehen");
      const endHandle = document.createElement("div");
      endHandle.className = "timeline-handle end";
      endHandle.setAttribute("role", "slider");
      endHandle.setAttribute("aria-label", "Ende ziehen");
      trackBar.append(wave, windowEl, playhead, startHandle, endHandle);
      paintTimelineSelection(track, windowEl, startHandle, endHandle);
      timelineRow.append(fitBtn, allBtn, snapPrev, trackBar, snapNext, zoomInBtn, zoomOutBtn);
      const meta = document.createElement("div");
      meta.className = "timeline-meta";
      const startLabel = document.createElement("span");
      startLabel.textContent = `In ${formatTime(track.start)}`;
      const nowLabel = document.createElement("span");
      nowLabel.className = "timeline-now now";
      nowLabel.textContent = "–";
      const endLabel = document.createElement("span");
      endLabel.textContent = `Out ${rangeEndValue(track) || "Ende"}`;
      meta.append(startLabel, nowLabel, endLabel);
      timeline.append(timelineRow, meta);
      bindTimelineRange(track, {
        bar: trackBar,
        wave,
        windowEl,
        startHandle,
        endHandle,
        startInput,
        endInput,
        startLabel,
        endLabel,
        prevBtn: snapPrev,
        nextBtn: snapNext,
        fitBtn,
        allBtn,
        zoomInBtn,
        zoomOutBtn,
        details,
      });

      const transport = document.createElement("div");
      transport.className = "transport";

      const play = document.createElement("button");
      play.className = "play";
      play.type = "button";
      setPlayLabel(play, track);
      async function playFromStart() {
        showError("");
        try {
          await api.play(track.id, track.start || 0);
        } catch (err) {
          showError(err.message || "Wiedergabe fehlgeschlagen.");
        }
      }
      bindAction(
        play,
        async () => {
          showError("");
          try {
            if (api.status().playingId === track.id) {
              api.pause(track.id);
              return;
            }
            await api.play(track.id);
          } catch (err) {
            showError(err.message || "Wiedergabe fehlgeschlagen.");
          }
        },
        playFromStart,
        () => api.status().playingId === track.id,
      );

      transport.append(play, cue);
      details.append(fileRow, timeline, rangeRow, controls, modeRow, fadeRow);
      body.append(top, transport, details);
      card.append(handle, body);
      if (openOptions.has(track.id)) card.classList.add("is-open");
      return card;
    })
  );
}

let listKey = "";
let reloading = false;
let reloadAgain = false;

async function reload() {
  if (reloading) {
    reloadAgain = true;
    return;
  }
  reloading = true;
  const shell = document.querySelector(".playlist-shell");
  const scrollTop = shell ? shell.scrollTop : 0;
  try {
    tracks = await api.getPlaylist();
    const key = layoutKey(tracks);
    const patched = key === listKey && patchList();
    if (!patched) {
      listKey = key;
      renderList();
      if (shell) {
        shell.scrollTop = scrollTop;
        requestAnimationFrame(() => {
          shell.scrollTop = scrollTop;
        });
      }
    }
  } finally {
    reloading = false;
    if (reloadAgain) {
      reloadAgain = false;
      reload();
    }
  }
}

els.add.addEventListener("click", () => {
  pendingReplaceId = null;
  els.file.click();
});
els.file.addEventListener("change", async () => {
  showError("");
  try {
    if (!els.file.files.length) return;
    if (pendingReplaceId) {
      const id = pendingReplaceId;
      pendingReplaceId = null;
      await api.replaceAudio(id, els.file.files[0]);
    } else {
      await api.addItems(els.file.files);
    }
  } catch (err) {
    pendingReplaceId = null;
    showError(err.message);
  }
  els.file.value = "";
});

function setPanel(toggle, bar, open) {
  bar.hidden = !open;
  toggle.setAttribute("aria-expanded", String(open));
  toggle.classList.toggle("is-open", open);
}

els.playlistToggle.addEventListener("click", () => {
  const open = els.playlistBar.hidden;
  setPanel(els.playlistToggle, els.playlistBar, open);
  if (open) setPanel(els.optionsToggle, els.optionsBar, false);
});

els.optionsToggle.addEventListener("click", () => {
  const open = els.optionsBar.hidden;
  setPanel(els.optionsToggle, els.optionsBar, open);
  if (open) setPanel(els.playlistToggle, els.playlistBar, false);
});

function fillOptions() {
  const settings = getSettings();
  els.optTransient.value = String(settings.transientRiseDb);
  els.optVolStep.value = String(settings.volumeStepDb);
}

function persistOptions() {
  saveSettings({
    transientRiseDb: els.optTransient.value,
    volumeStepDb: els.optVolStep.value,
  });
  fillOptions();
  clearAnalysisCache();
  reload();
}

els.optTransient.addEventListener("change", persistOptions);
els.optVolStep.addEventListener("change", persistOptions);

els.showMode?.addEventListener("click", async () => {
  const status = await showMode.setEnabled(!showMode.isEnabled());
  paintShowButton(status);
  renderStatus();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  paintShowButton(showMode.refresh());
  renderStatus();
});

async function fillPlaylists(selectedId = els.playlistSelect.value) {
  const saved = await api.listPlaylists();
  const options = [
    Object.assign(document.createElement("option"), { value: "", textContent: "Gespeicherte Playlists" }),
    ...saved.map((item) => {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = `${item.name} (${item.trackCount})`;
      return option;
    }),
  ];
  els.playlistSelect.replaceChildren(...options);
  if (selectedId && saved.some((item) => item.id === selectedId)) {
    els.playlistSelect.value = selectedId;
  }
}

els.savePlaylist.addEventListener("click", async () => {
  showError("");
  try {
    const saved = await api.savePlaylist(els.playlistName.value);
    els.playlistName.value = saved.name;
    await fillPlaylists(saved.id);
  } catch (err) {
    showError(err.message);
  }
});

els.loadPlaylist.addEventListener("click", async () => {
  showError("");
  const id = els.playlistSelect.value;
  if (!id) {
    showError("Keine Playlist ausgewählt.");
    return;
  }
  try {
    const loaded = await api.loadPlaylist(id);
    els.playlistName.value = loaded.name;
  } catch (err) {
    showError(err.message);
  }
});

els.deletePlaylist.addEventListener("click", async () => {
  showError("");
  const id = els.playlistSelect.value;
  if (!id) {
    showError("Keine Playlist ausgewählt.");
    return;
  }
  try {
    await api.deletePlaylist(id);
    await fillPlaylists("");
  } catch (err) {
    showError(err.message);
  }
});

api.subscribe(() => {
  reload();
});

loadSettings();
installNumberDrag();
fillOptions();
fillPlaylists();
reload();

if ("serviceWorker" in navigator && !window.Capacitor && !/StageplayWebView/.test(navigator.userAgent) && !["localhost", "127.0.0.1"].includes(location.hostname)) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

const standalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone ||
  Boolean(window.Capacitor) ||
  /StageplayWebView/.test(navigator.userAgent);
if (!standalone && localStorage.getItem("stageplay-hide-install") !== "1") {
  els.installHint.hidden = false;
  els.installHint.classList.add("is-visible");
}
els.installDismiss?.addEventListener("click", () => {
  localStorage.setItem("stageplay-hide-install", "1");
  els.installHint.hidden = true;
  els.installHint.classList.remove("is-visible");
});

function tickTimeline() {
  paintPlayheads();
  requestAnimationFrame(tickTimeline);
}
requestAnimationFrame(tickTimeline);
