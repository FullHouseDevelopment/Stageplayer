const TARGET_RATE = 11025;
const PEAK_BUCKETS = 800;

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
  const ratio = Math.pow(10, riseDb / 20);
  const times = [];
  let lastHit = -2;
  for (let i = 1; i < frames - 1; i += 1) {
    if (i - lastHit < 2) continue;
    const v = novelty[i];
    if (novelty[i - 1] > v || novelty[i + 1] > v) continue;
    if (i > 2 && novelty[i - 2] > v) continue;
    if (i < frames - 2 && novelty[i + 2] > v) continue;
    const bed = meanRange(novelty, i - 5, i + 5);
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

self.onmessage = async (event) => {
  const { jobId, bytes, riseDb } = event.data || {};
  try {
    const ctx = new OfflineAudioContext(1, 128, 22050);
    const buffer = await ctx.decodeAudioData(bytes);
    const { samples, sampleRate } = downsample(buffer.getChannelData(0), buffer.sampleRate, TARGET_RATE);
    self.postMessage({
      jobId,
      ok: true,
      duration: buffer.duration,
      peaks: peaksFrom(samples, PEAK_BUCKETS),
      transients: transientsFrom(samples, sampleRate, riseDb),
    });
  } catch (err) {
    self.postMessage({ jobId, ok: false, error: String(err && err.message ? err.message : err) });
  }
};
