/**
 * App wiring: bootstraps session + catalog, owns view routing
 * (home / search / album / playlist / liked / history), connects the player
 * engine to the DOM, and handles auth, context menus and keyboard shortcuts.
 *
 * Views are rendered into <main>; the shelf container is the home view and
 * everything else renders a shared track table (#track-table).
 */

import { api } from "./api.js";
import { createPlayer } from "./player.js";
import { escapeHtml, formatTime, licenseLabel, shelfCard, toast, trackRow } from "./ui.js";

/* ================================================================ state */

const state = {
  user: null,
  view: "home",
  albums: [],
  playlists: [],
  liked: [],
  searchTracks: [],
  historyTracks: [],
  shelves: [],
};

const player = createPlayer({ onStateChange: renderPlayerState });

main();

async function main() {
  wireControls();
  wireSearch();
  wireAuth();
  wirePlaylistModal();
  wireQueue();
  wireKeyboard();

  await ensureSession();
  await Promise.all([refreshLikes(), refreshPlaylists(), refreshHistory()]);

  bootHomePage();

  // Deep link: /?q=... opens search results directly (shareable).
  const initialQuery = new URLSearchParams(window.location.search).get("q");
  if (initialQuery && initialQuery.trim()) {
    document.getElementById("search-input").value = initialQuery.trim();
    await runSearch();
  }
}

/* ================================================================ boot */

async function ensureSession() {
  try {
    const { user } = await api.me();
    state.user = user || (await api.guest()).user;
  } catch {
    try {
      state.user = (await api.guest()).user;
    } catch {
      state.user = null; // app still works without playlists/likes
    }
  }
  renderUser();
}

async function refreshLikes() {
  try {
    state.liked = (await api.likes()).tracks;
    player.setLikedIds(state.liked);
    document.getElementById("liked-count").textContent = `${state.liked.length} songs`;
  } catch {
    /* signed-out or transient — non-fatal */
  }
}

async function refreshPlaylists() {
  try {
    state.playlists = (await api.playlists()).playlists;
    renderSidebar();
  } catch {
    /* non-fatal */
  }
}

async function refreshHistory() {
  try {
    state.historyTracks = (await api.history()).tracks.map((entry) => entry.track).filter(Boolean);
  } catch {
    /* non-fatal */
  }
}

/* ================================================================ views */

function setTitle(text) {
  document.getElementById("section-title").textContent = text;
}

function removeTrackTable() {
  document.getElementById("track-table")?.remove();
  document.querySelector(".detail-head")?.remove();
}

function showHome() {
  state.view = "home";
  setTitle("Home");
  document.getElementById("view-back").hidden = true;
  document.getElementById("shelves").hidden = false;
  document.querySelectorAll(".nav-links li").forEach((li) => li.classList.toggle("active", li.dataset.view === "home"));
  removeTrackTable();
  renderHomeShelves();
}

async function bootHomePage() {
  showHome();
  try {
    state.shelves = (await api.home()).shelves || [];
    renderHomeShelves();
    document.getElementById("status").hidden = true;
  } catch (error) {
    document.getElementById("status").textContent = "Catalog temporarily unreachable. Try again soon.";
    document.getElementById("status").hidden = false;
    console.error(error);
  }
}

function renderHomeShelves() {
  const container = document.getElementById("shelves");
  const shelves = state.historyTracks.length
    ? [{ id: "recent", title: "Recently played", tracks: state.historyTracks }, ...state.shelves]
    : state.shelves;

  container.innerHTML = "";
  for (const shelf of shelves) {
    if (!shelf.tracks?.length) continue;
    const section = document.createElement("section");
    section.className = "shelf";
    section.innerHTML = `<div class="shelf-head"><h2>${escapeHtml(shelf.title)}</h2></div>`;
    const row = document.createElement("div");
    row.className = "row-scroller";
    for (const track of shelf.tracks) {
      row.appendChild(
        shelfCard({
          title: track.title,
          subtitle: `${track.artist || ""}${track.license ? " · " + licenseLabel(track.license) : ""}`,
          artwork: track.artwork,
          onOpen: () => (player.canEnqueue() ? player.enqueue(track) : player.playQueue(shelf.tracks, shelf.tracks.indexOf(track))),
          onPlay: () => player.playQueue(shelf.tracks, shelf.tracks.indexOf(track)),
        }),
      );
    }
    section.appendChild(row);
    container.appendChild(section);
  }
  if (!shelves.length) {
    container.innerHTML = `<p class="empty">Nothing here yet — try the search.</p>`;
  }
}

