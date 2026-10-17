/**
 * Rendering + interaction glue. Every track shown anywhere owns the same row
 * component so behavior is uniform across shelves, search, albums, playlists
 * and the queue.
 */

const PLAY_ICON = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M13 5.75v4.5L5 13V1.5Z"/></svg>`;
const HEART_ICON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M15.92 8.6a4.63 4.63 0 0 1-1.42 3.29l-5.2 4.92a1.9 1.9 0 0 1-2.6 0l-5.2-4.92A4.64 4.64 0 0 1 0 8.6C0 6 2.13 4.04 4.7 4.04c1.4 0 2.63.55 3.3 1.63.67-1.08 1.9-1.63 3.3-1.63 2.57 0 4.62 1.95 4.62 4.56Z"/></svg>`;

export function el(html) {
  const template = document.createElement("template");
  template.innerHTML = html.trim();
  return template.content.firstElementChild;
}

export function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

export function encodePath(filePath) {
  return filePath.split("/").map(encodeURIComponent).join("/");
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function licenseLabel(license) {
  if (!license?.code) return "Unknown license";
  const base = `CC ${license.code.toUpperCase().split("-").join(" ")}`;
  return license.version ? `${base} ${license.version}` : base;
}

export function toast(message) {
  const toastEl = document.getElementById("toast");
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    toastEl.hidden = true;
  }, 3200);
}

/**
 * One row Baton: number, hover-play button, artwork, title/artist, album,
 * like, add-to-playlist, remove (queues), duration.
 */
export function trackRow({ index, track, showRemove = false }) {
  return el(`
    <li class="row" data-col-id="${escapeHtml(track.id)}" data-row-index="${index}" tabindex="0" title="${escapeHtml(track.title)}">
      <span class="cell-num">${index + 1}</span>
      <span class="cell-play btn-circle" tabindex="-1" aria-label="Play">${PLAY_ICON}</span>
      <span class="cell-art">${track.artwork ? `<img src="${escapeHtml(track.artwork)}" alt="" loading="lazy">` : `<div class="art-missing" aria-hidden="true">♪</div>`}</span>
      <span class="cell-title">
        <span class="row-title">${escapeHtml(track.title)}</span>
        <span class="row-artist">${escapeHtml(track.artist || "")}</span>
      </span>
      <span class="cell-album">${escapeHtml(track.album || "")}</span>
      <button class="cell-like icon-btn" title="Like" aria-label="Like" aria-pressed="false">${HEART_ICON}</button>
      <button class="cell-add icon-btn" title="Add to playlist" aria-label="Add to playlist">＋</button>
      <button class="cell-remove icon-btn" title="Remove from queue" aria-label="Remove from queue" ${showRemove ? "" : "hidden"}>✕</button>
      <span class="cell-time">${track.durationMs ? formatTime(track.durationMs / 1000) : ""}</span>
    </li>`);
}

export function shelfCard({ title, subtitle, artwork, onOpen, onPlay }) {
  const card = el(`
    <div class="card" tabindex="0" role="button" aria-label="Open ${escapeHtml(title)}">
      <div class="card-art">${artwork ? `<img src="${escapeHtml(artwork)}" alt="" loading="lazy">` : `<div class="art-missing big" aria-hidden="true">♪</div>`}</div>
      <div class="play" tabindex="-1" aria-label="Play">${PLAY_ICON}</div>
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(subtitle || "")}</p>
    </div>`);
  card.addEventListener("click", (event) => (event.target.closest(".play") ? onPlay?.() : onOpen?.()));
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.target.closest(".play")) onPlay?.();
      else onOpen?.();
    }
  });
  return card;
}
