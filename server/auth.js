import crypto from "node:crypto";
import { loadDb, saveDb } from "./store.js";

const KEYLEN = 64;
const SESSION_COOKIE = "sid";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, KEYLEN).toString("hex");
}

function publicUser(user) {
  return { id: user.id, username: user.username, createdAt: user.createdAt };
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key) cookies[key] = rest.join("=");
  }
  return cookies;
}

function createSession(db, res, userId) {
  const token = crypto.randomBytes(32).toString("hex"); // 256-bit, unguessable
  db.sessions[token] = { userId, expiresAt: Date.now() + SESSION_TTL_MS };
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  );
  return token;
}

/** Runs on every request: loads req.user / req.sessionToken from the cookie. */
export function sessionMiddleware(req, _res, next) {
  req.user = null;
  req.sessionToken = null;

  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return next();

  const db = loadDb();
  const session = db.sessions?.[token];

  // Reject unknown, expired, or orphaned (deleted user) sessions.
  if (!session || Date.now() > session.expiresAt || !db.users[session.userId]) {
    if (session) {
      delete db.sessions[token];
      saveDb(db);
    }
    return next();
  }

  req.sessionToken = token;
  req.user = publicUser(db.users[session.userId]);
  next();
}

/** Route guard for protected endpoints (likes, playlists, history...). */
export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Not signed in." });
  next();
}

export function signup(req, res) {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");

  if (username.length < 3 || username.length > 32) {
    return res.status(400).json({ error: "Username must be 3–32 characters." });
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(username)) {
    return res.status(400).json({ error: "Username may only contain letters, numbers, _ . -" });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters." });
  }

  const db = loadDb();
  const taken = Object.values(db.users).some(
    (u) => u.username.toLowerCase() === username.toLowerCase()
  );
  if (taken) return res.status(409).json({ error: "That username is taken." });

  const id = crypto.randomUUID();
  const salt = crypto.randomBytes(16).toString("hex");

  db.users[id] = {
    id,
    username,
    salt,
    passwordHash: hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
  createSession(db, res, id);
  saveDb(db);

  res.status(201).json({ user: publicUser(db.users[id]) });
}

export function login(req, res) {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");

  const db = loadDb();
  const user = Object.values(db.users).find(
    (u) => u.username.toLowerCase() === username.toLowerCase()
  );

  let valid = false;
  if (user) {
    const actual = Buffer.from(hashPassword(password, user.salt), "hex");
    const expected = Buffer.from(user.passwordHash, "hex");
    valid = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }

  if (!valid) {
    return res.status(401).json({ error: "Wrong username or password." });
  }

  createSession(db, res, user.id);
  saveDb(db);
  res.json({ user: publicUser(user) });
}

export function me(req, res) {
  res.json({ user: req.user }); // null when not logged in — not an error
}

export function logout(req, res) {
  if (req.sessionToken) {
    const db = loadDb();
    delete db.sessions[req.sessionToken]; // server-side invalidation
    saveDb(db);
  }
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
}