function renderTrackListView(title, tracks, { back } = {}) {
  state.view = "list";
  setTitle(title);
  removeTrackTable();
  document.getElementById("shelves").hidden = true;

  const table = document.createElement("ul");
  table.className = "table";
  table.id = "track-table";

  if (!tracks.length) {
    table.innerHTML = `<li class="empty">Nothing here yet.</li>`;
  }
  tracks.forEach((track, index) => {
    const row = trackRow({ index, track, showRemove: false });
    decorateRow(row, { index, track, tracks });
    table.appendChild(row);
  });
  document.getElementById("content").appendChild(table);

  const backBtn = document.getElementById("view-back");
  if (back) {
    backBtn.hidden = false;
    backBtn.onclick = back;
  } else {
    backBtn.hidden = true;
  }
}

function decorateRow(row, { index, track, tracks }) {
  const play = () => player.playQueue(tracks, index);
  row.addEventListener("dblclick", play);
  row.addEventListener("click", (event) => {
    if (event.target.closest(".cell-like")) {
      event.stopPropagation();
      return void toggleLike(track);
    }
    if (event.target.closest(".cell-add")) {
      event.stopPropagation();
      return void openAddToPlaylistMenu(event.target.closest(".cell-add"), track);
    }
    if (event.target.closest(".cell-remove")) {
      event.stopPropagation();
      return void player.removeFromQueue(player.queue.indexOf(track));
    }
    play();
  });
}

/* ================================================================ search */

async function runSearch() {
  const query = document.getElementById("search-input").value.trim();
  if (!query) return showHome();

  const status = document.getElementById("status");
  status.textContent = `Searching for “${query}”…`;
  status.hidden = false;

  try {
    const { tracks } = await api.search(query);
    state.searchTracks = tracks;
    document.querySelectorAll(".nav-links li").forEach((li) => li.classList.remove("active"));
    renderTrackListView(`Results for “${query}”`, tracks, { back: showHome });
    status.textContent = tracks.length
      ? `${tracks.length} CC-licensed results`
      : `Nothing found for “${query}”. Try another search.`;
  } catch (error) {
    status.textContent = error.message;
  }
}

function wireSearch() {
  document.getElementById("search-btn").addEventListener("click", runSearch);
  document.getElementById("search-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter") runSearch();
    if (event.key === "Escape") showHome();
  });
  document.querySelectorAll(".nav-links li").forEach((li) => {
    li.addEventListener("click", () => {
      if (li.dataset.view === "home") showHome();
      else document.getElementById("search-input").focus();
    });
  });
}

/* ================================================================ player */

function renderPlayerState(snapshot, kind = "state") {
  const timeEl = document.getElementById("song-time");
  const durEl = document.getElementById("song-duration");
  const seekbar = document.getElementById("seekbar");
  const fill = document.getElementById("seek-bar-fill");
  const playBtn = document.getElementById("play");

  if (!snapshot.current && kind === "time") return;

  timeEl.textContent = formatTime(snapshot.position);
  durEl.textContent = snapshot.duration ? formatTime(snapshot.duration) : "--:--";
  const progress = snapshot.duration ? Math.min(100, (snapshot.position / snapshot.duration) * 100) : 0;
  fill.style.width = `${progress}%`;
  seekbar.setAttribute("aria-valuenow", String(Math.round(progress)));

  playBtn.classList.toggle("is-playing", snapshot.playing);
  playBtn.querySelector("img").src = snapshot.playing ? "Images/pause.svg" : "Images/play.svg";

  document.getElementById("shuffle").setAttribute("aria-pressed", String(snapshot.shuffle));
  document.getElementById("repeat").setAttribute("aria-pressed", String(snapshot.repeat !== "off"));
  document.getElementById("like-btn").classList.toggle("liked", Boolean(snapshot.liked));

  if (snapshot.current) {
    document.getElementById("song-info").textContent = snapshot.current.title;
    document.getElementById("song-sub").textContent = [snapshot.current.artist, snapshot.current.album].filter(Boolean).join(" · ");

    document.getElementById("playing-art").innerHTML = snapshot.current.artwork
      ? `<img src="${escapeHtml(snapshot.current.artwork)}" alt="">`
      : `<span style="font-size:20px">♪</span>`;

    const licenceEl = document.getElementById("song-license");
    if (snapshot.current.license?.code) {
      licenceEl.hidden = false;
      const link = document.getElementById("song-license-link");
      link.textContent = licenseLabel(snapshot.current.license);
      link.href = snapshot.current.license.url || snapshot.current.pageUrl || "#";
      link.title = snapshot.current.license.attribution || "";
    } else {
      licenceEl.hidden = true;
    }
  }

  if (kind === "queue" || kind === "track") renderQueue();
  if (kind === "likes" || kind === "state") refreshAllLikeButtons();
}

