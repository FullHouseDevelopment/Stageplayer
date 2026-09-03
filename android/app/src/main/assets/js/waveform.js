import { getSettings } from "./settings.js";

const cache = new Map();
const TARGET_RATE = 11025;
const PEAK_BUCKETS = 800;
let worker = null;
let workerFailed = false;
let jobSeq = 0;
const jobs = new Map();

function takeChannel(buffer) {
  return buffer.getChannelData(0);
}

function downsample(samples, sampleRate, targetRate) {
  if (sampleRate <= targetRate * 1.15) return { samples, sampleRate };
  const ratio = sampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    out[i] = samples[Math.min(samples.length - 1, Math.round(i * ratio))];
  }
  return { samples: out, sampleRate: targetRate };
}

function peaksFrom(samples, buckets) {
  const peaks = new Float32Array(buckets);
  const block = Math.max(1, Math.floor(samples.length / buckets));
  for (let i = 0; i < buckets; i += 1) {
    const start = i * block;
    const end = Math.min(samples.length, start + block);
    let peak = 0;
    for (let s = start; s < end; s += 1) {
      const v = Math.abs(samples[s]);
      if (v > peak) peak = v;
    }
    peaks[i] = peak;
  }
  return peaks;
}

function meanRange(values, from, to) {
  let sum = 0;
  let n = 0;
  const start = Math.max(0, from);
  const end = Math.min(values.length, to);
  for (let i = start; i < end; i += 1) {
    sum += values[i];
    n += 1;
  }
  return n ? sum / n : 0;
}

function transientsFrom(samples, sampleRate, riseDb) {
  const hop = Math.max(1, Math.round(sampleRate * 0.02));
  const frames = Math.max(2, Math.floor(samples.length / hop));
  const novelty = new Float32Array(frames);
  const energy = new Float32Array(frames);
  let prev = 0;
  for (let f = 0; f < frames; f += 1) {
    const a = f * hop;
    const b = Math.min(samples.length, a + hop);
    let hf = 0;
    let e = 0;
    let last = samples[a] || 0;
    for (let s = a; s < b; s += 1) {
      const v = samples[s];
      const d = v - last;
      hf += d * d;
      e += v * v;
      last = v;
    }
    const log = Math.log1p(hf * 80);
    novelty[f] = f ? Math.max(0, log - prev) : 0;
    prev = log;
    energy[f] = e / Math.max(1, b - a);
  }
  const preMax = 2;
  const postMax = 2;
  const preAvg = 5;
  const postAvg = 4;
  const minGap = 2;
  const ratio = Math.pow(10, riseDb / 20);
  const times = [];
  let lastHit = -minGap;
  for (let i = 1; i < frames - 1; i += 1) {
    if (i - lastHit < minGap) continue;
    const v = novelty[i];
    let peak = true;
    for (let k = i - preMax; k <= i + postMax; k += 1) {
      if (k === i || k < 0 || k >= frames) continue;
      if (novelty[k] > v) {
        peak = false;
        break;
      }
    }
    if (!peak) continue;
    const bed = meanRange(novelty, i - preAvg, i + postAvg + 1);
    if (v + 1e-8 < bed * ratio) continue;
    let at = i;
    while (at > 1 && energy[at - 1] <= energy[at]) at -= 1;
    const t = Math.round(((at * hop) / sampleRate) * 100) / 100;
    if (times.length && t - times[times.length - 1] < 0.03) continue;
    times.push(t);
    lastHit = i;
  }
  return times;
}

export function analyzePcm(channel, sampleRate, riseDb) {
  const { samples, sampleRate: rate } = downsample(channel, sampleRate, TARGET_RATE);
  return {
    peaks: peaksFrom(samples, PEAK_BUCKETS),
    transients: transientsFrom(samples, rate, riseDb),
  };
}

function finishResult(id, key, duration, peaks, transients) {
  const result = { key, duration, peaks, transients };
  cache.set(id, result);
  return result;
}

async function analyzeLocal(id, key, bytes, riseDb) {
  const ctx = new OfflineAudioContext(1, 128, 22050);
  const buffer = await ctx.decodeAudioData(bytes);
  const pcm = analyzePcm(takeChannel(buffer), buffer.sampleRate, riseDb);
  return finishResult(id, key, buffer.duration, pcm.peaks, pcm.transients);
}

function ensureWorker() {
  if (workerFailed) return null;
  if (worker) return worker;
  try {
    worker = new Worker("./js/analyzeWorker.js");
    worker.onmessage = (event) => {
      const { jobId, ok, duration, peaks, transients, error } = event.data || {};
      const job = jobs.get(jobId);
      if (!job) return;
      jobs.delete(jobId);
      if (!ok) {
        job.fallback();
        return;
      }
      job.resolve(finishResult(job.id, job.key, duration, peaks, transients));
    };
    worker.onerror = () => {
      workerFailed = true;
      worker = null;
      jobs.forEach((job) => {
        job.fallback();
      });
      jobs.clear();
    };
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

export function getAnalysis(id) {
  return cache.get(id) || null;
}

export function analyzeBlob(id, blob) {
  const riseDb = getSettings().transientRiseDb;
  const key = `${blob.size}:${blob.type || ""}:${blob.name || ""}:${riseDb}:hf1`;
  const hit = cache.get(id);
  if (hit?.key === key) return Promise.resolve(hit);
  return blob.arrayBuffer().then((bytes) => {
    const copy = bytes.slice(0);
    const w = ensureWorker();
    if (!w) return analyzeLocal(id, key, copy, riseDb);
    return new Promise((resolve, reject) => {
      const jobId = (jobSeq += 1);
      const fallback = () => {
        analyzeLocal(id, key, copy.slice(0), riseDb).then(resolve, reject);
      };
      jobs.set(jobId, { id, key, resolve, reject, fallback });
      try {
        w.postMessage({ jobId, bytes: copy, riseDb });
      } catch {
        jobs.delete(jobId);
        workerFailed = true;
        fallback();
      }
    });
  });
}

export function clearAnalysisCache() {
  cache.clear();
}

export function drawWaveform(canvas, peaks, view) {
  if (!canvas || !peaks?.length) return;
  const dpr = window.devicePixelRatio || 1;
  const cssW = Math.max(1, Math.round(canvas.clientWidth));
  const cssH = Math.max(1, Math.round(canvas.clientHeight));
  const width = Math.max(1, Math.round(cssW * dpr));
  const height = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = getComputedStyle(canvas).color || "#8d95a8";
  const mid = height / 2;
  const duration = view?.duration > 0 ? view.duration : 1;
  const v0 = Math.max(0, Math.min(1, (view?.start || 0) / duration));
  const v1 = Math.max(v0 + 1 / peaks.length, Math.min(1, (view?.end ?? duration) / duration));
  const from = v0 * peaks.length;
  const span = Math.max(1, (v1 - v0) * peaks.length);
  const step = span / width;
  for (let x = 0; x < width; x += 1) {
    const idx = Math.min(peaks.length - 1, Math.floor(from + x * step));
    const amp = Math.max(1, peaks[idx] * mid * 0.92);
    ctx.fillRect(x, mid - amp, 1, amp * 2);
  }
}
