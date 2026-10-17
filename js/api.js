/** Fetch client for the Tempo backend. All endpoints return JSON errors as {error}. */

async function request(path, { method = "GET", body } = {}) {
  const options = { method, headers: {}, credentials: "same-origin" };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (HTTP ${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const api = {
  home: () => request("/api/home"),
  search: (q, limit) => request(`/api/search?q=${encodeURIComponent(q)}&limit=${limit || 36}`),
  library: () => request("/api/library"),

  me: () => request("/api/auth/me"),
  guest: () => request("/api/auth/guest", { method: "POST" }),
  signup: (username, password) => request("/api/auth/signup", { method: "POST", body: { username, password } }),
  login: (username, password) => request("/api/auth/login", { method: "POST", body: { username, password } }),
  logout: () => request("/api/auth/logout", { method: "POST" }),

  likes: () => request("/api/likes"),
  toggleLike: (track) => request("/api/likes", { method: "POST", body: { track } }),

  playlists: () => request("/api/playlists"),
  createPlaylist: (name, description) => request("/api/playlists", { method: "POST", body: { name, description } }),
  updatePlaylist: (id, patch) => request(`/api/playlists/${id}`, { method: "PATCH", body: patch }),
  deletePlaylist: (id) => request(`/api/playlists/${id}`, { method: "DELETE" }),
  addToPlaylist: (id, track) => request(`/api/playlists/${id}/tracks`, { method: "POST", body: { track } }),
  removeFromPlaylist: (id, index) => request(`/api/playlists/${id}/tracks/${index}`, { method: "DELETE" }),

  history: () => request("/api/history"),
  recordPlay: (track) => request("/api/history", { method: "POST", body: { track } }).catch(() => {}),
};
