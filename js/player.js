/**
 * Player engine: one queue concept shared by every view (shelves, search,
 * albums, playlists, liked songs, local files). Supports shuffle, repeat
 * modes, queue management, scrobble-to-history and OS media controls.
 *
 * Queue shape is the normalised track object: { id, title, artist, src, artwork, license, ... }.
 */

import { api } from "./api.js";

export const REPEAT = { OFF: "off", ALL: "all", ONE: "one" };

export function createPlayer({ onStateChange }) {
  const audio = new Audio();
  audio.preload = "metadata";
  audio.volume = 1;

  const state = {
    queue: [],
    index: -1, // index into state.queue (the effective, possibly shuffled order)
    baseQueue: [], // unshuffled order so toggling shuffle off restores it
    shuffle: false,
    repeat: REPEAT.OFF,
    likedIds: new Set(),
    current: null,
    playing: false,
    duration: 0,
    position: 0,
    errorOnce: false,
  };

  const listeners = { onStateChange: typeof onStateChange === "function" ? onStateChange : () => {} };

  function notify(kind = "state") {
    listeners.onStateChange({ ...snapshot() }, kind);
  }

  function snapshot() {
    return {
      queue: state.queue,
      index: state.index,
      current: state.current,
      playing: state.playing,
      shuffle: state.shuffle,
      repeat: state.repeat,
      duration: state.duration,
      position: state.position,
      liked: state.current ? state.likedIds.has(state.current.id) : false,
    };
  }

  function shuffledCopy(list, keepFirst = null) {
    const rest = list.filter((t) => t !== keepFirst && t.id !== keepFirst?.id);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return keepFirst ? [keepFirst, ...rest] : rest;
  }

  function playQueue(tracks, startIndex = 0) {
    if (!tracks.length) return;
    state.baseQueue = [...tracks];
    if (state.shuffle) {
      state.queue = shuffledCopy(tracks, tracks[startIndex]);
      state.index = 0;
    } else {
      state.queue = [...tracks];
      state.index = startIndex;
    }
    loadIndex(state.index);
  }

  function loadIndex(index) {
    const track = state.queue[index];
    if (!track) return;
    state.index = index;
    state.current = track;
    state.errorOnce = false;
    audio.src = track.src;
    state.position = 0;
    state.duration = track.durationMs ? track.durationMs / 1000 : 0;

    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || "",
        album: track.album || "Tempo",
        artwork: track.artwork ? [{ src: track.artwork, sizes: "300x300", type: "image/jpeg" }] : [],
      });
    }
    api.recordPlay(track);
    notify("track");
    play();
  }

  function play() {
    if (!state.current) {
      if (state.queue.length) loadIndex(Math.max(state.index, 0));
      return;
    }
    audio
      .play()
      .then(() => {
        state.playing = true;
        notify();
      })
      .catch(() => {
        state.playing = false;
        notify();
      });
  }

  function pause() {
    audio.pause();
    state.playing = false;
    notify();
  }

  function togglePlay() {
    if (state.playing) pause();
    else play();
  }

  function next({ fromEnded = false } = {}) {
    if (!state.queue.length) return;
    if (fromEnded && state.repeat === REPEAT.ONE) {
      audio.currentTime = 0;
      play();
      return;
    }
    const last = state.index >= state.queue.length - 1;
    if (last) {
      if (state.repeat === REPEAT.ALL || state.shuffle) {
        if (state.shuffle) {
          const currentTrack = state.current;
          state.queue = shuffledCopy(state.baseQueue, currentTrack);
          state.index = 0;
          loadIndex(0);
          return;
        }
        loadIndex(0);
        return;
      }
      // repeat off: stop at the end
      if (fromEnded) {
        pause();
        audio.currentTime = 0;
        notify();
        return;
      }
    }
    loadIndex(state.index + 1);
  }

  function previous() {
    // Spotify-like: restart the current track if it is several seconds in.
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    if (state.index > 0) loadIndex(state.index - 1);
    else {
      audio.currentTime = 0;
    }
  }

  function jumpTo(index) {
    if (index >= 0 && index < state.queue.length) loadIndex(index);
  }

  function removeFromQueue(index) {
    if (index === state.index) return;
    state.queue.splice(index, 1);
    if (index < state.index) state.index--;
    notify("queue");
  }

  function enqueue(track, { playNext = false } = {}) {
    const position = playNext && state.index >= 0 ? state.index + 1 : state.queue.length;
    state.queue.splice(position, 0, track);
    if (!state.baseQueue.length && state.index === -1) state.baseQueue = [...state.queue];
    notify("queue");
  }

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    if (state.queue.length) {
      if (state.shuffle) {
        state.queue = shuffledCopy(state.baseQueue, state.current);
        state.index = 0;
      } else {
        state.queue = [...state.baseQueue];
        state.index = Math.max(0, state.queue.findIndex((t) => t.id === state.current?.id));
      }
    }
    notify("queue");
  }

  function cycleRepeat() {
    state.repeat = state.repeat === REPEAT.OFF ? REPEAT.ALL : state.repeat === REPEAT.ALL ? REPEAT.ONE : REPEAT.OFF;
    notify();
  }

  function seekToFraction(fraction) {
    if (!Number.isFinite(state.duration) || state.duration <= 0) return;
    audio.currentTime = Math.min(1, Math.max(0, fraction)) * state.duration;
  }

  function setVolume(volume) {
    audio.volume = Math.min(1, Math.max(0, volume));
  }

  function setLikedIds(likedTracks) {
    state.likedIds = new Set(likedTracks.map((t) => t.id));
    notify("likes");
  }

  function isLiked(trackId) {
    return state.likedIds.has(trackId);
  }

  /* ------------------------------------------------------------ audio events */

  audio.addEventListener("play", () => {
    state.playing = true;
    notify();
  });
  audio.addEventListener("pause", () => {
    state.playing = false;
    notify();
  });
  audio.addEventListener("timeupdate", () => {
    state.position = audio.currentTime;
    notify("time");
  });
  audio.addEventListener("durationchange", () => {
    if (Number.isFinite(audio.duration)) state.duration = audio.duration;
    notify("time");
  });
  audio.addEventListener("ended", () => {
    next({ fromEnded: true });
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
  });
  audio.addEventListener("error", () => {
    // Auto-skip a dead stream at most once to avoid infinite error loops.
    if (state.current && !state.errorOnce) {
      state.errorOnce = true;
      notify("error");
      next();
    } else {
      pause();
      notify("error");
    }
  });

  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("play", () => play());
    navigator.mediaSession.setActionHandler("pause", () => pause());
    navigator.mediaSession.setActionHandler("previoustrack", () => previous());
    navigator.mediaSession.setActionHandler("nexttrack", () => next());
  }

  return {
    playQueue,
    enqueue,
    jumpTo,
    removeFromQueue,
    togglePlay,
    next,
    previous,
    toggleShuffle,
    cycleRepeat,
    seekToFraction,
    setVolume,
    setLikedIds,
    isLiked,
    canEnqueue: () => Boolean(state.current),
    get queue() {
      return state.queue;
    },
    snapshot,
  };
}
