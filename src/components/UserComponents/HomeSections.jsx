import React, { useMemo, useRef, useState, useEffect, useCallback } from "react";
import { useData } from "../../context/DataContext";
import { useGlobalPlayer } from "../../context/GlobalPlayerContext";
import { useNavigate, Link } from "react-router-dom";
import "../../assets/style/UserPage/HomeSections.css";

// ─────────────────────────────────────────────────────
// HOW FAR BACK COUNTS AS "NEW"
// ─────────────────────────────────────────────────────
const NEW_RELEASE_WINDOW_DAYS = 450;

// Rails pulled from filterOptions
const CATEGORY_RAILS = [
  { key: "genre", dataKey: "genres", label: "Genres", icon: "fa-music" },
  { key: "language", dataKey: "languages", label: "Languages", icon: "fa-language" },
  { key: "movie", dataKey: "movies", label: "Movies", icon: "fa-clapperboard" },
  { key: "singer", dataKey: "singers", label: "Singers", icon: "fa-microphone" },
  { key: "artist", dataKey: "artists", label: "Artists", icon: "fa-user-music" },
];

// ─────────────────────────────────────────────────────
// GENRE GROUPS
// ─────────────────────────────────────────────────────

const GENRE_GROUPS = {
  melody: {
    key: "melody",
    label: "Melody",
    icon: "fa-music",
    genres: ["melody", "emotional", "folk-classical"],
  },
  melodyRomantic: {
    key: "melody-romantic",
    label: "Melody & Romance",
    icon: "fa-heart",
    genres: ["romantic", "romantic pop"],
  },
  danceElectronic: {
    key: "dance-electronic",
    label: "Dance & Electronic",
    icon: "fa-bolt",
    genres: [
      "electronic dance-pop",
      "electronic dance-rock",
      "folk-fusion",
      "folk-pop fusion",
    ],
  },
  popBased: {
    key: "pop-based",
    label: "Pop Collection",
    icon: "fa-music",
    genres: [
      "pop",
      "pop rock",
      "pop energetic",
      "pop emotional",
      "pop melodies",
      "hip-hop",
    ],
    excludeGenres: ["romantic pop"],
  },
  devotional: {
    key: "devotional",
    label: "Devotional & Traditional",
    icon: "fa-om",
    genres: ["devotional", "epic folk-devotional"],
  },
  evergreen: {
    key: "evergreen",
    label: "Evergreen Classics",
    icon: "fa-clock-rotate-left",
    genres: ["evergreen kannada songs"],
  },
  jazz: {
    key: "jazz",
    label: "Jazz",
    icon: "fa-music",
    genres: ["jazz"],
  },
  otherGenres: {
    key: "other-genres",
    label: "More to Explore",
    icon: "fa-compass",
    excludeGenres: [
      "melody",
      "emotional",
      "pathos",
      "epic folk ballad",
      "folk-classical",
      "romantic",
      "romantic pop",
      "pop",
      "pop rock",
      "pop energetic",
      "pop emotional",
      "pop melodies",
      "item song",
      "mass",
      "hip-hop",
      "electronic dance-pop",
      "electronic dance-rock",
      "folk-fusion",
      "folk-pop fusion",
      "devotional",
      "yakshagana",
      "epic folk-devotional",
      "evergreen kannada songs",
      "jazz",
    ],
  },
};

const RAIL_SIZE = 29;

// A song must score above this (a language match alone isn't enough)
const MADE_FOR_YOU_MIN_SCORE = 1;

// ─────────────────────────────────────────────────────
// AUTO-RESET SETTINGS
// ─────────────────────────────────────────────────────

const AUTO_RESET_RATIO = 0.8;
const AUTO_RESET_DELAY_MS = 1 * 24 * 60 * 60 * 1000; // 1 day
const AUTO_RESET_STORAGE_PREFIX = "autoreset:";

const readArmedAt = (key) => {
  try {
    const raw = localStorage.getItem(AUTO_RESET_STORAGE_PREFIX + key);
    if (!raw) return null;
    const ts = Number(raw);
    return Number.isFinite(ts) ? ts : null;
  } catch {
    return null;
  }
};

const writeArmedAt = (key, ts) => {
  try { localStorage.setItem(AUTO_RESET_STORAGE_PREFIX + key, String(ts)); } catch {}
};

const clearArmedAt = (key) => {
  try { localStorage.removeItem(AUTO_RESET_STORAGE_PREFIX + key); } catch {}
};

// ─────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return "Still up late";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  if (hour < 21) return "Good evening";
  return "Good night";
}

// Fisher-Yates on a full array (returns a new array)
function fisherYatesShuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickRandom(arr, count) {
  if (!arr || arr.length === 0) return [];
  return fisherYatesShuffle(arr).slice(0, count);
}

