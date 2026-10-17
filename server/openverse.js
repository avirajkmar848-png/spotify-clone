/**
 * Catalog adapter for the Openverse audio API (api.openverse.org).
 *
 * Openverse indexes CC-licensed recordings (Jamendo, ccMixter, Wikimedia, ...)
 * and serves direct stream URLs, so playback of every search result is
 * explicitly licensed content, not a scraped stream. Every normalized track
 * carries its creator + license so the frontend can render attribution.
 *
 * Responses are cached in memory (10 minutes) to stay friendly to the
 * API's rate limits; a stale cache is served if a refresh fails, so the site
 * keeps working through transient outages.
 */

const API = "https://api.openverse.org/v1/audio";
const USER_AGENT = "TempoMusicPlayer/1.0 (open-source demo player; node backend)";
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_PAGE_SIZE = 50;

/** Curated home shelves. Titles describe the tag query honestly — there is no
 * popularity metric we can rely on, so we do not pretend to have one. */
const SHELVES = [
  { id: "instrumental", title: "Instrumental focus", query: "instrumental" },
  { id: "electronic", title: "Electronic & synth", query: "electronic" },
  { id: "jazz", title: "Jazz & funk", query: "jazz" },
  { id: "acoustic", title: "Acoustic & indie", query: "acoustic" },
  { id: "hip-hop", title: "Hip-hop & beats", query: "hip hop" },
  { id: "classical", title: "Classical & cinematic", query: "classical" },
];

const cache = new Map(); // cacheKey -> { at, data }

function shelfBaseUrl(query) {
  return `${API}/?q=${encodeURIComponent(query)}&page_size=24&category=music&filter_dead=false`;
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) {
    throw new Error(`Openverse request failed: HTTP ${response.status} for ${url}`);
  }
  return response.json();
}

function normalizeTrack(raw) {
  if (!raw?.url || !raw?.title) return null;

  const durationMs = Number(raw.duration) || null;

  return {
    id: `openverse:${raw.id}`,
    source: "openverse",
    title: raw.title,
    artist: raw.creator || "Unknown creator",
    artistUrl: raw.creator_url || null,
    album: raw.audio_set?.title || null,
    src: raw.url,
    artwork: raw.thumbnail || null,
    pageUrl: raw.foreign_landing_url || null,
    provider: raw.provider || raw.source || null,
    durationMs,
    license: {
      code: raw.license || null,
      version: raw.license_version || null,
      url: raw.license_url || null,
      attribution: raw.attribution || null,
    },
  };
}

async function lookup(cacheKey, url) {
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { data: hit.data, fresh: true };

  try {
    const data = await fetchJson(url);
    cache.set(cacheKey, { at: Date.now(), data });
    return { data, fresh: false };
  } catch (error) {
    if (hit) {
      console.warn("[openverse] refresh failed, serving stale cache:", error.message);
      return { data: hit.data, fresh: false };
    }
    throw error;
  }
}

export async function searchTracks(q, { limit = 36 } = {}) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 36), MAX_PAGE_SIZE);
  const url = `${API}/?q=${encodeURIComponent(q)}&page_size=${safeLimit}&category=music&filter_dead=false`;
  const { data } = await lookup(`search:${q}:${safeLimit}`, url);
  const tracks = (data.results || []).map(normalizeTrack).filter(Boolean);
  return { tracks, resultCount: data.result_count ?? tracks.length };
}

export async function getShelves() {
  const shelves = await Promise.all(
    SHELVES.map(async (shelf) => {
      try {
        const { tracks } = await searchTracks(shelf.query, { limit: 24 });
        return { id: shelf.id, title: shelf.title, tracks };
      } catch (error) {
        console.warn(`[openverse] shelf "${shelf.id}" failed:`, error.message);
        return { id: shelf.id, title: shelf.title, tracks: [], error: true };
      }
    }),
  );
  return { shelves: shelves.filter((shelf) => shelf.tracks.length || shelf.error) };
}
