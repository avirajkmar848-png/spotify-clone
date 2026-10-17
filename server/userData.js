/**
 * User-data routes: likes, playlists, and play history.
 *
 * All routes require a signed-in user (the frontend auto-provisions a guest
 * profile on first visit, so the app works with zero clicks).
 */

import crypto from "node:crypto";
import { getDb, scheduleSave } from "./store.js";
import { requireUser } from "./auth.js";

const HISTORY_LIMIT = 100;

/** Tracks are stored verbatim (title, src, artwork, license...) so a playlist
 * remains playable even if the catalog is unavailable later — but we strip
 * any leftover control input on the in-between fields. */
function sanitizeTrack(input) {
  const clean = (label) => (typeof input?.[label] === "string" ? input[label].slice(0, 500) : null);
  if (!clean("src")) return null;
  if (!clean("title")) return null;
  const track = {
    id: String(input.id || "").slice(0, 200) || `data:${clean("src")}`,
    source: String(input.source || "openverse").slice(0, 20),
    title: clean("title"),
    artist: clean("artist"),
    artistUrl: clean("artistUrl"),
    album: clean("album"),
    src: clean("src"),
    artwork: clean("artwork"),
    pageUrl: clean("pageUrl"),
    provider: clean("provider"),
    durationMs: Number.isFinite(Number(input.durationMs)) ? Number(input.durationMs) : null,
  };
  if (input.license && typeof input.license === "object") {
    track.license = {
      code: String(input.license.code || "").slice(0, 40) || null,
      version: String(input.license.version || "").slice(0, 40) || null,
      url: String(input.license.url || "").slice(0, 500) || null,
      attribution: String(input.license.attribution || "").slice(0, 500) || null,
    };
  }
  return track;
}

export function registerUserDataRoutes(app) {
  /* --------------------------------------------------------------- likes */

  app.get("/api/likes", requireUser, (req, res) => {
    const likes = getDb().likes[req.user.id] || {};
    res.json({ tracks: Object.values(likes) });
  });

  app.post("/api/likes", requireUser, (req, res) => {
    const track = sanitizeTrack(req.body?.track);
    if (!track) return res.status(400).json({ error: "Track must include title and src." });

    const likes = getDb().likes;
    if (likes[req.user.id]?.[track.id]) {
      delete likes[req.user.id][track.id];
    } else {
      likes[req.user.id] = { ...(likes[req.user.id] || {}), [track.id]: track };
    }
    scheduleSave();
    res.json({ liked: Boolean(likes[req.user.id]?.[track.id]) });
  });

  /* ----------------------------------------------------------- playlists */

  app.get("/api/playlists", requireUser, (req, res) => {
    const playlists = Object.values(getDb().playlists)
      .filter((pl) => pl.userId === req.user.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    res.json({ playlists });
  });

  app.post("/api/playlists", requireUser, (req, res) => {
    const name = String(req.body?.name || "").trim().slice(0, 100);
    const description = String(req.body?.description || "").trim().slice(0, 300);
    if (!name) return res.status(400).json({ error: "Playlist name is required." });

    const db = getDb();
    const id = crypto.randomUUID();
    db.playlists[id] = {
      id,
      userId: req.user.id,
      name,
      description,
      createdAt: new Date().toISOString(),
      tracks: [],
    };
    scheduleSave();
    res.status(201).json({ playlist: db.playlists[id] });
  });

  app.patch("/api/playlists/:id", requireUser, (req, res) => {
    const playlist = getDb().playlists[req.params.id];
    if (!playlist || playlist.userId !== req.user.id) return res.status(404).json({ error: "Playlist not found." });

    if (req.body?.name !== undefined) {
      const name = String(req.body.name).trim().slice(0, 100);
      if (!name) return res.status(400).json({ error: "Playlist name cannot be empty." });
      playlist.name = name;
    }
    if (req.body?.description !== undefined) {
      playlist.description = String(req.body.description).trim().slice(0, 300);
    }
    scheduleSave();
    res.json({ playlist });
  });

  app.delete("/api/playlists/:id", requireUser, (req, res) => {
    const playlist = getDb().playlists[req.params.id];
    if (!playlist || playlist.userId !== req.user.id) return res.status(404).json({ error: "Playlist not found." });
    delete getDb().playlists[req.params.id];
    scheduleSave();
    res.json({ ok: true });
  });

  app.post("/api/playlists/:id/tracks", requireUser, (req, res) => {
    const playlist = getDb().playlists[req.params.id];
    if (!playlist || playlist.userId !== req.user.id) return res.status(404).json({ error: "Playlist not found." });

    const track = sanitizeTrack(req.body?.track);
    if (!track) return res.status(400).json({ error: "Track must include title and src." });

    if (!playlist.tracks.some((existing) => existing.id === track.id)) playlist.tracks.push(track);
    scheduleSave();
    res.json({ playlist });
  });

  app.delete("/api/playlists/:id/tracks/:index", requireUser, (req, res) => {
    const playlist = getDb().playlists[req.params.id];
    if (!playlist || playlist.userId !== req.user.id) return res.status(404).json({ error: "Playlist not found." });

    const index = Number(req.params.index);
    if (!Number.isInteger(index) || index < 0 || index >= playlist.tracks.length) {
      return res.status(400).json({ error: "Bad track index." });
    }
    playlist.tracks.splice(index, 1);
    scheduleSave();
    res.json({ playlist });
  });

  /* ------------------------------------------------------------- history */

  app.get("/api/history", requireUser, (req, res) => {
    res.json({ tracks: getDb().history[req.user.id] || [] });
  });

  app.post("/api/history", requireUser, (req, res) => {
    const track = sanitizeTrack(req.body?.track);
    if (!track) return res.status(400).json({ error: "Track must include title and src." });

    const db = getDb();
    const previous = db.history[req.user.id] || [];
    // Replace an older copy of the same track so "recently played" stays fresh.
    const deduped = previous.filter((entry) => entry.track.id !== track.id);
    deduped.unshift({ track, playedAt: new Date().toISOString() });
    db.history[req.user.id] = deduped.slice(0, HISTORY_LIMIT);
    scheduleSave();
    res.json({ ok: true });
  });
}