// Filter out played songs, then randomly pick songs
function pickUnplayed(pool, count, playedSet) {
  const poolSize = pool?.length || 0;
  if (poolSize === 0) {
    return { picks: [], poolSize: 0, exhausted: false };
  }
  const unplayed = pool.filter((song) => !playedSet.has(song._id));
  const picks = pickRandom(unplayed, count);
  return {
    picks,
    poolSize,
    exhausted: unplayed.length === 0,
  };
}

// Weighted random pick from a pool (no strict sort).
// Each song is expanded by its play count (capped), shuffled, then deduped.
function pickByFrequencyWeight(pool, count, maxWeight = 10) {
  if (!pool || pool.length === 0) return [];
  const weighted = [];
  pool.forEach((song) => {
    const w = Math.max(1, Math.min(song.playCount || 1, maxWeight));
    for (let i = 0; i < w; i++) weighted.push(song);
  });
  const shuffled = fisherYatesShuffle(weighted);
  const seen = new Set();
  const picks = [];
  for (const song of shuffled) {
    if (seen.has(song._id)) continue;
    seen.add(song._id);
    picks.push(song);
    if (picks.length >= count) break;
  }
  return picks;
}

// ─────────────────────────────────────────────────────
// RELEASE DATE HELPERS
// ─────────────────────────────────────────────────────

function getSongReleaseTimestamp(song) {
  if (!song) return NaN;
  const raw = song.releaseDate || song.releasedAt || song.release_date || song.releasedOn || null;
  if (!raw) return NaN;
  const ts = new Date(raw).getTime();
  return Number.isFinite(ts) ? ts : NaN;
}

function getNewReleases(songs, days) {
  if (!songs?.length) return [];
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return songs
    .map((song) => ({ song, ts: getSongReleaseTimestamp(song) }))
    .filter(({ ts }) => Number.isFinite(ts) && ts >= cutoff)
    .sort((a, b) => b.ts - a.ts)
    .map(({ song }) => song);
}

// ─────────────────────────────────────────────────────
// GENRE MATCHING
// ─────────────────────────────────────────────────────

function normalizeGenre(value) {
  return value.toLowerCase().replace(/-/g, " ").replace(/\s+/g, " ").trim();
}

function getSongGenre(song) {
  // A song can have a primary genre as well as multiple secondary genres.
  // Collect both instead of returning early when song.genre.name exists.
  const values = [];

  if (song?.genre?.name) values.push(song.genre.name);
  else if (typeof song?.genre === "string") values.push(song.genre);

  if (Array.isArray(song?.genres)) {
    song.genres.forEach((genre) => {
      if (genre?.name) values.push(genre.name);
      else if (typeof genre === "string") values.push(genre);
    });
  }

  return [...new Set(values.map(normalizeGenre).filter(Boolean))];
}

// True if any of the song's genres is in the list
function songMatchesGenres(song, genreList) {
  const songGenres = getSongGenre(song);
  const normalizedList = new Set(genreList.map(normalizeGenre));
  return songGenres.some((genre) => normalizedList.has(genre));
}

// ─────────────────────────────────────────────────────
// TASTE PROFILE HELPERS (for "Made for You")
// ─────────────────────────────────────────────────────

function normalizeKey(value) {
  if (!value) return null;
  return String(value).toLowerCase().trim();
}

function getSongGenreKeys(song) {
  return getSongGenre(song);
}

function getSongSingerKeys(song) {
  const keys = new Set();
  if (song.artist?.name) keys.add(normalizeKey(song.artist.name));
  if (Array.isArray(song.singers)) {
    song.singers.forEach((s) => {
      if (s?.name) keys.add(normalizeKey(s.name));
    });
  }
  if (song.singer?.name) keys.add(normalizeKey(song.singer.name));
  return [...keys].filter(Boolean);
}

function getSongLanguageKeys(song) {
  const keys = new Set();
  if (song.language?.name) keys.add(normalizeKey(song.language.name));
  if (typeof song.language === "string") keys.add(normalizeKey(song.language));
  if (Array.isArray(song.languages)) {
    song.languages.forEach((l) => {
      if (l?.name) keys.add(normalizeKey(l.name));
      else if (typeof l === "string") keys.add(normalizeKey(l));
    });
  }
  return [...keys].filter(Boolean);
}

