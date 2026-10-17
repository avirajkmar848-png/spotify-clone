/**
 * Tempo — server entry point.
 *
 * Express app that:
 *   1. serves the static frontend (index.html, js/, style.css, Images/, songs/),
 *   2. serves the JSON API on /api:
 *        /api/home        curated shelves of CC-licensed tracks (Openverse)
 *        /api/search?q=   search the CC catalog (Openverse)
 *        /api/library     local albums from songs/ via songs.json
 *        /api/auth/*      guest signup / signup / login / logout / me
 *        /api/likes       toggle + list your liked tracks
 *        /api/playlists   CRUD for your playlists
 *        /api/history     recently played
 *
 * Run:  node server.js   (PORT env var optional, default 3000)
 */

import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getDb, saveNow } from "./server/store.js";
import { sessionMiddleware, signup, login, createGuest, logout, me } from "./server/auth.js";
import { getShelves, searchTracks } from "./server/openverse.js";
import { getLibrary } from "./server/library.js";
import { registerUserDataRoutes } from "./server/userData.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));
app.use(sessionMiddleware);

/* ------------------------------------------------------------------- API */

app.get("/api/health", (_req, res) => {
  const db = getDb();
  res.json({
    ok: true,
    users: Object.keys(db.users).length,
    playlists: Object.keys(db.playlists).length,
    uptimeSec: Math.round(process.uptime()),
  });
});

app.get("/api/home", async (_req, res) => {
  res.set("Cache-Control", "public, max-age=120");
  res.json(await getShelves());
});

app.get("/api/search", async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) return res.status(400).json({ error: "Missing ?q= search term." });
  try {
    const result = await searchTracks(q, { limit: req.query.limit });
    res.json(result);
  } catch (error) {
    console.error("[api] search failed:", error.message);
    res.status(502).json({ error: "Catalog is unreachable right now. Please try again." });
  }
});

app.get("/api/library", async (_req, res) => {
  res.json(await getLibrary());
});

app.post("/api/auth/guest", createGuest);
app.post("/api/auth/signup", signup);
app.post("/api/auth/login", login);
app.post("/api/auth/logout", logout);
app.get("/api/auth/me", me);

registerUserDataRoutes(app);

app.use("/api", (_req, res) => res.status(404).json({ error: "Unknown API route." }));

// Safety net: a thrown error anywhere above becomes JSON, not an HTML crash page.
app.use("/api", (error, _req, res, _next) => {
  console.error("[api] unhandled error:", error);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

/* ---------------------------------------------------------------- static */

const staticOptions = {
  setHeaders(res, filePath) {
    if (filePath.endsWith("songs.json")) res.setHeader("Cache-Control", "no-cache");
    else if (filePath.includes(`${path.sep}Images${path.sep}`) || filePath.includes(`${path.sep}js${path.sep}`)) {
      res.setHeader("Cache-Control", "public, max-age=86400");
    }
  },
};

app.use(express.static(ROOT, staticOptions));
app.use((_req, res) => res.sendFile(path.join(ROOT, "index.html")));

/* ------------------------------------------------------------ process */

process.on("SIGINT", () => {
  saveNow();
  process.exit(0);
});
process.on("SIGTERM", () => {
  saveNow();
  process.exit(0);
});

app.listen(PORT, () => {
  console.log(`Tempo running at http://localhost:${PORT}`);
});
