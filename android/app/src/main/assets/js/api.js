/**
 * Stageplay API contract.
 * HTML test uses a local adapter. Later replace `createLocalApi` with HTTP.
 *
 * GET    /playlist
 * POST   /playlist/items          { files: File[] }
 * POST   /playlist/items/:id/file { file: File }  keep cue times; clamp out to new duration
 * PATCH  /playlist/items/:id      { cue?, volume?, autoNext?, start?, end?, loop?, loopMax? }
 * POST   /playlist/reorder        { id, toIndex }
 * DELETE /playlist/items/:id
 * GET    /playlists
 * POST   /playlists               { name }
 * POST   /playlists/:id/load
 * DELETE /playlists/:id
 * POST   /playback/play           { id, atTime? }
 * POST   /playback/seek           { id, time }
 * POST   /playback/pause          { id }
 * POST   /playback/stop           { id? }
 * GET    /playback/status
 */

const DB_NAME = "stageplay";
const DB_VERSION = 2;
const STORE = "tracks";
const PLAYLISTS = "playlists";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(PLAYLISTS)) {
        db.createObjectStore(PLAYLISTS, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function requestOf(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function newId() {
  return crypto.randomUUID();
}

function readDuration(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const probe = new Audio();
    const done = (value) => {
      probe.removeAttribute("src");
      probe.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      done(Number.isFinite(probe.duration) ? probe.duration : 0);
    };
    probe.onerror = () => done(0);
    probe.src = url;
  });
}

function publicTrack(row) {
  return {
    id: row.id,
    order: row.order,
    filename: row.filename,
    mime: row.mime,
    cue: row.cue ?? "",
    title: row.title ?? "",
    volume: row.volume ?? 1,
    autoNext: Boolean(row.autoNext),
    start: Number(row.start) || 0,
    end: row.end == null ? null : Number(row.end),
    loop: Boolean(row.loop),
    loopMax: Math.max(0, Math.min(99, Math.round(Number(row.loopMax) || 0))),
    fadeIn: Math.max(0, Number(row.fadeIn) || 0),
    fadeOut: Math.max(0, Number(row.fadeOut) || 0),
    duration: Number(row.duration) || 0,
  };
}

function roundTime(value) {
  return Math.round(Number(value) * 10) / 10;
}

function clampRange(row) {
  const duration = Number(row.duration) || 0;
  let start = Math.max(0, roundTime(row.start || 0));
  let end = row.end == null || row.end === "" ? null : roundTime(row.end);
  if (duration && start > duration) start = 0;
  if (end != null && duration && end > duration) end = duration;
  if (end != null && end <= start) end = duration ? duration : start + 0.1;
  row.start = start;
  row.end = end;
}

function titleFromFilename(name) {
  const base = String(name || "").replace(/^.*[\\/]/, "");
  const stem = base.replace(/\.(mp3|wav|flac|ogg)$/i, "").trim();
  return stem || base;
}

function audioFiles(files) {
  const allowed = /\.(mp3|wav|flac|ogg)$/i;
  return [...files].filter((file) => allowed.test(file.name));
}

export function createLocalApi(player) {
  const listeners = new Set();

  function emit() {
    const snapshot = player.status();
    listeners.forEach((fn) => fn(snapshot));
  }

  player.onEnded = async () => {
    const status = player.status();
    const currentId = status.lastPlayedId;
    const items = await api.getPlaylist();
    const current = items.find((item) => item.id === currentId);
    if (!current?.autoNext) {
      emit();
      return;
    }
    const next = items.find((item) => item.order > current.order);
    if (next) {
      await api.play(next.id);
      return;
    }
    emit();
  };

  player.onChange = emit;

  const api = {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    async getPlaylist() {
      const db = await openDb();
      const rows = await requestOf(db.transaction(STORE, "readonly").objectStore(STORE).getAll());
      return (rows || []).sort((a, b) => a.order - b.order).map(publicTrack);
    },

    async addItems(files) {
      const valid = audioFiles(files);
      if (!valid.length) {
        throw new Error("Nur mp3, wav, flac oder ogg.");
      }
      const existing = await api.getPlaylist();
      let order = existing.length ? Math.max(...existing.map((t) => t.order)) + 1 : 0;
      const prepared = [];
      for (const file of valid) {
        const duration = await readDuration(file);
        prepared.push({
          id: newId(),
          order: order++,
          filename: file.name,
          mime: file.type || "audio/mpeg",
          cue: "",
          title: titleFromFilename(file.name),
          volume: 1,
          autoNext: false,
          start: 0,
          end: null,
          loop: false,
          loopMax: 0,
          fadeIn: 0,
          fadeOut: 0,
          duration,
          blob: file,
        });
      }
      const db = await openDb();
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      prepared.forEach((row) => store.put(row));
      await txDone(tx);
      emit();
      return api.getPlaylist();
    },

    async replaceAudio(id, file) {
      const valid = audioFiles([file].filter(Boolean));
      if (!valid.length) {
        throw new Error("Nur mp3, wav, flac oder ogg.");
      }
      const next = valid[0];
      if (player.status().currentId === id) player.stop();
      const duration = await readDuration(next);
      const db = await openDb();
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const row = await requestOf(store.get(id));
      if (!row) throw new Error("Track nicht gefunden.");
      const previousName = titleFromFilename(row.filename);
      row.filename = next.name;
      row.mime = next.type || "audio/mpeg";
      row.blob = next;
      row.duration = duration;
      if (!String(row.title || "").trim() || String(row.title).trim() === previousName) {
        row.title = titleFromFilename(next.name);
      }
      clampRange(row);
      store.put(row);
      await txDone(tx);
      emit();
      return publicTrack(row);
    },

    async updateItem(id, patch) {
      const db = await openDb();
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const row = await requestOf(store.get(id));
      if (!row) throw new Error("Track nicht gefunden.");
      if ("cue" in patch) row.cue = String(patch.cue);
      if ("title" in patch) row.title = String(patch.title);
      if ("volume" in patch) row.volume = Math.min(1, Math.max(0, Number(patch.volume)));
      if ("autoNext" in patch) row.autoNext = Boolean(patch.autoNext);
      if ("loop" in patch) row.loop = Boolean(patch.loop);
      if ("loopMax" in patch) row.loopMax = Math.max(0, Math.min(99, Math.round(Number(patch.loopMax) || 0)));
      if ("fadeIn" in patch) row.fadeIn = Math.max(0, Number(patch.fadeIn) || 0);
      if ("fadeOut" in patch) row.fadeOut = Math.max(0, Number(patch.fadeOut) || 0);
      if ("duration" in patch) row.duration = Math.max(0, Number(patch.duration) || 0);
      if ("start" in patch) row.start = patch.start;
      if ("end" in patch) row.end = patch.end === "" || patch.end == null ? null : patch.end;
      clampRange(row);
      store.put(row);
      await txDone(tx);
      const view = publicTrack(row);
      if (player.status().currentId === id) player.updateActive(view);
      emit();
      return view;
    },

    async removeItem(id) {
      if (player.status().currentId === id) player.stop();
      const db = await openDb();
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      await txDone(tx);
      emit();
    },

    async moveItem(id, toIndex) {
      const db = await openDb();
      const rows = (await requestOf(db.transaction(STORE, "readonly").objectStore(STORE).getAll()) || []).sort(
        (a, b) => a.order - b.order
      );
      const from = rows.findIndex((row) => row.id === id);
      if (from < 0) throw new Error("Track nicht gefunden.");
      const target = Math.max(0, Math.min(rows.length - 1, Number(toIndex)));
      if (from === target) return api.getPlaylist();
      const [row] = rows.splice(from, 1);
      rows.splice(target, 0, row);
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      rows.forEach((item, index) => {
        item.order = index;
        store.put(item);
      });
      await txDone(tx);
      emit();
      return rows.map(publicTrack);
    },

    async getBlob(id) {
      const db = await openDb();
      const row = await requestOf(db.transaction(STORE, "readonly").objectStore(STORE).get(id));
      return row?.blob || null;
    },

    async listPlaylists() {
      const db = await openDb();
      const rows = await requestOf(db.transaction(PLAYLISTS, "readonly").objectStore(PLAYLISTS).getAll());
      return (rows || [])
        .map((row) => ({
          id: row.id,
          name: row.name,
          savedAt: row.savedAt,
          trackCount: row.tracks?.length || 0,
        }))
        .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
    },

    async savePlaylist(name) {
      const trimmed = String(name || "").trim();
      if (!trimmed) throw new Error("Playlist-Name fehlt.");
      const db = await openDb();
      const current = await requestOf(db.transaction(STORE, "readonly").objectStore(STORE).getAll());
      const existing = await requestOf(db.transaction(PLAYLISTS, "readonly").objectStore(PLAYLISTS).getAll());
      const match = (existing || []).find((row) => row.name.toLowerCase() === trimmed.toLowerCase());
      const record = {
        id: match?.id || newId(),
        name: trimmed,
        savedAt: new Date().toISOString(),
        tracks: (current || []).map((row) => ({ ...row })),
      };
      const tx = db.transaction(PLAYLISTS, "readwrite");
      tx.objectStore(PLAYLISTS).put(record);
      await txDone(tx);
      return { id: record.id, name: record.name, savedAt: record.savedAt, trackCount: record.tracks.length };
    },

    async loadPlaylist(id) {
      player.stop();
      const db = await openDb();
      const saved = await requestOf(db.transaction(PLAYLISTS, "readonly").objectStore(PLAYLISTS).get(id));
      if (!saved) throw new Error("Playlist nicht gefunden.");
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const current = await requestOf(store.getAll());
      (current || []).forEach((row) => store.delete(row.id));
      (saved.tracks || []).forEach((row, index) => {
        store.put({
          ...row,
          id: newId(),
          order: index,
        });
      });
      await txDone(tx);
      emit();
      return { name: saved.name, tracks: await api.getPlaylist() };
    },

    async deletePlaylist(id) {
      const db = await openDb();
      const tx = db.transaction(PLAYLISTS, "readwrite");
      tx.objectStore(PLAYLISTS).delete(id);
      await txDone(tx);
    },

    async play(id, atTime) {
      const gen = player.arm(id);
      const items = await api.getPlaylist();
      const track = items.find((item) => item.id === id);
      if (!track) throw new Error("Track nicht gefunden.");
      const blob = await api.getBlob(id);
      if (!player.still(gen)) return player.status();
      if (!blob) throw new Error("Audiodatei fehlt.");
      await player.play(track, blob, atTime, gen);
      if (!player.still(gen)) return player.status();
      const duration = player.position().duration;
      if (duration && !track.duration) {
        await api.updateItem(id, { duration });
      }
      emit();
      return player.status();
    },

    async seek(id, time) {
      if (player.status().currentId === id) {
        player.seek(time);
        return player.status();
      }
      return api.play(id, time);
    },

    liveVolume(id, volume) {
      if (player.status().currentId === id) player.setVolume(volume);
    },

    pause(id) {
      player.pause(id);
      emit();
      return player.status();
    },

    stop(id) {
      if (id && player.status().currentId !== id) return player.status();
      player.stop();
      emit();
      return player.status();
    },

    status() {
      return player.status();
    },
  };

  return api;
}
