import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { signup, login, sessionMiddleware, requireAuth, me, logout } from "./server/auth.js";

// Absolute path of the project folder (server.js lives in it)
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.disable("x-powered-by"); // remove the "X-Powered-By: Express" header
app.use(express.json({ limit: "100kb" }));
app.use(sessionMiddleware);          // ← every request now knows req.user/* ---------- API routes (must come before static/fallbacks) ---------- */

app.get("/api/health", (req, res) => {
  res.json({ ok: true, uptimeSec: Math.round(process.uptime()) });
});

app.post("/api/auth/signup", signup);
app.post("/api/auth/login", login);
app.get("/api/auth/me", me);
app.post("/api/auth/logout", logout);



/* ---------- Static assets ... */
/* ---------- Static assets: ONLY what the browser needs ---------- */

app.use("/Images", express.static(path.join(ROOT, "Images")));
app.use("/songs", express.static(path.join(ROOT, "songs")));

for (const file of ["style.css", "utility.css", "script.js", "favicon.ico", "songs.json"]) {
  app.get(`/${file}`, (req, res) => res.sendFile(path.join(ROOT, file)));
}

app.get("/", (req, res) => res.sendFile(path.join(ROOT, "index.html")));

/* ---------- Start ---------- */

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});