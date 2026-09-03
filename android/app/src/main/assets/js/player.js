export function createPlayer() {
  const audio = new Audio();
  audio.preload = "auto";
  const CLICK_FADE_MS = 80;

  let objectUrl = null;
  let activeId = null;
  let lastPlayedId = null;
  let range = { start: 0, end: null, loop: false, loopMax: 0, fadeIn: 0, fadeOut: 0 };
  let finishing = false;
  let trackVolume = 1;
  let envelope = 1;
  let fading = null;
  let fadeFrom = 1;
  let fadeTo = 1;
  let fadeStart = 0;
  let fadeMs = 0;
  let fadeRaf = 0;
  let fadeDone = null;
  let fadeGen = 0;
  let wantPlay = false;
  let armedId = null;
  const METER_FLOOR = -60;
  let audioCtx = null;
  let analyser = null;
  let meterBuf = null;
  let graphFailed = false;
  let meterDb = METER_FLOOR;
  let holdDb = METER_FLOOR;
  let holdUntil = 0;
  let lastMeterAt = 0;

  const state = {
    onEnded: null,
    onChange: null,
  };

  function notify() {
    state.onChange?.();
  }

  function revoke() {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  }

  function bounds() {
    const duration = Number.isFinite(audio.duration) ? audio.duration : Infinity;
    const start = Math.max(0, Number(range.start) || 0);
    const rawEnd = range.end == null || range.end === "" ? duration : Number(range.end);
    const end = Math.min(Number.isFinite(rawEnd) ? rawEnd : duration, duration);
    return {
      start,
      end: Math.max(start + 0.1, end),
      loop: Boolean(range.loop),
    };
  }

  function applyRange(track) {
    range = {
      start: track.start ?? 0,
      end: track.end ?? null,
      loop: Boolean(track.loop),
      loopMax: Math.max(0, Math.min(99, Math.round(Number(track.loopMax) || 0))),
      fadeIn: Math.max(0, Number(track.fadeIn) || 0),
      fadeOut: Math.max(0, Number(track.fadeOut) || 0),
    };
    trackVolume = Math.min(1, Math.max(0, Number(track.volume) || 0));
  }

  let playsDone = 0;

  function applyOutput() {
    audio.volume = Math.min(1, Math.max(0, trackVolume * envelope));
  }

  function fadeTime(seconds) {
    return Math.max(CLICK_FADE_MS, (Number(seconds) || 0) * 1000);
  }

  function clickOutSec() {
    return Math.max(range.fadeOut || 0, CLICK_FADE_MS / 1000);
  }

  function stopFade() {
    fading = null;
    if (fadeRaf) cancelAnimationFrame(fadeRaf);
    fadeRaf = 0;
    const done = fadeDone;
    fadeDone = null;
    done?.();
  }

  function tickFade() {
    if (!fading) return;
    const t = Math.min(1, (performance.now() - fadeStart) / fadeMs);
    envelope = fadeFrom + (fadeTo - fadeFrom) * t;
    applyOutput();
    if (t >= 1) {
      const kind = fading;
      fading = null;
      fadeRaf = 0;
      const done = fadeDone;
      fadeDone = null;
      if (kind === "out") finishRange();
      done?.();
      return;
    }
    fadeRaf = requestAnimationFrame(tickFade);
  }

  function startFade(to, ms, kind) {
    return new Promise((resolve) => {
      stopFade();
      fadeFrom = envelope;
      fadeTo = to;
      fadeMs = Math.max(CLICK_FADE_MS, ms);
      fadeStart = performance.now();
      fading = kind;
      if (Math.abs(fadeFrom - fadeTo) < 0.02) {
        envelope = fadeTo;
        applyOutput();
        fading = null;
        resolve();
        return;
      }
      fadeDone = resolve;
      fadeRaf = requestAnimationFrame(tickFade);
    });
  }

  function seekToStart() {
    audio.currentTime = bounds().start;
  }

  function loopAgain() {
    if (!range.loop) return false;
    if (range.loopMax && playsDone + 1 >= range.loopMax) return false;
    return true;
  }

  function wrapLoop() {
    if (!wantPlay || !range.loop) return;
    playsDone += 1;
    seekToStart();
    envelope = 0;
    applyOutput();
    audio.play().catch(() => {
      if (wantPlay) finishRange();
    });
    startFade(1, fadeTime(range.fadeIn), "in");
  }

  function clampPlayhead(time) {
    const { start, end } = bounds();
    const value = Number(time);
    const t = Number.isFinite(value) ? value : start;
    return Math.min(Math.max(start, t), Math.max(start, end - 0.05));
  }

  function halt(resetTime) {
    finishing = true;
    wantPlay = false;
    armedId = null;
    fadeGen += 1;
    stopFade();
    envelope = 1;
    audio.pause();
    if (resetTime) audio.currentTime = 0;
    activeId = null;
    playsDone = 0;
    finishing = false;
    applyOutput();
    notify();
  }

  function isCurrent(gen) {
    return wantPlay && gen === fadeGen;
  }

  function finishRange() {
    if (finishing) return;
    halt(false);
    state.onEnded?.();
  }

  function waitEvent(name) {
    return new Promise((resolve, reject) => {
      const onOk = () => {
        audio.removeEventListener("error", onErr);
        resolve();
      };
      const onErr = () => {
        audio.removeEventListener(name, onOk);
        reject(new Error("Audiodatei konnte nicht geladen werden."));
      };
      audio.addEventListener(name, onOk, { once: true });
      audio.addEventListener("error", onErr, { once: true });
    });
  }

  async function ensureMeter() {
    if (graphFailed) return;
    try {
      if (!audioCtx) {
        audioCtx = new AudioContext();
        const source = audioCtx.createMediaElementSource(audio);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0;
        meterBuf = new Float32Array(analyser.fftSize);
        source.connect(analyser);
        analyser.connect(audioCtx.destination);
      }
      if (audioCtx.state === "suspended") await audioCtx.resume();
    } catch {
      graphFailed = true;
    }
  }

  function samplePeakDb() {
    if (!analyser || !activeId || audio.paused) return METER_FLOOR;
    analyser.getFloatTimeDomainData(meterBuf);
    let peak = 0;
    for (let i = 0; i < meterBuf.length; i += 1) {
      const value = Math.abs(meterBuf[i]);
      if (value > peak) peak = value;
    }
    if (peak <= 1e-8) return METER_FLOOR;
    return Math.max(METER_FLOOR, Math.min(0, 20 * Math.log10(peak)));
  }

  audio.addEventListener("timeupdate", () => {
    if (!wantPlay || !activeId || finishing) return;
    const { start, end } = bounds();
    if (audio.currentTime < start) {
      audio.currentTime = start;
      return;
    }
    const looping = loopAgain();
    const outSec = clickOutSec();
    if (!looping && fading !== "out" && audio.currentTime >= end - outSec) {
      startFade(0, Math.max(CLICK_FADE_MS, (end - audio.currentTime) * 1000), "out");
      return;
    }
    if (audio.currentTime >= end - 0.04) {
      if (looping) {
        wrapLoop();
        return;
      }
      if (fading === "out") return;
      finishRange();
    }
  });

  audio.addEventListener("ended", () => {
    if (finishing) return;
    if (loopAgain()) {
      wrapLoop();
      return;
    }
    halt(false);
    state.onEnded?.();
  });

  audio.addEventListener("error", () => {
    activeId = null;
    notify();
  });

  return {
    set onEnded(fn) {
      state.onEnded = fn;
    },
    set onChange(fn) {
      state.onChange = fn;
    },

    arm(id) {
      wantPlay = true;
      armedId = id;
      fadeGen += 1;
      return fadeGen;
    },

    still(gen) {
      return isCurrent(gen);
    },

    async play(track, blob, atTime, gen) {
      if (gen == null) {
        wantPlay = true;
        armedId = track.id;
        gen = ++fadeGen;
      }
      if (!isCurrent(gen)) return;
      applyRange(track);
      await ensureMeter();
      if (!isCurrent(gen)) {
        audio.pause();
        return;
      }
      const same = activeId === track.id && objectUrl;
      if (same) {
        const wasPaused = audio.paused;
        if (atTime != null || !wasPaused) playsDone = 0;
        if (atTime != null) audio.currentTime = clampPlayhead(atTime);
        else if (!wasPaused) seekToStart();
        else {
          const { start, end } = bounds();
          if (audio.currentTime < start || audio.currentTime >= end) seekToStart();
        }
        try {
          if (audio.paused) await audio.play();
          if (!isCurrent(gen)) {
            audio.pause();
            return;
          }
          if (envelope > 0.05) envelope = Math.min(envelope, 0.02);
          else envelope = 0;
          applyOutput();
          startFade(1, fadeTime(range.fadeIn), "in");
          notify();
        } catch (err) {
          if (!isCurrent(gen)) return;
          notify();
          throw err;
        }
        return;
      }
      stopFade();
      revoke();
      objectUrl = URL.createObjectURL(blob);
      audio.src = objectUrl;
      envelope = 0;
      applyOutput();
      activeId = track.id;
      lastPlayedId = track.id;
      playsDone = 0;
      notify();
      try {
        if (audio.readyState < 1) await waitEvent("loadedmetadata");
        if (!isCurrent(gen)) {
          audio.pause();
          return;
        }
        audio.currentTime = atTime != null ? clampPlayhead(atTime) : bounds().start;
        await audio.play();
        if (!isCurrent(gen)) {
          audio.pause();
          return;
        }
        startFade(1, fadeTime(range.fadeIn), "in");
        notify();
      } catch (err) {
        if (!isCurrent(gen)) {
          audio.pause();
          return;
        }
        activeId = null;
        notify();
        throw err;
      }
    },

    pause(id) {
      if (id && activeId !== id && armedId !== id) return;
      wantPlay = false;
      armedId = null;
      fadeGen += 1;
      stopFade();
      envelope = 1;
      audio.pause();
      applyOutput();
      notify();
    },

    async stop() {
      wantPlay = false;
      if (!activeId) {
        halt(true);
        return;
      }
      if (audio.paused) {
        halt(true);
        return;
      }
      const gen = ++fadeGen;
      await startFade(0, fadeTime(range.fadeOut), "stop");
      if (gen !== fadeGen) return;
      halt(true);
    },

    setVolume(volume) {
      trackVolume = volume;
      applyOutput();
    },

    updateActive(track) {
      if (activeId !== track.id) return;
      applyRange(track);
      applyOutput();
      const { start, end } = bounds();
      if (audio.currentTime < start || audio.currentTime >= end) seekToStart();
    },

    seek(time) {
      if (!activeId || !objectUrl) return;
      audio.currentTime = clampPlayhead(time);
    },

    position() {
      return {
        currentId: activeId,
        currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
        duration: Number.isFinite(audio.duration) ? audio.duration : 0,
      };
    },

    status() {
      const paused = Boolean(activeId && audio.paused);
      return {
        currentId: activeId,
        playingId: activeId && !paused ? activeId : null,
        pausedId: paused ? activeId : null,
        lastPlayedId,
        paused,
      };
    },

    loopProgress() {
      return {
        id: activeId,
        current: playsDone + 1,
        max: range.loopMax,
        loop: Boolean(range.loop),
      };
    },

    level() {
      const now = performance.now();
      const dt = lastMeterAt ? Math.min(0.05, (now - lastMeterAt) / 1000) : 0.016;
      lastMeterAt = now;
      const instant = samplePeakDb();
      if (instant >= meterDb) meterDb = instant;
      else meterDb = Math.max(METER_FLOOR, meterDb - 36 * dt);
      if (instant >= holdDb - 0.15) {
        holdDb = instant;
        holdUntil = now + 1200;
      } else if (now > holdUntil) {
        holdDb = Math.max(meterDb, holdDb - 24 * dt);
      }
      const playing = Boolean(activeId && !audio.paused);
      return {
        id: activeId,
        playing,
        peakDb: meterDb,
        holdDb,
      };
    },
  };
}