// Build a taste profile from play counts, with a bonus for recent plays.
// Assumes recentIds is ordered newest first.
function buildTasteProfile(songById, playCounts, recentIds) {
  const profile = {
    genre: new Map(),
    singer: new Map(),
    language: new Map(),
  };

  const add = (map, key, weight) => {
    if (!key) return;
    map.set(key, (map.get(key) || 0) + weight);
  };

  const listenedIds = new Set([...Object.keys(playCounts), ...recentIds]);
  const recentPosition = new Map(recentIds.map((id, index) => [id, index]));

  listenedIds.forEach((id) => {
    const song = songById.get(id);
    if (!song) return;

    const count = playCounts[id] || 0;
    const position = recentPosition.has(id) ? recentPosition.get(id) : -1;

    // Skip songs with 0 plays unless they appear in recent history
    if (count <= 0 && position === -1) return;

    // log stops one song on loop from taking over
    let weight = count > 0 ? Math.log2(1 + count) : 0;
    if (position !== -1 && recentIds.length > 0) {
      weight += 2 * (1 - position / recentIds.length);
    }

    getSongGenreKeys(song).forEach((g) => add(profile.genre, g, weight));
    getSongSingerKeys(song).forEach((s) => add(profile.singer, s, weight));
    getSongLanguageKeys(song).forEach((l) => add(profile.language, l, weight));
  });

  // Normalize each category to 0..1 safely (avoiding empty maps or 0/0 -> NaN)
  Object.values(profile).forEach((map) => {
    if (map.size === 0) return;
    const max = Math.max(...map.values());
    if (max > 0) {
      map.forEach((value, key) => map.set(key, value / max));
    }
  });

  return profile;
}

// Score range: 0..6 (genre 3, singer 2, language 1)
function scoreSongAgainstProfile(song, profile) {
  const best = (keys, map) => Math.max(0, ...keys.map((k) => map.get(k) || 0));

  return (
    3 * best(getSongGenreKeys(song), profile.genre) +
    2 * best(getSongSingerKeys(song), profile.singer) +
    1 * best(getSongLanguageKeys(song), profile.language)
  );
}

// Weighted sampling without replacement. Higher relevance scores have a
// better chance of being selected, while lower-ranked relevant songs remain
// eligible instead of being excluded by a hard top-N cutoff.
function weightedOrder(entries) {
  return entries
    .map((entry) => {
      const score = Math.max(0.1, Number(entry.score) || 0.1);
      // Efraimidis-Spirakis weighted random key.
      const random = Math.max(Number.EPSILON, Math.random());
      return { ...entry, randomKey: -Math.log(random) / score };
    })
    .sort((a, b) => a.randomKey - b.randomKey);
}

function getPrimaryGenreKey(song) {
  return getSongGenreKeys(song)[0] || "unknown-genre";
}

function getPrimarySingerKey(song) {
  return getSongSingerKeys(song)[0] || "unknown-singer";
}

// First pass enforces diversity; a second pass fills any remaining slots so
// small or highly concentrated libraries can still produce a full rail.
function pickDiverseRecommendations(entries, count, existingSongs = []) {
  if (!entries?.length || count <= 0) return [];

  const ordered = weightedOrder(entries);
  const selected = [];
  const selectedIds = new Set(existingSongs.map((song) => song._id));
  const singerCounts = new Map();
  const genreCounts = new Map();

  // Include already-visible recommendations when enforcing diversity while
  // topping up the rail after a song has been played.
  existingSongs.forEach((song) => {
    const singer = getPrimarySingerKey(song);
    const genre = getPrimaryGenreKey(song);
    singerCounts.set(singer, (singerCounts.get(singer) || 0) + 1);
    genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
  });
  const MAX_PER_SINGER = 3;
  const MAX_PER_GENRE = 10;

  const add = (entry) => {
    if (!entry?.song?._id || selectedIds.has(entry.song._id)) return;
    selected.push(entry.song);
    selectedIds.add(entry.song._id);
    const singer = getPrimarySingerKey(entry.song);
    const genre = getPrimaryGenreKey(entry.song);
    singerCounts.set(singer, (singerCounts.get(singer) || 0) + 1);
    genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
  };

  for (const entry of ordered) {
    if (selected.length >= count) break;
    const singer = getPrimarySingerKey(entry.song);
    const genre = getPrimaryGenreKey(entry.song);
    if ((singerCounts.get(singer) || 0) >= MAX_PER_SINGER) continue;
    if ((genreCounts.get(genre) || 0) >= MAX_PER_GENRE) continue;
    add(entry);
  }

  // Relax diversity caps only when needed to fill the requested number.
  if (selected.length < count) {
    for (const entry of ordered) {
      if (selected.length >= count) break;
      add(entry);
    }
  }

  return selected;
}

// ─────────────────────────────────────────────────────
// RAIL — HORIZONTAL SCROLL CONTAINER
// ─────────────────────────────────────────────────────

