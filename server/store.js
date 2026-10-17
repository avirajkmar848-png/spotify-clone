/**
 * Tiny JSON-file persistence layer.
 *
 * Everything the backend stores (users, sessions, likes, playlists, history)
 * lives in data/db.json. Writes are debounced and atomic (tmp file + rename),
 * so a crash mid-write can only lose the last few seconds of mutations, never
 * corrupt the database file.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");

let db = null;
let saveTimer = null;

export function load() {
  if (!fs.existsSync(DB_FILE)) return emptyDb();
  try {
    return fix({ ...emptyDb(), ...JSON.parse(fs.readFileSync(DB_FILE, "utf8")) });
  } catch (error) {
    console.error("[store] db.json unreadable, starting fresh:", error.message);
    return emptyDb();
  }
}

export function getDb() {
  if (!db) {
    db = load();
  }
  return db;
}

export function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 200);
  saveTimer.unref?.();
}

export function saveNow() {
  clearTimeout(saveTimer);
  if (!db) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmp, DB_FILE);
}

export function emptyDb() {
  return { users: {}, sessions: {}, likes: {}, playlists: {}, history: {} };
}

function fix(loaded) {
  // Normalise older/corrupt shapes so every collection is an object/lookup.
  for (const key of Object.keys(emptyDb())) {
    if (!loaded[key] || typeof loaded[key] !== "object") loaded[key] = {};
  }
  return loaded;
}