function refreshAllLikeButtons() {
  document.querySelectorAll(".cell-like").forEach((btn) => {
    const row = btn.closest(".row");
    if (row) btn.classList.toggle("liked", player.isLiked(row.dataset.colId));
  });
}

async function toggleLike(track) {
  try {
    const { liked } = await api.toggleLike(track);
    await refreshLikes();
    refreshAllLikeButtons();
    toast(liked ? "Added to Liked songs" : "Removed from Liked songs");
  } catch (error) {
    toast(error.message);
  }
}

/* ================================================================ queue */

function renderQueue() {
  const drawer = document.getElementById("queue-drawer");
  if (drawer.hidden) return;
  const list = document.getElementById("queue-list");
  const current = player.snapshot().index;
  list.innerHTML = "";
  player.queue.forEach((track, index) => {
    const item = document.createElement("li");
    item.className = `queue-row ${index === current ? "active" : ""}`;
    item.tabIndex = 0;
    item.innerHTML = `
      <span class="q-art">${track.artwork ? `<img src="${escapeHtml(track.artwork)}" alt="">` : "♪"}</span>
      <span class="q-meta"><span class="row-title">${escapeHtml(track.title)}</span>
      <span class="row-artist">${escapeHtml(track.artist || "")}</span></span>
      <button class="cell-remove icon-btn" aria-label="Remove from queue">✕</button>`;
    item.addEventListener("click", (event) => {
      if (event.target.closest(".cell-remove")) {
        player.removeFromQueue(index);
        return;
      }
      player.jumpTo(index);
    });
    list.appendChild(item);
  });
}

function wireQueue() {
  document.getElementById("queue-btn").addEventListener("click", () => {
    const drawer = document.getElementById("queue-drawer");
    drawer.hidden = !drawer.hidden;
    renderQueue();
  });
  document.getElementById("queue-close").addEventListener("click", () => {
    document.getElementById("queue-drawer").hidden = true;
  });
}

/* ================================================================ wiring */

function wireControls() {
  document.querySelector(".hamburger").addEventListener("click", () => {
    document.querySelector(".left").classList.add("open");
  });
  document.querySelector(".close").addEventListener("click", () => {
    document.querySelector(".left").classList.remove("open");
  });

  document.getElementById("liked-entry").addEventListener("click", showLikedView);
  document.getElementById("create-playlist-btn").addEventListener("click", () => {
    document.getElementById("playlist-modal").showModal();
  });
  document.querySelectorAll(".modal .modal-close").forEach((btn) => {
    btn.addEventListener("click", () => btn.closest("dialog").close());
  });

  document.getElementById("play").addEventListener("click", () => player.togglePlay());
  document.getElementById("next").addEventListener("click", () => player.next());
  document.getElementById("previous").addEventListener("click", () => player.previous());
  document.getElementById("shuffle").addEventListener("click", () => player.toggleShuffle());
  document.getElementById("repeat").addEventListener("click", () => player.cycleRepeat());

  const seekbar = document.getElementById("seekbar");
  seekbar.addEventListener("pointerdown", (event) => {
    const apply = (moveEvent) => {
      const rect = seekbar.getBoundingClientRect();
      player.seekToFraction((moveEvent.clientX - rect.left) / rect.width);
    };
    apply(event);
    seekbar.setPointerCapture(event.pointerId);
    const move = (moveEvent) => apply(moveEvent);
    const up = () => {
      seekbar.removeEventListener("pointermove", move);
      seekbar.removeEventListener("pointerup", up);
    };
    seekbar.addEventListener("pointermove", move);
    seekbar.addEventListener("pointerup", up);
  });

  const volume = document.getElementById("volume");
  const volumeIcon = document.getElementById("volume-icon");
  let lastVolume = 100;
  volume.addEventListener("input", () => {
    player.setVolume(Number(volume.value) / 100);
    volumeIcon.src = Number(volume.value) === 0 ? "Images/mute.svg" : "Images/volume.svg";
  });
  volumeIcon.addEventListener("click", () => {
    if (Number(volume.value) > 0) {
      lastVolume = Number(volume.value);
      volume.value = 0;
    } else {
      volume.value = lastVolume || 100;
    }
    player.setVolume(Number(volume.value) / 100);
    volumeIcon.src = Number(volume.value) === 0 ? "Images/mute.svg" : "Images/volume.svg";
  });

  document.getElementById("like-btn").addEventListener("click", () => {
    const snap = player.snapshot();
    if (snap.current) toggleLike(snap.current);
  });
}