function Rail({ items, renderItem }) {
  const railRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    if (!railRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = railRef.current;
    setCanScrollLeft(scrollLeft > 0);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 10);
  };

  useEffect(() => {
    checkScroll();
    window.addEventListener("resize", checkScroll);
    return () => window.removeEventListener("resize", checkScroll);
  }, [items]);

  const scrollRail = (direction) => {
    if (!railRef.current) return;
    const scrollAmount = railRef.current.clientWidth * 0.8;
    const newScrollPosition = railRef.current.scrollLeft + (direction === "right" ? scrollAmount : -scrollAmount);
    railRef.current.scrollTo({ left: newScrollPosition, behavior: "smooth" });
    setTimeout(checkScroll, 100);
  };

  return (
    <div className="all-songs__rail-wrapper">
      {canScrollLeft && (
        <button className="all-songs__scroll-btn all-songs__scroll-btn--left" onClick={() => scrollRail("left")} aria-label="Scroll left">
          <i className="fa-solid fa-chevron-left"></i>
        </button>
      )}
      <div className="all-songs__rail" ref={railRef} onScroll={checkScroll}>
        {items.map((item, index) => renderItem(item, index))}
      </div>
      {canScrollRight && (
        <button className="all-songs__scroll-btn all-songs__scroll-btn--right" onClick={() => scrollRail("right")} aria-label="Scroll right">
          <i className="fa-solid fa-chevron-right"></i>
        </button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────
// EXHAUSTED SECTION PLACEHOLDER
// ─────────────────────────────────────────────────────

function ExhaustedPlaceholder({ onReset }) {
  return (
    <div className="all-songs__exhausted">
      <div className="all-songs__exhausted-inner">
        <i className="fa-solid fa-circle-check all-songs__exhausted-icon"></i>
        <p className="all-songs__exhausted-title">You've heard them all</p>
        <p className="all-songs__exhausted-text">
          Hit <strong>Reset</strong> to start this section again.
        </p>
        <button className="all-songs__exhausted-btn" onClick={onReset}>
          <i className="fa-solid fa-rotate-left"></i> Reset
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────

export default function HomeSections() {
  const { songs = [], photos = {}, playlists = [], filterOptions = {}, queue = [] } = useData();
  const {
    recentlyPlayedIds,
    playedSongIds,
    playCounts,
    resetPlayed,
    resetPlayedSubset,
    currentPlaylist,
    addToPlaylist,
  } = useGlobalPlayer();
  const navigate = useNavigate();

  // Offline Detection State
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Convert global played history to a Set for efficient lookups.
  const playedIds = useMemo(() => new Set(playedSongIds), [playedSongIds]);

  // Set of song IDs currently in the queue
  const queuedIds = useMemo(() => new Set(currentPlaylist.map((s) => s._id)), [currentPlaylist]);

  // Bumping this value generates a new random selection.
  const [reloadKey, setReloadKey] = useState(0);

  const reloadSections = () => setReloadKey((previous) => previous + 1);

  // ───────────────────────────────────────────────────
  // INDEPENDENT SECTION POOLS
  // ───────────────────────────────────────────────────

  const newReleasesPool = useMemo(() => getNewReleases(songs, NEW_RELEASE_WINDOW_DAYS), [songs]);
  const melodyPool = useMemo(() => songs.filter((song) => songMatchesGenres(song, GENRE_GROUPS.melody.genres)), [songs]);
  const melodyRomanticPool = useMemo(() => songs.filter((song) => songMatchesGenres(song, GENRE_GROUPS.melodyRomantic.genres)), [songs]);
  const dancePool = useMemo(() => songs.filter((song) => songMatchesGenres(song, GENRE_GROUPS.danceElectronic.genres)), [songs]);
  const popBasedPool = useMemo(() => {
    return songs.filter((song) => {
      const matches = songMatchesGenres(song, GENRE_GROUPS.popBased.genres);
      const excluded = songMatchesGenres(song, GENRE_GROUPS.popBased.excludeGenres);
      return matches && !excluded;
    });
  }, [songs]);
  const devotionalPool = useMemo(() => songs.filter((song) => songMatchesGenres(song, GENRE_GROUPS.devotional.genres)), [songs]);
  const evergreenPool = useMemo(() => songs.filter((song) => songMatchesGenres(song, GENRE_GROUPS.evergreen.genres)), [songs]);
  const otherPool = useMemo(() => songs.filter((song) => !songMatchesGenres(song, GENRE_GROUPS.otherGenres.excludeGenres)), [songs]);
  const jazzPool = useMemo(() => songs.filter((song) => songMatchesGenres(song, GENRE_GROUPS.jazz.genres)), [songs]);

  // ───────────────────────────────────────────────────
  // MADE FOR YOU POOL (ranked by similarity, best first)
  // ───────────────────────────────────────────────────

  const madeForYouEntries = useMemo(() => {
    const counts = playCounts || {};
    const validPlayIds = Object.keys(counts).filter((id) => counts[id] > 0);

    // No listening history yet: use new releases as a discovery fallback.
    if (!validPlayIds.length && !recentlyPlayedIds.length) {
      return newReleasesPool.map((song) => ({ song, score: 1 }));
    }

    const songById = new Map(songs.map((song) => [song._id, song]));
    const profile = buildTasteProfile(songById, counts, recentlyPlayedIds);

    const scored = songs
      .map((song) => ({ song, score: scoreSongAgainstProfile(song, profile) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    // Prefer multi-attribute matches, but fall back when metadata/history is sparse.
    const highConfidence = scored.filter((entry) => entry.score > MADE_FOR_YOU_MIN_SCORE);
    return highConfidence.length >= RAIL_SIZE ? highConfidence : scored;
  }, [songs, playCounts, recentlyPlayedIds, newReleasesPool]);

  const madeForYouPool = useMemo(
    () => madeForYouEntries.map((entry) => entry.song),
    [madeForYouEntries]
  );

  // ───────────────────────────────────────────────────
  // FREQUENTLY PLAYED POOL (bypasses no-repeat rule)
  // ───────────────────────────────────────────────────

  const frequentlyPlayedPool = useMemo(() => {
    if (!playCounts || Object.keys(playCounts).length === 0) return [];
    const songById = new Map(songs.map((s) => [s._id, s]));
    const entries = [];
    Object.entries(playCounts).forEach(([id, count]) => {
      if (!count || count <= 0) return;
      const song = songById.get(id);
      if (!song) return;
      entries.push({ ...song, playCount: count });
    });
    return entries;
  }, [songs, playCounts]);

  // ───────────────────────────────────────────────────
  // SCOPED RESET CALLBACKS
  // ───────────────────────────────────────────────────

  const resetNewReleases = useCallback(() => resetPlayedSubset(newReleasesPool.map((song) => song._id)), [newReleasesPool, resetPlayedSubset]);
  const resetMadeForYou = useCallback(() => resetPlayedSubset(madeForYouPool.map((song) => song._id)), [madeForYouPool, resetPlayedSubset]);
  const resetMelody = useCallback(() => resetPlayedSubset(melodyPool.map((song) => song._id)), [melodyPool, resetPlayedSubset]);
  const resetMelodyRomantic = useCallback(() => resetPlayedSubset(melodyRomanticPool.map((song) => song._id)), [melodyRomanticPool, resetPlayedSubset]);
  const resetDance = useCallback(() => resetPlayedSubset(dancePool.map((song) => song._id)), [dancePool, resetPlayedSubset]);
  const resetPopBased = useCallback(() => resetPlayedSubset(popBasedPool.map((song) => song._id)), [popBasedPool, resetPlayedSubset]);
  const resetDevotional = useCallback(() => resetPlayedSubset(devotionalPool.map((song) => song._id)), [devotionalPool, resetPlayedSubset]);
  const resetEvergreen = useCallback(() => resetPlayedSubset(evergreenPool.map((song) => song._id)), [evergreenPool, resetPlayedSubset]);
  const resetOther = useCallback(() => resetPlayedSubset(otherPool.map((song) => song._id)), [otherPool, resetPlayedSubset]);
  const resetJazz = useCallback(() => resetPlayedSubset(jazzPool.map((song) => song._id)), [jazzPool, resetPlayedSubset]);

  // ───────────────────────────────────────────────────
  // PER-SECTION AUTO-RESET (80% EXHAUSTION → 1 DAY)
  // "Made for You" is left out: its pool overlaps other sections,
  // so auto-resetting it would reset their songs too.
  // ───────────────────────────────────────────────────

  useEffect(() => {
    if (!songs.length) return;

    const sections = [
      { key: "new-releases", pool: newReleasesPool, reset: resetNewReleases },
      { key: "melody", pool: melodyPool, reset: resetMelody },
      { key: "melody-romantic", pool: melodyRomanticPool, reset: resetMelodyRomantic },
      { key: "dance-electronic", pool: dancePool, reset: resetDance },
      { key: "pop-based", pool: popBasedPool, reset: resetPopBased },
    ];

    const now = Date.now();

    for (const { key, pool, reset } of sections) {
      if (pool.length === 0) continue;

      const playedCount = pool.filter((song) => playedIds.has(song._id)).length;

      if (playedCount < Math.ceil(pool.length * AUTO_RESET_RATIO)) {
        clearArmedAt(key);
        continue;
      }

      const armedAt = readArmedAt(key);

      if (armedAt === null) {
        writeArmedAt(key, now);
      } else if (now - armedAt >= AUTO_RESET_DELAY_MS) {
        reset();
        clearArmedAt(key);
      }
    }
  }, [
    songs, playedIds,
    newReleasesPool, melodyPool, melodyRomanticPool, dancePool, popBasedPool,
    resetNewReleases, resetMelody, resetMelodyRomantic, resetDance, resetPopBased,
  ]);

  // ───────────────────────────────────────────────────
  // INDEPENDENT SECTION RESULTS
  // ───────────────────────────────────────────────────

  const newReleasesResult = useMemo(() => pickUnplayed(newReleasesPool, RAIL_SIZE, playedIds), [newReleasesPool, playedIds, reloadKey]);

  // Keep existing cards stable during playback. When a recommendation is
  // played, remove it and fill the vacant slot using the latest taste profile.
  // Manual reload deliberately creates a fresh selection.
  const [madeForYouSeed, setMadeForYouSeed] = useState([]);
  const lastMadeForYouKeyRef = useRef(-1);

  useEffect(() => {
    const poolIds = new Set(madeForYouPool.map((song) => song._id));
    const unplayedEntries = madeForYouEntries.filter(
      (entry) => poolIds.has(entry.song._id) && !playedIds.has(entry.song._id)
    );
    const unplayedIds = new Set(unplayedEntries.map((entry) => entry.song._id));
    const currentValidPicks = madeForYouSeed.filter(
      (song) => poolIds.has(song._id) && unplayedIds.has(song._id)
    );

    const manualReload = lastMadeForYouKeyRef.current !== reloadKey;
    const poolBecameAvailable = madeForYouPool.length > 0 && lastMadeForYouKeyRef.current === -1;

    if (manualReload || poolBecameAvailable) {
      lastMadeForYouKeyRef.current = reloadKey;
      setMadeForYouSeed(pickDiverseRecommendations(unplayedEntries, RAIL_SIZE));
      return;
    }

    // If the current rail is exhausted but other eligible songs remain, start
    // a fresh selection. Otherwise preserve the cards that are still valid.
    if (currentValidPicks.length === 0 && unplayedEntries.length > 0) {
      setMadeForYouSeed(pickDiverseRecommendations(unplayedEntries, RAIL_SIZE));
      return;
    }

    const remainingIds = new Set(currentValidPicks.map((song) => song._id));
    const additions = unplayedEntries.filter((entry) => !remainingIds.has(entry.song._id));
    const missingCount = Math.max(0, RAIL_SIZE - currentValidPicks.length);

    if (missingCount > 0 && additions.length > 0) {
      const newPicks = pickDiverseRecommendations(additions, missingCount, currentValidPicks);
      const nextPicks = [...currentValidPicks, ...newPicks];
      const currentIds = madeForYouSeed.map((song) => song._id).join("|");
      const nextIds = nextPicks.map((song) => song._id).join("|");
      if (currentIds !== nextIds) setMadeForYouSeed(nextPicks);
    } else if (currentValidPicks.length !== madeForYouSeed.length) {
      setMadeForYouSeed(currentValidPicks);
    }
  }, [madeForYouEntries, madeForYouPool, playedIds, reloadKey, madeForYouSeed]);

  const madeForYouResult = useMemo(() => {
    const unplayedCount = madeForYouPool.filter((song) => !playedIds.has(song._id)).length;
    return {
      picks: madeForYouSeed,
      poolSize: madeForYouPool.length,
      exhausted: madeForYouPool.length > 0 && unplayedCount === 0,
    };
  }, [madeForYouPool, playedIds, madeForYouSeed]);

  const melodyResult = useMemo(() => pickUnplayed(melodyPool, RAIL_SIZE, playedIds), [melodyPool, playedIds, reloadKey]);
  const melodyRomanticResult = useMemo(() => pickUnplayed(melodyRomanticPool, RAIL_SIZE, playedIds), [melodyRomanticPool, playedIds, reloadKey]);
  const danceResult = useMemo(() => pickUnplayed(dancePool, RAIL_SIZE, playedIds), [dancePool, playedIds, reloadKey]);
  const popBasedResult = useMemo(() => pickUnplayed(popBasedPool, RAIL_SIZE, playedIds), [popBasedPool, playedIds, reloadKey]);
  const devotionalResult = useMemo(() => pickUnplayed(devotionalPool, RAIL_SIZE, playedIds), [devotionalPool, playedIds, reloadKey]);
  const evergreenResult = useMemo(() => pickUnplayed(evergreenPool, RAIL_SIZE, playedIds), [evergreenPool, playedIds, reloadKey]);
  const otherResult = useMemo(() => pickUnplayed(otherPool, RAIL_SIZE, playedIds), [otherPool, playedIds, reloadKey]);
  const jazzResult = useMemo(() => pickUnplayed(jazzPool, RAIL_SIZE, playedIds), [jazzPool, playedIds, reloadKey]);

  // Frequently Played: frequency-weighted shuffle, ignores playedIds on purpose.
  const frequentlyPlayedPicks = useMemo(
    () => pickByFrequencyWeight(frequentlyPlayedPool, RAIL_SIZE, 10),
    [frequentlyPlayedPool, reloadKey]
  );

  // ───────────────────────────────────────────────────
  // RECENTLY PLAYED (unchanged — global history)
  // ───────────────────────────────────────────────────

  const recentlyPlayed = useMemo(() => {
    return recentlyPlayedIds.map((id) => songs.find((song) => song._id === id)).filter(Boolean);
  }, [recentlyPlayedIds, songs]);

  // ───────────────────────────────────────────────────
  // NAVIGATION & UTILITIES
  // ───────────────────────────────────────────────────

  const goToPlayer = (songList, startIndex) => {
    if (!isOnline) {
      showNotification("Offline - go to Downloads to play", "#FF9800");
      return;
    }
    if (!songList?.length || startIndex < 0) return;
    navigate("/player", { state: { songs: songList, startIndex } });
  };

  const goToCategory = (categoryKey, item) => {
    if (!isOnline) return;
    navigate("/browse", { state: { category: categoryKey, item } });
  };

  const showNotification = (message, color) => {
    const notification = document.createElement("div");
    notification.className = "all-songs__notification";
    notification.textContent = message;
    notification.style.background = `linear-gradient(135deg, ${color}, ${color}dd)`;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 2000);
  };

  const handleAddSectionToQueue = (e, songList) => {
    e.stopPropagation();
    if (!isOnline) return;
    if (!songList?.length) return;
    const notQueued = songList.filter((song) => !queuedIds.has(song._id));
    if (notQueued.length === 0) return;
    addToPlaylist(notQueued);
    showNotification(`＋ Added ${notQueued.length} song${notQueued.length === 1 ? "" : "s"} to queue`, "#4CAF50");
  };

  // ───────────────────────────────────────────────────
  // RENDER HELPERS
  // ───────────────────────────────────────────────────

  const renderSongCard = (song, index, songList) => (
    <div
      key={song._id}
      className="all-songs__rail-card"
      onClick={() => goToPlayer(songList, index)}
      style={{
        opacity: !isOnline ? 0.45 : 1,
        transition: "opacity 0.2s ease",
        cursor: isOnline ? "pointer" : "not-allowed"
      }}
      title={!isOnline ? "Offline: Only downloaded songs can be played" : ""}
    >
      <div className="all-songs__rail-cover">
        {photos[song._id] ? (
          <img src={photos[song._id]} alt={song.title} />
        ) : (
          <div className="all-songs__image--placeholder">🎵</div>
        )}
        {typeof song.playCount === "number" && song.playCount > 0 && (
          <span className="all-songs__play-count-badge">▶ {song.playCount}</span>
        )}
      </div>
      <div className="all-songs__rail-title">{song.title}</div>
      <div className="all-songs__rail-sub">{song.artist?.name || song.singers?.[0]?.name || " "}</div>
    </div>
  );

  const renderSection = (result, key, titleNode, onReset) => {
    if (result.poolSize === 0) return null;
    const allQueued = result.picks.length > 0 && result.picks.every((song) => queuedIds.has(song._id));

    return (
      <div className="all-songs__rail-section" key={key}>
        <div className="all-songs__section-head">
          <h2 className="all-songs__section-title">{titleNode}</h2>
          {!result.exhausted && !allQueued && (
            <button
              className="all-songs__add-section-btn"
              onClick={(e) => handleAddSectionToQueue(e, result.picks)}
              title="Add this section to queue"
              style={{ display: !isOnline ? "none" : "flex" }}
            >
              <i className="fa-solid fa-plus"></i> Add all
            </button>
          )}
        </div>
        {result.exhausted ? (
          <ExhaustedPlaceholder onReset={onReset} />
        ) : (
          <Rail items={result.picks} renderItem={(song, index) => renderSongCard(song, index, result.picks)} />
        )}
      </div>
    );
  };

  // Frequently Played rail is rendered separately so it can bypass
  // the no-repeat / exhaustion / auto-reset pipeline.
  const renderFrequentlyPlayedRail = () => {
    if (frequentlyPlayedPicks.length === 0) return null;
    const allQueued = frequentlyPlayedPicks.every((song) => queuedIds.has(song._id));
    return (
      <div className="all-songs__rail-section">
        <div className="all-songs__section-head">
          <h2 className="all-songs__section-title">
            <i className="fa-solid fa-fire"></i> Frequently Played
          </h2>
          {!allQueued && isOnline && (
            <button
              className="all-songs__add-section-btn"
              onClick={(e) => handleAddSectionToQueue(e, frequentlyPlayedPicks)}
              title="Add this section to queue"
            >
              <i className="fa-solid fa-plus"></i> Add all
            </button>
          )}
        </div>
        <Rail
          items={frequentlyPlayedPicks}
          renderItem={(song, index) => renderSongCard(song, index, frequentlyPlayedPicks)}
        />
      </div>
    );
  };

  // ───────────────────────────────────────────────────
  // RENDER MAIN
  // ───────────────────────────────────────────────────

  return (
    <div className="home-sections">
      <div className="all-songs__greeting">
        <button className="all-songs__reload-btn" onClick={reloadSections} aria-label="Reload sections" title="Reload sections">
          <i className="fa-solid fa-arrows-rotate"></i> Reload
        </button>
        <p className="all-songs__eyebrow">{greeting()}</p>
        <button className="all-songs__reset-btn" onClick={resetPlayed} aria-label="Reset all played songs" title="Reset all played songs">
          <i className="fa-solid fa-rotate-left"></i> Reset all
        </button>
      </div>

      {renderSection(newReleasesResult, "new-releases", "New Releases", resetNewReleases)}
      {renderSection(madeForYouResult, "made-for-you", <><i className="fa-solid fa-wand-magic-sparkles"></i> Made for You</>, resetMadeForYou)}
      {renderFrequentlyPlayedRail()}
      {renderSection(melodyResult, GENRE_GROUPS.melody.key, <><i className={`fa-solid ${GENRE_GROUPS.melody.icon}`}></i> {GENRE_GROUPS.melody.label}</>, resetMelody)}
      {renderSection(melodyRomanticResult, GENRE_GROUPS.melodyRomantic.key, <><i className={`fa-solid ${GENRE_GROUPS.melodyRomantic.icon}`}></i> {GENRE_GROUPS.melodyRomantic.label}</>, resetMelodyRomantic)}
      {renderSection(danceResult, GENRE_GROUPS.danceElectronic.key, <><i className={`fa-solid ${GENRE_GROUPS.danceElectronic.icon}`}></i> {GENRE_GROUPS.danceElectronic.label}</>, resetDance)}
      {renderSection(popBasedResult, GENRE_GROUPS.popBased.key, <><i className={`fa-solid ${GENRE_GROUPS.popBased.icon}`}></i> {GENRE_GROUPS.popBased.label}</>, resetPopBased)}
      {renderSection(devotionalResult, GENRE_GROUPS.devotional.key, <><i className={`fa-solid ${GENRE_GROUPS.devotional.icon}`}></i> {GENRE_GROUPS.devotional.label}</>, resetDevotional)}
      {renderSection(evergreenResult, GENRE_GROUPS.evergreen.key, <><i className={`fa-solid ${GENRE_GROUPS.evergreen.icon}`}></i> {GENRE_GROUPS.evergreen.label}</>, resetEvergreen)}
      {renderSection(otherResult, GENRE_GROUPS.otherGenres.key, <><i className={`fa-solid ${GENRE_GROUPS.otherGenres.icon}`}></i> {GENRE_GROUPS.otherGenres.label}</>, resetOther)}
      {renderSection(jazzResult, GENRE_GROUPS.jazz.key, "Jazz", resetJazz)}

      {recentlyPlayed.length > 0 && (
        <div className="all-songs__rail-section">
          <div className="all-songs__section-head">
            <h2 className="all-songs__section-title">Recently played</h2>
            {!recentlyPlayed.every((song) => queuedIds.has(song._id)) && isOnline && (
              <button className="all-songs__add-section-btn" onClick={(e) => handleAddSectionToQueue(e, recentlyPlayed)} title="Add this section to queue">
                <i className="fa-solid fa-plus"></i> Add all
              </button>
            )}
          </div>
          <Rail items={recentlyPlayed} renderItem={(song, index) => renderSongCard(song, index, recentlyPlayed)} />
        </div>
      )}

      {queue.length > 0 && (
        <div className="all-songs__rail-section">
          <h2 className="all-songs__section-title">Continue listening</h2>
          <Rail items={queue.slice(0, 8)} renderItem={(song, index) => renderSongCard(song, index, queue)} />
        </div>
      )}

      {playlists.length > 0 && (
        <div className="all-songs__playlists">
          <h2 className="all-songs__section-title">Featured Playlists</h2>
          <div className="all-songs__playlist-container">
            {playlists.map((playlist) => (
              <Link
                key={playlist._id}
                to={`/user-playlists/${playlist._id}`}
                className="all-songs__playlist-card"
                style={{ opacity: !isOnline ? 0.45 : 1, pointerEvents: !isOnline ? "none" : "auto" }}
              >
                <div className="all-songs__playlist-cover">
                  {playlist.coverImage ? (
                    <img src={playlist.coverImage} alt={playlist.name} className="all-songs__playlist-image" />
                  ) : (
                    <div className="all-songs__playlist-placeholder">🎵</div>
                  )}
                </div>
                <div className="all-songs__playlist-name">{playlist.name}</div>
                <div className="all-songs__playlist-count">{playlist.songs?.length || 0} songs</div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {CATEGORY_RAILS.map((rail) => {
        const items = filterOptions?.[rail.dataKey] || [];
        if (items.length === 0) return null;
        return (
          <div className="all-songs__rail-section" key={rail.key}>
            <div className="all-songs__section-head">
              <h2 className="all-songs__section-title">
                <i className={`fa-solid ${rail.icon}`}></i> {rail.label}
              </h2>
              <button
                className="all-songs__see-all"
                onClick={() => goToCategory(rail.key)}
                style={{ display: !isOnline ? "none" : "block" }}
              >
                See all
              </button>
            </div>
            <Rail
              items={items.slice(0, 12)}
              renderItem={(item) => (
                <div
                  key={item._id}
                  className="all-songs__pill-card"
                  onClick={() => goToCategory(rail.key, item)}
                  style={{ opacity: !isOnline ? 0.45 : 1, pointerEvents: !isOnline ? "none" : "auto" }}
                >
                  <div className="all-songs__pill-cover">
                    {item.photo || item.imageUrl ? (
                      <img src={item.photo || item.imageUrl} alt={item.name} />
                    ) : (
                      <i className={`fa-solid ${rail.icon}`}></i>
                    )}
                  </div>
                  <span>{item.name}</span>
                </div>
              )}
            />
          </div>
        );
      })}
    </div>
  );
}