import crypto from "node:crypto";
import { loadDb, saveDb } from "./store.js";

const KEYLEN = 64;

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, KEYLEN).toString("hex");
}

function publicUser(user) {
  return { id: user.id, username: user.username, createdAt: user.createdAt };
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
  res.json({ user: publicUser(user) });
}