/* sidebar lists: playlists + local albums */
function renderSidebar() {
  const libraryList = document.getElementById("library-list");
  libraryList.innerHTML = "";

  for (const playlist of state.playlists) {
    const li = document.createElement("li");
    li.tabIndex = 0;
    li.innerHTML = `<span class="lib-icon">♫</span><span class="lib-name">${escapeHtml(playlist.name)}</span>`;
    li.addEventListener("click", () => showPlaylist(playlist));
    libraryList.appendChild(li);
  }

  api
    .library()
    .then(({ albums }) => {
      state.albums = albums;
      for (const album of albums) {
        const li = document.createElement("li");
        li.tabIndex = 0;
        li.innerHTML = `<span class="lib-icon">◎</span><span class="lib-name">${escapeHtml(album.title)}</span>`;
        li.addEventListener("click", () => showPlaylist({ ...album, kind: "local" }));
        libraryList.appendChild(li);
      }
    })
    .catch(() => {});
}

function showLikedView() {
  document.querySelectorAll(".nav-links li").forEach((li) => li.classList.remove("active"));
  renderTrackListView("Liked songs", state.liked, { back: showHome });
}

async function showPlaylist(list) {
  document.querySelectorAll(".nav-links li").forEach((li) => li.classList.remove("active"));
  let tracks = list.tracks || [];

  if (list.kind !== "local") {
    // playlists can change server-side; reload the current version
    try {
      const fresh = state.playlists.find((p) => p.id === list.id);
      tracks = fresh ? fresh.tracks : tracks;
    } catch {
      /* keep the loaded version */
    }

    renderTrackListView(`Playlist — ${list.name}`, tracks, { back: showHome });
    const header = document.createElement("div");
    header.className = "detail-head";
    header.innerHTML = `
      <div class="detail-cover">${tracks.length && tracks[0].artwork ? `<img src="${escapeHtml(tracks[0].artwork)}" alt="">` : "♫"}</div>
      <div class="detail-meta">
        <span class="detail-kind">Playlist</span>
        <h1>${escapeHtml(list.name)}</h1>
        <span>${tracks.length} songs</span>
        <div class="detail-actions">
          <button class="primary playlist-play" ${tracks.length ? "" : "disabled"}>Play</button>
          <button class="playlist-rename">Rename</button>
          <button class="playlist-delete danger">Delete</button>
        </div>
      </div>`;
    header.querySelector(".playlist-play").addEventListener("click", () => player.playQueue(tracks, 0));
    header.querySelector(".playlist-rename").addEventListener("click", async () => {
      const name = prompt("Rename playlist", list.name);
      if (!name || !name.trim()) return;
      await api.updatePlaylist(list.id, { name: name.trim() });
      await refreshPlaylists();
      showPlaylist({ ...list, name: name.trim() });
    });
    header.querySelector(".playlist-delete").addEventListener("click", async () => {
      if (!confirm(`Delete “${list.name}”?`)) return;
      await api.deletePlaylist(list.id);
      await refreshPlaylists();
      showHome();
    });
    document.getElementById("content").prepend(header);
    return;
  }

  // local album
  renderTrackListView(`Album — ${list.title}`, tracks, { back: showHome });
  const header = document.createElement("div");
  header.className = "detail-head";
  header.innerHTML = `
    <div class="detail-cover">${list.cover ? `<img src="${escapeHtml(list.cover)}" alt="">` : "◎"}</div>
    <div class="detail-meta">
      <span class="detail-kind">Album</span>
      <h1>${escapeHtml(list.title)}</h1>
      <span>${tracks.length} songs</span>
      <div class="detail-actions">
        <button class="primary album-play" ${tracks.length ? "" : "disabled"}>Play</button>
      </div>
    </div>`;
  header.querySelector(".album-play").addEventListener("click", () => player.playQueue(tracks, 0));
  document.getElementById("content").prepend(header);
}

/* ================================================================ menus */

