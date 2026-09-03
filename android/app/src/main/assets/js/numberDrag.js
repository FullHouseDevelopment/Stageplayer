const SLOP = 10;
const PX_PER_STEP = 12;

function stepOf(input) {
  const n = Number(input.step);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function decimals(step) {
  const text = String(step);
  const exp = /e-(\d+)/i.exec(text);
  if (exp) return Number(exp[1]);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

function bounds(input) {
  const min = input.min === "" ? Number.NEGATIVE_INFINITY : Number(input.min);
  const max = input.max === "" ? Number.POSITIVE_INFINITY : Number(input.max);
  return {
    min: Number.isFinite(min) ? min : Number.NEGATIVE_INFINITY,
    max: Number.isFinite(max) ? max : Number.POSITIVE_INFINITY,
  };
}

function readValue(input) {
  const n = Number(input.value);
  if (Number.isFinite(n)) return n;
  const { min } = bounds(input);
  return Number.isFinite(min) && min !== Number.NEGATIVE_INFINITY ? min : 0;
}

function writeValue(input, raw) {
  const step = stepOf(input);
  const { min, max } = bounds(input);
  let value = raw;
  if (min !== Number.NEGATIVE_INFINITY) {
    value = min + Math.round((raw - min) / step) * step;
  } else {
    value = Math.round(raw / step) * step;
  }
  value = Math.min(max, Math.max(min, value));
  const places = decimals(step);
  const text = places > 0 ? value.toFixed(places) : String(Math.round(value));
  if (input.value === text) return;
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function installNumberDrag() {
  let session = null;

  function inputFrom(event) {
    const el = event.target;
    if (!(el instanceof HTMLInputElement) || el.type !== "number") return null;
    if (el.disabled || el.readOnly) return null;
    return el;
  }

  function end(event, cancelled) {
    if (!session || session.pointerId !== event.pointerId) return;
    const { input, moved } = session;
    try {
      input.releasePointerCapture(session.pointerId);
    } catch {
      /* already released */
    }
    input.classList.remove("is-scrubbing");
    document.body.classList.remove("is-number-scrub");
    session = null;
    if (moved && !cancelled) {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button && event.button !== 0) return;
      const input = inputFrom(event);
      if (!input) return;
      session = {
        input,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        start: readValue(input),
        moved: false,
      };
    },
    true
  );

  document.addEventListener(
    "pointermove",
    (event) => {
      if (!session || session.pointerId !== event.pointerId) return;
      const dx = event.clientX - session.x;
      const dy = event.clientY - session.y;
      if (!session.moved) {
        if (Math.hypot(dx, dy) < SLOP) return;
        if (Math.abs(dx) >= Math.abs(dy)) {
          session = null;
          return;
        }
        session.moved = true;
        try {
          session.input.setPointerCapture(event.pointerId);
        } catch {
          /* capture optional */
        }
        session.input.classList.add("is-scrubbing");
        document.body.classList.add("is-number-scrub");
      }
      event.preventDefault();
      const step = stepOf(session.input) * (event.shiftKey ? 10 : 1);
      const delta = Math.round((session.y - event.clientY) / PX_PER_STEP) * step;
      writeValue(session.input, session.start + delta);
    },
    { capture: true, passive: false }
  );

  document.addEventListener("pointerup", (event) => end(event, false), true);
  document.addEventListener("pointercancel", (event) => end(event, true), true);
}
