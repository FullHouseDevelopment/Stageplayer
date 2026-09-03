const native = () => window.StageplayNative;

function parseStatus(raw, fallbackEnabled) {
  try {
    return JSON.parse(raw);
  } catch {
    return {
      enabled: fallbackEnabled,
      screen: fallbackEnabled,
      tone: fallbackEnabled,
      dnd: false,
      needDndAccess: false,
    };
  }
}

export function createShowMode() {
  let enabled = false;
  let context = null;
  let oscillator = null;
  let wakeLock = null;

  async function startWeb() {
    context = context || new AudioContext();
    await context.resume();
    if (oscillator) return;
    oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 19;
    oscillator.type = "sine";
    gain.gain.value = 0.01;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    try {
      if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request("screen");
    } catch {
      wakeLock = null;
    }
  }

  async function stopWeb() {
    if (oscillator) {
      try {
        oscillator.stop();
      } catch {
        /* already stopped */
      }
      oscillator.disconnect();
      oscillator = null;
    }
    if (wakeLock) {
      try {
        await wakeLock.release();
      } catch {
        /* already released */
      }
      wakeLock = null;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !enabled || native()) return;
    navigator.wakeLock
      ?.request("screen")
      .then((lock) => {
        wakeLock = lock;
      })
      .catch(() => {});
  });

  window.addEventListener("pagehide", () => {
    if (native() || !enabled) return;
    stopWeb();
    enabled = false;
  });

  return {
    async setEnabled(on) {
      const bridge = native();
      if (bridge) {
        const status = parseStatus(bridge.setShowMode(on), on);
        enabled = Boolean(status.enabled);
        return status;
      }
      enabled = Boolean(on);
      if (enabled) await startWeb();
      else await stopWeb();
      return {
        enabled,
        screen: enabled && Boolean(wakeLock || oscillator),
        tone: enabled && Boolean(oscillator),
        dnd: false,
        needDndAccess: false,
        webFallback: true,
      };
    },
    isEnabled() {
      return enabled;
    },
    refresh() {
      const bridge = native();
      if (!bridge) {
        return {
          enabled,
          screen: enabled,
          tone: enabled,
          dnd: false,
          needDndAccess: false,
          webFallback: true,
        };
      }
      const status = parseStatus(bridge.getShowMode(), enabled);
      enabled = Boolean(status.enabled);
      return status;
    },
  };
}
