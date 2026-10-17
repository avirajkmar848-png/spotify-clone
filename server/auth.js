/**
 * Cookie-session auth with scrypt-hashed passwords and an auto-provisioned
 * guest profile, so the app works instantly with no friction while full
 * signup/login remains available. Guest data is per-browser cookie; signing
 * up creates a fresh profile (documented in the README).
 */

import crypto from "node:crypto";
import { getDb, scheduleSave } from "./store.js";

const SESSION_COOKIE = "tempo_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SALT_BYTES = 16;
const SCRYPT_KEYLEN = 64;
const SESSION_BYTES = 32;

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), SCRYPT_KEYLEN).toString("hex");
}

function verifyPassword(password, salt, expectedHash) {
  const actual = Buffer.from(hashPassword(password, salt), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function publicUser(user) {
  return { id: user.id, username: user.username, isGuest: user.isGuest === true, createdAt: user.createdAt };
}

function createSession(res, userId) {
  const token = crypto.randomBytes(SESSION_BYTES).toString("hex");
  const db = getDb();
  db.sessions[token] = { userId, expiresAt: Date.now() + SESSION_TTL_MS };
  scheduleSave();
  // httpOnly keeps the token out of JS; SameSite=Lax blocks most CSRF.
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  );
}

function parseCookie(header, name) {
  for (const part of String(header || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

/** Express middleware: attaches req.user (or null) and expires stale sessions. */
export function sessionMiddleware(req, _res, next) {
  const db = getDb();
  const token = parseCookie(req.headers.cookie, SESSION_COOKIE);
  req.sessionToken = token;
  req.user = null;

  if (token && db.sessions[token]) {
    const session = db.sessions[token];
    if (Date.now() > session.expiresAt || !db.users[session.userId]) {
      delete db.sessions[token];
    } else {
      req.user = publicUser(db.users[session.userId]);
    }
  }
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Not signed in." });
  next();
}

export function findUserIdByUsername(username) {
  const db = getDb();
  const wanted = String(username || "").trim().toLowerCase();
  for (const user of Object.values(db.users)) {
    if (String(user.username).toLowerCase() === wanted) return user.id;
  }
  return null;
}

/** Sign up: creates a fresh user profile and session. */
export function signup(req, res) {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");

  if (username.length < 3 || username.length > 32) {
    return res.status(400).json({ error: "Username must be 3–32 characters." });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  }
  if (findUserIdByUsername(username)) {
    return res.status(409).json({ error: "That username is taken." });
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const salt = crypto.randomBytes(SALT_BYTES).toString("hex");
  db.users[id] = {
    id,
    username,
    passwordHash: hashPassword(password, salt),
    salt,
    isGuest: false,
    createdAt: new Date().toISOString(),
  };
  createSession(res, id);
  res.status(201).json({ user: publicUser(db.users[id]) });
}

export function login(req, res) {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");
  const db = getDb();

  let found = null;
  for (const user of Object.values(db.users)) {
    if (String(user.username).toLowerCase() === username.toLowerCase()) found = user;
  }
  if (!found || !found.passwordHash || !verifyPassword(password, found.salt, found.passwordHash)) {
    return res.status(401).json({ error: "Wrong username or password." });
  }

  createSession(res, found.id);
  res.json({ user: publicUser(found) });
}

/** Guest profile: auto-created so the app needs no click-to-start. */
export function createGuest(req, res) {
  const db = getDb();
  const id = crypto.randomUUID();
  db.users[id] = {
    id,
    username: `guest-${crypto.randomBytes(3).toString("hex")}`,
    isGuest: true,
    createdAt: new Date().toISOString(),
  };
  createSession(res, id);
  res.status(201).json({ user: publicUser(db.users[id]) });
}

export function logout(req, res) {
  const db = getDb();
  if (req.sessionToken) delete db.sessions[req.sessionToken];
  scheduleSave();
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
}

export function me(req, res) {
  res.json({ user: req.user });
}