function openAddToPlaylistMenu(anchor, track) {
  if (!state.playlists.length) {
    toast("Create a playlist first — use the ＋ button in your library");
    document.getElementById("playlist-modal").showModal();
    return;
  }
  const menu = document.getElementById("ctx-menu");
  menu.innerHTML = `<div class="ctx-title">Add to playlist</div>`;
  for (const playlist of state.playlists) {
    const item = document.createElement("button");
    item.className = "ctx-item";
    item.textContent = playlist.name;
    item.addEventListener("click", async () => {
      try {
        await api.addToPlaylist(playlist.id, track);
        menu.hidden = true;
        await refreshPlaylists();
        toast(`Added to “${playlist.name}”`);
      } catch (error) {
        toast(error.message);
      }
    });
    menu.appendChild(item);
  }
  menu.hidden = false;

  const rect = anchor.getBoundingClientRect();
  menu.style.top = `${window.scrollY + rect.bottom + 4}px`;
  menu.style.left = `${window.scrollX + Math.max(8, rect.right - 220)}px`;

  const dismiss = (event) => {
    if (!menu.contains(event.target)) {
      menu.hidden = true;
      document.removeEventListener("pointerdown", dismiss);
    }
  };
  setTimeout(() => document.addEventListener("pointerdown", dismiss), 0);
}

/* ================================================================ auth */

function wireAuth() {
  document.querySelector(".loginbtn").addEventListener("click", () => openAuth("login"));
  document.querySelector(".signupbtn").addEventListener("click", () => openAuth("signup"));
  document.getElementById("logout-btn").addEventListener("click", async () => {
    await api.logout();
    location.reload();
  });

  document.getElementById("auth-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const errorEl = document.getElementById("auth-error");
    errorEl.hidden = true;
    try {
      const method = form.dataset.mode === "signup" ? api.signup : api.login;
      state.user = (await method(form.username.value.trim(), form.password.value)).user;
      document.getElementById("auth-modal").close();
      renderUser();
      await refreshLikes();
      await refreshPlaylists();
      toast(`Welcome, ${state.user.username}`);
    } catch (error) {
      errorEl.textContent = error.message;
      errorEl.hidden = false;
    }
  });

  document.getElementById("auth-switch").addEventListener("click", (event) => {
    const mode = document.getElementById("auth-form").dataset.mode === "signup" ? "login" : "signup";
    openAuth(mode);
    event.target.textContent = mode === "signup" ? "Already have an account? Log in" : "New here? Create a free account";
  });
}

function openAuth(mode) {
  const form = document.getElementById("auth-form");
  form.dataset.mode = mode;
  document.getElementById("auth-title").textContent = mode === "signup" ? "Create your Tempo account" : "Log in to Tempo";
  document.getElementById("auth-submit").textContent = mode === "signup" ? "Create account" : "Log in";
  document.getElementById("auth-error").hidden = true;
  document.getElementById("auth-switch").textContent =
    mode === "signup" ? "Already have an account? Log in" : "New here? Create a free account";
  document.getElementById("auth-modal").showModal();
}

function renderUser() {
  const chip = document.getElementById("user-chip");
  chip.hidden = !state.user;
  document.getElementById("user-name").textContent = state.user ? state.user.username : "";
  document.querySelector(".signupbtn").hidden = Boolean(state.user);
  document.querySelector(".loginbtn").hidden = Boolean(state.user);
}

function wirePlaylistModal() {
  document.getElementById("playlist-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    try {
      await api.createPlaylist(form.name.value.trim(), form.description.value.trim());
      form.reset();
      document.getElementById("playlist-modal").close();
      await refreshPlaylists();
      toast("Playlist created");
    } catch (error) {
      toast(error.message);
    }
  });
}

/* ================================================================ keyboard */

function wireKeyboard() {
  document.addEventListener("keydown", (event) => {
    const tag = event.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || event.target.isContentEditable) return;
    if (event.target.closest("dialog, .ctx-menu")) return;

    switch (true) {
      case event.code === "Space":
        event.preventDefault();
        player.togglePlay();
        break;
      case event.ctrlKey && event.key === "ArrowRight":
        player.next();
        break;
      case event.ctrlKey && event.key === "ArrowLeft":
        player.previous();
        break;
      case event.key.toLowerCase() === "m":
        document.getElementById("volume-icon").click();
        break;
      case event.key.toLowerCase() === "l": {
        const snap = player.snapshot();
        if (snap.current) toggleLike(snap.current);
        break;
      }
      case event.key.toLowerCase() === "s":
        player.toggleShuffle();
        break;
      case event.key.toLowerCase() === "r":
        player.cycleRepeat();
        break;
      case event.key.toLowerCase() === "q":
        document.getElementById("queue-btn").click();
        break;
      case event.key === "/":
        event.preventDefault();
        document.getElementById("search-input").focus();
        break;
      default:
        break;
    }
  });
}
