# Tempo

A Spotify-inspired web music player that streams **Creative Commons licensed
music** — with a real Node.js backend. No copyrighted music is bundled and no
Spotify assets, logos or streams are used.

Website- https://spotify-clone-y9es.onrender.com/

> The old "Spotify clone" shipped copyrighted `.mp3` placeholders and Spotify's
> logo/favicon. Those were removed in this version; everything below is
> original code, and all audio comes from the open catalog described below.

## Features

**Catalog & playback**
- Curated home shelves (instrumental, electronic, jazz, hip-hop, classical…) served by the backend
- Live search across the whole CC catalog
- Full-track playback (not 30-second previews) of open-licensed recordings
- One queue everywhere: home shelves, search, albums, playlists, liked songs
- Shuffle, repeat off/all/one, next/previous (previous restarts the track first, like Spotify)
- Draggable seekbar with elapsed/total time, volume slider with mute
- Auto-advance, plus auto-skip once for dead streams
- OS media controls via the Media Session API (lock screen, media keys)
- Keyboard shortcuts: `Space` play/pause, `Ctrl+←/→` prev/next, `L` like, `S` shuffle, `R` repeat, `Q` queue, `M` mute, `/` focus search

**Your account & library**
- Instant guest profile (auto-created) — signup/login optional (scrypt-hashed passwords, cookie sessions)
- Liked songs with a persistent ♥ on every track row
- Playlists: create, rename, delete, add/remove tracks
- Recently played, fed by play history on the server
- Local library: drop files in `songs/<album>/`, run `npm run manifest`, and they appear next to the streamed catalog (all playback/queue features identical)

**License transparency (the legal-safe part)**
- Every streamed track shows its Creative Commons license next to the player and links to the license deed
- Attribution (creator + license) is preserved in queues, playlists and likes, so it survives wherever the track is played or saved
- The app never touches Spotify's API, audio streams, trademarks or artwork, and does not scrape any restricted source

## How it works

```
index.html / style.css / js/*.js   Frontend (vanilla ES modules, no build step)
server.js                          Express entry point
server/openverse.js                Catalog adapter for the Openverse API (CC audio)
server/auth.js                     Guest + signup/login (scrypt, cookie sessions)
server/userData.js                 Likes / playlists / history routes
server/store.js                    JSON-file persistence (atomic, debounced writes)
server/library.js                  Local songs.json adapter
scripts/generate-manifest.js       Scans songs/ → songs.json
```

Audio metadata and streams come from the [Openverse](https://api.openverse.org)
audio API, which indexes open-licensed recordings with their license and
creator attached. The backend caches responses for 10 minutes and serves stale
cache on transient failures.

## Run it

```bash
npm install
npm start          # node server.js, port 3000 (PORT env to change)
```

Open <http://localhost:3000>. Requires outbound network to
`api.openverse.org` and CDN hosts for streaming.

## Deploy

`render.yaml` deploys as a **Node web service** (not a static site) on Render:
build `npm ci --omit=dev`, start `node scripts/generate-manifest.js && node
server.js`, health check `/api/health`, 1 GB disk for `data/db.json`.

## Notes

- Storage is a JSON file under `data/` — fine for a demo/personal instance.
  For multi-user production use, swap `server/store.js` for a real database.
- Guest data lives behind the `tempo_session` cookie; clearing cookies resets
  it. Signing up creates a fresh profile.
- License terms (e.g. CC BY-NC-ND) still apply to the audio itself: enjoy the
  streams, review the license deed links when distributing.
