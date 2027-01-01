/* Baseball-Reference — Satchel Paige (Static SPA + Local data/ Loader) */
(function () {
  "use strict";

  const DIV_ORDER_AL = ["AL East", "AL North", "AL South", "AL West"];
  const DIV_ORDER_NL = ["NL East", "NL North", "NL South", "NL West"];
  const ALL_DIVS = DIV_ORDER_AL.concat(DIV_ORDER_NL);

  const STATE = {
    index: null,            // { world, current_season, seasons: [], franchises: [], franchise_records_archive: {} }
    seasonsCache: {},       // seasonNum -> { season, dh_mode, teams, batting, pitching, fielding, fielding_ext }
    history: {},            // almanac, awards, playoffs, franchises_history, standings_s67, ballparks, records
    dhEraFilter: "ALL",     // ALL | UNIVERSAL | SPLIT
    recordsScope: "career", // career | season
    recordsFid: "ALL",      // ALL | <fid>
    recordsQual: true,      // true | false
    recordsExpand: null,    // { cat, key } | null
    recordsCache: {},       // memoized aggregation cache
    playerMode: "reg",      // reg | po
    leagueCtxCache: {},     // seasonNum -> league totals & black-ink leaders
    dataVersion: 1,
    activeSeason: 68,
    leagueFilter: "ALL",    // ALL | AL | NL
    teamTab: "overview",    // overview | batting | pitching | fielding | catching
    seasonTab: "standings", // standings | batting | pitching | fielding
    playerAZ: "ALL",
    sortState: {},          // tableId -> { key, dir }
    playerIndex: null,      // built lazily across loaded seasons
    loadedFromLocal: false,
    compiledManifest: null,     // data/compiled/manifest.json when pre-computed
    compiledSearch: null,       // data/compiled/search_index.json
    compiledRecords: null,      // data/compiled/records.json
    compiledPlayerBuckets: {},  // bucket ('a'..'z'|'other') -> map
    compiledTeams: {},          // fid -> pre-computed franchise history
    ratingsData: null,          // data/ratings/ratings_history.json
    projectionsData: null,      // data/ratings/projections.json
    projectionsLoaded: false,
    prospectsData: null,        // data/ratings/prospects_index.json
    prospectsLoaded: false,
    playerViewTab: "stats",     // "stats" | "ratings"
    playerViewSlug: null,
    teamViewTab: "stats",       // "stats" | "milb"
    teamViewKey: null,
    teamMilbLevel: "ALL",       // ALL | AAA | AA | High A | Low A | Rookie
    teamMilbRole: "B",          // B | P | SP | RP
    awardsTab: "major",         // major | seasonal | leaders | titles
    awardsSeason: null,         // null = newest season with GG/SS/AS rows
    awardsTitleLg: "MLB",       // MLB | AL | NL
    awardsLeaderSort: "total",  // total | mvp | cy | roy | fm | gg | ss | as
    awardsFrSort: "total",      // total | ws | mvp | cy | roy | fm | gg | ss | as
    awardsTitlesCache: null,    // cached yearly titles & triple crowns
    awardsHofSort: "season",    // season | name | pos | team
    hofData: null,              // data/history/hall_of_fame.json
    hofLoaded: false,
    hofPromise: null,
    prospectFilters: {
      level: "MILB",            // MILB | ALL | AAA | AA | High A | Low A | Rookie | ML
      role: "B",                // B | P | SP | RP
      maxAge: "",
      pos: "ALL",
      fid: "ALL",
      excludeKC: true,
      flagFilter: "ALL",        // ALL | DITR | TC | EVER_TC | FA | IFA | IFA_POOL
      intlBudget: null,         // null = auto-read KC INTL scouting budget (M$), fallback 12
      sortKey: null,
      sortDir: -1,
      page: 0,
    },
    ratingsLoaded: false,
    ratingsMode: "summary",     // summary | events
    ratingsTab: "current",      // current | projected
    ratingsGroup: "batting",    // batting | pitching | general
    ratingsFid: "ALL",
    ratingsSearch: "",
    ratingsUnder27: false,
    budgetsData: null,          // data/budgets/budgets_history.json
    budgetsLoaded: false,
    coachesIndex: null,         // data/coaches/index.json
    coachesIndexLoaded: false,
    coachesSnapshots: {},       // seasonNum -> flat stint rows
    coachesHistory: null,       // data/coaches/coaches_history.json
    coachesHistoryLoaded: false,
    coachesSeason: null,        // null (latest) | "ALL" | number
    coachesFid: "ALL",
    coachesLevel: "ALL",
    coachesRole: "ALL",
    coachesSearch: "",
    featsLevel: "ML",           // ML | ALL
    boxscoresIndex: null,       // data/boxscores/index.json
    boxscoresIndexLoaded: false,
    boxscoresCache: {},         // seasonNum -> { season, summary, players } | null
    boxscoreGamesCache: {},     // seasonNum -> games map/array | null
    bsPlayerTab: "auto",        // auto | batting | pitching | fielding
  };

  /* ---------------- Utilities ---------------- */
  function esc(v) {
    if (v === null || v === undefined) return "";
    return String(v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function hasVal(v) {
    return v !== null && v !== undefined && v !== "";
  }

  function num(v, fallback) {
    if (!hasVal(v)) return fallback !== undefined ? fallback : 0;
    const n = Number(v);
    return isNaN(n) ? (fallback !== undefined ? fallback : 0) : n;
  }

  function fmtInt(v) {
    if (!hasVal(v)) return "—";
    const n = Number(v);
    return isNaN(n) ? "—" : Math.round(n).toLocaleString("en-US");
  }

  function fmtRate(v, dec) {
    if (!hasVal(v)) return "—";
    const n = Number(v);
    if (isNaN(n)) return "—";
    const s = n.toFixed(dec === undefined ? 3 : dec);
    return (n >= 0 && n < 1 && dec !== 2) ? s.replace(/^0/, "") : s;
  }

  function fmtDec(v, dec) {
    if (!hasVal(v)) return "—";
    const n = Number(v);
    return isNaN(n) ? "—" : n.toFixed(dec === undefined ? 2 : dec);
  }

  function ipToThirds(val, ipStr) {
    const s = ipStr ? String(ipStr).trim() : (hasVal(val) ? String(val).trim() : "");
    if (!s) return 0;
    if (ipStr && /^\d+\.[012]$/.test(s)) {
      const parts = s.split(".");
      return parseInt(parts[0], 10) * 3 + parseInt(parts[1], 10);
    }
    const n = Number(s);
    if (isNaN(n)) return 0;
    const whole = Math.floor(n + 1e-9);
    const frac = n - whole;
    if (Math.abs(frac - 0.1) < 0.015 && !ipStr) return whole * 3 + 1;
    if (Math.abs(frac - 0.2) < 0.015 && !ipStr) return whole * 3 + 2;
    return Math.round(n * 3);
  }

  function thirdsToIpStr(thirds) {
    const t = Math.max(0, Math.round(thirds));
    return `${Math.floor(t / 3)}.${t % 3}`;
  }

  function slugify(name) {
    return String(name || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  function lastNameInitial(name) {
    const parts = String(name || "").trim().split(/\s+/);
    const last = parts.length ? parts[parts.length - 1] : name;
    const ch = (last || "?").charAt(0).toUpperCase();
    return /^[A-Z]$/.test(ch) ? ch : "#";
  }

  function padSeason2(n) {
    const s = String(Number(n));
    return s.length < 2 ? "0" + s : s;
  }

  function toFranchiseArray(val) {
    const mapOne = (f, fallbackKey) => {
      if (!f || typeof f !== "object") {
        const fk = String(fallbackKey || f || "");
        return { fid: Number(fk) || fk, abbr: String(f || fk), name: String(f || fk), lg: "", div: "", owner: "" };
      }
      const fidVal = f.fid !== undefined ? f.fid : (f.franchise_id !== undefined ? f.franchise_id : (f.id !== undefined ? f.id : (fallbackKey !== undefined ? (Number(fallbackKey) || fallbackKey) : "")));
      const abbr = f.abbr || f.current_abbr || f.team || String(fidVal);
      const name = f.name || f.current_team_name || f.team_name || abbr || String(fidVal);
      const owner = f.owner || f.current_owner || "";
      return {
        ...f,
        fid: fidVal,
        abbr,
        name,
        lg: f.lg || f.league || "",
        div: f.div || f.division || "",
        owner,
      };
    };
    if (!val) return [];
    if (Array.isArray(val)) return val.filter(Boolean).map(f => mapOne(f));
    if (typeof val === "object") return Object.keys(val).map(k => mapOne(val[k], k));
    return [];
  }

  function toSeasonArray(val) {
    const mapOne = (s, fallbackKey) => {
      if (s && typeof s === "object") {
        const keyNum = fallbackKey !== undefined ? Number(String(fallbackKey).replace(/^s/i, "")) : NaN;
        const sn = Number(s.season !== undefined ? s.season : (s.year !== undefined ? s.year : keyNum));
        if (isNaN(sn)) return null;
        const rawPath = s.path || s.file || `seasons/s${padSeason2(sn)}.json`;
        const cleanPath = String(rawPath).replace(/^\.?\/?data\//i, "").replace(/^\/+/, "");
        return { ...s, season: sn, path: cleanPath, file: cleanPath };
      }
      const keyNum = fallbackKey !== undefined ? Number(String(fallbackKey).replace(/^s/i, "")) : NaN;
      const sn = !isNaN(keyNum) ? keyNum : Number(String(s).replace(/^s/i, ""));
      if (isNaN(sn)) return null;
      const rawPath = (typeof s === "string" && s.toLowerCase().endsWith(".json")) ? s : `seasons/s${padSeason2(sn)}.json`;
      const cleanPath = String(rawPath).replace(/^\.?\/?data\//i, "").replace(/^\/+/, "");
      return { season: sn, path: cleanPath, file: cleanPath };
    };
    if (!val) return [];
    if (Array.isArray(val)) return val.map(s => mapOne(s)).filter(Boolean);
    if (typeof val === "object") return Object.keys(val).map(k => mapOne(val[k], k)).filter(Boolean);
    return [];
  }

  function normalizeLoadedIndex(idx) {
    if (!idx || typeof idx !== "object") {
      return { world: "Satchel Paige", current_season: 68, seasons: [], franchises: [] };
    }
    const rawSeasons = idx.seasons || idx.available_seasons || idx.season_files || idx.completed_seasons || [];
    const seasons = toSeasonArray(rawSeasons).sort((a, b) => Number(b.season) - Number(a.season));
    const franchises = toFranchiseArray(idx.franchises);
    const cur = Number(idx.current_season || (seasons[0] && seasons[0].season) || 68);
    const world = idx.world || (idx.meta && idx.meta.world) || "Satchel Paige";
    return { ...idx, world, current_season: cur, seasons, franchises };
  }

  const CANONICAL_ABBR_BY_FID = {
    "4770": "SYR", "4771": "NY1", "4772": "MIL", "4773": "HAR", "4774": "AUS", "4775": "SA",
    "4776": "LR", "4777": "TEX", "4778": "KC", "4779": "FLA", "4780": "SJU", "4781": "BAL",
    "4782": "TOK", "4783": "SCZ", "4784": "TUC", "4785": "TAC", "4786": "IA", "4787": "BUF",
    "4788": "DET", "4789": "AUG", "4790": "MC", "4791": "ATL", "4792": "MNT", "4793": "CHR",
    "4794": "PHI", "4795": "RIC", "4796": "NOR", "4797": "PIT", "4798": "SAC", "4799": "VC",
    "4800": "OMA", "4801": "SD",
  };

  function getCanonicalAbbr(fid, fallback) {
    const fStr = String(fid !== undefined && fid !== null ? fid : "").trim();
    if (fStr && CANONICAL_ABBR_BY_FID[fStr]) return CANONICAL_ABBR_BY_FID[fStr];
    const fh = STATE.history && STATE.history.franchises_history;
    if (fh && fh.franchises && fStr) {
      const fObj = Array.isArray(fh.franchises)
        ? fh.franchises.find(x => x && String(x.fid) === fStr)
        : fh.franchises[fStr];
      if (fObj && (fObj.current_abbr || fObj.abbr)) return String(fObj.current_abbr || fObj.abbr);
    }
    const list = toFranchiseArray(STATE.index && STATE.index.franchises);
    if (fStr) {
      const idxObj = list.find(x => String(x.fid) === fStr);
      if (idxObj && idxObj.abbr) return String(idxObj.abbr);
    }
    return fallback ? String(fallback) : fStr;
  }

  function getFranchise(fid) {
    const fStr = String(fid);
    const list = toFranchiseArray(STATE.index && STATE.index.franchises);
    for (let i = 0; i < list.length; i++) {
      if (String(list[i].fid) === fStr) {
        return { ...list[i], abbr: getCanonicalAbbr(fStr, list[i].abbr || fStr) };
      }
    }
    return { fid: Number(fid) || fid, abbr: getCanonicalAbbr(fStr, fStr), name: fStr, lg: "", div: "", owner: "" };
  }

  function getLoadedSeasonsDesc() {
    const fromIdx = toSeasonArray(STATE.index && STATE.index.seasons).map(s => Number(s.season)).filter(n => !isNaN(n));
    const fromCache = Object.keys(STATE.seasonsCache || {}).map(Number).filter(n => !isNaN(n));
    return Array.from(new Set([...fromIdx, ...fromCache])).sort((a, b) => b - a);
  }

  /* ---------------- Data Loading ---------------- */
  function unpackRows(val) {
    if (Array.isArray(val)) return val;
    if (val && Array.isArray(val.c) && Array.isArray(val.r)) {
      const cols = val.c, rows = val.r, len = cols.length;
      const out = new Array(rows.length);
      for (let i = 0; i < rows.length; i++) {
        const arr = rows[i];
        const obj = {};
        for (let j = 0; j < len; j++) {
          if (arr[j] !== null && arr[j] !== undefined) obj[cols[j]] = arr[j];
        }
        out[i] = obj;
      }
      return out;
    }
    return [];
  }

  function unpackSeasonObj(s) {
    if (!s) return s;
    return {
      season: s.season,
      dh_mode: s.dh_mode,
      teams: s.teams || {},
      batting: unpackRows(s.batting),
      pitching: unpackRows(s.pitching),
      fielding: unpackRows(s.fielding),
      fielding_ext: unpackRows(s.fielding_ext),
    };
  }

  async function loadCompiledRecords() {
    if (!STATE.compiledManifest) return null;
    if (STATE.compiledRecords) return STATE.compiledRecords;
    try {
      const r = await fetch("data/compiled/records.json");
      if (r && r.ok) {
        STATE.compiledRecords = await r.json();
        return STATE.compiledRecords;
      }
    } catch (e) {}
    return null;
  }

  async function loadCompiledPlayerBucket(slug) {
    if (!STATE.compiledManifest) return null;
    const s = String(slug || "").toLowerCase();
    const bk = (s && s[0] >= "a" && s[0] <= "z") ? s[0] : "other";
    if (STATE.compiledPlayerBuckets[bk]) return STATE.compiledPlayerBuckets[bk];
    try {
      const r = await fetch(`data/compiled/players/${bk}.json`);
      if (r && r.ok) {
        STATE.compiledPlayerBuckets[bk] = await r.json();
        return STATE.compiledPlayerBuckets[bk];
      }
    } catch (e) {}
    return null;
  }

  async function loadCompiledTeam(fid) {
    if (!STATE.compiledManifest) return null;
    const key = String(fid);
    if (STATE.compiledTeams[key]) return STATE.compiledTeams[key];
    try {
      const r = await fetch(`data/compiled/teams/${key}.json`);
      if (r && r.ok) {
        STATE.compiledTeams[key] = await r.json();
        return STATE.compiledTeams[key];
      }
    } catch (e) {}
    return null;
  }

  async function boot() {
    try {
      if (window.__BREF_EMBEDDED__) {
        STATE.index = normalizeLoadedIndex(window.__BREF_EMBEDDED__.index);
        const sc = window.__BREF_EMBEDDED__.seasons || {};
        Object.keys(sc).forEach(k => {
          STATE.seasonsCache[Number(k)] = unpackSeasonObj(sc[k]);
        });
        if (window.__BREF_EMBEDDED__.history) STATE.history = window.__BREF_EMBEDDED__.history;
        STATE.activeSeason = STATE.index.current_season || getLoadedSeasonsDesc()[0] || 68;
        populateGlobalSeasonSelect();
        bindEvents();
        await handleRoute();
        return;
      }
    } catch (bootErr) {
      const c = document.getElementById("content");
      if (c) c.innerHTML = `<div class="empty-note">Startup error: ${esc(bootErr && bootErr.message ? bootErr.message : bootErr)}</div>`;
      return;
    }

    // Fast-path: silently probe pre-computed data/compiled/manifest.json (404-safe fallback)
    try {
      const mResp = await fetch("data/compiled/manifest.json");
      if (mResp && mResp.ok) {
        STATE.compiledManifest = await mResp.json();
        try {
          const sResp = await fetch("data/compiled/search_index.json");
          if (sResp && sResp.ok) STATE.compiledSearch = await sResp.json();
        } catch (e) {}
      }
    } catch (e) {}

    try {
      let resp = await fetch("data/index.json");
      if (!resp.ok) resp = await fetch("index.json");
      if (!resp.ok) throw new Error("Unable to load data/index.json");
      STATE.index = normalizeLoadedIndex(await resp.json());
      STATE.activeSeason = STATE.index.current_season || getLoadedSeasonsDesc()[0] || 68;
      populateGlobalSeasonSelect();
      await ensureSeasonLoaded(STATE.activeSeason);
      bindEvents();
      handleRoute();
    } catch (err) {
      const content = document.getElementById("content");
      if (content) {
        content.innerHTML = `<div class="empty-note">Could not load <code>data/index.json</code>. Host this folder with a local web server or click <strong>Load data/</strong> in the top bar to select your local JSON files.</div>`;
      }
      bindEvents();
    }
  }

  async function ensureSeasonLoaded(seasonNum) {
    const s = Number(seasonNum);
    if (STATE.seasonsCache[s]) return STATE.seasonsCache[s];
    if (STATE.loadedFromLocal) return null;
    const meta = toSeasonArray(STATE.index && STATE.index.seasons).find(x => Number(x.season) === s);
    const pad2 = padSeason2(s);
    const candidates = [];
    if (meta && (meta.path || meta.file)) {
      const rel = String(meta.path || meta.file).replace(/^\.?\/?data\//i, "").replace(/^\/+/, "");
      candidates.push("data/" + rel);
    }
    candidates.push(`data/seasons/s${pad2}.json`);
    candidates.push(`data/seasons/s${s}.json`);
    candidates.push(`data/s${pad2}.json`);
    candidates.push(`data/s${s}.json`);
    const seen = new Set();
    for (const url of candidates) {
      if (seen.has(url)) continue;
      seen.add(url);
      try {
        const resp = await fetch(url);
        if (!resp.ok) continue;
        const raw = await resp.json();
        const hasNestedTeams = raw && raw.teams && typeof raw.teams === "object" && !Array.isArray(raw.teams)
          && Object.values(raw.teams).some(t => t && ((t.merged && ((t.merged.batting && t.merged.batting.length) || (t.merged.pitching && t.merged.pitching.length) || (t.merged.fielding && t.merged.fielding.length))) || (t.tables && Object.keys(t.tables).length > 0)));
        const norm = (!hasNestedTeams && raw && (raw.batting || raw.pitching || raw.fielding) && !Array.isArray(raw.teams))
          ? raw
          : normalizeExternalSeason(raw, s);
        if (norm && norm.teams) {
          const needsBackfill = Object.values(norm.teams).some(t => t && (!t.lg || !t.div || (num(t.w) + num(t.l)) === 0));
          if (needsBackfill) {
            try {
              const fh = await ensureHistoryLoaded("franchises_history");
              const fhMap = {};
              if (fh && fh.franchises) {
                if (Array.isArray(fh.franchises)) fh.franchises.forEach(x => { if (x && x.fid !== undefined) fhMap[String(x.fid)] = x; });
                else if (typeof fh.franchises === "object") Object.keys(fh.franchises).forEach(k => { fhMap[String(k)] = fh.franchises[k]; });
              }
              Object.keys(norm.teams).forEach(fid => {
                const t = norm.teams[fid];
                if (!t) return;
                const fr = getFranchise(fid) || {};
                const h = (fhMap[fid] && fhMap[fid].history_by_season && fhMap[fid].history_by_season[String(s)]) || {};
                if (!t.name || t.name === fid) t.name = h.team_name || fr.name || t.name;
                const hDiv = (typeof h.division === "string" && h.division) ? h.division : ((typeof h.div === "string" && h.div) ? h.div : "");
                const fDiv = (fhMap[fid] && typeof fhMap[fid].div === "string") ? fhMap[fid].div : "";
                if (!t.lg) t.lg = h.lg || (fhMap[fid] && fhMap[fid].lg) || fr.lg || "";
                if (!t.div || typeof t.div !== "string") t.div = hDiv || fDiv || fr.div || "";
                if (!t.lg && t.div) t.lg = /^AL/i.test(t.div) ? "AL" : (/^NL/i.test(t.div) ? "NL" : "");
                if (t.lg && t.div && !/^(AL|NL)\s/i.test(t.div)) t.div = `${t.lg} ${t.div}`;
                if (!t.owner) t.owner = h.owner || fr.owner || "";
                if ((num(t.w) + num(t.l)) === 0 && (hasVal(h.w) || hasVal(h.l))) {
                  t.w = num(h.w, 0); t.l = num(h.l, 0);
                  t.g = hasVal(h.g) ? num(h.g) : (t.w + t.l);
                  t.pct = t.g > 0 ? t.w / t.g : 0;
                }
                if (!hasVal(t.r) && hasVal(h.r)) t.r = num(h.r);
                if (!hasVal(t.ra) && hasVal(h.ra)) t.ra = num(h.ra);
              });
              const fillLg = (rows) => {
                if (!Array.isArray(rows)) return;
                rows.forEach(r => {
                  if (!r) return;
                  if (r.fid !== undefined) r.team = getCanonicalAbbr(r.fid, r.team);
                  if (!r.lg && r.fid !== undefined && norm.teams[String(r.fid)]) {
                    r.lg = norm.teams[String(r.fid)].lg || "";
                  }
                });
              };
              fillLg(norm.batting); fillLg(norm.pitching); fillLg(norm.fielding); fillLg(norm.fielding_ext);
            } catch (_) {}
          }
        }
        STATE.seasonsCache[s] = norm;
        STATE.playerIndex = null;
        STATE.recordsCache = {};
        return norm;
      } catch (_) {
        // try next fallback path
      }
    }
    return null;
  }

  async function ensureAllSeasonsLoaded() {
    const list = getLoadedSeasonsDesc();
    const missing = list.filter(s => !STATE.seasonsCache[s]);
    if (!missing.length || STATE.loadedFromLocal) return;
    await Promise.all(missing.map(s => ensureSeasonLoaded(s)));
  }

  async function ensureHistoryLoaded(key) {
    if (STATE.history && STATE.history[key]) return STATE.history[key];
    if (window.__BREF_EMBEDDED__ && window.__BREF_EMBEDDED__.history && window.__BREF_EMBEDDED__.history[key]) {
      STATE.history[key] = window.__BREF_EMBEDDED__.history[key];
      return STATE.history[key];
    }
    const rel = (STATE.index && STATE.index.history_files && STATE.index.history_files[key]) || `history/${key}.json`;
    try {
      const resp = await fetch("data/" + rel);
      if (!resp.ok) return null;
      const obj = await resp.json();
      STATE.history[key] = obj;
      return obj;
    } catch (_) {
      return null;
    }
  }

  async function loadPlayerProfileForPage(pObj, slug) {
    if (!STATE.history) STATE.history = {};
    // 1. Already loaded full/embedded single-file player_profiles.json
    if (STATE.history.player_profiles) {
      return lookupPlayerProfile(STATE.history.player_profiles, pObj, slug);
    }
    if (window.__BREF_EMBEDDED__ && window.__BREF_EMBEDDED__.history && window.__BREF_EMBEDDED__.history.player_profiles) {
      STATE.history.player_profiles = window.__BREF_EMBEDDED__.history.player_profiles;
      return lookupPlayerProfile(STATE.history.player_profiles, pObj, slug);
    }
    // 2. Try sharded player_profiles/index.json (lazy-loads only 1 tiny shard per player)
    if (STATE.history._profileIndex === undefined) {
      try {
        const resp = await fetch("data/history/player_profiles/index.json");
        STATE.history._profileIndex = resp.ok ? await resp.json() : false;
      } catch (_) {
        STATE.history._profileIndex = false;
      }
    }
    const pIdx = STATE.history._profileIndex;
    if (pIdx && pIdx.sharded && pIdx.key_map) {
      const candidates = [];
      if (pObj && pObj.pid) candidates.push(String(pObj.pid));
      if (slug) candidates.push(String(slug));
      if (pObj && pObj.name) {
        candidates.push(slugify(pObj.name));
        candidates.push(String(pObj.name));
        candidates.push(String(pObj.name).toLowerCase());
      }
      let shardFile = null;
      for (const k of candidates) {
        if (pIdx.key_map[k]) {
          shardFile = pIdx.key_map[k];
          break;
        }
      }
      if (!shardFile) return null;
      if (!STATE.history._profileShards) STATE.history._profileShards = {};
      if (!STATE.history._profileShards[shardFile]) {
        try {
          const sResp = await fetch("data/history/player_profiles/" + shardFile);
          STATE.history._profileShards[shardFile] = sResp.ok ? await sResp.json() : false;
        } catch (_) {
          STATE.history._profileShards[shardFile] = false;
        }
      }
      const shardData = STATE.history._profileShards[shardFile];
      return shardData ? lookupPlayerProfile(shardData, pObj, slug) : null;
    }
    // 3. Fallback to single data/history/player_profiles.json (graceful null on 404)
    if (STATE.history._profileSingleMissing) return null;
    const ppData = await ensureHistoryLoaded("player_profiles");
    if (!ppData) {
      STATE.history._profileSingleMissing = true;
      return null;
    }
    return lookupPlayerProfile(ppData, pObj, slug);
  }

  function parseProfileCard(prof) {
    const out = { kv: {}, contractRows: [] };
    if (!prof || typeof prof !== "object") return out;

    const addKv = (k, v) => {
      if (!hasVal(k) || !hasVal(v)) return;
      const key = String(k).trim().replace(/:+$/, "").toLowerCase();
      const val = String(v).trim();
      if (!key || !val || val === "—") return;
      if (!out.kv[key]) out.kv[key] = val;
    };

    const parseKvRow = (row) => {
      if (!row || typeof row !== "object") return;
      const entries = Object.entries(row);
      // JS sorts integer-like keys ("10", "29") before string keys ("Age:", "Salary:").
      // Partition into colon-suffixed label pairs and value pairs so order never matters:
      const labelPairs = entries.filter(([k]) => String(k).trim().endsWith(":"));
      const valuePairs = entries.filter(([k]) => !String(k).trim().endsWith(":"));
      if (labelPairs.length && labelPairs.length === valuePairs.length) {
        // Re-order valuePairs if JS hoisted integer key (e.g. "10" for Pro Years) ahead of "-" or "$..." (Salary)
        if (labelPairs.length === 2 && labelPairs[0][0].toLowerCase().startsWith("salary")) {
          const v0 = String(valuePairs[0][0]);
          const v1 = String(valuePairs[1][0]);
          if (/^\d+$/.test(v0) && (v1 === "-" || v1.includes("$"))) {
            valuePairs.reverse();
          }
        }
        for (let i = 0; i < labelPairs.length; i++) {
          const [lk, lv] = labelPairs[i];
          const [vk, vv] = valuePairs[i];
          addKv(lk, vk);
          addKv(lv, vv);
        }
        return;
      }
      for (const [k, v] of entries) addKv(k, v);
    };

    const draft = prof.draft;
    if (draft && Array.isArray(draft.rows)) {
      draft.rows.forEach(parseKvRow);
    }

    const rawContracts = prof.contracts || prof.salaries || prof.salary_history || [];
    if (Array.isArray(rawContracts)) {
      rawContracts.forEach(row => {
        if (!row || typeof row !== "object") return;
        const hasSeason = hasVal(row.Season) || hasVal(row.season) || hasVal(row.year);
        const hasAmount = hasVal(row.Amount) || hasVal(row.amount) || hasVal(row.salary) || hasVal(row.Salary);
        if (hasSeason || (hasAmount && (hasVal(row.Franchise) || hasVal(row.franchise) || hasVal(row.team) || hasVal(row.Team)))) {
          out.contractRows.push({
            season: row.Season ?? row.season ?? row.year ?? "",
            team: row.Franchise ?? row.franchise ?? row.team ?? row.Team ?? "",
            fid: row.fid ?? null,
            owner: row.Owner ?? row.owner ?? "",
            type: row.Type ?? row.type ?? row.status ?? row.notes ?? "",
            amount: row.Amount ?? row.amount ?? row.salary ?? row.Salary ?? "",
            date: row.Date ?? row.date ?? "",
          });
        } else {
          parseKvRow(row);
        }
      });
    }
    return out;
  }

  async function ensurePlayoffsIndexLoaded() {
    if (STATE.playoffsIndex !== undefined) return STATE.playoffsIndex;
    try {
      const resp = await fetch("data/playoffs/index.json");
      STATE.playoffsIndex = resp.ok ? await resp.json() : false;
    } catch (_) {
      STATE.playoffsIndex = false;
    }
    return STATE.playoffsIndex;
  }

  async function ensurePlayoffSeasonLoaded(seasonNum) {
    const s = Number(seasonNum);
    if (!isFinite(s) || s <= 0) return null;
    if (!STATE.playoffsBySeason) STATE.playoffsBySeason = {};
    if (STATE.playoffsBySeason[s] !== undefined) return STATE.playoffsBySeason[s];
    const pad = s < 10 ? `0${s}` : `${s}`;
    try {
      const resp = await fetch(`data/playoffs/p${pad}.json`);
      STATE.playoffsBySeason[s] = resp.ok ? await resp.json() : null;
    } catch (_) {
      STATE.playoffsBySeason[s] = null;
    }
    return STATE.playoffsBySeason[s];
  }

  function normalizePoStatRow(r, seasonNum, fid, abbr, lg) {
    const out = Object.assign({}, r);
    out.season = Number(seasonNum);
    out.fid = String(fid);
    out.team = getCanonicalAbbr(fid, abbr || r.team || r.abbr || "");
    out.lg = lg || r.lg || "";
    out.player = r._player_name || r.Player || r.player || "";
    out.pid = String(r._player_id || r.pid || "");
    if (!hasVal(out.pos) && hasVal(r.Pos)) out.pos = r.Pos;
    if (!hasVal(out.G) && hasVal(r.GP)) out.G = r.GP;
    if (!hasVal(out.GP) && hasVal(r.G)) out.GP = r.G;
    if (hasVal(r.IP) && !hasVal(out.IP_str)) out.IP_str = String(r.IP);
    return out;
  }

  function extractPlayoffTeamTables(poSeasonData, fid) {
    if (!poSeasonData || !poSeasonData.teams) return null;
    const t = poSeasonData.teams[String(fid)] || poSeasonData.teams[Number(fid)];
    if (!t) return null;
    const m = t.merged || {};
    const tb = t.tables || {};
    return {
      team_name: t.team_name || getCanonicalTeamName(fid),
      abbr: getCanonicalAbbr(fid, t.abbr || ""),
      lg: t.lg || "",
      rounds: Array.isArray(t.playoff_rounds) ? t.playoff_rounds : [],
      batting: Array.isArray(m.batting) ? m.batting : (Array.isArray(tb.batting_totals) ? tb.batting_totals : []),
      pitching: Array.isArray(m.pitching) ? m.pitching : (Array.isArray(tb.pitching_totals) ? tb.pitching_totals : []),
      fielding: Array.isArray(m.fielding) ? m.fielding : (Array.isArray(tb.fielding_totals) ? tb.fielding_totals : []),
    };
  }

  function renderPoBattingTable(rows, showSeason) {
    if (!rows || !rows.length) return `<div class="empty-note" style="margin-bottom:12px;">No postseason batting rows recorded.</div>`;
    const body = rows.map(r => {
      const nm = r._player_name || r.Player || "";
      const sl = slugify(nm);
      const firstCol = showSeason
        ? `<td class="center"><a href="#/playoffs/season/${r._season}"><strong>S${r._season}</strong></a></td><td class="left"><a href="#/teams/${r._fid}/${r._season}">${esc(r._team || "")}</a></td>`
        : `<td class="left"><a href="#/players/${esc(sl)}"><strong>${esc(nm)}</strong></a></td>`;
      return `<tr>${firstCol}
        <td>${esc(r.G || "0")}</td><td>${esc(r.PA || "0")}</td><td>${esc(r.AB || "0")}</td>
        <td>${esc(r.R || "0")}</td><td>${esc(r.H || "0")}</td><td>${esc(r["2B"] || "0")}</td>
        <td>${esc(r["3B"] || "0")}</td><td>${esc(r.HR || "0")}</td><td>${esc(r.RBI || "0")}</td>
        <td>${esc(r.BB || "0")}</td><td>${esc(r.SO || "0")}</td><td>${esc(r.SB || "0")}</td>
        <td>${esc(r.AVG || "—")}</td><td>${esc(r.OBP || "—")}</td><td>${esc(r.SLG || "—")}</td><td><strong>${esc(r.OPS || "—")}</strong></td>
      </tr>`;
    }).join("");
    const headFirst = showSeason ? `<th class="center">Season</th><th class="left">Team</th>` : `<th class="left">Player</th>`;
    return `<div class="table-wrap"><table class="stats"><thead><tr>${headFirst}<th>G</th><th>PA</th><th>AB</th><th>R</th><th>H</th><th>2B</th><th>3B</th><th>HR</th><th>RBI</th><th>BB</th><th>SO</th><th>SB</th><th>BA</th><th>OBP</th><th>SLG</th><th>OPS</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function renderPoPitchingTable(rows, showSeason) {
    if (!rows || !rows.length) return `<div class="empty-note" style="margin-bottom:12px;">No postseason pitching rows recorded.</div>`;
    const body = rows.map(r => {
      const nm = r._player_name || r.Player || "";
      const sl = slugify(nm);
      const firstCol = showSeason
        ? `<td class="center"><a href="#/playoffs/season/${r._season}"><strong>S${r._season}</strong></a></td><td class="left"><a href="#/teams/${r._fid}/${r._season}">${esc(r._team || "")}</a></td>`
        : `<td class="left"><a href="#/players/${esc(sl)}"><strong>${esc(nm)}</strong></a></td>`;
      return `<tr>${firstCol}
        <td>${esc(r.W || "0")}</td><td>${esc(r.L || "0")}</td><td>${esc(r.ERA || "—")}</td>
        <td>${esc(r.G || "0")}</td><td>${esc(r.GS || "0")}</td><td>${esc(r.SV || "0")}</td>
        <td>${esc(r.IP || "0.0")}</td><td>${esc(r.H || "0")}</td><td>${esc(r.R || "0")}</td>
        <td>${esc(r.ER || "0")}</td><td>${esc(r.HR || "0")}</td><td>${esc(r.BB || "0")}</td>
        <td>${esc(r.SO || "0")}</td><td><strong>${esc(r.WHIP || "—")}</strong></td>
      </tr>`;
    }).join("");
    const headFirst = showSeason ? `<th class="center">Season</th><th class="left">Team</th>` : `<th class="left">Player</th>`;
    return `<div class="table-wrap"><table class="stats"><thead><tr>${headFirst}<th>W</th><th>L</th><th>ERA</th><th>G</th><th>GS</th><th>SV</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>HR</th><th>BB</th><th>SO</th><th>WHIP</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function renderPoFieldingTable(rows, showSeason) {
    if (!rows || !rows.length) return `<div class="empty-note" style="margin-bottom:12px;">No postseason fielding rows recorded.</div>`;
    const body = rows.map(r => {
      const nm = r._player_name || r.Player || "";
      const sl = slugify(nm);
      const firstCol = showSeason
        ? `<td class="center"><a href="#/playoffs/season/${r._season}"><strong>S${r._season}</strong></a></td><td class="left"><a href="#/teams/${r._fid}/${r._season}">${esc(r._team || "")}</a></td>`
        : `<td class="left"><a href="#/players/${esc(sl)}"><strong>${esc(nm)}</strong></a></td>`;
      return `<tr>${firstCol}
        <td class="center">${esc(r.Pos || "—")}</td>
        <td>${esc(r.GP || r.G || "0")}</td><td>${esc(r.GS || "0")}</td><td>${esc(r.Inn || "0.0")}</td>
        <td>${esc(r.PO || "0")}</td><td>${esc(r.A || "0")}</td><td>${esc(r.E || "0")}</td>
        <td>${esc(r.DP || "0")}</td><td>${esc(r["Fld%"] || "—")}</td><td>${esc(r.RF || "—")}</td>
      </tr>`;
    }).join("");
    const headFirst = showSeason ? `<th class="center">Season</th><th class="left">Team</th>` : `<th class="left">Player</th>`;
    return `<div class="table-wrap"><table class="stats"><thead><tr>${headFirst}<th class="center">Pos</th><th>G</th><th>GS</th><th>Inn</th><th>PO</th><th>A</th><th>E</th><th>DP</th><th>Fld%</th><th>RF/9</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  async function loadPlayerPostseasonRows(pObj, slug) {
    const out = { bat: [], pit: [], fld: [] };
    const poIdx = await ensurePlayoffsIndexLoaded();
    if (!poIdx || !poIdx.seasons) return out;
    const fidSet = new Set(Array.from(pObj.fids || []).map(String));
    const seasons = Array.from(pObj.seasons || []).map(Number).sort((a, b) => a - b);
    const pidStr = pObj.pid ? String(pObj.pid) : "";
    const lowName = String(pObj.name || "").trim().toLowerCase();
    const matchRow = (r) => {
      if (!r) return false;
      const rpid = String(r._player_id || r.pid || "");
      if (pidStr && rpid && rpid === pidStr) return true;
      const rn = String(r._player_name || r.Player || "").trim().toLowerCase();
      return (lowName && rn === lowName) || (slug && slugify(rn) === slug);
    };
    const toLoad = [];
    seasons.forEach(yr => {
      const se = poIdx.seasons[String(yr)];
      if (!se || !Array.isArray(se.teams)) return;
      if (se.teams.some(t => fidSet.has(String(t.fid)))) toLoad.push(yr);
    });
    const loaded = await Promise.all(toLoad.map(yr => ensurePlayoffSeasonLoaded(yr)));
    toLoad.forEach((yr, i) => {
      const poS = loaded[i];
      if (!poS || !poS.teams) return;
      Object.values(poS.teams).forEach(t => {
        if (!fidSet.has(String(t.fid))) return;
        const d = extractPlayoffTeamTables(poS, t.fid);
        if (!d) return;
        d.batting.forEach(r => { if (matchRow(r)) out.bat.push(normalizePoStatRow(r, yr, t.fid, d.abbr, d.lg)); });
        d.pitching.forEach(r => { if (matchRow(r)) out.pit.push(normalizePoStatRow(r, yr, t.fid, d.abbr, d.lg)); });
        d.fielding.forEach(r => { if (matchRow(r)) out.fld.push(normalizePoStatRow(r, yr, t.fid, d.abbr, d.lg)); });
      });
    });
    return out;
  }

  function fmtEff(v) {
    if (!hasVal(v)) return "—";
    const n = Number(v);
    if (isNaN(n)) return "—";
    if (n > 0) return `<span class="pos-eff">+${n}</span>`;
    if (n < 0) return `<span class="neg-eff">${n}</span>`;
    return "0";
  }

  function populateGlobalSeasonSelect() {
    const sel = document.getElementById("global-season-select");
    if (!sel) return;
    const seasons = getLoadedSeasonsDesc();
    sel.innerHTML = seasons.map(s => `<option value="${s}"${s === STATE.activeSeason ? " selected" : ""}>S${s}</option>`).join("");
  }

  /* ---------------- Local Folder / File Loader ---------------- */
  function normalizeExternalSeason(raw, fallbackSeason) {
    const sNum = Number(raw.season || fallbackSeason);
    const teamsDict = {};
    if (raw.teams && typeof raw.teams === "object" && !Array.isArray(raw.teams)) {
      Object.keys(raw.teams).forEach(k => {
        const t = raw.teams[k];
        const fid = String(t.fid !== undefined ? t.fid : k);
        teamsDict[fid] = {
          fid: Number(fid) || fid,
          abbr: getCanonicalAbbr(fid, t.abbr || t.team || fid),
          name: t.name || t.team_name || t.team || t.abbr || fid,
          lg: t.lg || t.league || "",
          div: t.div || t.division || "",
          owner: t.owner || "",
          w: num(t.w, 0),
          l: num(t.l, 0),
          g: num(t.g, num(t.w, 0) + num(t.l, 0)),
          pct: hasVal(t.pct) ? num(t.pct) : ((num(t.w, 0) + num(t.l, 0)) > 0 ? num(t.w, 0) / (num(t.w, 0) + num(t.l, 0)) : 0),
          r: hasVal(t.r) ? num(t.r) : null,
          ra: hasVal(t.ra) ? num(t.ra) : null,
          ties: hasVal(t.ties) ? num(t.ties) : 0,
          playoffs: t.playoffs || "",
          attendance: hasVal(t.attendance) ? num(t.attendance) : null,
          bat_age: hasVal(t.bat_age || t.BatAge) ? num(t.bat_age || t.BatAge) : null,
          p_age: hasVal(t.p_age || t.PAge) ? num(t.p_age || t.PAge) : null,
          top_player: t.top_player || "",
          top_player_val: hasVal(t.top_player_val) ? num(t.top_player_val) : null,
        };
      });
    } else if (Array.isArray(raw.teams)) {
      raw.teams.forEach(t => {
        const fid = String(t.fid || t.abbr);
        teamsDict[fid] = {
          fid: Number(t.fid) || fid,
          abbr: getCanonicalAbbr(fid, t.abbr || fid),
          name: t.name || t.team_name || t.team || t.abbr || fid,
          lg: t.lg || t.league || "",
          div: t.div || t.division || "",
          owner: t.owner || "",
          w: num(t.w, 0),
          l: num(t.l, 0),
          g: num(t.g, num(t.w, 0) + num(t.l, 0)),
          pct: hasVal(t.pct) ? num(t.pct) : ((num(t.w, 0) + num(t.l, 0)) > 0 ? num(t.w, 0) / (num(t.w, 0) + num(t.l, 0)) : 0),
          r: hasVal(t.r) ? num(t.r) : null,
          ra: hasVal(t.ra) ? num(t.ra) : null,
          ties: hasVal(t.ties) ? num(t.ties) : 0,
          playoffs: t.playoffs || "",
          attendance: hasVal(t.attendance) ? num(t.attendance) : null,
          bat_age: hasVal(t.bat_age || t.BatAge) ? num(t.bat_age || t.BatAge) : null,
          p_age: hasVal(t.p_age || t.PAge) ? num(t.p_age || t.PAge) : null,
          top_player: t.top_player || "",
          top_player_val: hasVal(t.top_player_val) ? num(t.top_player_val) : null,
        };
      });
    }
    const normStatRow = (r, fid, tmAbbr, sNumber) => {
      const out = { ...r };
      const pName = String(r.player || r.name || r._player_name || r.Player || "").trim();
      if (pName) {
        out.player = pName;
        if (!out.name) out.name = pName;
      }
      if (!out.pid && r._player_id) out.pid = String(r._player_id);
      if (out.fid === undefined || out.fid === "") out.fid = Number(fid) || fid;
      out.team = getCanonicalAbbr(out.fid !== undefined ? out.fid : fid, out.team || tmAbbr || String(fid));
      if (!out.season) out.season = sNumber;
      // Alias common uppercase WhatIfSports scraper headers to canonical keys used by app.js
      if (out.AVG !== undefined && out.BA === undefined) out.BA = out.AVG;
      if (out.BA !== undefined && out.AVG === undefined) out.AVG = out.BA;
      if (out.K !== undefined && out.SO === undefined) out.SO = out.K;
      if (out.SO !== undefined && out.K === undefined) out.K = out.SO;
      if (out.INN !== undefined && out.Inn === undefined) out.Inn = out.INN;
      if (out.Inn !== undefined && out.INN === undefined) out.INN = out.Inn;
      const _posVal = out.pos || out.Pos || out.POS || out.position || out.Position || "";
      if (_posVal) {
        const _pStr = String(_posVal).trim();
        out.pos = _pStr;
        out.Pos = _pStr;
        out.POS = _pStr;
      }
      if (out["W-L%"] !== undefined && out.WLP === undefined) out.WLP = out["W-L%"];
      if (out["FLD%"] !== undefined && out["Fld%"] === undefined) out["Fld%"] = out["FLD%"];
      if (out["Fld%"] !== undefined && out.FPCT === undefined) out.FPCT = out["Fld%"];
      if (out["CS%"] !== undefined && out.CSpct === undefined) out.CSpct = out["CS%"];
      if (out["RF/9"] !== undefined && out.RF9 === undefined) out.RF9 = out["RF/9"];
      if (out.HLD === undefined && out.Hld !== undefined) out.HLD = out.Hld;
      // Convert numeric strings where safe
      ["G","GS","PA","AB","R","H","2B","3B","HR","RBI","SB","CS","BB","SO","HBP","SF","SH","TB","W","L","CG","SHO","SV","SVO","BS","HLD","QS","IP","ER","PO","A","E","DP","Inn","AVG","BA","OBP","SLG","OPS","ISO","ERA","WHIP","K/9","BB/9","K/BB","Fld%","FPCT","RF/9","CS%"].forEach(k => {
        if (out[k] !== undefined && out[k] !== null && out[k] !== "" && typeof out[k] === "string") {
          const cleaned = out[k].replace(/[,%$]/g, "").trim();
          if (cleaned !== "" && cleaned !== "-" && cleaned !== "—" && !isNaN(Number(cleaned))) {
            out[k] = Number(cleaned);
          }
        }
      });
      return out;
    };

    const mergeTwoTableRows = (totRows, extRows, includePos) => {
      const idx = {};
      const order = [];
      const ingest = (rows) => {
        if (!Array.isArray(rows)) return;
        rows.forEach(r => {
          if (!r || typeof r !== "object") return;
          const base = String(r._player_id || r.pid || r._player_name || r.Player || r.player || r.name || "").trim().toLowerCase();
          if (!base) return;
          const pos = includePos ? String(r.pos || r.Pos || r.POS || r.position || r.Position || "").trim().toUpperCase() : "";
          const mk = includePos ? `${base}|${pos}` : base;
          if (!idx[mk]) { idx[mk] = {}; order.push(mk); }
          Object.keys(r).forEach(k => {
            if (idx[mk][k] === undefined || idx[mk][k] === "" || idx[mk][k] === null) idx[mk][k] = r[k];
          });
        });
      };
      ingest(totRows);
      ingest(extRows);
      return order.map(k => idx[k]);
    };

    let batting = Array.isArray(raw.batting) ? raw.batting : (Array.isArray(raw.bat_tot) ? raw.bat_tot : []);
    let pitching = Array.isArray(raw.pitching) ? raw.pitching : (Array.isArray(raw.pit_tot) ? raw.pit_tot : []);
    let fielding = Array.isArray(raw.fielding) ? raw.fielding : (Array.isArray(raw.fld_tot) ? raw.fld_tot : []);
    let fielding_ext = Array.isArray(raw.fielding_ext) ? raw.fielding_ext : (Array.isArray(raw.fld_ext) ? raw.fld_ext : []);

    // Extract nested per-team tables from hbd_bref_scraper.py v2.0 format (preferred over stale flat arrays)
    const hasNestedV2 = raw.teams && typeof raw.teams === "object" && !Array.isArray(raw.teams)
      && Object.values(raw.teams).some(t => t && ((t.merged && ((t.merged.batting && t.merged.batting.length) || (t.merged.pitching && t.merged.pitching.length) || (t.merged.fielding && t.merged.fielding.length))) || (t.tables && Object.keys(t.tables).length > 0)));
    if ((hasNestedV2 || (!batting.length && !pitching.length && !fielding.length)) && raw.teams && typeof raw.teams === "object" && !Array.isArray(raw.teams)) {
      const flatBat = [], flatPit = [], flatFld = [], flatFex = [];
      Object.keys(raw.teams).forEach(k => {
        const t = raw.teams[k];
        if (!t || typeof t !== "object") return;
        const fid = String(t.fid !== undefined ? t.fid : k);
        const tmAbbr = (teamsDict[fid] && teamsDict[fid].abbr) || t.abbr || fid;
        const merged = t.merged || {};
        const tables = t.tables || {};

        const bRows = (Array.isArray(merged.batting) && merged.batting.length)
          ? merged.batting
          : mergeTwoTableRows(tables.batting_totals && tables.batting_totals.rows, tables.batting_extended && tables.batting_extended.rows, false);
        const pRows = (Array.isArray(merged.pitching) && merged.pitching.length)
          ? merged.pitching
          : mergeTwoTableRows(tables.pitching_totals && tables.pitching_totals.rows, tables.pitching_extended && tables.pitching_extended.rows, false);
        const fRows = (Array.isArray(merged.fielding) && merged.fielding.length)
          ? merged.fielding
          : mergeTwoTableRows(tables.fielding_totals && tables.fielding_totals.rows, tables.fielding_extended && tables.fielding_extended.rows, true);
        const fxRows = (tables.fielding_extended && Array.isArray(tables.fielding_extended.rows)) ? tables.fielding_extended.rows : [];

        bRows.forEach(r => flatBat.push(normStatRow(r, fid, tmAbbr, sNum)));
        pRows.forEach(r => flatPit.push(normStatRow(r, fid, tmAbbr, sNum)));
        fRows.forEach(r => flatFld.push(normStatRow(r, fid, tmAbbr, sNum)));
        fxRows.forEach(r => flatFex.push(normStatRow(r, fid, tmAbbr, sNum)));
      });
      if (flatBat.length) batting = flatBat;
      if (flatPit.length) pitching = flatPit;
      if (flatFld.length) fielding = flatFld;
      if (flatFex.length) fielding_ext = flatFex;
    }

    return {
      season: sNum,
      dh_mode: raw.dh_mode || (raw.dh_era === "universal_dh" ? "universal" : (raw.dh_era ? "split" : (sNum >= 67 ? "universal" : "split"))),
      teams: teamsDict,
      batting,
      pitching,
      fielding,
      fielding_ext,
    };
  }

  async function handleLocalFiles(fileList) {
    const status = document.getElementById("loader-status");
    const show = (msg) => {
      if (status) { status.textContent = msg; status.classList.add("show"); }
    };
    if (!fileList || !fileList.length) return;
    show("Reading JSON files…");
    let newIndex = null;
    const newSeasons = {};
    let loadedCount = 0;

    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      if (!f.name.toLowerCase().endsWith(".json")) continue;
      try {
        const text = await f.text();
        const data = JSON.parse(text);
        if (f.name.toLowerCase() === "index.json") {
          newIndex = data;
        } else if (data && Array.isArray(data.archive_batting)) {
          // Single combined DB format fallback
          const byS = {};
          const addRow = (arr, key) => (arr || []).forEach(r => {
            const s = Number(r.season);
            if (!byS[s]) byS[s] = { season: s, batting: [], pitching: [], fielding: [], fielding_ext: [], teams: {} };
            byS[s][key].push(r);
          });
          addRow(data.archive_batting, "batting");
          addRow(data.archive_pitching, "pitching");
          addRow(data.archive_fielding, "fielding");
          addRow(data.archive_fielding_ext, "fielding_ext");
          Object.keys(byS).forEach(s => { newSeasons[Number(s)] = normalizeExternalSeason(byS[s], s); loadedCount++; });
          if (!newIndex && Array.isArray(data.teams_map)) {
            newIndex = {
              world: (data.meta && data.meta.world) || "Satchel Paige",
              current_season: Math.max.apply(null, Object.keys(byS).map(Number)),
              franchises: data.teams_map.map(t => ({
                fid: Number(t.fid), abbr: t.abbr, name: t.team, lg: t.league, div: t.div, owner: t.owner || ""
              })),
              seasons: [],
            };
          }
        } else if (f.name.toLowerCase() === "ballparks_history.json" || (data && data.stadium_meta && typeof data.stadium_meta === "object")) {
          STATE.history.ballparks_history = data;
          loadedCount++;
        } else if (f.name.toLowerCase() === "player_profiles.json" || (data && data.players && typeof data.players === "object" && Object.values(data.players).some(v => v && (v.bio || v.draft || v.contracts || v.salaries || v.salary_history)))) {
          STATE.history.player_profiles = data;
          STATE.playerIndex = null;
          loadedCount++;
        } else if (f.name.toLowerCase() === "player_awards.json" || (data && data.players && typeof data.players === "object")) {
          STATE.history.player_awards = data;
          STATE.playerIndex = null;
          loadedCount++;
        } else if ((f.webkitRelativePath && /\/history\//i.test(f.webkitRelativePath)) || (data && (Array.isArray(data.history) || Array.isArray(data.records)) && (data.fid !== undefined || data.franchise_id !== undefined))) {
          const fidKey = String(data.fid !== undefined ? data.fid : (data.franchise_id !== undefined ? data.franchise_id : f.name.replace(/\.json$/i, "")));
          if (!newIndex) {
            if (!STATE.index) STATE.index = { world: "Satchel Paige", current_season: 68, seasons: [], franchises: [], franchise_records_archive: {} };
            if (!STATE.index.franchise_records_archive) STATE.index.franchise_records_archive = {};
            STATE.index.franchise_records_archive[fidKey] = data.history || data.records || [];
          } else {
            if (!newIndex.franchise_records_archive) newIndex.franchise_records_archive = {};
            newIndex.franchise_records_archive[fidKey] = data.history || data.records || [];
          }
          loadedCount++;
        } else {
          const m = f.name.match(/s?(\d+)\.json$/i);
          const sGuess = data.season || (m ? Number(m[1]) : null);
          if (sGuess) {
            newSeasons[Number(sGuess)] = normalizeExternalSeason(data, sGuess);
            loadedCount++;
          }
        }
      } catch (e) {
        console.warn("Skipped", f.name, e);
      }
    }

    if (!loadedCount && !newIndex) {
      show("No valid index.json or sXX.json files found.");
      return;
    }

    if (newIndex) {
      STATE.index = normalizeLoadedIndex(newIndex);
    } else if (!STATE.index) {
      STATE.index = { world: "Satchel Paige", current_season: 68, seasons: [], franchises: [] };
    }

    Object.keys(newSeasons).forEach(k => {
      STATE.seasonsCache[Number(k)] = newSeasons[k];
    });
    STATE.loadedFromLocal = true;

    // Rebuild index.seasons from loaded cache
    const allS = Object.keys(STATE.seasonsCache).map(Number).sort((a, b) => b - a);
    STATE.index.seasons = allS.map(s => {
      const d = STATE.seasonsCache[s];
      return {
        season: s,
        path: `seasons/s${s}.json`,
        dh_mode: d.dh_mode || (s >= 67 ? "universal" : "split"),
        teams_count: Object.keys(d.teams || {}).length,
        has_fielding: (d.fielding || []).length > 0,
        has_fielding_ext: (d.fielding_ext || []).length > 0,
        has_bat_ext: (d.batting || []).some(r => hasVal(r.PA)),
        has_pit_ext: (d.pitching || []).some(r => hasVal(r.BFP)),
        batting_rows: (d.batting || []).length,
        pitching_rows: (d.pitching || []).length,
        fielding_rows: (d.fielding || []).length,
        fielding_ext_rows: (d.fielding_ext || []).length,
      };
    });
    STATE.index.current_season = allS[0] || STATE.activeSeason;
    STATE.activeSeason = allS.includes(STATE.activeSeason) ? STATE.activeSeason : (allS[0] || 68);
    STATE.playerIndex = null;
    STATE.recordsCache = {};
    STATE.leagueCtxCache = {};
    STATE.dataVersion++;

    // Ensure franchises list covers all fids seen across loaded seasons
    const known = {};
    toFranchiseArray(STATE.index.franchises).forEach(f => { known[String(f.fid)] = f; });
    allS.forEach(s => {
      const td = STATE.seasonsCache[s].teams || {};
      Object.keys(td).forEach(fid => {
        if (!known[fid]) {
          known[fid] = { fid: td[fid].fid, abbr: td[fid].abbr, name: td[fid].name, lg: td[fid].lg, div: td[fid].div, owner: td[fid].owner || "" };
        }
      });
    });
    STATE.index.franchises = Object.values(known);

    populateGlobalSeasonSelect();
    show(`Loaded ${loadedCount} season file${loadedCount === 1 ? "" : "s"} (${allS.length} total seasons available: S${allS[allS.length - 1]}–S${allS[0]}).`);
    setTimeout(() => {
      const modal = document.getElementById("loader-modal");
      if (modal) modal.classList.remove("open");
      handleRoute();
    }, 350);
  }

  /* ---------------- Indexing Players ---------------- */
  function buildPlayerIndex() {
    if (STATE.playerIndex) return STATE.playerIndex;
    const map = {}; // slug -> { name, slug, bat, pit, fld, fex, awards, teams, fids, seasons, pos }
    const ensurePlayer = (playerName, fid, abbr, pos, seasonNum) => {
      const clean = String(playerName || "").trim();
      const slug = slugify(clean);
      if (!slug) return null;
      if (!map[slug]) {
        map[slug] = {
          name: clean, slug: slug,
          bat: [], pit: [], fld: [], fex: [], awards: [],
          teams: new Set(), fids: new Set(), seasons: new Set(), pos: new Set(),
        };
      }
      const p = map[slug];
      if (abbr) p.teams.add(abbr);
      if (fid !== undefined && fid !== null && fid !== "") p.fids.add(String(fid));
      if (seasonNum) p.seasons.add(Number(seasonNum));
      if (pos) p.pos.add(pos);
      return p;
    };

    const seasons = Object.keys(STATE.seasonsCache).map(Number).sort((a, b) => a - b);
    seasons.forEach(s => {
      const sd = STATE.seasonsCache[s];
      (sd.batting || []).forEach(r => {
        const _rp = r.pos || r.Pos || r.POS || r.position || r.Position || "";
        const p = ensurePlayer(r.player, r.fid, r.team, _rp, s);
        if (p) p.bat.push(Object.assign({ season: s }, r));
      });
      (sd.pitching || []).forEach(r => {
        const p = ensurePlayer(r.player, r.fid, r.team, "P", s);
        if (p) p.pit.push(Object.assign({ season: s }, r));
      });
      (sd.fielding || []).forEach(r => {
        const _rp = r.pos || r.Pos || r.POS || r.position || r.Position || "";
        const p = ensurePlayer(r.player, r.fid, r.team, _rp, s);
        if (p) p.fld.push(Object.assign({ season: s, pos: _rp || r.pos || "" }, r));
      });
      (sd.fielding_ext || []).forEach(r => {
        const _rp = r.pos || r.Pos || r.POS || r.position || r.Position || "";
        const p = ensurePlayer(r.player, r.fid, r.team, _rp, s);
        if (p) p.fex.push(Object.assign({ season: s, pos: _rp || r.pos || "" }, r));
      });
    });

    // Index all award winners from awards.json (or almanac fallback) across S1-S67
    const seenAw = new Set();
    const addAward = (seasonNum, awardName, lg, entry) => {
      if (!entry || !entry.player) return;
      const key = `${seasonNum}|${awardName.toLowerCase()}|${lg}|${slugify(entry.player)}`;
      if (seenAw.has(key)) return;
      seenAw.add(key);
      const p = ensurePlayer(entry.player, entry.fid, entry.team || "", null, seasonNum);
      if (p) {
        p.awards.push({
          season: Number(seasonNum),
          award: awardName,
          lg: lg,
          team: entry.team || "",
          fid: entry.fid || null,
        });
      }
    };

    const awData = STATE.history && STATE.history.awards;
    if (awData && Array.isArray(awData.seasons)) {
      awData.seasons.forEach(row => {
        const s = row.season;
        [["mvp", "MVP"], ["cy_young", "Cy Young"], ["roy", "Rookie of the Year"], ["fireman", "Fireman of the Year"]].forEach(([k, lbl]) => {
          const obj = row[k];
          if (!obj) return;
          ["AL", "NL"].forEach(lg => { if (obj[lg]) addAward(s, lbl, lg, obj[lg]); });
        });
      });
    }
    const almData = STATE.history && STATE.history.almanac;
    if (almData && Array.isArray(almData.seasons)) {
      almData.seasons.forEach(row => {
        const s = row.season;
        const aw = row.awards || {};
        [["mvp", "MVP"], ["cy_young", "Cy Young"], ["roy", "Rookie of the Year"]].forEach(([k, lbl]) => {
          const obj = aw[k];
          if (!obj) return;
          ["AL", "NL"].forEach(lg => { if (obj[lg]) addAward(s, lbl, lg, obj[lg]); });
        });
      });
    }

    // Merge detailed PlayerAwards.aspx records (player_awards.json keyed by slug / name / pid)
    const paData = STATE.history && STATE.history.player_awards;
    if (paData && paData.players && typeof paData.players === "object") {
      Object.keys(paData.players).forEach(pk => {
        const entry = paData.players[pk];
        if (!entry) return;
        const pName = entry.name || pk;
        const pSlug = slugify(pName);
        const rows = Array.isArray(entry.awards) ? entry.awards : (Array.isArray(entry) ? entry : []);
        const pObj = ensurePlayer(pName, null, null, null, null);
        if (!pObj) return;
        if (entry.pid) pObj.pid = entry.pid;
        rows.forEach(ar => {
          const sNum = Number(ar.season || ar.Season);
          const lg = ar.league || ar.League || "";
          const lv = ar.level || ar.Level || "ML";
          const awName = ar.award || ar.Award || "";
          const fr = ar.franchise || ar.Franchise || "";
          const usr = ar.user || ar.User || "";
          const fid = ar.fid || null;
          if (!awName || !sNum) return;
          const dupKey = `${sNum}|${awName.toLowerCase()}|${lg}|${pSlug}`;
          if (seenAw.has(dupKey)) {
            // Upgrade existing row with richer level/user/franchise fields
            const existing = pObj.awards.find(x => x.season === sNum && x.award.toLowerCase() === awName.toLowerCase() && (x.lg === lg || !x.lg));
            if (existing) {
              if (!existing.level && lv) existing.level = lv;
              if (!existing.user && usr) existing.user = usr;
              if (!existing.team && fr) existing.team = fr;
              if (!existing.fid && fid) existing.fid = fid;
            }
            return;
          }
          seenAw.add(dupKey);
          pObj.seasons.add(sNum);
          if (fid) pObj.fids.add(String(fid));
          pObj.awards.push({
            season: sNum,
            award: awName,
            lg: lg,
            level: lv,
            team: fr,
            user: usr,
            fid: fid,
          });
        });
      });
    }

    // Sort each player's awards ascending by season
    Object.values(map).forEach(p => {
      p.awards.sort((a, b) => a.season - b.season || a.award.localeCompare(b.award));
    });

    STATE.playerIndex = map;
    return map;
  }

  /* ---------------- Reusable Table Builder ---------------- */
  function buildSortableTable(id, columns, rows, opts) {
    opts = opts || {};
    const st = STATE.sortState[id];
    let sorted = rows.slice();
    if (st && st.key) {
      const col = columns.find(c => c.key === st.key);
      sorted.sort((a, b) => {
        const av = col && col.sortVal ? col.sortVal(a) : a[st.key];
        const bv = col && col.sortVal ? col.sortVal(b) : b[st.key];
        const aMiss = !hasVal(av);
        const bMiss = !hasVal(bv);
        if (aMiss && bMiss) return 0;
        if (aMiss) return 1;
        if (bMiss) return -1;
        if (typeof av === "number" && typeof bv === "number") {
          return st.dir === "asc" ? av - bv : bv - av;
        }
        const sa = String(av).toLowerCase();
        const sb = String(bv).toLowerCase();
        if (sa < sb) return st.dir === "asc" ? -1 : 1;
        if (sa > sb) return st.dir === "asc" ? 1 : -1;
        return 0;
      });
    }

    const ths = columns.map(c => {
      const cls = [];
      if (c.align === "left") cls.push("left");
      else if (c.align === "center") cls.push("center");
      if (c.sortable !== false) cls.push("sortable");
      if (st && st.key === c.key) cls.push(st.dir === "asc" ? "sort-asc" : "sort-desc");
      return `<th class="${cls.join(" ")}" data-table="${esc(id)}" data-key="${esc(c.key)}" title="${esc(c.title || c.label)}">${esc(c.label)}</th>`;
    }).join("");

    const trs = sorted.map(r => {
      const tds = columns.map(c => {
        const cls = c.align === "left" ? "left" : (c.align === "center" ? "center" : "");
        const val = c.render ? c.render(r) : (hasVal(r[c.key]) ? esc(r[c.key]) : "—");
        return `<td class="${cls}${c.bold ? " bold" : ""}">${val}</td>`;
      }).join("");
      return `<tr${r._rowClass ? ` class="${r._rowClass}"` : ""}>${tds}</tr>`;
    }).join("");

    let footHtml = "";
    if (opts.footerRows && opts.footerRows.length) {
      footHtml = "<tfoot>" + opts.footerRows.map(fr => {
        const tds = columns.map(c => {
          const cls = c.align === "left" ? "left" : (c.align === "center" ? "center" : "");
          const val = c.renderFoot ? c.renderFoot(fr) : (hasVal(fr[c.key]) ? esc(fr[c.key]) : "");
          return `<td class="${cls}">${val}</td>`;
        }).join("");
        return `<tr class="${fr._rowClass || "total-row"}">${tds}</tr>`;
      }).join("") + "</tfoot>";
    }

    return `<div class="table-wrap"><table class="stats" id="${esc(id)}"><thead><tr>${ths}</tr></thead><tbody>${trs || `<tr><td colspan="${columns.length}" class="left">No rows available.</td></tr>`}</tbody>${footHtml}</table></div>`;
  }

  /* ---------------- Standings & League Calculations ---------------- */
  function getStandingsByDiv(seasonObj) {
    const byDiv = {};
    ALL_DIVS.forEach(d => { byDiv[d] = []; });
    const teams = Object.values(seasonObj.teams || {});
    teams.forEach(t => {
      const div = t.div || `${t.lg || ""} Other`;
      if (!byDiv[div]) byDiv[div] = [];
      byDiv[div].push(Object.assign({}, t));
    });
    Object.keys(byDiv).forEach(div => {
      byDiv[div].sort((a, b) => (b.pct - a.pct) || (b.w - a.w) || (a.l - b.l));
      const lead = byDiv[div][0];
      byDiv[div].forEach((t, idx) => {
        t.finish = idx + 1;
        if (!lead || idx === 0) t.gb = "—";
        else {
          const gb = ((lead.w - t.w) + (t.l - lead.l)) / 2;
          t.gb = gb === 0 ? "—" : gb.toFixed(1).replace(/\.0$/, "");
        }
      });
    });
    return byDiv;
  }

  function renderDivisionCard(divName, rows, seasonNum) {
    if (!rows || !rows.length) return "";
    const trs = rows.map(t => `
      <tr>
        <td class="left"><a href="#/teams/${esc(t.fid)}/${seasonNum}"><strong>${esc(t.abbr)}</strong></a> <span style="color:#666;font-size:10.5px;">${esc(t.name.split(" ").slice(-1)[0])}</span></td>
        <td>${t.w}</td>
        <td>${t.l}</td>
        <td>${fmtRate(t.pct, 3)}</td>
        <td>${esc(t.gb)}</td>
        <td>${hasVal(t.r) ? t.r : "—"}</td>
        <td>${hasVal(t.ra) ? t.ra : "—"}</td>
      </tr>`).join("");
    return `
      <div class="card" style="margin-bottom:0;">
        <h3 class="card-title">${esc(divName)}</h3>
        <table class="mini">
          <thead><tr><th class="left">Tm</th><th>W</th><th>L</th><th>W-L%</th><th>GB</th><th>R</th><th>RA</th></tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </div>`;
  }

  function getLeagueTotals(rowsBat, rowsPit) {
    let ab = 0, h = 0, b2 = 0, b3 = 0, hr = 0, bb = 0, hbp = 0, sf = 0, r = 0, sb = 0, so = 0;
    let hasHbp = false, hasSf = false;
    rowsBat.forEach(x => {
      ab += num(x.AB); h += num(x.H); b2 += num(x["2B"]); b3 += num(x["3B"]); hr += num(x.HR);
      bb += num(x.BB); r += num(x.R); sb += num(x.SB); so += num(x.SO);
      if (hasVal(x.HBP)) { hbp += num(x.HBP); hasHbp = true; }
      if (hasVal(x.SF)) { sf += num(x.SF); hasSf = true; }
    });
    const tb = h + b2 + 2 * b3 + 3 * hr;
    const ba = ab > 0 ? h / ab : null;
    const obpDen = ab + bb + (hasHbp ? hbp : 0) + (hasSf ? sf : 0);
    const obp = obpDen > 0 ? (h + bb + (hasHbp ? hbp : 0)) / obpDen : null;
    const slg = ab > 0 ? tb / ab : null;
    const ops = (obp !== null && slg !== null) ? obp + slg : null;

    let thirds = 0, ph = 0, er = 0, pbb = 0, pso = 0, phr = 0;
    rowsPit.forEach(x => {
      thirds += ipToThirds(x.IP, x.IP_str);
      ph += num(x.H); er += num(x.ER); pbb += num(x.BB); pso += num(x.SO); phr += num(x.HR);
    });
    const ip = thirds / 3;
    const era = ip > 0 ? (er * 9) / ip : null;
    const whip = ip > 0 ? (pbb + ph) / ip : null;
    return { ab, h, hr, r, sb, so, ba, obp, slg, ops, ip, er, era, whip, phr, pso };
  }

  function renderLeaderMiniCard(title, rows, key, fmt, moreHref) {
    const trs = rows.slice(0, 5).map((r, i) => `
      <tr>
        <td class="rank">${i + 1}.</td>
        <td class="left"><a href="#/players/${slugify(r.player)}">${esc(r.player)}</a> <span style="color:#666;font-size:10px;">${esc(r.team)}</span></td>
        <td class="bold">${fmt(r[key])}</td>
      </tr>`).join("");
    return `
      <div class="card" style="margin-bottom:0;">
        <h3 class="card-title"><span>${esc(title)}</span>${moreHref ? `<a href="${moreHref}">Full List</a>` : ""}</h3>
        <table class="mini"><tbody>${trs || `<tr><td colspan="3" class="left">—</td></tr>`}</tbody></table>
      </div>`;
  }

  function computeLeaders(batRows, pitRows, lgFilter) {
    const fb = lgFilter === "ALL" ? batRows : batRows.filter(r => r.lg === lgFilter);
    const fp = lgFilter === "ALL" ? pitRows : pitRows.filter(r => r.lg === lgFilter);
    const maxAB = fb.reduce((m, r) => Math.max(m, num(r.AB)), 0);
    const qualAB = maxAB >= 450 ? 250 : Math.max(30, Math.floor(maxAB * 0.45));
    const maxIP = fp.reduce((m, r) => Math.max(m, ipToThirds(r.IP, r.IP_str) / 3), 0);
    const qualIP = maxIP >= 120 ? 80 : Math.max(10, Math.floor(maxIP * 0.45));

    const qualBat = fb.filter(r => num(r.AB) >= qualAB);
    const qualPit = fp.filter(r => ipToThirds(r.IP, r.IP_str) / 3 >= qualIP);

    const sortDesc = (arr, fn) => arr.slice().sort((a, b) => num(fn(b), -9999) - num(fn(a), -9999));
    const sortAsc = (arr, fn) => arr.slice().sort((a, b) => num(fn(a), 9999) - num(fn(b), 9999));

    return {
      qualAB, qualIP,
      ba: sortDesc(qualBat, r => r.AVG),
      obp: sortDesc(qualBat, r => r.OBP),
      slg: sortDesc(qualBat, r => r.SLG),
      ops: sortDesc(qualBat, r => r.OPS),
      hr: sortDesc(fb, r => r.HR),
      rbi: sortDesc(fb.filter(r => hasVal(r.RBI)), r => r.RBI),
      h: sortDesc(fb, r => r.H),
      r: sortDesc(fb.filter(r => hasVal(r.R)), r => r.R),
      sb: sortDesc(fb, r => r.SB),
      b2: sortDesc(fb, r => r["2B"]),
      b3: sortDesc(fb, r => r["3B"]),
      bb: sortDesc(fb, r => r.BB),
      w: sortDesc(fp, r => r.W),
      era: sortAsc(qualPit, r => r.ERA),
      whip: sortAsc(qualPit, r => r.WHIP),
      so: sortDesc(fp, r => r.SO),
      sv: sortDesc(fp, r => r.SV),
      ip: sortDesc(fp, r => ipToThirds(r.IP, r.IP_str)),
      cg: sortDesc(fp.filter(r => hasVal(r.CG)), r => r.CG),
      sho: sortDesc(fp.filter(r => hasVal(r.SHO)), r => r.SHO),
    };
  }

  /* ---------------- Routes ---------------- */
  function bsBuildMergedSeasonView(sd, bsPlayers) {
    if (!sd || !bsPlayers || typeof bsPlayers !== "object") {
      return { teams: (sd && sd.teams) || {}, batting: (sd && sd.batting) || [], pitching: (sd && sd.pitching) || [] };
    }
    const mergedTeams = {};
    const baseTeams = (sd && sd.teams) || {};
    const bsTeams = (bsPlayers && bsPlayers.teams && typeof bsPlayers.teams === "object") ? bsPlayers.teams : {};
    const allFids = new Set([...Object.keys(baseTeams), ...Object.keys(bsTeams)]);
    allFids.forEach(fk => {
      const bt = baseTeams[fk] || {};
      const bst = bsTeams[fk];
      if (!bst) {
        mergedTeams[fk] = Object.assign({}, bt);
        return;
      }
      const w = hasVal(bst.w) ? num(bst.w) : num(bt.w);
      const l = hasVal(bst.l) ? num(bst.l) : num(bt.l);
      const g = hasVal(bst.g) ? num(bst.g) : (w + l);
      const pct = hasVal(bst.wpct) ? num(bst.wpct) : (g > 0 ? w / g : 0);
      const r = hasVal(bst.rs) ? num(bst.rs) : bt.r;
      const ra = hasVal(bst.ra) ? num(bst.ra) : bt.ra;
      mergedTeams[fk] = Object.assign({}, bt, {
        fid: bt.fid !== undefined ? bt.fid : fk,
        abbr: bt.abbr || bst.abbr || "",
        name: bt.name || bst.name || "",
        w, l, g, pct, r, ra,
      });
    });

    const baseBat = (sd && sd.batting) || [];
    const basePit = (sd && sd.pitching) || [];
    const mergedBat = baseBat.map(r => {
      const bsRec = bsFindPlayerRecord(bsPlayers, "batting", r.player, r.pid, slugify(r.player), r.team);
      return bsRec ? bsApplyBatOverlay(r, bsGetTeamStint(bsRec, r.fid, r.team)) : r;
    });
    const mergedPit = basePit.map(r => {
      const bsRec = bsFindPlayerRecord(bsPlayers, "pitching", r.player, r.pid, slugify(r.player), r.team);
      return bsRec ? bsApplyPitOverlay(r, bsGetTeamStint(bsRec, r.fid, r.team)) : r;
    });

    return { teams: mergedTeams, batting: mergedBat, pitching: mergedPit };
  }

  async function renderHome() {
    const s = STATE.activeSeason;
    const [sd, bsEntry] = await Promise.all([
      ensureSeasonLoaded(s),
      ensureBoxscoresLoaded(s),
    ]);
    if (!sd) return `<div class="empty-note">Season ${s} is not loaded yet.</div>`;

    const bsPlayers = bsEntry && bsEntry.players ? bsEntry.players : null;
    const mv = bsBuildMergedSeasonView(sd, bsPlayers);
    const byDiv = getStandingsByDiv({ teams: mv.teams });
    const lgt = (bsPlayers ? bsGetLeagueTotals(bsPlayers) : null) || getLeagueTotals(mv.batting, mv.pitching);
    const leaders = computeLeaders(mv.batting, mv.pitching, "ALL");
    const franchises = toFranchiseArray(STATE.index && STATE.index.franchises);

    const alDivHtml = DIV_ORDER_AL.map(d => renderDivisionCard(d, byDiv[d], s)).join("");
    const nlDivHtml = DIV_ORDER_NL.map(d => renderDivisionCard(d, byDiv[d], s)).join("");

    const divTeamList = (divs) => divs.map(d => {
      const list = franchises.filter(f => f.div === d).sort((a, b) => a.abbr.localeCompare(b.abbr));
      if (!list.length) return "";
      return `<div class="div-list"><strong>${esc(d.replace(/^(AL|NL)\s+/, ""))}:</strong>${list.map(f => `<a href="#/teams/${f.fid}">${esc(f.abbr)}</a>`).join("")}</div>`;
    }).join("");

    const trendingHtml = leaders.ops.slice(0, 8).map(r =>
      `<a href="#/players/${slugify(r.player)}" style="display:inline-block;margin:2px 8px 2px 0;font-size:12px;">${esc(r.player)} (${esc(r.team)})</a>`
    ).join("");

    return `
      <div class="stats-pullout">
        <div class="sp-label">Season ${s}</div>
        <div class="sp-items">
          <div class="sp-cell"><div class="sp-k">Teams</div><div class="sp-v">${Object.keys(sd.teams || {}).length}</div></div>
          <div class="sp-cell"><div class="sp-k">Lg BA</div><div class="sp-v">${fmtRate(lgt.ba, 3)}</div></div>
          <div class="sp-cell"><div class="sp-k">Lg OBP</div><div class="sp-v">${fmtRate(lgt.obp, 3)}</div></div>
          <div class="sp-cell"><div class="sp-k">Lg SLG</div><div class="sp-v">${fmtRate(lgt.slg, 3)}</div></div>
          <div class="sp-cell"><div class="sp-k">Lg OPS</div><div class="sp-v">${fmtRate(lgt.ops, 3)}</div></div>
          <div class="sp-cell"><div class="sp-k">Lg ERA</div><div class="sp-v">${fmtDec(lgt.era, 2)}</div></div>
          <div class="sp-cell"><div class="sp-k">HR</div><div class="sp-v">${fmtInt(lgt.hr)}</div></div>
          <div class="sp-cell"><div class="sp-k">SO</div><div class="sp-v">${fmtInt(lgt.pso)}</div></div>
        </div>
      </div>

      <div class="home-grid">
        <div>
          <h2 class="section-title" style="margin-top:0;">Season ${s} Standings <span class="sub"><a href="#/seasons/${s}">Season Page</a></span></h2>
          <div style="font-size:11.5px;font-weight:700;color:#900;margin:4px 0;">American League</div>
          <div class="standings-grid" style="margin-bottom:10px;">${alDivHtml}</div>
          <div style="font-size:11.5px;font-weight:700;color:#900;margin:4px 0;">National League</div>
          <div class="standings-grid">${nlDivHtml}</div>

          <h2 class="section-title">Every Major League Team <span class="sub"><a href="#/teams">Franchise Index</a></span></h2>
          <div class="card">
            <div class="card-body team-index-grid">
              <div><div style="font-weight:700;font-size:11.5px;color:#900;margin-bottom:4px;">American League</div>${divTeamList(DIV_ORDER_AL)}</div>
              <div><div style="font-weight:700;font-size:11.5px;color:#900;margin-bottom:4px;">National League</div>${divTeamList(DIV_ORDER_NL)}</div>
            </div>
          </div>
        </div>

        <div>
          <h2 class="section-title" style="margin-top:0;">Season ${s} Leaders <span class="sub"><a href="#/leaders/${s}">All Leaders</a></span></h2>
          <div class="leaders-mini-grid">
            ${renderLeaderMiniCard("Batting Average", leaders.ba, "AVG", v => fmtRate(v, 3), `#/leaders/${s}`)}
            ${renderLeaderMiniCard("Home Runs", leaders.hr, "HR", fmtInt, `#/leaders/${s}`)}
            ${renderLeaderMiniCard("On-Base + Slugging", leaders.ops, "OPS", v => fmtRate(v, 3), `#/leaders/${s}`)}
            ${renderLeaderMiniCard("Earned Run Average", leaders.era, "ERA", v => fmtDec(v, 2), `#/leaders/${s}`)}
            ${renderLeaderMiniCard("Wins", leaders.w, "W", fmtInt, `#/leaders/${s}`)}
            ${renderLeaderMiniCard("Strikeouts", leaders.so, "SO", fmtInt, `#/leaders/${s}`)}
          </div>

          <h2 class="section-title">Notable Players <span class="sub"><a href="#/players">All Players</a></span></h2>
          <div class="card"><div class="card-body">${trendingHtml || "—"}</div></div>

          <h2 class="section-title">Seasons <span class="sub"><a href="#/seasons">All Seasons</a></span></h2>
          <div class="card"><div class="card-body">
            ${getLoadedSeasonsDesc().map(yr => `<a href="#/seasons/${yr}" style="display:inline-block;margin:2px 6px 2px 0;font-weight:${yr === s ? "700" : "400"};">Season ${yr}</a>`).join("")}
          </div></div>
          ${(() => {
            const alm = STATE.history && STATE.history.almanac;
            if (!alm || !Array.isArray(alm.seasons)) return "";
            const rec = alm.seasons.slice(-5).reverse();
            const trs = rec.map(r => {
              const ch = r.ws_champion || {};
              const ru = r.ws_runner_up || {};
              return `<tr><td class="center"><a href="#/seasons/${r.season}"><strong>${r.season}</strong></a></td><td class="left"><a href="#/teams/${ch.fid}">${esc(ch.name)}</a></td><td class="left"><a href="#/teams/${ru.fid}">${esc(ru.name)}</a></td></tr>`;
            }).join("");
            return `<h2 class="section-title">Recent World Series <span class="sub"><a href="#/playoffs">Playoffs &amp; History</a></span></h2>
              <div class="card"><table class="mini"><thead><tr><th class="center">Yr</th><th class="left">Champion</th><th class="left">Runner-Up</th></tr></thead><tbody>${trs}</tbody></table></div>`;
          })()}
        </div>
      </div>
    `;
  }

  async function renderTeams() {
    await ensureAllSeasonsLoaded();
    const [fhAll, bpAll, poAll, bsAll] = await Promise.all([
      ensureHistoryLoaded("franchises_history"),
      ensureHistoryLoaded("ballparks_history"),
      ensureHistoryLoaded("playoffs"),
      ensureAllBoxscoresLoaded(),
    ]);

    const fhByFid = {};
    if (fhAll && Array.isArray(fhAll.franchises)) {
      fhAll.franchises.forEach(rec => {
        if (rec && rec.fid !== undefined && rec.fid !== null) fhByFid[String(rec.fid)] = rec;
      });
    }

    const wsByFid = {};
    if (poAll && Array.isArray(poAll.world_series_history_s1_s67)) {
      poAll.world_series_history_s1_s67.forEach(ws => {
        const cfid = ws && ws.champion && ws.champion.fid;
        if (cfid !== undefined && cfid !== null) {
          const k = String(cfid);
          wsByFid[k] = (wsByFid[k] || 0) + 1;
        }
      });
    }

    const bpByFid = {};
    if (bpAll && bpAll.seasons && typeof bpAll.seasons === "object") {
      const bpSeasons = Object.keys(bpAll.seasons).map(Number).filter(n => !isNaN(n)).sort((a, b) => a - b);
      bpSeasons.forEach(sn => {
        const sObj = bpAll.seasons[String(sn)];
        const list = sObj && Array.isArray(sObj.ballparks) ? sObj.ballparks : [];
        list.forEach(b => {
          if (b && b.fid !== undefined && b.fid !== null && b.ballpark) {
            bpByFid[String(b.fid)] = b.ballpark;
          }
        });
      });
    }

    const seasons = getLoadedSeasonsDesc();
    const rows = toFranchiseArray(STATE.index.franchises).map(f => {
      const fKey = String(f.fid);
      const fhRec = fhByFid[fKey] || null;
      let w = 0, l = 0, yrs = 0, minS = null, maxS = null;
      seasons.forEach(s => {
        const td = STATE.seasonsCache[s] && STATE.seasonsCache[s].teams;
        const t = td && td[fKey];
        const bsT = bsAll && bsAll[s] && bsAll[s].players && bsAll[s].players.teams && bsAll[s].players.teams[fKey];
        if (bsT) {
          w += num(bsT.w); l += num(bsT.l); yrs++;
          if (minS === null || s < minS) minS = s;
          if (maxS === null || s > maxS) maxS = s;
        } else if (t) {
          w += num(t.w); l += num(t.l); yrs++;
          if (minS === null || s < minS) minS = s;
          if (maxS === null || s > maxS) maxS = s;
        }
      });
      const g = w + l;
      const abbr = getCanonicalAbbr(f.fid, (fhRec && fhRec.current_abbr) || f.abbr);
      const rawName = (fhRec && (fhRec.current_name || fhRec.s67_name)) || f.name || abbr || fKey;
      const lg = (fhRec && fhRec.lg) || f.lg || "";
      const div = (fhRec && fhRec.div) || f.div || "";
      const owner = (fhRec && fhRec.s67_owner) || f.owner || "";
      const wsTitles = (wsByFid[fKey] !== undefined)
        ? wsByFid[fKey]
        : ((fhRec && fhRec.all_time_s1_s67 && num(fhRec.all_time_s1_s67.ws_titles)) || (f.ws_s1_s67 && num(f.ws_s1_s67.titles)) || 0);
      const ballpark = bpByFid[fKey] || (fhRec && fhRec.s67_ballpark) || f.s67_ballpark || "";
      return {
        fid: f.fid, name: rawName, abbr, lg, div, owner,
        from: minS, to: maxS, yrs, w, l, pct: g > 0 ? w / g : 0,
        wsTitles,
        ballpark,
      };
    });

    const cols = [
      { key: "name", label: "Franchise", align: "left", render: r => `<a href="#/teams/${r.fid}"><strong>${esc(r.name)}</strong></a>` },
      { key: "abbr", label: "Tm", align: "center" },
      { key: "lg", label: "Lg", align: "center" },
      { key: "div", label: "Division", align: "left" },
      { key: "from", label: "From", render: r => hasVal(r.from) ? `S${r.from}` : "—" },
      { key: "to", label: "To", render: r => hasVal(r.to) ? `S${r.to}` : "—" },
      { key: "yrs", label: "Yrs", render: r => fmtInt(r.yrs) },
      { key: "w", label: "W", render: r => fmtInt(r.w) },
      { key: "l", label: "L", render: r => fmtInt(r.l) },
      { key: "pct", label: "W-L%", render: r => fmtRate(r.pct, 3) },
      { key: "wsTitles", label: "WS", align: "center", render: r => r.wsTitles ? `<strong>${r.wsTitles}</strong>` : "0" },
      { key: "owner", label: "Owner", align: "left" },
      { key: "ballpark", label: "Ballpark", align: "left" },
    ];

    return `
      <h1 class="page-title">Satchel Paige Franchises</h1>
      ${buildSortableTable("tbl-franchises", cols, rows)}
    `;
  }

  function resolveOwnerForSeason(f, seasonNum) {
    if (f && Array.isArray(f.eras)) {
      for (let i = 0; i < f.eras.length; i++) {
        const er = f.eras[i];
        const m = String(er.seasons || "").match(/S?(\d+)\s*[–-]\s*S?(\d+)/i);
        if (m) {
          const lo = parseInt(m[1], 10), hi = parseInt(m[2], 10);
          if (seasonNum >= lo && seasonNum <= hi && er.owner) return er.owner;
        }
        const m1 = String(er.seasons || "").match(/^S?(\d+)$/i);
        if (m1 && parseInt(m1[1], 10) === seasonNum && er.owner) return er.owner;
      }
    }
    return (f && f.owner) || "";
  }

  function resolveEraNameForSeason(f, seasonNum) {
    if (f && Array.isArray(f.eras)) {
      for (let i = 0; i < f.eras.length; i++) {
        const er = f.eras[i];
        const notes = String(er.notes || "");
        const m = String(er.seasons || "").match(/S?(\d+)\s*[–-]\s*S?(\d+)/i);
        if (m) {
          const lo = parseInt(m[1], 10), hi = parseInt(m[2], 10);
          if (seasonNum >= lo && seasonNum <= hi) {
            if (notes.toLowerCase().includes("muckluck")) return "KC Mucklucks";
          }
        }
      }
    }
    return (f && f.name) || "";
  }

  function formatOrdinal(n) {
    if (!n) return "";
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function computeTopPlayerForTeamSeason(sd, fid, seasonNum) {
    const fStr = String(fid);
    if (!sd) return null;
    const sNum = Number(seasonNum || sd.season || 0);
    const bat = (sd.batting || []).filter(r => String(r.fid) === fStr);
    const pit = (sd.pitching || []).filter(r => String(r.fid) === fStr);

    // Primary: highest combined WAR (bWAR + pWAR) across batters & pitchers
    if (sNum > 0) {
      const ctx = computeSeasonLeagueContext(sNum);
      const byPlayer = new Map();
      const ensure = (name) => {
        const sl = slugify(name);
        if (!byPlayer.has(sl)) byPlayer.set(sl, { name, slug: sl, war: 0, hasWar: false });
        return byPlayer.get(sl);
      };

      bat.forEach(r => {
        if (!r || !r.player) return;
        const lg = r.lg || (typeof resolvePlayerLg === "function" ? resolvePlayerLg(fStr, sNum, "") : "");
        const lgB = (ctx.byLg && ctx.byLg[lg] && ctx.byLg[lg].bat && ctx.byLg[lg].bat.obp > 0)
          ? ctx.byLg[lg].bat
          : { obp: ctx.lgOBP || 0.320, slg: ctx.lgSLG || 0.410 };
        const ab = num(r.AB);
        const h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
        const bb = num(r.BB), hbp = num(r.HBP), sf = num(r.SF), sh = num(r.SH);
        const pa = hasVal(r.PA) ? num(r.PA) : (ab + bb + hbp + sf + sh);
        const tb = h + b2 + 2 * b3 + 3 * hr;
        const obpDen = ab + bb + hbp + sf;
        const obp = obpDen > 0 ? (h + bb + hbp) / obpDen : null;
        const slg = ab > 0 ? tb / ab : null;
        const war = (obp !== null && slg !== null && pa > 0)
          ? ((((obp - lgB.obp) * 1.15 + (slg - lgB.slg) * 0.65) * pa) + (pa / 600) * 20) / 10
          : null;
        if (war !== null && isFinite(war)) {
          const entry = ensure(r.player);
          entry.war += war;
          entry.hasWar = true;
        }
      });

      pit.forEach(r => {
        if (!r || !r.player) return;
        const lg = r.lg || (typeof resolvePlayerLg === "function" ? resolvePlayerLg(fStr, sNum, "") : "");
        const lgP = (ctx.byLg && ctx.byLg[lg] && ctx.byLg[lg].pit && ctx.byLg[lg].pit.ip > 0)
          ? ctx.byLg[lg].pit
          : { lgERA: ctx.lgERA || 4.20, cFIP: ctx.cFIP || 3.10, lgFIP: ctx.lgFIP || 4.20 };
        const ip3 = ipToThirds(r.IP, r.IP_str);
        const ip = ip3 / 3;
        const hr = num(r.HR), bb = num(r.BB), hbp = num(r.HBP), so = num(r.SO);
        const fip = ip > 0 ? (((13 * hr) + (3 * (bb + hbp)) - (2 * so)) / ip) + lgP.cFIP : null;
        const war = (fip !== null && ip > 0)
          ? (((lgP.lgFIP + 1.0 - fip) / 10.0) * (ip / 9.0))
          : null;
        if (war !== null && isFinite(war)) {
          const entry = ensure(r.player);
          entry.war += war;
          entry.hasWar = true;
        }
      });

      let bestWar = -1e9;
      let bestEntry = null;
      byPlayer.forEach(entry => {
        if (entry.hasWar && entry.war > bestWar) {
          bestWar = entry.war;
          bestEntry = entry;
        }
      });
      if (bestEntry) {
        return {
          name: bestEntry.name,
          slug: bestEntry.slug,
          stat: fmtDec(bestEntry.war, 1),
          war: bestEntry.war,
        };
      }
    }

    // Fallback: RC / OPS for batters, IP / ERA for pitchers (only when WAR cannot be computed)
    let best = null;
    if (bat.length) {
      const qual = bat.filter(r => num(r.AB) >= 100);
      const pool = qual.length ? qual : bat;
      let bestScore = -1e9;
      pool.forEach(r => {
        const score = hasVal(r.RC) ? num(r.RC) : (num(r.OPS) * Math.max(1, num(r.AB)));
        if (score > bestScore) {
          bestScore = score;
          best = {
            name: r.player,
            slug: slugify(r.player),
            stat: hasVal(r.RC) ? fmtDec(r.RC, 1) : fmtRate(r.OPS, 3),
          };
        }
      });
    } else if (pit.length) {
      let bestIp = -1;
      pit.forEach(r => {
        const ip3 = ipToThirds(r.IP, r.IP_str);
        if (ip3 > bestIp) {
          bestIp = ip3;
          best = { name: r.player, slug: slugify(r.player), stat: fmtDec(r.ERA, 2) };
        }
      });
    }
    return best;
  }

  function formatPlayoffTokens(h) {
    if (!h || typeof h !== "object") return "";
    if (h.playoffs) {
      const s = String(h.playoffs).trim();
      if (/lost\s+ws/i.test(s)) return s.replace(/won\s+lcs\s*\((lost\s+ws[^)]*)\)/i, "$1");
      if (/lost\s+lcs/i.test(s)) return s.replace(/won\s+dcs\s*\((lost\s+lcs[^)]*)\)/i, "$1");
      return s;
    }
    if (h.ws === true) return h.ws_score ? `Won WS (${h.ws_score})` : "Won WS";
    if (h.lcs === true) return "Lost WS";
    if (h.dcs === true) return "Lost LCS";
    if (h.div === true) return "Won Div";
    if (h.wc === true) return "Wild Card";
    return "";
  }

  function lookupStadiumMeta(bph, parkName) {
    if (!bph || !parkName) return null;
    const sm = bph.stadium_meta;
    if (!sm || typeof sm !== "object") return null;
    if (sm[parkName]) return sm[parkName];
    const target = String(parkName).trim().toLowerCase();
    const matchKey = Object.keys(sm).find(k => k.trim().toLowerCase() === target);
    return matchKey ? sm[matchKey] : null;
  }

  function formatStadiumLocation(meta) {
    if (!meta || typeof meta !== "object") return "";
    const parts = [meta.city, meta.state_or_country || meta.state || meta.country].filter(v => v !== undefined && v !== null && String(v).trim() !== "");
    return parts.join(", ");
  }

  function getHistoricalBallparkForSeason(bph, fid, seasonNum) {
    if (!bph || typeof bph !== "object") return "";
    const fStr = String(fid);
    const sStr = String(seasonNum);
    const checkObj = (obj) => {
      if (!obj || typeof obj !== "object") return "";
      const byS = obj.ballparks_by_season || obj.history_by_season || obj.seasons || obj;
      const entry = byS[sStr];
      if (!entry) return "";
      if (typeof entry === "string") return entry.trim();
      if (typeof entry === "object") return String(entry.ballpark || entry.stadium || "").trim();
      return "";
    };
    if (bph.franchises) {
      const fEntry = Array.isArray(bph.franchises)
        ? bph.franchises.find(x => x && String(x.fid) === fStr)
        : bph.franchises[fStr];
      const hit = checkObj(fEntry);
      if (hit) return hit;
    }
    if (bph.by_franchise && bph.by_franchise[fStr]) {
      const hit = checkObj(bph.by_franchise[fStr]);
      if (hit) return hit;
    }
    if (bph.ballparks_by_season && bph.ballparks_by_season[fStr]) {
      const hit = checkObj(bph.ballparks_by_season[fStr]);
      if (hit) return hit;
    }
    // Exact fill_ballparks.py schema: bph.seasons[str(season)].ballparks = [{ fid, ballpark, franchise, dims, effects, meta }, ...]
    if (bph.seasons && typeof bph.seasons === "object") {
      const sBucket = bph.seasons[sStr];
      const rows = sBucket && (Array.isArray(sBucket.ballparks) ? sBucket.ballparks : (Array.isArray(sBucket) ? sBucket : null));
      if (rows) {
        const hit = rows.find(r => r && String(r.fid) === fStr);
        if (hit && hit.ballpark) return String(hit.ballpark).trim();
      }
    }
    return "";
  }

  function lookupPlayerProfile(ppData, pObj, slug) {
    if (!ppData || typeof ppData !== "object") return null;
    const pool = (ppData.players && typeof ppData.players === "object") ? ppData.players : ppData;
    const candidates = [];
    if (pObj && pObj.pid) candidates.push(String(pObj.pid));
    if (slug) candidates.push(String(slug));
    if (pObj && pObj.name) {
      candidates.push(String(pObj.name));
      candidates.push(String(pObj.name).toLowerCase());
      candidates.push(slugify(pObj.name));
    }
    if (Array.isArray(pool)) {
      const lowName = pObj && pObj.name ? String(pObj.name).trim().toLowerCase() : "";
      const pidStr = pObj && pObj.pid ? String(pObj.pid) : "";
      return pool.find(e => e && ((pidStr && String(e.pid || e.player_id || "") === pidStr) || (lowName && String(e.name || e.player || "").trim().toLowerCase() === lowName))) || null;
    }
    for (const k of candidates) {
      if (pool[k]) return pool[k];
    }
    const lowName = pObj && pObj.name ? String(pObj.name).trim().toLowerCase() : "";
    if (lowName) {
      const matchKey = Object.keys(pool).find(k => {
        const e = pool[k];
        return (k.trim().toLowerCase() === lowName) || (e && typeof e === "object" && String(e.name || e.player || "").trim().toLowerCase() === lowName);
      });
      if (matchKey) return pool[matchKey];
    }
    return null;
  }

  function normalizeLgDiv(lgRaw, divRaw) {
    const lgStr = (typeof lgRaw === "string") ? lgRaw.trim() : "";
    const divStr = (typeof divRaw === "string") ? divRaw.trim() : "";
    if (divStr && /^(AL|NL)\b/i.test(divStr)) return divStr;
    if (lgStr && /^(AL|NL)\s+/i.test(lgStr)) return lgStr;
    if (lgStr && divStr && /^(AL|NL)$/i.test(lgStr)) return `${lgStr.toUpperCase()} ${divStr}`;
    if (divStr) return divStr;
    return lgStr;
  }

  async function renderFranchise(fid) {
    await ensureAllSeasonsLoaded();
    const [,,, , bsAll] = await Promise.all([
      ensureRatingsLoaded(),
      ensureBudgetsLoaded(),
      ensureHistoryLoaded("awards"),
      ensureHistoryLoaded("player_awards"),
      ensureAllBoxscoresLoaded(),
    ]);
    const fhAll = await ensureHistoryLoaded("franchises_history");
    const fhList = (fhAll && Array.isArray(fhAll.franchises)) ? fhAll.franchises : [];
    const fhRec = fhList.find(x => String(x.fid) === String(fid)) || null;
    const bpAll = await ensureHistoryLoaded("ballparks");
    const bpList = (bpAll && Array.isArray(bpAll.ballparks)) ? bpAll.ballparks : [];
    const bpRec = bpList.find(x => String(x.fid) === String(fid)) || null;
    const bpHist = await ensureHistoryLoaded("ballparks_history");
    const f = getFranchise(fid);
    const s67Park = (bpRec && bpRec.ballpark) || (f.ballpark_s67 && f.ballpark_s67.ballpark) || (fhRec && fhRec.s67_ballpark) || "";
    const baseLg = (typeof (fhRec && fhRec.lg) === "string" && fhRec.lg) || (typeof f.lg === "string" ? f.lg : "");
    const rawDiv = (typeof f.div === "string" && f.div) || (typeof (fhRec && fhRec.div) === "string" && fhRec.div) || "";
    const displayDiv = normalizeLgDiv(baseLg, rawDiv);
    const displayName = f.name || (fhRec && (fhRec.current_name || fhRec.s67_name)) || String(fid);
    const seasons = getLoadedSeasonsDesc();
    const yrMap = {}; // seasonNum -> unified row
    let totW = 0, totL = 0, totTies = 0;

    seasons.forEach(s => {
      const sd = STATE.seasonsCache[s];
      if (!sd || !sd.teams) return;
      const t = sd.teams[String(fid)];
      if (!t) return;
      const byDiv = getStandingsByDiv(sd);
      const dList = byDiv[t.div] || [];
      const found = dList.find(x => String(x.fid) === String(fid));
      const finish = found ? found.finish : null;
      const divSize = dList.length || 4;
      const gbRaw = found ? found.gb : "—";
      const gbDisp = (!gbRaw || gbRaw === "—" || gbRaw === "--") ? "--" : (String(gbRaw).includes(".") ? String(gbRaw) : `${gbRaw}.0`);
      const w = num(t.w), l = num(t.l), ties = num(t.ties, 0);
      const g = num(t.g, w + l + ties);
      const tbRows = (sd.batting || []).filter(r => String(r.fid) === String(fid));
      const tpRows = (sd.pitching || []).filter(r => String(r.fid) === String(fid));
      const rVal = hasVal(t.r) ? num(t.r) : (tbRows.some(r => hasVal(r.R)) ? tbRows.reduce((acc, r) => acc + num(r.R), 0) : null);
      const raVal = hasVal(t.ra) ? num(t.ra) : (tpRows.some(r => hasVal(r.R)) ? tpRows.reduce((acc, r) => acc + num(r.R), 0) : null);
      let pythPct = null;
      if (rVal !== null && raVal !== null && (rVal > 0 || raVal > 0)) {
        const r2 = Math.pow(rVal, 1.83), ra2 = Math.pow(raVal, 1.83);
        pythPct = r2 / (r2 + ra2);
      }
      const nBat = (sd.batting || []).filter(r => String(r.fid) === String(fid)).length || null;
      const nPit = (sd.pitching || []).filter(r => String(r.fid) === String(fid)).length || null;
      const topP = t.top_player
        ? { name: t.top_player, slug: slugify(t.top_player), stat: hasVal(t.top_player_val) ? fmtDec(t.top_player_val, 1) : "" }
        : computeTopPlayerForTeamSeason(sd, fid, s);

      totW += w; totL += l; totTies += ties;
      yrMap[s] = {
        season: s,
        linked: true,
        tm: t.name || f.name,
        owner: t.owner || resolveOwnerForSeason(f, s),
        lg: normalizeLgDiv(t.lg || baseLg, typeof t.div === "string" ? t.div : "") || displayDiv || "",
        ballpark: getHistoricalBallparkForSeason(bpHist, fid, s) || t.ballpark || t.stadium || ((s >= 67 && s67Park) ? s67Park : ""),
        g, w, l, ties,
        pct: g > 0 ? w / g : 0,
        pyth: pythPct,
        finish,
        finishDisp: finish ? `${formatOrdinal(finish)} of ${divSize}` : "",
        gb: gbDisp,
        gbNum: gbDisp === "--" ? 0 : parseFloat(gbDisp),
        playoffs: t.playoffs || "",
        r: rVal, ra: raVal,
        attendance: hasVal(t.attendance) ? num(t.attendance) : null,
        batAge: hasVal(t.bat_age) ? num(t.bat_age) : (computeTeamWeightedAges(sd, fid, s).batAge),
        pAge: hasVal(t.p_age) ? num(t.p_age) : (computeTeamWeightedAges(sd, fid, s).pAge),
        nBat, nPit,
        topPlayer: topP,
      };
    });

    // Merge earlier archive records (e.g. from franchise_records_archive or data/history/*.json) into the EXACT same table
    const archiveRec = (STATE.index.franchise_records_archive && STATE.index.franchise_records_archive[String(fid)]) || [];
    archiveRec.forEach(x => {
      const s = Number(x.season || x.year);
      if (!s) return;
      if (yrMap[s]) {
        if (!yrMap[s].playoffs && x.playoffs) yrMap[s].playoffs = x.playoffs;
        if (!hasVal(yrMap[s].attendance) && hasVal(x.attendance)) yrMap[s].attendance = num(x.attendance);
        if (!hasVal(yrMap[s].batAge) && hasVal(x.bat_age || x.BatAge)) yrMap[s].batAge = num(x.bat_age || x.BatAge);
        if (!hasVal(yrMap[s].pAge) && hasVal(x.p_age || x.PAge)) yrMap[s].pAge = num(x.p_age || x.PAge);
        if (x.owner && !yrMap[s].owner) yrMap[s].owner = x.owner;
        if (x.team_name && !yrMap[s].tm) yrMap[s].tm = x.team_name;
        return;
      }
      const w = num(x.w), l = num(x.l), ties = num(x.ties, 0);
      const g = num(x.g, w + l + ties);
      const rVal = hasVal(x.r) ? num(x.r) : null;
      const raVal = hasVal(x.ra) ? num(x.ra) : null;
      let pythPct = null;
      if (hasVal(x.pyth)) pythPct = num(x.pyth);
      else if (rVal !== null && raVal !== null && (rVal > 0 || raVal > 0)) {
        const r2 = Math.pow(rVal, 1.83), ra2 = Math.pow(raVal, 1.83);
        pythPct = r2 / (r2 + ra2);
      }
      const finishStr = x.finish_text || (x.place ? (String(x.place).includes("of") ? x.place : `${x.place} of 4`) : "");
      const notePlayoff = x.playoffs || (x.note && !/in progress/i.test(x.note) ? x.note : "");
      const gbRaw = hasVal(x.gb) ? String(x.gb) : "";
      const gbDisp = (!gbRaw || gbRaw === "—" || gbRaw === "--") ? "" : (gbRaw.includes(".") ? gbRaw : `${gbRaw}.0`);
      const topP = x.top_player
        ? { name: x.top_player, slug: slugify(x.top_player), stat: hasVal(x.top_player_val) ? fmtDec(x.top_player_val, 1) : "" }
        : null;
      totW += w; totL += l; totTies += ties;
      yrMap[s] = {
        season: s,
        linked: false,
        tm: x.team_name || x.tm || resolveEraNameForSeason(f, s),
        owner: x.owner || resolveOwnerForSeason(f, s),
        lg: x.lg || f.div || f.lg || "",
        g, w, l, ties,
        pct: hasVal(x.pct) ? num(x.pct) : (g > 0 ? w / g : 0),
        pyth: pythPct,
        finish: parseInt(String(x.place || "0"), 10) || null,
        finishDisp: finishStr,
        gb: gbDisp,
        gbNum: gbDisp ? parseFloat(gbDisp) : null,
        playoffs: notePlayoff,
        r: rVal, ra: raVal,
        attendance: hasVal(x.attendance) ? num(x.attendance) : null,
        batAge: hasVal(x.bat_age || x.BatAge) ? num(x.bat_age || x.BatAge) : null,
        pAge: hasVal(x.p_age || x.PAge) ? num(x.p_age || x.PAge) : null,
        nBat: hasVal(x.n_bat || x.num_bat) ? num(x.n_bat || x.num_bat) : null,
        nPit: hasVal(x.n_pit || x.num_pit) ? num(x.n_pit || x.num_pit) : null,
        topPlayer: topP,
      };
    });

    // Merge verified S1-S68 history_by_season from franchises_history.json
    const hbs = (fhRec && fhRec.history_by_season && typeof fhRec.history_by_season === "object")
      ? fhRec.history_by_season
      : null;
    if (hbs) {
      Object.keys(hbs).forEach(k => {
        const h = hbs[k];
        const s = Number((h && h.season) || k);
        if (!s || !h) return;
        const hw = hasVal(h.w) ? num(h.w) : 0;
        const hl = hasVal(h.l) ? num(h.l) : 0;
        const hg = hw + hl;
        const hPo = formatPlayoffTokens(h);
        const hTm = (h.team_name !== undefined && h.team_name !== null && String(h.team_name).trim() !== "")
          ? String(h.team_name).trim()
          : "";
        const hLgStr = normalizeLgDiv(
          (typeof h.lg === "string" && h.lg) ? h.lg : baseLg,
          (typeof h.division === "string" && h.division) ? h.division : (typeof h.div === "string" ? h.div : rawDiv)
        ) || displayDiv || "";
        if (yrMap[s]) {
          // Verified history_by_season takes strict precedence over scraper-stamped sXX.json identity/record fields
          if (hTm) yrMap[s].tm = hTm;
          if (h.owner) yrMap[s].owner = h.owner;
          if (hg > 0) {
            yrMap[s].w = hw;
            yrMap[s].l = hl;
            yrMap[s].g = hg;
            yrMap[s].pct = hasVal(h.pct) ? num(h.pct) : (hw / hg);
          }
          if (h.final_standing) {
            yrMap[s].finish = parseInt(String(h.final_standing), 10) || yrMap[s].finish;
            yrMap[s].finishDisp = String(h.final_standing).includes("of") ? h.final_standing : `${h.final_standing} of 4`;
          }
          if (hPo) yrMap[s].playoffs = hPo;
          yrMap[s].lg = hLgStr || yrMap[s].lg || displayDiv || "";
          const hBp = getHistoricalBallparkForSeason(bpHist, fid, s) || h.ballpark || h.stadium || ((s >= 67 && s67Park) ? s67Park : "");
          if (hBp) yrMap[s].ballpark = hBp;
          return;
        }
        yrMap[s] = {
          season: s,
          linked: false,
          tm: hTm || "—",
          owner: h.owner || resolveOwnerForSeason(f, s) || "",
          lg: hLgStr,
          ballpark: getHistoricalBallparkForSeason(bpHist, fid, s) || h.ballpark || h.stadium || ((s >= 67 && s67Park) ? s67Park : ""),
          g: hg, w: hw, l: hl, ties: 0,
          pct: hasVal(h.pct) ? num(h.pct) : (hg > 0 ? hw / hg : 0),
          pyth: null,
          finish: parseInt(String(h.final_standing || "0"), 10) || null,
          finishDisp: h.final_standing ? (String(h.final_standing).includes("of") ? h.final_standing : `${h.final_standing} of 4`) : "",
          gb: "",
          gbNum: null,
          playoffs: hPo,
          r: null, ra: null,
          attendance: null,
          batAge: null,
          pAge: null,
          nBat: null, nPit: null,
          topPlayer: null,
        };
      });
    }

    // Override S68+ season rows directly from data/boxscores/sXX_players.json
    if (bsAll && typeof bsAll === "object") {
      const fKeyStr = String(fid);
      Object.keys(bsAll).forEach(sk => {
        const sNum = Number(sk);
        const bsEntry = bsAll[sk];
        const bsP = bsEntry && bsEntry.players;
        const bsT = bsP && bsP.teams && bsP.teams[fKeyStr];
        if (!bsT) return;
        const bw = num(bsT.w);
        const bl = num(bsT.l);
        const bg = hasVal(bsT.g) ? num(bsT.g) : (bw + bl);
        const brs = hasVal(bsT.rs) ? num(bsT.rs) : null;
        const bra = hasVal(bsT.ra) ? num(bsT.ra) : null;
        let bPyth = hasVal(bsT.pyth_pct) ? num(bsT.pyth_pct) : null;
        if (bPyth === null && brs !== null && bra !== null && (brs > 0 || bra > 0)) {
          const r2 = Math.pow(brs, 1.83), ra2 = Math.pow(bra, 1.83);
          bPyth = r2 / (r2 + ra2);
        }
        const divStand = bsGetDivisionStandings(sNum, bsP)[fKeyStr] || null;
        const teamAbbr = bsT.abbr || getCanonicalAbbr(fid, f.abbr);
        const counts = bsGetTeamCounts(bsP, fid, teamAbbr);
        if (!yrMap[sNum]) {
          yrMap[sNum] = {
            season: sNum,
            linked: true,
            tm: bsT.name || displayName,
            owner: resolveOwnerForSeason(f, sNum),
            lg: displayDiv || "",
            ballpark: getHistoricalBallparkForSeason(bpHist, fid, sNum) || ((sNum >= 67 && s67Park) ? s67Park : ""),
            g: bg, w: bw, l: bl, ties: 0,
            pct: bg > 0 ? bw / bg : 0,
            pyth: bPyth,
            finish: divStand ? divStand.finish : null,
            finishDisp: divStand ? `${formatOrdinal(divStand.finish)} of ${divStand.divSize}` : "",
            gb: divStand ? divStand.gb : "",
            gbNum: divStand ? divStand.gbNum : 0,
            playoffs: "",
            r: brs, ra: bra,
            attendance: null,
            batAge: null, pAge: null,
            nBat: counts.nBat, nPit: counts.nPit,
            topPlayer: null,
          };
        } else {
          const yr = yrMap[sNum];
          yr.g = bg;
          yr.w = bw;
          yr.l = bl;
          yr.ties = 0;
          yr.pct = hasVal(bsT.wpct) ? num(bsT.wpct) : (bg > 0 ? bw / bg : 0);
          if (brs !== null) yr.r = brs;
          if (bra !== null) yr.ra = bra;
          if (bPyth !== null) yr.pyth = bPyth;
          if (divStand) {
            yr.finish = divStand.finish;
            yr.finishDisp = `${formatOrdinal(divStand.finish)} of ${divStand.divSize}`;
            yr.gb = divStand.gb;
            yr.gbNum = divStand.gbNum;
          }
          if (counts.nBat !== null) yr.nBat = counts.nBat;
          if (counts.nPit !== null) yr.nPit = counts.nPit;
        }
      });
    }

    const tableId = "tbl-hist-" + fid;
    const rows = Object.values(yrMap);
    totW = 0; totL = 0; totTies = 0;
    rows.forEach(r => { totW += num(r.w, 0); totL += num(r.l, 0); totTies += num(r.ties, 0); });
    const st = STATE.sortState[tableId] || { key: "season", dir: "desc" };
    const cols = [
      { key: "season", label: "Year", align: "center" },
      { key: "tm", label: "Tm", align: "left" },
      { key: "owner", label: "Owner", align: "left" },
      { key: "lg", label: "Lg", align: "left" },
      { key: "ballpark", label: "Ballpark", align: "left" },
      { key: "g", label: "G" },
      { key: "w", label: "W" },
      { key: "l", label: "L" },
      { key: "pct", label: "W-L%" },
      { key: "pyth", label: "pythW-L%" },
      { key: "finish", label: "Finish", align: "center" },
      { key: "gb", label: "GB" },
      { key: "playoffs", label: "Playoffs", align: "left" },
      { key: "r", label: "R" },
      { key: "ra", label: "RA" },
      { key: "batAge", label: "BatAge" },
      { key: "pAge", label: "PAge" },
      { key: "nBat", label: "#Bat" },
      { key: "nPit", label: "#P" },
      { key: "topPlayerName", label: "Top Player", align: "left" },
    ];

    rows.sort((a, b) => {
      const k = st.key;
      const getV = r => {
        if (k === "gb") return r.gbNum;
        if (k === "topPlayerName") return r.topPlayer ? r.topPlayer.name : "";
        return r[k];
      };
      const av = getV(a), bv = getV(b);
      const aM = !hasVal(av), bM = !hasVal(bv);
      if (aM && bM) return b.season - a.season;
      if (aM) return 1;
      if (bM) return -1;
      if (typeof av === "number" && typeof bv === "number") return st.dir === "asc" ? av - bv : bv - av;
      const sa = String(av).toLowerCase(), sb = String(bv).toLowerCase();
      if (sa < sb) return st.dir === "asc" ? -1 : 1;
      if (sa > sb) return st.dir === "asc" ? 1 : -1;
      return b.season - a.season;
    });

    const headerCells = cols.map(c => {
      const cls = [];
      if (c.align === "left") cls.push("left");
      else if (c.align === "center") cls.push("center");
      cls.push("sortable");
      if (st.key === c.key) cls.push(st.dir === "asc" ? "sort-asc" : "sort-desc");
      return `<th class="${cls.join(" ")}" data-table="${esc(tableId)}" data-key="${esc(c.key)}">${esc(c.label)}</th>`;
    }).join("");

    const footerCells = cols.map(c => {
      const cls = c.align === "left" ? "left" : (c.align === "center" ? "center" : "");
      return `<th class="${cls}">${esc(c.label)}</th>`;
    }).join("");

    const bodyRows = rows.map(r => {
      const yrCell = r.linked
        ? `<a href="#/teams/${fid}/${r.season}">${r.season}</a>`
        : `${r.season}`;
      const tmCell = r.linked
        ? `<a href="#/teams/${fid}/${r.season}">${esc(r.tm)}</a>`
        : `${esc(r.tm)}`;
      const dhMark = r.season >= 67 ? `<sup class="dh-sup" title="Universal DH era (S67+)">*</sup>` : "";
      const lgCell = r.linked
        ? `<a href="#/seasons/${r.season}">${esc(r.lg)}</a>${dhMark}`
        : `${esc(r.lg)}${dhMark}`;
      const topCell = r.topPlayer
        ? `<a href="#/players/${esc(r.topPlayer.slug)}">${esc(r.topPlayer.name)}</a>${r.topPlayer.stat ? ` (${esc(r.topPlayer.stat)})` : ""}`
        : "";
      const playoffCell = r.playoffs
        ? (r.linked ? `<a href="#/teams/${fid}/${r.season}">${esc(r.playoffs)}</a>` : esc(r.playoffs))
        : "";

      return `<tr>
        <td class="center">${yrCell}</td>
        <td class="left">${tmCell}</td>
        <td class="left">${esc(r.owner)}</td>
        <td class="left">${lgCell}</td>
        <td class="left">${r.ballpark ? esc(r.ballpark) : "—"}</td>
        <td>${r.g > 0 ? fmtInt(r.g) : ""}</td>
        <td>${r.g > 0 ? fmtInt(r.w) : ""}</td>
        <td>${r.g > 0 ? fmtInt(r.l) : ""}</td>
        <td>${r.g > 0 ? fmtRate(r.pct, 3) : ""}</td>
        <td>${r.pyth !== null ? fmtRate(r.pyth, 3) : ""}</td>
        <td class="center">${esc(r.finishDisp)}</td>
        <td>${esc(r.gb)}</td>
        <td class="left">${playoffCell}</td>
        <td>${r.r !== null ? fmtInt(r.r) : ""}</td>
        <td>${r.ra !== null ? fmtInt(r.ra) : ""}</td>
        <td>${r.batAge !== null ? fmtDec(r.batAge, 1) : ""}</td>
        <td>${r.pAge !== null ? fmtDec(r.pAge, 1) : ""}</td>
        <td>${r.nBat !== null ? fmtInt(r.nBat) : ""}</td>
        <td>${r.nPit !== null ? fmtInt(r.nPit) : ""}</td>
        <td class="left">${topCell}</td>
      </tr>`;
    }).join("");

    const shortName = displayName.split(" ").slice(-1)[0];
    const latestLinked = rows.filter(r => r.linked).sort((a, b) => b.season - a.season)[0];
    const totG = totW + totL + totTies;

    // Classic Baseball-Reference Franchise Encyclopedia summary stats
    const sortedDesc = rows.slice().sort((a, b) => b.season - a.season);
    const firstYr = sortedDesc.length ? sortedDesc[sortedDesc.length - 1].season : null;
    const lastYr = sortedDesc.length ? sortedDesc[0].season : null;
    const seenTmNames = new Set();
    const teamNamesList = [];
    sortedDesc.forEach(r => {
      const nm = String(r.tm || "").trim();
      if (!nm || nm === "—" || nm === "-") return;
      const key = nm.toLowerCase();
      if (!seenTmNames.has(key)) {
        seenTmNames.add(key);
        teamNamesList.push(nm);
      }
    });
    const playoffApps = rows.filter(r => r.playoffs && String(r.playoffs).trim() !== "").length;
    const pennants = rows.filter(r => /^(Won|Lost)\s+WS\b/i.test(String(r.playoffs || "").trim())).length;
    const wsTitles = rows.filter(r => /^Won\s+WS\b/i.test(String(r.playoffs || "").trim())).length;
    const ownerTotals = {};
    rows.forEach(r => {
      const ow = String(r.owner || "").trim();
      if (!ow || ow === "—" || ow === "-") return;
      if (!ownerTotals[ow]) ownerTotals[ow] = { owner: ow, w: 0, l: 0 };
      ownerTotals[ow].w += num(r.w, 0);
      ownerTotals[ow].l += num(r.l, 0);
    });
    const ownerList = Object.values(ownerTotals).sort((a, b) => {
      if (b.w !== a.w) return b.w - a.w;
      const aPct = (a.w + a.l) > 0 ? a.w / (a.w + a.l) : 0;
      const bPct = (b.w + b.l) > 0 ? b.w / (b.w + b.l) : 0;
      return bPct - aPct;
    });
    const topOwner = ownerList[0] || null;
    const topOwnerG = topOwner ? (topOwner.w + topOwner.l) : 0;
    const franchiseCoachesHtml = await renderTeamCoachesSection(fid, null, { showBrowseLink: true });

    return `
      <div class="bref-fr-layout">
        <aside class="bref-sidebar">
          <div class="bref-sidebar-title"><a href="#/teams/${fid}">${esc(shortName)} History</a></div>
          <div class="bref-sb-group">
            <div class="bref-sb-heading">Year-by-Year Stats <span class="chev">&#9662;</span></div>
            <ul class="bref-sb-links">
              ${latestLinked ? `<li><a href="#/teams/${fid}/${latestLinked.season}">${latestLinked.season} ${esc(shortName)}</a></li>` : ""}
              <li><a href="#/teams/${fid}">Franchise History</a></li>
              <li><a href="#/teams">All Franchises</a></li>
            </ul>
          </div>
          <div class="bref-sb-group">
            <div class="bref-sb-heading">Leaders <span class="chev">&#9662;</span></div>
            <ul class="bref-sb-links">
              ${latestLinked ? `<li><a href="#/leaders/${latestLinked.season}">Season ${latestLinked.season} Leaders</a></li>` : ""}
              <li><a href="#/records/franchise/${fid}">All-Time Records</a></li>
              <li><a href="#/leaders">League Leaders</a></li>
            </ul>
          </div>
          <div class="bref-sb-group">
            <div class="bref-sb-heading">People <span class="chev">&#9662;</span></div>
            <ul class="bref-sb-links">
              <li><a href="#/players">Player Directory</a></li>
            </ul>
          </div>
          <div class="bref-sb-group" style="border-bottom:none;">
            <div class="bref-sb-heading">On this page <span class="chev">&#9652;</span></div>
            <ul class="bref-sb-links">
              <li><a href="#/teams/${fid}">Year-by-Year Record</a></li>
              <li><a href="#/seasons">Browse Seasons</a></li>
            </ul>
          </div>
        </aside>

        <div class="bref-fr-main">
          <div class="bref-fr-header">
            <h1 class="page-title">${esc(displayName)} Team History &amp; Encyclopedia</h1>
            <div class="bref-fr-meta">
              ${teamNamesList.length ? `<p><strong>Team Names:</strong> ${esc(teamNamesList.join(", "))}</p>` : ""}
              <p><strong>Seasons:</strong> ${rows.length}${firstYr !== null ? ` (S${firstYr} to S${lastYr})` : ""}</p>
              <p><strong>Record:</strong> ${totW}-${totL}${totTies ? `-${totTies}` : ""}, ${fmtRate(totG > 0 ? totW / totG : 0, 3)} W-L%${displayDiv ? ` &nbsp;(${esc(displayDiv)})` : ""}</p>
              <p><strong>Playoff Appearances:</strong> ${playoffApps}</p>
              <p><strong>Pennants:</strong> ${pennants}</p>
              <p><strong>World Championships:</strong> ${wsTitles}</p>
              ${topOwner ? `<p><strong>Winningest Owner:</strong> ${esc(topOwner.owner)}, ${topOwner.w}-${topOwner.l}, ${fmtRate(topOwnerG > 0 ? topOwner.w / topOwnerG : 0, 3)} W-L%</p>` : ""}
            </div>
          </div>
          <div class="bref-hist-wrap">
            <table class="bref-hist-table" id="${esc(tableId)}">
              <thead><tr>${headerCells}</tr></thead>
              <tbody>${bodyRows || `<tr><td colspan="${cols.length}" class="left">No seasons loaded.</td></tr>`}</tbody>
              <tfoot><tr>${footerCells}</tr></tfoot>
            </table>
          </div>
          <p class="dh-legend"><sup class="dh-sup">*</sup> Universal DH (S67+) &mdash; AL/NL leagues unchanged across all seasons (S1&ndash;S66: AL DH, NL no DH &middot; S67+: Universal DH). Unverified historic team names shown as &mdash;.</p>
          ${renderFranchiseBudgetSection(fid, yrMap)}
          ${(() => {
            const bp = f.ballpark_s67 || bpRec;
            if (!bp || !bp.dimensions) return "";
            const dm = bp.dimensions, ef = bp.effects || {};
            const meta = lookupStadiumMeta(bpHist, bp.ballpark);
            const loc = formatStadiumLocation(meta);
            const metaBits = [];
            if (loc) metaBits.push(`<strong>Location:</strong> ${esc(loc)}`);
            if (meta && hasVal(meta.capacity)) metaBits.push(`<strong>Capacity:</strong> ${fmtInt(meta.capacity)}`);
            if (meta && meta.surface) metaBits.push(`<strong>Surface:</strong> ${esc(meta.surface)}`);
            if (meta && meta.roof) metaBits.push(`<strong>Roof:</strong> ${esc(meta.roof)}`);
            if (meta && hasVal(meta.opened)) metaBits.push(`<strong>Opened:</strong> ${esc(meta.opened)}`);
            const metaHtml = metaBits.length ? `<p style="margin:0 0 8px;font-size:11.5px;color:#333;">${metaBits.join(" &nbsp;|&nbsp; ")}</p>` : "";
            return `<div class="card">
              <h3 class="card-title">Ballpark — ${esc(bp.ballpark)} <a href="#/ballparks">All Ballparks</a></h3>
              <div class="card-body">${metaHtml}
                <div style="font-size:11px;font-weight:700;color:#555;margin-bottom:3px;">Dimensions (ft)</div>
                <div class="park-grid">
                  <div class="park-chip"><div class="pk-k">LF</div><div class="pk-v">${dm.lf}</div></div>
                  <div class="park-chip"><div class="pk-k">LCF</div><div class="pk-v">${dm.lcf}</div></div>
                  <div class="park-chip"><div class="pk-k">CF</div><div class="pk-v">${dm.cf}</div></div>
                  <div class="park-chip"><div class="pk-k">RCF</div><div class="pk-v">${dm.rcf}</div></div>
                  <div class="park-chip"><div class="pk-k">RF</div><div class="pk-v">${dm.rf}</div></div>
                </div>
                <div style="font-size:11px;font-weight:700;color:#555;margin:10px 0 3px;">Park Effects</div>
                <div class="park-grid">
                  <div class="park-chip"><div class="pk-k">1B</div><div class="pk-v">${fmtEff(ef["1b"])}</div></div>
                  <div class="park-chip"><div class="pk-k">2B</div><div class="pk-v">${fmtEff(ef["2b"])}</div></div>
                  <div class="park-chip"><div class="pk-k">3B</div><div class="pk-v">${fmtEff(ef["3b"])}</div></div>
                  <div class="park-chip"><div class="pk-k">HR LF</div><div class="pk-v">${fmtEff(ef.hr_lf)}</div></div>
                  <div class="park-chip"><div class="pk-k">HR RF</div><div class="pk-v">${fmtEff(ef.hr_rf)}</div></div>
                </div>
              </div>
            </div>`;
          })()}
          ${franchiseCoachesHtml}
        </div>
      </div>
    `;
  }

  function batStdCols(includeTeam) {
    const cols = [
      { key: "player", label: "Name", align: "left", render: r => `<a href="#/players/${slugify(r.player)}"><strong>${esc(r.player)}</strong></a>` },
    ];
    if (includeTeam) cols.push({ key: "team", label: "Tm", align: "center", render: r => `<a href="#/teams/${r.fid}/${r.season}">${esc(r.team)}</a>` });
    cols.push(
      { key: "Pos", label: "Pos", align: "center" },
      { key: "G", label: "G", render: r => fmtInt(r.G) },
      { key: "PA", label: "PA", render: r => fmtInt(r.PA) },
      { key: "AB", label: "AB", render: r => fmtInt(r.AB) },
      { key: "R", label: "R", render: r => fmtInt(r.R) },
      { key: "H", label: "H", render: r => fmtInt(r.H) },
      { key: "2B", label: "2B", render: r => fmtInt(r["2B"]) },
      { key: "3B", label: "3B", render: r => fmtInt(r["3B"]) },
      { key: "HR", label: "HR", render: r => fmtInt(r.HR) },
      { key: "RBI", label: "RBI", render: r => fmtInt(r.RBI) },
      { key: "SB", label: "SB", render: r => fmtInt(r.SB) },
      { key: "CS", label: "CS", render: r => fmtInt(r.CS) },
      { key: "BB", label: "BB", render: r => fmtInt(r.BB) },
      { key: "SO", label: "SO", render: r => fmtInt(r.SO) },
      { key: "AVG", label: "BA", render: r => fmtRate(r.AVG, 3) },
      { key: "OBP", label: "OBP", render: r => fmtRate(r.OBP, 3) },
      { key: "SLG", label: "SLG", render: r => fmtRate(r.SLG, 3) },
      { key: "OPS", label: "OPS", render: r => fmtRate(r.OPS, 3) },
      { key: "HBP", label: "HBP", render: r => fmtInt(r.HBP) },
      { key: "rbi_2out", label: "2Out RBI", render: r => hasVal(r.rbi_2out) ? fmtInt(r.rbi_2out) : "" },
      { key: "iso", label: "ISO", render: r => hasVal(r.iso) ? fmtRate(r.iso, 3) : (hasVal(r.ISO) ? fmtRate(r.ISO, 3) : "") },
      { key: "babip", label: "BABIP", render: r => hasVal(r.babip) ? fmtRate(r.babip, 3) : "" },
      { key: "woba", label: "wOBA", render: r => hasVal(r.woba) ? fmtRate(r.woba, 3) : "" },
      { key: "wrc_plus", label: "wRC+", render: r => hasVal(r.wrc_plus) ? fmtInt(r.wrc_plus) : "" },
      { key: "wpa", label: "WPA", render: r => bsBlankSigned(r.wpa, 2) },
      { key: "re24", label: "RE24", render: r => bsBlankSigned(r.re24, 2) },
    );
    return cols;
  }

  function batAdvCols() {
    return [
      { key: "player", label: "Name", align: "left", render: r => `<a href="#/players/${slugify(r.player)}"><strong>${esc(r.player)}</strong></a>` },
      { key: "Pos", label: "Pos", align: "center" },
      { key: "G", label: "G", render: r => fmtInt(r.G) },
      { key: "PA", label: "PA", render: r => fmtInt(r.PA) },
      { key: "IBB", label: "IBB", render: r => fmtInt(r.IBB) },
      { key: "SF", label: "SF", render: r => fmtInt(r.SF) },
      { key: "SH", label: "SH", render: r => fmtInt(r.SH) },
      { key: "GIDP", label: "GIDP", render: r => fmtInt(r.GIDP) },
      { key: "ISO", label: "ISO", render: r => fmtRate(r.ISO, 3) },
      { key: "SecA", label: "SecA", render: r => fmtRate(r.SecA, 3) },
      { key: "RC", label: "RC", render: r => fmtDec(r.RC, 2) },
    ];
  }

  function pitStdCols(includeTeam) {
    const cols = [
      { key: "player", label: "Name", align: "left", render: r => `<a href="#/players/${slugify(r.player)}"><strong>${esc(r.player)}</strong></a>` },
    ];
    if (includeTeam) cols.push({ key: "team", label: "Tm", align: "center", render: r => `<a href="#/teams/${r.fid}/${r.season}">${esc(r.team)}</a>` });
    cols.push(
      { key: "W", label: "W", render: r => fmtInt(r.W) },
      { key: "L", label: "L", render: r => fmtInt(r.L) },
      { key: "ERA", label: "ERA", render: r => fmtDec(r.ERA, 2) },
      { key: "G", label: "G", render: r => fmtInt(r.G) },
      { key: "GS", label: "GS", render: r => fmtInt(r.GS) },
      { key: "CG", label: "CG", render: r => fmtInt(r.CG) },
      { key: "SHO", label: "SHO", render: r => fmtInt(r.SHO) },
      { key: "SV", label: "SV", render: r => fmtInt(r.SV) },
      { key: "SVO", label: "SVO", render: r => fmtInt(r.SVO) },
      { key: "IP", label: "IP", sortVal: r => ipToThirds(r.IP, r.IP_str), render: r => esc(r.IP_str || thirdsToIpStr(ipToThirds(r.IP, r.IP_str))) },
      { key: "H", label: "H", render: r => fmtInt(r.H) },
      { key: "R", label: "R", render: r => fmtInt(r.R) },
      { key: "ER", label: "ER", render: r => fmtInt(r.ER) },
      { key: "HR", label: "HR", render: r => fmtInt(r.HR) },
      { key: "BB", label: "BB", render: r => fmtInt(r.BB) },
      { key: "SO", label: "SO", render: r => fmtInt(r.SO) },
      { key: "WHIP", label: "WHIP", render: r => fmtDec(r.WHIP, 2) },
      { key: "pc", label: "PC", render: r => hasVal(r.pc) ? fmtInt(r.pc) : "" },
      { key: "pc_ip", label: "PC/IP", render: r => hasVal(r.pc_ip) ? fmtDec(r.pc_ip, 1) : "" },
      { key: "qs", label: "QS", render: r => hasVal(r.qs) ? fmtInt(r.qs) : (hasVal(r.QS) ? fmtInt(r.QS) : "") },
      { key: "gsc_avg", label: "GSc", render: r => hasVal(r.gsc_avg) ? fmtDec(r.gsc_avg, 1) : "" },
      { key: "hld", label: "HLD", render: r => hasVal(r.hld) ? fmtInt(r.hld) : "" },
      { key: "bs", label: "BS", render: r => hasVal(r.bs) ? fmtInt(r.bs) : "" },
      { key: "gb_pct", label: "GB%", render: r => bsBlankPct(r.gb_pct, 1) },
      { key: "fb_pct", label: "FB%", render: r => bsBlankPct(r.fb_pct, 1) },
      { key: "k_pct", label: "K%", render: r => bsBlankPct(r.k_pct, 1) },
      { key: "bb_pct", label: "BB%", render: r => bsBlankPct(r.bb_pct, 1) },
      { key: "fip", label: "FIP", render: r => hasVal(r.fip) ? fmtDec(r.fip, 2) : "" },
      { key: "xfip", label: "xFIP", render: r => hasVal(r.xfip) ? fmtDec(r.xfip, 2) : "" },
      { key: "wpa", label: "WPA", render: r => bsBlankSigned(r.wpa, 2) },
      { key: "re24", label: "RE24", render: r => bsBlankSigned(r.re24, 2) },
    );
    return cols;
  }

  function pitAdvCols() {
    return [
      { key: "player", label: "Name", align: "left", render: r => `<a href="#/players/${slugify(r.player)}"><strong>${esc(r.player)}</strong></a>` },
      { key: "G", label: "G", render: r => fmtInt(r.G) },
      { key: "GS", label: "GS", render: r => fmtInt(r.GS) },
      { key: "BFP", label: "BF", render: r => fmtInt(r.BFP) },
      { key: "QS", label: "QS", render: r => fmtInt(r.QS) },
      { key: "IR", label: "IR", render: r => fmtInt(r.IR) },
      { key: "IRS", label: "IRS", render: r => fmtInt(r.IRS) },
      { key: "IBB", label: "IBB", render: r => fmtInt(r.IBB) },
      { key: "HBP", label: "HBP", render: r => fmtInt(r.HBP) },
      { key: "WP", label: "WP", render: r => fmtInt(r.WP) },
      { key: "BK", label: "BK", render: r => fmtInt(r.BK) },
      { key: "GIDP", label: "GIDP", render: r => fmtInt(r.GIDP) },
      { key: "ERC", label: "ERC", render: r => fmtDec(r.ERC, 2) },
    ];
  }

  function fldStdCols(includeTeam) {
    const cols = [
      { key: "player", label: "Name", align: "left", render: r => `<a href="#/players/${slugify(r.player)}"><strong>${esc(r.player)}</strong></a>` },
    ];
    if (includeTeam) cols.push({ key: "team", label: "Tm", align: "center", render: r => `<a href="#/teams/${r.fid}/${r.season}">${esc(r.team)}</a>` });
    cols.push(
      { key: "pos", label: "Pos", align: "center" },
      { key: "GP", label: "G", render: r => fmtInt(r.GP) },
      { key: "GS", label: "GS", render: r => fmtInt(r.GS) },
      { key: "Inn", label: "Inn", sortVal: r => ipToThirds(null, r.Inn), render: r => esc(r.Inn || "—") },
      { key: "PO", label: "PO", render: r => fmtInt(r.PO) },
      { key: "A", label: "A", render: r => fmtInt(r.A) },
      { key: "E", label: "E", render: r => fmtInt(r.E) },
      { key: "DP", label: "DP", render: r => fmtInt(r.DP) },
      { key: "Fld%", label: "Fld%", render: r => fmtRate(r["Fld%"], 3) },
      { key: "RF", label: "RF/9", render: r => fmtDec(r.RF, 2) },
      { key: "net_pm", label: "+/-", render: r => bsBlankSigned(r.net_pm, 1) },
      { key: "sb_a", label: "SB_a", render: r => hasVal(r.sb_a) ? fmtInt(r.sb_a) : "" },
      { key: "cs_a", label: "CS_a", render: r => hasVal(r.cs_a) ? fmtInt(r.cs_a) : "" },
      { key: "pb", label: "PB", render: r => hasVal(r.pb) ? fmtInt(r.pb) : "" },
    );
    return cols;
  }

  function fldExtCols(includeTeam) {
    const cols = [
      { key: "player", label: "Name", align: "left", render: r => `<a href="#/players/${slugify(r.player)}"><strong>${esc(r.player)}</strong></a>` },
    ];
    if (includeTeam) cols.push({ key: "team", label: "Tm", align: "center", render: r => `<a href="#/teams/${r.fid}/${r.season}">${esc(r.team)}</a>` });
    cols.push(
      { key: "pos", label: "Pos", align: "center" },
      { key: "GP", label: "G", render: r => fmtInt(r.GP) },
      { key: "GS", label: "GS", render: r => fmtInt(r.GS) },
      { key: "Inn", label: "Inn", sortVal: r => ipToThirds(null, r.Inn), render: r => esc(r.Inn || "—") },
      { key: "PB", label: "PB", render: r => fmtInt(r.PB) },
      { key: "CS", label: "CS", render: r => fmtInt(r.CS) },
      { key: "SBA", label: "SBA", render: r => fmtInt(r.SBA) },
      { key: "CS%", label: "CS%", render: r => fmtRate(r["CS%"], 3) },
      { key: "PK", label: "PK", render: r => fmtInt(r.PK) },
      { key: "C_ERA", label: "C ERA", render: r => num(r.C_ERA) > 0 ? fmtDec(r.C_ERA, 2) : "—" },
    );
    return cols;
  }

  function batTotalsFooter(rows) {
    const sum = k => rows.some(r => hasVal(r[k])) ? rows.reduce((a, r) => a + num(r[k]), 0) : null;
    const ab = sum("AB") || 0, h = sum("H") || 0, b2 = sum("2B") || 0, b3 = sum("3B") || 0, hr = sum("HR") || 0;
    const bb = sum("BB") || 0, hbp = sum("HBP"), sf = sum("SF");
    const tb = h + b2 + 2 * b3 + 3 * hr;
    const avg = ab > 0 ? h / ab : null;
    const obpDen = ab + bb + (hbp || 0) + (sf || 0);
    const obp = obpDen > 0 ? (h + bb + (hbp || 0)) / obpDen : null;
    const slg = ab > 0 ? tb / ab : null;
    return [{
      _rowClass: "total-row",
      player: "Team Totals",
      Pos: "", G: "", PA: fmtInt(sum("PA")), AB: fmtInt(ab),
      R: fmtInt(sum("R")), H: fmtInt(h), "2B": fmtInt(b2), "3B": fmtInt(b3), HR: fmtInt(hr),
      RBI: fmtInt(sum("RBI")), SB: fmtInt(sum("SB")), CS: fmtInt(sum("CS")),
      BB: fmtInt(bb), SO: fmtInt(sum("SO")), HBP: fmtInt(hbp),
      AVG: fmtRate(avg, 3), OBP: fmtRate(obp, 3), SLG: fmtRate(slg, 3),
      OPS: (obp !== null && slg !== null) ? fmtRate(obp + slg, 3) : "—",
    }];
  }

  function pitTotalsFooter(rows) {
    const sum = k => rows.some(r => hasVal(r[k])) ? rows.reduce((a, r) => a + num(r[k]), 0) : null;
    const thirds = rows.reduce((a, r) => a + ipToThirds(r.IP, r.IP_str), 0);
    const ip = thirds / 3;
    const h = sum("H") || 0, er = sum("ER") || 0, bb = sum("BB") || 0;
    return [{
      _rowClass: "total-row",
      player: "Team Totals",
      W: fmtInt(sum("W")), L: fmtInt(sum("L")),
      ERA: ip > 0 ? fmtDec((er * 9) / ip, 2) : "—",
      G: fmtInt(sum("G")), GS: fmtInt(sum("GS")), CG: fmtInt(sum("CG")), SHO: fmtInt(sum("SHO")),
      SV: fmtInt(sum("SV")), SVO: fmtInt(sum("SVO")),
      IP: thirdsToIpStr(thirds),
      H: fmtInt(h), R: fmtInt(sum("R")), ER: fmtInt(er), HR: fmtInt(sum("HR")),
      BB: fmtInt(bb), SO: fmtInt(sum("SO")),
      WHIP: ip > 0 ? fmtDec((bb + h) / ip, 2) : "—",
    }];
  }

  async function renderTeamSeason(fid, seasonNum) {
    const s = Number(seasonNum);
    const sd = await ensureSeasonLoaded(s);
    if (!sd) return `<div class="empty-note">Season ${s} is not loaded.</div>`;
    await ensureRatingsLoaded();
    const f = getFranchise(fid);
    const fStr = String(fid);
    const t = (sd.teams || {})[fStr];
    if (!t) return `<div class="empty-note">No Season ${s} data found for ${esc(f.name)}.</div>`;

    // Load historical franchise, playoffs, and ballpark records for finish/playoff summary
    const [fhAllTs, poAllTs, bsTs] = await Promise.all([
      ensureHistoryLoaded("franchises_history"),
      ensureHistoryLoaded("playoffs"),
      s >= 68 ? ensureBoxscoresLoaded(s) : Promise.resolve(null),
    ]);
    const fhMapTs = {};
    if (fhAllTs && Array.isArray(fhAllTs.franchises)) {
      fhAllTs.franchises.forEach(rec => {
        if (rec && rec.fid !== undefined && rec.fid !== null) fhMapTs[String(rec.fid)] = rec;
      });
    } else if (fhAllTs && fhAllTs.franchises && typeof fhAllTs.franchises === "object") {
      Object.assign(fhMapTs, fhAllTs.franchises);
    }
    const fHistObj = fhMapTs[fStr] || null;
    const hRow = (fHistObj && fHistObj.history_by_season && (fHistObj.history_by_season[String(s)] || fHistObj.history_by_season[s])) || {};
    const fullTmName = hRow.team_name || t.name || f.name || f.abbr;
    const tmOwner = hRow.owner || t.owner || f.owner || "—";
    const tmW = hasVal(hRow.w) ? num(hRow.w) : num(t.w);
    const tmL = hasVal(hRow.l) ? num(hRow.l) : num(t.l);
    const tmG = hasVal(hRow.g) ? num(hRow.g) : (hasVal(t.g) ? num(t.g) : (tmW + tmL));
    const tmPct = hasVal(hRow.pct) ? num(hRow.pct) : (tmG > 0 ? tmW / tmG : null);
    const tmFinish = hRow.final_standing || hRow.finish || t.finish || "";
    const tmGB = hasVal(t.gb) ? t.gb : (hasVal(hRow.gb) ? hRow.gb : "");
    const tmPlayoffs = formatPlayoffTokens(hRow.playoffs || t.playoffs || "");
    const rawLg = hRow.lg || (fHistObj && fHistObj.lg) || t.lg || f.lg || "";
    const rawDiv = hRow.div || (fHistObj && fHistObj.div) || t.div || f.div || "";
    const lgDivStr = (typeof normalizeLgDiv === "function") ? normalizeLgDiv(rawLg, rawDiv) : `${rawLg} ${rawDiv}`.trim();
    const tmLg = String(rawLg || "").toUpperCase().includes("NL") ? "NL" : "AL";

    const getTsSeasonTeamName = (targetFid, fallback) => {
      const fo = fhMapTs[String(targetFid)];
      const hr = fo && fo.history_by_season && (fo.history_by_season[String(s)] || fo.history_by_season[s]);
      if (hr && hr.team_name) return hr.team_name;
      return targetFid ? getCanonicalTeamName(targetFid, fallback || "") : (fallback || "—");
    };

    const buildTeamPoResultHtml = () => {
      const brAll = (poAllTs && poAllTs.brackets && typeof poAllTs.brackets === "object") ? poAllTs.brackets : {};
      const br = brAll[String(s)] || (s === 67 && poAllTs && poAllTs.season_67_ml_bracket ? poAllTs.season_67_ml_bracket : null);
      const matchTeam = (m) => {
        if (!m) return null;
        if (String(m.winner_fid) === fStr) return { won: true, score: m.series_score || "", oppName: m.loser || "", oppFid: m.loser_fid };
        if (String(m.loser_fid) === fStr) return { won: false, score: m.series_score || "", oppName: m.winner || "", oppFid: m.winner_fid };
        return null;
      };
      const fmtOpp = (res, roundLabel) => {
        const oppDisp = res.oppFid ? `<a href="#/teams/${esc(res.oppFid)}/${s}">${esc(getTsSeasonTeamName(res.oppFid, res.oppName))}</a>` : esc(res.oppName || "—");
        const detail = [res.score, `vs. ${oppDisp}`].filter(Boolean).join(" ");
        return `${res.won ? "Won" : "Lost"} ${roundLabel}${detail ? ` (${detail})` : ""}`;
      };
      if (br) {
        if (br.world_series) {
          const r = matchTeam(br.world_series);
          if (r) return fmtOpp(r, "World Series");
        }
        const al = br.AL || {}, nl = br.NL || {};
        if (al.alcs) { const r = matchTeam(al.alcs); if (r && !r.won) return fmtOpp(r, "ALCS"); }
        if (nl.nlcs) { const r = matchTeam(nl.nlcs); if (r && !r.won) return fmtOpp(r, "NLCS"); }
        for (const m of (al.alds || [])) { const r = matchTeam(m); if (r && !r.won) return fmtOpp(r, "ALDS"); }
        for (const m of (nl.nlds || [])) { const r = matchTeam(m); if (r && !r.won) return fmtOpp(r, "NLDS"); }
        for (const m of (al.play_in || [])) { const r = matchTeam(m); if (r && !r.won) return fmtOpp(r, "AL Play-In"); }
        for (const m of (nl.play_in || [])) { const r = matchTeam(m); if (r && !r.won) return fmtOpp(r, "NL Play-In"); }
      }
      if (hRow.ws === true) return "Won World Series";
      if (hRow.lcs === true) return "Lost World Series";
      if (hRow.dcs === true) return `Lost ${tmLg}CS`;
      if (hRow.div === true || hRow.wc === true) return "Lost Div Series";
      if (tmPlayoffs) return esc(tmPlayoffs);
      return "";
    };
    const tmPlayoffsHtml = buildTeamPoResultHtml();

    // Ballpark + venue metadata from ballparks_history.json / history_by_season
    const bphData = (STATE.history && STATE.history.ballparks_history) || null;
    let bpName = hRow.ballpark || hRow.stadium || "";
    let bpLoc = "";
    if (!bpName && bphData && typeof getHistoricalBallparkForSeason === "function") {
      bpName = getHistoricalBallparkForSeason(bphData, fid, s) || "";
    }
    if (bpName && bphData && typeof lookupStadiumMeta === "function") {
      const meta = lookupStadiumMeta(bphData, bpName);
      if (meta) {
        const parts = [meta.city, meta.state_or_country || meta.state || meta.country].filter(Boolean);
        if (parts.length) bpLoc = parts.join(", ");
      }
    }

    // Load profiles & awards lookup helpers
    const ppData = (STATE.history && STATE.history.player_profiles) || null;
    const paDirect = (STATE.history && STATE.history.player_awards && STATE.history.player_awards.players) || null;
    const curSeasonForAge = Number((STATE.index && STATE.index.current_season) || getLoadedSeasonsDesc()[0] || 68);
    const getProf = (name) => {
      if (!ppData) return null;
      const sl = slugify(name);
      return (typeof lookupPlayerProfile === "function") ? lookupPlayerProfile(ppData, { name, slug: sl }, sl) : null;
    };
    await ensureRatingsLoaded();
    await ensureBudgetsLoaded();
    const getAge = (prof, row) => {
      const bio = (prof && (prof.bio || prof)) || {};
      const ref = row ? { pid: row.pid || row._player_id, name: row.player || row.name } : null;
      return getPlayerAgeForSeason(ref, s, bio);
    };
    const getHandMark = (prof, isPitcher) => {
      if (!prof) return "";
      const bio = prof.bio || prof;
      const h = String(isPitcher ? (bio.throws || "") : (bio.bats || "")).trim().toUpperCase();
      if (!h) return "";
      if (!isPitcher && (h.startsWith("S") || h === "B" || h.includes("BOTH"))) return "#";
      if (h.startsWith("L")) return "*";
      return "";
    };
    const paFullTs = (STATE.history && STATE.history.player_awards) || null;
    const lgAwMapTs = getLeagueAwardsMap();
    const getAwCodes = (name, prof, rowPid) => {
      const sl = slugify(name);
      const list = [];
      const seen = new Set();
      const pushList = (arr) => {
        (arr || []).forEach(a => {
          if (!a || !a.award || Number(a.season || a.year) !== s) return;
          const k = `${String(a.award).toLowerCase()}|${String(a.level || "ML").toLowerCase()}`;
          if (seen.has(k)) return;
          seen.add(k);
          list.push(a);
        });
      };
      if (lgAwMapTs[sl]) pushList(lgAwMapTs[sl]);
      const paList = lookupPlayerAwardsEntries(paFullTs, name, rowPid, sl);
      if (paList.length) pushList(paList);
      if (prof && Array.isArray(prof.awards)) pushList(prof.awards);
      return getSeasonAwardCodes(list, s);
    };

    // Season league context for OPS+, wOBA/rOBA, Rbat+, WAR, ERA+, FIP
    const ctx = computeSeasonLeagueContext(s);
    const lgB = (ctx.byLg && ctx.byLg[tmLg] && ctx.byLg[tmLg].bat && ctx.byLg[tmLg].bat.obp > 0) ? ctx.byLg[tmLg].bat : { obp: ctx.lgOBP || 0.320, slg: ctx.lgSLG || 0.400, ops: ctx.lgOPS || 0.720 };
    const lgP = (ctx.byLg && ctx.byLg[tmLg] && ctx.byLg[tmLg].pit && ctx.byLg[tmLg].pit.lgERA > 0) ? ctx.byLg[tmLg].pit : { lgERA: ctx.lgERA || 4.00, cFIP: ctx.cFIP || 3.10, lgFIP: ctx.lgFIP || 4.00 };

    // Compute league-season wOBA (linear weights) from all teams' batting rows in this season
    const calcWoba = (h, b2, b3, hr, bb, ibb, hbp, ab, sf) => {
      const s1 = Math.max(0, h - b2 - b3 - hr);
      const ubb = Math.max(0, bb - ibb);
      const den = ab + ubb + sf + hbp;
      if (den <= 0) return null;
      return (0.69 * ubb + 0.72 * hbp + 0.89 * s1 + 1.27 * b2 + 1.62 * b3 + 2.10 * hr) / den;
    };
    const allBatRows = (sd.batting || []);
    let lgWobaNum = 0, lgWobaDen = 0;
    allBatRows.forEach(r => {
      if (r.lg && String(r.lg).toUpperCase() !== tmLg) return;
      const ab = num(r.AB), h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
      const bb = num(r.BB), ibb = num(r.IBB), hbp = num(r.HBP), sf = num(r.SF);
      const s1 = Math.max(0, h - b2 - b3 - hr), ubb = Math.max(0, bb - ibb);
      lgWobaNum += (0.69 * ubb + 0.72 * hbp + 0.89 * s1 + 1.27 * b2 + 1.62 * b3 + 2.10 * hr);
      lgWobaDen += (ab + ubb + sf + hbp);
    });
    const lgWoba = lgWobaDen > 0 ? (lgWobaNum / lgWobaDen) : 0.315;

    // Filter team rows (swap in normalized postseason rows when Playoffs mode is active)
    const pModeTs = STATE.playerMode || "reg";
    let poTeamTs = null;
    if (pModeTs === "po") {
      const poSTs = await ensurePlayoffSeasonLoaded(s);
      poTeamTs = extractPlayoffTeamTables(poSTs, fid);
    }
    const bsPlayersTs = (pModeTs !== "po" && bsTs && bsTs.players) ? bsTs.players : null;
    const rawBat = pModeTs === "po"
      ? (poTeamTs ? poTeamTs.batting.map(r => normalizePoStatRow(r, s, fid, poTeamTs.abbr, poTeamTs.lg)) : [])
      : allBatRows.filter(r => String(r.fid) === fStr).map(r => bsPlayersTs ? bsApplyBatOverlay(r, bsGetTeamStint(bsFindPlayerRecord(bsPlayersTs, "batting", r.player, r.pid, slugify(r.player), r.team || f.abbr), fStr, r.team || f.abbr)) : r);
    const rawPit = pModeTs === "po"
      ? (poTeamTs ? poTeamTs.pitching.map(r => normalizePoStatRow(r, s, fid, poTeamTs.abbr, poTeamTs.lg)) : [])
      : (sd.pitching || []).filter(r => String(r.fid) === fStr).map(r => bsPlayersTs ? bsApplyPitOverlay(r, bsGetTeamStint(bsFindPlayerRecord(bsPlayersTs, "pitching", r.player, r.pid, slugify(r.player), r.team || f.abbr), fStr, r.team || f.abbr)) : r);
    const rawFld = pModeTs === "po"
      ? (poTeamTs ? poTeamTs.fielding.map(r => normalizePoStatRow(r, s, fid, poTeamTs.abbr, poTeamTs.lg)) : [])
      : (sd.fielding || []).filter(r => String(r.fid) === fStr).map(r => bsPlayersTs ? bsApplyFldOverlay(r, bsGetTeamStint(bsFindPlayerRecord(bsPlayersTs, "fielding", r.player, r.pid, slugify(r.player), r.team || f.abbr), fStr, r.team || f.abbr)) : r);
    const rawFex = pModeTs === "po" ? [] : (sd.fielding_ext || []).filter(r => String(r.fid) === fStr);

    // Map fielding appearances per player for starter lineup & B-Ref Pos summary
    const posCodeMap = { P: "1", C: "2", "1B": "3", "2B": "4", "3B": "5", SS: "6", LF: "7", CF: "8", RF: "9", DH: "D" };
    const fldByPlayer = {}; // slug -> [{pos, g, gs, inn3}]
    rawFld.forEach(r => {
      const sl = slugify(r.player);
      const pos = String(r.pos || r.Pos || r.POS || r.position || r.Position || "").trim().toUpperCase();
      if (!pos) return;
      if (!fldByPlayer[sl]) fldByPlayer[sl] = [];
      fldByPlayer[sl].push({
        pos,
        g: hasVal(r.GP) ? num(r.GP) : num(r.G),
        gs: hasVal(r.GS) ? num(r.GS) : 0,
        inn3: ipToThirds(r.Inn !== undefined ? r.Inn : r.INN, String(r.Inn !== undefined ? r.Inn : (r.INN || ""))),
      });
    });
    const pitcherSlugs = new Set(rawPit.map(r => slugify(r.player)));
    const getPosSummary = (sl) => {
      const list = (fldByPlayer[sl] || []).slice().sort((a, b) => (b.gs - a.gs) || (b.g - a.g));
      if (!list.length) return pitcherSlugs.has(sl) ? "1" : "";
      const primary = list.filter(x => x.gs >= 10);
      const secondary = list.filter(x => x.gs < 10);
      const fmt = arr => arr.map(x => posCodeMap[x.pos] || x.pos).join("");
      if (primary.length) return `*${fmt(primary)}${secondary.length ? "/" + fmt(secondary) : ""}`;
      return fmt(list);
    };
    const getPrimaryPos = (sl, rowPos) => {
      const list = (fldByPlayer[sl] || []).slice().sort((a, b) => (b.gs - a.gs) || (b.g - a.g));
      if (list.length) return list[0].pos;
      const rp = String(rowPos || "").trim().toUpperCase();
      if (rp) return rp;
      return pitcherSlugs.has(sl) ? "P" : "";
    };

    // Enrich Batting rows
    const bat = rawBat.map(r => {
      const sl = slugify(r.player);
      const prof = getProf(r.player);
      const ab = num(r.AB), h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
      const bb = num(r.BB), ibb = hasVal(r.IBB) ? num(r.IBB) : 0, so = num(r.SO);
      const hbp = hasVal(r.HBP) ? num(r.HBP) : 0, sf = hasVal(r.SF) ? num(r.SF) : 0, sh = hasVal(r.SH) ? num(r.SH) : 0;
      const pa = hasVal(r.PA) ? num(r.PA) : (ab + bb + hbp + sf + sh);
      const tb = h + b2 + 2 * b3 + 3 * hr;
      const avg = ab > 0 ? h / ab : null;
      const obpDen = ab + bb + hbp + sf;
      const obp = obpDen > 0 ? (h + bb + hbp) / obpDen : null;
      const slg = ab > 0 ? tb / ab : null;
      const ops = (obp !== null && slg !== null) ? (obp + slg) : null;
      const opsPlus = (obp !== null && slg !== null && lgB.obp > 0 && lgB.slg > 0) ? Math.round(100 * ((obp / lgB.obp) + (slg / lgB.slg) - 1)) : null;
      const roba = calcWoba(h, b2, b3, hr, bb, ibb, hbp, ab, sf);
      const rbatPlus = (roba !== null && lgWoba > 0) ? Math.round(100 * (roba / lgWoba)) : null;
      const war = (obp !== null && slg !== null && pa > 0) ? ((((obp - lgB.obp) * 1.15 + (slg - lgB.slg) * 0.65) * pa) + (pa / 600) * 20) / 10 : null;
      const aw = getAwCodes(r.player, prof, r.pid);
      const priPos = getPrimaryPos(sl, r.pos || r.Pos);
      return Object.assign({}, r, {
        _sl: sl, _age: getAge(prof, r), _hand: getHandMark(prof, false), _priPos: priPos, _posSum: getPosSummary(sl),
        _isP: pitcherSlugs.has(sl) && priPos === "P",
        _pa: pa, _tb: tb, _avg: avg, _obp: obp, _slg: slg, _ops: ops,
        _opsPlus: opsPlus, _roba: roba, _rbatPlus: rbatPlus, _war: war,
        _aw: aw.codes, _isAS: aw.isAS,
      });
    });

    // 3-Tier B-Ref Batting Grouping: Starters (C..DH), Bench (PA desc), Pitchers (PA desc)
    const lineupOrder = ["C", "1B", "2B", "SS", "3B", "LF", "CF", "RF", "DH"];
    const usedSlugs = new Set();
    const starters = [];
    lineupOrder.forEach(pos => {
      const cands = bat.filter(b => !usedSlugs.has(b._sl) && !b._isP && (fldByPlayer[b._sl] || []).some(fp => fp.pos === pos));
      let best = null;
      if (cands.length) {
        cands.sort((a, b) => {
          const fa = (fldByPlayer[a._sl] || []).find(fp => fp.pos === pos) || { gs: 0, g: 0 };
          const fb = (fldByPlayer[b._sl] || []).find(fp => fp.pos === pos) || { gs: 0, g: 0 };
          return (fb.gs - fa.gs) || (fb.g - fa.g) || (b._pa - a._pa);
        });
        best = cands[0];
      } else {
        const fbCands = bat.filter(b => !usedSlugs.has(b._sl) && !b._isP && b._priPos === pos);
        if (fbCands.length) {
          fbCands.sort((a, b) => b._pa - a._pa);
          best = fbCands[0];
        }
      }
      if (best) {
        usedSlugs.add(best._sl);
        starters.push(Object.assign({}, best, { _lineupPos: pos, _isStarter: true }));
      }
    });
    const bench = bat.filter(b => !usedSlugs.has(b._sl) && !b._isP).sort((a, b) => b._pa - a._pa);
    bench.forEach(b => usedSlugs.add(b._sl));
    const batPitchers = bat.filter(b => !usedSlugs.has(b._sl)).sort((a, b) => b._pa - a._pa);

    const batHeaders = [
      { label: "Rk", align: "right" }, { label: "Player", align: "left" }, { label: "Age", align: "right" },
      { label: "Pos", align: "center" }, { label: "WAR", align: "right" }, { label: "G", align: "right" },
      { label: "PA", align: "right" }, { label: "AB", align: "right" }, { label: "R", align: "right" },
      { label: "H", align: "right" }, { label: "2B", align: "right" }, { label: "3B", align: "right" },
      { label: "HR", align: "right" }, { label: "RBI", align: "right" }, { label: "SB", align: "right" },
      { label: "CS", align: "right" }, { label: "BB", align: "right" }, { label: "SO", align: "right" },
      { label: "BA", align: "right" }, { label: "OBP", align: "right" }, { label: "SLG", align: "right" },
      { label: "OPS", align: "right" }, { label: "OPS+", align: "right" }, { label: "rOBA", align: "right" },
      { label: "Rbat+", align: "right" }, { label: "TB", align: "right" }, { label: "GIDP", align: "right" },
      { label: "HBP", align: "right" }, { label: "SH", align: "right" }, { label: "SF", align: "right" },
      { label: "IBB", align: "right" },
      { label: "2Out RBI", align: "right" }, { label: "ISO", align: "right" }, { label: "BABIP", align: "right" },
      { label: "wOBA", align: "right" }, { label: "wRC+", align: "right" }, { label: "WPA", align: "right" }, { label: "RE24", align: "right" },
      { label: "Pos", align: "left" }, { label: "Awards", align: "left" },
    ];
    const renderBatHdrRow = (isRepeat) => `<tr${isRepeat ? ' class="bref-repeat-hdr"' : ''}>${batHeaders.map(h => `<th style="text-align:${h.align};">${h.label}</th>`).join("")}</tr>`;
    const renderBatDataRow = (r, rk) => {
      const posTxt = r._isStarter ? `<strong>${esc(r._lineupPos)}</strong>` : esc(r._priPos || "—");
      return `<tr>
        <td style="text-align:right;">${rk}</td>
        <td style="text-align:left;white-space:nowrap;"><a href="#/players/${r._sl}">${esc(r.player)}</a>${r._hand}${r._isAS ? '<span class="bref-as-star" title="All-Star">★</span>' : ''}</td>
        <td style="text-align:right;">${r._age !== null ? r._age : ""}</td>
        <td style="text-align:center;">${posTxt}</td>
        <td style="text-align:right;">${r._war !== null ? applyBlackInk(r._war.toFixed(1), "bat", "WAR", r._war, tmLg, s, true) : ""}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r.G), "bat", "G", num(r.G), tmLg, s, true)}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r._pa), "bat", "PA", r._pa, tmLg, s, true)}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r.AB), "bat", "AB", num(r.AB), tmLg, s, true)}</td>
        <td style="text-align:right;">${hasVal(r.R) ? applyBlackInk(fmtInt(r.R), "bat", "R", num(r.R), tmLg, s, true) : ""}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r.H), "bat", "H", num(r.H), tmLg, s, true)}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r["2B"]), "bat", "2B", num(r["2B"]), tmLg, s, true)}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r["3B"]), "bat", "3B", num(r["3B"]), tmLg, s, true)}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r.HR), "bat", "HR", num(r.HR), tmLg, s, true)}</td>
        <td style="text-align:right;">${hasVal(r.RBI) ? applyBlackInk(fmtInt(r.RBI), "bat", "RBI", num(r.RBI), tmLg, s, true) : ""}</td>
        <td style="text-align:right;">${hasVal(r.SB) ? applyBlackInk(fmtInt(r.SB), "bat", "SB", num(r.SB), tmLg, s, true) : ""}</td>
        <td style="text-align:right;">${hasVal(r.CS) ? fmtInt(r.CS) : ""}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r.BB), "bat", "BB", num(r.BB), tmLg, s, true)}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r.SO), "bat", "SO", num(r.SO), tmLg, s, true)}</td>
        <td style="text-align:right;">${r._avg !== null ? applyBlackInk(fmtRate(r._avg, 3), "bat", "AVG", r._avg, tmLg, s, r._pa >= ctx.minPA) : ""}</td>
        <td style="text-align:right;">${r._obp !== null ? applyBlackInk(fmtRate(r._obp, 3), "bat", "OBP", r._obp, tmLg, s, r._pa >= ctx.minPA) : ""}</td>
        <td style="text-align:right;">${r._slg !== null ? applyBlackInk(fmtRate(r._slg, 3), "bat", "SLG", r._slg, tmLg, s, r._pa >= ctx.minPA) : ""}</td>
        <td style="text-align:right;">${r._ops !== null ? applyBlackInk(fmtRate(r._ops, 3), "bat", "OPS", r._ops, tmLg, s, r._pa >= ctx.minPA) : ""}</td>
        <td style="text-align:right;">${r._opsPlus !== null ? applyBlackInk(String(r._opsPlus), "bat", "OPS+", r._opsPlus, tmLg, s, r._pa >= ctx.minPA) : ""}</td>
        <td style="text-align:right;">${r._roba !== null ? fmtRate(r._roba, 3) : ""}</td>
        <td style="text-align:right;">${r._rbatPlus !== null ? r._rbatPlus : ""}</td>
        <td style="text-align:right;">${applyBlackInk(fmtInt(r._tb), "bat", "TB", r._tb, tmLg, s, true)}</td>
        <td style="text-align:right;">${hasVal(r.GIDP) ? fmtInt(r.GIDP) : ""}</td>
        <td style="text-align:right;">${hasVal(r.HBP) ? fmtInt(r.HBP) : ""}</td>
        <td style="text-align:right;">${hasVal(r.SH) ? fmtInt(r.SH) : ""}</td>
        <td style="text-align:right;">${hasVal(r.SF) ? fmtInt(r.SF) : ""}</td>
        <td style="text-align:right;">${hasVal(r.IBB) ? fmtInt(r.IBB) : ""}</td>
        <td style="text-align:right;">${hasVal(r.rbi_2out) ? fmtInt(r.rbi_2out) : ""}</td>
        <td style="text-align:right;">${hasVal(r.iso) ? fmtRate(r.iso, 3) : ""}</td>
        <td style="text-align:right;">${hasVal(r.babip) ? fmtRate(r.babip, 3) : ""}</td>
        <td style="text-align:right;">${hasVal(r.woba) ? fmtRate(r.woba, 3) : ""}</td>
        <td style="text-align:right;">${hasVal(r.wrc_plus) ? fmtInt(r.wrc_plus) : ""}</td>
        <td style="text-align:right;">${bsBlankSigned(r.wpa, 2)}</td>
        <td style="text-align:right;">${bsBlankSigned(r.re24, 2)}</td>
        <td style="text-align:left;white-space:nowrap;">${esc(r._posSum)}</td>
        <td style="text-align:left;white-space:nowrap;">${r._aw ? `<span style="font-size:10.5px;color:#0000cc;">${esc(r._aw)}</span>` : ""}</td>
      </tr>`;
    };

    let bRk = 1, batBodyHtml = "";
    starters.forEach(r => { batBodyHtml += renderBatDataRow(r, bRk++); });
    if (bench.length) {
      if (starters.length) batBodyHtml += renderBatHdrRow(true);
      bench.forEach(r => { batBodyHtml += renderBatDataRow(r, bRk++); });
    }
    if (batPitchers.length) {
      if (starters.length || bench.length) batBodyHtml += renderBatHdrRow(true);
      batPitchers.forEach(r => { batBodyHtml += renderBatDataRow(r, bRk++); });
    }

    // Team Batting Totals (recomputed from summed totals)
    const bSum = k => bat.some(r => hasVal(r[k])) ? bat.reduce((a, r) => a + num(r[k]), 0) : null;
    const bAb = bSum("AB") || 0, bH = bSum("H") || 0, b2 = bSum("2B") || 0, b3 = bSum("3B") || 0, bHr = bSum("HR") || 0;
    const bBb = bSum("BB") || 0, bIbb = bSum("IBB") || 0, bSo = bSum("SO") || 0, bHbp = bSum("HBP") || 0, bSf = bSum("SF") || 0, bSh = bSum("SH") || 0;
    const bPa = bat.reduce((a, r) => a + r._pa, 0);
    const bTb = bH + b2 + 2 * b3 + 3 * bHr;
    const bAvg = bAb > 0 ? bH / bAb : null;
    const bObpDen = bAb + bBb + bHbp + bSf;
    const bObp = bObpDen > 0 ? (bH + bBb + bHbp) / bObpDen : null;
    const bSlg = bAb > 0 ? bTb / bAb : null;
    const bOps = (bObp !== null && bSlg !== null) ? (bObp + bSlg) : null;
    const bOpsPlus = (bObp !== null && bSlg !== null && lgB.obp > 0 && lgB.slg > 0) ? Math.round(100 * ((bObp / lgB.obp) + (bSlg / lgB.slg) - 1)) : null;
    const bRoba = calcWoba(bH, b2, b3, bHr, bBb, bIbb, bHbp, bAb, bSf);
    const bRbatPlus = (bRoba !== null && lgWoba > 0) ? Math.round(100 * (bRoba / lgWoba)) : null;
    const bWar = bat.reduce((a, r) => a + (r._war !== null ? r._war : 0), 0);
    const batFootHtml = `<tr class="team-total-row">
      <td></td><td style="text-align:left;">Team Totals</td><td></td><td></td>
      <td style="text-align:right;">${bWar.toFixed(1)}</td>
      <td style="text-align:right;">${fmtInt(tmG)}</td>
      <td style="text-align:right;">${fmtInt(bPa)}</td>
      <td style="text-align:right;">${fmtInt(bAb)}</td>
      <td style="text-align:right;">${bSum("R") !== null ? fmtInt(bSum("R")) : ""}</td>
      <td style="text-align:right;">${fmtInt(bH)}</td>
      <td style="text-align:right;">${fmtInt(b2)}</td>
      <td style="text-align:right;">${fmtInt(b3)}</td>
      <td style="text-align:right;">${fmtInt(bHr)}</td>
      <td style="text-align:right;">${bSum("RBI") !== null ? fmtInt(bSum("RBI")) : ""}</td>
      <td style="text-align:right;">${bSum("SB") !== null ? fmtInt(bSum("SB")) : ""}</td>
      <td style="text-align:right;">${bSum("CS") !== null ? fmtInt(bSum("CS")) : ""}</td>
      <td style="text-align:right;">${fmtInt(bBb)}</td>
      <td style="text-align:right;">${fmtInt(bSo)}</td>
      <td style="text-align:right;">${bAvg !== null ? fmtRate(bAvg, 3) : ""}</td>
      <td style="text-align:right;">${bObp !== null ? fmtRate(bObp, 3) : ""}</td>
      <td style="text-align:right;">${bSlg !== null ? fmtRate(bSlg, 3) : ""}</td>
      <td style="text-align:right;">${bOps !== null ? fmtRate(bOps, 3) : ""}</td>
      <td style="text-align:right;">${bOpsPlus !== null ? bOpsPlus : ""}</td>
      <td style="text-align:right;">${bRoba !== null ? fmtRate(bRoba, 3) : ""}</td>
      <td style="text-align:right;">${bRbatPlus !== null ? bRbatPlus : ""}</td>
      <td style="text-align:right;">${fmtInt(bTb)}</td>
      <td style="text-align:right;">${bSum("GIDP") !== null ? fmtInt(bSum("GIDP")) : ""}</td>
      <td style="text-align:right;">${bSum("HBP") !== null ? fmtInt(bSum("HBP")) : ""}</td>
      <td style="text-align:right;">${bSum("SH") !== null ? fmtInt(bSum("SH")) : ""}</td>
      <td style="text-align:right;">${bSum("SF") !== null ? fmtInt(bSum("SF")) : ""}</td>
      <td style="text-align:right;">${bSum("IBB") !== null ? fmtInt(bSum("IBB")) : ""}</td>
      <td style="text-align:right;">${bSum("rbi_2out") !== null ? fmtInt(bSum("rbi_2out")) : ""}</td>
      <td></td><td></td><td></td><td></td>
      <td style="text-align:right;">${bSum("wpa") !== null ? bsBlankSigned(bSum("wpa"), 2) : ""}</td>
      <td style="text-align:right;">${bSum("re24") !== null ? bsBlankSigned(bSum("re24"), 2) : ""}</td>
      <td></td><td></td>
    </tr>`;
    const batTableHtml = `<div class="bref-ts-bat-wrap"><table class="stats" id="tb-${fid}-${s}"><thead>${renderBatHdrRow(false)}</thead><tbody>${batBodyHtml}</tbody><tfoot>${batFootHtml}</tfoot></table></div>`;

    // Enrich Pitching rows & SP / RP grouping
    const pit = rawPit.map(r => {
      const sl = slugify(r.player);
      const prof = getProf(r.player);
      const w = num(r.W), l = num(r.L), g = num(r.G), gs = num(r.GS);
      const ip3 = ipToThirds(r.IP, r.IP_str), ip = ip3 / 3;
      const h = num(r.H), er = num(r.ER), hr = num(r.HR), bb = num(r.BB), so = num(r.SO), hbp = num(r.HBP);
      const wlPct = (w + l) > 0 ? w / (w + l) : null;
      const era = hasVal(r.ERA) ? num(r.ERA) : (ip > 0 ? (er * 9) / ip : null);
      const whip = ip > 0 ? (bb + h) / ip : null;
      const h9 = ip > 0 ? (h * 9) / ip : null;
      const hr9 = ip > 0 ? (hr * 9) / ip : null;
      const bb9 = ip > 0 ? (bb * 9) / ip : null;
      const so9 = ip > 0 ? (so * 9) / ip : null;
      const sobb = bb > 0 ? so / bb : null;
      const fip = ip > 0 ? (((13 * hr) + (3 * (bb + hbp)) - (2 * so)) / ip) + lgP.cFIP : null;
      const eraPlus = (era !== null && era > 0 && lgP.lgERA > 0) ? Math.round(100 * (lgP.lgERA / era)) : null;
      const war = (fip !== null && ip > 0) ? (((lgP.lgFIP + 1.0 - fip) / 10.0) * (ip / 9.0)) : null;
      const aw = getAwCodes(r.player, prof, r.pid);
      const isSP = gs >= Math.max(1, Math.ceil(g * 0.4));
      return Object.assign({}, r, {
        _sl: sl, _age: getAge(prof, r), _hand: getHandMark(prof, true), _posRole: isSP ? "SP" : "RP", _isSP: isSP,
        _thirds: ip3, _ip: ip, _wlpct: wlPct, _era: era, _whip: whip, _h9: h9, _hr9: hr9,
        _bb9: bb9, _so9: so9, _sobb: sobb, _fip: fip, _eraPlus: eraPlus, _war: war,
        _aw: aw.codes, _isAS: aw.isAS,
      });
    });

    const startersP = pit.filter(x => x._isSP).sort((a, b) => (num(b.GS) - num(a.GS)) || (b._thirds - a._thirds));
    const relieversP = pit.filter(x => !x._isSP).sort((a, b) => (num(b.G) - num(a.G)) || (num(b.SV) - num(a.SV)));

    const pitHeaders = [
      { label: "Rk", align: "right" }, { label: "Player", align: "left" }, { label: "Age", align: "right" },
      { label: "Pos", align: "center" }, { label: "WAR", align: "right" }, { label: "W", align: "right" },
      { label: "L", align: "right" }, { label: "W-L%", align: "right" }, { label: "ERA", align: "right" },
      { label: "G", align: "right" }, { label: "GS", align: "right" }, { label: "GF", align: "right" },
      { label: "CG", align: "right" }, { label: "SHO", align: "right" }, { label: "SV", align: "right" },
      { label: "IP", align: "right" }, { label: "H", align: "right" }, { label: "R", align: "right" },
      { label: "ER", align: "right" }, { label: "HR", align: "right" }, { label: "BB", align: "right" },
      { label: "IBB", align: "right" }, { label: "SO", align: "right" }, { label: "HBP", align: "right" },
      { label: "BK", align: "right" }, { label: "WP", align: "right" }, { label: "BF", align: "right" },
      { label: "ERA+", align: "right" }, { label: "FIP", align: "right" }, { label: "WHIP", align: "right" },
      { label: "H9", align: "right" }, { label: "HR9", align: "right" }, { label: "BB9", align: "right" },
      { label: "SO9", align: "right" }, { label: "SO/BB", align: "right" },
      { label: "PC", align: "right" }, { label: "PC/IP", align: "right" }, { label: "QS", align: "right" },
      { label: "GSc", align: "right" }, { label: "HLD", align: "right" }, { label: "BS", align: "right" },
      { label: "GB%", align: "right" }, { label: "FB%", align: "right" }, { label: "K%", align: "right" },
      { label: "BB%", align: "right" }, { label: "xFIP", align: "right" }, { label: "WPA", align: "right" },
      { label: "RE24", align: "right" }, { label: "Awards", align: "left" },
    ];
    const renderPitHdrRow = (isRepeat) => `<tr${isRepeat ? ' class="bref-repeat-hdr"' : ''}>${pitHeaders.map(h => `<th style="text-align:${h.align};">${h.label}</th>`).join("")}</tr>`;
    const renderPitDataRow = (r, rk) => `<tr>
      <td style="text-align:right;">${rk}</td>
      <td style="text-align:left;white-space:nowrap;"><a href="#/players/${r._sl}">${esc(r.player)}</a>${r._hand}${r._isAS ? '<span class="bref-as-star" title="All-Star">★</span>' : ''}</td>
      <td style="text-align:right;">${r._age !== null ? r._age : ""}</td>
      <td style="text-align:center;">${r._posRole}</td>
      <td style="text-align:right;">${r._war !== null ? applyBlackInk(r._war.toFixed(1), "pit", "WAR", r._war, tmLg, s, true) : ""}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.W), "pit", "W", num(r.W), tmLg, s, true)}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.L), "pit", "L", num(r.L), tmLg, s, true)}</td>
      <td style="text-align:right;">${r._wlpct !== null ? fmtRate(r._wlpct, 3) : ""}</td>
      <td style="text-align:right;">${r._era !== null ? applyBlackInk(fmtDec(r._era, 2), "pit", "ERA", r._era, tmLg, s, r._ip >= ctx.minIP) : ""}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.G), "pit", "G", num(r.G), tmLg, s, true)}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.GS), "pit", "GS", num(r.GS), tmLg, s, true)}</td>
      <td style="text-align:right;">${hasVal(r.GF) ? fmtInt(r.GF) : ""}</td>
      <td style="text-align:right;">${hasVal(r.CG) ? applyBlackInk(fmtInt(r.CG), "pit", "CG", num(r.CG), tmLg, s, true) : ""}</td>
      <td style="text-align:right;">${hasVal(r.SHO) ? applyBlackInk(fmtInt(r.SHO), "pit", "SHO", num(r.SHO), tmLg, s, true) : ""}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.SV), "pit", "SV", num(r.SV), tmLg, s, true)}</td>
      <td style="text-align:right;">${applyBlackInk(thirdsToIpStr(r._thirds), "pit", "IP3", r._thirds, tmLg, s, true)}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.H), "pit", "H", num(r.H), tmLg, s, true)}</td>
      <td style="text-align:right;">${hasVal(r.R) ? fmtInt(r.R) : ""}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.ER), "pit", "ER", num(r.ER), tmLg, s, true)}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.HR), "pit", "HR", num(r.HR), tmLg, s, true)}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.BB), "pit", "BB", num(r.BB), tmLg, s, true)}</td>
      <td style="text-align:right;">${hasVal(r.IBB) ? fmtInt(r.IBB) : ""}</td>
      <td style="text-align:right;">${applyBlackInk(fmtInt(r.SO), "pit", "SO", num(r.SO), tmLg, s, true)}</td>
      <td style="text-align:right;">${hasVal(r.HBP) ? fmtInt(r.HBP) : ""}</td>
      <td style="text-align:right;">${hasVal(r.BK) ? fmtInt(r.BK) : ""}</td>
      <td style="text-align:right;">${hasVal(r.WP) ? fmtInt(r.WP) : ""}</td>
      <td style="text-align:right;">${hasVal(r.BFP) ? applyBlackInk(fmtInt(r.BFP), "pit", "BFP", num(r.BFP), tmLg, s, true) : (hasVal(r.BF) ? applyBlackInk(fmtInt(r.BF), "pit", "BFP", num(r.BF), tmLg, s, true) : "")}</td>
      <td style="text-align:right;">${r._eraPlus !== null ? applyBlackInk(String(r._eraPlus), "pit", "ERA+", r._eraPlus, tmLg, s, r._ip >= ctx.minIP) : ""}</td>
      <td style="text-align:right;">${r._fip !== null ? applyBlackInk(fmtDec(r._fip, 2), "pit", "FIP", r._fip, tmLg, s, r._ip >= ctx.minIP) : ""}</td>
      <td style="text-align:right;">${r._whip !== null ? applyBlackInk(fmtDec(r._whip, 3), "pit", "WHIP", r._whip, tmLg, s, r._ip >= ctx.minIP) : ""}</td>
      <td style="text-align:right;">${r._h9 !== null ? fmtDec(r._h9, 1) : ""}</td>
      <td style="text-align:right;">${r._hr9 !== null ? fmtDec(r._hr9, 1) : ""}</td>
      <td style="text-align:right;">${r._bb9 !== null ? fmtDec(r._bb9, 1) : ""}</td>
      <td style="text-align:right;">${r._so9 !== null ? fmtDec(r._so9, 1) : ""}</td>
      <td style="text-align:right;">${r._sobb !== null ? fmtDec(r._sobb, 2) : ""}</td>
      <td style="text-align:right;">${hasVal(r.pc) ? fmtInt(r.pc) : ""}</td>
      <td style="text-align:right;">${hasVal(r.pc_ip) ? fmtDec(r.pc_ip, 1) : ""}</td>
      <td style="text-align:right;">${hasVal(r.qs) ? fmtInt(r.qs) : ""}</td>
      <td style="text-align:right;">${hasVal(r.gsc_avg) ? fmtDec(r.gsc_avg, 1) : ""}</td>
      <td style="text-align:right;">${hasVal(r.hld) ? fmtInt(r.hld) : ""}</td>
      <td style="text-align:right;">${hasVal(r.bs) ? fmtInt(r.bs) : ""}</td>
      <td style="text-align:right;">${bsBlankPct(r.gb_pct, 1)}</td>
      <td style="text-align:right;">${bsBlankPct(r.fb_pct, 1)}</td>
      <td style="text-align:right;">${bsBlankPct(r.k_pct, 1)}</td>
      <td style="text-align:right;">${bsBlankPct(r.bb_pct, 1)}</td>
      <td style="text-align:right;">${hasVal(r.xfip) ? fmtDec(r.xfip, 2) : ""}</td>
      <td style="text-align:right;">${bsBlankSigned(r.wpa, 2)}</td>
      <td style="text-align:right;">${bsBlankSigned(r.re24, 2)}</td>
      <td style="text-align:left;white-space:nowrap;">${r._aw ? `<span style="font-size:10.5px;color:#0000cc;">${esc(r._aw)}</span>` : ""}</td>
    </tr>`;

    let pRk = 1, pitBodyHtml = "";
    startersP.forEach(r => { pitBodyHtml += renderPitDataRow(r, pRk++); });
    if (relieversP.length) {
      if (startersP.length) pitBodyHtml += renderPitHdrRow(true);
      relieversP.forEach(r => { pitBodyHtml += renderPitDataRow(r, pRk++); });
    }

    const pSum = k => pit.some(r => hasVal(r[k])) ? pit.reduce((a, r) => a + num(r[k]), 0) : null;
    const pW = pSum("W") || 0, pL = pSum("L") || 0, pIp3 = pit.reduce((a, r) => a + r._thirds, 0), pIp = pIp3 / 3;
    const pH = pSum("H") || 0, pEr = pSum("ER") || 0, pHr = pSum("HR") || 0, pBb = pSum("BB") || 0, pSo = pSum("SO") || 0, pHbp = pSum("HBP") || 0;
    const pEra = pIp > 0 ? (pEr * 9) / pIp : null;
    const pFip = pIp > 0 ? (((13 * pHr) + (3 * (pBb + pHbp)) - (2 * pSo)) / pIp) + lgP.cFIP : null;
    const pEraPlus = (pEra !== null && pEra > 0 && lgP.lgERA > 0) ? Math.round(100 * (lgP.lgERA / pEra)) : null;
    const pWar = pit.reduce((a, r) => a + (r._war !== null ? r._war : 0), 0);
    const pitFootHtml = `<tr class="team-total-row">
      <td></td><td style="text-align:left;">Team Totals</td><td></td><td></td>
      <td style="text-align:right;">${pWar.toFixed(1)}</td>
      <td style="text-align:right;">${fmtInt(pW)}</td>
      <td style="text-align:right;">${fmtInt(pL)}</td>
      <td style="text-align:right;">${(pW + pL) > 0 ? fmtRate(pW / (pW + pL), 3) : ""}</td>
      <td style="text-align:right;">${pEra !== null ? fmtDec(pEra, 2) : ""}</td>
      <td style="text-align:right;">${fmtInt(pSum("G"))}</td>
      <td style="text-align:right;">${fmtInt(pSum("GS"))}</td>
      <td style="text-align:right;">${pSum("GF") !== null ? fmtInt(pSum("GF")) : ""}</td>
      <td style="text-align:right;">${pSum("CG") !== null ? fmtInt(pSum("CG")) : ""}</td>
      <td style="text-align:right;">${pSum("SHO") !== null ? fmtInt(pSum("SHO")) : ""}</td>
      <td style="text-align:right;">${fmtInt(pSum("SV"))}</td>
      <td style="text-align:right;">${thirdsToIpStr(pIp3)}</td>
      <td style="text-align:right;">${fmtInt(pH)}</td>
      <td style="text-align:right;">${pSum("R") !== null ? fmtInt(pSum("R")) : ""}</td>
      <td style="text-align:right;">${fmtInt(pEr)}</td>
      <td style="text-align:right;">${fmtInt(pHr)}</td>
      <td style="text-align:right;">${fmtInt(pBb)}</td>
      <td style="text-align:right;">${pSum("IBB") !== null ? fmtInt(pSum("IBB")) : ""}</td>
      <td style="text-align:right;">${fmtInt(pSo)}</td>
      <td style="text-align:right;">${pSum("HBP") !== null ? fmtInt(pSum("HBP")) : ""}</td>
      <td style="text-align:right;">${pSum("BK") !== null ? fmtInt(pSum("BK")) : ""}</td>
      <td style="text-align:right;">${pSum("WP") !== null ? fmtInt(pSum("WP")) : ""}</td>
      <td style="text-align:right;">${pSum("BFP") !== null ? fmtInt(pSum("BFP")) : (pSum("BF") !== null ? fmtInt(pSum("BF")) : "")}</td>
      <td style="text-align:right;">${pEraPlus !== null ? pEraPlus : ""}</td>
      <td style="text-align:right;">${pFip !== null ? fmtDec(pFip, 2) : ""}</td>
      <td style="text-align:right;">${pIp > 0 ? fmtDec((pBb + pH) / pIp, 3) : ""}</td>
      <td style="text-align:right;">${pIp > 0 ? fmtDec((pH * 9) / pIp, 1) : ""}</td>
      <td style="text-align:right;">${pIp > 0 ? fmtDec((pHr * 9) / pIp, 1) : ""}</td>
      <td style="text-align:right;">${pIp > 0 ? fmtDec((pBb * 9) / pIp, 1) : ""}</td>
      <td style="text-align:right;">${pIp > 0 ? fmtDec((pSo * 9) / pIp, 1) : ""}</td>
      <td style="text-align:right;">${pBb > 0 ? fmtDec(pSo / pBb, 2) : ""}</td>
      <td style="text-align:right;">${pSum("pc") !== null ? fmtInt(pSum("pc")) : ""}</td>
      <td></td>
      <td style="text-align:right;">${pSum("qs") !== null ? fmtInt(pSum("qs")) : ""}</td>
      <td></td>
      <td style="text-align:right;">${pSum("hld") !== null ? fmtInt(pSum("hld")) : ""}</td>
      <td style="text-align:right;">${pSum("bs") !== null ? fmtInt(pSum("bs")) : ""}</td>
      <td></td><td></td><td></td><td></td><td></td>
      <td style="text-align:right;">${pSum("wpa") !== null ? bsBlankSigned(pSum("wpa"), 2) : ""}</td>
      <td style="text-align:right;">${pSum("re24") !== null ? bsBlankSigned(pSum("re24"), 2) : ""}</td>
      <td></td>
    </tr>`;
    const pitTableHtml = `<div class="bref-ts-bat-wrap"><table class="stats" id="tp-${fid}-${s}"><thead>${renderPitHdrRow(false)}</thead><tbody>${pitBodyHtml}</tbody><tfoot>${pitFootHtml}</tfoot></table></div>`;

    // Standard Fielding (reads both pos and Pos seamlessly)
    const fld = rawFld.map(r => {
      const sl = slugify(r.player);
      const prof = getProf(r.player);
      const posVal = String(r.pos || r.Pos || r.POS || r.position || r.Position || "").trim();
      const gVal = hasVal(r.GP) ? num(r.GP) : num(r.G);
      const gsVal = hasVal(r.GS) ? num(r.GS) : null;
      const inn3 = ipToThirds(r.Inn !== undefined ? r.Inn : r.INN, String(r.Inn !== undefined ? r.Inn : (r.INN || "")));
      const innF = inn3 / 3;
      const poVal = num(r.PO), aVal = num(r.A), eVal = num(r.E), dpVal = num(r.DP);
      const chVal = poVal + aVal + eVal;
      const aw = getAwCodes(r.player, prof, r.pid);
      return Object.assign({}, r, {
        _sl: sl, _age: getAge(prof, r), _pos: posVal, _g: gVal, _gs: gsVal,
        _inn3: inn3, _innStr: thirdsToIpStr(inn3), _ch: chVal, _po: poVal, _a: aVal, _e: eVal, _dp: dpVal,
        _fldPct: chVal > 0 ? (poVal + aVal) / chVal : null,
        _rf9: innF > 0 ? (9 * (poVal + aVal)) / innF : null,
        _rfg: gVal > 0 ? (poVal + aVal) / gVal : null,
        _aw: aw.codes, _isAS: aw.isAS,
      });
    }).sort((a, b) => (b._inn3 - a._inn3) || (b._g - a._g));

    const fHeaders = [
      { label: "Player", align: "left" }, { label: "Age", align: "right" }, { label: "Pos", align: "center" },
      { label: "G", align: "right" }, { label: "GS", align: "right" }, { label: "Inn", align: "right" },
      { label: "Ch", align: "right" }, { label: "PO", align: "right" }, { label: "A", align: "right" },
      { label: "E", align: "right" }, { label: "DP", align: "right" }, { label: "Fld%", align: "right" },
      { label: "RF/9", align: "right" }, { label: "RF/G", align: "right" },
      { label: "+/-", align: "right" }, { label: "SB_a", align: "right" }, { label: "CS_a", align: "right" }, { label: "PB", align: "right" },
      { label: "Awards", align: "left" },
    ];
    const fPo = fld.reduce((a, r) => a + r._po, 0), fA = fld.reduce((a, r) => a + r._a, 0), fE = fld.reduce((a, r) => a + r._e, 0);
    const fDp = fld.reduce((a, r) => a + r._dp, 0), fCh = fPo + fA + fE;
    const fInn3 = fld.reduce((a, r) => a + r._inn3, 0), fInn = fInn3 / 3;
    const fldTableHtml = fld.length ? `<div class="bref-ts-bat-wrap"><table class="stats" id="tf-${fid}-${s}"><thead><tr>${fHeaders.map(h => `<th style="text-align:${h.align};">${h.label}</th>`).join("")}</tr></thead><tbody>${fld.map(r => `<tr>
      <td style="text-align:left;white-space:nowrap;"><a href="#/players/${r._sl}">${esc(r.player)}</a>${r._isAS ? '<span class="bref-as-star">★</span>' : ''}</td>
      <td style="text-align:right;">${r._age !== null ? r._age : ""}</td>
      <td style="text-align:center;">${esc(r._pos || "—")}</td>
      <td style="text-align:right;">${fmtInt(r._g)}</td>
      <td style="text-align:right;">${r._gs !== null ? fmtInt(r._gs) : ""}</td>
      <td style="text-align:right;">${r._innStr}</td>
      <td style="text-align:right;">${fmtInt(r._ch)}</td>
      <td style="text-align:right;">${fmtInt(r._po)}</td>
      <td style="text-align:right;">${fmtInt(r._a)}</td>
      <td style="text-align:right;">${fmtInt(r._e)}</td>
      <td style="text-align:right;">${fmtInt(r._dp)}</td>
      <td style="text-align:right;">${r._fldPct !== null ? fmtRate(r._fldPct, 3) : ""}</td>
      <td style="text-align:right;">${r._rf9 !== null ? fmtDec(r._rf9, 2) : ""}</td>
      <td style="text-align:right;">${r._rfg !== null ? fmtDec(r._rfg, 2) : ""}</td>
      <td style="text-align:right;">${bsBlankSigned(r.net_pm, 1)}</td>
      <td style="text-align:right;">${hasVal(r.sb_a) ? fmtInt(r.sb_a) : ""}</td>
      <td style="text-align:right;">${hasVal(r.cs_a) ? fmtInt(r.cs_a) : ""}</td>
      <td style="text-align:right;">${hasVal(r.pb) ? fmtInt(r.pb) : ""}</td>
      <td style="text-align:left;white-space:nowrap;">${r._aw ? `<span style="font-size:10.5px;color:#0000cc;">${esc(r._aw)}</span>` : ""}</td>
    </tr>`).join("")}</tbody><tfoot><tr class="team-total-row">
      <td style="text-align:left;">Team Totals</td><td></td><td></td>
      <td style="text-align:right;">${fmtInt(tmG)}</td><td></td>
      <td style="text-align:right;">${thirdsToIpStr(fInn3)}</td>
      <td style="text-align:right;">${fmtInt(fCh)}</td>
      <td style="text-align:right;">${fmtInt(fPo)}</td>
      <td style="text-align:right;">${fmtInt(fA)}</td>
      <td style="text-align:right;">${fmtInt(fE)}</td>
      <td style="text-align:right;">${fmtInt(fDp)}</td>
      <td style="text-align:right;">${fCh > 0 ? fmtRate((fPo + fA) / fCh, 3) : ""}</td>
      <td style="text-align:right;">${fInn > 0 ? fmtDec((9 * (fPo + fA)) / fInn, 2) : ""}</td>
      <td style="text-align:right;">${tmG > 0 ? fmtDec((fPo + fA) / tmG, 2) : ""}</td>
      <td style="text-align:right;">${fld.some(r => hasVal(r.net_pm)) ? bsBlankSigned(fld.reduce((a, r) => a + num(r.net_pm), 0), 1) : ""}</td>
      <td style="text-align:right;">${fld.some(r => hasVal(r.sb_a)) ? fmtInt(fld.reduce((a, r) => a + num(r.sb_a), 0)) : ""}</td>
      <td style="text-align:right;">${fld.some(r => hasVal(r.cs_a)) ? fmtInt(fld.reduce((a, r) => a + num(r.cs_a), 0)) : ""}</td>
      <td style="text-align:right;">${fld.some(r => hasVal(r.pb)) ? fmtInt(fld.reduce((a, r) => a + num(r.pb), 0)) : ""}</td>
      <td></td>
    </tr></tfoot></table></div>` : `<div class="empty-note">Fielding totals not yet loaded for Season ${s}.</div>`;

    // Catching / Extended Fielding subsection (if any rows exist)
    const fex = rawFex.map(r => {
      const sl = slugify(r.player);
      const prof = getProf(r.player);
      const posVal = String(r.pos || r.Pos || r.POS || r.position || r.Position || "").trim();
      const gVal = hasVal(r.GP) ? num(r.GP) : num(r.G);
      const gsVal = hasVal(r.GS) ? num(r.GS) : null;
      const inn3 = ipToThirds(r.Inn !== undefined ? r.Inn : r.INN, String(r.Inn !== undefined ? r.Inn : (r.INN || "")));
      const pbVal = num(r.PB), csVal = num(r.CS), sbaVal = num(r.SBA), pkVal = num(r.PK);
      const csPct = sbaVal > 0 ? csVal / sbaVal : (hasVal(r["CS%"]) ? num(r["CS%"]) : null);
      const cEra = hasVal(r.C_ERA) ? num(r.C_ERA) : (hasVal(r["C ERA"]) ? num(r["C ERA"]) : null);
      return Object.assign({}, r, { _sl: sl, _age: getAge(prof, r), _pos: posVal, _g: gVal, _gs: gsVal, _inn3: inn3, _innStr: thirdsToIpStr(inn3), _pb: pbVal, _cs: csVal, _sba: sbaVal, _csPct: csPct, _pk: pkVal, _cEra: cEra });
    }).sort((a, b) => (b._inn3 - a._inn3));
    const fexTableHtml = fex.length ? `<div class="bref-ts-bat-wrap"><table class="stats" id="tfe-${fid}-${s}"><thead><tr>
      <th style="text-align:left;">Player</th><th style="text-align:right;">Age</th><th style="text-align:center;">Pos</th>
      <th style="text-align:right;">G</th><th style="text-align:right;">GS</th><th style="text-align:right;">Inn</th>
      <th style="text-align:right;">PB</th><th style="text-align:right;">CS</th><th style="text-align:right;">SBA</th>
      <th style="text-align:right;">CS%</th><th style="text-align:right;">PK</th><th style="text-align:right;">C ERA</th>
    </tr></thead><tbody>${fex.map(r => `<tr>
      <td style="text-align:left;white-space:nowrap;"><a href="#/players/${r._sl}">${esc(r.player)}</a></td>
      <td style="text-align:right;">${r._age !== null ? r._age : ""}</td>
      <td style="text-align:center;">${esc(r._pos || "—")}</td>
      <td style="text-align:right;">${fmtInt(r._g)}</td>
      <td style="text-align:right;">${r._gs !== null ? fmtInt(r._gs) : ""}</td>
      <td style="text-align:right;">${r._innStr}</td>
      <td style="text-align:right;">${fmtInt(r._pb)}</td>
      <td style="text-align:right;">${fmtInt(r._cs)}</td>
      <td style="text-align:right;">${fmtInt(r._sba)}</td>
      <td style="text-align:right;">${r._csPct !== null ? fmtRate(r._csPct, 3) : ""}</td>
      <td style="text-align:right;">${fmtInt(r._pk)}</td>
      <td style="text-align:right;">${r._cEra !== null && r._cEra > 0 ? fmtDec(r._cEra, 2) : "—"}</td>
    </tr>`).join("")}</tbody></table></div>` : "";

    // Prev / Next season links (consecutive across available archive range, not just in-memory cache)
    const allIdxSeasons = getLoadedSeasonsDesc();
    const minAvailS = allIdxSeasons.length ? allIdxSeasons[allIdxSeasons.length - 1] : 1;
    const maxAvailS = allIdxSeasons.length ? allIdxSeasons[0] : s;
    const prevS = s > minAvailS ? s - 1 : null;
    const nextS = s < maxAvailS ? s + 1 : null;

    const bsTeamInfo = bsTs ? renderTeamBoxscoreSections(bsTs, fid, s, f.abbr) : { headerExtra: "", bodyHtml: "", teamObj: null };
    const bsTmObj = bsTeamInfo.teamObj || null;
    const effRS = (bsTmObj && hasVal(bsTmObj.rs || bsTmObj.RS || bsTmObj.r)) ? num(bsTmObj.rs || bsTmObj.RS || bsTmObj.r) : (hasVal(t.r) ? num(t.r) : null);
    const effRA = (bsTmObj && hasVal(bsTmObj.ra || bsTmObj.RA)) ? num(bsTmObj.ra || bsTmObj.RA) : (hasVal(t.ra) ? num(t.ra) : null);
    const effDiff = (effRS !== null && effRA !== null) ? (effRS - effRA) : null;
    let pyth = "—";
    if (effRS !== null && effRA !== null && (effRS > 0 || effRA > 0)) {
      const r2 = Math.pow(effRS, 1.83), ra2 = Math.pow(effRA, 1.83);
      const ppct = r2 / (r2 + ra2);
      const pw = Math.round(ppct * tmG);
      pyth = `${pw}-${tmG - pw} (${fmtRate(ppct, 3)})`;
    }
    const tmAges = computeTeamWeightedAges(sd, fid, s);

    const metaHtml = `
      <div class="bref-ts-meta-box">
        <h1 class="page-title">${s} ${esc(fullTmName)} Statistics</h1>
        ${(tmAges.batAge !== null || tmAges.pAge !== null) ? `<p class="bref-ts-meta-line">${tmAges.batAge !== null ? `<strong>BatAge:</strong> ${fmtDec(tmAges.batAge, 1)}` : ""}${(tmAges.batAge !== null && tmAges.pAge !== null) ? " &nbsp;&middot;&nbsp; " : ""}${tmAges.pAge !== null ? `<strong>PAge:</strong> ${fmtDec(tmAges.pAge, 1)}` : ""}</p>` : ""}
        <p><strong>Record:</strong> ${tmW}-${tmL} (${tmPct !== null ? fmtRate(tmPct, 3) : "—"})${tmFinish ? `, Finished ${esc(tmFinish)}` : ""}${lgDivStr ? ` in ${esc(lgDivStr)}` : ""}${tmGB !== "" && tmGB !== "--" && tmGB !== "-" ? ` (${esc(String(tmGB))} GB)` : ""}</p>
        ${tmPlayoffsHtml ? `<p><strong>Playoffs:</strong> ${tmPlayoffsHtml}</p>` : ""}
        <p><strong>Owner:</strong> ${esc(tmOwner)}${bpName ? ` &nbsp;|&nbsp; <strong>Ballpark:</strong> ${esc(bpName)}${bpLoc ? ` (${esc(bpLoc)})` : ""}` : ""}</p>
        <p><strong>RS:</strong> ${effRS !== null ? fmtInt(effRS) : "—"} &nbsp;|&nbsp; <strong>RA:</strong> ${effRA !== null ? fmtInt(effRA) : "—"}${effDiff !== null ? ` &nbsp;|&nbsp; <strong>Run Diff:</strong> ${effDiff > 0 ? "+" : ""}${fmtInt(effDiff)}` : ""} &nbsp;|&nbsp; <strong>Pyth W-L%:</strong> ${pyth}</p>
        ${bsTeamInfo.headerExtra}
        <div class="meta-nav-links" style="margin-top:6px;">
          ${prevS ? `<a href="#/teams/${fid}/${prevS}">&larr; Season ${prevS}</a>` : ""}
          <a href="#/teams/${fid}">${esc(f.abbr)} History</a>
          <a href="#/records/franchise/${fid}">Franchise Records</a>
          ${nextS ? `<a href="#/teams/${fid}/${nextS}">Season ${nextS} &rarr;</a>` : ""}
        </div>
      </div>
      ${renderTeamSeasonBudgetStrip(fid, s)}
    `;

    const sidebarHtml = `
      <aside class="bref-ts-sidebar">
        <div class="ts-sb-title">${s} ${esc(f.abbr)} Menu</div>
        <a href="#/teams/${fid}/${s}" class="ts-sb-active">${s} ${esc(f.abbr)} Stats</a>
        <a href="#/teams/${fid}">${esc(f.abbr)} History</a>
        ${bsTs ? `<a href="#/teams/${fid}/${s}/schedule">Schedule &amp; Results</a>` : ""}
        <a href="#/records/franchise/${fid}">Franchise Records</a>
        <div class="ts-sb-hdr">On this page</div>
        <a href="javascript:void(0)" onclick="document.getElementById('sec-bat-${fid}-${s}')?.scrollIntoView({behavior:'smooth'})">Standard Batting</a>
        <a href="javascript:void(0)" onclick="document.getElementById('sec-pit-${fid}-${s}')?.scrollIntoView({behavior:'smooth'})">Standard Pitching</a>
        <a href="javascript:void(0)" onclick="document.getElementById('sec-fld-${fid}-${s}')?.scrollIntoView({behavior:'smooth'})">Standard Fielding</a>
        ${fex.length ? `<a href="javascript:void(0)" onclick="document.getElementById('sec-fex-${fid}-${s}')?.scrollIntoView({behavior:'smooth'})">Catching / Extended</a>` : ""}
      </aside>
    `;

    const pMode = STATE.playerMode || "reg";
    const regNote = `<div class="bref-ink-legend"><strong>*</strong> Left-handed &nbsp;&middot;&nbsp; <strong>#</strong> Switch-hitter</div>`;

    let bodyHtml = "";
    const poRoundBadge = (pMode === "po" && poTeamTs && poTeamTs.rounds.length)
      ? ` <span class="sub">Postseason (${esc(poTeamTs.rounds.map(x => x.toUpperCase()).join(", "))})</span>`
      : "";
    bodyHtml += `<h2 class="section-title" id="sec-bat-${fid}-${s}">Team Batting${poRoundBadge}</h2>${renderModeTabs(pMode)}`;
    bodyHtml += (pMode === "po" && !rawBat.length)
      ? `<div class="empty-note" style="margin-bottom:12px;">This team did not play in the Season ${s} postseason.</div>`
      : (batTableHtml + regNote);

    bodyHtml += `<h2 class="section-title" id="sec-pit-${fid}-${s}">Team Pitching</h2>${renderModeTabs(pMode)}`;
    bodyHtml += (pMode === "po" && !rawPit.length)
      ? `<div class="empty-note" style="margin-bottom:12px;">No Season ${s} postseason pitching stats for this team.</div>`
      : pitTableHtml;

    bodyHtml += `<h2 class="section-title" id="sec-fld-${fid}-${s}">Standard Fielding</h2>${renderModeTabs(pMode)}`;
    bodyHtml += (pMode === "po" && !rawFld.length)
      ? `<div class="empty-note" style="margin-bottom:12px;">No Season ${s} postseason fielding stats for this team.</div>`
      : fldTableHtml;

    if (fex.length && pMode === "reg") {
      bodyHtml += `<h2 class="section-title" id="sec-fex-${fid}-${s}">Catching / Extended Fielding</h2>${fexTableHtml}`;
    }

    if (bsTeamInfo.bodyHtml) {
      bodyHtml += bsTeamInfo.bodyHtml;
    }

    const teamCoachesHtml = await renderTeamCoachesSection(fid, s, { showBrowseLink: true });
    if (teamCoachesHtml) {
      bodyHtml += teamCoachesHtml;
    }

    const tKey = `${fid}-${s}`;
    if (STATE.teamViewKey !== tKey) {
      STATE.teamViewKey = tKey;
      STATE.teamViewTab = "stats";
    }
    const activeTeamTab = STATE.teamViewTab === "milb" ? "milb" : "stats";
    const teamTabBarHtml = `
      <div class="pill-nav team-view-tabs">
        <button type="button" class="pill-btn${activeTeamTab === "stats" ? " active" : ""}" data-team-view-tab="stats">Major League Team</button>
        <button type="button" class="pill-btn${activeTeamTab === "milb" ? " active" : ""}" data-team-view-tab="milb">Minor Leagues</button>
      </div>`;

    let finalBody = bodyHtml;
    if (activeTeamTab === "milb") {
      const pIdx = await ensureProspectsLoaded();
      finalBody = renderTeamMilbSection(fid, pIdx);
    }

    return `<div class="bref-ts-wrap">${sidebarHtml}<div class="bref-ts-main">${metaHtml}${teamTabBarHtml}${finalBody}</div></div>`;
  }

  async function renderPlayers() {
    await ensureAllSeasonsLoaded();
    const idx = buildPlayerIndex();
    const all = Object.values(idx).sort((a, b) => a.name.localeCompare(b.name));
    const letters = ["ALL"].concat("ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""));
    const filtered = STATE.playerAZ === "ALL"
      ? all
      : all.filter(p => lastNameInitial(p.name) === STATE.playerAZ);

    const rows = filtered.map(p => {
      const yrs = p.seasons.size;
      const sList = Array.from(p.seasons).sort((a, b) => a - b);
      const isBat = p.bat.length > 0;
      const ab = p.bat.reduce((s, r) => s + num(r.AB), 0);
      const h = p.bat.reduce((s, r) => s + num(r.H), 0);
      const hr = p.bat.reduce((s, r) => s + num(r.HR), 0);
      const ip3 = p.pit.reduce((s, r) => s + ipToThirds(r.IP, r.IP_str), 0);
      const er = p.pit.reduce((s, r) => s + num(r.ER), 0);
      const w = p.pit.reduce((s, r) => s + num(r.W), 0);
      const l = p.pit.reduce((s, r) => s + num(r.L), 0);
      const avg = ab > 0 ? h / ab : null;
      const era = ip3 > 0 ? (er * 9) / (ip3 / 3) : null;
      return {
        name: p.name, slug: p.slug,
        pos: Array.from(p.pos).filter(Boolean).slice(0, 3).join("/") || "—",
        yrs, span: sList.length > 1 ? `S${sList[0]}–S${sList[sList.length - 1]}` : `S${sList[0]}`,
        teams: Array.from(p.teams).slice(0, 4).join(", "),
        ab: isBat ? ab : null, h: isBat ? h : null, hr: isBat ? hr : null, avg,
        ip3: p.pit.length ? ip3 : null, wl: p.pit.length ? `${w}-${l}` : "—", era,
      };
    });

    const azHtml = `<div class="az-bar">${letters.map(ch => `<button type="button" class="az-btn${STATE.playerAZ === ch ? " active" : ""}" data-az="${ch}">${ch}</button>`).join("")}</div>`;
    const cols = [
      { key: "name", label: "Player", align: "left", render: r => `<a href="#/players/${r.slug}"><strong>${esc(r.name)}</strong></a>` },
      { key: "pos", label: "Pos", align: "center" },
      { key: "yrs", label: "Yrs", render: r => fmtInt(r.yrs) },
      { key: "span", label: "Seasons", align: "center" },
      { key: "teams", label: "Teams", align: "left" },
      { key: "ab", label: "AB", render: r => fmtInt(r.ab) },
      { key: "h", label: "H", render: r => fmtInt(r.h) },
      { key: "hr", label: "HR", render: r => fmtInt(r.hr) },
      { key: "avg", label: "BA", render: r => fmtRate(r.avg, 3) },
      { key: "ip3", label: "IP", render: r => r.ip3 !== null ? thirdsToIpStr(r.ip3) : "—" },
      { key: "wl", label: "W-L", align: "center" },
      { key: "era", label: "ERA", render: r => fmtDec(r.era, 2) },
    ];

    return `
      <h1 class="page-title">Player Directory</h1>
      <p style="margin:0 0 6px;color:#555;font-size:12px;">Showing ${rows.length.toLocaleString()} players${STATE.playerAZ !== "ALL" ? ` (${STATE.playerAZ})` : ""} across ${getLoadedSeasonsDesc().length} loaded season${getLoadedSeasonsDesc().length === 1 ? "" : "s"}.</p>
      ${azHtml}
      ${buildSortableTable("tbl-players", cols, rows)}
    `;
  }

  function awardToBrefCode(awardStr) {
    const s = String(awardStr || "").toLowerCase();
    if (s.includes("all-star")) return "AS";
    if (s.includes("cy young")) return "CYA";
    if (s.includes("rookie of the year")) return "ROY";
    if (s.includes("mvp")) return "MVP";
    if (s.includes("gold glove")) return "GG";
    if (s.includes("silver slugger")) return "SS";
    if (s.includes("no-hitter")) return "NH";
    if (s.includes("perfect game")) return "PG";
    if (s.includes("world series ring")) return "WS";
    if (s.includes("fireman")) return "FM";
    return "";
  }

  function isMlAward(a) {
    if (!a || typeof a !== "object") return false;
    const lv = a.level !== undefined && a.level !== null ? String(a.level).trim().toUpperCase() : "";
    return lv === "" || lv === "ML" || lv === "MLB";
  }

  function normalizeAwardDedupeKey(awardName) {
    const raw = String(awardName || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (raw === "mvp" || raw === "most valuable player") return "mvp";
    if (raw === "cya" || raw === "cy young" || raw === "cy young award") return "cy young";
    if (raw === "roy" || raw === "rookie of the year") return "rookie of the year";
    if (raw === "fm" || raw === "fireman" || raw === "fireman of the year") return "fireman of the year";
    return raw;
  }

  function getSeasonAwardCodes(awardsList, seasonNum) {
    const codes = [];
    const seen = new Set();
    let isAS = false;
    (awardsList || []).forEach(a => {
      if (!isMlAward(a)) return;
      if (Number(a.season) !== Number(seasonNum)) return;
      const c = awardToBrefCode(a.award);
      if (c === "AS") isAS = true;
      if (c && !seen.has(c)) { seen.add(c); codes.push(c); }
    });
    return { codes: codes.join(","), isAS };
  }

  function getLeagueAwardsMap() {
    const aw = STATE.history && STATE.history.awards;
    if (!aw || !Array.isArray(aw.seasons)) return {};
    if (STATE.history._leagueAwardsMap && STATE.history._leagueAwardsMapSrc === aw) {
      return STATE.history._leagueAwardsMap;
    }
    const map = {};
    const labelMap = {
      mvp: "MVP",
      cy_young: "Cy Young",
      roy: "Rookie of the Year",
      fireman: "Fireman of the Year",
    };
    aw.seasons.forEach(sObj => {
      if (!sObj) return;
      const sNum = Number(sObj.season || 0);
      const lv = sObj.level || "ML";
      Object.keys(labelMap).forEach(k => {
        const lgObj = sObj[k];
        if (!lgObj || typeof lgObj !== "object") return;
        ["AL", "NL"].forEach(lg => {
          const rec = lgObj[lg];
          if (!rec || !rec.player) return;
          const sl = slugify(rec.player);
          if (!map[sl]) map[sl] = [];
          map[sl].push({
            season: sNum,
            team: rec.team || "",
            fid: rec.fid || null,
            user: rec.owner || "",
            level: lv,
            lg,
            award: labelMap[k],
          });
        });
      });
    });
    STATE.history._leagueAwardsMap = map;
    STATE.history._leagueAwardsMapSrc = aw;
    return map;
  }

  function lookupPlayerAwardsEntries(paObj, name, pid, slug) {
    if (!paObj || typeof paObj !== "object") return [];
    const players = paObj.players && typeof paObj.players === "object" ? paObj.players : null;
    if (!players) return [];
    const out = [];
    const seenPids = new Set();
    const pushPid = (id) => {
      const k = String(id);
      if (seenPids.has(k)) return;
      const e = players[k];
      if (e && Array.isArray(e.awards)) {
        seenPids.add(k);
        e.awards.forEach(a => out.push(a));
      }
    };
    if (pid) pushPid(pid);
    if (slug && players[slug]) pushPid(slug);
    if (name && players[name]) pushPid(name);
    if (!out.length && name && paObj.by_name && typeof paObj.by_name === "object") {
      const nmKey = String(name).trim().toLowerCase();
      const ids = paObj.by_name[nmKey];
      if (Array.isArray(ids)) ids.forEach(id => pushPid(id));
    }
    return out;
  }

  function computeSeasonLeagueContext(seasonNum) {
    const s = Number(seasonNum);
    if (!STATE.leagueCtxCache) STATE.leagueCtxCache = {};
    if (STATE.leagueCtxCache[s]) return STATE.leagueCtxCache[s];
    const sd = STATE.seasonsCache[s];
    if (!sd) return { lgERA: 4.20, cFIP: 3.10, lgFIP: 4.20, lgOBP: 0.320, lgSLG: 0.410, lgOPS: 0.730, byLg: {}, leaders: { bat: {}, pit: {} } };

    const bat = sd.batting || [];
    const pit = sd.pitching || [];

    const calcLgBat = (rows) => {
      let ab = 0, h = 0, b2 = 0, b3 = 0, hr = 0, bb = 0, hbp = 0, sf = 0;
      rows.forEach(x => {
        ab += num(x.AB); h += num(x.H); b2 += num(x["2B"]); b3 += num(x["3B"]);
        hr += num(x.HR); bb += num(x.BB); hbp += num(x.HBP); sf += num(x.SF);
      });
      const tb = h + b2 + 2 * b3 + 3 * hr;
      const obpDen = ab + bb + hbp + sf;
      const obp = obpDen > 0 ? (h + bb + hbp) / obpDen : 0.320;
      const slg = ab > 0 ? tb / ab : 0.410;
      return { obp, slg, ops: obp + slg };
    };
    const calcLgPit = (rows) => {
      let thirds = 0, er = 0, hr = 0, bb = 0, hbp = 0, so = 0;
      rows.forEach(x => {
        thirds += ipToThirds(x.IP, x.IP_str);
        er += num(x.ER); hr += num(x.HR); bb += num(x.BB); hbp += num(x.HBP); so += num(x.SO);
      });
      const ip = thirds / 3;
      const lgERA = ip > 0 ? (er * 9) / ip : 4.20;
      const rawFip = ip > 0 ? ((13 * hr + 3 * (bb + hbp) - 2 * so) / ip) : 1.10;
      const cFIP = (ip > 0 && er > 0) ? (lgERA - rawFip) : 3.10;
      return { lgERA, cFIP, lgFIP: lgERA, ip };
    };

    const allB = calcLgBat(bat);
    const allP = calcLgPit(pit);
    const byLg = {
      AL: { bat: calcLgBat(bat.filter(x => x.lg === "AL")), pit: calcLgPit(pit.filter(x => x.lg === "AL")) },
      NL: { bat: calcLgBat(bat.filter(x => x.lg === "NL")), pit: calcLgPit(pit.filter(x => x.lg === "NL")) },
      ALL: { bat: allB, pit: allP },
    };

    // Determine max team games for qualification (162 full, or max team g for in-progress season)
    const teamG = Math.max(1, ...Object.values(sd.teams || {}).map(t => num(t.g || (num(t.w) + num(t.l)), 0)));
    const minPA = teamG * 3.1;
    const minIP = teamG * 1.0;

    // Leader maps for Black Ink
    const pitHigh = ["W", "L", "G", "GS", "CG", "SHO", "SV", "IP3", "H", "ER", "HR", "BB", "SO", "BFP", "ERA+", "WAR"];
    const pitLow = ["ERA", "WHIP", "FIP"];
    const batHigh = ["G", "PA", "AB", "R", "H", "2B", "3B", "HR", "RBI", "SB", "BB", "SO", "TB", "AVG", "OBP", "SLG", "OPS", "OPS+", "WAR"];

    const enrichPit = (r) => {
      const thirds = ipToThirds(r.IP, r.IP_str);
      const ip = thirds / 3;
      const era = ip > 0 ? (num(r.ER) * 9) / ip : null;
      const whip = ip > 0 ? (num(r.BB) + num(r.H)) / ip : null;
      const lgP = (byLg[r.lg] && byLg[r.lg].pit && byLg[r.lg].pit.ip > 0) ? byLg[r.lg].pit : allP;
      const fip = ip > 0 ? (((13 * num(r.HR)) + (3 * (num(r.BB) + num(r.HBP))) - (2 * num(r.SO))) / ip) + lgP.cFIP : null;
      const eraPlus = (era !== null && era > 0 && lgP.lgERA > 0) ? Math.round(100 * (lgP.lgERA / era)) : null;
      const war = (fip !== null && ip > 0) ? (((lgP.lgFIP + 1.0 - fip) / 10.0) * (ip / 9.0)) : null;
      return {
        lg: r.lg || "ALL", W: num(r.W), L: num(r.L), G: num(r.G), GS: num(r.GS),
        CG: hasVal(r.CG) ? num(r.CG) : null, SHO: hasVal(r.SHO) ? num(r.SHO) : null,
        SV: num(r.SV), IP3: thirds, H: num(r.H), ER: num(r.ER), HR: num(r.HR),
        BB: num(r.BB), SO: num(r.SO), BFP: hasVal(r.BFP) ? num(r.BFP) : null,
        ERA: era, WHIP: whip, FIP: fip, "ERA+": eraPlus, WAR: war,
        qual: ip >= minIP,
      };
    };
    const enrichBat = (r) => {
      const ab = num(r.AB), h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
      const bb = num(r.BB), hbp = num(r.HBP), sf = num(r.SF), sh = num(r.SH);
      const pa = hasVal(r.PA) ? num(r.PA) : (ab + bb + hbp + sf + sh);
      const tb = h + b2 + 2 * b3 + 3 * hr;
      const avg = ab > 0 ? h / ab : null;
      const obpDen = ab + bb + hbp + sf;
      const obp = obpDen > 0 ? (h + bb + hbp) / obpDen : null;
      const slg = ab > 0 ? tb / ab : null;
      const ops = (obp !== null && slg !== null) ? (obp + slg) : null;
      const lgB = (byLg[r.lg] && byLg[r.lg].bat && byLg[r.lg].bat.obp > 0) ? byLg[r.lg].bat : allB;
      const opsPlus = (obp !== null && slg !== null && lgB.obp > 0 && lgB.slg > 0) ? Math.round(100 * ((obp / lgB.obp) + (slg / lgB.slg) - 1)) : null;
      const war = (obp !== null && slg !== null && pa > 0) ? ((((obp - lgB.obp) * 1.15 + (slg - lgB.slg) * 0.65) * pa) + (pa / 600) * 20) / 10 : null;
      return {
        lg: r.lg || "ALL", G: num(r.G), PA: pa, AB: ab, R: hasVal(r.R) ? num(r.R) : null,
        H: h, "2B": b2, "3B": b3, HR: hr, RBI: hasVal(r.RBI) ? num(r.RBI) : null,
        SB: num(r.SB), BB: bb, SO: num(r.SO), TB: tb,
        AVG: avg, OBP: obp, SLG: slg, OPS: ops, "OPS+": opsPlus, WAR: war,
        qual: pa >= minPA,
      };
    };

    const buildLeaderSet = (items, highKeys, lowKeys, qualKeys) => {
      const res = { AL: {}, NL: {}, ALL: {} };
      const allKeys = highKeys.concat(lowKeys);
      ["AL", "NL", "ALL"].forEach(scope => {
        const sub = scope === "ALL" ? items : items.filter(x => x.lg === scope);
        allKeys.forEach(k => {
          const isLow = lowKeys.includes(k);
          const pool = qualKeys.includes(k) ? sub.filter(x => x.qual && x[k] !== null && x[k] !== undefined) : sub.filter(x => x[k] !== null && x[k] !== undefined);
          if (!pool.length) return;
          let best = pool[0][k];
          for (let i = 1; i < pool.length; i++) {
            if (isLow ? pool[i][k] < best : pool[i][k] > best) best = pool[i][k];
          }
          if (best !== null && best !== undefined && (isLow || best > 0)) res[scope][k] = best;
        });
      });
      return res;
    };

    const pitEnr = pit.map(enrichPit);
    const batEnr = bat.map(enrichBat);
    const out = {
      lgERA: allP.lgERA, cFIP: allP.cFIP, lgFIP: allP.lgFIP,
      lgOBP: allB.obp, lgSLG: allB.slg, lgOPS: allB.ops,
      byLg,
      minPA, minIP, teamG,
      leaders: {
        pit: buildLeaderSet(pitEnr, pitHigh, pitLow, ["ERA", "WHIP", "FIP", "ERA+"]),
        bat: buildLeaderSet(batEnr, batHigh, [], ["AVG", "OBP", "SLG", "OPS", "OPS+"]),
      },
    };
    STATE.leagueCtxCache[s] = out;
    return out;
  }

  function applyBlackInk(displayStr, cat, statKey, val, lg, seasonNum, isQual) {
    if (val === null || val === undefined || displayStr === "—" || displayStr === "") return displayStr;
    const ctx = computeSeasonLeagueContext(seasonNum);
    const L = ctx.leaders && ctx.leaders[cat];
    if (!L) return displayStr;
    const qualSet = cat === "pit" ? ["ERA", "WHIP", "FIP", "ERA+"] : ["AVG", "OBP", "SLG", "OPS", "OPS+"];
    if (qualSet.includes(statKey) && !isQual) return displayStr;
    const tol = 1e-9;
    const mlbVal = L.ALL && L.ALL[statKey];
    const lgVal = (lg && L[lg]) ? L[lg][statKey] : undefined;
    if (mlbVal !== undefined && Math.abs(val - mlbVal) <= tol) {
      return `<span class="bi-mlb">${displayStr}</span>`;
    }
    if (lgVal !== undefined && Math.abs(val - lgVal) <= tol) {
      return `<span class="bi-lg">${displayStr}</span>`;
    }
    return displayStr;
  }

  function renderModeTabs(activeMode) {
    return `<div class="bref-mode-tabs">
      <button type="button" class="bref-mode-tab${activeMode === "reg" ? " active" : ""}" data-player-mode="reg">Regular Season</button>
      <button type="button" class="bref-mode-tab${activeMode === "po" ? " active" : ""}" data-player-mode="po">Playoffs</button>
    </div>`;
  }

  const BREF_INK_LEGEND = `<div class="bref-ink-legend">
    <div><strong>Bold</strong> indicates player's best season in that category (ties included).</div>
    <div style="color:#666;margin-top:2px;">Calculated estimates: WAR (simplified FIP-based pWAR / OPS-based bWAR), ERA+, OPS+, FIP (league-adjusted cFIP), and Age (offset from current player age when profile loaded).</div>
  </div>`;

  function computePersonalBests(rows, highKeys, lowKeys) {
    const best = {};
    const valid = rows || [];
    highKeys.forEach(k => {
      let b = null;
      valid.forEach(r => {
        const v = r[k];
        if (v === null || v === undefined || v === "" || !isFinite(Number(v))) return;
        const nv = Number(v);
        if (b === null || nv > b) b = nv;
      });
      if (b !== null) best[k] = b;
    });
    lowKeys.forEach(k => {
      let b = null;
      valid.forEach(r => {
        const v = r[k];
        if (v === null || v === undefined || v === "" || !isFinite(Number(v))) return;
        const nv = Number(v);
        if (b === null || nv < b) b = nv;
      });
      if (b !== null) best[k] = b;
    });
    return best;
  }

  function wrapPersonalBest(displayStr, key, val, bestMap) {
    if (displayStr === "—" || displayStr === "" || val === null || val === undefined || !isFinite(Number(val))) return displayStr;
    if (bestMap && bestMap[key] !== undefined && Math.abs(Number(val) - bestMap[key]) <= 1e-9) {
      return `<span class="bi-lg">${displayStr}</span>`;
    }
    return displayStr;
  }

  function resolvePlayerLg(r) {
    const direct = String(r.lg || "").trim().toUpperCase();
    if (direct === "AL" || direct === "NL") return direct;
    const fh = (STATE.history && STATE.history.franchises_history && STATE.history.franchises_history.franchises) || {};
    const fObj = fh[String(r.fid)];
    const h = fObj && fObj.history_by_season && (fObj.history_by_season[String(r.season)] || fObj.history_by_season[r.season]);
    if (h) {
      const hlg = String(h.lg || h.league || h.division || h.div || "").toUpperCase();
      if (hlg.includes("NL")) return "NL";
      if (hlg.includes("AL")) return "AL";
    }
    const f = getFranchise(r.fid);
    const flg = String((f && f.lg) || "").toUpperCase();
    if (flg === "AL" || flg === "NL") return flg;
    return "—";
  }

  function resolveSyntheticPlayer(slug) {
    const rawSlug = String(slug || "").trim().toLowerCase();
    if (!rawSlug) return null;
    let projHit = null, ratHit = null, prosHit = null, pidFound = null;

    if (STATE.projectionsData && STATE.projectionsData.players) {
      const pm = STATE.projectionsData.players;
      if (pm[rawSlug]) {
        pidFound = rawSlug;
        projHit = pm[rawSlug];
      } else {
        for (const [k, v] of Object.entries(pm)) {
          if (v && (String(v.slug || "").toLowerCase() === rawSlug || slugify(v.name || "") === rawSlug)) {
            pidFound = k;
            projHit = v;
            break;
          }
        }
      }
    }
    if (STATE.ratingsData && STATE.ratingsData.players) {
      const rm = STATE.ratingsData.players;
      if (pidFound && rm[pidFound]) {
        ratHit = rm[pidFound];
      } else if (rm[rawSlug]) {
        pidFound = pidFound || rawSlug;
        ratHit = rm[rawSlug];
      } else {
        for (const [k, v] of Object.entries(rm)) {
          if (v && (slugify(v.player || v.name || "") === rawSlug || String(v.pid || "") === rawSlug)) {
            pidFound = pidFound || k;
            ratHit = v;
            break;
          }
        }
      }
    }
    if (STATE.prospectsData && Array.isArray(STATE.prospectsData.rows)) {
      prosHit = STATE.prospectsData.rows.find(r =>
        r && (String(r.slug || "").toLowerCase() === rawSlug || String(r.pid || "") === rawSlug || (pidFound && String(r.pid || "") === pidFound))
      ) || null;
      if (!pidFound && prosHit && prosHit.pid) pidFound = String(prosHit.pid);
    }

    if (!projHit && !ratHit && !prosHit) return null;
    const pName = (projHit && projHit.name) || (ratHit && (ratHit.player || ratHit.name)) || (prosHit && prosHit.name) || rawSlug;
    const posVal = (projHit && projHit.pos) || (ratHit && (ratHit.latest_pos || ratHit.pos)) || (prosHit && prosHit.pos) || "";
    const fidVal = (projHit && projHit.fid) || (ratHit && ratHit.fid) || (prosHit && prosHit.fid) || "";
    const isFa = Boolean((projHit && projHit.is_fa) || (prosHit && prosHit.is_fa));
    const finalFid = (!isFa && fidVal) ? String(fidVal) : "";
    return {
      name: pName,
      slug: (projHit && projHit.slug) || (prosHit && prosHit.slug) || slugify(pName) || rawSlug,
      pid: pidFound || null,
      bat: [],
      pit: [],
      fld: [],
      fex: [],
      awards: [],
      teams: new Set(),
      fids: new Set(finalFid ? [finalFid] : []),
      seasons: new Set(),
      pos: new Set(posVal ? [posVal] : []),
      _synthetic: true,
    };
  }

  async function renderPlayer(slug) {
    const isNewSlug = STATE.playerViewSlug !== slug;
    await ensureAllSeasonsLoaded();
    const idx = buildPlayerIndex();
    let p = idx[slug];
    if (!p) {
      await Promise.all([
        ensureProjectionsLoaded(),
        ensureRatingsLoaded(),
        ensureProspectsLoaded(),
      ]);
      p = resolveSyntheticPlayer(slug);
    }
    if (!p) return `<div class="empty-note">Player not found.</div>`;
    const [prof] = await Promise.all([
      loadPlayerProfileForPage(p, p.slug || slug),
      ensureProjectionsLoaded(),
      ensureRatingsLoaded(),
      ensureBudgetsLoaded(),
      ensureHofLoaded(),
    ]);
    const bio = (prof && (prof.bio || prof)) || {};
    const draft = (prof && prof.draft) || null;
    const contracts = (prof && (prof.contracts || prof.salaries || prof.salary_history)) || [];

    const sList = Array.from(p.seasons).sort((a, b) => a - b);
    const posStr = Array.from(p.pos).filter(Boolean).join(", ") || "—";
    const teamLinks = Array.from(p.fids).map(fid => `<a href="#/teams/${fid}">${esc(getFranchise(fid).abbr)}</a>`).join(", ");

    let pullout = "";
    let sections = "";

    await Promise.all([
      ensureHistoryLoaded("awards"),
      ensureHistoryLoaded("franchises_history"),
      ensureHistoryLoaded("player_awards"),
    ]);
    // Pre-compute combined awards early so Season ★ and Awards column appear inside Standard tables
    const earlyAwards = (p.awards || []).filter(isMlAward).map(a => Object.assign({}, a));
    const earlySeenAw = new Map();
    const _awKey = (a) => `${Number(a.season || a.year || 0)}|${normalizeAwardDedupeKey(a.award)}|${String(a.level || "ML").trim().toLowerCase()}`;
    earlyAwards.forEach(a => earlySeenAw.set(_awKey(a), a));
    const _pushEarlyAw = (arr) => {
      (arr || []).forEach(a => {
        if (!a || !a.award || !isMlAward(a)) return;
        const sNum = Number(a.season || a.year || 0);
        const lv = a.level || "ML";
        const key = _awKey({ season: sNum, award: a.award, level: lv });
        const incoming = { season: sNum, team: a.team || a.franchise || "", fid: a.fid || null, user: a.user || a.owner || "", level: lv, lg: a.lg || a.league || "", award: a.award };
        if (earlySeenAw.has(key)) {
          const ex = earlySeenAw.get(key);
          if ((!ex.user || ex.user === "—") && incoming.user && incoming.user !== "—") ex.user = incoming.user;
          if (!ex.fid && incoming.fid) ex.fid = incoming.fid;
          if (!ex.team && incoming.team) ex.team = incoming.team;
          if (!ex.lg && incoming.lg) ex.lg = incoming.lg;
          return;
        }
        earlySeenAw.set(key, incoming);
        earlyAwards.push(incoming);
      });
    };
    const _lgAwMap = getLeagueAwardsMap();
    if (_lgAwMap[slug]) _pushEarlyAw(_lgAwMap[slug]);
    const _paFull = STATE.history && STATE.history.player_awards;
    const _paList = lookupPlayerAwardsEntries(_paFull, p.name, p.pid, slug);
    if (_paList.length) _pushEarlyAw(_paList);
    if (prof && Array.isArray(prof.awards)) {
      _pushEarlyAw(prof.awards);
    }
    await ensureRatingsLoaded();
    const curSeasonForAge = Number((STATE.index && STATE.index.current_season) || getLoadedSeasonsDesc()[0] || 68);
    const getAgeForS = (yr) => getPlayerAgeForSeason({ pid: p.pid || p._player_id, name: p.name }, yr, bio);
    const pMode = STATE.playerMode || "reg";
    const plPo = pMode === "po" ? await loadPlayerPostseasonRows(p, slug) : { bat: [], pit: [], fld: [] };
    const bsIdxPlPre = await ensureBoxscoresIndexLoaded();
    const bsPlSeasonsPre = bsIdxPlPre ? getBoxscoreSeasonsDesc() : [];
    const bsPlMap = {};
    for (const bsS of bsPlSeasonsPre) {
      if (sList.includes(bsS)) {
        const entry = await ensureBoxscoresLoaded(bsS);
        if (entry && entry.players) bsPlMap[bsS] = entry.players;
      }
    }
    const srcBat = pMode === "po" ? plPo.bat : bsExpandPlayerSeasonRows(p.bat, "batting", bsPlMap, p.name, p.pid, slug, bsApplyBatOverlay);
    const srcPit = pMode === "po" ? plPo.pit : bsExpandPlayerSeasonRows(p.pit, "pitching", bsPlMap, p.name, p.pid, slug, bsApplyPitOverlay);
    const srcFld = pMode === "po" ? plPo.fld : bsExpandPlayerSeasonRows(p.fld, "fielding", bsPlMap, p.name, p.pid, slug, bsApplyFldOverlay);

    // Batting Career
    if (srcBat.length) {
      const batRows = srcBat.slice().sort((a, b) => a.season - b.season).map(r => {
        const ctx = computeSeasonLeagueContext(r.season);
        const lgB = (ctx.byLg[r.lg] && ctx.byLg[r.lg].bat && ctx.byLg[r.lg].bat.obp > 0) ? ctx.byLg[r.lg].bat : { obp: ctx.lgOBP, slg: ctx.lgSLG, ops: ctx.lgOPS };
        const ab = num(r.AB), h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
        const bb = num(r.BB), hbp = num(r.HBP), sf = num(r.SF), sh = num(r.SH);
        const pa = hasVal(r.PA) ? num(r.PA) : (ab + bb + hbp + sf + sh);
        const tb = h + b2 + 2 * b3 + 3 * hr;
        const avg = ab > 0 ? h / ab : null;
        const obpDen = ab + bb + hbp + sf;
        const obp = obpDen > 0 ? (h + bb + hbp) / obpDen : null;
        const slg = ab > 0 ? tb / ab : null;
        const ops = (obp !== null && slg !== null) ? (obp + slg) : null;
        const opsPlus = (obp !== null && slg !== null && lgB.obp > 0 && lgB.slg > 0) ? Math.round(100 * ((obp / lgB.obp) + (slg / lgB.slg) - 1)) : null;
        const war = (obp !== null && slg !== null && pa > 0) ? ((((obp - lgB.obp) * 1.15 + (slg - lgB.slg) * 0.65) * pa) + (pa / 600) * 20) / 10 : null;
        const aw = getSeasonAwardCodes(earlyAwards, r.season);
        return { ...r, _age: getAgeForS(r.season), _pa: pa, _tb: tb, _avg: avg, _obp: obp, _slg: slg, _ops: ops, _opsPlus: opsPlus, _war: war, _qual: pa >= ctx.minPA, _aw: aw.codes, _isAS: aw.isAS };
      });

      const sumB = k => batRows.some(r => hasVal(r[k])) ? batRows.reduce((s, r) => s + num(r[k]), 0) : null;
      const g = sumB("G") || 0, pa = batRows.reduce((s, r) => s + r._pa, 0), ab = sumB("AB") || 0, r = sumB("R"), h = sumB("H") || 0;
      const b2 = sumB("2B") || 0, b3 = sumB("3B") || 0, hr = sumB("HR") || 0, rbi = sumB("RBI");
      const sb = sumB("SB") || 0, cs = sumB("CS"), bb = sumB("BB") || 0, so = sumB("SO") || 0, hbp = sumB("HBP");
      const sf = sumB("SF"), sh = sumB("SH"), ibb = sumB("IBB");
      const tb = h + b2 + 2 * b3 + 3 * hr;
      const avg = ab > 0 ? h / ab : null;
      const obpDen = ab + bb + (hbp || 0) + (sf || 0);
      const obp = obpDen > 0 ? (h + bb + (hbp || 0)) / obpDen : null;
      const slg = ab > 0 ? tb / ab : null;
      const ops = (obp !== null && slg !== null) ? obp + slg : null;
      const totWar = batRows.reduce((s, x) => s + (x._war !== null ? x._war : 0), 0);
      const wOpsPlus = pa > 0 ? Math.round(batRows.reduce((s, x) => s + ((x._opsPlus || 100) * x._pa), 0) / pa) : null;
      const scale = g > 0 ? 162 / g : 0;
      const s162 = v => (v !== null && g > 0) ? Math.round(v * scale) : "";

      pullout += `
        <div class="stats-pullout">
          <div class="sp-label">Career<br>Batting</div>
          <div class="sp-items">
            <div class="sp-cell"><div class="sp-k">WAR</div><div class="sp-v">${totWar.toFixed(1)}</div></div>
            <div class="sp-cell"><div class="sp-k">G</div><div class="sp-v">${fmtInt(g)}</div></div>
            <div class="sp-cell"><div class="sp-k">AB</div><div class="sp-v">${fmtInt(ab)}</div></div>
            <div class="sp-cell"><div class="sp-k">H</div><div class="sp-v">${fmtInt(h)}</div></div>
            <div class="sp-cell"><div class="sp-k">HR</div><div class="sp-v">${fmtInt(hr)}</div></div>
            <div class="sp-cell"><div class="sp-k">BA</div><div class="sp-v">${fmtRate(avg, 3)}</div></div>
            <div class="sp-cell"><div class="sp-k">R</div><div class="sp-v">${fmtInt(r)}</div></div>
            <div class="sp-cell"><div class="sp-k">RBI</div><div class="sp-v">${fmtInt(rbi)}</div></div>
            <div class="sp-cell"><div class="sp-k">SB</div><div class="sp-v">${fmtInt(sb)}</div></div>
            <div class="sp-cell"><div class="sp-k">OPS</div><div class="sp-v">${fmtRate(ops, 3)}</div></div>
          </div>
        </div>`;

      const batBests = computePersonalBests(
        batRows,
        ["_war", "G", "_pa", "AB", "R", "H", "2B", "3B", "HR", "RBI", "SB", "BB", "_avg", "_obp", "_slg", "_ops", "_opsPlus", "_tb", "HBP", "SH", "SF", "IBB"],
        ["CS", "SO"]
      );
      const bCols = [
        { key: "season", label: "Season", align: "center", render: x => `<a href="#/teams/${x.fid}/${x.season}">S${x.season}</a>${x._isAS ? '<span class="bref-as-star" title="All-Star">&#9733;</span>' : ""}` },
        { key: "_age", label: "Age", align: "center", render: x => hasVal(x._age) ? esc(x._age) : "" },
        { key: "team", label: "Team", align: "center", render: x => x._isTotRow || !x.fid ? `<strong>${esc(x.team)}</strong>` : `<a href="#/teams/${x.fid}/${x.season}">${esc(x.team)}</a>` },
        { key: "lg", label: "Lg", align: "center", render: x => esc(resolvePlayerLg(x)) },
        { key: "_war", label: "WAR", render: x => x._war !== null ? wrapPersonalBest(x._war.toFixed(1), "_war", x._war, batBests) : "—" },
        { key: "G", label: "G", render: x => wrapPersonalBest(fmtInt(x.G), "G", num(x.G), batBests) },
        { key: "_pa", label: "PA", render: x => wrapPersonalBest(fmtInt(x._pa), "_pa", x._pa, batBests) },
        { key: "AB", label: "AB", render: x => wrapPersonalBest(fmtInt(x.AB), "AB", num(x.AB), batBests) },
        { key: "R", label: "R", render: x => hasVal(x.R) ? wrapPersonalBest(fmtInt(x.R), "R", num(x.R), batBests) : "—" },
        { key: "H", label: "H", render: x => wrapPersonalBest(fmtInt(x.H), "H", num(x.H), batBests) },
        { key: "2B", label: "2B", render: x => wrapPersonalBest(fmtInt(x["2B"]), "2B", num(x["2B"]), batBests) },
        { key: "3B", label: "3B", render: x => wrapPersonalBest(fmtInt(x["3B"]), "3B", num(x["3B"]), batBests) },
        { key: "HR", label: "HR", render: x => wrapPersonalBest(fmtInt(x.HR), "HR", num(x.HR), batBests) },
        { key: "RBI", label: "RBI", render: x => hasVal(x.RBI) ? wrapPersonalBest(fmtInt(x.RBI), "RBI", num(x.RBI), batBests) : "—" },
        { key: "SB", label: "SB", render: x => wrapPersonalBest(fmtInt(x.SB), "SB", num(x.SB), batBests) },
        { key: "CS", label: "CS", render: x => hasVal(x.CS) ? wrapPersonalBest(fmtInt(x.CS), "CS", num(x.CS), batBests) : "—" },
        { key: "BB", label: "BB", render: x => wrapPersonalBest(fmtInt(x.BB), "BB", num(x.BB), batBests) },
        { key: "SO", label: "SO", render: x => wrapPersonalBest(fmtInt(x.SO), "SO", num(x.SO), batBests) },
        { key: "_avg", label: "BA", render: x => wrapPersonalBest(fmtRate(x._avg, 3), "_avg", x._avg, batBests) },
        { key: "_obp", label: "OBP", render: x => wrapPersonalBest(fmtRate(x._obp, 3), "_obp", x._obp, batBests) },
        { key: "_slg", label: "SLG", render: x => wrapPersonalBest(fmtRate(x._slg, 3), "_slg", x._slg, batBests) },
        { key: "_ops", label: "OPS", render: x => wrapPersonalBest(fmtRate(x._ops, 3), "_ops", x._ops, batBests) },
        { key: "_opsPlus", label: "OPS+", render: x => x._opsPlus !== null ? wrapPersonalBest(String(x._opsPlus), "_opsPlus", x._opsPlus, batBests) : "—" },
        { key: "_tb", label: "TB", render: x => wrapPersonalBest(fmtInt(x._tb), "_tb", x._tb, batBests) },
      ];
      if (batRows.some(x => hasVal(x.HBP))) bCols.push({ key: "HBP", label: "HBP", render: x => hasVal(x.HBP) ? wrapPersonalBest(fmtInt(x.HBP), "HBP", num(x.HBP), batBests) : "—" });
      if (batRows.some(x => hasVal(x.SH))) bCols.push({ key: "SH", label: "SH", render: x => hasVal(x.SH) ? wrapPersonalBest(fmtInt(x.SH), "SH", num(x.SH), batBests) : "—" });
      if (batRows.some(x => hasVal(x.SF))) bCols.push({ key: "SF", label: "SF", render: x => hasVal(x.SF) ? wrapPersonalBest(fmtInt(x.SF), "SF", num(x.SF), batBests) : "—" });
      if (batRows.some(x => hasVal(x.IBB))) bCols.push({ key: "IBB", label: "IBB", render: x => hasVal(x.IBB) ? wrapPersonalBest(fmtInt(x.IBB), "IBB", num(x.IBB), batBests) : "—" });
      bCols.push(
        { key: "rbi_2out", label: "2Out RBI", render: x => hasVal(x.rbi_2out) ? (x._rowClass ? esc(String(x.rbi_2out)) : fmtInt(x.rbi_2out)) : "" },
        { key: "iso", label: "ISO", render: x => hasVal(x.iso) ? (x._rowClass ? esc(String(x.iso)) : fmtRate(x.iso, 3)) : "" },
        { key: "babip", label: "BABIP", render: x => hasVal(x.babip) ? (x._rowClass ? esc(String(x.babip)) : fmtRate(x.babip, 3)) : "" },
        { key: "woba", label: "wOBA", render: x => hasVal(x.woba) ? (x._rowClass ? esc(String(x.woba)) : fmtRate(x.woba, 3)) : "" },
        { key: "wrc_plus", label: "wRC+", render: x => hasVal(x.wrc_plus) ? (x._rowClass ? esc(String(x.wrc_plus)) : fmtInt(x.wrc_plus)) : "" },
        { key: "wpa", label: "WPA", render: x => x._rowClass ? (hasVal(x.wpa) ? esc(String(x.wpa)) : "") : bsBlankSigned(x.wpa, 2) },
        { key: "re24", label: "RE24", render: x => x._rowClass ? (hasVal(x.re24) ? esc(String(x.re24)) : "") : bsBlankSigned(x.re24, 2) },
        { key: "_aw", label: "Awards", align: "left", render: x => x._aw ? `<span style="font-size:10.5px;color:#0000cc;">${esc(x._aw)}</span>` : "" }
      );

      const uniqBatYrs = new Set(batRows.map(x => x.season)).size;
      const footRows = [
        {
          _rowClass: "career-row",
          season: `${uniqBatYrs} Yr${uniqBatYrs === 1 ? "" : "s"}`, _age: "", team: "", lg: "",
          _war: totWar.toFixed(1), G: fmtInt(g), _pa: fmtInt(pa), AB: fmtInt(ab), R: fmtInt(r), H: fmtInt(h),
          "2B": fmtInt(b2), "3B": fmtInt(b3), HR: fmtInt(hr), RBI: fmtInt(rbi),
          SB: fmtInt(sb), CS: fmtInt(cs), BB: fmtInt(bb), SO: fmtInt(so),
          _avg: fmtRate(avg, 3), _obp: fmtRate(obp, 3), _slg: fmtRate(slg, 3), _ops: fmtRate(ops, 3),
          _opsPlus: wOpsPlus !== null ? String(wOpsPlus) : "", _tb: fmtInt(tb),
          HBP: fmtInt(hbp), SH: fmtInt(sh), SF: fmtInt(sf), IBB: fmtInt(ibb), _aw: "",
        },
        {
          _rowClass: "avg162-row",
          season: "162 Game Avg", _age: "", team: "", lg: "",
          _war: g > 0 ? (totWar * scale).toFixed(1) : "", G: "162", _pa: s162(pa), AB: s162(ab), R: s162(r), H: s162(h),
          "2B": s162(b2), "3B": s162(b3), HR: s162(hr), RBI: s162(rbi),
          SB: s162(sb), CS: s162(cs), BB: s162(bb), SO: s162(so),
          _avg: fmtRate(avg, 3), _obp: fmtRate(obp, 3), _slg: fmtRate(slg, 3), _ops: fmtRate(ops, 3),
          _opsPlus: wOpsPlus !== null ? String(wOpsPlus) : "", _tb: s162(tb),
          HBP: s162(hbp), SH: s162(sh), SF: s162(sf), IBB: s162(ibb), _aw: "",
        },
      ];
      // Per-team split rows
      const bTeams = {};
      batRows.forEach(x => { const k = String(x.fid !== undefined ? x.fid : (x.team || "")); if (!bTeams[k]) bTeams[k] = []; bTeams[k].push(x); });
      Object.entries(bTeams).forEach(([tmKey, tRows]) => {
        const tmLbl = getCanonicalAbbr(tmKey, tRows[0] && tRows[0].team);
        const ts = k => tRows.some(z => hasVal(z[k])) ? tRows.reduce((a, z) => a + num(z[k]), 0) : null;
        const tg = ts("G") || 0, tpa = tRows.reduce((a, z) => a + z._pa, 0), tab = ts("AB") || 0, th = ts("H") || 0;
        const t2 = ts("2B") || 0, t3 = ts("3B") || 0, thr = ts("HR") || 0, tbb = ts("BB") || 0, thbp = ts("HBP"), tsf = ts("SF");
        const ttb = th + t2 + 2 * t3 + 3 * thr;
        const tavg = tab > 0 ? th / tab : null;
        const tobp = (tab + tbb + (thbp || 0) + (tsf || 0)) > 0 ? (th + tbb + (thbp || 0)) / (tab + tbb + (thbp || 0) + (tsf || 0)) : null;
        const tslg = tab > 0 ? ttb / tab : null;
        const tops = (tobp !== null && tslg !== null) ? tobp + tslg : null;
        const twar = tRows.reduce((a, z) => a + (z._war !== null ? z._war : 0), 0);
        const topsP = tpa > 0 ? Math.round(tRows.reduce((a, z) => a + ((z._opsPlus || 100) * z._pa), 0) / tpa) : null;
        footRows.push({
          _rowClass: "tm-split-row",
          season: `${tmLbl} (${tRows.length} Yr${tRows.length === 1 ? "" : "s"})`, _age: "", team: "", lg: "",
          _war: twar.toFixed(1), G: fmtInt(tg), _pa: fmtInt(tpa), AB: fmtInt(tab), R: fmtInt(ts("R")), H: fmtInt(th),
          "2B": fmtInt(t2), "3B": fmtInt(t3), HR: fmtInt(thr), RBI: fmtInt(ts("RBI")),
          SB: fmtInt(ts("SB")), CS: fmtInt(ts("CS")), BB: fmtInt(tbb), SO: fmtInt(ts("SO")),
          _avg: fmtRate(tavg, 3), _obp: fmtRate(tobp, 3), _slg: fmtRate(tslg, 3), _ops: fmtRate(tops, 3),
          _opsPlus: topsP !== null ? String(topsP) : "", _tb: fmtInt(ttb),
          HBP: fmtInt(thbp), SH: fmtInt(ts("SH")), SF: fmtInt(tsf), IBB: fmtInt(ts("IBB")), _aw: "",
        });
      });

      sections += `<h2 class="section-title">Standard Batting</h2>${renderModeTabs(pMode)}`;
      sections += buildSortableTable((pMode === "po" ? "pb-po-" : "pb-") + slug, bCols, batRows, { footerRows: footRows }) + BREF_INK_LEGEND;
    }

    // Pitching Career (exact Baseball-Reference Standard Pitching layout)
    if (srcPit.length) {
      const pitRows = srcPit.slice().sort((a, b) => a.season - b.season).map(r => {
        const ctx = computeSeasonLeagueContext(r.season);
        const lgP = (ctx.byLg[r.lg] && ctx.byLg[r.lg].pit && ctx.byLg[r.lg].pit.ip > 0) ? ctx.byLg[r.lg].pit : { lgERA: ctx.lgERA, cFIP: ctx.cFIP, lgFIP: ctx.lgFIP };
        const thirds = ipToThirds(r.IP, r.IP_str);
        const ip = thirds / 3;
        const w = num(r.W), l = num(r.L);
        const wlPct = (w + l) > 0 ? w / (w + l) : null;
        const era = ip > 0 ? (num(r.ER) * 9) / ip : (hasVal(r.ERA) ? num(r.ERA) : null);
        const whip = ip > 0 ? (num(r.BB) + num(r.H)) / ip : (hasVal(r.WHIP) ? num(r.WHIP) : null);
        const h9 = ip > 0 ? (num(r.H) * 9) / ip : null;
        const hr9 = ip > 0 ? (num(r.HR) * 9) / ip : null;
        const bb9 = ip > 0 ? (num(r.BB) * 9) / ip : null;
        const so9 = ip > 0 ? (num(r.SO) * 9) / ip : null;
        const sobb = num(r.BB) > 0 ? (num(r.SO) / num(r.BB)) : null;
        const fip = ip > 0 ? (((13 * num(r.HR)) + (3 * (num(r.BB) + num(r.HBP))) - (2 * num(r.SO))) / ip) + lgP.cFIP : null;
        const eraPlus = (era !== null && era > 0 && lgP.lgERA > 0) ? Math.round(100 * (lgP.lgERA / era)) : null;
        const war = (fip !== null && ip > 0) ? (((lgP.lgFIP + 1.0 - fip) / 10.0) * (ip / 9.0)) : null;
        const aw = getSeasonAwardCodes(earlyAwards, r.season);
        return {
          ...r,
          _age: getAgeForS(r.season),
          _thirds: thirds, _ip: ip, _wlpct: wlPct, _era: era, _whip: whip,
          _h9: h9, _hr9: hr9, _bb9: bb9, _so9: so9, _sobb: sobb,
          _fip: fip, _eraPlus: eraPlus, _war: war,
          _qual: ip >= ctx.minIP, _aw: aw.codes, _isAS: aw.isAS,
        };
      });

      const sumP = k => pitRows.some(r => hasVal(r[k])) ? pitRows.reduce((s, r) => s + num(r[k]), 0) : null;
      const w = sumP("W") || 0, l = sumP("L") || 0, g = sumP("G") || 0, gs = sumP("GS") || 0, gf = sumP("GF");
      const cg = sumP("CG"), sho = sumP("SHO"), sv = sumP("SV") || 0;
      const thirds = pitRows.reduce((s, r) => s + r._thirds, 0);
      const ip = thirds / 3;
      const h = sumP("H") || 0, r = sumP("R"), er = sumP("ER") || 0, hr = sumP("HR") || 0;
      const bb = sumP("BB") || 0, ibb = sumP("IBB"), so = sumP("SO") || 0, hbp = sumP("HBP"), bk = sumP("BK"), wp = sumP("WP"), bf = sumP("BFP");
      const era = ip > 0 ? (er * 9) / ip : null;
      const whip = ip > 0 ? (bb + h) / ip : null;
      const wlPct = (w + l) > 0 ? w / (w + l) : null;
      const h9 = ip > 0 ? (h * 9) / ip : null;
      const hr9 = ip > 0 ? (hr * 9) / ip : null;
      const bb9 = ip > 0 ? (bb * 9) / ip : null;
      const so9 = ip > 0 ? (so * 9) / ip : null;
      const sobb = bb > 0 ? so / bb : null;
      const totWar = pitRows.reduce((s, x) => s + (x._war !== null ? x._war : 0), 0);
      const avgCFIP = pitRows.length ? pitRows.reduce((s, x) => s + computeSeasonLeagueContext(x.season).cFIP, 0) / pitRows.length : 3.10;
      const cFipVal = ip > 0 ? (((13 * hr) + (3 * (bb + (hbp || 0))) - (2 * so)) / ip) + avgCFIP : null;
      const wEraPlus = ip > 0 ? Math.round(pitRows.reduce((s, x) => s + ((x._eraPlus || 100) * x._ip), 0) / ip) : null;
      const uniqPitYrs = new Set(pitRows.map(x => x.season)).size;
      const pAvgScale = uniqPitYrs > 0 ? 1 / uniqPitYrs : 0;
      const pAvg = v => (v !== null && uniqPitYrs > 0) ? Math.round(v * pAvgScale) : "";

      pullout += `
        <div class="stats-pullout">
          <div class="sp-label">Career<br>Pitching</div>
          <div class="sp-items">
            <div class="sp-cell"><div class="sp-k">WAR</div><div class="sp-v">${totWar.toFixed(1)}</div></div>
            <div class="sp-cell"><div class="sp-k">W</div><div class="sp-v">${fmtInt(w)}</div></div>
            <div class="sp-cell"><div class="sp-k">L</div><div class="sp-v">${fmtInt(l)}</div></div>
            <div class="sp-cell"><div class="sp-k">ERA</div><div class="sp-v">${fmtDec(era, 2)}</div></div>
            <div class="sp-cell"><div class="sp-k">G</div><div class="sp-v">${fmtInt(g)}</div></div>
            <div class="sp-cell"><div class="sp-k">GS</div><div class="sp-v">${fmtInt(gs)}</div></div>
            <div class="sp-cell"><div class="sp-k">SV</div><div class="sp-v">${fmtInt(sv)}</div></div>
            <div class="sp-cell"><div class="sp-k">IP</div><div class="sp-v">${thirdsToIpStr(thirds)}</div></div>
            <div class="sp-cell"><div class="sp-k">SO</div><div class="sp-v">${fmtInt(so)}</div></div>
            <div class="sp-cell"><div class="sp-k">WHIP</div><div class="sp-v">${fmtDec(whip, 3)}</div></div>
          </div>
        </div>`;

      const pitBests = computePersonalBests(
        pitRows,
        ["_war", "W", "_wlpct", "G", "GS", "GF", "CG", "SHO", "SV", "_thirds", "SO", "BFP", "_eraPlus", "_so9", "_sobb"],
        ["_era", "_fip", "_whip", "_h9", "_hr9", "_bb9"]
      );
      const pCols = [
        { key: "season", label: "Season", align: "center", render: x => `<a href="#/teams/${x.fid}/${x.season}">S${x.season}</a>${x._isAS ? '<span class="bref-as-star" title="All-Star">&#9733;</span>' : ""}` },
        { key: "_age", label: "Age", align: "center", render: x => hasVal(x._age) ? esc(x._age) : "" },
        { key: "team", label: "Team", align: "center", render: x => x._isTotRow || !x.fid ? `<strong>${esc(x.team)}</strong>` : `<a href="#/teams/${x.fid}/${x.season}">${esc(x.team)}</a>` },
        { key: "lg", label: "Lg", align: "center", render: x => esc(resolvePlayerLg(x)) },
        { key: "_war", label: "WAR", render: x => x._war !== null ? wrapPersonalBest(x._war.toFixed(1), "_war", x._war, pitBests) : "—" },
        { key: "W", label: "W", render: x => wrapPersonalBest(fmtInt(x.W), "W", num(x.W), pitBests) },
        { key: "L", label: "L", render: x => fmtInt(x.L) },
        { key: "_wlpct", label: "W-L%", render: x => x._wlpct !== null ? wrapPersonalBest(fmtRate(x._wlpct, 3), "_wlpct", x._wlpct, pitBests) : "—" },
        { key: "_era", label: "ERA", render: x => x._era !== null ? wrapPersonalBest(fmtDec(x._era, 2), "_era", x._era, pitBests) : "—" },
        { key: "G", label: "G", render: x => wrapPersonalBest(fmtInt(x.G), "G", num(x.G), pitBests) },
        { key: "GS", label: "GS", render: x => wrapPersonalBest(fmtInt(x.GS), "GS", num(x.GS), pitBests) },
      ];
      if (pitRows.some(x => hasVal(x.GF))) pCols.push({ key: "GF", label: "GF", render: x => hasVal(x.GF) ? wrapPersonalBest(fmtInt(x.GF), "GF", num(x.GF), pitBests) : "—" });
      pCols.push(
        { key: "CG", label: "CG", render: x => hasVal(x.CG) ? wrapPersonalBest(fmtInt(x.CG), "CG", num(x.CG), pitBests) : "—" },
        { key: "SHO", label: "SHO", render: x => hasVal(x.SHO) ? wrapPersonalBest(fmtInt(x.SHO), "SHO", num(x.SHO), pitBests) : "—" },
        { key: "SV", label: "SV", render: x => wrapPersonalBest(fmtInt(x.SV), "SV", num(x.SV), pitBests) },
        { key: "_thirds", label: "IP", render: x => wrapPersonalBest(x.IP_str || thirdsToIpStr(x._thirds), "_thirds", x._thirds, pitBests) },
        { key: "H", label: "H", render: x => fmtInt(x.H) },
        { key: "R", label: "R", render: x => hasVal(x.R) ? fmtInt(x.R) : "—" },
        { key: "ER", label: "ER", render: x => fmtInt(x.ER) },
        { key: "HR", label: "HR", render: x => fmtInt(x.HR) },
        { key: "BB", label: "BB", render: x => fmtInt(x.BB) }
      );
      if (pitRows.some(x => hasVal(x.IBB))) pCols.push({ key: "IBB", label: "IBB", render: x => hasVal(x.IBB) ? fmtInt(x.IBB) : "—" });
      pCols.push({ key: "SO", label: "SO", render: x => wrapPersonalBest(fmtInt(x.SO), "SO", num(x.SO), pitBests) });
      if (pitRows.some(x => hasVal(x.HBP))) pCols.push({ key: "HBP", label: "HBP", render: x => hasVal(x.HBP) ? fmtInt(x.HBP) : "—" });
      if (pitRows.some(x => hasVal(x.BK))) pCols.push({ key: "BK", label: "BK", render: x => hasVal(x.BK) ? fmtInt(x.BK) : "—" });
      if (pitRows.some(x => hasVal(x.WP))) pCols.push({ key: "WP", label: "WP", render: x => hasVal(x.WP) ? fmtInt(x.WP) : "—" });
      if (pitRows.some(x => hasVal(x.BFP))) pCols.push({ key: "BFP", label: "BF", render: x => hasVal(x.BFP) ? wrapPersonalBest(fmtInt(x.BFP), "BFP", num(x.BFP), pitBests) : "—" });
      pCols.push(
        { key: "_eraPlus", label: "ERA+", render: x => x._eraPlus !== null ? wrapPersonalBest(String(x._eraPlus), "_eraPlus", x._eraPlus, pitBests) : "—" },
        { key: "_fip", label: "FIP", render: x => x._fip !== null ? wrapPersonalBest(fmtDec(x._fip, 2), "_fip", x._fip, pitBests) : "—" },
        { key: "_whip", label: "WHIP", render: x => x._whip !== null ? wrapPersonalBest(fmtDec(x._whip, 3), "_whip", x._whip, pitBests) : "—" },
        { key: "_h9", label: "H9", render: x => x._h9 !== null ? wrapPersonalBest(fmtDec(x._h9, 1), "_h9", x._h9, pitBests) : "—" },
        { key: "_hr9", label: "HR9", render: x => x._hr9 !== null ? wrapPersonalBest(fmtDec(x._hr9, 1), "_hr9", x._hr9, pitBests) : "—" },
        { key: "_bb9", label: "BB9", render: x => x._bb9 !== null ? wrapPersonalBest(fmtDec(x._bb9, 1), "_bb9", x._bb9, pitBests) : "—" },
        { key: "_so9", label: "SO9", render: x => x._so9 !== null ? wrapPersonalBest(fmtDec(x._so9, 1), "_so9", x._so9, pitBests) : "—" },
        { key: "_sobb", label: "SO/BB", render: x => x._sobb !== null ? wrapPersonalBest(fmtDec(x._sobb, 2), "_sobb", x._sobb, pitBests) : "—" },
        { key: "pc", label: "PC", render: x => hasVal(x.pc) ? fmtInt(x.pc) : "" },
        { key: "pc_ip", label: "PC/IP", render: x => hasVal(x.pc_ip) ? fmtDec(x.pc_ip, 1) : "" },
        { key: "qs", label: "QS", render: x => hasVal(x.qs) ? fmtInt(x.qs) : "" },
        { key: "gsc_avg", label: "GSc", render: x => hasVal(x.gsc_avg) ? fmtDec(x.gsc_avg, 1) : "" },
        { key: "hld", label: "HLD", render: x => hasVal(x.hld) ? fmtInt(x.hld) : "" },
        { key: "bs", label: "BS", render: x => hasVal(x.bs) ? fmtInt(x.bs) : "" },
        { key: "gb_pct", label: "GB%", render: x => bsBlankPct(x.gb_pct, 1) },
        { key: "fb_pct", label: "FB%", render: x => bsBlankPct(x.fb_pct, 1) },
        { key: "k_pct", label: "K%", render: x => bsBlankPct(x.k_pct, 1) },
        { key: "bb_pct", label: "BB%", render: x => bsBlankPct(x.bb_pct, 1) },
        { key: "xfip", label: "xFIP", render: x => hasVal(x.xfip) ? fmtDec(x.xfip, 2) : "" },
        { key: "wpa", label: "WPA", render: x => bsBlankSigned(x.wpa, 2) },
        { key: "re24", label: "RE24", render: x => bsBlankSigned(x.re24, 2) },
        { key: "_aw", label: "Awards", align: "left", render: x => x._aw ? `<span style="font-size:10.5px;color:#0000cc;">${esc(x._aw)}</span>` : "" }
      );

      const pFoot = [
        {
          _rowClass: "career-row",
          season: `${uniqPitYrs} Yr${uniqPitYrs === 1 ? "" : "s"}`, _age: "", team: "", lg: "",
          _war: totWar.toFixed(1), W: fmtInt(w), L: fmtInt(l), _wlpct: fmtRate(wlPct, 3), _era: fmtDec(era, 2),
          G: fmtInt(g), GS: fmtInt(gs), GF: fmtInt(gf), CG: fmtInt(cg), SHO: fmtInt(sho), SV: fmtInt(sv),
          _thirds: thirdsToIpStr(thirds), H: fmtInt(h), R: fmtInt(r), ER: fmtInt(er), HR: fmtInt(hr),
          BB: fmtInt(bb), IBB: fmtInt(ibb), SO: fmtInt(so), HBP: fmtInt(hbp), BK: fmtInt(bk), WP: fmtInt(wp), BFP: fmtInt(bf),
          _eraPlus: wEraPlus !== null ? String(wEraPlus) : "", _fip: fmtDec(cFipVal, 2), _whip: fmtDec(whip, 3),
          _h9: fmtDec(h9, 1), _hr9: fmtDec(hr9, 1), _bb9: fmtDec(bb9, 1), _so9: fmtDec(so9, 1), _sobb: fmtDec(sobb, 2), _aw: "",
        },
        {
          _rowClass: "avg162-row",
          season: "162 Game Avg", _age: "", team: "", lg: "",
          _war: uniqPitYrs > 0 ? (totWar * pAvgScale).toFixed(1) : "", W: pAvg(w), L: pAvg(l), _wlpct: fmtRate(wlPct, 3), _era: fmtDec(era, 2),
          G: pAvg(g), GS: pAvg(gs), GF: pAvg(gf), CG: pAvg(cg), SHO: pAvg(sho), SV: pAvg(sv),
          _thirds: uniqPitYrs > 0 ? thirdsToIpStr(Math.round(thirds * pAvgScale)) : "", H: pAvg(h), R: pAvg(r), ER: pAvg(er), HR: pAvg(hr),
          BB: pAvg(bb), IBB: pAvg(ibb), SO: pAvg(so), HBP: pAvg(hbp), BK: pAvg(bk), WP: pAvg(wp), BFP: pAvg(bf),
          _eraPlus: wEraPlus !== null ? String(wEraPlus) : "", _fip: fmtDec(cFipVal, 2), _whip: fmtDec(whip, 3),
          _h9: fmtDec(h9, 1), _hr9: fmtDec(hr9, 1), _bb9: fmtDec(bb9, 1), _so9: fmtDec(so9, 1), _sobb: fmtDec(sobb, 2), _aw: "",
        },
      ];
      // Per-team split rows
      const pTeams = {};
      pitRows.forEach(x => { const k = String(x.fid !== undefined ? x.fid : (x.team || "")); if (!pTeams[k]) pTeams[k] = []; pTeams[k].push(x); });
      Object.entries(pTeams).forEach(([tmKey, tRows]) => {
        const tmLbl = getCanonicalAbbr(tmKey, tRows[0] && tRows[0].team);
        const ts = k => tRows.some(z => hasVal(z[k])) ? tRows.reduce((a, z) => a + num(z[k]), 0) : null;
        const tw = ts("W") || 0, tl = ts("L") || 0, t3 = tRows.reduce((a, z) => a + z._thirds, 0), tip = t3 / 3;
        const ter = ts("ER") || 0, th = ts("H") || 0, thr = ts("HR") || 0, tbb = ts("BB") || 0, tso = ts("SO") || 0, thbp = ts("HBP");
        const tera = tip > 0 ? (ter * 9) / tip : null;
        const twhip = tip > 0 ? (tbb + th) / tip : null;
        const tcf = tRows.reduce((a, z) => a + computeSeasonLeagueContext(z.season).cFIP, 0) / tRows.length;
        const tfip = tip > 0 ? (((13 * thr) + (3 * (tbb + (thbp || 0))) - (2 * tso)) / tip) + tcf : null;
        const twar = tRows.reduce((a, z) => a + (z._war !== null ? z._war : 0), 0);
        const tep = tip > 0 ? Math.round(tRows.reduce((a, z) => a + ((z._eraPlus || 100) * z._ip), 0) / tip) : null;
        pFoot.push({
          _rowClass: "tm-split-row",
          season: `${tmLbl} (${tRows.length} Yr${tRows.length === 1 ? "" : "s"})`, _age: "", team: "", lg: "",
          _war: twar.toFixed(1), W: fmtInt(tw), L: fmtInt(tl), _wlpct: (tw + tl) > 0 ? fmtRate(tw / (tw + tl), 3) : "", _era: fmtDec(tera, 2),
          G: fmtInt(ts("G")), GS: fmtInt(ts("GS")), GF: fmtInt(ts("GF")), CG: fmtInt(ts("CG")), SHO: fmtInt(ts("SHO")), SV: fmtInt(ts("SV")),
          _thirds: thirdsToIpStr(t3), H: fmtInt(th), R: fmtInt(ts("R")), ER: fmtInt(ter), HR: fmtInt(thr),
          BB: fmtInt(tbb), IBB: fmtInt(ts("IBB")), SO: fmtInt(tso), HBP: fmtInt(thbp), BK: fmtInt(ts("BK")), WP: fmtInt(ts("WP")), BFP: fmtInt(ts("BFP")),
          _eraPlus: tep !== null ? String(tep) : "", _fip: fmtDec(tfip, 2), _whip: fmtDec(twhip, 3),
          _h9: tip > 0 ? fmtDec((th * 9) / tip, 1) : "", _hr9: tip > 0 ? fmtDec((thr * 9) / tip, 1) : "",
          _bb9: tip > 0 ? fmtDec((tbb * 9) / tip, 1) : "", _so9: tip > 0 ? fmtDec((tso * 9) / tip, 1) : "",
          _sobb: tbb > 0 ? fmtDec(tso / tbb, 2) : "", _aw: "",
        });
      });

      sections += `<h2 class="section-title">Standard Pitching</h2>${renderModeTabs(pMode)}`;
      sections += buildSortableTable((pMode === "po" ? "pp-po-" : "pp-") + slug, pCols, pitRows, { footerRows: pFoot }) + BREF_INK_LEGEND;
    }

    if (srcFld.length) {
      const fRows = srcFld.slice().sort((a, b) => a.season - b.season).map(r => {
        const posVal = String(r.pos || r.Pos || r.POS || r.position || r.Position || "").trim();
        const gVal = hasVal(r.GP) ? num(r.GP) : num(r.G);
        const gsVal = hasVal(r.GS) ? num(r.GS) : null;
        const inn3 = ipToThirds(r.Inn !== undefined ? r.Inn : r.INN, String(r.Inn !== undefined ? r.Inn : (r.INN || '')));
        const innF = inn3 / 3;
        const poVal = num(r.PO);
        const aVal = num(r.A);
        const eVal = num(r.E);
        const dpVal = num(r.DP);
        const chVal = poVal + aVal + eVal;
        const fldPct = chVal > 0 ? (poVal + aVal) / chVal : null;
        const rf9 = innF > 0 ? (9 * (poVal + aVal)) / innF : null;
        const rfg = gVal > 0 ? (poVal + aVal) / gVal : null;
        const pm = extractRawPm(r);
        const adv = pm.has ? calcAdvFld(pm.plus, pm.minus, pm.net) : { plus: null, minus: null, net: null, drs: null, dwar: null, has: false };
        const aw = getSeasonAwardCodes(earlyAwards, r.season);
        return {
          ...r,
          _age: getAgeForS(r.season),
          _pos: posVal,
          _g: gVal,
          _gs: gsVal,
          _inn3: inn3,
          _innStr: thirdsToIpStr(inn3),
          _ch: chVal,
          _po: poVal,
          _a: aVal,
          _e: eVal,
          _dp: dpVal,
          _fldPct: fldPct,
          _rf9: rf9,
          _rfg: rfg,
          _plus: adv.plus,
          _minus: adv.minus,
          _netPm: adv.net,
          _drs: adv.drs,
          _dwar: adv.dwar,
          _hasPm: adv.has,
          _aw: aw.codes,
          _isAS: aw.isAS,
        };
      });

      const uniqFldYrs = new Set(fRows.map(x => x.season)).size;
      const totFG = fRows.reduce((s, x) => s + x._g, 0);
      const totFGS = fRows.some(x => x._gs !== null) ? fRows.reduce((s, x) => s + (x._gs || 0), 0) : null;
      const totFInn3 = fRows.reduce((s, x) => s + x._inn3, 0);
      const totFInn = totFInn3 / 3;
      const totPO = fRows.reduce((s, x) => s + x._po, 0);
      const totA = fRows.reduce((s, x) => s + x._a, 0);
      const totE = fRows.reduce((s, x) => s + x._e, 0);
      const totDP = fRows.reduce((s, x) => s + x._dp, 0);
      const totCh = totPO + totA + totE;
      const totFldPct = totCh > 0 ? (totPO + totA) / totCh : null;
      const totRF9 = totFInn > 0 ? (9 * (totPO + totA)) / totFInn : null;
      const totRFG = totFG > 0 ? (totPO + totA) / totFG : null;

      const fStdCols = [
        { key: "season", label: "Season", align: "left", render: x => x._rowClass ? esc(x.season) : `<a href="#/teams/${x.fid}/${x.season}">S${x.season}</a>${x._isAS ? '<span class="bref-as-star" title="All-Star">★</span>' : ''}` },
        { key: "_age", label: "Age", render: x => x._rowClass ? "" : (x._age !== null ? String(x._age) : "") },
        { key: "team", label: "Team", align: "left", render: x => x._rowClass ? "" : `<a href="#/teams/${x.fid}/${x.season}">${esc(x.team || getFranchise(x.fid).abbr)}</a>` },
        { key: "lg", label: "Lg", align: "center", render: x => x._rowClass ? "" : esc(x.lg || getFranchise(x.fid).lg || "") },
        { key: "_pos", label: "Pos", align: "center", render: x => x._rowClass ? "" : esc(x._pos || "—") },
        { key: "_g", label: "G", render: x => x._rowClass ? x._g : fmtInt(x._g) },
        { key: "_gs", label: "GS", render: x => x._rowClass ? x._gs : (x._gs !== null ? fmtInt(x._gs) : "") },
        { key: "_inn3", label: "Inn", render: x => x._rowClass ? x._innStr : x._innStr },
        { key: "_ch", label: "Ch", render: x => x._rowClass ? x._ch : fmtInt(x._ch) },
        { key: "_po", label: "PO", render: x => x._rowClass ? x._po : fmtInt(x._po) },
        { key: "_a", label: "A", render: x => x._rowClass ? x._a : fmtInt(x._a) },
        { key: "_e", label: "E", render: x => x._rowClass ? x._e : fmtInt(x._e) },
        { key: "_dp", label: "DP", render: x => x._rowClass ? x._dp : fmtInt(x._dp) },
        { key: "_fldPct", label: "Fld%", render: x => x._rowClass ? x._fldPct : (x._fldPct !== null ? fmtRate(x._fldPct, 3) : "") },
        { key: "_rf9", label: "RF/9", render: x => x._rowClass ? x._rf9 : (x._rf9 !== null ? fmtDec(x._rf9, 2) : "") },
        { key: "_rfg", label: "RF/G", render: x => x._rowClass ? x._rfg : (x._rfg !== null ? fmtDec(x._rfg, 2) : "") },
        { key: "_plus", label: "+", title: "Plus plays (runs saved above routine)", render: x => x._rowClass ? x._plus : (x._hasPm ? fmtInt(x._plus) : "") },
        { key: "_minus", label: "-", title: "Minus plays (runs lost vs routine)", render: x => x._rowClass ? x._minus : (x._hasPm ? fmtInt(x._minus) : "") },
        { key: "_netPm", label: "+/-", title: "Net plus/minus plays (+ minus -)", render: x => x._rowClass ? x._netPm : (x._hasPm ? bsFmtSigned(x._netPm, 0) : "") },
        { key: "_drs", label: "DRS", title: "Estimated Defensive Runs Saved: 0.80 × Net +/- plays", render: x => x._rowClass ? x._drs : (x._hasPm ? bsFmtSigned(x._drs, 1) : "") },
        { key: "_dwar", label: "dWAR", title: "Estimated fielding wins saved: DRS ÷ 10 (10 runs ≈ 1 win)", render: x => x._rowClass ? x._dwar : (x._hasPm ? bsFmtSigned(x._dwar, 1) : "") },
        { key: "sb_a", label: "SB_a", render: x => x._rowClass ? (hasVal(x.sb_a) ? esc(String(x.sb_a)) : "") : (hasVal(x.sb_a) ? fmtInt(x.sb_a) : "") },
        { key: "cs_a", label: "CS_a", render: x => x._rowClass ? (hasVal(x.cs_a) ? esc(String(x.cs_a)) : "") : (hasVal(x.cs_a) ? fmtInt(x.cs_a) : "") },
        { key: "pb", label: "PB", render: x => x._rowClass ? (hasVal(x.pb) ? esc(String(x.pb)) : "") : (hasVal(x.pb) ? fmtInt(x.pb) : "") },
        { key: "_aw", label: "Awards", align: "left", render: x => x._aw ? `<span style="font-size:10.5px;color:#0000cc;">${esc(x._aw)}</span>` : "" },
      ];

      const makeFldFootRow = (cls, label, subset) => {
        const sg = subset.reduce((s, x) => s + x._g, 0);
        const sgs = subset.some(x => x._gs !== null) ? subset.reduce((s, x) => s + (x._gs || 0), 0) : null;
        const sinn3 = subset.reduce((s, x) => s + x._inn3, 0);
        const sinn = sinn3 / 3;
        const spo = subset.reduce((s, x) => s + x._po, 0);
        const sa = subset.reduce((s, x) => s + x._a, 0);
        const se = subset.reduce((s, x) => s + x._e, 0);
        const sdp = subset.reduce((s, x) => s + x._dp, 0);
        const sch = spo + sa + se;
        const anyPm = subset.some(x => x._hasPm);
        const sPlus = anyPm ? subset.reduce((s, x) => s + (x._hasPm ? (x._plus || 0) : 0), 0) : null;
        const sMin = anyPm ? subset.reduce((s, x) => s + (x._hasPm ? (x._minus || 0) : 0), 0) : null;
        const sAdv = anyPm ? calcAdvFld(sPlus, sMin) : null;
        return {
          _rowClass: cls,
          season: label, _age: "", team: "", lg: "", _pos: "",
          _g: fmtInt(sg), _gs: sgs !== null ? fmtInt(sgs) : "", _inn3: thirdsToIpStr(sinn3), _innStr: thirdsToIpStr(sinn3),
          _ch: fmtInt(sch), _po: fmtInt(spo), _a: fmtInt(sa), _e: fmtInt(se), _dp: fmtInt(sdp),
          _fldPct: sch > 0 ? fmtRate((spo + sa) / sch, 3) : "",
          _rf9: sinn > 0 ? fmtDec((9 * (spo + sa)) / sinn, 2) : "",
          _rfg: sg > 0 ? fmtDec((spo + sa) / sg, 2) : "",
          _plus: anyPm ? fmtInt(sPlus) : "",
          _minus: anyPm ? fmtInt(sMin) : "",
          _netPm: sAdv ? bsFmtSigned(sAdv.net, 0) : "",
          _drs: sAdv ? bsFmtSigned(sAdv.drs, 1) : "",
          _dwar: sAdv ? bsFmtSigned(sAdv.dwar, 1) : "",
          _aw: "",
        };
      };

      const fFoot = [makeFldFootRow("career-row", `${uniqFldYrs} Yr${uniqFldYrs === 1 ? "" : "s"}`, fRows)];

      // Per-position summary rows (only if multiple verified positions exist)
      const fByPos = {};
      fRows.forEach(x => { const pk = x._pos || ""; if (!pk) return; if (!fByPos[pk]) fByPos[pk] = []; fByPos[pk].push(x); });
      const posKeys = Object.keys(fByPos);
      if (posKeys.length > 1) {
        posKeys.sort((a, b) => fByPos[b].reduce((s, x) => s + x._inn3, 0) - fByPos[a].reduce((s, x) => s + x._inn3, 0));
        posKeys.forEach(pk => {
          const pSub = fByPos[pk];
          const pYrs = new Set(pSub.map(x => x.season)).size;
          fFoot.push(makeFldFootRow("tm-split-row", `${pk} (${pYrs} Yr${pYrs === 1 ? "" : "s"})`, pSub));
        });
      }
      // Per-team summary rows (only if multiple teams exist)
      const fByTm = {};
      fRows.forEach(x => { const tk = String(x.fid !== undefined ? x.fid : (x.team || "")); if (!fByTm[tk]) fByTm[tk] = []; fByTm[tk].push(x); });
      const tmKeys = Object.keys(fByTm);
      if (tmKeys.length > 1) {
        tmKeys.forEach(tk => {
          const tSub = fByTm[tk];
          const tLbl = getCanonicalAbbr(tk, tSub[0] && tSub[0].team);
          const tYrs = new Set(tSub.map(x => x.season)).size;
          fFoot.push(makeFldFootRow("tm-split-row", `${tLbl} (${tYrs} Yr${tYrs === 1 ? "" : "s"})`, tSub));
        });
      }

      const fldFootnote = "";

      sections += `<h2 class="section-title">Standard Fielding</h2>${renderModeTabs(pMode)}`;
      sections += buildSortableTable((pMode === "po" ? "pf-po-" : "pf-") + slug, fStdCols, fRows, { footerRows: fFoot }) + fldFootnote;
    }
    if ((p.fex || []).length && pMode === "reg") {
      const feRows = p.fex.slice().sort((a, b) => a.season - b.season).map(r => {
        const posVal = String(r.pos || r.Pos || r.POS || r.position || r.Position || "").trim();
        const gVal = hasVal(r.GP) ? num(r.GP) : num(r.G);
        const gsVal = hasVal(r.GS) ? num(r.GS) : null;
        const inn3 = ipToThirds(r.Inn !== undefined ? r.Inn : r.INN, String(r.Inn !== undefined ? r.Inn : (r.INN || '')));
        const pbVal = num(r.PB);
        const csVal = num(r.CS);
        const sbaVal = num(r.SBA);
        const csPct = sbaVal > 0 ? csVal / sbaVal : (hasVal(r["CS%"]) ? num(r["CS%"]) : null);
        const pkVal = num(r.PK);
        const cEra = hasVal(r.C_ERA) ? num(r.C_ERA) : (hasVal(r["C ERA"]) ? num(r["C ERA"]) : null);
        return {
          ...r,
          _age: getAgeForS(r.season),
          _pos: posVal,
          _g: gVal,
          _gs: gsVal,
          _inn3: inn3,
          _innStr: thirdsToIpStr(inn3),
          _pb: pbVal,
          _cs: csVal,
          _sba: sbaVal,
          _csPct: csPct,
          _pk: pkVal,
          _cEra: cEra,
        };
      });

      const uniqFeYrs = new Set(feRows.map(x => x.season)).size;
      const feCols = [
        { key: "season", label: "Season", align: "left", render: x => x._rowClass ? esc(x.season) : `<a href="#/teams/${x.fid}/${x.season}">S${x.season}</a>` },
        { key: "_age", label: "Age", render: x => x._rowClass ? "" : (x._age !== null ? String(x._age) : "") },
        { key: "team", label: "Team", align: "left", render: x => x._rowClass ? "" : `<a href="#/teams/${x.fid}/${x.season}">${esc(x.team || getFranchise(x.fid).abbr)}</a>` },
        { key: "lg", label: "Lg", align: "center", render: x => x._rowClass ? "" : esc(x.lg || getFranchise(x.fid).lg || "") },
        { key: "_pos", label: "Pos", align: "center", render: x => x._rowClass ? "" : esc(x._pos || "—") },
        { key: "_g", label: "G", render: x => x._rowClass ? x._g : fmtInt(x._g) },
        { key: "_gs", label: "GS", render: x => x._rowClass ? x._gs : (x._gs !== null ? fmtInt(x._gs) : "") },
        { key: "_inn3", label: "Inn", render: x => x._innStr },
        { key: "_pb", label: "PB", render: x => x._rowClass ? x._pb : fmtInt(x._pb) },
        { key: "_cs", label: "CS", render: x => x._rowClass ? x._cs : fmtInt(x._cs) },
        { key: "_sba", label: "SBA", render: x => x._rowClass ? x._sba : fmtInt(x._sba) },
        { key: "_csPct", label: "CS%", render: x => x._rowClass ? x._csPct : (x._csPct !== null ? fmtRate(x._csPct, 3) : "") },
        { key: "_pk", label: "PK", render: x => x._rowClass ? x._pk : fmtInt(x._pk) },
        { key: "_cEra", label: "C ERA", render: x => x._rowClass ? "" : (x._cEra !== null && x._cEra > 0 ? fmtDec(x._cEra, 2) : "—") },
      ];

      const makeFeFootRow = (cls, label, subset) => {
        const sg = subset.reduce((s, x) => s + x._g, 0);
        const sgs = subset.some(x => x._gs !== null) ? subset.reduce((s, x) => s + (x._gs || 0), 0) : null;
        const sinn3 = subset.reduce((s, x) => s + x._inn3, 0);
        const spb = subset.reduce((s, x) => s + x._pb, 0);
        const scs = subset.reduce((s, x) => s + x._cs, 0);
        const ssba = subset.reduce((s, x) => s + x._sba, 0);
        const spk = subset.reduce((s, x) => s + x._pk, 0);
        return {
          _rowClass: cls,
          season: label, _age: "", team: "", lg: "", _pos: "",
          _g: fmtInt(sg), _gs: sgs !== null ? fmtInt(sgs) : "", _inn3: thirdsToIpStr(sinn3), _innStr: thirdsToIpStr(sinn3),
          _pb: fmtInt(spb), _cs: fmtInt(scs), _sba: fmtInt(ssba),
          _csPct: ssba > 0 ? fmtRate(scs / ssba, 3) : "",
          _pk: fmtInt(spk), _cEra: null,
        };
      };

      const feFoot = [makeFeFootRow("career-row", `${uniqFeYrs} Yr${uniqFeYrs === 1 ? "" : "s"}`, feRows)];
      const feByTm = {};
      feRows.forEach(x => { const tk = String(x.fid !== undefined ? x.fid : (x.team || "")); if (!feByTm[tk]) feByTm[tk] = []; feByTm[tk].push(x); });
      const feTmKeys = Object.keys(feByTm);
      if (feTmKeys.length > 1) {
        feTmKeys.forEach(tk => {
          const tSub = feByTm[tk];
          const tLbl = getCanonicalAbbr(tk, tSub[0] && tSub[0].team);
          const tYrs = new Set(tSub.map(x => x.season)).size;
          feFoot.push(makeFeFootRow("tm-split-row", `${tLbl} (${tYrs} Yr${tYrs === 1 ? "" : "s"})`, tSub));
        });
      }

      sections += `<h2 class="section-title">Catching / Extended Fielding</h2>${buildSortableTable("pfe-" + slug, feCols, feRows, { footerRows: feFoot })}`;
    }

    // Merge awards from awards.json, player_awards.json, and player_profiles.json (case-insensitive dedup)
    const combinedAwards = earlyAwards.slice();
    const seenAw = new Map();
    combinedAwards.forEach(a => seenAw.set(_awKey(a), a));
    if (prof && Array.isArray(prof.awards)) {
      prof.awards.forEach(a => {
        if (!a || !a.award || !isMlAward(a)) return;
        const sNum = Number(a.season || a.year || 0);
        const lv = a.level || "ML";
        const key = _awKey({ season: sNum, award: a.award, level: lv });
        const incoming = {
          season: sNum,
          team: a.team || a.franchise || "",
          fid: a.fid || null,
          user: a.user || a.owner || "",
          level: lv,
          lg: a.lg || a.league || "",
          award: a.award,
        };
        if (seenAw.has(key)) {
          const ex = seenAw.get(key);
          if ((!ex.user || ex.user === "—") && incoming.user && incoming.user !== "—") ex.user = incoming.user;
          if (!ex.fid && incoming.fid) ex.fid = incoming.fid;
          if (!ex.team && incoming.team) ex.team = incoming.team;
          if (!ex.lg && incoming.lg) ex.lg = incoming.lg;
          return;
        }
        seenAw.set(key, incoming);
        combinedAwards.push(incoming);
      });
    }
    combinedAwards.sort((a, b) => Number(a.season) - Number(b.season));

    // Parse player_profiles.json card KV rows + contract history rows (handles live capitalized HBD keys)
    const pCard = parseProfileCard(prof);
    const kv = pCard.kv || {};
    const _earlyProj = findPlayerProjections(p, findPlayerRatings(p));
    const _projContractsRaw = (_earlyProj && Array.isArray(_earlyProj.contracts) && _earlyProj.contracts.length) ? _earlyProj.contracts : [];
    const _normProjContractRows = _projContractsRaw.map(c => ({
      season: c.Season !== undefined ? c.Season : c.season,
      team: c.Franchise || c.team || c.abbr || "",
      fid: c.fid || null,
      owner: c.Owner || c.owner || "",
      type: c.Type || c.type || "",
      amount: c.Amount || c.amount || c.salary || "",
      date: c.Date || c.date || "",
    }));
    const _allContractRows = (pCard && Array.isArray(pCard.contractRows) && pCard.contractRows.length)
      ? pCard.contractRows
      : _normProjContractRows;

    // Salaries / Contract History table
    let contractsHtml = "";
    const _knownIfaBonus = (_earlyProj && _earlyProj.ifa_signing_bonus && Number(_earlyProj.ifa_signing_bonus) > 0) ? Number(_earlyProj.ifa_signing_bonus) : 0;
    const _bonusAlreadyInRows = _knownIfaBonus > 0 && _allContractRows.some(c => {
      const tLow = String(c.type || "").toLowerCase();
      return (tLow.includes("ifa") || tLow.includes("bonus") || tLow.includes("sti"));
    });
    if (_allContractRows.length || (_knownIfaBonus > 0 && !_bonusAlreadyInRows)) {
      const fmtSal = (v) => {
        if (!hasVal(v)) return "—";
        if (typeof v === "string" && v.includes("$")) return esc(v);
        const n = Number(String(v).replace(/[^0-9.-]/g, ""));
        return !isNaN(n) ? `$${Math.round(n).toLocaleString()}` : esc(v);
      };
      const sortedContracts = _allContractRows.slice().sort((a, b) => Number(a.season || 0) - Number(b.season || 0));
      if (_knownIfaBonus > 0 && !_bonusAlreadyInRows) {
        sortedContracts.unshift({
          season: (_earlyProj && _earlyProj.ifa_signed_season) ? _earlyProj.ifa_signed_season : "",
          fid: (_earlyProj && _earlyProj.ifa_signed_fid) ? _earlyProj.ifa_signed_fid : "",
          team: "",
          owner: "",
          type: "IFA Signing Bonus",
          amount: _knownIfaBonus,
          date: "",
          _isIfaBonus: true,
        });
      }
      const cRows = sortedContracts.map(c => {
        const sLbl = hasVal(c.season) ? `S${c.season}` : "—";
        const rawTm = String(c.team || "").trim();
        const resCTm = resolveCanonicalTeamForSeason(c.fid, c.season, rawTm);
        const cFid = resCTm.fid || c.fid;
        const cName = resCTm.name || rawTm || "—";
        const cHref = cFid ? (hasVal(c.season) ? `#/teams/${cFid}/${c.season}` : `#/teams/${cFid}`) : "";
        const tmLbl = cHref ? `<a href="${cHref}">${esc(cName)}</a>` : esc(cName);
        const rawOwner = String(c.owner || "").trim();
        const hasOwn = Boolean(rawOwner && rawOwner !== "—" && rawOwner !== "-" && rawOwner.toUpperCase() !== "NONE");
        const resolvedOwner = hasOwn ? rawOwner : resolveOwnerForTeamSeason(cFid, c.season);
        const ownerLbl = resolvedOwner ? esc(resolvedOwner) : "—";
        const typeLbl = c.type ? esc(c.type) : "—";
        const dateLbl = c.date ? esc(c.date) : "—";
        return `<tr${c._isIfaBonus ? ` class="ifa-bonus-row"` : ""}><td class="center"><strong>${esc(sLbl)}</strong></td><td class="left">${tmLbl}</td><td class="left">${ownerLbl}</td><td class="center">${typeLbl}</td><td>${fmtSal(c.amount)}</td><td class="center">${dateLbl}</td></tr>`;
      }).join("");
      contractsHtml = `<h2 class="section-title">Salaries &amp; Contract History</h2>
        <div class="table-wrap"><table class="stats"><thead><tr><th class="center">Season</th><th class="left">Team</th><th class="left">Owner</th><th class="center">Type</th><th>Amount</th><th class="center">Date</th></tr></thead><tbody>${cRows}</tbody></table></div>`;
    }

    // Awards & Accomplishments section (supports full PlayerAwards.aspx schema: Franchise | User | Season | Level | League | Award)
    let honorsHtml = "";
    if (combinedAwards.length) {
      const counts = {};
      combinedAwards.forEach(a => {
        const lbl = a.award;
        counts[lbl] = (counts[lbl] || 0) + 1;
      });
      const summaryBadges = Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .map(([lbl, cnt]) => `<span style="display:inline-block;background:#f4f4f0;border:1px solid #c8c8b8;padding:2px 8px;margin:0 6px 6px 0;font-size:11.5px;font-weight:700;">${cnt}&times; ${esc(lbl)}</span>`)
        .join("");

      const _resolveAwardOwnerTeam = (userStr, sNum) => {
        const uLow = String(userStr || "").trim().toLowerCase();
        if (!uLow || uLow === "—" || uLow === "-") return null;
        const fh = STATE.history && STATE.history.franchises_history;
        const list = fh && fh.franchises ? (Array.isArray(fh.franchises) ? fh.franchises : Object.values(fh.franchises)) : [];
        for (const fo of list) {
          if (!fo || !fo.history_by_season) continue;
          const hbs = fo.history_by_season[String(sNum)] || fo.history_by_season[sNum];
          if (hbs && String(hbs.owner || "").trim().toLowerCase() === uLow) {
            return { fid: String(fo.fid), name: String(hbs.team_name || fo.current_name || fo.s67_name || "").trim() };
          }
        }
        return null;
      };
      const awRows = combinedAwards.map(a => {
        let resTm = resolveCanonicalTeamForSeason(a.fid, a.season, a.team);
        if (!resTm.fid || !resTm.name) {
          const byOw = _resolveAwardOwnerTeam(a.user, a.season);
          if (byOw && byOw.name) resTm = byOw;
        }
        if (!resTm.fid || !resTm.name) {
          const pRow = p.bat.concat(p.pit, p.fld).find(x => Number(x.season) === Number(a.season) && x.fid);
          if (pRow) resTm = resolveCanonicalTeamForSeason(pRow.fid, a.season, pRow.team);
        }
        const tmFid = resTm.fid || a.fid;
        const tmName = resTm.name || a.team || "—";
        const tmHref = tmFid ? (a.season ? `#/teams/${tmFid}/${a.season}` : `#/teams/${tmFid}`) : "";
        const tmLink = tmHref ? `<a href="${tmHref}">${esc(tmName)}</a>` : esc(tmName);
        const isMilestone = /No-Hitter|Perfect Game|World Series Ring/i.test(a.award);
        const awCell = isMilestone ? `<strong style="color:#8b0000;">${esc(a.award)}</strong>` : `<strong>${esc(a.award)}</strong>`;
        return `<tr>
          <td class="left">${tmLink}</td>
          <td class="left">${esc((() => { const u = String(a.user || "").trim(); return (u && u !== "—" && u !== "-" && u.toUpperCase() !== "NONE") ? u : (resolveOwnerForTeamSeason(tmFid, a.season) || "—"); })())}</td>
          <td class="center"><a href="#/seasons/${a.season}"><strong>S${a.season}</strong></a></td>
          <td class="center">${esc(a.level || "ML")}</td>
          <td class="center">${esc(a.lg || "—")}</td>
          <td class="left">${awCell}</td>
        </tr>`;
      }).join("");
      honorsHtml += `<h2 class="section-title">Awards &amp; Accomplishments (${combinedAwards.length})</h2>
        <div style="margin:4px 0 8px;">${summaryBadges}</div>
        <div class="table-wrap"><table class="stats"><thead><tr><th class="left">Franchise</th><th class="left">User</th><th class="center">Season</th><th class="center">Level</th><th class="center">League</th><th class="left">Award</th></tr></thead><tbody>${awRows}</tbody></table></div>`;
    }

    // World Series Appearances (when on a WS roster in a loaded season)
    const poMap = (STATE.index && STATE.index.playoff_results) || {};
    const wsSeen = new Set();
    const wsItems = [];
    p.bat.concat(p.pit).forEach(r => {
      if (!r.fid || !r.season) return;
      const lbl = poMap[`${r.fid}:${r.season}`] || "";
      if (/Won WS|Lost WS/i.test(lbl)) {
        const k = `${r.season}:${r.fid}`;
        if (!wsSeen.has(k)) {
          wsSeen.add(k);
          wsItems.push({ season: r.season, fid: r.fid, team: r.team, result: lbl });
        }
      }
    });
    if (wsItems.length) {
      wsItems.sort((a, b) => a.season - b.season);
      const wsTrs = wsItems.map(w => `<tr><td class="center"><a href="#/teams/${w.fid}/${w.season}"><strong>S${w.season}</strong></a></td><td class="left"><a href="#/teams/${w.fid}">${esc(w.team)}</a></td><td class="left">${esc(w.result)}</td></tr>`).join("");
      honorsHtml += `<h2 class="section-title">Postseason / World Series</h2>
        <div class="table-wrap"><table class="stats"><thead><tr><th class="center">Year</th><th class="left">Team</th><th class="left">Result</th></tr></thead><tbody>${wsTrs}</tbody></table></div>`;
    }

    if (!sections && honorsHtml) {
      sections = `<div class="empty-note" style="margin-bottom:12px;">Season-by-season stat lines are not yet loaded for ${esc(p.name)}.</div>`;
    }

    let pRatings = findPlayerRatings(p);
    const pProj = findPlayerProjections(p, pRatings);
    if (!pRatings && pProj && pProj.pred_ratings) {
      pRatings = {
        pid: p.pid || "",
        name: pProj.name || p.name,
        level: pProj.level || "",
        fid: pProj.fid || "",
        latest_pos: pProj.pos || "",
        current: { ratings: pProj.pred_ratings },
      };
    }
    const hasRatingsTab = Boolean(pRatings || pProj);
    const hasMlbStats = Boolean((p.bat && p.bat.length) || (p.pit && p.pit.length) || (p.fld && p.fld.length));
    if (isNewSlug) {
      STATE.playerViewSlug = slug;
      STATE.playerViewTab = (!hasMlbStats && hasRatingsTab) ? "ratings" : "stats";
    }
    const activePlayerTab = (hasRatingsTab && STATE.playerViewTab === "ratings") ? "ratings" : "stats";
    const ratingsHtml = hasRatingsTab ? buildPlayerRatingsSection(pRatings, pProj) : "";

    const playerTabBarHtml = hasRatingsTab ? `
      <div class="pill-nav player-view-tabs" style="margin:10px 0 12px;">
        <button type="button" class="pill-btn${activePlayerTab === "stats" ? " active" : ""}" data-player-view-tab="stats">Overview &amp; Stats</button>
        <button type="button" class="pill-btn${activePlayerTab === "ratings" ? " active" : ""}" data-player-view-tab="ratings">Ratings &amp; Projections</button>
      </div>` : "";
    let bsPlayerHtml = "";
    const pidValAll = p.pid || (pRatings && pRatings.pid) || null;
    bsPlayerHtml = hasMlbStats ? renderPlayerUniversalSplitsSection({
      name: p.name,
      slug,
      pid: pidValAll,
      bat: p.bat,
      pit: p.pit,
      fld: p.fld,
      getAgeForS,
      bsPlMap,
    }) : "";
    const pbpPhase1Html = hasMlbStats ? renderPlayerPhase1PbpSection(bsPlMap, pidValAll, p.name) : "";
    const pRatingsLatest = pRatings ? (getLatestSeasonRatingsObj(pRatings) || {}) : {};
    const pRatingsSnap = pRatings ? (getSnapshotCurrent(pRatings) || {}) : {};
    const pRatingsSnapR = unwrapRatingsDict(pRatingsSnap) || {};
    const pRatingsStatus = (pRatings && pRatings.status && typeof pRatings.status === "object") ? pRatings.status : {};
    const rAgeRaw = (pRatings && hasVal(pRatings.age)) ? pRatings.age
      : (hasVal(pRatingsLatest.age) ? pRatingsLatest.age
      : (hasVal(pRatingsSnap.age) ? pRatingsSnap.age
      : (hasVal(bio.age) ? bio.age
      : (hasVal(kv["age"]) ? kv["age"] : ""))));
    const rAgeIsEst = !hasVal(rAgeRaw) && pProj && hasVal(pProj.age);
    const rAge = hasVal(rAgeRaw) ? rAgeRaw : (pProj && hasVal(pProj.age) ? pProj.age : "");
    const fmtBT = (o) => {
      if (!o || typeof o !== "object") return "";
      if (o.bt) return String(o.bt).trim();
      if (o.b_t) return String(o.b_t).trim();
      if (o.bats || o.throws) return `${o.bats || "—"}/${o.throws || "—"}`;
      return "";
    };
    const rBt = fmtBT(pRatings) || fmtBT(pRatingsLatest) || fmtBT(pRatingsSnap) || fmtBT(pProj) || fmtBT(bio) || kv["b/t"] || "";
    const rHt = (pRatings && (pRatings.height || pRatings.ht))
      || (pRatingsLatest.ratings && (pRatingsLatest.ratings.HT || pRatingsLatest.ratings.ht))
      || pRatingsSnap.ht || pRatingsSnap.height || pRatingsSnapR.HT || bio.height || bio.ht || (pProj && pProj.ht) || "";
    const rWt = (pRatings && (pRatings.weight || pRatings.wt))
      || (pRatingsLatest.ratings && (pRatingsLatest.ratings.WT || pRatingsLatest.ratings.wt))
      || pRatingsSnap.wt || pRatingsSnap.weight || pRatingsSnapR.WT || bio.weight || bio.wt || (pProj && pProj.wt) || "";
    const rBorn = (pRatings && (pRatings.born || pRatings.birthplace))
      || pRatingsSnap.born || pRatingsSnap.birthplace || bio.born || bio.birthplace || (pProj && pProj.born) || kv["born"] || "";
    const rPitches = (pRatings && pRatings.pitches) ? (Array.isArray(pRatings.pitches) ? pRatings.pitches.join(", ") : pRatings.pitches)
      : (bio.pitches ? (Array.isArray(bio.pitches) ? bio.pitches.join(", ") : bio.pitches)
      : (bio.pitch_mix ? (Array.isArray(bio.pitch_mix) ? bio.pitch_mix.join(", ") : bio.pitch_mix)
      : ((pProj && Array.isArray(pProj.pitches) && pProj.pitches.length) ? pProj.pitches.join(", ") : "")));
    const rBtEff = rBt;
    const htWtParts = (kv["ht/wt"] || "").split("/");
    const rHtEff = rHt || (htWtParts[0] ? htWtParts[0].trim() : "");
    const rWtEff = rWt || (htWtParts[1] ? htWtParts[1].trim() : "");
    const rBornEff = rBorn;
    const rAgeEff = hasVal(rAge) ? rAge : "";
    const rPitchesEff = rPitches || kv["pitches"] || "";
    const _projSt = (pProj && pProj.status && typeof pProj.status === "object") ? pProj.status : {};
    const rSal = (pRatings && hasVal(pRatings.salary)) ? pRatings.salary
      : (hasVal(pRatingsStatus.salary) && pRatingsStatus.salary !== "-" ? pRatingsStatus.salary
      : (hasVal(pProj && pProj.salary) && String(pProj.salary) !== "-" ? pProj.salary
      : (hasVal(_projSt.salary) && String(_projSt.salary) !== "-" ? _projSt.salary
      : (kv["salary"] && kv["salary"] !== "-" ? kv["salary"] : ""))));
    const rMlYrs = (pRatings && hasVal(pRatings.ml_years)) ? pRatings.ml_years
      : (hasVal(pRatingsStatus.ml_years) ? pRatingsStatus.ml_years
      : (hasVal(pProj && pProj.ml_years) ? pProj.ml_years
      : (hasVal(_projSt.ml_years) ? _projSt.ml_years : (kv["ml years"] || ""))));
    const effContracts = (Array.isArray(contracts) && contracts.length) ? contracts
      : ((pRatings && (pRatings.contracts || pRatings.salaries || pRatings.salary_history))
      || _allContractRows || []);
    const effDraft = draft || (prof && prof.ifa) || (pRatings && (pRatings.draft || pRatings.ifa)) || (pProj && pProj.draft) || null;
    const effContractsNorm = (pCard && Array.isArray(pCard.contractRows) && pCard.contractRows.length) ? pCard.contractRows : effContracts;
    const latestContractObj = (Array.isArray(effContractsNorm) && effContractsNorm.length)
      ? effContractsNorm.slice().sort((a, b) => Number(a.season || a.Season || 0) - Number(b.season || b.Season || 0))[effContractsNorm.length - 1]
      : null;
    const _cS = latestContractObj ? (latestContractObj.season || latestContractObj.Season || "") : "";
    const _cAmt = latestContractObj ? (latestContractObj.amount || latestContractObj.Amount || latestContractObj.salary || latestContractObj.Salary || "") : "";
    const _cType = latestContractObj ? (latestContractObj.type || latestContractObj.Type || "") : "";
    const rContractSummary = (!rSal && latestContractObj && typeof latestContractObj === "object")
      ? [_cS ? `S${String(_cS).replace(/^S/i, "")}` : "", _cAmt, _cType ? `(${_cType})` : ""].filter(Boolean).join(" ")
      : "";
    const rProYrs = kv["pro years"] || (hasVal(_projSt.pro_years) ? _projSt.pro_years : "");
    const rStatus = kv["status"] || _projSt.status || "";
    const rYrsTeam = kv["years w/team"] || (hasVal(_projSt.years_with_team) ? _projSt.years_with_team : "");
    const rInj = kv["injury"] || _projSt.injury || "";
    const rOpt = kv["milb options"] || (hasVal(_projSt.milb_options) ? _projSt.milb_options : "");
    const r40 = kv["40-man roster"] || _projSt["40_man_roster"] || "";
    const rNtc = kv["no trade clause"] || _projSt.no_trade_clause || "";
    const statusParts = [];
    if (rStatus) statusParts.push(`<strong>Status:</strong> ${esc(rStatus)}`);
    if (hasVal(rProYrs)) statusParts.push(`<strong>Pro Yrs:</strong> ${esc(rProYrs)}`);
    if (hasVal(rYrsTeam)) statusParts.push(`<strong>Yrs w/Team:</strong> ${esc(rYrsTeam)}`);
    if (rInj && String(rInj).toLowerCase() !== "none") statusParts.push(`<strong>Injury:</strong> ${esc(rInj)}`);
    if (hasVal(rOpt)) statusParts.push(`<strong>Options:</strong> ${esc(rOpt)}`);
    if (r40) statusParts.push(`<strong>40-Man:</strong> ${esc(r40)}`);
    if (rNtc && rNtc !== "N") statusParts.push(`<strong>NTC:</strong> ${esc(rNtc)}`);
    const parseDraftInfo = (dr) => {
      const info = { season: "", round: "", pick: "", fid: "", franchise: "", school: "", bonus: "", dateSigned: "", contractType: "" };
      if (!dr || typeof dr !== "object") return info;
      if (Array.isArray(dr.rows)) {
        dr.rows.forEach(row => {
          if (!row || typeof row !== "object") return;
          const entries = Object.entries(row);
          const hasSeason = Object.prototype.hasOwnProperty.call(row, "Season:");
          const hasFr = Object.prototype.hasOwnProperty.call(row, "Franchise:");
          if (!hasSeason && !hasFr) return;
          const sLbl = String(row["Season:"] || "").trim().replace(/:+$/, "").toLowerCase();
          const fLbl = String(row["Franchise:"] || "").trim().replace(/:+$/, "").toLowerCase();
          const nonMeta = entries.filter(([k]) => !String(k).trim().endsWith(":"));
          // Identify numeric season key vs franchise name key
          for (const [k, v] of nonMeta) {
            const ks = String(k).trim();
            const vs = String(v !== undefined && v !== null ? v : "").trim();
            if (/^\d+$/.test(ks)) {
              if (!info.season) info.season = ks;
              if (sLbl === "round" && vs) info.round = vs;
              else if (sLbl === "pick" && vs) info.pick = vs;
              else if (sLbl === "school" && vs && vs !== "--") info.school = vs;
            } else if (ks && ks !== "-") {
              if (!info.franchise) info.franchise = ks;
              if (fLbl === "signing bonus" && vs && vs !== "-") info.bonus = vs;
              else if (fLbl === "date signed" && vs && vs !== "-") info.dateSigned = vs;
              else if (fLbl === "contract type" && vs && vs !== "-") info.contractType = vs;
            }
          }
        });
      } else {
        info.season = String(dr.season || dr.year || "").trim();
        info.round = String(dr.round || "").trim();
        info.pick = String(dr.pick || dr.overall || dr.pick_overall || "").trim();
        info.fid = (dr.fid !== undefined && dr.fid !== null && dr.fid !== "") ? String(dr.fid).trim() : "";
        info.franchise = String(dr.team || dr.team_code || dr.franchise || "").trim();
        info.school = String(dr.school || "").trim();
        info.bonus = String(dr.bonus || dr.signing_bonus || "").trim();
        info.dateSigned = String(dr.date_signed || "").trim();
        info.contractType = String(dr.contract_type || dr.type || "").trim();
      }
      return info;
    };
    const dInfo = parseDraftInfo(effDraft);
    const hasDraftPick = (dInfo.round && /^\d+$/.test(dInfo.round) && Number(dInfo.round) > 0) || (dInfo.pick && /^\d+$/.test(dInfo.pick) && Number(dInfo.pick) > 0);
    const hasBonus = Boolean(dInfo.bonus && dInfo.bonus !== "$0" && dInfo.bonus !== "0" && dInfo.bonus !== "-");
    const projIfaPool = Boolean(pProj && (pProj.ifa_status === "pool" || String(pProj.level || "").toUpperCase() === "IFA_POOL"));
    const projIfaSigned = Boolean(pProj && pProj.is_ifa && !projIfaPool);
    const projIfaBonus = (pProj && pProj.ifa_signing_bonus && Number(pProj.ifa_signing_bonus) > 0) ? fmtFaDemand(pProj.ifa_signing_bonus) : "";
    const isIfa = projIfaSigned || (!hasDraftPick && (hasBonus || /ifa|international/i.test(dInfo.contractType)));
    const effBonusStr = projIfaBonus || (hasBonus ? dInfo.bonus : "");
    let draftHeaderHtml = "";
    if (projIfaPool) {
      const intlB = getIntlBudgetFromState();
      const isP_pl = Boolean(pProj && pProj.role === "P");
      const band = computeIfaScoutingBand(intlB, isP_pl);
      draftHeaderHtml = `<p><strong>Acquisition:</strong> IFA Pool${pProj && pProj.fa_demand ? ` &middot; <strong>Ask:</strong> ${esc(fmtFaDemand(pProj.fa_demand))}` : ""} &middot; <span class="pm-band" title="${esc(band.note)}">Est. scouting range ${esc(band.label)} ${isP_pl ? "ERA+" : "OPS+"} at $${esc(intlB)}M INTL</span></p>`;
    } else if (hasDraftPick || isIfa) {
      const effSeason = dInfo.season || (pProj && pProj.ifa_signed_season ? String(pProj.ifa_signed_season) : "");
      const effFid = dInfo.fid || (pProj && pProj.ifa_signed_fid ? String(pProj.ifa_signed_fid) : "");
      const tmRes = (effFid || dInfo.franchise) ? resolveCanonicalTeamForSeason(effFid || null, Number(effSeason || 0), dInfo.franchise) : { fid: null, name: "" };
      const tmLabel = tmRes.name || dInfo.franchise || "";
      const tmHtml = tmLabel
        ? (tmRes.fid ? `<a href="#/teams/${tmRes.fid}${effSeason ? `/${effSeason}` : ""}">${esc(tmLabel)}</a>` : esc(tmLabel))
        : "";
      const sNumStr = effSeason ? `S${String(effSeason).replace(/^S/i, "")}` : "";
      if (hasDraftPick) {
        const rdPick = [
          dInfo.round ? `Round ${dInfo.round}` : "",
          dInfo.pick ? `(${formatOrdinal(Number(dInfo.pick))} overall)` : "",
        ].filter(Boolean).join(" ");
        const segs = [sNumStr, rdPick, tmHtml].filter(Boolean).join(", ");
        const extras = [
          dInfo.school ? esc(String(dInfo.school).replace(/\s*\(--\)\s*$/, "").trim()) : "",
          effBonusStr ? `Bonus: ${esc(effBonusStr)}` : "",
        ].filter(Boolean);
        draftHeaderHtml = `<p><strong>Draft:</strong> ${segs}${extras.length ? ` &middot; ${extras.join(" &middot; ")}` : ""}</p>`;
      } else {
        const segs = ["IFA", sNumStr, tmHtml].filter(Boolean).join(", ");
        const extras = [effBonusStr ? `Bonus: ${esc(effBonusStr)}` : ""].filter(Boolean);
        draftHeaderHtml = `<p><strong>Signed:</strong> ${segs}${extras.length ? ` &middot; ${extras.join(" &middot; ")}` : ""}</p>`;
      }
    }

    const hofEntry = findHofEntry(p, pProj, pRatings);
    const hofBadgeHtml = hofEntry
      ? ` <span class="status-badge badge-hof">Hall of Fame${hofEntry.hof_season ? ` (S${esc(hofEntry.hof_season)})` : ""}</span>`
      : "";
    let hofMetaHtml = "";
    if (hofEntry) {
      const hTeamRaw = String(hofEntry.team_alt || "").trim();
      const hAbbrMatch = hTeamRaw.match(/^([A-Z0-9]{2,4})\b/);
      const hAbbr = hAbbrMatch ? hAbbrMatch[1] : "";
      const hRes = hAbbr ? resolveCanonicalTeamForSeason(null, Number(hofEntry.hof_season || 0), hAbbr) : { fid: null, name: "" };
      const hTmLabel = hRes.name || hTeamRaw;
      const hTmHtml = hTmLabel
        ? (hRes.fid ? ` (<a href="#/teams/${esc(hRes.fid)}${hofEntry.hof_season ? `/${hofEntry.hof_season}` : ""}">${esc(hTmLabel)}</a>)` : ` (${esc(hTmLabel)})`)
        : "";
      hofMetaHtml = `<p><strong>Hall of Fame:</strong> Inducted${hofEntry.hof_season ? ` S${esc(hofEntry.hof_season)}` : ""}${hTmHtml}</p>`;
      if (hofEntry.awards_line) {
        hofMetaHtml += `<p><strong>Awards:</strong> ${esc(hofEntry.awards_line)}</p>`;
      }
    }

    return `
      <div id="meta">
        <div class="meta-main">
          <h1 class="page-title">${esc(p.name)}${hofBadgeHtml}${(pRatings && pRatings.level && String(pRatings.level).toUpperCase() !== "ML") ? ` ${levelBadgeHtml(pRatings.level)}` : ""}${projIfaPool ? ` <span class="status-badge badge-ifa-pool">IFA Pool</span>` : (projIfaSigned ? ` <span class="status-badge badge-ifa">IFA${pProj && pProj.ifa_signed_season ? ` (S${esc(pProj.ifa_signed_season)})` : ""}</span>` : "")}${(pProj && pProj.is_tryout_camper) ? ` <span class="status-badge badge-tc">Tryout Camper</span>` : ((pProj && pProj.ever_tryout_camper) ? ` <span class="status-badge badge-ever-tc">Tryout Camp Signee</span>` : "")}${(pProj && Array.isArray(pProj.ditr_seasons) && pProj.ditr_seasons.length) ? ` <span class="status-badge badge-ditr">Diamond in the Rough (${esc(pProj.ditr_seasons.map(x => `S${x}`).join(", "))})</span>` : ""}</h1>
          <p><strong>Position(s):</strong> ${esc(bio.position || kv["pos"] || posStr)}${rBtEff ? ` &nbsp;|&nbsp; <strong>B/T:</strong> ${esc(rBtEff)}` : ((bio.bats || bio.throws) ? ` &nbsp;|&nbsp; <strong>Bats:</strong> ${esc(bio.bats || "—")} &middot; <strong>Throws:</strong> ${esc(bio.throws || "—")}` : "")}${(rHtEff || rWtEff) ? ` &nbsp;|&nbsp; ${esc([rHtEff, rWtEff ? (String(rWtEff).toLowerCase().includes("lb") ? rWtEff : `${rWtEff} lb`) : ""].filter(Boolean).join(", "))}` : ""}</p>
          ${(rBornEff || hasVal(rAgeEff) || rSal || rContractSummary || hasVal(rMlYrs)) ? `<p>${[
            rBornEff ? `<strong>Born:</strong> ${esc(rBornEff)}` : "",
            hasVal(rAgeEff) ? `<strong>Age:</strong> ${rAgeIsEst ? `<span class="age-est" title="Estimated age from snapshot history">${esc(rAgeEff)}</span>` : esc(rAgeEff)}` : "",
            rSal ? `<strong>Salary:</strong> ${esc(String(rSal).startsWith("$") ? rSal : "$" + rSal)}` : (rContractSummary ? `<strong>Contract:</strong> ${esc(rContractSummary)}` : ""),
            hasVal(rMlYrs) ? `<strong>ML Years:</strong> ${esc(rMlYrs)}` : "",
          ].filter(Boolean).join(" &nbsp;|&nbsp; ")}</p>` : ""}
          <p><strong>Team(s):</strong> ${teamLinks || "—"} &nbsp;|&nbsp; <strong>Seasons:</strong> ${sList.length ? (sList.length > 1 ? `S${sList[0]}–S${sList[sList.length - 1]}` : `S${sList[0]}`) : "—"} (${sList.length} yr${sList.length === 1 ? "" : "s"})${combinedAwards.length ? ` &nbsp;|&nbsp; <strong>Awards:</strong> ${combinedAwards.length}` : ""}</p>
          ${statusParts.length ? `<p>${statusParts.join(" &nbsp;|&nbsp; ")}</p>` : ""}
          ${hofMetaHtml}
          ${draftHeaderHtml}
          ${(pProj && pProj.is_fa) ? `<p><strong>Free Agent:</strong> ${esc(pProj.fa_level === "TC" ? "Tryout Camp" : (pProj.fa_level || "FA"))}${pProj.fa_demand ? ` &nbsp;|&nbsp; <strong>Ask:</strong> ${esc(fmtFaDemand(pProj.fa_demand))}` : ""}${(pProj.prev_fid || pProj.prev_team) ? ` &nbsp;|&nbsp; <strong>Prev Team:</strong> ${pProj.prev_fid ? `<a href="#/teams/${esc(pProj.prev_fid)}">${esc(getCanonicalTeamName(pProj.prev_fid, pProj.prev_team || pProj.prev_fid))}</a>` : esc(pProj.prev_team)}` : ""}</p>` : ""}
          ${(pProj && pProj.ever_tryout_camper && !pProj.is_tryout_camper) ? `<p><strong>Origin:</strong> Signed from Tryout Camp</p>` : ""}
          ${rPitchesEff ? `<p><strong>Pitches:</strong> ${esc(rPitchesEff)}</p>` : ""}
        </div>
      </div>
      ${playerTabBarHtml}
      ${activePlayerTab === "ratings"
        ? ratingsHtml
        : `${(() => {
            if (hasMlbStats) return `${pullout}${honorsHtml}${contractsHtml}${sections}${bsPlayerHtml}${pbpPhase1Html}`;
            const isPitcherRole = Boolean((pProj && pProj.role === "P") || (p.pos && /(SP|RP|P|CL)/i.test(String(Array.isArray(p.pos) ? p.pos.join(" ") : p.pos))));
            const lvlRaw = (pProj && pProj.is_tryout_camper) ? "Tryout Camp" : ((pProj && pProj.is_fa) ? "FA" : ((pRatings && pRatings.level) || (pProj && pProj.level) || ""));
            const emptyMsg = lvlRaw ? `No MLB stats yet &mdash; currently at <strong>${esc(lvlRaw)}</strong>.` : "No MLB stats yet.";
            const emptyPullout = isPitcherRole
              ? `<div class="stats-pullout"><div class="sp-label">Career<br>Pitching</div><div class="sp-items">${[["WAR","—"],["W","0"],["L","0"],["ERA","—"],["G","0"],["GS","0"],["SV","0"],["IP","0.0"],["SO","0"],["WHIP","—"]].map(([l,v])=>`<div class="sp-cell"><div class="sp-k">${l}</div><div class="sp-v">${v}</div></div>`).join("")}</div></div>`
              : `<div class="stats-pullout"><div class="sp-label">Career<br>Batting</div><div class="sp-items">${[["WAR","—"],["G","0"],["AB","0"],["H","0"],["HR","0"],["BA","—"],["R","0"],["RBI","0"],["SB","0"],["OPS","—"]].map(([l,v])=>`<div class="sp-cell"><div class="sp-k">${l}</div><div class="sp-v">${v}</div></div>`).join("")}</div></div>`;
            const emptyContracts = contractsHtml || `<h2 class="section-title">Salaries &amp; Contract History</h2><div class="table-wrap"><table class="stats"><thead><tr><th class="center">Season</th><th class="left">Team</th><th class="left">Owner</th><th class="center">Type</th><th>Amount</th><th class="center">Date</th></tr></thead><tbody><tr><td colspan="6" class="center" style="color:#666;padding:8px;">No contract history recorded yet.</td></tr></tbody></table></div>`;
            const stdHeaders = isPitcherRole
              ? ["Season","Age","Team","Lg","WAR","W","L","W-L%","ERA","G","GS","GF","CG","SHO","SV","IP","H","R","ER","HR","BB","IBB","SO","HBP","BK","WP","BF","ERA+","FIP","WHIP"]
              : ["Season","Age","Team","Lg","WAR","G","PA","AB","R","H","2B","3B","HR","RBI","SB","CS","BB","SO","BA","OBP","SLG","OPS","OPS+","TB","HBP","SH","SF","IBB"];
            const stdTitle = isPitcherRole ? "Standard Pitching" : "Standard Batting";
            const emptyStd = `<h2 class="section-title">${stdTitle}</h2>${renderModeTabs(pMode)}<div class="table-wrap"><table class="stats"><thead><tr>${stdHeaders.map((h,i)=>`<th${i<4?' class="center"':""}>${h}</th>`).join("")}</tr></thead><tbody><tr><td colspan="${stdHeaders.length}" class="center" style="color:#666;padding:10px;">${emptyMsg}</td></tr></tbody></table></div>`;
            return `${emptyPullout}${honorsHtml}${emptyContracts}${emptyStd}${bsPlayerHtml}${pbpPhase1Html}`;
          })()}`
      }
    `;
  }

  async function renderSeasons() {
    await ensureAllSeasonsLoaded();
    const [poData, fhData, bsAll, awData] = await Promise.all([
      ensureHistoryLoaded("playoffs"),
      ensureHistoryLoaded("franchises_history"),
      ensureAllBoxscoresLoaded(),
      ensureHistoryLoaded("awards"),
    ]);
    const fhList = (fhData && Array.isArray(fhData.franchises)) ? fhData.franchises : [];
    const fhMap = {};
    fhList.forEach(rec => {
      if (rec && rec.fid !== undefined && rec.fid !== null) fhMap[String(rec.fid)] = rec;
    });
    const awBySeason = {};
    if (awData && Array.isArray(awData.seasons)) {
      awData.seasons.forEach(a => {
        if (a && a.season !== undefined) awBySeason[Number(a.season)] = a;
      });
    }
    const brAll = (poData && poData.brackets && typeof poData.brackets === "object") ? poData.brackets : {};
    const wsHistMap = {};
    if (poData && Array.isArray(poData.world_series_history_s1_s67)) {
      poData.world_series_history_s1_s67.forEach(w => {
        if (w && w.season !== undefined) wsHistMap[Number(w.season)] = w;
      });
    }
    const resolveSeasonTeam = (fid, sn, fallback) => {
      const fo = fid ? fhMap[String(fid)] : null;
      const hr = fo && fo.history_by_season && (fo.history_by_season[String(sn)] || fo.history_by_season[sn]);
      const name = (hr && hr.team_name) || (fid ? getCanonicalTeamName(fid, fallback || "") : (fallback || ""));
      return { name, fid: fid || null };
    };
    const getWsForSeason = (sn) => {
      const br = brAll[String(sn)];
      if (br && br.world_series) {
        const ws = br.world_series;
        return {
          champ: resolveSeasonTeam(ws.winner_fid, sn, ws.winner || ""),
          runner: (ws.loser_fid || ws.loser) ? resolveSeasonTeam(ws.loser_fid, sn, ws.loser || "") : null,
          score: ws.series_score || "",
        };
      }
      const w = wsHistMap[sn];
      if (w) {
        const ch = w.champion || w.ws_champion || w;
        const ru = w.runner_up || w.ws_runner_up || null;
        const ruFid = (ru && ru.fid) || w.loser_fid || null;
        const ruName = (ru && ru.name) || w.loser || "";
        return {
          champ: resolveSeasonTeam(ch.fid || w.winner_fid, sn, ch.name || w.winner || ""),
          runner: (ruFid || ruName) ? resolveSeasonTeam(ruFid, sn, ruName) : null,
          score: w.series_score || "",
        };
      }
      return null;
    };
    const getBestRecordAndGames = (sn) => {
      let best = null;
      let totGames = 0;
      let totRS = 0;
      let hasRS = false;
      fhList.forEach(fo => {
        if (!fo || !fo.history_by_season) return;
        const hr = fo.history_by_season[String(sn)] || fo.history_by_season[sn];
        if (!hr) return;
        const w = Number(hr.w ?? hr.wins ?? 0);
        const l = Number(hr.l ?? hr.losses ?? 0);
        const g = w + l;
        if (g <= 0) return;
        totGames += g;
        const rs = hr.rs ?? hr.runs_scored;
        if (rs !== undefined && rs !== null && rs !== "" && !isNaN(Number(rs))) {
          totRS += Number(rs);
          hasRS = true;
        }
        const pct = w / g;
        if (!best || pct > best.pct || (Math.abs(pct - best.pct) < 1e-9 && w > best.w)) {
          const fid = String(fo.fid);
          const abbr = hr.abbr || hr.team_abbr || getCanonicalAbbr(fid, fo.current_abbr || fid);
          best = { fid, abbr, name: hr.team_name || getCanonicalTeamName(fid, abbr), w, l, pct };
        }
      });
      return { best, totGames, totRS: hasRS ? totRS : null };
    };
    const fmtAwPlayer = (entry) => {
      if (!entry || !entry.player) return "—";
      return `<a href="#/players/${esc(slugify(entry.player))}">${esc(entry.player)}</a>`;
    };

    const list = getLoadedSeasonsDesc();
    const univSeasons = list.filter(s => {
      const sd = STATE.seasonsCache[s] || {};
      return sd.dh_mode ? sd.dh_mode === "universal" : s >= 68;
    });
    const firstUniv = univSeasons.length ? Math.min(...univSeasons) : null;
    const prevUniv = firstUniv !== null ? firstUniv - 1 : null;

    const rows = list.map(s => {
      const sd = STATE.seasonsCache[s] || {};
      const bsLgt = (bsAll && bsAll[s] && bsAll[s].players) ? bsGetLeagueTotals(bsAll[s].players) : null;
      const lgt = bsLgt || getLeagueTotals(sd.batting || [], sd.pitching || []);
      const isUniv = sd.dh_mode ? sd.dh_mode === "universal" : s >= 68;
      const ws = getWsForSeason(s);
      const recInfo = getBestRecordAndGames(s);
      const aw = awBySeason[s] || null;
      const runsTotal = (recInfo.totRS !== null && recInfo.totRS > 0) ? recInfo.totRS : (lgt.r || 0);
      const rpg = (recInfo.totGames > 0 && runsTotal > 0) ? (runsTotal / recInfo.totGames) : null;
      return {
        season: s,
        isUniv,
        champ: ws && ws.champ ? ws.champ.name : "",
        champFid: ws && ws.champ ? ws.champ.fid : null,
        score: ws ? ws.score : "",
        runner: ws && ws.runner ? ws.runner.name : "",
        runnerFid: ws && ws.runner ? ws.runner.fid : null,
        best: recInfo.best,
        alMvp: aw && aw.mvp ? aw.mvp.AL : null,
        nlMvp: aw && aw.mvp ? aw.mvp.NL : null,
        alCy: aw && aw.cy_young ? aw.cy_young.AL : null,
        nlCy: aw && aw.cy_young ? aw.cy_young.NL : null,
        rpg,
        ba: lgt.ba, obp: lgt.obp, slg: lgt.slg, ops: lgt.ops,
        hr: lgt.hr, era: lgt.era, whip: lgt.whip,
      };
    });

    const cols = [
      { key: "season", label: "Year", align: "center", render: r => `<a href="#/seasons/${r.season}"><strong>Season ${r.season}</strong></a>${r.isUniv ? `<sup class="dh-sup">*</sup>` : ""}` },
      { key: "champ", label: "Champion", align: "left", render: r => r.champ ? (r.champFid ? `<a href="#/teams/${r.champFid}/${r.season}">${esc(r.champ)}</a>` : esc(r.champ)) : "—" },
      { key: "score", label: "Series", align: "center", render: r => r.score ? `<a href="#/playoffs/season/${r.season}">${esc(r.score)}</a>` : "—" },
      { key: "runner", label: "Runner-Up", align: "left", render: r => r.runner ? (r.runnerFid ? `<a href="#/teams/${r.runnerFid}/${r.season}">${esc(r.runner)}</a>` : esc(r.runner)) : "—" },
      { key: "best", label: "Best Record", align: "center", render: r => r.best ? `<a href="#/teams/${esc(r.best.fid)}/${r.season}" title="${esc(r.best.name)}">${esc(r.best.abbr)}</a> ${r.best.w}-${r.best.l}` : "—" },
      { key: "alMvp", label: "AL MVP", align: "left", render: r => fmtAwPlayer(r.alMvp) },
      { key: "nlMvp", label: "NL MVP", align: "left", render: r => fmtAwPlayer(r.nlMvp) },
      { key: "alCy", label: "AL Cy", align: "left", render: r => fmtAwPlayer(r.alCy) },
      { key: "nlCy", label: "NL Cy", align: "left", render: r => fmtAwPlayer(r.nlCy) },
      { key: "rpg", label: "R/G", render: r => r.rpg !== null ? fmtDec(r.rpg, 2) : "—" },
      { key: "ba", label: "BA", render: r => fmtRate(r.ba, 3) },
      { key: "obp", label: "OBP", render: r => fmtRate(r.obp, 3) },
      { key: "slg", label: "SLG", render: r => fmtRate(r.slg, 3) },
      { key: "ops", label: "OPS", render: r => fmtRate(r.ops, 3) },
      { key: "hr", label: "HR", render: r => fmtInt(r.hr) },
      { key: "era", label: "ERA", render: r => fmtDec(r.era, 2) },
      { key: "whip", label: "WHIP", render: r => fmtDec(r.whip, 2) },
    ];

    const tableRowsHtml = rows.map(r => {
      const sepCls = (prevUniv !== null && r.season === prevUniv) ? ` class="season-sep"` : "";
      const tds = cols.map(c => {
        const cls = c.align === "left" ? ` class="left"` : (c.align === "center" ? ` class="center"` : "");
        return `<td${cls}>${c.render(r)}</td>`;
      }).join("");
      return `<tr${sepCls}>${tds}</tr>`;
    }).join("");
    const theadHtml = cols.map(c => {
      const cls = c.align === "left" ? ` class="left"` : (c.align === "center" ? ` class="center"` : "");
      return `<th${cls}>${esc(c.label)}</th>`;
    }).join("");

    const dhNote = firstUniv !== null
      ? `<p class="dh-legend"><sup class="dh-sup">*</sup> Universal DH (S${firstUniv}+)</p>`
      : "";

    return `
      <h1 class="page-title">Satchel Paige Seasons</h1>
      ${dhNote}
      <div class="table-wrap">
        <table class="stats" id="tbl-seasons" style="white-space:nowrap;">
          <thead><tr>${theadHtml}</tr></thead>
          <tbody>${tableRowsHtml}</tbody>
        </table>
      </div>
      ${await renderAlmanacSection()}
    `;
  }

  async function renderAlmanacSection() {
    const alm = await ensureHistoryLoaded("almanac");
    if (!alm || !Array.isArray(alm.seasons)) return "";
    const ef = STATE.dhEraFilter || "ALL";
    const list = alm.seasons.slice().reverse().filter(r => {
      const isUniv = String(r.dh_era || "").toLowerCase().includes("universal");
      if (ef === "UNIVERSAL") return isUniv;
      if (ef === "SPLIT") return !isUniv;
      return true;
    });
    const rows = list.map(r => {
      const ch = r.ws_champion || {}, ru = r.ws_runner_up || {};
      const aw = r.awards || {};
      const mk = (o, showTm) => o && o.player ? { name: o.player, slug: slugify(o.player), team: showTm ? (o.team || "") : "" } : null;
      return {
        season: r.season,
        dh_era: String(r.dh_era || "").includes("Universal") ? "AL/NL · Universal DH" : "AL/NL · Split DH",
        champ: ch.name || "—", champ_fid: ch.fid,
        ru: ru.name || "—", ru_fid: ru.fid,
        mvpAl: mk(aw.mvp && aw.mvp.AL, true),
        mvpNl: mk(aw.mvp && aw.mvp.NL, true),
        cyAl: mk(aw.cy_young && aw.cy_young.AL, false),
        cyNl: mk(aw.cy_young && aw.cy_young.NL, false),
      };
    });
    const rP = (o) => o ? `<a href="#/players/${esc(o.slug)}">${esc(o.name)}</a>${o.team ? ` <span style="color:#666;font-size:10.5px;">(${esc(o.team)})</span>` : ""}` : "—";
    const cols = [
      { key: "season", label: "Year", align: "center", render: r => `<strong>${r.season}</strong>` },
      { key: "champ", label: "WS Champion", align: "left", render: r => r.champ_fid ? `<a href="#/teams/${r.champ_fid}"><strong>${esc(r.champ)}</strong></a>` : esc(r.champ) },
      { key: "ru", label: "Runner-Up", align: "left", render: r => r.ru_fid ? `<a href="#/teams/${r.ru_fid}">${esc(r.ru)}</a>` : esc(r.ru) },
      { key: "mvpAl", label: "AL MVP", align: "left", sortVal: r => r.mvpAl ? r.mvpAl.name : "", render: r => rP(r.mvpAl) },
      { key: "mvpNl", label: "NL MVP", align: "left", sortVal: r => r.mvpNl ? r.mvpNl.name : "", render: r => rP(r.mvpNl) },
      { key: "cyAl", label: "AL Cy Young", align: "left", sortVal: r => r.cyAl ? r.cyAl.name : "", render: r => rP(r.cyAl) },
      { key: "cyNl", label: "NL Cy Young", align: "left", sortVal: r => r.cyNl ? r.cyNl.name : "", render: r => rP(r.cyNl) },
      { key: "dh_era", label: "DH Rule", align: "center" },
    ];
    return `
      <h2 class="section-title">World Series &amp; Award Winners (S1–S67 Almanac)</h2>
      <div class="pill-nav">
        ${[["ALL", "All Seasons (67)"], ["UNIVERSAL", "Universal DH (S67+)"], ["SPLIT", "Split AL/NL (S1–S66)"]].map(([k, lbl]) =>
          `<button type="button" class="pill-btn${ef === k ? " active" : ""}" data-dh-filter="${k}">${lbl}</button>`
        ).join("")}
      </div>
      ${buildSortableTable("tbl-almanac", cols, rows)}
    `;
  }

  async function renderPlayoffs(subArg, subVal) {
    const po = await ensureHistoryLoaded("playoffs");
    const poIdx = await ensurePlayoffsIndexLoaded();
    const fhData = await ensureHistoryLoaded("franchises_history");
    const fhMap = {};
    if (fhData && Array.isArray(fhData.franchises)) {
      fhData.franchises.forEach(rec => {
        if (rec && rec.fid !== undefined && rec.fid !== null) fhMap[String(rec.fid)] = rec;
      });
    } else if (fhData && fhData.franchises && typeof fhData.franchises === "object") {
      Object.assign(fhMap, fhData.franchises);
    }

    const getTeamHist = (fid, seasonNum) => {
      const fObj = fhMap[String(fid)];
      return fObj && fObj.history_by_season
        ? (fObj.history_by_season[String(seasonNum)] || fObj.history_by_season[seasonNum] || null)
        : null;
    };

    const getTeamWL = (fid, seasonNum) => {
      const h = getTeamHist(fid, seasonNum);
      if (h && h.w !== undefined && h.l !== undefined && h.w !== null && h.l !== null) {
        return `${h.w}-${h.l}`;
      }
      return "";
    };

    const getTeamLg = (fid, seasonNum, fallback) => {
      if (fallback) return fallback;
      const fObj = fhMap[String(fid)];
      if (fObj && (fObj.lg === "AL" || fObj.lg === "NL")) return fObj.lg;
      const h = getTeamHist(fid, seasonNum);
      if (h) {
        const s = String(h.lg || h.league || h.div || h.division || "").toUpperCase();
        if (s.includes("NL")) return "NL";
        if (s.includes("AL")) return "AL";
      }
      return "";
    };

    const getSeasonTeamName = (fid, seasonNum, fallback) => {
      const h = getTeamHist(fid, seasonNum);
      if (h && h.team_name) return h.team_name;
      return fid ? getCanonicalTeamName(fid, fallback || "") : (fallback || "—");
    };

    if (subArg === "season" && subVal) {
      const yr = Number(subVal);
      const poSData = await ensurePlayoffSeasonLoaded(yr);
      if (!poSData || !poSData.teams) {
        return `<h1 class="page-title">Season ${yr} Postseason</h1><p><a href="#/playoffs">&larr; Back to Postseason History</a></p><div class="empty-note">No postseason stat file found for Season ${yr}.</div>`;
      }
      const teams = Object.values(poSData.teams).sort((a, b) => (b.playoff_rounds || []).length - (a.playoff_rounds || []).length);
      const teamSections = teams.map(t => {
        const d = extractPlayoffTeamTables(poSData, t.fid);
        if (!d) return "";
        const roundStr = d.rounds.length ? ` — ${d.rounds.map(x => x.toUpperCase()).join(", ")}` : "";
        return `<h2 class="section-title"><a href="#/teams/${t.fid}/${yr}">${esc(getSeasonTeamName(t.fid, yr, d.team_name))}</a> (${esc(d.abbr)}, ${esc(d.lg)})${esc(roundStr)}</h2>
          <h3 style="margin:6px 0 4px;font-size:13px;">Batting</h3>${renderPoBattingTable(d.batting, false)}
          <h3 style="margin:10px 0 4px;font-size:13px;">Pitching</h3>${renderPoPitchingTable(d.pitching, false)}`;
      }).join("");
      return `<h1 class="page-title">Season ${yr} Postseason Team Stats</h1>
        <p style="margin-bottom:12px;"><a href="#/playoffs">&larr; Back to World Series and Satchel Paige Playoffs</a></p>
        ${teamSections}`;
    }

    const fmtTeamRef = (name, fid, season, wlOverride, lgOverride, isWc) => {
      const displayName = getSeasonTeamName(fid, season, name);
      const wl = wlOverride || (fid ? getTeamWL(fid, season) : "");
      const lg = getTeamLg(fid, season, lgOverride || "");
      const paren = [wl, lg].filter(Boolean).join(", ");
      const wcStar = isWc ? "*" : "";
      const txt = `${displayName}${wcStar}${paren ? ` (${paren})` : ""}`;
      return fid ? `<a href="#/teams/${fid}/${season}">${esc(txt)}</a>` : esc(txt);
    };

    const getWcSetForSeason = (seasonNum) => {
      const wcSet = new Set();
      const sKey = String(seasonNum);
      if (poIdx && poIdx.seasons && poIdx.seasons[sKey] && Array.isArray(poIdx.seasons[sKey].teams)) {
        poIdx.seasons[sKey].teams.forEach(t => {
          if (Array.isArray(t.playoff_rounds) && t.playoff_rounds.includes("wc")) wcSet.add(String(t.fid));
        });
      }
      Object.keys(fhMap).forEach(fk => {
        const h = getTeamHist(fk, seasonNum);
        if (h && h.wc === true) wcSet.add(fk);
      });
      return wcSet;
    };

    const rowsHtml = [];
    let prevSeason = null;
    const addSeriesRow = (season, label, score, winnerHtml, loserHtml) => {
      const sepClass = (prevSeason !== null && prevSeason !== season) ? ` class="season-sep"` : "";
      prevSeason = season;
      const sLink = `<a href="#/playoffs/season/${season}">${esc(label)}</a>`;
      rowsHtml.push(`<tr${sepClass}>
        <td class="po-series-col">${sLink}</td>
        <td class="po-score-col">${esc(score || "—")}</td>
        <td class="po-matchup-col"><strong>${winnerHtml}</strong> vs. ${loserHtml}</td>
      </tr>`);
    };

    const bracketsObj = (po && po.brackets && typeof po.brackets === "object") ? po.brackets : {};
    const wsHistList = (po && Array.isArray(po.world_series_history_s1_s67)) ? po.world_series_history_s1_s67 : [];
    const wsBySeason = {};
    wsHistList.forEach(r => {
      if (r && r.season !== undefined) wsBySeason[Number(r.season)] = r;
    });

    const seasonSet = new Set();
    Object.keys(bracketsObj).forEach(k => { const n = Number(k); if (!isNaN(n) && n > 0) seasonSet.add(n); });
    Object.keys(wsBySeason).forEach(k => { const n = Number(k); if (!isNaN(n) && n > 0) seasonSet.add(n); });
    if (po && po.season_67_ml_bracket) seasonSet.add(67);
    const seasonsDesc = Array.from(seasonSet).sort((a, b) => b - a);

    seasonsDesc.forEach(s => {
      // Prefer brackets[String(s)] over the old manual season_67_ml_bracket
      const br = bracketsObj[String(s)] || (s === 67 && po && po.season_67_ml_bracket ? po.season_67_ml_bracket : null);
      if (br && (br.world_series || br.AL || br.NL)) {
        const wcSet = getWcSetForSeason(s);
        const al = br.AL || {};
        const nl = br.NL || {};
        const addBrMatch = (label, m, fallbackLg) => {
          if (!m) return;
          const wLg = m.winner_lg || fallbackLg || "";
          const lLg = m.loser_lg || fallbackLg || "";
          const wHtml = fmtTeamRef(m.winner, m.winner_fid, s, m.winner_wl, wLg, wcSet.has(String(m.winner_fid)));
          const lHtml = fmtTeamRef(m.loser, m.loser_fid, s, m.loser_wl, lLg, wcSet.has(String(m.loser_fid)));
          addSeriesRow(s, label, m.series_score, wHtml, lHtml);
        };
        if (br.world_series) addBrMatch(`S${s} World Series`, br.world_series, "");
        if (al.alcs) addBrMatch(`S${s} ALCS`, al.alcs, "AL");
        if (nl.nlcs) addBrMatch(`S${s} NLCS`, nl.nlcs, "NL");
        (al.alds || []).forEach((m, i) => addBrMatch(`S${s} ALDS${i + 1}`, m, "AL"));
        (nl.nlds || []).forEach((m, i) => addBrMatch(`S${s} NLDS${i + 1}`, m, "NL"));
        (al.play_in || []).forEach((m, i) => addBrMatch(`S${s} ALWC${i + 1}`, m, "AL"));
        (nl.play_in || []).forEach((m, i) => addBrMatch(`S${s} NLWC${i + 1}`, m, "NL"));
      } else if (wsBySeason[s]) {
        const r = wsBySeason[s];
        const wcSet = getWcSetForSeason(s);
        const ch = r.champion || r.ws_champion || r;
        const ru = r.runner_up || r.ws_runner_up || r;
        const wFid = ch.fid || r.winner_fid;
        const lFid = ru.fid || r.loser_fid;
        const wHtml = fmtTeamRef(ch.name || r.winner, wFid, s, r.winner_wl, ch.lg || r.winner_lg, wcSet.has(String(wFid)));
        const lHtml = fmtTeamRef(ru.name || r.loser, lFid, s, r.loser_wl, ru.lg || r.loser_lg, wcSet.has(String(lFid)));
        addSeriesRow(s, `S${s} World Series`, r.series_score || "—", wHtml, lHtml);
      }
    });

    const latestPoYr = (poIdx && Array.isArray(poIdx.available_seasons) && poIdx.available_seasons.length)
      ? Math.max(...poIdx.available_seasons.map(Number))
      : (seasonsDesc[0] || 67);

    return `
      <h1 class="page-title">World Series and Satchel Paige Playoffs</h1>
      <div class="po-leader-links">
        <p><a href="#/playoffs/season/${latestPoYr}">Season ${latestPoYr} Postseason</a> Batting and Pitching Stats</p>
      </div>
      <h2 class="section-title">Postseason Series</h2>
      <div class="table-wrap" style="border:none;background:transparent;">
        <table class="bref-postseason-table">
          <thead>
            <tr><th>Series</th><th style="text-align:center;">Score</th><th>Matchup</th></tr>
          </thead>
          <tbody>
            ${rowsHtml.join("") || `<tr><td colspan="3">No postseason series data loaded.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  async function ensureHofLoaded() {
    if (STATE.hofLoaded) return STATE.hofData;
    if (STATE.hofPromise) return STATE.hofPromise;
    STATE.hofPromise = (async () => {
      try {
        const resp = await fetch("data/history/hall_of_fame.json");
        if (!resp.ok) { STATE.hofData = null; return null; }
        const raw = await resp.json();
        if (!raw || typeof raw !== "object") { STATE.hofData = null; return null; }
        const byPid = {};
        const bySlug = {};
        const list = Array.isArray(raw.inductees)
          ? raw.inductees
          : (raw.by_pid && typeof raw.by_pid === "object" ? Object.values(raw.by_pid) : []);
        if (raw.by_pid && typeof raw.by_pid === "object") {
          Object.entries(raw.by_pid).forEach(([k, v]) => {
            if (!v || typeof v !== "object") return;
            const pid = String(v.pid || k).trim();
            if (pid) byPid[pid] = v;
            const nm = String(v.name || "").trim();
            if (nm) bySlug[slugify(nm)] = v;
          });
        }
        list.forEach(v => {
          if (!v || typeof v !== "object") return;
          const pid = String(v.pid || "").trim();
          if (pid && !byPid[pid]) byPid[pid] = v;
          const nm = String(v.name || "").trim();
          if (nm && !bySlug[slugify(nm)]) bySlug[slugify(nm)] = v;
        });
        STATE.hofData = { count: raw.count || list.length, byPid, bySlug, inductees: list };
      } catch (_) {
        STATE.hofData = null;
      } finally {
        STATE.hofLoaded = true;
        STATE.hofPromise = null;
      }
      return STATE.hofData;
    })();
    return STATE.hofPromise;
  }

  function findHofEntry(p, pProj, pRatings) {
    const hd = STATE.hofData;
    if (!hd) return null;
    const pids = [p && p.pid, pProj && pProj.pid, pRatings && pRatings.pid].map(x => String(x || "").trim()).filter(Boolean);
    for (const pid of pids) {
      if (hd.byPid && hd.byPid[pid]) return hd.byPid[pid];
    }
    const nm = (p && p.name) || (pProj && pProj.name) || (pRatings && pRatings.name) || "";
    if (nm) {
      const sl = slugify(nm);
      if (hd.bySlug && hd.bySlug[sl]) return hd.bySlug[sl];
    }
    return null;
  }

  function fmtHofStatsLine(stats) {
    if (!stats || typeof stats !== "object") return "—";
    const s = {};
    Object.entries(stats).forEach(([k, v]) => { s[String(k).toUpperCase()] = v; });
    if (s.ERA !== undefined || s.IP !== undefined || s.SO !== undefined) {
      const wl = (s.W !== undefined && s.L !== undefined) ? `${s.W}-${s.L}` : "";
      return [
        s.ERA !== undefined ? `${s.ERA} ERA` : "",
        wl,
        s.SO !== undefined ? `${s.SO} SO` : "",
        s.SV !== undefined && Number(String(s.SV).replace(/,/g, "")) >= 50 ? `${s.SV} SV` : "",
        s.IP !== undefined ? `${s.IP} IP` : "",
      ].filter(Boolean).join(", ") || "—";
    }
    return [
      s.AVG !== undefined ? `${s.AVG} AVG` : "",
      s.H !== undefined ? `${s.H} H` : "",
      s.HR !== undefined ? `${s.HR} HR` : "",
      s.RBI !== undefined ? `${s.RBI} RBI` : "",
      s.SB !== undefined && Number(String(s.SB).replace(/,/g, "")) >= 100 ? `${s.SB} SB` : "",
    ].filter(Boolean).join(", ") || "—";
  }

  async function renderAwards() {
    const [aw, fhData, paData, poData, hofData] = await Promise.all([
      ensureHistoryLoaded("awards"),
      ensureHistoryLoaded("franchises_history"),
      ensureHistoryLoaded("player_awards"),
      ensureHistoryLoaded("playoffs"),
      ensureHofLoaded(),
    ]);
    if (!aw || !Array.isArray(aw.seasons)) return `<div class="empty-note">Awards data is not loaded.</div>`;

    const activeTab = STATE.awardsTab || "major";
    const tabBarHtml = `<div class="pill-nav" style="margin:6px 0 10px;">
      ${[["major", "Major Awards"], ["seasonal", "GG / SS / All-Stars"], ["leaders", "Leaderboards"], ["titles", "Triple Crown &amp; Titles"], ["hof", "Hall of Fame"]].map(([k, lbl]) =>
        `<button type="button" class="pill-btn${activeTab === k ? " active" : ""}" data-awards-tab="${k}">${lbl}</button>`
      ).join("")}
    </div>`;

    // Build season-aware franchise lookup (full names, never truncated stubs)
    const abbrToFid = {};
    const fidToAbbr = {};
    const fidToDefaultName = {};
    const fidSeasonName = {}; // fid -> { season: team_name }
    const nameToFid = {};
    const nickToFids = {};    // nickname / trailing phrase -> [fid, ...]
    const registerName = (nm, fid) => {
      const s = String(nm || "").trim();
      if (!s) return;
      const low = s.toLowerCase();
      nameToFid[low] = fid;
      const words = s.split(/\s+/);
      // Register trailing 1-, 2-, and 3-word suffixes for nickname matching (e.g. "Kings", "Wiley Coyotes", "Migrant Caravan")
      for (let k = 1; k <= Math.min(3, words.length - 1); k++) {
        const suf = words.slice(words.length - k).join(" ").toLowerCase();
        if (suf.length >= 2) {
          if (!nickToFids[suf]) nickToFids[suf] = new Set();
          nickToFids[suf].add(fid);
        }
      }
    };
    const fhList = (fhData && Array.isArray(fhData.franchises)) ? fhData.franchises : [];
    fhList.forEach(rec => {
      if (!rec || rec.fid === undefined) return;
      const fid = String(rec.fid);
      const ab = getCanonicalAbbr(fid, rec.current_abbr || "");
      fidToAbbr[fid] = ab;
      if (ab) abbrToFid[ab.toUpperCase()] = fid;
      if (rec.current_abbr) abbrToFid[String(rec.current_abbr).toUpperCase()] = fid;
      const defName = String(rec.current_name || rec.s67_name || getCanonicalTeamName(fid, "") || "").trim();
      if (defName) fidToDefaultName[fid] = defName;
      registerName(rec.current_name, fid);
      registerName(rec.s67_name, fid);
      if (rec.history_by_season && typeof rec.history_by_season === "object") {
        fidSeasonName[fid] = {};
        Object.entries(rec.history_by_season).forEach(([sk, sv]) => {
          const tn = sv && sv.team_name ? String(sv.team_name).trim() : "";
          if (tn) {
            fidSeasonName[fid][Number(sk)] = tn;
            registerName(tn, fid);
          }
        });
      }
    });
    const getSeasonTeamName = (fid, season) => {
      const f = fid ? String(fid) : "";
      const sn = Number(season || 0);
      if (f && sn && STATE.seasonsCache && STATE.seasonsCache[sn] && STATE.seasonsCache[sn].teams) {
        const ts = STATE.seasonsCache[sn].teams;
        const trec = Array.isArray(ts) ? ts.find(x => x && String(x.fid) === f) : ts[f];
        if (trec && trec.name) return String(trec.name).trim();
      }
      if (f && sn && fidSeasonName[f] && fidSeasonName[f][sn]) return fidSeasonName[f][sn];
      if (f && fidToDefaultName[f]) return fidToDefaultName[f];
      if (f) return getCanonicalTeamName(f, "");
      return "";
    };
    const resolveAwTeam = (entry, season) => {
      if (!entry) return { abbr: "", full: "", fid: null };
      const raw = String(entry.team || entry.franchise || "").trim();
      const sn = Number(season || entry.season || 0);
      let fid = entry.fid ? String(entry.fid) : null;
      let abbr = "";
      // Strip leading code prefix if present (e.g. "KC Kansas City" or "KC")
      const mLead = raw.match(/^([A-Z0-9]{2,4})(?:\s+(.*))?$/);
      if (mLead) {
        const code = mLead[1].toUpperCase();
        if (abbrToFid[code]) {
          abbr = code;
          if (!fid) fid = abbrToFid[code];
        }
      }
      if (!fid && raw) {
        const low = raw.toLowerCase();
        if (nameToFid[low]) {
          fid = nameToFid[low];
        } else if (nickToFids[low] && nickToFids[low].size === 1) {
          fid = Array.from(nickToFids[low])[0];
        } else if (mLead && mLead[2]) {
          const rest = mLead[2].toLowerCase();
          if (nameToFid[rest]) fid = nameToFid[rest];
        }
      }
      if (fid && fidToAbbr[fid]) abbr = fidToAbbr[fid];
      const seasonFull = fid ? getSeasonTeamName(fid, sn) : "";
      const full = seasonFull || raw || abbr || "";
      return { abbr, full, fid };
    };
    const renderAwSide = (lg, entry, yr) => {
      if (!entry || !entry.player) return `<div class="aw-pair"><span class="aw-lg">${lg}</span><span style="color:#999;">—</span></div>`;
      const sl = slugify(entry.player);
      const tm = resolveAwTeam(entry, yr);
      const displayTm = tm.full || tm.abbr;
      const tmHtml = displayTm
        ? (tm.fid
          ? ` <span class="aw-tm">(<a href="#/teams/${esc(tm.fid)}/${yr}">${esc(displayTm)}</a>)</span>`
          : ` <span class="aw-tm">(${esc(displayTm)})</span>`)
        : "";
      return `<div class="aw-pair"><span class="aw-lg">${lg}</span><a href="#/players/${esc(sl)}">${esc(entry.player)}</a>${tmHtml}</div>`;
    };
    const renderAwPair = (obj, yr) => {
      if (!obj || (!obj.AL && !obj.NL)) return `<span style="color:#999;">—</span>`;
      return `${renderAwSide("AL", obj.AL, yr)}${renderAwSide("NL", obj.NL, yr)}`;
    };

    // Normalize Fireman fallback from player_awards.json
    const fmFallback = {};
    const paPlayers = (paData && paData.players && typeof paData.players === "object") ? Object.values(paData.players) : [];
    const seasonalAwards = {}; // season -> { gg: [], ss: [], as: [] }
    const addSeasonal = (sn, cat, row) => {
      if (!sn) return;
      if (!seasonalAwards[sn]) seasonalAwards[sn] = { gg: [], ss: [], as: [] };
      seasonalAwards[sn][cat].push(row);
    };

    // Player & franchise tallies across Major + GG/SS/AS
    const playerTallies = {};
    const ensurePl = (name, slug) => {
      const sl = slug || slugify(name);
      if (!playerTallies[sl]) playerTallies[sl] = { name, slug: sl, mvp: 0, cy: 0, roy: 0, fm: 0, gg: 0, ss: 0, as: 0, total: 0 };
      return playerTallies[sl];
    };
    const frTallies = {};
    const ensureFr = (fid, fallbackName) => {
      const f = String(fid);
      if (!frTallies[f]) {
        const name = getCanonicalTeamName(f, fallbackName || f);
        frTallies[f] = { fid: f, name, ws: 0, mvp: 0, cy: 0, roy: 0, fm: 0, gg: 0, ss: 0, as: 0, total: 0 };
      }
      return frTallies[f];
    };

    // WS titles from playoffs.json
    const brAll = (poData && poData.brackets && typeof poData.brackets === "object") ? poData.brackets : {};
    const wsSeen = new Set();
    Object.entries(brAll).forEach(([sk, br]) => {
      if (br && br.world_series && br.world_series.winner_fid) {
        const key = Number(sk);
        wsSeen.add(key);
        ensureFr(br.world_series.winner_fid, br.world_series.winner).ws++;
      }
    });
    if (poData && Array.isArray(poData.world_series_history_s1_s67)) {
      poData.world_series_history_s1_s67.forEach(w => {
        if (!w || w.season === undefined || wsSeen.has(Number(w.season))) return;
        const ch = w.champion || w.ws_champion || w;
        const fid = ch.fid || w.winner_fid;
        if (fid) ensureFr(fid, ch.name || w.winner || "").ws++;
      });
    }

    paPlayers.forEach(pl => {
      if (!pl || !Array.isArray(pl.awards)) return;
      const pName = pl.name || pl.player || "";
      const pSlug = pl.slug || slugify(pName);
      pl.awards.forEach(a => {
        if (!a || !a.award) return;
        const lv = String(a.level || "").toUpperCase();
        if (lv && lv !== "ML" && lv !== "MLB") return;
        const awLow = String(a.award).toLowerCase();
        const sn = Number(a.season || 0);
        const lgRaw = String(a.league || "").toUpperCase();
        const lg = lgRaw.includes("AL") ? "AL" : (lgRaw.includes("NL") ? "NL" : "");
        const tm = resolveAwTeam({ team: a.franchise || a.team || "", fid: a.fid }, sn);
        let pos = String(a.pos || a.position || "").trim().toUpperCase();
        if (!pos && a.award) {
          const pm = String(a.award).match(/\b(P|C|1B|2B|3B|SS|LF|CF|RF|DH|OF)\b/i);
          if (pm) pos = pm[1].toUpperCase();
        }
        const entry = { player: pName, slug: pSlug, lg, pos, team: tm.abbr, teamFull: tm.full, fid: tm.fid, award: a.award, season: sn };

        if (awLow.includes("fireman") && sn && lg) {
          if (!fmFallback[sn]) fmFallback[sn] = {};
          if (!fmFallback[sn][lg]) fmFallback[sn][lg] = { player: pName, team: a.franchise || a.team || "", fid: a.fid || tm.fid };
        }
        if (awLow.includes("gold glove")) {
          addSeasonal(sn, "gg", entry);
          if (pName) { const pt = ensurePl(pName, pSlug); pt.gg++; pt.total++; }
          if (tm.fid) { const ft = ensureFr(tm.fid, tm.full); ft.gg++; ft.total++; }
        } else if (awLow.includes("silver slugger")) {
          addSeasonal(sn, "ss", entry);
          if (pName) { const pt = ensurePl(pName, pSlug); pt.ss++; pt.total++; }
          if (tm.fid) { const ft = ensureFr(tm.fid, tm.full); ft.ss++; ft.total++; }
        } else if (awLow.includes("all-star")) {
          addSeasonal(sn, "as", entry);
          if (pName) { const pt = ensurePl(pName, pSlug); pt.as++; pt.total++; }
          if (tm.fid) { const ft = ensureFr(tm.fid, tm.full); ft.as++; ft.total++; }
        }
      });
    });

    const list = aw.seasons.slice().sort((a, b) => Number(b.season) - Number(a.season)).map(r => {
      const sn = Number(r.season);
      const curFm = r.fireman || {};
      const fbFm = fmFallback[sn] || {};
      const mergedFm = { AL: curFm.AL || fbFm.AL || null, NL: curFm.NL || fbFm.NL || null };
      const out = Object.assign({}, r, { fireman: (mergedFm.AL || mergedFm.NL) ? mergedFm : null });
      [["mvp", "mvp"], ["cy_young", "cy"], ["roy", "roy"], ["fireman", "fm"]].forEach(([srcK, dstK]) => {
        const pair = out[srcK];
        if (!pair) return;
        ["AL", "NL"].forEach(lg => {
          const e = pair[lg];
          if (!e || !e.player) return;
          const pt = ensurePl(e.player, slugify(e.player));
          pt[dstK]++; pt.total++;
          const tm = resolveAwTeam(e);
          if (tm.fid) { const ft = ensureFr(tm.fid, tm.full); ft[dstK]++; ft.total++; }
        });
      });
      return out;
    });

    const titleHdr = `<h1 class="page-title">Awards History (S1–S${list.length ? list[0].season : 67})</h1>${tabBarHtml}`;

    // ---- TAB 1: Major Awards (default) ----
    if (activeTab === "major") {
      const hasAnyFireman = list.some(r => r.fireman && (r.fireman.AL || r.fireman.NL));
      const bodyRows = list.map(r => {
        const yr = Number(r.season);
        return `<tr>
          <td class="center"><a href="#/seasons/${yr}"><strong>S${yr}</strong></a></td>
          <td class="left">${renderAwPair(r.mvp, yr)}</td>
          <td class="left">${renderAwPair(r.cy_young, yr)}</td>
          <td class="left">${renderAwPair(r.roy, yr)}</td>
          ${hasAnyFireman ? `<td class="left">${renderAwPair(r.fireman, yr)}</td>` : ""}
        </tr>`;
      }).join("");
      return `${titleHdr}
        <div class="table-wrap">
          <table class="stats" id="tbl-awards">
            <thead><tr>
              <th class="center">Year</th>
              <th class="left">MVP</th>
              <th class="left">Cy Young</th>
              <th class="left">ROY</th>
              ${hasAnyFireman ? `<th class="left">Fireman</th>` : ""}
            </tr></thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>`;
    }

    // ---- TAB 2: GG / SS / All-Stars ----
    if (activeTab === "seasonal") {
      const awSeasonsDesc = Object.keys(seasonalAwards).map(Number).filter(n => n > 0).sort((a, b) => b - a);
      if (!awSeasonsDesc.length) {
        return `${titleHdr}<div class="empty-note">No Gold Glove, Silver Slugger, or All-Star records found.</div>`;
      }
      const selSeason = (STATE.awardsSeason && seasonalAwards[STATE.awardsSeason]) ? Number(STATE.awardsSeason) : awSeasonsDesc[0];
      STATE.awardsSeason = selSeason;
      const sData = seasonalAwards[selSeason];

      // Load selected season's stats (gracefully ignoring missing seasons) to resolve missing positions
      try { await ensureSeasonLoaded(selSeason); } catch (_) {}
      const sStats = (STATE.seasonsCache && STATE.seasonsCache[selSeason]) ? STATE.seasonsCache[selSeason] : {};
      const pIdxMap = buildPlayerIndex() || {};

      const POS_ORDER = ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH", "OF", "IF", "UTIL"];
      const posRank = (p) => {
        const up = String(p || "").trim().toUpperCase();
        const i = POS_ORDER.indexOf(up);
        return i >= 0 ? i : 99;
      };
      const parseInn = (v) => {
        if (v === null || v === undefined || v === "") return 0;
        const s = String(v).trim();
        const parts = s.split(".");
        const whole = parseInt(parts[0], 10) || 0;
        const frac = parts[1] ? (parseInt(parts[1], 10) || 0) : 0;
        return whole + (frac / 3);
      };

      // Build best-fielding / batting / pitching position lookup for selSeason
      const fldBest = {};     // slug -> { pos, inn, gs, g, fid }
      const fldBestFid = {};  // slug|fid -> { pos, inn, gs, g }
      const batPos = {};      // slug -> pos
      const batPosFid = {};   // slug|fid -> pos
      const pitSet = new Set();

      if (Array.isArray(sStats.fielding)) {
        sStats.fielding.forEach(fr => {
          const sl = slugify(fr.player || fr.name || "");
          const pos = String(fr.pos || fr.Pos || "").trim().toUpperCase();
          if (!sl || !pos) return;
          const inn = parseInn(fr.Inn !== undefined ? fr.Inn : fr.inn);
          const gs = Number(fr.GS !== undefined ? fr.GS : (fr.gs || 0)) || 0;
          const g = Number(fr.GP !== undefined ? fr.GP : (fr.G !== undefined ? fr.G : (fr.g || 0))) || 0;
          const fkey = fr.fid ? `${sl}|${fr.fid}` : "";
          const better = (cur) => !cur || inn > cur.inn || (inn === cur.inn && gs > cur.gs) || (inn === cur.inn && gs === cur.gs && g > cur.g);
          if (better(fldBest[sl])) fldBest[sl] = { pos, inn, gs, g };
          if (fkey && better(fldBestFid[fkey])) fldBestFid[fkey] = { pos, inn, gs, g };
        });
      }
      if (Array.isArray(sStats.batting)) {
        sStats.batting.forEach(br => {
          const sl = slugify(br.player || br.name || "");
          const pos = String(br.Pos || br.pos || "").trim().toUpperCase();
          if (!sl || !pos) return;
          if (!batPos[sl]) batPos[sl] = pos;
          if (br.fid && !batPosFid[`${sl}|${br.fid}`]) batPosFid[`${sl}|${br.fid}`] = pos;
        });
      }
      if (Array.isArray(sStats.pitching)) {
        sStats.pitching.forEach(pr => {
          const sl = slugify(pr.player || pr.name || "");
          if (sl) pitSet.add(sl);
        });
      }

      const resolveAwPos = (r) => {
        if (r.pos) return String(r.pos).trim().toUpperCase();
        const sl = r.slug || slugify(r.player || "");
        const fkey = (sl && r.fid) ? `${sl}|${r.fid}` : "";
        if (fkey && fldBestFid[fkey]) return fldBestFid[fkey].pos;
        if (sl && fldBest[sl]) return fldBest[sl].pos;
        if (fkey && batPosFid[fkey]) return batPosFid[fkey];
        if (sl && batPos[sl]) return batPos[sl];
        if (sl && pitSet.has(sl)) return "P";
        const bio = pIdxMap[sl];
        if (bio && bio.pos) {
          const bp = String(bio.pos).split(/[\/,\s]+/)[0].trim().toUpperCase();
          if (bp) return bp;
        }
        return "";
      };

      const picker = `<div class="milb-filter-bar" style="margin-bottom:10px;">
        <label>Season:
          <select id="aw-season-sel">${awSeasonsDesc.map(s => `<option value="${s}"${s === selSeason ? " selected" : ""}>Season ${s}</option>`).join("")}</select>
        </label>
      </div>`;

      const renderLeagueTable = (lgLabel, rows) => {
        const sorted = rows.slice().sort((a, b) =>
          (posRank(a._pos) - posRank(b._pos)) ||
          (a._pos || "ZZZ").localeCompare(b._pos || "ZZZ") ||
          (a.player || "").localeCompare(b.player || "")
        );
        const trs = sorted.map(r => `<tr>
          <td class="center" style="width:42px;font-weight:700;">${esc(r._pos || "—")}</td>
          <td class="left"><a href="#/players/${esc(r.slug)}"><strong>${esc(r.player)}</strong></a></td>
          <td class="left">${(() => {
            const tmName = (r.fid ? getSeasonTeamName(r.fid, selSeason) : "") || r.teamFull || r.team || "—";
            return r.fid ? `<a href="#/teams/${esc(r.fid)}/${selSeason}">${esc(tmName)}</a>` : esc(tmName);
          })()}</td>
        </tr>`).join("");
        return `<div class="aw-lg-col">
          <div class="aw-lg-subhead">${esc(lgLabel)} (${sorted.length})</div>
          <div class="table-wrap" style="margin-bottom:0;">
            <table class="stats">
              <thead><tr><th class="center">Pos</th><th class="left">Player</th><th class="left">Team</th></tr></thead>
              <tbody>${trs}</tbody>
            </table>
          </div>
        </div>`;
      };

      const renderGridSection = (heading, rows) => {
        if (!rows || !rows.length) return "";
        const enriched = rows.map(r => Object.assign({}, r, { _pos: resolveAwPos(r) }));
        const alRows = enriched.filter(r => r.lg === "AL");
        const nlRows = enriched.filter(r => r.lg === "NL");
        const otherRows = enriched.filter(r => r.lg !== "AL" && r.lg !== "NL");
        let body = "";
        if (alRows.length && nlRows.length) {
          body = `<div class="aw-lg-grid">${renderLeagueTable("American League", alRows)}${renderLeagueTable("National League", nlRows)}</div>`;
        } else {
          const singleRows = alRows.length ? alRows : (nlRows.length ? nlRows : enriched);
          const lbl = alRows.length ? "American League" : (nlRows.length ? "National League" : "All");
          body = renderLeagueTable(lbl, singleRows);
        }
        if (otherRows.length && (alRows.length || nlRows.length)) {
          body += `<div style="margin-top:10px;">${renderLeagueTable("Other", otherRows)}</div>`;
        }
        return `<section class="aw-seasonal-sec"><h2 class="section-title">${esc(heading)} (${enriched.length})</h2>${body}</section>`;
      };
      return `${titleHdr}${picker}
        ${renderGridSection(`Season ${selSeason} Gold Gloves`, sData.gg)}
        ${renderGridSection(`Season ${selSeason} Silver Sluggers`, sData.ss)}
        ${renderGridSection(`Season ${selSeason} All-Stars`, sData.as)}`;
    }

    // ---- TAB 3: Leaderboards (Multi-Time Winners & Franchise Totals) ----
    if (activeTab === "leaders") {
      const pSort = STATE.awardsLeaderSort || "total";
      const fSort = STATE.awardsFrSort || "total";
      const plRows = Object.values(playerTallies)
        .filter(x => x.total > 0)
        .sort((a, b) => (b[pSort] - a[pSort]) || (b.total - a.total) || (b.mvp - a.mvp) || a.name.localeCompare(b.name))
        .slice(0, 75);
      const frRows = Object.values(frTallies)
        .filter(x => x.total > 0 || x.ws > 0)
        .sort((a, b) => (b[fSort] - a[fSort]) || (b.ws - a.ws) || (b.total - a.total) || a.name.localeCompare(b.name));

      const pTh = (k, lbl) => `<th class="sortable-th" data-aw-pl-sort="${k}">${lbl}${pSort === k ? " &darr;" : ""}</th>`;
      const fTh = (k, lbl) => `<th class="sortable-th" data-aw-fr-sort="${k}">${lbl}${fSort === k ? " &darr;" : ""}</th>`;

      const pTrs = plRows.map(r => `<tr>
        <td class="left"><a href="#/players/${esc(r.slug)}"><strong>${esc(r.name)}</strong></a></td>
        <td${r.mvp ? "" : ' class="num-muted"'}>${r.mvp || "—"}</td><td${r.cy ? "" : ' class="num-muted"'}>${r.cy || "—"}</td><td${r.roy ? "" : ' class="num-muted"'}>${r.roy || "—"}</td><td${r.fm ? "" : ' class="num-muted"'}>${r.fm || "—"}</td>
        <td${r.gg ? "" : ' class="num-muted"'}>${r.gg || "—"}</td><td${r.ss ? "" : ' class="num-muted"'}>${r.ss || "—"}</td><td${r.as ? "" : ' class="num-muted"'}>${r.as || "—"}</td>
        <td class="bold">${r.total}</td>
      </tr>`).join("");

      const fTrs = frRows.map(r => `<tr>
        <td class="left"><a href="#/teams/${esc(r.fid)}"><strong>${esc(r.name)}</strong></a></td>
        <td class="${r.ws ? "bold" : "num-muted"}">${r.ws || "—"}</td>
        <td${r.mvp ? "" : ' class="num-muted"'}>${r.mvp || "—"}</td><td${r.cy ? "" : ' class="num-muted"'}>${r.cy || "—"}</td><td${r.roy ? "" : ' class="num-muted"'}>${r.roy || "—"}</td><td${r.fm ? "" : ' class="num-muted"'}>${r.fm || "—"}</td>
        <td${r.gg ? "" : ' class="num-muted"'}>${r.gg || "—"}</td><td${r.ss ? "" : ' class="num-muted"'}>${r.ss || "—"}</td><td${r.as ? "" : ' class="num-muted"'}>${r.as || "—"}</td>
        <td class="bold">${r.total}</td>
      </tr>`).join("");

      return `${titleHdr}
        <h2 class="section-title">Multi-Time Winners</h2>
        <div class="table-wrap"><table class="stats"><thead><tr><th class="left">Player</th>${pTh("mvp","MVP")}${pTh("cy","Cy")}${pTh("roy","ROY")}${pTh("fm","FM")}${pTh("gg","GG")}${pTh("ss","SS")}${pTh("as","AS")}${pTh("total","Total")}</tr></thead><tbody>${pTrs || `<tr><td colspan="9" class="center">No awards recorded.</td></tr>`}</tbody></table></div>
        <h2 class="section-title" style="margin-top:16px;">Franchise Award Totals</h2>
        <div class="table-wrap"><table class="stats"><thead><tr><th class="left">Franchise</th>${fTh("ws","WS")}${fTh("mvp","MVP")}${fTh("cy","Cy")}${fTh("roy","ROY")}${fTh("fm","FM")}${fTh("gg","GG")}${fTh("ss","SS")}${fTh("as","AS")}${fTh("total","Total")}</tr></thead><tbody>${fTrs || `<tr><td colspan="10" class="center">No franchise awards recorded.</td></tr>`}</tbody></table></div>`;
    }

    // ---- TAB 5: Hall of Fame ----
    if (activeTab === "hof") {
      const inductees = (hofData && Array.isArray(hofData.inductees)) ? hofData.inductees.slice() : [];
      if (!inductees.length) {
        return `${titleHdr}<div class="empty-note">Hall of Fame data not loaded.</div>`;
      }
      await ensureAllSeasonsLoaded();
      // Collect every distinct MLB franchise each player appeared for in chronological order
      const careerTeamsBySlug = {};
      const seasonsAsc = getLoadedSeasonsDesc().slice().sort((a, b) => a - b);
      seasonsAsc.forEach(sn => {
        const sd = (STATE.seasonsCache && STATE.seasonsCache[sn]) || {};
        const rows = (Array.isArray(sd.batting) ? sd.batting : []).concat(Array.isArray(sd.pitching) ? sd.pitching : []);
        rows.forEach(r => {
          const sl = slugify(r.player || r.name || "");
          if (!sl) return;
          const tmRes = resolveAwTeam({ team: r.team || r.franchise || "", fid: r.fid || null }, sn);
          const key = tmRes.fid ? `fid:${tmRes.fid}` : (tmRes.abbr || tmRes.full ? `nm:${(tmRes.abbr || tmRes.full).toUpperCase()}` : "");
          if (!key) return;
          if (!careerTeamsBySlug[sl]) careerTeamsBySlug[sl] = { seen: new Set(), list: [] };
          if (!careerTeamsBySlug[sl].seen.has(key)) {
            careerTeamsBySlug[sl].seen.add(key);
            const abbr = tmRes.abbr || (tmRes.fid && fidToAbbr[tmRes.fid]) || String(r.team || "").trim();
            const full = tmRes.full || (tmRes.fid ? getSeasonTeamName(tmRes.fid, sn) : "") || abbr;
            careerTeamsBySlug[sl].list.push({ fid: tmRes.fid, abbr: abbr || full, full });
          }
        });
      });

      const getHofTeams = (h) => {
        const sl = slugify(h.name || "");
        const rec = careerTeamsBySlug[sl];
        if (rec && rec.list.length) return rec.list;
        const tmRaw = String(h.team_alt || "").trim();
        if (!tmRaw) return [];
        const m = tmRaw.match(/^([A-Z0-9]{2,4})\b/);
        const ab = m ? m[1] : "";
        const tmRes = resolveAwTeam({ team: tmRaw || ab }, h.hof_season);
        const abbr = tmRes.abbr || ab || tmRaw;
        const full = tmRes.full || tmRaw;
        return [{ fid: tmRes.fid, abbr, full }];
      };

      const hSort = STATE.awardsHofSort || "season";
      inductees.sort((a, b) => {
        if (hSort === "name") return String(a.name || "").localeCompare(String(b.name || ""));
        if (hSort === "pos") return String(a.pos || "").localeCompare(String(b.pos || "")) || (Number(b.hof_season || 0) - Number(a.hof_season || 0));
        if (hSort === "team") {
          const at = getHofTeams(a).map(x => x.abbr).join(", ");
          const bt = getHofTeams(b).map(x => x.abbr).join(", ");
          return at.localeCompare(bt) || (Number(b.hof_season || 0) - Number(a.hof_season || 0));
        }
        return (Number(b.hof_season || 0) - Number(a.hof_season || 0)) || String(a.name || "").localeCompare(String(b.name || ""));
      });
      const hTh = (k, lbl, align) => `<th class="sortable-th ${align || "left"}" data-aw-hof-sort="${k}">${lbl}${hSort === k ? " &darr;" : ""}</th>`;
      const hRows = inductees.map(h => {
        const sl = slugify(h.name || "");
        const tList = getHofTeams(h);
        const tmHtml = tList.length
          ? tList.map(t => t.fid
            ? `<a href="#/teams/${esc(t.fid)}" title="${esc(t.full)}">${esc(t.abbr)}</a>`
            : `<span title="${esc(t.full)}">${esc(t.abbr)}</span>`
          ).join(", ")
          : "—";
        return `<tr>
          <td class="center"><strong>S${esc(h.hof_season || "—")}</strong></td>
          <td class="left"><a href="#/players/${esc(sl)}"><strong>${esc(h.name || "")}</strong></a></td>
          <td class="center">${esc(h.pos || "—")}</td>
          <td class="left" style="white-space:nowrap;">${tmHtml}</td>
          <td class="left" style="white-space:nowrap;">${esc(fmtHofStatsLine(h.stats))}</td>
          <td class="left aw-wrap-cell">${esc(h.awards_line || "—")}</td>
        </tr>`;
      }).join("");
      return `${titleHdr}
        <h2 class="section-title">Hardball Hall of Fame (${inductees.length})</h2>
        <div class="table-wrap"><table class="stats"><thead><tr>${hTh("season","Inducted","center")}${hTh("name","Player","left")}${hTh("pos","Pos","center")}${hTh("team","Teams","left")}<th class="left">Headline Stats</th><th class="left">Honors</th></tr></thead><tbody>${hRows}</tbody></table></div>`;
    }

    // ---- TAB 4: Triple Crown & Yearly Stat Titles ----
    await ensureAllSeasonsLoaded();
    const lgFilter = STATE.awardsTitleLg || "MLB";
    const seasonsDesc = getLoadedSeasonsDesc();
    const cacheKey = seasonsDesc.join(",");
    if (!STATE.awardsTitlesCache || STATE.awardsTitlesCache.key !== cacheKey) {
      const byLg = { MLB: [], AL: [], NL: [] };
      const tripleCrowns = [];
      let hasAnyOpsPlus = false;
      let hasAnyWar = false;
      const rowLg = (r) => {
        const s = String(r.lg || r.league || "").toUpperCase();
        return s.includes("AL") ? "AL" : (s.includes("NL") ? "NL" : "");
      };
      const bestOf = (arr, fn, minFn, lowerBetter) => {
        let best = null, bestV = null;
        for (const r of arr) {
          if (minFn && !minFn(r)) continue;
          const v = fn(r);
          if (v === null || v === undefined || !isFinite(v)) continue;
          if (best === null || (lowerBetter ? v < bestV : v > bestV)) { best = r; bestV = v; }
        }
        return best ? { player: best.player || best.name || "", slug: slugify(best.player || best.name || ""), team: best.team || best.franchise || "", fid: best.fid || null, val: bestV } : null;
      };
      seasonsDesc.forEach(sn => {
        const sd = (STATE.seasonsCache && STATE.seasonsCache[sn]) || {};
        const batAll = Array.isArray(sd.batting) ? sd.batting : [];
        const pitAll = Array.isArray(sd.pitching) ? sd.pitching : [];
        if (!batAll.length && !pitAll.length) return;
        const maxG = Math.max(1, ...batAll.map(x => Number(x.G || 0)), ...pitAll.map(x => Number(x.G || 0)), 1);
        const minPA = Math.min(502, Math.round(maxG * 2.5));
        const minIP = Math.min(162, Math.round(maxG * 0.8));
        ["MLB", "AL", "NL"].forEach(lg => {
          const bats = lg === "MLB" ? batAll : batAll.filter(r => rowLg(r) === lg);
          const pits = lg === "MLB" ? pitAll : pitAll.filter(r => rowLg(r) === lg);
          if (!bats.length && !pits.length) return;
          const baL = bestOf(bats, r => { const ab = num(r.AB); return ab > 0 ? num(r.H) / ab : null; }, r => (num(r.PA) || num(r.AB)) >= minPA, false);
          const hrL = bestOf(bats, r => num(r.HR), null, false);
          const rbiL = bestOf(bats, r => num(r.RBI), null, false);
          const sbL = bestOf(bats, r => num(r.SB), null, false);
          const opsL = bestOf(bats, r => hasVal(r.OPS_PLUS) ? num(r.OPS_PLUS) : (hasVal(r.OPS) ? num(r.OPS) : null), r => (num(r.PA) || num(r.AB)) >= minPA, false);
          if (opsL && opsL.val > 5) hasAnyOpsPlus = true;
          const eraL = bestOf(pits, r => { const ip = ipToThirds(r.IP, r.IP_str) / 3; return ip > 0 ? (num(r.ER) * 9) / ip : null; }, r => (ipToThirds(r.IP, r.IP_str) / 3) >= minIP, true);
          const soL = bestOf(pits, r => num(r.SO), null, false);
          const wL = bestOf(pits, r => num(r.W), null, false);
          const svL = bestOf(pits, r => num(r.SV), null, false);
          const warL = bestOf(bats.concat(pits), r => hasVal(r.WAR) ? num(r.WAR) : null, null, false);
          if (warL) hasAnyWar = true;
          byLg[lg].push({ season: sn, baL, hrL, rbiL, sbL, opsL, eraL, soL, wL, svL, warL });
          if (lg !== "MLB") {
            if (baL && hrL && rbiL && baL.slug && baL.slug === hrL.slug && hrL.slug === rbiL.slug) {
              tripleCrowns.push({ season: sn, lg, kind: "Batting", player: baL.player, slug: baL.slug, team: baL.team || "", fid: baL.fid || null, line: `${fmtRate(baL.val, 3)} / ${Math.round(hrL.val)} HR / ${Math.round(rbiL.val)} RBI` });
            }
            if (wL && eraL && soL && wL.slug && wL.slug === eraL.slug && eraL.slug === soL.slug) {
              tripleCrowns.push({ season: sn, lg, kind: "Pitching", player: wL.player, slug: wL.slug, team: wL.team || "", fid: wL.fid || null, line: `${Math.round(wL.val)} W / ${fmtDec(eraL.val, 2)} ERA / ${Math.round(soL.val)} SO` });
            }
          }
        });
      });
      STATE.awardsTitlesCache = { key: cacheKey, byLg, tripleCrowns, hasAnyOpsPlus, hasAnyWar };
    }
    const tcData = STATE.awardsTitlesCache;
    const fmtLeader = (o, mode) => {
      if (!o || !o.player) return "—";
      const valStr = mode === "rate" ? fmtRate(o.val, 3) : (mode === "dec2" ? fmtDec(o.val, 2) : (mode === "dec1" ? fmtDec(o.val, 1) : fmtInt(o.val)));
      return `<a href="#/players/${esc(o.slug)}">${esc(o.player)}</a> <span class="pm-band">${valStr}</span>`;
    };
    const tcHtml = tcData.tripleCrowns.length
      ? `<div class="table-wrap"><table class="stats"><thead><tr><th class="center">Year</th><th class="center">Lg</th><th class="center">Type</th><th class="left">Player</th><th class="left">Team</th><th class="left">Line</th></tr></thead><tbody>${tcData.tripleCrowns.map(t => {
          const tmRes = resolveAwTeam({ team: t.team || "", fid: t.fid || null }, t.season);
          const tmName = tmRes.full || tmRes.abbr || "—";
          const tmHtml = tmRes.fid ? `<a href="#/teams/${esc(tmRes.fid)}/${t.season}">${esc(tmName)}</a>` : esc(tmName);
          return `<tr><td class="center"><a href="#/seasons/${t.season}"><strong>S${t.season}</strong></a></td><td class="center">${t.lg}</td><td class="center">${t.kind}</td><td class="left"><a href="#/players/${esc(t.slug)}"><strong>${esc(t.player)}</strong></a></td><td class="left">${tmHtml}</td><td class="left">${esc(t.line)}</td></tr>`;
        }).join("")}</tbody></table></div>`
      : `<div class="empty-note" style="margin-bottom:12px;">No Triple Crown winners in loaded seasons (${seasonsDesc.length ? `S${seasonsDesc[seasonsDesc.length - 1]}–S${seasonsDesc[0]}` : "none"}).</div>`;

    const opsHdr = tcData.hasAnyOpsPlus ? "OPS+" : "OPS";
    const showWar = tcData.hasAnyWar;
    const activeRows = tcData.byLg[lgFilter] || [];
    const tRows = activeRows.length ? activeRows.map(r => `<tr>
      <td class="center"><a href="#/seasons/${r.season}"><strong>S${r.season}</strong></a></td>
      <td class="left">${fmtLeader(r.baL, "rate")}</td>
      <td class="left">${fmtLeader(r.hrL, "int")}</td>
      <td class="left">${fmtLeader(r.rbiL, "int")}</td>
      <td class="left">${fmtLeader(r.sbL, "int")}</td>
      <td class="left">${fmtLeader(r.opsL, r.opsL && r.opsL.val > 5 ? "int" : "rate")}</td>
      <td class="left">${fmtLeader(r.eraL, "dec2")}</td>
      <td class="left">${fmtLeader(r.soL, "int")}</td>
      <td class="left">${fmtLeader(r.wL, "int")}</td>
      <td class="left">${fmtLeader(r.svL, "int")}</td>
      ${showWar ? `<td class="left">${fmtLeader(r.warL, "dec1")}</td>` : ""}
    </tr>`).join("") : `<tr><td colspan="${showWar ? 11 : 10}" class="center">No season stat leaders available.</td></tr>`;

    return `${titleHdr}
      <h2 class="section-title">Triple Crown Tracker</h2>
      ${tcHtml}
      <div class="milb-filter-bar" style="margin-top:12px;">
        <h2 class="section-title" style="margin:0;">Yearly Stat Titles</h2>
        <div class="pill-nav" style="margin:0 0 0 10px;">
          ${["MLB", "AL", "NL"].map(lg => `<button type="button" class="pill-btn${lgFilter === lg ? " active" : ""}" data-aw-title-lg="${lg}">${lg}</button>`).join("")}
        </div>
      </div>
      <div class="table-wrap"><table class="stats" style="white-space:nowrap;"><thead><tr><th class="center">Year</th><th class="left">BA</th><th class="left">HR</th><th class="left">RBI</th><th class="left">SB</th><th class="left">${opsHdr}</th><th class="left">ERA</th><th class="left">SO</th><th class="left">W</th><th class="left">SV</th>${showWar ? `<th class="left">WAR</th>` : ""}</tr></thead><tbody>${tRows}</tbody></table></div>`;
  }

  async function renderBallparks() {
    const [bpHist, bp, bsBpIdx] = await Promise.all([
      ensureHistoryLoaded("ballparks_history"),
      ensureHistoryLoaded("ballparks"),
      ensureBoxscoresIndexLoaded(),
    ]);
    const bsBpSeasons = bsBpIdx ? getBoxscoreSeasonsDesc() : [];
    const bsBpSeason = bsBpSeasons.length ? bsBpSeasons[0] : null;
    const bsBpEntry = bsBpSeason ? await ensureBoxscoresLoaded(bsBpSeason) : null;
    const bsPfList = bsBpEntry ? bsGetParkFactors(bsBpEntry) : [];
    const bsPfByPark = {};
    const bsPfByFid = {};
    bsPfList.forEach(pf => {
      if (pf.ballpark) bsPfByPark[String(pf.ballpark).toLowerCase()] = pf;
      if (pf.fid !== null && pf.fid !== undefined) bsPfByFid[String(pf.fid)] = pf;
    });
    const histSeasons = (bpHist && bpHist.seasons && typeof bpHist.seasons === "object")
      ? Object.keys(bpHist.seasons).map(Number).filter(n => !isNaN(n) && bpHist.seasons[String(n)] && Array.isArray(bpHist.seasons[String(n)].ballparks) && bpHist.seasons[String(n)].ballparks.length).sort((a, b) => b - a)
      : [];
    const activeBpSeason = histSeasons.length
      ? (STATE.ballparksSeason && histSeasons.includes(Number(STATE.ballparksSeason)) ? Number(STATE.ballparksSeason) : histSeasons[0])
      : 67;
    const rawRows = (histSeasons.length && bpHist.seasons[String(activeBpSeason)] && bpHist.seasons[String(activeBpSeason)].ballparks)
      ? bpHist.seasons[String(activeBpSeason)].ballparks
      : ((bp && Array.isArray(bp.ballparks)) ? bp.ballparks : []);
    if (!rawRows.length) return `<div class="empty-note">Ballpark data is not loaded.</div>`;

    const rows = rawRows.map(b => {
      const dm = b.dimensions || b.dims || {};
      const ef = b.effects || {};
      const m = b.meta || lookupStadiumMeta(bpHist, b.ballpark) || {};
      return {
        ballpark: b.ballpark || "",
        fid: b.fid,
        team: b.franchise || b.franchise_s67 || "",
        owner: b.user || b.owner_s67 || "",
        location: formatStadiumLocation(m),
        capacity: hasVal(m.capacity) ? num(m.capacity) : null,
        surface: m.surface || "",
        roof: m.roof || "",
        opened: hasVal(m.opened) ? m.opened : "",
        lf: dm.lf !== undefined ? dm.lf : dm.LF,
        lcf: dm.lcf !== undefined ? dm.lcf : dm.LCF,
        cf: dm.cf !== undefined ? dm.cf : dm.CF,
        rcf: dm.rcf !== undefined ? dm.rcf : dm.RCF,
        rf: dm.rf !== undefined ? dm.rf : dm.RF,
        b1: ef["1b"] !== undefined ? ef["1b"] : ef["1B"],
        b2: ef["2b"] !== undefined ? ef["2b"] : ef["2B"],
        b3: ef["3b"] !== undefined ? ef["3b"] : ef["3B"],
        hr_lf: ef.hr_lf !== undefined ? ef.hr_lf : ef["HR LF"],
        hr_rf: ef.hr_rf !== undefined ? ef.hr_rf : ef["HR RF"],
        pf: (b.ballpark && bsPfByPark[String(b.ballpark).toLowerCase()]) || (b.fid !== undefined && bsPfByFid[String(b.fid)]) || null,
      };
    });
    const cols = [
      { key: "ballpark", label: "Ballpark", align: "left", bold: true },
      { key: "team", label: `Team (S${activeBpSeason})`, align: "left", render: r => r.fid ? `<a href="#/teams/${r.fid}">${esc(r.team)}</a>` : esc(r.team) },
      { key: "owner", label: "Owner", align: "left" },
    ];
    if (rows.some(r => r.location)) cols.push({ key: "location", label: "Location", align: "left", render: r => esc(r.location || "—") });
    if (rows.some(r => hasVal(r.capacity))) cols.push({ key: "capacity", label: "Capacity", render: r => hasVal(r.capacity) ? fmtInt(r.capacity) : "—" });
    if (rows.some(r => r.surface)) cols.push({ key: "surface", label: "Surface", align: "center", render: r => esc(r.surface || "—") });
    if (rows.some(r => r.roof)) cols.push({ key: "roof", label: "Roof", align: "center", render: r => esc(r.roof || "—") });
    if (rows.some(r => hasVal(r.opened))) cols.push({ key: "opened", label: "Opened", align: "center", render: r => esc(r.opened || "—") });
    cols.push(
      { key: "lf", label: "LF", render: r => fmtInt(r.lf) },
      { key: "lcf", label: "LCF", render: r => fmtInt(r.lcf) },
      { key: "cf", label: "CF", render: r => fmtInt(r.cf) },
      { key: "rcf", label: "RCF", render: r => fmtInt(r.rcf) },
      { key: "rf", label: "RF", render: r => fmtInt(r.rf) },
      { key: "b1", label: "1B", render: r => fmtEff(r.b1) },
      { key: "b2", label: "2B", render: r => fmtEff(r.b2) },
      { key: "b3", label: "3B", render: r => fmtEff(r.b3) },
      { key: "hr_lf", label: "HR LF", render: r => fmtEff(r.hr_lf) },
      { key: "hr_rf", label: "HR RF", render: r => fmtEff(r.hr_rf) }
    );
    if (bsPfList.length) {
      const pfLbl = `S${bsBpSeason}+`;
      cols.push(
        { key: "pf_r", label: `PF R (${pfLbl})`, render: r => (r.pf && hasVal(r.pf.R)) ? fmtInt(r.pf.R) : "—" },
        { key: "pf_hr", label: `PF HR (${pfLbl})`, render: r => (r.pf && hasVal(r.pf.HR)) ? fmtInt(r.pf.HR) : "—" },
        { key: "pf_2b", label: `PF 2B (${pfLbl})`, render: r => (r.pf && hasVal(r.pf.B2)) ? fmtInt(r.pf.B2) : "—" },
        { key: "pf_3b", label: `PF 3B (${pfLbl})`, render: r => (r.pf && hasVal(r.pf.B3)) ? fmtInt(r.pf.B3) : "—" }
      );
      rows.forEach(r => {
        r.pf_r = r.pf && hasVal(r.pf.R) ? num(r.pf.R) : null;
        r.pf_hr = r.pf && hasVal(r.pf.HR) ? num(r.pf.HR) : null;
        r.pf_2b = r.pf && hasVal(r.pf.B2) ? num(r.pf.B2) : null;
        r.pf_3b = r.pf && hasVal(r.pf.B3) ? num(r.pf.B3) : null;
      });
    }
    const seasonSel = histSeasons.length > 1
      ? `<div style="margin:0 0 8px;display:flex;align-items:center;gap:8px;font-size:12px;"><label for="bp-season-select"><strong>Season:</strong></label><select id="bp-season-select">${histSeasons.map(y => `<option value="${y}"${y === activeBpSeason ? " selected" : ""}>Season ${y}</option>`).join("")}</select></div>`
      : "";
    return `
      <h1 class="page-title">Satchel Paige Ballparks (Season ${activeBpSeason})</h1>
      <p style="margin:0 0 8px;color:#555;font-size:12px;">Outfield dimensions (ft), park effects, and venue details for all ${rows.length} Major League parks.</p>
      ${seasonSel}
      ${buildSortableTable("tbl-ballparks", cols, rows)}
    `;
  }

  function computeYearlyTeamStats(sd, seasonNum, leagueFilter) {
    const s = Number(seasonNum || sd.season || 0);
    const lf = leagueFilter || "ALL";
    const ctx = computeSeasonLeagueContext(s);
    const teamsMeta = sd.teams || {};

    const calcWoba = (h, b2, b3, hr, bb, ibb, hbp, ab, sf) => {
      const s1 = Math.max(0, h - b2 - b3 - hr);
      const ubb = Math.max(0, bb - ibb);
      const den = ab + ubb + sf + hbp;
      if (den <= 0) return null;
      return (0.69 * ubb + 0.72 * hbp + 0.89 * s1 + 1.27 * b2 + 1.62 * b3 + 2.10 * hr) / den;
    };

    // League wOBA for Rbat+
    let lgWobaNum = 0, lgWobaDen = 0;
    (sd.batting || []).forEach(r => {
      const h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
      const bb = num(r.BB), ibb = num(r.IBB), hbp = num(r.HBP), ab = num(r.AB), sf = num(r.SF);
      const s1 = Math.max(0, h - b2 - b3 - hr);
      const ubb = Math.max(0, bb - ibb);
      const den = ab + ubb + sf + hbp;
      if (den > 0) {
        lgWobaNum += 0.69 * ubb + 0.72 * hbp + 0.89 * s1 + 1.27 * b2 + 1.62 * b3 + 2.10 * hr;
        lgWobaDen += den;
      }
    });
    const lgWobaAll = lgWobaDen > 0 ? lgWobaNum / lgWobaDen : 0.320;

    const getTmInfo = (fid, fallbackTm, fallbackLg) => {
      const fStr = String(fid);
      const tm = teamsMeta[fStr] || teamsMeta[fid] || {};
      const fr = getFranchise(fStr) || {};
      const name = tm.name || fr.name || fallbackTm || fStr;
      const abbr = tm.abbr || fr.abbr || fallbackTm || fStr;
      const lg = normalizeLgDiv(tm.lg || fallbackLg || fr.lg || "", typeof tm.div === "string" ? tm.div : "") || fallbackLg || "";
      const g = num(tm.g || (num(tm.w) + num(tm.l)), 0);
      const w = num(tm.w, 0);
      const l = num(tm.l, 0);
      return { fid: fStr, name, abbr, lg: lg.startsWith("AL") ? "AL" : (lg.startsWith("NL") ? "NL" : lg), g, w, l };
    };

    // --- TEAM BATTING ---
    const batMap = {};
    (sd.batting || []).forEach(r => {
      const fStr = String(r.fid || "");
      if (!fStr) return;
      const info = getTmInfo(fStr, r.team, r.lg);
      if (lf !== "ALL" && info.lg !== lf) return;
      if (!batMap[fStr]) {
        batMap[fStr] = {
          fid: fStr, name: info.name, abbr: info.abbr, lg: info.lg, G: info.g,
          players: 0, PA: 0, AB: 0, R: 0, H: 0, "2B": 0, "3B": 0, HR: 0, RBI: 0,
          SB: 0, CS: 0, BB: 0, SO: 0, HBP: 0, SH: 0, SF: 0, IBB: 0, TB: 0, WAR: 0,
        };
      }
      const t = batMap[fStr];
      t.players++;
      const ab = num(r.AB), h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
      const bb = num(r.BB), hbp = num(r.HBP), sf = num(r.SF), sh = num(r.SH), ibb = num(r.IBB);
      const pa = hasVal(r.PA) ? num(r.PA) : (ab + bb + hbp + sf + sh);
      const tb = h + b2 + 2 * b3 + 3 * hr;
      t.PA += pa; t.AB += ab; t.R += num(r.R); t.H += h; t["2B"] += b2; t["3B"] += b3; t.HR += hr;
      t.RBI += num(r.RBI); t.SB += num(r.SB); t.CS += num(r.CS); t.BB += bb; t.SO += num(r.SO);
      t.HBP += hbp; t.SH += sh; t.SF += sf; t.IBB += ibb; t.TB += tb;
      const lgB = (ctx.byLg && ctx.byLg[info.lg] && ctx.byLg[info.lg].bat && ctx.byLg[info.lg].bat.obp > 0)
        ? ctx.byLg[info.lg].bat : { obp: ctx.lgOBP || 0.320, slg: ctx.lgSLG || 0.410 };
      const obpDen = ab + bb + hbp + sf;
      const obp = obpDen > 0 ? (h + bb + hbp) / obpDen : null;
      const slg = ab > 0 ? tb / ab : null;
      if (obp !== null && slg !== null && pa > 0) {
        t.WAR += ((((obp - lgB.obp) * 1.15 + (slg - lgB.slg) * 0.65) * pa) + (pa / 600) * 20) / 10;
      }
    });

    const finalizeBat = (t, isTotal) => {
      const obpDen = t.AB + t.BB + t.HBP + t.SF;
      const BA = t.AB > 0 ? t.H / t.AB : null;
      const OBP = obpDen > 0 ? (t.H + t.BB + t.HBP) / obpDen : null;
      const SLG = t.AB > 0 ? t.TB / t.AB : null;
      const OPS = (OBP !== null && SLG !== null) ? OBP + SLG : null;
      const lgB = (!isTotal && ctx.byLg && ctx.byLg[t.lg] && ctx.byLg[t.lg].bat && ctx.byLg[t.lg].bat.obp > 0)
        ? ctx.byLg[t.lg].bat : { obp: ctx.lgOBP || 0.320, slg: ctx.lgSLG || 0.410 };
      const OPS_PLUS = (OBP !== null && SLG !== null && lgB.obp > 0 && lgB.slg > 0)
        ? Math.round(100 * ((OBP / lgB.obp) + (SLG / lgB.slg) - 1)) : null;
      const rOBA = calcWoba(t.H, t["2B"], t["3B"], t.HR, t.BB, t.IBB, t.HBP, t.AB, t.SF);
      const Rbat_PLUS = (rOBA !== null && lgWobaAll > 0) ? Math.round(100 * (rOBA / lgWobaAll)) : null;
      const RG = t.G > 0 ? t.R / t.G : null;
      const _ba = (!isTotal && t.fid) ? computeTeamWeightedAges(sd, t.fid, s).batAge : null;
      return { ...t, BA, OBP, SLG, OPS, OPS_PLUS, rOBA, Rbat_PLUS, RG, batAge: _ba };
    };

    const batRows = Object.values(batMap).map(t => finalizeBat(t, false)).sort((a, b) => (b.R || 0) - (a.R || 0));
    const batSum = { fid: "", name: "League Totals", abbr: "", lg: lf === "ALL" ? "MLB" : lf, G: 0, players: 0, PA: 0, AB: 0, R: 0, H: 0, "2B": 0, "3B": 0, HR: 0, RBI: 0, SB: 0, CS: 0, BB: 0, SO: 0, HBP: 0, SH: 0, SF: 0, IBB: 0, TB: 0, WAR: 0 };
    batRows.forEach(r => {
      ["G", "players", "PA", "AB", "R", "H", "2B", "3B", "HR", "RBI", "SB", "CS", "BB", "SO", "HBP", "SH", "SF", "IBB", "TB", "WAR"].forEach(k => { batSum[k] += num(r[k]); });
    });
    const batTotal = finalizeBat(batSum, true);

    // --- TEAM PITCHING ---
    const pitMap = {};
    (sd.pitching || []).forEach(r => {
      const fStr = String(r.fid || "");
      if (!fStr) return;
      const info = getTmInfo(fStr, r.team, r.lg);
      if (lf !== "ALL" && info.lg !== lf) return;
      if (!pitMap[fStr]) {
        pitMap[fStr] = {
          fid: fStr, name: info.name, abbr: info.abbr, lg: info.lg, W: info.w, L: info.l, G: info.g,
          players: 0, CG: 0, SHO: 0, SV: 0, IP3: 0, H: 0, R: 0, ER: 0, HR: 0, BB: 0, IBB: 0, SO: 0, HBP: 0, BK: 0, WP: 0, BF: 0, WAR: 0,
        };
      }
      const t = pitMap[fStr];
      t.players++;
      const ip3 = ipToThirds(r.IP, r.IP_str);
      const ip = ip3 / 3;
      const hr = num(r.HR), bb = num(r.BB), hbp = num(r.HBP), so = num(r.SO);
      t.CG += num(r.CG); t.SHO += num(r.SHO); t.SV += num(r.SV); t.IP3 += ip3;
      t.H += num(r.H); t.R += num(r.R); t.ER += num(r.ER); t.HR += hr;
      t.BB += bb; t.IBB += num(r.IBB); t.SO += so; t.HBP += hbp;
      t.BK += num(r.BK); t.WP += num(r.WP); t.BF += num(r.BF);
      const lgP = (ctx.byLg && ctx.byLg[info.lg] && ctx.byLg[info.lg].pit && ctx.byLg[info.lg].pit.ip > 0)
        ? ctx.byLg[info.lg].pit : { lgERA: ctx.lgERA || 4.20, cFIP: ctx.cFIP || 3.10, lgFIP: ctx.lgFIP || 4.20 };
      if (ip > 0) {
        const fip = (((13 * hr) + (3 * (bb + hbp)) - (2 * so)) / ip) + lgP.cFIP;
        t.WAR += (((lgP.lgFIP + 1.0 - fip) / 10.0) * (ip / 9.0));
      }
    });

    const finalizePit = (t, isTotal) => {
      const ip = t.IP3 / 3;
      const lgP = (!isTotal && ctx.byLg && ctx.byLg[t.lg] && ctx.byLg[t.lg].pit && ctx.byLg[t.lg].pit.ip > 0)
        ? ctx.byLg[t.lg].pit : { lgERA: ctx.lgERA || 4.20, cFIP: ctx.cFIP || 3.10, lgFIP: ctx.lgFIP || 4.20 };
      const WL_PCT = (t.W + t.L) > 0 ? t.W / (t.W + t.L) : null;
      const ERA = ip > 0 ? (t.ER * 9) / ip : null;
      const RAG = t.G > 0 ? t.R / t.G : null;
      const FIP = ip > 0 ? (((13 * t.HR) + (3 * (t.BB + t.HBP)) - (2 * t.SO)) / ip) + lgP.cFIP : null;
      const ERA_PLUS = (ERA !== null && ERA > 0 && lgP.lgERA > 0) ? Math.round(100 * (lgP.lgERA / ERA)) : null;
      const WHIP = ip > 0 ? (t.BB + t.H) / ip : null;
      const H9 = ip > 0 ? (t.H * 9) / ip : null;
      const HR9 = ip > 0 ? (t.HR * 9) / ip : null;
      const BB9 = ip > 0 ? (t.BB * 9) / ip : null;
      const SO9 = ip > 0 ? (t.SO * 9) / ip : null;
      const SOBB = t.BB > 0 ? t.SO / t.BB : null;
      const _pa = (!isTotal && t.fid) ? computeTeamWeightedAges(sd, t.fid, s).pAge : null;
      return { ...t, IP: ip, IP_str: thirdsToIpStr(t.IP3), WL_PCT, ERA, RAG, FIP, ERA_PLUS, WHIP, H9, HR9, BB9, SO9, SOBB, pAge: _pa };
    };

    const pitRows = Object.values(pitMap).map(t => finalizePit(t, false)).sort((a, b) => (a.ERA ?? 99) - (b.ERA ?? 99));
    const pitSum = { fid: "", name: "League Totals", abbr: "", lg: lf === "ALL" ? "MLB" : lf, W: 0, L: 0, G: 0, players: 0, CG: 0, SHO: 0, SV: 0, IP3: 0, H: 0, R: 0, ER: 0, HR: 0, BB: 0, IBB: 0, SO: 0, HBP: 0, BK: 0, WP: 0, BF: 0, WAR: 0 };
    pitRows.forEach(r => {
      ["W", "L", "G", "players", "CG", "SHO", "SV", "IP3", "H", "R", "ER", "HR", "BB", "IBB", "SO", "HBP", "BK", "WP", "BF", "WAR"].forEach(k => { pitSum[k] += num(r[k]); });
    });
    const pitTotal = finalizePit(pitSum, true);

    // --- TEAM FIELDING ---
    const fldMap = {};
    (sd.fielding || []).forEach(r => {
      const fStr = String(r.fid || "");
      if (!fStr) return;
      const info = getTmInfo(fStr, r.team, r.lg);
      if (lf !== "ALL" && info.lg !== lf) return;
      if (!fldMap[fStr]) {
        fldMap[fStr] = { fid: fStr, name: info.name, abbr: info.abbr, lg: info.lg, G: info.g, players: 0, GS: 0, Inn3: 0, PO: 0, A: 0, E: 0, DP: 0 };
      }
      const t = fldMap[fStr];
      t.players++;
      t.GS += num(r.GS);
      t.Inn3 += ipToThirds(r.Inn, r.Inn_str);
      t.PO += num(r.PO); t.A += num(r.A); t.E += num(r.E); t.DP += num(r.DP);
    });

    const finalizeFld = (t) => {
      const Ch = t.PO + t.A + t.E;
      const Inn = t.Inn3 / 3;
      const FLD_PCT = Ch > 0 ? (t.PO + t.A) / Ch : null;
      const RF9 = Inn > 0 ? ((t.PO + t.A) * 9) / Inn : null;
      const RFG = t.G > 0 ? (t.PO + t.A) / t.G : null;
      return { ...t, Ch, Inn, Inn_str: thirdsToIpStr(t.Inn3), FLD_PCT, RF9, RFG };
    };

    const fldRows = Object.values(fldMap).map(finalizeFld).sort((a, b) => (b.FLD_PCT || 0) - (a.FLD_PCT || 0));
    const fldSum = { fid: "", name: "League Totals", abbr: "", lg: lf === "ALL" ? "MLB" : lf, G: 0, players: 0, GS: 0, Inn3: 0, PO: 0, A: 0, E: 0, DP: 0 };
    fldRows.forEach(r => {
      ["G", "players", "GS", "Inn3", "PO", "A", "E", "DP"].forEach(k => { fldSum[k] += num(r[k]); });
    });
    const fldTotal = finalizeFld(fldSum);

    return { batRows, batTotal, pitRows, pitTotal, fldRows, fldTotal };
  }

  function buildTeamStatsTable(tableId, cols, rows, totalRow) {
    const st = STATE.sortState[tableId];
    const sorted = rows.slice();
    if (st && st.key) {
      const mult = st.dir === "asc" ? 1 : -1;
      sorted.sort((a, b) => {
        const av = a[st.key], bv = b[st.key];
        if (typeof av === "string" || typeof bv === "string") return String(av || "").localeCompare(String(bv || "")) * mult;
        const an = hasVal(av) ? Number(av) : -1e15;
        const bn = hasVal(bv) ? Number(bv) : -1e15;
        return (an - bn) * mult;
      });
    }
    const thead = `<thead><tr>${cols.map(c => {
      const arrow = st && st.key === c.key ? (st.dir === "asc" ? " ▲" : " ▼") : "";
      const cls = [c.align === "left" ? "left" : (c.align === "center" ? "center" : ""), "sortable"].filter(Boolean).join(" ");
      return `<th class="${cls}" data-table="${tableId}" data-key="${c.key}">${esc(c.label)}${arrow}</th>`;
    }).join("")}</tr></thead>`;

    // Find single-category leaders for Black Ink bolding (only non-name columns)
    const leaders = {};
    cols.forEach(c => {
      if (!c.leader) return;
      let best = c.leader === "min" ? 1e15 : -1e15;
      let count = 0;
      sorted.forEach(r => {
        const v = r[c.key];
        if (!hasVal(v) || !isFinite(Number(v))) return;
        const nv = Number(v);
        if (c.leader === "min" ? (nv < best - 1e-9) : (nv > best + 1e-9)) {
          best = nv; count = 1;
        } else if (Math.abs(nv - best) <= 1e-9) {
          count++;
        }
      });
      if (count > 0 && isFinite(best)) leaders[c.key] = best;
    });

    const tbody = sorted.map(r => `<tr>${cols.map(c => {
      const alignCls = c.align === "left" ? "left" : (c.align === "center" ? "center" : "");
      const rawVal = c.render ? c.render(r) : (hasVal(r[c.key]) ? esc(r[c.key]) : "—");
      const v = r[c.key];
      const isLead = c.leader && hasVal(v) && leaders[c.key] !== undefined && Math.abs(Number(v) - leaders[c.key]) <= 1e-9;
      return `<td class="${[alignCls, isLead ? "bold" : ""].filter(Boolean).join(" ")}">${rawVal}</td>`;
    }).join("")}</tr>`).join("");

    const tfoot = totalRow ? `<tfoot><tr class="totals-row">${cols.map(c => {
      const alignCls = c.align === "left" ? "left" : (c.align === "center" ? "center" : "");
      const val = c.renderTotal ? c.renderTotal(totalRow) : (c.render ? c.render(totalRow) : (hasVal(totalRow[c.key]) ? esc(totalRow[c.key]) : "—"));
      return `<td class="${[alignCls, "bold"].filter(Boolean).join(" ")}">${val}</td>`;
    }).join("")}</tr></tfoot>` : "";

    return `<div class="table-wrap"><table class="stats" id="${tableId}">${thead}<tbody>${tbody}</tbody>${tfoot}</table></div>`;
  }

  async function renderSeasonDetail(seasonNum) {
    const s = Number(seasonNum);
    const [sd, bsSd] = await Promise.all([
      ensureSeasonLoaded(s),
      s >= 68 ? ensureBoxscoresLoaded(s) : Promise.resolve(null),
    ]);
    if (!sd) return `<div class="empty-note">Season ${s} is not loaded.</div>`;

    const lf = STATE.leagueFilter;
    const bsPlayersSd = (bsSd && bsSd.players) ? bsSd.players : null;
    const batAll = (sd.batting || [])
      .filter(r => lf === "ALL" || r.lg === lf)
      .map(r => bsPlayersSd ? bsApplyBatOverlay(r, bsFindPlayerRecord(bsPlayersSd, "batting", r.player, r.pid, slugify(r.player), r.team)) : r);
    const pitAll = (sd.pitching || [])
      .filter(r => lf === "ALL" || r.lg === lf)
      .map(r => bsPlayersSd ? bsApplyPitOverlay(r, bsFindPlayerRecord(bsPlayersSd, "pitching", r.player, r.pid, slugify(r.player), r.team)) : r);
    const fldAll = (sd.fielding || [])
      .filter(r => lf === "ALL" || r.lg === lf)
      .map(r => bsPlayersSd ? bsApplyFldOverlay(r, bsFindPlayerRecord(bsPlayersSd, "fielding", r.player, r.pid, slugify(r.player), r.team)) : r);
    const mvSd = bsBuildMergedSeasonView(sd, bsPlayersSd);
    const lgt = (bsPlayersSd ? bsGetLeagueTotals(bsPlayersSd) : null) || getLeagueTotals(batAll, pitAll);
    const byDiv = getStandingsByDiv({ teams: mvSd.teams });

    const tabs = ["standings", "teams", "batting", "pitching", "fielding"];
    const tabLabels = { standings: "Standings", teams: "Team Stats", batting: "Batting", pitching: "Pitching", fielding: "Fielding" };
    const boxIndexLink = s >= 68
      ? `<a href="#/boxes/${s}" class="pill-btn" style="text-decoration:none;margin-left:6px;">Box Scores</a>`
      : "";
    const pillHtml = `
      <div class="pill-nav" style="justify-content:space-between;">
        <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
          ${tabs.map(k => `<button type="button" class="pill-btn${STATE.seasonTab === k ? " active" : ""}" data-season-tab="${k}">${tabLabels[k]}</button>`).join("")}
          ${boxIndexLink}
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          ${["ALL", "AL", "NL"].map(lg => `<button type="button" class="pill-btn${lf === lg ? " active" : ""}" data-lg-filter="${lg}">${lg === "ALL" ? "MLB" : lg}</button>`).join("")}
        </div>
      </div>`;

    let bodyHtml = "";
    if (STATE.seasonTab === "standings") {
      const showAL = lf === "ALL" || lf === "AL";
      const showNL = lf === "ALL" || lf === "NL";
      if (showAL) bodyHtml += `<h2 class="section-title">American League</h2><div class="standings-grid">${DIV_ORDER_AL.map(d => renderDivisionCard(d, byDiv[d], s)).join("")}</div>`;
      if (showNL) bodyHtml += `<h2 class="section-title">National League</h2><div class="standings-grid">${DIV_ORDER_NL.map(d => renderDivisionCard(d, byDiv[d], s)).join("")}</div>`;
      if (bsSd && (bsSd.players || bsSd.summary)) {
        const bsTeamsRaw = bsGetMergedSource(bsSd, "teams");
        const bsTeamRows = [];
        if (Array.isArray(bsTeamsRaw)) {
          bsTeamsRaw.forEach(t => bsTeamRows.push(t));
        } else if (bsTeamsRaw && typeof bsTeamsRaw === "object") {
          Object.entries(bsTeamsRaw).forEach(([k, v]) => bsTeamRows.push(Object.assign({ _k: k }, v)));
        }
        if (bsTeamRows.length) {
          const normTmRows = bsTeamRows.map(tr => {
            const fId = tr.fid !== undefined ? String(tr.fid) : String(tr._k || "");
            const ab = tr.abbr || tr.tm || getCanonicalAbbr(fId, "");
            const rs = bsPick(tr, ["rs", "RS", "r"]);
            const ra = bsPick(tr, ["ra", "RA"]);
            const diff = (hasVal(rs) && hasVal(ra)) ? (num(rs) - num(ra)) : null;
            let pythPct = null;
            if (hasVal(rs) && hasVal(ra) && (num(rs) > 0 || num(ra) > 0)) {
              const r2 = Math.pow(num(rs), 1.83), ra2 = Math.pow(num(ra), 1.83);
              pythPct = r2 / (r2 + ra2);
            }
            return {
              fid: fId,
              team: tr.team || tr.name || ab || fId,
              rs: hasVal(rs) ? num(rs) : null,
              ra: hasVal(ra) ? num(ra) : null,
              diff,
              pyth: pythPct,
              home: (tr.home_w !== undefined && tr.home_l !== undefined) ? `${tr.home_w}-${tr.home_l}` : bsFmtSplitWL(tr.home || (tr.splits && tr.splits.home)),
              away: (tr.away_w !== undefined && tr.away_l !== undefined) ? `${tr.away_w}-${tr.away_l}` : bsFmtSplitWL(tr.away || (tr.splits && tr.splits.away)),
              one_run: (tr.one_run_w !== undefined && tr.one_run_l !== undefined) ? `${tr.one_run_w}-${tr.one_run_l}` : bsFmtSplitWL(tr.one_run || tr["1_run"] || (tr.splits && tr.splits.one_run)),
              extra_inn: (tr.extra_w !== undefined && tr.extra_l !== undefined) ? `${tr.extra_w}-${tr.extra_l}` : bsFmtSplitWL(tr.extra_inn || tr.extras || (tr.splits && tr.splits.extra_inn)),
            };
          });
          const bsTmCols = [
            { key: "team", label: "Team", align: "left", render: r => r.fid ? `<a href="#/teams/${esc(r.fid)}/${s}">${esc(r.team)}</a>` : esc(r.team) },
            { key: "rs", label: "RS", render: r => hasVal(r.rs) ? fmtInt(r.rs) : "—" },
            { key: "ra", label: "RA", render: r => hasVal(r.ra) ? fmtInt(r.ra) : "—" },
            { key: "diff", label: "Diff", render: r => hasVal(r.diff) ? `${r.diff > 0 ? "+" : ""}${fmtInt(r.diff)}` : "—" },
            { key: "pyth", label: "Pyth W-L%", render: r => hasVal(r.pyth) ? fmtRate(r.pyth, 3) : "—" },
            { key: "home", label: "Home", align: "center" },
            { key: "away", label: "Away", align: "center" },
            { key: "one_run", label: "1-Run", align: "center" },
            { key: "extra_inn", label: "Extra-Inn", align: "center" },
          ];
          bodyHtml += `<h2 class="section-title">Team Splits &amp; Run Differential</h2>${buildSortableTable(`bs-sd-tm-${s}`, bsTmCols, normTmRows)}`;
        }
        const sdPf = bsGetParkFactors(bsSd);
        if (sdPf.length) {
          const pfCols = [
            { key: "ballpark", label: "Ballpark", align: "left", bold: true },
            { key: "team", label: "Team", align: "left", render: r => r.fid ? `<a href="#/teams/${esc(r.fid)}/${s}">${esc(r.team || "—")}</a>` : esc(r.team || "—") },
            { key: "games", label: "G", render: r => hasVal(r.games) ? fmtInt(r.games) : "—" },
            { key: "R", label: "PF R", render: r => hasVal(r.R) ? fmtInt(r.R) : "—" },
            { key: "HR", label: "PF HR", render: r => hasVal(r.HR) ? fmtInt(r.HR) : "—" },
            { key: "B2", label: "PF 2B", render: r => hasVal(r.B2) ? fmtInt(r.B2) : "—" },
            { key: "B3", label: "PF 3B", render: r => hasVal(r.B3) ? fmtInt(r.B3) : "—" },
          ];
          bodyHtml += `<h2 class="section-title">Park Factors</h2>${buildSortableTable(`bs-sd-pf-${s}`, pfCols, sdPf)}`;
        }
      }
    } else if (STATE.seasonTab === "teams") {
      const ts = computeYearlyTeamStats(sd, s, lf);
      const tmLink = (r) => `<a href="#/teams/${esc(r.fid)}/${s}">${esc(r.name)}</a>`;
      const tmBatCols = [
        { key: "name", label: "Tm", align: "left", render: tmLink, renderTotal: () => "League Totals / Avg" },
        { key: "lg", label: "Lg", align: "center" },
        { key: "players", label: "#Bat" },
        { key: "batAge", label: "BatAge", render: r => hasVal(r.batAge) ? fmtDec(r.batAge, 1) : "—" },
        { key: "RG", label: "R/G", leader: "max", render: r => fmtDec(r.RG, 2) },
        { key: "G", label: "G", render: r => fmtInt(r.G) },
        { key: "PA", label: "PA", leader: "max", render: r => fmtInt(r.PA) },
        { key: "AB", label: "AB", leader: "max", render: r => fmtInt(r.AB) },
        { key: "R", label: "R", leader: "max", render: r => fmtInt(r.R) },
        { key: "H", label: "H", leader: "max", render: r => fmtInt(r.H) },
        { key: "2B", label: "2B", leader: "max", render: r => fmtInt(r["2B"]) },
        { key: "3B", label: "3B", leader: "max", render: r => fmtInt(r["3B"]) },
        { key: "HR", label: "HR", leader: "max", render: r => fmtInt(r.HR) },
        { key: "RBI", label: "RBI", leader: "max", render: r => fmtInt(r.RBI) },
        { key: "SB", label: "SB", leader: "max", render: r => fmtInt(r.SB) },
        { key: "CS", label: "CS", render: r => fmtInt(r.CS) },
        { key: "BB", label: "BB", leader: "max", render: r => fmtInt(r.BB) },
        { key: "SO", label: "SO", render: r => fmtInt(r.SO) },
        { key: "BA", label: "BA", leader: "max", render: r => fmtRate(r.BA, 3) },
        { key: "OBP", label: "OBP", leader: "max", render: r => fmtRate(r.OBP, 3) },
        { key: "SLG", label: "SLG", leader: "max", render: r => fmtRate(r.SLG, 3) },
        { key: "OPS", label: "OPS", leader: "max", render: r => fmtRate(r.OPS, 3) },
        { key: "OPS_PLUS", label: "OPS+", leader: "max", render: r => hasVal(r.OPS_PLUS) ? fmtInt(r.OPS_PLUS) : "—" },
        { key: "rOBA", label: "rOBA", leader: "max", render: r => fmtRate(r.rOBA, 3) },
        { key: "Rbat_PLUS", label: "Rbat+", leader: "max", render: r => hasVal(r.Rbat_PLUS) ? fmtInt(r.Rbat_PLUS) : "—" },
        { key: "TB", label: "TB", leader: "max", render: r => fmtInt(r.TB) },
        { key: "WAR", label: "WAR", leader: "max", render: r => fmtDec(r.WAR, 1) },
      ];
      const tmPitCols = [
        { key: "name", label: "Tm", align: "left", render: tmLink, renderTotal: () => "League Totals / Avg" },
        { key: "lg", label: "Lg", align: "center" },
        { key: "players", label: "#P" },
        { key: "pAge", label: "PAge", render: r => hasVal(r.pAge) ? fmtDec(r.pAge, 1) : "—" },
        { key: "RAG", label: "RA/G", leader: "min", render: r => fmtDec(r.RAG, 2) },
        { key: "W", label: "W", leader: "max", render: r => fmtInt(r.W) },
        { key: "L", label: "L", render: r => fmtInt(r.L) },
        { key: "WL_PCT", label: "W-L%", leader: "max", render: r => fmtRate(r.WL_PCT, 3) },
        { key: "ERA", label: "ERA", leader: "min", render: r => fmtDec(r.ERA, 2) },
        { key: "G", label: "G", render: r => fmtInt(r.G) },
        { key: "CG", label: "CG", leader: "max", render: r => fmtInt(r.CG) },
        { key: "SHO", label: "SHO", leader: "max", render: r => fmtInt(r.SHO) },
        { key: "SV", label: "SV", leader: "max", render: r => fmtInt(r.SV) },
        { key: "IP", label: "IP", leader: "max", render: r => r.IP_str },
        { key: "H", label: "H", leader: "min", render: r => fmtInt(r.H) },
        { key: "R", label: "R", leader: "min", render: r => fmtInt(r.R) },
        { key: "ER", label: "ER", leader: "min", render: r => fmtInt(r.ER) },
        { key: "HR", label: "HR", leader: "min", render: r => fmtInt(r.HR) },
        { key: "BB", label: "BB", leader: "min", render: r => fmtInt(r.BB) },
        { key: "SO", label: "SO", leader: "max", render: r => fmtInt(r.SO) },
        { key: "HBP", label: "HBP", render: r => fmtInt(r.HBP) },
        { key: "ERA_PLUS", label: "ERA+", leader: "max", render: r => hasVal(r.ERA_PLUS) ? fmtInt(r.ERA_PLUS) : "—" },
        { key: "FIP", label: "FIP", leader: "min", render: r => fmtDec(r.FIP, 2) },
        { key: "WHIP", label: "WHIP", leader: "min", render: r => fmtDec(r.WHIP, 3) },
        { key: "H9", label: "H9", leader: "min", render: r => fmtDec(r.H9, 1) },
        { key: "HR9", label: "HR9", leader: "min", render: r => fmtDec(r.HR9, 1) },
        { key: "BB9", label: "BB9", leader: "min", render: r => fmtDec(r.BB9, 1) },
        { key: "SO9", label: "SO9", leader: "max", render: r => fmtDec(r.SO9, 1) },
        { key: "SOBB", label: "SO/BB", leader: "max", render: r => fmtDec(r.SOBB, 2) },
        { key: "WAR", label: "WAR", leader: "max", render: r => fmtDec(r.WAR, 1) },
      ];
      const tmFldCols = [
        { key: "name", label: "Tm", align: "left", render: tmLink, renderTotal: () => "League Totals / Avg" },
        { key: "lg", label: "Lg", align: "center" },
        { key: "players", label: "#Fld" },
        { key: "G", label: "G", render: r => fmtInt(r.G) },
        { key: "GS", label: "GS", render: r => fmtInt(r.GS) },
        { key: "Inn", label: "Inn", leader: "max", render: r => r.Inn_str },
        { key: "Ch", label: "Ch", leader: "max", render: r => fmtInt(r.Ch) },
        { key: "PO", label: "PO", leader: "max", render: r => fmtInt(r.PO) },
        { key: "A", label: "A", leader: "max", render: r => fmtInt(r.A) },
        { key: "E", label: "E", leader: "min", render: r => fmtInt(r.E) },
        { key: "DP", label: "DP", leader: "max", render: r => fmtInt(r.DP) },
        { key: "FLD_PCT", label: "Fld%", leader: "max", render: r => fmtRate(r.FLD_PCT, 3) },
        { key: "RF9", label: "RF/9", leader: "max", render: r => fmtDec(r.RF9, 2) },
        { key: "RFG", label: "RF/G", leader: "max", render: r => fmtDec(r.RFG, 2) },
      ];
      const lgLabel = lf === "ALL" ? "MLB" : lf;
      bodyHtml += `<h2 class="section-title">Team Standard Batting (${lgLabel})</h2>${buildTeamStatsTable(`tmbat-${s}-${lf}`, tmBatCols, ts.batRows, ts.batTotal)}`;
      bodyHtml += `<h2 class="section-title">Team Standard Pitching (${lgLabel})</h2>${buildTeamStatsTable(`tmpit-${s}-${lf}`, tmPitCols, ts.pitRows, ts.pitTotal)}`;
      bodyHtml += ts.fldRows.length
        ? `<h2 class="section-title">Team Standard Fielding (${lgLabel})</h2>${buildTeamStatsTable(`tmfld-${s}-${lf}`, tmFldCols, ts.fldRows, ts.fldTotal)}`
        : `<h2 class="section-title">Team Standard Fielding (${lgLabel})</h2><div class="empty-note">Fielding totals not yet loaded for Season ${s}.</div>`;
      bodyHtml += `<div class="bref-ink-legend"><strong>Bold</strong> indicates league leader in that category.</div>`;
    } else if (STATE.seasonTab === "batting") {
      bodyHtml += `<h2 class="section-title">Standard Batting (${lf === "ALL" ? "MLB" : lf})</h2>${buildSortableTable(`sb-${s}-${lf}`, batStdCols(true), batAll)}`;
    } else if (STATE.seasonTab === "pitching") {
      bodyHtml += `<h2 class="section-title">Standard Pitching (${lf === "ALL" ? "MLB" : lf})</h2>${buildSortableTable(`sp-${s}-${lf}`, pitStdCols(true), pitAll)}`;
    } else if (STATE.seasonTab === "fielding") {
      bodyHtml += `<h2 class="section-title">Standard Fielding (${lf === "ALL" ? "MLB" : lf})</h2>`;
      bodyHtml += fldAll.length ? buildSortableTable(`sf-${s}-${lf}`, fldStdCols(true), fldAll) : `<div class="empty-note">Fielding totals not yet loaded for Season ${s}.</div>`;
    }

    return `
      <h1 class="page-title">Season ${s} Summary</h1>
      <div class="stats-pullout">
        <div class="sp-label">${lf === "ALL" ? "MLB" : lf}<br>S${s}</div>
        <div class="sp-items">
          <div class="sp-cell"><div class="sp-k">BA</div><div class="sp-v">${fmtRate(lgt.ba, 3)}</div></div>
          <div class="sp-cell"><div class="sp-k">OBP</div><div class="sp-v">${fmtRate(lgt.obp, 3)}</div></div>
          <div class="sp-cell"><div class="sp-k">SLG</div><div class="sp-v">${fmtRate(lgt.slg, 3)}</div></div>
          <div class="sp-cell"><div class="sp-k">OPS</div><div class="sp-v">${fmtRate(lgt.ops, 3)}</div></div>
          <div class="sp-cell"><div class="sp-k">HR</div><div class="sp-v">${fmtInt(lgt.hr)}</div></div>
          <div class="sp-cell"><div class="sp-k">ERA</div><div class="sp-v">${fmtDec(lgt.era, 2)}</div></div>
          <div class="sp-cell"><div class="sp-k">WHIP</div><div class="sp-v">${fmtDec(lgt.whip, 2)}</div></div>
          <div class="sp-cell"><div class="sp-k">SO</div><div class="sp-v">${fmtInt(lgt.pso)}</div></div>
        </div>
      </div>
      ${pillHtml}
      ${bodyHtml}
    `;
  }

  async function renderLeaders(seasonArg) {
    const s = seasonArg ? Number(seasonArg) : STATE.activeSeason;
    const sd = await ensureSeasonLoaded(s);
    if (!sd) return `<div class="empty-note">Season ${s} is not loaded.</div>`;

    const lf = STATE.leagueFilter;
    const L = computeLeaders(sd.batting || [], sd.pitching || [], lf);
    const pillHtml = `
      <div class="pill-nav">
        ${["ALL", "AL", "NL"].map(lg => `<button type="button" class="pill-btn${lf === lg ? " active" : ""}" data-lg-filter="${lg}">${lg === "ALL" ? "MLB" : lg}</button>`).join("")}
      </div>`;

    const fullCard = (title, rows, key, fmt) => {
      const trs = rows.slice(0, 10).map((r, i) => `
        <tr>
          <td class="rank">${i + 1}.</td>
          <td class="left"><a href="#/players/${slugify(r.player)}">${esc(r.player)}</a> <span style="color:#666;font-size:10px;">${esc(r.team)}</span></td>
          <td class="bold">${fmt(r[key])}</td>
        </tr>`).join("");
      return `<div class="card" style="margin-bottom:0;"><h3 class="card-title">${esc(title)}</h3><table class="mini"><tbody>${trs || `<tr><td colspan="3" class="left">—</td></tr>`}</tbody></table></div>`;
    };

    return `
      <h1 class="page-title">Season ${s} Leaders (${lf === "ALL" ? "MLB" : lf})</h1>
      <p style="margin:0 0 8px;color:#555;font-size:12px;">Qualifiers: ${L.qualAB}+ AB for rate batting stats, ${L.qualIP}+ IP for rate pitching stats.</p>
      ${pillHtml}
      <h2 class="section-title">Batting Leaders</h2>
      <div class="leaders-grid">
        ${fullCard("Batting Average", L.ba, "AVG", v => fmtRate(v, 3))}
        ${fullCard("On-Base %", L.obp, "OBP", v => fmtRate(v, 3))}
        ${fullCard("Slugging %", L.slg, "SLG", v => fmtRate(v, 3))}
        ${fullCard("OPS", L.ops, "OPS", v => fmtRate(v, 3))}
        ${fullCard("Home Runs", L.hr, "HR", fmtInt)}
        ${fullCard("Runs Batted In", L.rbi, "RBI", fmtInt)}
        ${fullCard("Hits", L.h, "H", fmtInt)}
        ${fullCard("Runs Scored", L.r, "R", fmtInt)}
        ${fullCard("Doubles", L.b2, "2B", fmtInt)}
        ${fullCard("Triples", L.b3, "3B", fmtInt)}
        ${fullCard("Stolen Bases", L.sb, "SB", fmtInt)}
        ${fullCard("Bases on Balls", L.bb, "BB", fmtInt)}
      </div>
      <h2 class="section-title">Pitching Leaders</h2>
      <div class="leaders-grid">
        ${fullCard("Wins", L.w, "W", fmtInt)}
        ${fullCard("ERA", L.era, "ERA", v => fmtDec(v, 2))}
        ${fullCard("WHIP", L.whip, "WHIP", v => fmtDec(v, 2))}
        ${fullCard("Strikeouts", L.so, "SO", fmtInt)}
        ${fullCard("Saves", L.sv, "SV", fmtInt)}
        ${fullCard("Innings Pitched", L.ip, "IP_str", v => esc(v || "—"))}
        ${fullCard("Complete Games", L.cg, "CG", fmtInt)}
        ${fullCard("Shutouts", L.sho, "SHO", fmtInt)}
      </div>
    `;
  }

  /* ---------------- Leaders & Records Engine (Dynamic) ---------------- */
  function computeRecordsData(lgFilter, fidFilter) {
    const cacheKey = `${STATE.dataVersion}|${lgFilter}|${fidFilter}`;
    if (STATE.recordsCache[cacheKey]) return STATE.recordsCache[cacheKey];

    const seasons = Object.keys(STATE.seasonsCache).map(Number).sort((a, b) => a - b);
    const keep = (r) => {
      if (lgFilter !== "ALL" && r.lg !== lgFilter) return false;
      if (fidFilter !== "ALL" && String(r.fid) !== String(fidFilter)) return false;
      return true;
    };

    const seasonBat = [];
    const seasonPit = [];
    const seasonFld = [];
    const careerBatMap = {};
    const careerPitMap = {};
    const careerFldMap = {};

    const calcWobaRec = (h, b2, b3, hr, bb, ibb, hbp, ab, sf) => {
      const s1 = Math.max(0, h - b2 - b3 - hr);
      const ubb = Math.max(0, bb - ibb);
      const den = ab + ubb + sf + hbp;
      return den > 0 ? (0.69 * ubb + 0.72 * hbp + 0.89 * s1 + 1.27 * b2 + 1.62 * b3 + 2.10 * hr) / den : null;
    };

    seasons.forEach(s => {
      const sd = STATE.seasonsCache[s];
      const ctx = computeSeasonLeagueContext(s);
      // Compute league-season wOBA (linear weights) per league matching renderTeamSeason()
      const lgWobaAcc = { AL: [0, 0], NL: [0, 0], ALL: [0, 0] };
      (sd.batting || []).forEach(r => {
        const ab = num(r.AB), h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
        const bb = num(r.BB), ibb = num(r.IBB), hbp = num(r.HBP), sf = num(r.SF);
        const s1 = Math.max(0, h - b2 - b3 - hr), ubb = Math.max(0, bb - ibb);
        const n = 0.69 * ubb + 0.72 * hbp + 0.89 * s1 + 1.27 * b2 + 1.62 * b3 + 2.10 * hr;
        const d = ab + ubb + sf + hbp;
        const lgK = String(r.lg || "").toUpperCase() === "NL" ? "NL" : "AL";
        lgWobaAcc[lgK][0] += n; lgWobaAcc[lgK][1] += d;
        lgWobaAcc.ALL[0] += n; lgWobaAcc.ALL[1] += d;
      });
      const getLgWoba = (lgK) => {
        const a = lgWobaAcc[lgK] && lgWobaAcc[lgK][1] > 0 ? lgWobaAcc[lgK] : lgWobaAcc.ALL;
        return a[1] > 0 ? a[0] / a[1] : 0.315;
      };

      // Batting
      (sd.batting || []).forEach(r => {
        if (!keep(r)) return;
        const g = num(r.G), ab = num(r.AB), h = num(r.H), b2 = num(r["2B"]), b3 = num(r["3B"]), hr = num(r.HR);
        const bb = num(r.BB), ibb = hasVal(r.IBB) ? num(r.IBB) : 0, so = num(r.SO), sb = num(r.SB);
        const hbp = hasVal(r.HBP) ? num(r.HBP) : 0, sf = hasVal(r.SF) ? num(r.SF) : 0, sh = hasVal(r.SH) ? num(r.SH) : 0;
        const pa = hasVal(r.PA) ? num(r.PA) : (ab + bb + hbp + sf + sh);
        const tb = h + b2 + 2 * b3 + 3 * hr;
        const rVal = hasVal(r.R) ? num(r.R) : null;
        const rbi = hasVal(r.RBI) ? num(r.RBI) : null;
        const cs = hasVal(r.CS) ? num(r.CS) : null;
        const avg = ab > 0 ? h / ab : null;
        const obpDen = ab + bb + hbp + sf;
        const obp = obpDen > 0 ? (h + bb + hbp) / obpDen : null;
        const slg = ab > 0 ? tb / ab : null;
        const ops = (obp !== null && slg !== null) ? obp + slg : null;
        const iso = (slg !== null && avg !== null) ? slg - avg : null;
        const babipDen = ab - so - hr + sf;
        const babip = babipDen > 0 ? (h - hr) / babipDen : null;
        const bbPct = pa > 0 ? (bb / pa) * 100 : null;
        const kPct = pa > 0 ? (so / pa) * 100 : null;
        const lgK = String(r.lg || "").toUpperCase() === "NL" ? "NL" : "AL";
        const lgB = (ctx.byLg && ctx.byLg[lgK] && ctx.byLg[lgK].bat && ctx.byLg[lgK].bat.obp > 0) ? ctx.byLg[lgK].bat : { obp: ctx.lgOBP || 0.320, slg: ctx.lgSLG || 0.400 };
        const opsPlus = (obp !== null && slg !== null && lgB.obp > 0 && lgB.slg > 0) ? Math.round(100 * ((obp / lgB.obp) + (slg / lgB.slg) - 1)) : null;
        const roba = calcWobaRec(h, b2, b3, hr, bb, ibb, hbp, ab, sf);
        const lgWoba = getLgWoba(lgK);
        const rbatPlus = (roba !== null && lgWoba > 0) ? Math.round(100 * (roba / lgWoba)) : null;
        const war = (obp !== null && slg !== null && pa > 0) ? ((((obp - lgB.obp) * 1.15 + (slg - lgB.slg) * 0.65) * pa) + (pa / 600) * 20) / 10 : null;
        const slug = slugify(r.player);

        seasonBat.push({
          player: r.player, slug, team: r.team, fid: r.fid, season: s, meta: `${r.team} · S${s}`,
          G: g, PA: pa, AB: ab, R: rVal, H: h, "2B": b2, "3B": b3, HR: hr, RBI: rbi,
          SB: sb, CS: cs, BB: bb, SO: so, TB: tb,
          AVG: avg, OBP: obp, SLG: slg, OPS: ops, ISO: iso, BABIP: babip,
          OPS_PLUS: opsPlus, ROBA: roba, RBAT_PLUS: rbatPlus, WAR: war,
          BB_PCT: bbPct, K_PCT: kPct,
        });

        let c = careerBatMap[slug];
        if (!c) {
          c = careerBatMap[slug] = {
            player: r.player, slug, teams: new Set(), fids: new Set(), minS: s, maxS: s,
            G: 0, PA: 0, AB: 0, R: 0, hasR: false, H: 0, "2B": 0, "3B": 0, HR: 0,
            RBI: 0, hasRBI: false, SB: 0, CS: 0, hasCS: false, BB: 0, IBB: 0, SO: 0, HBP: 0, SF: 0, TB: 0,
            WAR: 0, wOpsP: 0, wRbatP: 0, wPA: 0,
          };
        }
        c.teams.add(r.team); if (r.fid) c.fids.add(r.fid);
        if (s < c.minS) c.minS = s; if (s > c.maxS) c.maxS = s;
        c.G += g; c.PA += pa; c.AB += ab; c.H += h; c["2B"] += b2; c["3B"] += b3; c.HR += hr;
        c.SB += sb; c.BB += bb; c.IBB += ibb; c.SO += so; c.HBP += hbp; c.SF += sf; c.TB += tb;
        if (war !== null) c.WAR += war;
        if (opsPlus !== null && pa > 0) { c.wOpsP += opsPlus * pa; c.wPA += pa; }
        if (rbatPlus !== null && pa > 0) c.wRbatP += rbatPlus * pa;
        if (rVal !== null) { c.R += rVal; c.hasR = true; }
        if (rbi !== null) { c.RBI += rbi; c.hasRBI = true; }
        if (cs !== null) { c.CS += cs; c.hasCS = true; }
      });

      // Pitching
      (sd.pitching || []).forEach(r => {
        if (!keep(r)) return;
        const g = num(r.G), gs = num(r.GS), w = num(r.W), l = num(r.L), sv = num(r.SV);
        const cg = hasVal(r.CG) ? num(r.CG) : null, sho = hasVal(r.SHO) ? num(r.SHO) : null;
        const ip3 = ipToThirds(r.IP, r.IP_str), ip = ip3 / 3;
        const h = num(r.H), er = num(r.ER), hr = num(r.HR), bb = num(r.BB), so = num(r.SO), hbp = num(r.HBP);
        const qs = hasVal(r.QS) ? num(r.QS) : null;
        const svo = hasVal(r.SVO) ? num(r.SVO) : null;
        const bs = (svo !== null) ? Math.max(0, svo - sv) : null;
        const hld = hasVal(r.HLD) ? num(r.HLD) : null;
        const wlPct = (w + l) > 0 ? w / (w + l) : null;
        const era = ip > 0 ? (er * 9) / ip : null;
        const whip = ip > 0 ? (bb + h) / ip : null;
        const h9 = ip > 0 ? (h * 9) / ip : null;
        const hr9 = ip > 0 ? (hr * 9) / ip : null;
        const k9 = ip > 0 ? (so * 9) / ip : null;
        const bb9 = ip > 0 ? (bb * 9) / ip : null;
        const kbb = bb > 0 ? so / bb : null;
        const lgK = String(r.lg || "").toUpperCase() === "NL" ? "NL" : "AL";
        const lgP = (ctx.byLg && ctx.byLg[lgK] && ctx.byLg[lgK].pit && ctx.byLg[lgK].pit.lgERA > 0) ? ctx.byLg[lgK].pit : { lgERA: ctx.lgERA || 4.00, cFIP: ctx.cFIP || 3.10, lgFIP: ctx.lgFIP || 4.00 };
        const fip = ip > 0 ? (((13 * hr) + (3 * (bb + hbp)) - (2 * so)) / ip) + lgP.cFIP : null;
        const eraPlus = (era !== null && era > 0 && lgP.lgERA > 0) ? Math.round(100 * (lgP.lgERA / era)) : null;
        const war = (fip !== null && ip > 0) ? (((lgP.lgFIP + 1.0 - fip) / 10.0) * (ip / 9.0)) : null;
        const slug = slugify(r.player);

        seasonPit.push({
          player: r.player, slug, team: r.team, fid: r.fid, season: s, meta: `${r.team} · S${s}`,
          W: w, L: l, WL_PCT: wlPct, SV: sv, G: g, GS: gs, CG: cg, SHO: sho,
          IP3: ip3, IP: ip, H: h, ER: er, HR: hr, BB: bb, HBP: hbp, SO: so,
          ERA: era, ERA_PLUS: eraPlus, FIP: fip, WAR: war, WHIP: whip,
          H9: h9, HR9: hr9, K9: k9, BB9: bb9, KBB: kbb,
          QS: qs, SVO: svo, BS: bs, HLD: hld,
        });

        let c = careerPitMap[slug];
        if (!c) {
          c = careerPitMap[slug] = {
            player: r.player, slug, teams: new Set(), fids: new Set(), minS: s, maxS: s,
            W: 0, L: 0, SV: 0, G: 0, GS: 0, CG: 0, hasCG: false, SHO: 0, hasSHO: false,
            IP3: 0, H: 0, ER: 0, HR: 0, BB: 0, HBP: 0, SO: 0,
            WAR: 0, wEraP: 0, wCFip: 0, wIP: 0,
            QS: 0, hasQS: false, SVO: 0, hasSVO: false, BS: 0, hasBS: false, HLD: 0, hasHLD: false,
          };
        }
        c.teams.add(r.team); if (r.fid) c.fids.add(r.fid);
        if (s < c.minS) c.minS = s; if (s > c.maxS) c.maxS = s;
        c.W += w; c.L += l; c.SV += sv; c.G += g; c.GS += gs;
        c.IP3 += ip3; c.H += h; c.ER += er; c.HR += hr; c.BB += bb; c.HBP += hbp; c.SO += so;
        if (war !== null) c.WAR += war;
        if (ip > 0) {
          c.wCFip += lgP.cFIP * ip;
          c.wEraP += (eraPlus !== null ? eraPlus : 100) * ip;
          c.wIP += ip;
        }
        if (cg !== null) { c.CG += cg; c.hasCG = true; }
        if (sho !== null) { c.SHO += sho; c.hasSHO = true; }
        if (qs !== null) { c.QS += qs; c.hasQS = true; }
        if (svo !== null) { c.SVO += svo; c.hasSVO = true; c.BS += bs; c.hasBS = true; }
        if (hld !== null) { c.HLD += hld; c.hasHLD = true; }
      });

      // Fielding (aggregate Totals + Extended CS/SBA per player-season)
      const fMapSeason = {};
      (sd.fielding || []).forEach(r => {
        if (!keep(r)) return;
        const slug = slugify(r.player);
        const key = `${slug}|${r.fid || r.team}`;
        let f = fMapSeason[key];
        if (!f) {
          f = fMapSeason[key] = {
            player: r.player, slug, team: r.team, fid: r.fid, season: s, meta: `${r.team} · S${s}`,
            GP: 0, GS: 0, Inn3: 0, PO: 0, A: 0, E: 0, DP: 0, CS: 0, SBA: 0, hasCS: false,
            PLUS: 0, MINUS: 0, hasPM: false,
          };
        }
        f.GP += hasVal(r.GP) ? num(r.GP) : num(r.G); f.GS += num(r.GS); f.Inn3 += ipToThirds(r.Inn !== undefined ? r.Inn : r.INN, String(r.Inn !== undefined ? r.Inn : (r.INN || "")));
        f.PO += num(r.PO); f.A += num(r.A); f.E += num(r.E); f.DP += num(r.DP);
        const fPm = extractRawPm(r);
        if (fPm.has) { f.PLUS += fPm.plus || 0; f.MINUS += fPm.minus || 0; f.hasPM = true; }
      });
      (sd.fielding_ext || []).forEach(r => {
        if (!keep(r)) return;
        const rp = String(r.pos || r.Pos || r.POS || r.position || r.Position || "").toUpperCase();
        if (rp !== "C") return;
        const slug = slugify(r.player);
        const key = `${slug}|${r.fid || r.team}`;
        let f = fMapSeason[key];
        if (!f) {
          f = fMapSeason[key] = {
            player: r.player, slug, team: r.team, fid: r.fid, season: s, meta: `${r.team} · S${s}`,
            GP: 0, GS: 0, Inn3: 0, PO: 0, A: 0, E: 0, DP: 0, CS: 0, SBA: 0, hasCS: false,
          };
        }
        f.CS += num(r.CS); f.SBA += num(r.SBA); f.hasCS = true;
      });
      Object.values(fMapSeason).forEach(f => {
        const tc = f.PO + f.A + f.E;
        const inn = f.Inn3 / 3;
        f.FLD_PCT = tc > 0 ? (f.PO + f.A) / tc : null;
        f.TC = tc;
        f.RF9 = inn > 0 ? (9 * (f.PO + f.A)) / inn : null;
        f.RFG = f.GP > 0 ? (f.PO + f.A) / f.GP : null;
        f.CS_OUT = f.hasCS ? f.CS : null;
        f.CS_PCT = (f.hasCS && f.SBA > 0) ? f.CS / f.SBA : null;
        if (f.hasPM) {
          const fAdv = calcAdvFld(f.PLUS, f.MINUS);
          f.NET_PM = fAdv.net; f.DRS = fAdv.drs; f.DWAR = fAdv.dwar;
        } else {
          f.PLUS = null; f.MINUS = null; f.NET_PM = null; f.DRS = null; f.DWAR = null;
        }
        seasonFld.push(f);

        let c = careerFldMap[f.slug];
        if (!c) {
          c = careerFldMap[f.slug] = {
            player: f.player, slug: f.slug, teams: new Set(), minS: s, maxS: s,
            GP: 0, GS: 0, Inn3: 0, PO: 0, A: 0, E: 0, DP: 0, CS: 0, SBA: 0, hasCS: false,
            PLUS: 0, MINUS: 0, hasPM: false,
          };
        }
        c.teams.add(f.team); if (s < c.minS) c.minS = s; if (s > c.maxS) c.maxS = s;
        c.GP += f.GP; c.GS += f.GS; c.Inn3 += f.Inn3; c.PO += f.PO; c.A += f.A; c.E += f.E; c.DP += f.DP;
        if (f.hasCS) { c.CS += f.CS; c.SBA += f.SBA; c.hasCS = true; }
        if (f.hasPM) { c.PLUS += f.PLUS; c.MINUS += f.MINUS; c.hasPM = true; }
      });
    });

    const fmtSpan = (c) => c.minS === c.maxS ? `S${c.minS}` : `S${c.minS}–S${c.maxS}`;
    const careerBat = Object.values(careerBatMap).map(c => {
      const avg = c.AB > 0 ? c.H / c.AB : null;
      const obpDen = c.AB + c.BB + c.HBP + c.SF;
      const obp = obpDen > 0 ? (c.H + c.BB + c.HBP) / obpDen : null;
      const slg = c.AB > 0 ? c.TB / c.AB : null;
      const ops = (obp !== null && slg !== null) ? obp + slg : null;
      const iso = (slg !== null && avg !== null) ? slg - avg : null;
      const babipDen = c.AB - c.SO - c.HR + c.SF;
      const babip = babipDen > 0 ? (c.H - c.HR) / babipDen : null;
      const roba = calcWobaRec(c.H, c["2B"], c["3B"], c.HR, c.BB, c.IBB, c.HBP, c.AB, c.SF);
      return {
        player: c.player, slug: c.slug, meta: fmtSpan(c), teams: Array.from(c.teams).join("/"),
        G: c.G, PA: c.PA, AB: c.AB, R: c.hasR ? c.R : null, H: c.H, "2B": c["2B"], "3B": c["3B"], HR: c.HR,
        RBI: c.hasRBI ? c.RBI : null, SB: c.SB, CS: c.hasCS ? c.CS : null, BB: c.BB, SO: c.SO, TB: c.TB,
        AVG: avg, OBP: obp, SLG: slg, OPS: ops, ISO: iso, BABIP: babip,
        OPS_PLUS: c.wPA > 0 ? Math.round(c.wOpsP / c.wPA) : null,
        ROBA: roba,
        RBAT_PLUS: c.wPA > 0 ? Math.round(c.wRbatP / c.wPA) : null,
        WAR: c.WAR,
        BB_PCT: c.PA > 0 ? (c.BB / c.PA) * 100 : null,
        K_PCT: c.PA > 0 ? (c.SO / c.PA) * 100 : null,
      };
    });

    const careerPit = Object.values(careerPitMap).map(c => {
      const ip = c.IP3 / 3;
      const avgCFip = c.wIP > 0 ? c.wCFip / c.wIP : 3.10;
      const fip = ip > 0 ? (((13 * c.HR) + (3 * (c.BB + c.HBP)) - (2 * c.SO)) / ip) + avgCFip : null;
      return {
        player: c.player, slug: c.slug, meta: fmtSpan(c), teams: Array.from(c.teams).join("/"),
        W: c.W, L: c.L, WL_PCT: (c.W + c.L) > 0 ? c.W / (c.W + c.L) : null,
        SV: c.SV, G: c.G, GS: c.GS, CG: c.hasCG ? c.CG : null, SHO: c.hasSHO ? c.SHO : null,
        IP3: c.IP3, IP: ip, H: c.H, ER: c.ER, HR: c.HR, BB: c.BB, SO: c.SO,
        ERA: ip > 0 ? (c.ER * 9) / ip : null,
        ERA_PLUS: c.wIP > 0 ? Math.round(c.wEraP / c.wIP) : null,
        FIP: fip,
        WAR: c.WAR,
        WHIP: ip > 0 ? (c.BB + c.H) / ip : null,
        H9: ip > 0 ? (c.H * 9) / ip : null,
        HR9: ip > 0 ? (c.HR * 9) / ip : null,
        K9: ip > 0 ? (c.SO * 9) / ip : null,
        BB9: ip > 0 ? (c.BB * 9) / ip : null,
        KBB: c.BB > 0 ? c.SO / c.BB : null,
        QS: c.hasQS ? c.QS : null, SVO: c.hasSVO ? c.SVO : null, BS: c.hasBS ? c.BS : null, HLD: c.hasHLD ? c.HLD : null,
      };
    });

    const careerFld = Object.values(careerFldMap).map(c => {
      const tc = c.PO + c.A + c.E;
      const inn = c.Inn3 / 3;
      return {
        player: c.player, slug: c.slug, meta: fmtSpan(c), teams: Array.from(c.teams).join("/"),
        GP: c.GP, GS: c.GS, Inn3: c.Inn3, PO: c.PO, A: c.A, E: c.E, DP: c.DP, TC: tc,
        FLD_PCT: tc > 0 ? (c.PO + c.A) / tc : null,
        RF9: inn > 0 ? (9 * (c.PO + c.A)) / inn : null,
        RFG: c.GP > 0 ? (c.PO + c.A) / c.GP : null,
        CS_OUT: c.hasCS ? c.CS : null,
        CS_PCT: (c.hasCS && c.SBA > 0) ? c.CS / c.SBA : null,
        PLUS: c.hasPM ? c.PLUS : null,
        MINUS: c.hasPM ? c.MINUS : null,
        NET_PM: c.hasPM ? (c.PLUS - c.MINUS) : null,
        DRS: c.hasPM ? (c.PLUS - c.MINUS) * FLD_RUNS_PER_PLAY : null,
        DWAR: c.hasPM ? ((c.PLUS - c.MINUS) * FLD_RUNS_PER_PLAY) / FLD_RUNS_PER_WIN : null,
      };
    });

    const out = { seasonBat, seasonPit, seasonFld, careerBat, careerPit, careerFld, numSeasons: seasons.length };
    STATE.recordsCache[cacheKey] = out;
    return out;
  }

  function getRecordsDefs(isCareer, numSeasons) {
    const batMinPA = isCareer ? (numSeasons >= 4 ? 500 : 150) : 200;
    const pitMinIP3 = isCareer ? (numSeasons >= 4 ? 450 : 120) : 150; // in thirds (150 = 50.0 IP, 450 = 150.0 IP)
    const pitMinDec = isCareer ? 10 : 5;
    const fldMinTC = isCareer ? 150 : 75;
    const csMinSBA = isCareer ? 20 : 10;

    return {
      batting: [
        { key: "WAR", label: "Batting WAR (bWAR)", fmt: v => v.toFixed(1) },
        { key: "OPS_PLUS", label: "OPS+", fmt: fmtInt, qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "ROBA", label: "rOBA (wOBA)", fmt: v => fmtRate(v, 3), qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "RBAT_PLUS", label: "Rbat+", fmt: fmtInt, qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "AVG", label: "Batting Average", fmt: v => fmtRate(v, 3), qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "OBP", label: "On-Base %", fmt: v => fmtRate(v, 3), qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "SLG", label: "Slugging %", fmt: v => fmtRate(v, 3), qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "OPS", label: "OPS", fmt: v => fmtRate(v, 3), qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "ISO", label: "Isolated Power (ISO)", fmt: v => fmtRate(v, 3), qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "BABIP", label: "BABIP", fmt: v => fmtRate(v, 3), qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "HR", label: "Home Runs", fmt: fmtInt },
        { key: "RBI", label: "Runs Batted In", fmt: fmtInt },
        { key: "H", label: "Hits", fmt: fmtInt },
        { key: "R", label: "Runs Scored", fmt: fmtInt },
        { key: "TB", label: "Total Bases", fmt: fmtInt },
        { key: "2B", label: "Doubles", fmt: fmtInt },
        { key: "3B", label: "Triples", fmt: fmtInt },
        { key: "SB", label: "Stolen Bases", fmt: fmtInt },
        { key: "CS", label: "Caught Stealing", fmt: fmtInt },
        { key: "BB", label: "Bases on Balls", fmt: fmtInt },
        { key: "SO", label: "Strikeouts (Bat)", fmt: fmtInt },
        { key: "G", label: "Games Played", fmt: fmtInt },
        { key: "PA", label: "Plate Appearances", fmt: fmtInt },
        { key: "AB", label: "At Bats", fmt: fmtInt },
        { key: "BB_PCT", label: "Walk % (BB%)", fmt: v => fmtDec(v, 1) + "%", qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
        { key: "K_PCT", label: "Strikeout % (K%)", fmt: v => fmtDec(v, 1) + "%", asc: true, qual: r => r.PA >= batMinPA, qLabel: `${batMinPA}+ PA` },
      ],
      pitching: [
        { key: "W", label: "Wins", fmt: fmtInt },
        { key: "L", label: "Losses", fmt: fmtInt },
        { key: "WL_PCT", label: "Win-Loss %", fmt: v => fmtRate(v, 3), qual: r => (r.W + r.L) >= pitMinDec, qLabel: `${pitMinDec}+ dec` },
        { key: "WAR", label: "Pitching WAR (pWAR)", fmt: v => v.toFixed(1) },
        { key: "ERA_PLUS", label: "ERA+", fmt: fmtInt, qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
        { key: "FIP", label: "FIP", fmt: v => fmtDec(v, 2), asc: true, qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
        { key: "ERA", label: "Earned Run Avg (ERA)", fmt: v => fmtDec(v, 2), asc: true, qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
        { key: "WHIP", label: "WHIP", fmt: v => fmtDec(v, 3), asc: true, qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
        { key: "H9", label: "Hits / 9 IP (H9)", fmt: v => fmtDec(v, 1), asc: true, qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
        { key: "HR9", label: "Home Runs / 9 IP (HR9)", fmt: v => fmtDec(v, 1), asc: true, qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
        { key: "SO", label: "Strikeouts", fmt: fmtInt },
        { key: "SV", label: "Saves", fmt: fmtInt },
        { key: "IP3", label: "Innings Pitched", fmt: v => thirdsToIpStr(v) },
        { key: "G", label: "Games Pitched", fmt: fmtInt },
        { key: "GS", label: "Games Started", fmt: fmtInt },
        { key: "CG", label: "Complete Games", fmt: fmtInt },
        { key: "SHO", label: "Shutouts", fmt: fmtInt },
        { key: "QS", label: "Quality Starts", fmt: fmtInt, optional: true },
        { key: "SVO", label: "Save Opportunities", fmt: fmtInt, optional: true },
        { key: "BS", label: "Blown Saves", fmt: fmtInt, optional: true },
        { key: "HLD", label: "Holds", fmt: fmtInt, optional: true },
        { key: "H", label: "Hits Allowed", fmt: fmtInt },
        { key: "ER", label: "Earned Runs", fmt: fmtInt },
        { key: "HR", label: "Home Runs Allowed", fmt: fmtInt },
        { key: "BB", label: "Walks Allowed", fmt: fmtInt },
        { key: "K9", label: "Strikeouts / 9 IP", fmt: v => fmtDec(v, 2), qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
        { key: "BB9", label: "Walks / 9 IP", fmt: v => fmtDec(v, 2), asc: true, qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
        { key: "KBB", label: "K / BB Ratio", fmt: v => fmtDec(v, 2), qual: r => r.IP3 >= pitMinIP3, qLabel: `${Math.floor(pitMinIP3/3)}+ IP` },
      ],
      fielding: [
        { key: "GP", label: "Games Played (Fld)", fmt: fmtInt },
        { key: "GS", label: "Games Started (Fld)", fmt: fmtInt },
        { key: "Inn3", label: "Innings Fielded", fmt: v => thirdsToIpStr(v) },
        { key: "PO", label: "Putouts", fmt: fmtInt },
        { key: "A", label: "Assists", fmt: fmtInt },
        { key: "E", label: "Errors", fmt: fmtInt },
        { key: "DP", label: "Double Plays", fmt: fmtInt },
        { key: "TC", label: "Total Chances (Ch)", fmt: fmtInt },
        { key: "FLD_PCT", label: "Fielding %", fmt: v => fmtRate(v, 3), qual: r => r.TC >= fldMinTC, qLabel: `${fldMinTC}+ TC` },
        { key: "DRS", label: "DRS (Est. Runs Saved)", fmt: v => bsFmtSigned(v, 1), optional: true },
        { key: "DWAR", label: "dWAR (Est. Fld Wins)", fmt: v => bsFmtSigned(v, 1), optional: true },
        { key: "NET_PM", label: "Net +/- Plays", fmt: v => bsFmtSigned(v, 0), optional: true },
        { key: "PLUS", label: "+ Plays", fmt: fmtInt, optional: true },
        { key: "RF9", label: "Range Factor / 9 (RF/9)", fmt: v => fmtDec(v, 2), qual: r => r.Inn3 >= (isCareer ? 600 : 300), qLabel: `${isCareer ? 200 : 100}+ Inn` },
        { key: "RFG", label: "Range Factor / G (RF/G)", fmt: v => fmtDec(v, 2), qual: r => r.GP >= (isCareer ? 100 : 50), qLabel: `${isCareer ? 100 : 50}+ G` },
        { key: "CS_OUT", label: "Catcher CS", fmt: fmtInt, optional: true },
        { key: "CS_PCT", label: "Catcher CS%", fmt: v => fmtRate(v, 3), qual: r => (r.SBA || 0) >= csMinSBA, qLabel: `${csMinSBA}+ SBA`, optional: true },
      ],
    };
  }

  function rankRecordsList(rows, def, useQual, limit) {
    let pool = rows.filter(r => hasVal(r[def.key]));
    if (useQual && def.qual) {
      const qPool = pool.filter(def.qual);
      if (qPool.length >= 3) pool = qPool; // graceful fallback on small franchise samples
    }
    pool.sort((a, b) => {
      const av = num(a[def.key]), bv = num(b[def.key]);
      return def.asc ? av - bv : bv - av;
    });
    return pool.slice(0, limit);
  }

  async function renderFeatsSection(lgFilter, fidFilter) {
    const [paData, fhData, bsFeatsIdx] = await Promise.all([
      ensureHistoryLoaded("player_awards"),
      ensureHistoryLoaded("franchises_history"),
      ensureBoxscoresIndexLoaded(),
    ]);
    const bsFeatSeasons = bsFeatsIdx ? getBoxscoreSeasonsDesc() : [];
    const bsFeatsEntries = [];
    for (const bsS of bsFeatSeasons) {
      const en = await ensureBoxscoresLoaded(bsS);
      if (en && (en.players || en.summary)) bsFeatsEntries.push(en);
    }
    if (!paData || !paData.players || typeof paData.players !== "object") {
      return `<div class="empty-note">No records available.</div>`;
    }

    // Build lookup maps to resolve franchise/user/season -> canonical fid & abbr
    const ownerSeasonToFid = {};
    const teamNameSeasonToFid = {};
    const fidToAbbr = {};
    if (fhData && Array.isArray(fhData.franchises)) {
      fhData.franchises.forEach(rec => {
        if (!rec || rec.fid === undefined) return;
        const fid = String(rec.fid);
        fidToAbbr[fid] = getCanonicalAbbr(fid, rec.current_abbr || "");
        const hist = rec.history_by_season || {};
        Object.keys(hist).forEach(sk => {
          const h = hist[sk];
          if (!h) return;
          if (h.owner) ownerSeasonToFid[`${String(h.owner).toLowerCase()}|${sk}`] = fid;
          if (h.team_name) teamNameSeasonToFid[`${String(h.team_name).toLowerCase()}|${sk}`] = fid;
        });
      });
    }

    const resolveFeatTeam = (a) => {
      const sk = String(Number(a.season || 0));
      let fid = a.fid ? String(a.fid) : null;
      if (!fid && a.user) fid = ownerSeasonToFid[`${String(a.user).toLowerCase()}|${sk}`] || null;
      if (!fid && a.franchise) {
        const fn = String(a.franchise).toLowerCase();
        for (const k of Object.keys(teamNameSeasonToFid)) {
          if (k.endsWith(`|${sk}`) && k.includes(fn)) {
            fid = teamNameSeasonToFid[k];
            break;
          }
        }
      }
      const resFTm = resolveCanonicalTeamForSeason(fid, sk, a.franchise || a.team || "");
      fid = resFTm.fid || fid;
      const abbr = fid ? (fidToAbbr[fid] || "") : "";
      const full = resFTm.name || a.franchise || a.team || abbr || "—";
      return { fid, abbr, full };
    };

    const allPerfect = [], allNoHit = [], allCycles = [], allMaddux = [];
    bsFeatsEntries.forEach(en => {
      bsGetFeatsList(en, en.season).forEach(f => {
        if (lgFilter && lgFilter !== "ALL" && f.lg && f.lg !== lgFilter) return;
        if (fidFilter && fidFilter !== "ALL" && String(f.fid || "") !== String(fidFilter)) return;
        const row = {
          gid: f.gid ? String(f.gid) : "",
          season: f.season,
          date: f.date || "—",
          player: bsCleanPlayerName(f.player),
          slug: slugify(bsCleanPlayerName(f.player)),
          fid: f.fid,
          teamAbbr: f.teamAbbr || f.teamFull,
          teamFull: f.teamFull || f.teamAbbr,
          lg: f.lg || "—",
          opponent: f.opponent || "—",
          score: f.score || "—",
          park: f.park || "—",
          pc: hasVal(f.pc) ? num(f.pc) : null,
          level: f.level || "ML",
          verified: true,
        };
        if (f.kind === "perfect") allPerfect.push(row);
        else if (f.kind === "no_hitter") allNoHit.push(row);
        else if (f.kind === "cycle") allCycles.push(row);
        else if (f.kind === "maddux") allMaddux.push(row);
      });
    });
    Object.values(paData.players).forEach(pl => {
      if (!pl || !Array.isArray(pl.awards)) return;
      pl.awards.forEach(a => {
        if (!a || !a.award) return;
        const low = String(a.award).toLowerCase();
        const isPg = low.includes("perfect game");
        const isNh = !isPg && (low.includes("no-hitter") || low.includes("no hitter"));
        const isCy = low.includes("cycle");
        if (!isPg && !isNh && !isCy) return;
        const rowLg = String(a.league || a.lg || "").toUpperCase();
        if (lgFilter && lgFilter !== "ALL" && rowLg !== lgFilter) return;
        const tm = resolveFeatTeam(a);
        if (fidFilter && fidFilter !== "ALL" && String(tm.fid || "") !== String(fidFilter)) return;
        const rec = {
          season: Number(a.season || 0),
          player: bsCleanPlayerName(pl.name || ""),
          slug: slugify(bsCleanPlayerName(pl.name || "")),
          fid: tm.fid,
          teamAbbr: tm.abbr || tm.full,
          teamFull: tm.full,
          lg: rowLg || "—",
          level: String(a.level || "ML"),
        };
        if (isPg) allPerfect.push(rec);
        else if (isNh) allNoHit.push(rec);
        else if (isCy) allCycles.push(rec);
      });
    });

    const sortFeat = (arr) => arr.sort((a, b) => (b.verified ? 1 : 0) - (a.verified ? 1 : 0) || (b.season - a.season) || String(b.date || "").localeCompare(String(a.date || "")) || a.player.localeCompare(b.player));
    const lvFilter = STATE.featsLevel || "ML";
    const filterByLv = (arr) => lvFilter === "ALL" ? arr.slice() : arr.filter(r => r.level.toUpperCase() === "ML");

    const buildFeatTable = (id, title, allRows) => {
      const shown = sortFeat(filterByLv(allRows));
      const minorCount = allRows.length - allRows.filter(r => r.level.toUpperCase() === "ML").length;
      if (!shown.length) {
        const extra = (lvFilter === "ML" && minorCount > 0) ? ` (${minorCount} in the minors — switch to All Levels to view.)` : "";
        return `<h2 class="section-title">${esc(title)} <span class="sub">0</span></h2><div class="empty-note">None recorded${extra}.</div>`;
      }
      const hasBoxCols = shown.some(r => r.verified);
      const cols = [
        { key: "season", label: "Season", align: "center", render: r => `<a href="#/seasons/${r.season}"><strong>S${r.season}</strong></a>` },
      ];
      if (hasBoxCols) cols.push({ key: "date", label: "Date", align: "center", render: r => r.gid ? `<a href="#/boxes/${r.season}/${esc(r.gid)}">${esc(r.date || "—")}</a>` : esc(r.date || "—") });
      cols.push(
        { key: "player", label: "Player", align: "left", render: r => `<a href="#/players/${esc(r.slug)}"><strong>${esc(r.player)}</strong></a>` },
        {
          key: "teamFull",
          label: "Team",
          align: "left",
          render: r => r.fid
            ? `<a href="#/teams/${esc(r.fid)}/${r.season}" title="${esc(r.teamFull)}">${esc(r.teamAbbr)}</a> <span style="color:#666;font-size:11px;">(${esc(r.teamFull)})</span>`
            : esc(r.teamFull),
        }
      );
      if (hasBoxCols) {
        cols.push(
          { key: "opponent", label: "Opponent", align: "left", render: r => esc(r.opponent || "—") },
          { key: "score", label: "Score", align: "center", render: r => r.gid ? `<a href="#/boxes/${r.season}/${esc(r.gid)}">${esc(r.score || "—")}</a>` : esc(r.score || "—") },
          { key: "park", label: "Park", align: "left", render: r => esc(r.park || "—") },
          { key: "pc", label: "PC", render: r => hasVal(r.pc) ? fmtInt(r.pc) : "—" }
        );
      }
      cols.push(
        { key: "lg", label: "Lg", align: "center" },
        { key: "level", label: "Level", align: "center" }
      );
      return `<h2 class="section-title">${esc(title)} <span class="sub">${shown.length}</span></h2>${buildSortableTable(id, cols, shown)}`;
    };

    const lvToggle = `
      <div class="pill-nav" style="margin:0 0 12px;">
        <span style="font-size:12px;font-weight:700;color:#444;margin-right:6px;align-self:center;">Level:</span>
        <button type="button" class="pill-btn${lvFilter === "ML" ? " active" : ""}" data-feats-level="ML">ML</button>
        <button type="button" class="pill-btn${lvFilter === "ALL" ? " active" : ""}" data-feats-level="ALL">All Levels</button>
      </div>`;

    return `
      ${lvToggle}
      ${buildFeatTable("tbl-feat-pg", "Perfect Games", allPerfect)}
      ${buildFeatTable("tbl-feat-nh", "No-Hitters", allNoHit)}
      ${buildFeatTable("tbl-feat-cy", "Hit for the Cycle", allCycles)}
      ${allMaddux.length ? buildFeatTable("tbl-feat-mx", "Maddux (CG SHO, <100 PC)", allMaddux) : ""}
    `;
  }

  async function renderRecords(fidOverride) {
    await ensureAllSeasonsLoaded();
    if (fidOverride !== undefined && fidOverride !== null) {
      const nextFid = String(fidOverride);
      if (nextFid !== String(STATE.recordsFid || "ALL")) STATE.recordsExpand = null;
      STATE.recordsFid = nextFid;
    }
    const isCareer = STATE.recordsScope === "career";
    const lf = STATE.leagueFilter || "ALL";
    const ff = STATE.recordsFid || "ALL";
    const useQual = !!STATE.recordsQual;

    const data = computeRecordsData(lf, ff);
    const defs = getRecordsDefs(isCareer, data.numSeasons);
    const franchises = toFranchiseArray(STATE.index && STATE.index.franchises).slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    const scopeLabel = isCareer ? "Career" : "Single-Season";
    const frTitle = ff === "ALL" ? "Satchel Paige" : getFranchise(ff).name;

    const controlsHtml = `
      <div class="rec-controls">
        <div class="rec-ctrl-group">
          <label class="rec-lbl">Scope:</label>
          <button type="button" class="pill-btn${STATE.recordsScope === "season" ? " active" : ""}" data-rec-scope="season">Single-Season</button>
          <button type="button" class="pill-btn${STATE.recordsScope === "career" ? " active" : ""}" data-rec-scope="career">Career</button>
          <button type="button" class="pill-btn${STATE.recordsScope === "yearly" ? " active" : ""}" data-rec-scope="yearly">Yearly Leaders</button>
          <button type="button" class="pill-btn${STATE.recordsScope === "feats" ? " active" : ""}" data-rec-scope="feats">Feats</button>
        </div>
        <div class="rec-ctrl-group">
          <label class="rec-lbl">League:</label>
          ${["ALL", "AL", "NL"].map(lg => `<button type="button" class="pill-btn${lf === lg ? " active" : ""}" data-lg-filter="${lg}">${lg === "ALL" ? "All" : lg}</button>`).join("")}
        </div>
        <div class="rec-ctrl-group">
          <label class="rec-lbl" for="rec-fid-select">Franchise:</label>
          <select id="rec-fid-select">
            <option value="ALL"${ff === "ALL" ? " selected" : ""}>All Franchises</option>
            ${franchises.map(f => `<option value="${f.fid}"${String(f.fid) === String(ff) ? " selected" : ""}>${esc(f.name)} (${esc(f.abbr)})</option>`).join("")}
          </select>
        </div>
        <div class="rec-ctrl-group">
          <label style="cursor:pointer;display:flex;align-items:center;gap:4px;">
            <input type="checkbox" id="rec-qual-toggle"${useQual ? " checked" : ""} />
            Qualified only
          </label>
        </div>
      </div>`;

    if (STATE.recordsScope === "yearly") {
      const yrHtml = await renderLeaders(undefined);
      return `<h1 class="page-title">${esc(frTitle)} — Leaders &amp; Records</h1>${controlsHtml}${yrHtml}`;
    }
    if (STATE.recordsScope === "feats") {
      const featsHtml = await renderFeatsSection(lf, ff);
      return `<h1 class="page-title">${esc(frTitle)} — Perfect Games, No-Hitters &amp; Cycles</h1>${controlsHtml}${featsHtml}`;
    }

    // Expanded Top 50 view
    if (STATE.recordsExpand) {
      const { cat, key } = STATE.recordsExpand;
      const defList = defs[cat] || [];
      const def = defList.find(d => d.key === key);
      if (def) {
        const srcRows = cat === "batting"
          ? (isCareer ? data.careerBat : data.seasonBat)
          : (cat === "pitching" ? (isCareer ? data.careerPit : data.seasonPit) : (isCareer ? data.careerFld : data.seasonFld));
        const ranked = rankRecordsList(srcRows, def, useQual, 50);
        const trs = ranked.map((r, i) => `
          <tr>
            <td class="center">${i + 1}</td>
            <td class="left"><a href="#/players/${esc(r.slug)}"><strong>${esc(r.player)}</strong></a></td>
            <td class="left">${esc(isCareer ? (r.teams || r.meta) : r.team)}</td>
            <td class="center">${esc(isCareer ? r.meta : `S${r.season}`)}</td>
            <td class="bold">${def.fmt(r[def.key])}</td>
          </tr>`).join("");
        return `
          <h1 class="page-title">${esc(frTitle)} — ${scopeLabel} ${esc(def.label)} Leaders (Top 50)</h1>
          ${controlsHtml}
          <div style="margin-bottom:8px;"><button type="button" class="btn" data-rec-back="1">&larr; Back to All Records</button></div>
          <div class="table-wrap"><table class="stats"><thead><tr><th class="center">Rk</th><th class="left">Player</th><th class="left">Team(s)</th><th class="center">${isCareer ? "Span" : "Season"}</th><th>${esc(def.label)}</th></tr></thead><tbody>${trs || `<tr><td colspan="5" class="left">No qualifying rows.</td></tr>`}</tbody></table></div>
        `;
      }
    }

    const renderSection = (catKey, title, rows) => {
      const cards = (defs[catKey] || []).map(def => {
        if (def.optional && !rows.some(r => hasVal(r[def.key]) && num(r[def.key]) > 0)) return "";
        const top10 = rankRecordsList(rows, def, useQual, 10);
        if (!top10.length) return "";
        const trs = top10.map((r, i) => `
          <tr>
            <td class="rank">${i + 1}.</td>
            <td class="left"><a href="#/players/${esc(r.slug)}">${esc(r.player)}</a> <span class="rec-meta">(${esc(r.meta)})</span></td>
            <td class="bold">${def.fmt(r[def.key])}</td>
          </tr>`).join("");
        return `<div class="rec-card">
          <h3><span>${esc(def.label)}</span><button type="button" class="rec-more-btn" data-rec-expand="${catKey}|${def.key}">Top 50</button></h3>
          <table class="mini"><tbody>${trs}</tbody></table>
        </div>`;
      }).filter(Boolean).join("");
      if (!cards) return "";
      return `<h2 class="section-title">${esc(title)} <span class="sub">${scopeLabel}${lf !== "ALL" ? ` · ${lf}` : ""}</span></h2><div class="rec-grid">${cards}</div>`;
    };

    const bsRecIdx = await ensureBoxscoresIndexLoaded();
    const bsRecSeasons = bsRecIdx ? getBoxscoreSeasonsDesc() : [];
    const bsRecEntries = [];
    for (const bsS of bsRecSeasons) {
      const en = await ensureBoxscoresLoaded(bsS);
      if (en) bsRecEntries.push(en);
    }
    const bsLeaderSeason = (STATE.bsLeadersSeason && bsRecSeasons.includes(Number(STATE.bsLeadersSeason))) ? Number(STATE.bsLeadersSeason) : (bsRecSeasons[0] || null);
    const bsRecHtml = bsRecEntries.length ? renderBoxscoreRecordsSection(bsRecEntries, lf, ff, bsLeaderSeason, bsRecSeasons) : "";

    const sList = getLoadedSeasonsDesc();
    const spanTxt = sList.length ? `S${sList[sList.length - 1]}–S${sList[0]} (${sList.length} loaded season${sList.length === 1 ? "" : "s"})` : "No seasons loaded";

    return `
      <h1 class="page-title">${esc(frTitle)} Leaders &amp; Records</h1>
      ${controlsHtml}
      ${bsRecHtml}
      ${renderSection("batting", "Batting Leaders & Records", isCareer ? data.careerBat : data.seasonBat)}
      ${renderSection("pitching", "Pitching Leaders & Records", isCareer ? data.careerPit : data.seasonPit)}
      ${renderSection("fielding", "Fielding Leaders & Records", isCareer ? data.careerFld : data.seasonFld)}
    `;
  }

  /* ---------------- S68+ Box-Score + Play-by-Play Foundation (data/boxscores/) ---------------- */
  async function fetchJsonQuiet(url) {
    try {
      const res = await fetch(url);
      if (!res || !res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  function updateLastUpdatedBadge(isoStr) {
    try {
      const el = document.getElementById("last-updated-badge");
      if (!el || !isoStr) return;
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return;
      const prev = el.dataset && el.dataset.ts ? new Date(el.dataset.ts).getTime() : 0;
      if (prev && d.getTime() < prev) return;
      if (el.dataset) el.dataset.ts = d.toISOString();
      const shortDate = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      el.textContent = `Updated ${shortDate}`;
      el.title = `Last updated: ${d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}`;
    } catch (_) {}
  }

  async function ensureBoxscoresIndexLoaded() {
    if (STATE.boxscoresIndexLoaded) return STATE.boxscoresIndex;
    STATE.boxscoresIndexLoaded = true;
    const data = await fetchJsonQuiet("data/boxscores/index.json");
    STATE.boxscoresIndex = (data && typeof data === "object") ? data : null;
    return STATE.boxscoresIndex;
  }

  function getBoxscoreSeasonsDesc() {
    const idx = STATE.boxscoresIndex;
    if (!idx || !Array.isArray(idx.seasons)) return [];
    const nums = idx.seasons.map(item => {
      if (typeof item === "number" || typeof item === "string") return Number(item);
      if (item && typeof item === "object") return Number(item.season || item.year || 0);
      return 0;
    }).filter(n => n > 0 && !isNaN(n));
    return Array.from(new Set(nums)).sort((a, b) => b - a);
  }

  async function ensureBoxscoresLoaded(seasonNum) {
    const s = Number(seasonNum);
    if (!s || isNaN(s) || s < 68) return null;
    if (Object.prototype.hasOwnProperty.call(STATE.boxscoresCache, s)) {
      return STATE.boxscoresCache[s];
    }
    const idx = await ensureBoxscoresIndexLoaded();
    if (idx && Array.isArray(idx.seasons) && idx.seasons.length > 0) {
      const avail = getBoxscoreSeasonsDesc();
      if (avail.length && !avail.includes(s)) {
        STATE.boxscoresCache[s] = null;
        return null;
      }
    }
    const pad = padSeason2(s);
    const [summary, players] = await Promise.all([
      fetchJsonQuiet(`data/boxscores/s${pad}_summary.json`),
      fetchJsonQuiet(`data/boxscores/s${pad}_players.json`),
    ]);
    if (!summary && !players) {
      STATE.boxscoresCache[s] = null;
      return null;
    }
    const entry = { season: s, summary: summary || null, players: players || null };
    if (summary && Array.isArray(summary.rows)) {
      const schema = Array.isArray(summary.schema) ? summary.schema : [
        "gid","date","po","af","hf","ar","hr","ah","hh","ae","he","park","pog_pid","pog","aline","hline","wp","lp","sv"
      ];
      summary._games = summary.rows.map(row => {
        if (!Array.isArray(row)) return row;
        const obj = {};
        for (let i = 0; i < schema.length; i++) obj[schema[i]] = row[i];
        return obj;
      });
    }
    STATE.boxscoresCache[s] = entry;
    if (players && players.generated_at) updateLastUpdatedBadge(players.generated_at);
    return entry;
  }

  async function ensureAllBoxscoresLoaded() {
    await ensureBoxscoresIndexLoaded();
    const seasons = getBoxscoreSeasonsDesc();
    const map = {};
    if (!seasons.length) return map;
    await Promise.all(seasons.map(async s => {
      const entry = await ensureBoxscoresLoaded(s);
      if (entry && entry.players) map[s] = entry;
    }));
    return map;
  }

  function bsGetTeamCounts(bsPlayers, fid, abbr) {
    if (!bsPlayers || typeof bsPlayers !== "object") return { nBat: null, nPit: null };
    const fStr = String(fid);
    const aUp = String(abbr || "").toUpperCase();
    const matchTeam = (r) => {
      if (!r || typeof r !== "object") return false;
      if (r.fid !== undefined && r.fid !== null && String(r.fid) === fStr) return true;
      if (aUp && Array.isArray(r.teams)) {
        return r.teams.some(tm => String(tm || "").toUpperCase() === aUp);
      }
      if (aUp && r.team) return String(r.team).toUpperCase() === aUp;
      return false;
    };
    const batList = bsPlayers.batting ? (Array.isArray(bsPlayers.batting) ? bsPlayers.batting : Object.values(bsPlayers.batting)) : null;
    const pitList = bsPlayers.pitching ? (Array.isArray(bsPlayers.pitching) ? bsPlayers.pitching : Object.values(bsPlayers.pitching)) : null;
    const nBat = batList ? batList.filter(matchTeam).length : null;
    const nPit = pitList ? pitList.filter(matchTeam).length : null;
    return { nBat: nBat || null, nPit: nPit || null };
  }

  function bsGetDivisionStandings(seasonNum, bsPlayers) {
    const out = {};
    if (!bsPlayers || !bsPlayers.teams || typeof bsPlayers.teams !== "object") return out;
    const sd = STATE.seasonsCache[seasonNum];
    const baseTeams = (sd && sd.teams && typeof sd.teams === "object") ? sd.teams : {};
    const byDiv = {};
    const allFids = new Set([
      ...Object.keys(baseTeams),
      ...Object.keys(bsPlayers.teams),
    ]);
    allFids.forEach(fk => {
      const bt = baseTeams[fk] || {};
      const bst = bsPlayers.teams[fk] || {};
      const fr = getFranchise(fk);
      const divKey = bt.div || (fr && fr.div) || bt.lg || (fr && fr.lg) || "";
      if (!divKey) return;
      const w = hasVal(bst.w) ? num(bst.w) : num(bt.w);
      const l = hasVal(bst.l) ? num(bst.l) : num(bt.l);
      const g = hasVal(bst.g) ? num(bst.g) : (w + l);
      const rs = hasVal(bst.rs) ? num(bst.rs) : (hasVal(bt.r) ? num(bt.r) : 0);
      const ra = hasVal(bst.ra) ? num(bst.ra) : (hasVal(bt.ra) ? num(bt.ra) : 0);
      const pct = g > 0 ? w / g : 0;
      if (!byDiv[divKey]) byDiv[divKey] = [];
      byDiv[divKey].push({ fid: fk, div: divKey, w, l, g, pct, diff: rs - ra });
    });
    Object.keys(byDiv).forEach(divKey => {
      const list = byDiv[divKey].sort((a, b) => {
        if (b.pct !== a.pct) return b.pct - a.pct;
        if (b.w !== a.w) return b.w - a.w;
        return b.diff - a.diff;
      });
      const lead = list[0];
      list.forEach((item, idx) => {
        const gbNum = lead ? ((lead.w - item.w) + (item.l - lead.l)) / 2 : 0;
        const gbDisp = idx === 0 || gbNum === 0 ? "--" : (Number.isInteger(gbNum) ? `${gbNum}.0` : gbNum.toFixed(1));
        out[item.fid] = {
          finish: idx + 1,
          divSize: list.length,
          gb: gbDisp,
          gbNum: idx === 0 ? 0 : gbNum,
        };
      });
    });
    return out;
  }

  function bsGetLeagueTotals(bsPlayers) {
    if (!bsPlayers || typeof bsPlayers !== "object") return null;
    const batList = bsPlayers.batting ? (Array.isArray(bsPlayers.batting) ? bsPlayers.batting : Object.values(bsPlayers.batting)) : [];
    const pitList = bsPlayers.pitching ? (Array.isArray(bsPlayers.pitching) ? bsPlayers.pitching : Object.values(bsPlayers.pitching)) : [];
    if (!batList.length && !pitList.length) return null;
    const mappedBat = batList.map(x => ({
      AB: x.ab, H: x.h, "2B": x.b2, "3B": x.b3, HR: x.hr, BB: x.bb, R: x.r, SB: x.sb, SO: x.so,
      HBP: x.hbp, SF: x.sf,
    }));
    const mappedPit = pitList.map(x => ({
      IP_str: x.ip, IP: x.ip, H: x.h, ER: x.er, BB: x.bb, SO: x.so, HR: x.hr,
    }));
    return getLeagueTotals(mappedBat, mappedPit);
  }

  function bsPick(obj, keys) {
    if (!obj || typeof obj !== "object") return undefined;
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== "") return obj[k];
    }
    return undefined;
  }

  function bsFmtSplitWL(val) {
    if (!val && val !== 0) return "—";
    if (typeof val === "string") return val;
    if (typeof val === "object") {
      const w = bsPick(val, ["w", "W"]);
      const l = bsPick(val, ["l", "L"]);
      if (w !== undefined && l !== undefined) return `${w}-${l}`;
      if (val.record) return String(val.record);
    }
    return String(val);
  }

  function bsFmtSplitLine(val) {
    if (!val && val !== 0) return "—";
    if (typeof val === "string") return val;
    if (typeof val === "number") return isNaN(val) ? "—" : String(val);
    if (typeof val === "object") {
      if (val.line) return String(val.line);
      if (val.slash) return String(val.slash);
      // Handle zero-activity pitching/batting split objects cleanly
      const gVal = bsPick(val, ["g", "G"]);
      const abVal = bsPick(val, ["ab", "AB"]);
      const ipStr = bsPick(val, ["ip", "IP"]);
      const outsVal = bsPick(val, ["outs", "OUTS"]);
      const ipZero = (ipStr !== undefined && (String(ipStr) === "0.0" || String(ipStr) === "0")) || (outsVal !== undefined && Number(outsVal) === 0);
      if (gVal !== undefined && Number(gVal) === 0 && (abVal === undefined || Number(abVal) === 0) && (ipStr === undefined || ipZero)) {
        return "—";
      }
      let ba = bsPick(val, ["ba", "BA", "avg", "AVG"]);
      const obp = bsPick(val, ["obp", "OBP"]);
      const slg = bsPick(val, ["slg", "SLG"]);
      const ops = bsPick(val, ["ops", "OPS"]);
      const era = bsPick(val, ["era", "ERA"]);
      const whip = bsPick(val, ["whip", "WHIP"]);
      const h = bsPick(val, ["h", "H"]);
      const hr = bsPick(val, ["hr", "HR"]);
      const rbi = bsPick(val, ["rbi", "RBI"]);
      // Batting split with explicit AB=0 and no slash rates
      if (abVal !== undefined && Number(abVal) === 0 && ba === undefined && obp === undefined && slg === undefined) {
        return "—";
      }
      if (era !== undefined || ipStr !== undefined) {
        if (ipZero && era === undefined) return "—";
        const parts = [];
        if (era !== undefined) parts.push(`${fmtDec(era, 2)} ERA`);
        if (whip !== undefined) parts.push(`${fmtDec(whip, 2)} WHIP`);
        if (ipStr !== undefined) parts.push(`${ipStr} IP`);
        return parts.join(" · ") || "—";
      }
      if (ba === undefined && abVal !== undefined && Number(abVal) > 0 && h !== undefined) {
        ba = Number(h) / Number(abVal);
      }
      if (ba !== undefined || obp !== undefined || slg !== undefined) {
        const parts = [];
        if (ba !== undefined) parts.push(fmtRate(ba, 3));
        if (obp !== undefined) parts.push(fmtRate(obp, 3));
        if (slg !== undefined) parts.push(fmtRate(slg, 3));
        let s = parts.join("/");
        if (ops !== undefined) s += ` (${fmtRate(ops, 3)})`;
        else if (hr !== undefined || rbi !== undefined || (h !== undefined && obp === undefined)) {
          const tail = [];
          if (h !== undefined && obp === undefined && abVal !== undefined) tail.push(`${h}-${abVal}`);
          if (hr !== undefined) tail.push(`${hr} HR`);
          if (rbi !== undefined) tail.push(`${rbi} RBI`);
          if (tail.length) s += ` (${tail.join(", ")})`;
        }
        return s || "—";
      }
      if (era !== undefined || ipStr !== undefined) {
        if (ipZero && era === undefined) return "—";
        const parts = [];
        if (era !== undefined) parts.push(`${fmtDec(era, 2)} ERA`);
        if (whip !== undefined) parts.push(`${fmtDec(whip, 2)} WHIP`);
        if (ipStr !== undefined) parts.push(`${ipStr} IP`);
        return parts.join(" · ") || "—";
      }
      const w = bsPick(val, ["w", "W"]);
      const l = bsPick(val, ["l", "L"]);
      if (w !== undefined && l !== undefined) return `${w}-${l}`;
      return "—";
    }
    return "—";
  }

  function bsFmtPct(v, dec) {
    if (!hasVal(v)) return "—";
    const n = Number(v);
    if (isNaN(n)) return esc(String(v));
    const pct = Math.abs(n) <= 1.0 && n !== 0 ? n * 100 : n;
    return `${pct.toFixed(dec === undefined ? 1 : dec)}%`;
  }

  const FLD_RUNS_PER_PLAY = 0.80;
  const FLD_RUNS_PER_WIN = 10.0;

  function extractRawPm(r) {
    if (!r || typeof r !== "object") return { plus: null, minus: null, net: null, has: false };
    const pRaw = hasVal(r["+"]) ? r["+"] : (hasVal(r.plus) ? r.plus : (hasVal(r.plus_plays) ? r.plus_plays : null));
    const mRaw = hasVal(r["-"]) ? r["-"] : (hasVal(r.minus) ? r.minus : (hasVal(r.minus_plays) ? r.minus_plays : null));
    const nRaw = hasVal(r.net_pm) ? r.net_pm : (hasVal(r.net) ? r.net : null);
    const has = pRaw !== null || mRaw !== null || nRaw !== null;
    if (!has) return { plus: null, minus: null, net: null, has: false };
    const plus = pRaw !== null ? num(pRaw, 0) : 0;
    const minus = mRaw !== null ? num(mRaw, 0) : 0;
    const net = nRaw !== null ? num(nRaw, 0) : (plus - minus);
    return { plus, minus, net, has: true };
  }

  function calcAdvFld(plus, minus, netOverride) {
    const hasP = hasVal(plus);
    const hasM = hasVal(minus);
    const hasN = hasVal(netOverride);
    if (!hasP && !hasM && !hasN) return { plus: null, minus: null, net: null, drs: null, dwar: null, has: false };
    const p = hasP ? num(plus, 0) : 0;
    const m = hasM ? num(minus, 0) : 0;
    const net = hasN ? num(netOverride, 0) : (p - m);
    const drs = net * FLD_RUNS_PER_PLAY;
    const dwar = drs / FLD_RUNS_PER_WIN;
    return { plus: p, minus: m, net, drs, dwar, has: true };
  }

  function bsFmtSigned(v, dec) {
    if (!hasVal(v)) return "—";
    const n = Number(v);
    if (isNaN(n)) return esc(String(v));
    const d = dec === undefined ? 2 : dec;
    const s = n.toFixed(d);
    return n > 0 ? `+${s}` : s;
  }

  function bsGetPlayerBucket(playersData, cat) {
    if (!playersData || typeof playersData !== "object") return null;
    return playersData[cat] || (playersData.players && playersData.players[cat]) || null;
  }

  function bsNameKey(nm) {
    const cleaned = String(nm || "").trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
    if (!cleaned) return null;
    const parts = cleaned.split(" ");
    if (parts.length < 2) return null;
    return parts[0][0] + "|" + parts[parts.length - 1];
  }

  function bsFindPlayerRecord(playersData, cat, name, pid, slug, teamAbbr) {
    const bucket = bsGetPlayerBucket(playersData, cat);
    if (!bucket) return null;
    const targetSlug = slug || slugify(name || "");
    const targetName = String(name || "").trim().toLowerCase();
    const targetPid = pid !== undefined && pid !== null && pid !== "" ? String(pid) : null;
    const targetTm = String(teamAbbr || "").trim().toUpperCase();
    const list = Array.isArray(bucket) ? bucket : (typeof bucket === "object" ? Object.values(bucket) : []);

    if (typeof bucket === "object" && !Array.isArray(bucket)) {
      if (targetPid && bucket[targetPid]) return bucket[targetPid];
      if (targetSlug && bucket[targetSlug]) return bucket[targetSlug];
      if (name && bucket[name]) return bucket[name];
      if (targetName && bucket[targetName]) return bucket[targetName];
    }

    // Exact pid / full name / slug
    for (const v of list) {
      if (!v || typeof v !== "object") continue;
      if (targetPid && v.pid !== undefined && String(v.pid) === targetPid) return v;
      const vn = String(v.player || v.name || "").trim().toLowerCase();
      if (vn && (vn === targetName || slugify(vn) === targetSlug)) return v;
      if (v.slug && v.slug === targetSlug) return v;
    }

    // Initial + last name fallback (handles "Todd Truman" -> "T. Truman")
    const targetKey = bsNameKey(name);
    if (targetKey) {
      const cands = list.filter(v => v && typeof v === "object" && bsNameKey(v.player || v.name) === targetKey);
      if (cands.length === 1 && !targetTm) return cands[0];
      if (cands.length >= 1 && targetTm) {
        const tmHits = cands.filter(v => {
          const tms = Array.isArray(v.teams) ? v.teams.map(t => String(t).toUpperCase()) : (v.team ? [String(v.team).toUpperCase()] : []);
          return tms.includes(targetTm);
        });
        if (tmHits.length === 1) return tmHits[0];
      }
      if (cands.length === 1) return cands[0];
    }
    return null;
  }

  function bsBlankPct(v, dec) {
    if (!hasVal(v)) return "";
    const n = Number(v);
    if (isNaN(n)) return esc(String(v));
    const pct = Math.abs(n) <= 1.0 && n !== 0 ? n * 100 : n;
    return `${pct.toFixed(dec === undefined ? 1 : dec)}%`;
  }

  function bsBlankSigned(v, dec) {
    if (!hasVal(v)) return "";
    const n = Number(v);
    if (isNaN(n)) return esc(String(v));
    const d = dec === undefined ? 2 : dec;
    const s = n.toFixed(d);
    return n > 0 ? `+${s}` : s;
  }

  function bsGetTeamStint(bs, fid, abbr) {
    if (!bs || typeof bs !== "object") return bs;
    const bt = bs.by_team;
    if (!bt || typeof bt !== "object") return bs;
    const fStr = fid !== undefined && fid !== null ? String(fid).trim() : "";
    const aUp = String(abbr || "").trim().toUpperCase();
    let stint = null;
    if (fStr && bt[fStr] && typeof bt[fStr] === "object") {
      stint = bt[fStr];
    } else if (aUp) {
      const k = Object.keys(bt).find(key => {
        if (key.toUpperCase() === aUp) return true;
        const v = bt[key];
        if (v && typeof v === "object") {
          if (v.abbr && String(v.abbr).toUpperCase() === aUp) return true;
          if (v.fid !== undefined && String(v.fid) === fStr) return true;
        }
        return false;
      });
      if (k) stint = bt[k];
    }
    if (!stint) return bs;
    return Object.assign({}, bs, stint, { _isStint: true });
  }

  function bsGetOrderedTeamStints(bs) {
    if (!bs || typeof bs !== "object" || !bs.by_team || typeof bs.by_team !== "object") return [];
    const bt = bs.by_team;
    const keys = Object.keys(bt).filter(k => bt[k] && typeof bt[k] === "object");
    if (keys.length < 2) return [];
    const frList = toFranchiseArray(STATE.index && STATE.index.franchises);
    const byAbbr = {}, byFid = {};
    frList.forEach(fr => {
      if (!fr || fr.fid === undefined) return;
      const fs = String(fr.fid);
      const ab = String(getCanonicalAbbr(fs, fr.abbr || "") || fr.abbr || "").toUpperCase();
      byFid[fs] = fr;
      if (ab) byAbbr[ab] = fr;
    });
    const orderIdx = (k, v) => {
      if (Array.isArray(bs.teams)) {
        const ab = String((v && v.abbr) || k || "").toUpperCase();
        const i = bs.teams.findIndex(t => String(t || "").toUpperCase() === ab);
        if (i >= 0) return i;
      }
      return 999;
    };
    return keys
      .map(k => {
        const v = bt[k];
        const fr = byFid[String(v.fid !== undefined ? v.fid : k)] || byAbbr[String(v.abbr || k).toUpperCase()] || null;
        const fid = v.fid !== undefined ? String(v.fid) : (fr ? String(fr.fid) : (/^\d+$/.test(k) ? k : ""));
        const abbr = v.abbr || (fr ? getCanonicalAbbr(fr.fid, fr.abbr) : k);
        const lgRaw = v.lg || (fr ? fr.lg : "") || "";
        const lg = String(lgRaw).toUpperCase().includes("NL") ? "NL" : (String(lgRaw).toUpperCase().includes("AL") ? "AL" : lgRaw);
        return { key: k, fid, abbr, lg, stint: Object.assign({}, bs, v, { _isStint: true }), ord: orderIdx(k, v) };
      })
      .sort((a, b) => a.ord - b.ord);
  }

  function bsExpandPlayerSeasonRows(baseRows, cat, bsPlMap, pName, pPid, slug, applyFn) {
    const out = [];
    const seenMultiSeasons = new Set();
    const bySeason = {};
    baseRows.forEach(r => {
      if (!bySeason[r.season]) bySeason[r.season] = [];
      bySeason[r.season].push(r);
    });
    baseRows.forEach(r => {
      const bsPl = bsPlMap && bsPlMap[r.season];
      if (!bsPl) {
        out.push(r);
        return;
      }
      const bsRec = bsFindPlayerRecord(bsPl, cat, r.player || pName, r.pid || pPid, slug, r.team);
      if (!bsRec) {
        out.push(r);
        return;
      }
      const stints = bsGetOrderedTeamStints(bsRec);
      const isMulti = stints.length >= 2;
      if (isMulti) {
        if (seenMultiSeasons.has(r.season)) return;
        seenMultiSeasons.add(r.season);
        const totLabel = `${stints.length}TM`;
        const uniqLgs = Array.from(new Set(stints.map(s => s.lg).filter(Boolean)));
        const totRow = applyFn(Object.assign({}, r, {
          team: totLabel,
          fid: "",
          lg: uniqLgs.length === 1 ? uniqLgs[0] : (r.lg || ""),
          _rowClass: "tot-row",
          _isTotRow: true,
        }), bsRec);
        totRow.team = totLabel;
        totRow._rowClass = "tot-row";
        totRow._isTotRow = true;
        out.push(totRow);
        stints.forEach(st => {
          const stRow = applyFn(Object.assign({}, r, {
            team: st.abbr,
            fid: st.fid,
            lg: st.lg || r.lg || "",
            _isStintRow: true,
            _rowClass: "",
          }), st.stint);
          stRow.team = st.abbr;
          stRow.fid = st.fid;
          stRow.lg = st.lg || r.lg || "";
          stRow._isStintRow = true;
          out.push(stRow);
        });
      } else {
        out.push(applyFn(r, bsGetTeamStint(bsRec, r.fid, r.team)));
      }
    });
    return out;
  }

  function bsApplyBatOverlay(r, bs) {
    if (!bs || typeof bs !== "object") return r;
    const ab = hasVal(bs.ab) ? num(bs.ab) : num(r.AB);
    const bb = hasVal(bs.bb) ? num(bs.bb) : num(r.BB);
    const hbp = hasVal(r.HBP) ? num(r.HBP) : 0;
    const sf = hasVal(r.SF) ? num(r.SF) : 0;
    const sh = hasVal(r.SH) ? num(r.SH) : 0;
    const pa = hasVal(bs.pa) ? num(bs.pa) : (ab + bb + hbp + sf + sh);
    return Object.assign({}, r, {
      pid: hasVal(bs.pid) ? bs.pid : r.pid,
      G: hasVal(bs.g) ? num(bs.g) : r.G,
      PA: pa,
      AB: ab,
      R: hasVal(bs.r) ? num(bs.r) : r.R,
      H: hasVal(bs.h) ? num(bs.h) : r.H,
      "2B": hasVal(bs.b2) ? num(bs.b2) : r["2B"],
      "3B": hasVal(bs.b3) ? num(bs.b3) : r["3B"],
      HR: hasVal(bs.hr) ? num(bs.hr) : r.HR,
      RBI: hasVal(bs.rbi) ? num(bs.rbi) : r.RBI,
      SB: hasVal(bs.sb) ? num(bs.sb) : r.SB,
      CS: hasVal(bs.cs) ? num(bs.cs) : r.CS,
      BB: bb,
      SO: hasVal(bs.so) ? num(bs.so) : r.SO,
      AVG: hasVal(bs.avg) ? num(bs.avg) : r.AVG,
      OBP: hasVal(bs.obp) ? num(bs.obp) : r.OBP,
      SLG: hasVal(bs.slg) ? num(bs.slg) : r.SLG,
      OPS: hasVal(bs.ops) ? num(bs.ops) : r.OPS,
      rbi_2out: bs.rbi_2out,
      iso: hasVal(bs.iso) ? num(bs.iso) : r.ISO,
      babip: bs.babip,
      woba: bs.woba,
      wrc_plus: bs.wrc_plus,
      wpa: bs.wpa,
      re24: bs.re24,
      _fromBs: true,
    });
  }

  function bsApplyPitOverlay(r, bs) {
    if (!bs || typeof bs !== "object") return r;
    const ipStr = hasVal(bs.ip) ? String(bs.ip) : (r.IP_str || "");
    return Object.assign({}, r, {
      pid: hasVal(bs.pid) ? bs.pid : r.pid,
      G: hasVal(bs.g) ? num(bs.g) : r.G,
      GS: hasVal(bs.gs) ? num(bs.gs) : r.GS,
      W: hasVal(bs.w) ? num(bs.w) : r.W,
      L: hasVal(bs.l) ? num(bs.l) : r.L,
      SV: hasVal(bs.s) ? num(bs.s) : (hasVal(bs.sv) ? num(bs.sv) : r.SV),
      IP_str: ipStr,
      IP: ipStr ? ipToThirds(null, ipStr) / 3 : r.IP,
      H: hasVal(bs.h) ? num(bs.h) : r.H,
      R: hasVal(bs.r) ? num(bs.r) : r.R,
      ER: hasVal(bs.er) ? num(bs.er) : r.ER,
      HR: hasVal(bs.hr) ? num(bs.hr) : r.HR,
      BB: hasVal(bs.bb) ? num(bs.bb) : r.BB,
      SO: hasVal(bs.so) ? num(bs.so) : r.SO,
      BFP: hasVal(bs.bfp) ? num(bs.bfp) : r.BFP,
      ERA: hasVal(bs.era) ? num(bs.era) : r.ERA,
      WHIP: hasVal(bs.whip) ? num(bs.whip) : r.WHIP,
      pc: bs.pc,
      pc_ip: bs.pc_ip,
      qs: hasVal(bs.qs) ? num(bs.qs) : r.QS,
      gsc_avg: bs.gsc_avg,
      hld: bs.hld,
      bs: bs.bs,
      gb_pct: bs.gb_pct,
      fb_pct: bs.fb_pct,
      k_pct: bs.k_pct,
      bb_pct: bs.bb_pct,
      fip: bs.fip,
      xfip: bs.xfip,
      wpa: bs.wpa,
      re24: bs.re24,
      _fromBs: true,
    });
  }

  function bsApplyFldOverlay(r, bs) {
    if (!bs || typeof bs !== "object") return r;
    const posRaw = String(r.POS || r.pos || "").trim().toUpperCase();
    const bp = (bs.by_pos && typeof bs.by_pos === "object") ? bs.by_pos : null;
    let src = bs;
    if (posRaw && bp) {
      if (bp[posRaw]) {
        src = bp[posRaw];
      } else if (posRaw === "DH") {
        // Never leak season-total PO/A/E/Ch onto a DH row when no exact DH entry exists
        const dhAlt = bp["PR-DH"] || bp["PH-DH"] || bp["PH"] || null;
        return Object.assign({}, r, {
          pid: hasVal(bs.pid) ? bs.pid : r.pid,
          GP: dhAlt && hasVal(dhAlt.g) ? num(dhAlt.g) : (hasVal(r.GP) ? num(r.GP) : 0),
          PO: 0, A: 0, E: 0, DP: 0,
          "Fld%": null,
          RF: 0,
          net_pm: 0,
          sb_a: 0, cs_a: 0, pb: 0,
          _fromBs: true,
        });
      }
    }
    const po = hasVal(src.po) ? num(src.po) : num(r.PO);
    const a = hasVal(src.a) ? num(src.a) : num(r.A);
    const e = hasVal(src.e) ? num(src.e) : num(r.E);
    const ch = po + a + e;
    return Object.assign({}, r, {
      pid: hasVal(bs.pid) ? bs.pid : r.pid,
      GP: hasVal(src.g) ? num(src.g) : r.GP,
      PO: po,
      A: a,
      E: e,
      DP: hasVal(src.dp) ? num(src.dp) : r.DP,
      "Fld%": ch > 0 ? (po + a) / ch : (hasVal(src.fld_pct) ? num(src.fld_pct) : r["Fld%"]),
      RF: hasVal(src.rf9) ? num(src.rf9) : r.RF,
      net_pm: src.net_pm !== undefined ? src.net_pm : bs.net_pm,
      sb_a: src.sb_a !== undefined ? src.sb_a : bs.sb_a,
      cs_a: src.cs_a !== undefined ? src.cs_a : bs.cs_a,
      pb: src.pb !== undefined ? src.pb : bs.pb,
      _fromBs: true,
    });
  }

  function bsNormalizeBucketList(playersData, cat) {
    const bucket = bsGetPlayerBucket(playersData, cat);
    if (!bucket) return [];
    if (Array.isArray(bucket)) return bucket.filter(Boolean);
    if (typeof bucket === "object") {
      return Object.entries(bucket).map(([k, v]) => {
        if (!v || typeof v !== "object") return null;
        return Object.assign({ _key: k }, v);
      }).filter(Boolean);
    }
    return [];
  }

  function bsGetMergedSource(bsEntryOrSummary, key) {
    if (!bsEntryOrSummary || typeof bsEntryOrSummary !== "object") return null;
    if (bsEntryOrSummary.players && bsEntryOrSummary.players[key] !== undefined) return bsEntryOrSummary.players[key];
    if (bsEntryOrSummary.summary && bsEntryOrSummary.summary[key] !== undefined) return bsEntryOrSummary.summary[key];
    if (bsEntryOrSummary[key] !== undefined) return bsEntryOrSummary[key];
    return null;
  }

  function bsGetTeamSummary(summaryData, fid, abbr, name) {
    const teams = bsGetMergedSource(summaryData, "teams");
    if (!teams) return null;
    const fStr = String(fid);
    const abbrU = String(abbr || "").toUpperCase();
    const nameL = String(name || "").toLowerCase();

    if (Array.isArray(teams)) {
      return teams.find(t =>
        (t && t.fid !== undefined && String(t.fid) === fStr) ||
        (t && abbrU && String(t.abbr || t.tm || "").toUpperCase() === abbrU) ||
        (t && nameL && String(t.team || t.name || "").toLowerCase() === nameL)
      ) || null;
    }
    if (typeof teams === "object") {
      if (teams[fStr]) return teams[fStr];
      if (abbrU && teams[abbrU]) return teams[abbrU];
      for (const [k, v] of Object.entries(teams)) {
        if (!v || typeof v !== "object") continue;
        if (String(v.fid || k) === fStr) return v;
        if (abbrU && String(v.abbr || v.tm || k).toUpperCase() === abbrU) return v;
        if (nameL && String(v.team || v.name || "").toLowerCase() === nameL) return v;
      }
    }
    return null;
  }

  function bsGetParkFactors(summaryData) {
    const pf = bsGetMergedSource(summaryData, "park_factors");
    if (!pf) return [];
    const norm = (item, keyName) => {
      if (!item || typeof item !== "object") return null;
      return {
        ballpark: item.ballpark || item.park || item.name || keyName || "—",
        fid: item.fid !== undefined ? item.fid : null,
        team: item.team || item.abbr || "",
        games: bsPick(item, ["games", "g", "G"]),
        R: bsPick(item, ["r_pf", "R", "r", "runs", "pf_r", "PF_R"]),
        HR: bsPick(item, ["hr_pf", "HR", "hr", "pf_hr", "PF_HR"]),
        B2: bsPick(item, ["b2_pf", "2B", "b2", "doubles", "pf_2b", "PF_2B"]),
        B3: bsPick(item, ["b3_pf", "3B", "b3", "triples", "pf_3b", "PF_3B"]),
        H: bsPick(item, ["h_pf", "H", "h", "hits", "pf_h", "PF_H"]),
      };
    };
    if (Array.isArray(pf)) return pf.map(it => norm(it, "")).filter(Boolean);
    if (typeof pf === "object") {
      return Object.entries(pf).map(([k, v]) => norm(v, k)).filter(Boolean);
    }
    return [];
  }

  function bsGetFeatsList(summaryData, seasonNum) {
    const f = bsGetMergedSource(summaryData, "feats");
    if (!f) return [];
    const out = [];
    const pushItem = (it, defaultType) => {
      if (!it || typeof it !== "object") return;
      const tRaw = String(it.type || it.feat || it.kind || defaultType || "").toLowerCase();
      let kind = "";
      if (tRaw.includes("perfect")) kind = "perfect";
      else if (tRaw.includes("no_hit") || tRaw.includes("no-hit") || tRaw.includes("no hit")) kind = "no_hitter";
      else if (tRaw.includes("cycle")) kind = "cycle";
      else if (tRaw.includes("maddux")) kind = "maddux";
      if (!kind) return;
      const player = it.player || it.name || "";
      out.push({
        kind,
        gid: it.gid || it.game_id || it.id || "",
        season: Number(it.season || seasonNum || 68),
        date: it.date || it.game_date || "—",
        player,
        slug: it.slug || slugify(player),
        fid: it.fid !== undefined ? String(it.fid) : null,
        teamAbbr: it.team_abbr || it.abbr || it.team || (it.fid ? getCanonicalAbbr(it.fid, "") : ""),
        teamFull: it.team_name || it.team || it.franchise || (it.fid ? getCanonicalTeamName(it.fid, "") : ""),
        lg: String(it.lg || it.league || (it.fid ? (getFranchise(it.fid).lg || "") : "") || "—").toUpperCase(),
        opponent: it.opponent || it.opp || (it.opp_fid ? getCanonicalAbbr(it.opp_fid, "") : "—"),
        score: it.score || it.result || "—",
        park: it.park || it.ballpark || "—",
        pc: bsPick(it, ["pc", "PC", "pitches", "pitch_count"]),
        line: it.line || "",
        level: String(it.level || "ML"),
        verified: true,
      });
    };
    if (Array.isArray(f)) {
      f.forEach(it => pushItem(it, ""));
    } else if (typeof f === "object") {
      Object.entries(f).forEach(([k, arr]) => {
        if (Array.isArray(arr)) arr.forEach(it => pushItem(it, k));
      });
    }
    return out;
  }

  function bsGetTeamGames(summaryData, fid, abbr, teamObj) {
    const sObj = (summaryData && summaryData.summary) ? summaryData.summary : summaryData;
    const src = (teamObj && (teamObj.games || teamObj.recent_games || teamObj.box_scores)) ||
      (sObj && (sObj._games || sObj.games || sObj.box_scores || sObj.recent_games)) || null;
    if (!Array.isArray(src)) return [];
    const fStr = String(fid);
    const abbrU = String(abbr || "").toUpperCase();
    const isTeamLocal = teamObj && (src === teamObj.games || src === teamObj.recent_games || src === teamObj.box_scores);
    const filtered = isTeamLocal ? src : src.filter(rawG => {
      const g = Array.isArray(rawG) ? bsNormalizeSummaryGameRow(rawG) : rawG;
      if (!g || typeof g !== "object") return false;
      const hFid = g.home_fid !== undefined ? String(g.home_fid) : (g.hf !== undefined ? String(g.hf) : "");
      const aFid = g.away_fid !== undefined ? String(g.away_fid) : (g.af !== undefined ? String(g.af) : "");
      const tFid = g.fid !== undefined ? String(g.fid) : "";
      const hTm = String(g.home || g.home_abbr || "").toUpperCase();
      const aTm = String(g.away || g.away_abbr || "").toUpperCase();
      return hFid === fStr || aFid === fStr || tFid === fStr || (abbrU && (hTm === abbrU || aTm === abbrU));
    });
    return filtered.slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  }

  function bsGetPogLeaders(summaryData, fid, abbr, teamObj) {
    const local = teamObj && (teamObj.pog_leaders || teamObj.pog);
    if (Array.isArray(local) && local.length) return local;
    const global = bsGetMergedSource(summaryData, "pog_leaders");
    if (!Array.isArray(global)) return [];
    const fStr = String(fid);
    const abbrU = String(abbr || "").toUpperCase();
    return global.filter(p =>
      (p && p.fid !== undefined && String(p.fid) === fStr) ||
      (p && abbrU && String(p.team || p.abbr || "").toUpperCase() === abbrU)
    );
  }

  function renderPlayerUniversalSplitsSection(opts) {
    const batRows = (opts.bat || []).slice().sort((a, b) => a.season - b.season);
    const pitRows = (opts.pit || []).slice().sort((a, b) => a.season - b.season);
    const fldRows = (opts.fld || []).slice().sort((a, b) => a.season - b.season);
    const bsPlMap = opts.bsPlMap || {};
    const getAge = opts.getAgeForS || (() => "");

    const cleanDash = (v) => (v === undefined || v === null || v === "—" ? "" : String(v));
    const fmtSplit = (v) => cleanDash(bsFmtSplitLine(v));
    const unavailTr = (r, colspan) => {
      const age = getAge(r.season);
      const tmLink = r.fid ? `<a href="#/teams/${r.fid}/${r.season}">${esc(r.team || getFranchise(r.fid).abbr)}</a>` : esc(r.team || "");
      return `<tr>
        <td class="center"><a href="#/teams/${r.fid}/${r.season}">S${r.season}</a></td>
        <td class="center">${hasVal(age) ? age : ""}</td>
        <td class="center">${tmLink}</td>
        <td class="left" colspan="${colspan}" style="color:#777;font-style:italic;">Data unavailable</td>
      </tr>`;
    };
    const seasonLeadTds = (r) => {
      const age = getAge(r.season);
      const tmLink = r.fid ? `<a href="#/teams/${r.fid}/${r.season}">${esc(r.team || getFranchise(r.fid).abbr)}</a>` : esc(r.team || "");
      return `<td class="center"><a href="#/teams/${r.fid}/${r.season}">S${r.season}</a></td><td class="center">${hasVal(age) ? age : ""}</td><td class="center">${tmLink}</td>`;
    };
    const aggBatSplit = (arr) => {
      let ab = 0, h = 0, hr = 0, rbi = 0;
      arr.forEach(o => {
        if (!o || typeof o !== "object") return;
        ab += num(o.ab, 0); h += num(o.h, 0); hr += num(o.hr, 0); rbi += num(o.rbi, 0);
      });
      if (ab <= 0) return "";
      return `${fmtRate(h / ab, 3)} (${h}-${ab}${hr ? `, ${hr} HR` : ""}${rbi ? `, ${rbi} RBI` : ""})`;
    };
    const aggBatSlash = (arr) => {
      let ab = 0, h = 0, b2 = 0, b3 = 0, hr = 0, bb = 0, hbp = 0, sf = 0;
      arr.forEach(o => {
        if (!o || typeof o !== "object") return;
        ab += num(o.ab, 0); h += num(o.h, 0); b2 += num(o.b2, 0); b3 += num(o.b3, 0);
        hr += num(o.hr, 0); bb += num(o.bb, 0); hbp += num(o.hbp, 0); sf += num(o.sf, 0);
      });
      if (ab <= 0) return "";
      const tb = h + b2 + 2 * b3 + 3 * hr;
      const ba = h / ab;
      const obpDen = ab + bb + hbp + sf;
      const obp = obpDen > 0 ? (h + bb + hbp) / obpDen : ba;
      const slg = tb / ab;
      return `${fmtRate(ba, 3)}/${fmtRate(obp, 3)}/${fmtRate(slg, 3)} (${fmtRate(obp + slg, 3)})`;
    };
    const aggPitObjs = (arr) => {
      let outs = 0, er = 0, h = 0, bb = 0;
      arr.forEach(o => {
        if (!o || typeof o !== "object") return;
        const oo = hasVal(o.outs) ? num(o.outs, 0) : ipToThirds(null, o.ip);
        outs += oo; er += num(o.er, 0); h += num(o.h, 0); bb += num(o.bb, 0);
      });
      if (outs <= 0) return "";
      const ip = outs / 3;
      const era = (er * 9) / ip;
      const ipStr = thirdsToIpStr(outs);
      return `${era.toFixed(2)} ERA · ${ipStr} IP`;
    };
    const aggRestGroup = (restObj, keys) => {
      if (!restObj || typeof restObj !== "object") return "";
      return aggPitObjs(keys.map(k => restObj[k]).filter(Boolean));
    };

    const parts = [];

    // 1. Situational & Splits (Batting) + 2. Spray & Batted Ball (Batting)
    if (batRows.length) {
      const seenS = new Set();
      const uniqBat = batRows.filter(r => { if (seenS.has(r.season)) return false; seenS.add(r.season); return true; });
      const sitTrs = [];
      const sprayTrs = [];
      const bsBatArr = [];
      let tot2Out = 0, maxStrk = 0;
      let sumLf = 0, sumCf = 0, sumRf = 0, sumGb = 0, sumFb = 0, sumLd = 0, sumPu = 0;

      uniqBat.forEach(r => {
        const bsPl = bsPlMap[r.season];
        const b = bsPl ? bsFindPlayerRecord(bsPl, "batting", r.player || opts.name, r.pid || opts.pid, opts.slug, r.team) : null;
        if (!b) {
          sitTrs.push(unavailTr(r, 9));
          sprayTrs.push(unavailTr(r, 7));
          return;
        }
        bsBatArr.push(b);
        const rbi2 = hasVal(b.rbi_2out) ? num(b.rbi_2out, 0) : null;
        if (rbi2 !== null) tot2Out += rbi2;
        const strk = hasVal(b.hit_streak_max) ? num(b.hit_streak_max, 0) : null;
        if (strk !== null && strk > maxStrk) maxStrk = strk;
        const sp = b.splits || {};
        sitTrs.push(`<tr>
          ${seasonLeadTds(r)}
          <td>${rbi2 !== null ? fmtInt(rbi2) : ""}</td>
          <td class="left">${esc(fmtSplit(b.risp))}</td>
          <td class="left">${esc(fmtSplit(b.loaded || b.bases_loaded))}</td>
          <td class="left">${esc(fmtSplit(b.clutch))}</td>
          <td>${strk !== null ? fmtInt(strk) : ""}</td>
          <td class="left">${esc(fmtSplit(b.home || sp.home))}</td>
          <td class="left">${esc(fmtSplit(b.away || sp.away))}</td>
          <td class="left">${esc(fmtSplit(b.vs_lhp || sp.vs_lhp))}</td>
          <td class="left">${esc(fmtSplit(b.vs_rhp || sp.vs_rhp))}</td>
        </tr>`);

        const spray = b.spray || {};
        const lf = num(spray.lf, 0) + num(spray.lcf, 0);
        const cf = num(spray.cf, 0);
        const rf = num(spray.rcf, 0) + num(spray.rf, 0);
        const sTot = lf + cf + rf;
        sumLf += lf; sumCf += cf; sumRf += rf;
        const bb = b.bb_mix || {};
        const gb = num(bb.gb, 0), fb = num(bb.fb, 0), ld = num(bb.ld, 0), pu = num(bb.pu, 0);
        const bbTot = gb + fb + ld + pu;
        sumGb += gb; sumFb += fb; sumLd += ld; sumPu += pu;
        sprayTrs.push(`<tr>
          ${seasonLeadTds(r)}
          <td>${sTot > 0 ? `${Math.round((lf / sTot) * 100)}%` : ""}</td>
          <td>${sTot > 0 ? `${Math.round((cf / sTot) * 100)}%` : ""}</td>
          <td>${sTot > 0 ? `${Math.round((rf / sTot) * 100)}%` : ""}</td>
          <td>${bbTot > 0 ? `${((gb / bbTot) * 100).toFixed(1)}%` : ""}</td>
          <td>${bbTot > 0 ? `${((fb / bbTot) * 100).toFixed(1)}%` : ""}</td>
          <td>${bbTot > 0 ? `${((ld / bbTot) * 100).toFixed(1)}%` : ""}</td>
          <td>${bbTot > 0 ? `${((pu / bbTot) * 100).toFixed(1)}%` : ""}</td>
        </tr>`);
      });

      const nB = bsBatArr.length;
      const sitFoot = nB ? `<tfoot><tr class="career-row">
        <td class="center" colspan="3">${nB} Yr${nB === 1 ? "" : "s"}</td>
        <td>${fmtInt(tot2Out)}</td>
        <td class="left">${esc(aggBatSplit(bsBatArr.map(b => b.risp)))}</td>
        <td class="left">${esc(aggBatSplit(bsBatArr.map(b => b.loaded || b.bases_loaded)))}</td>
        <td class="left">${esc(aggBatSplit(bsBatArr.map(b => b.clutch)))}</td>
        <td>${maxStrk ? fmtInt(maxStrk) : ""}</td>
        <td class="left">${esc(aggBatSlash(bsBatArr.map(b => b.home || (b.splits && b.splits.home))))}</td>
        <td class="left">${esc(aggBatSlash(bsBatArr.map(b => b.away || (b.splits && b.splits.away))))}</td>
        <td class="left">${esc(aggBatSplit(bsBatArr.map(b => b.vs_lhp || (b.splits && b.splits.vs_lhp))))}</td>
        <td class="left">${esc(aggBatSplit(bsBatArr.map(b => b.vs_rhp || (b.splits && b.splits.vs_rhp))))}</td>
      </tr></tfoot>` : "";
      const stAll = sumLf + sumCf + sumRf;
      const btAll = sumGb + sumFb + sumLd + sumPu;
      const sprayFoot = nB ? `<tfoot><tr class="career-row">
        <td class="center" colspan="3">${nB} Yr${nB === 1 ? "" : "s"}</td>
        <td>${stAll > 0 ? `${Math.round((sumLf / stAll) * 100)}%` : ""}</td>
        <td>${stAll > 0 ? `${Math.round((sumCf / stAll) * 100)}%` : ""}</td>
        <td>${stAll > 0 ? `${Math.round((sumRf / stAll) * 100)}%` : ""}</td>
        <td>${btAll > 0 ? `${((sumGb / btAll) * 100).toFixed(1)}%` : ""}</td>
        <td>${btAll > 0 ? `${((sumFb / btAll) * 100).toFixed(1)}%` : ""}</td>
        <td>${btAll > 0 ? `${((sumLd / btAll) * 100).toFixed(1)}%` : ""}</td>
        <td>${btAll > 0 ? `${((sumPu / btAll) * 100).toFixed(1)}%` : ""}</td>
      </tr></tfoot>` : "";

      parts.push(`<h2 class="section-title">Situational &amp; Splits (Batting)</h2>
        <div class="table-wrap"><table class="stats">
          <thead><tr><th class="center">Season</th><th class="center">Age</th><th class="center">Tm</th><th>2-Out RBI</th><th class="left">RISP</th><th class="left">Loaded</th><th class="left">Clutch</th><th>Strk</th><th class="left">Home</th><th class="left">Away</th><th class="left">vs LHP</th><th class="left">vs RHP</th></tr></thead>
          <tbody>${sitTrs.join("")}</tbody>${sitFoot}
        </table></div>`);
      parts.push(`<h2 class="section-title">Spray &amp; Batted Ball (Batting)</h2>
        <div class="table-wrap"><table class="stats">
          <thead><tr><th class="center">Season</th><th class="center">Age</th><th class="center">Tm</th><th>LF%</th><th>CF%</th><th>RF%</th><th>GB%</th><th>FB%</th><th>LD%</th><th>PU%</th></tr></thead>
          <tbody>${sprayTrs.join("")}</tbody>${sprayFoot}
        </table></div>`);
    }

    // 3. Pitching Splits & Role
    if (pitRows.length) {
      const seenS = new Set();
      const uniqPit = pitRows.filter(r => { if (seenS.has(r.season)) return false; seenS.add(r.season); return true; });
      const pitTrs = [];
      const bsPitArr = [];
      uniqPit.forEach(r => {
        const bsPl = bsPlMap[r.season];
        const pt = bsPl ? bsFindPlayerRecord(bsPl, "pitching", r.player || opts.name, r.pid || opts.pid, opts.slug, r.team) : null;
        if (!pt) {
          pitTrs.push(unavailTr(r, 8));
          return;
        }
        bsPitArr.push(pt);
        const sp = pt.splits || {};
        const ro = pt.rest || {};
        let topCatcher = "";
        if (pt.batteries && typeof pt.batteries === "object") {
          const bats = Object.values(pt.batteries).filter(b => b && b.name && num(b.g, 0) > 0).sort((a, b) => num(b.g, 0) - num(a.g, 0));
          if (bats.length) {
            const tb = bats[0];
            topCatcher = `${esc(tb.name)} (${cleanDash(bsFmtSplitLine(tb))})`;
          }
        }
        pitTrs.push(`<tr>
          ${seasonLeadTds(r)}
          <td class="left">${esc(fmtSplit(pt.home || sp.home))}</td>
          <td class="left">${esc(fmtSplit(pt.away || sp.away))}</td>
          <td class="left">${esc(fmtSplit(sp.as_sp))}</td>
          <td class="left">${esc(fmtSplit(sp.as_rp))}</td>
          <td class="left">${esc(aggRestGroup(ro, ["0", "1"]))}</td>
          <td class="left">${esc(aggRestGroup(ro, ["2", "3"]))}</td>
          <td class="left">${esc(aggRestGroup(ro, ["4+"]))}</td>
          <td class="left">${topCatcher}</td>
        </tr>`);
      });
      const nP = bsPitArr.length;
      const pitFoot = nP ? `<tfoot><tr class="career-row">
        <td class="center" colspan="3">${nP} Yr${nP === 1 ? "" : "s"}</td>
        <td class="left">${esc(aggPitObjs(bsPitArr.map(x => x.home || (x.splits && x.splits.home))))}</td>
        <td class="left">${esc(aggPitObjs(bsPitArr.map(x => x.away || (x.splits && x.splits.away))))}</td>
        <td class="left">${esc(aggPitObjs(bsPitArr.map(x => x.splits && x.splits.as_sp)))}</td>
        <td class="left">${esc(aggPitObjs(bsPitArr.map(x => x.splits && x.splits.as_rp)))}</td>
        <td class="left">${esc(aggPitObjs(bsPitArr.flatMap(x => x.rest ? [x.rest["0"], x.rest["1"]] : [])))}</td>
        <td class="left">${esc(aggPitObjs(bsPitArr.flatMap(x => x.rest ? [x.rest["2"], x.rest["3"]] : [])))}</td>
        <td class="left">${esc(aggPitObjs(bsPitArr.map(x => x.rest && x.rest["4+"])))}</td>
        <td></td>
      </tr></tfoot>` : "";
      parts.push(`<h2 class="section-title">Pitching Splits &amp; Role</h2>
        <div class="table-wrap"><table class="stats">
          <thead><tr><th class="center">Season</th><th class="center">Age</th><th class="center">Tm</th><th class="left">Home</th><th class="left">Away</th><th class="left">As SP</th><th class="left">As RP</th><th class="left">0-1d</th><th class="left">2-3d</th><th class="left">4+d</th><th class="left">Top Catcher</th></tr></thead>
          <tbody>${pitTrs.join("")}</tbody>${pitFoot}
        </table></div>`);
    }

    // 4. Fielding Shifts & +/-
    if (fldRows.length) {
      const bySeason = {};
      fldRows.forEach(r => {
        const sKey = r.season;
        if (!bySeason[sKey]) bySeason[sKey] = [];
        bySeason[sKey].push(r);
      });
      const seasonKeys = Object.keys(bySeason).map(Number).sort((a, b) => a - b);
      const fldTrs = [];
      let nPm = 0, nSh = 0, sPlus = 0, sMin = 0, sNet = 0, sDp = 0, sII = 0, sCI = 0, sGL = 0, sOD = 0, sOS = 0, sSba = 0, sCsa = 0, sPb = 0;
      seasonKeys.forEach(sk => {
        const sRows = bySeason[sk];
        const r = sRows[0];
        const bsPl = bsPlMap[sk];
        const fl = bsPl ? bsFindPlayerRecord(bsPl, "fielding", r.player || opts.name, r.pid || opts.pid, opts.slug, r.team) : null;
        if (fl) {
          nPm++; nSh++;
          const posKeys = fl.by_pos && typeof fl.by_pos === "object" ? Object.keys(fl.by_pos).join("/") : Array.from(new Set(sRows.map(x => x.POS || x.pos || "").filter(Boolean))).join("/");
          const sh = fl.shifts || {};
          const adv = calcAdvFld(fl.plus, fl.minus, fl.net_pm);
          const plus = adv.plus || 0, minus = adv.minus || 0, net = adv.net || 0;
          const dp = num(fl.dp, 0), ii = num(sh.II, 0), ci = num(sh.CI, 0), gl = num(sh.GL, 0), od = num(sh.OD, 0), os = num(sh.OS, 0);
          const sba = num(fl.sb_a, 0), csa = num(fl.cs_a, 0), pb = num(fl.pb, 0);
          sPlus += plus; sMin += minus; sNet += net; sDp += dp; sII += ii; sCI += ci; sGL += gl; sOD += od; sOS += os; sSba += sba; sCsa += csa; sPb += pb;
          const csPct = (sba + csa) > 0 ? `${((csa / (sba + csa)) * 100).toFixed(1)}%` : (hasVal(fl.cs_pct) ? bsFmtPct(fl.cs_pct, 1) : "");
          fldTrs.push(`<tr>
            ${seasonLeadTds(r)}
            <td class="center">${esc(posKeys)}</td>
            <td>${fmtInt(plus)}</td>
            <td>${fmtInt(minus)}</td>
            <td class="bold">${bsFmtSigned(net, 0)}</td>
            <td>${bsFmtSigned(adv.drs, 1)}</td>
            <td>${bsFmtSigned(adv.dwar, 1)}</td>
            <td>${fmtInt(dp)}</td>
            <td>${fmtInt(ii)}</td>
            <td>${fmtInt(ci)}</td>
            <td>${fmtInt(gl)}</td>
            <td>${fmtInt(od)}</td>
            <td>${fmtInt(os)}</td>
            <td>${csPct}</td>
            <td>${fmtInt(pb)}</td>
          </tr>`);
          return;
        }
        // Historical fallback from sXX.json (+/- plays exist across S1-S67)
        let hHasPm = false, hPlus = 0, hMin = 0, hDp = 0;
        const posSet = new Set();
        sRows.forEach(x => {
          const pk = String(x.POS || x.pos || "").trim();
          if (pk) posSet.add(pk);
          const pm = extractRawPm(x);
          if (pm.has) { hHasPm = true; hPlus += pm.plus || 0; hMin += pm.minus || 0; }
          hDp += num(x.DP, 0);
        });
        if (!hHasPm) {
          fldTrs.push(unavailTr(r, 14));
          return;
        }
        nPm++;
        const adv = calcAdvFld(hPlus, hMin);
        sPlus += hPlus; sMin += hMin; sNet += adv.net; sDp += hDp;
        fldTrs.push(`<tr>
          ${seasonLeadTds(r)}
          <td class="center">${esc(Array.from(posSet).join("/"))}</td>
          <td>${fmtInt(hPlus)}</td>
          <td>${fmtInt(hMin)}</td>
          <td class="bold">${bsFmtSigned(adv.net, 0)}</td>
          <td>${bsFmtSigned(adv.drs, 1)}</td>
          <td>${bsFmtSigned(adv.dwar, 1)}</td>
          <td>${fmtInt(hDp)}</td>
          <td colspan="7" style="color:#888;font-style:italic;text-align:center;">Shift data unavailable</td>
        </tr>`);
      });
      const footAdv = nPm ? calcAdvFld(sPlus, sMin) : null;
      const fldFoot = nPm ? `<tfoot><tr class="career-row">
        <td class="center" colspan="3">${nPm} Yr${nPm === 1 ? "" : "s"}</td>
        <td></td>
        <td>${fmtInt(sPlus)}</td>
        <td>${fmtInt(sMin)}</td>
        <td class="bold">${bsFmtSigned(sNet, 0)}</td>
        <td>${bsFmtSigned(footAdv.drs, 1)}</td>
        <td>${bsFmtSigned(footAdv.dwar, 1)}</td>
        <td>${fmtInt(sDp)}</td>
        <td>${nSh ? fmtInt(sII) : "—"}</td>
        <td>${nSh ? fmtInt(sCI) : "—"}</td>
        <td>${nSh ? fmtInt(sGL) : "—"}</td>
        <td>${nSh ? fmtInt(sOD) : "—"}</td>
        <td>${nSh ? fmtInt(sOS) : "—"}</td>
        <td>${(sSba + sCsa) > 0 ? `${((sCsa / (sSba + sCsa)) * 100).toFixed(1)}%` : "—"}</td>
        <td>${nSh ? fmtInt(sPb) : "—"}</td>
      </tr></tfoot>` : "";
      parts.push(`<h2 class="section-title">Fielding Shifts &amp; +/-</h2>
        <div class="table-wrap"><table class="stats">
          <thead><tr><th class="center">Season</th><th class="center">Age</th><th class="center">Tm</th><th class="center">Pos</th><th title="Plus plays">+</th><th title="Minus plays">-</th><th title="Net plus/minus plays (+ minus -)">Net</th><th title="Estimated Defensive Runs Saved: 0.80 × Net +/- plays">DRS</th><th title="Estimated fielding wins saved: DRS ÷ 10 (10 runs ≈ 1 win)">dWAR</th><th>DP</th><th>II</th><th>CI</th><th>GL</th><th>OD</th><th>OS</th><th>CS%</th><th>PB</th></tr></thead>
          <tbody>${fldTrs.join("")}</tbody>${fldFoot}
        </table></div>`);
    }

    return parts.join("");
  }

  function renderPlayerBoxscoreSection(playerName, entries) {
    if (!entries || !entries.length) return "";
    const latest = entries[0];
    const hasBat = !!latest.bat;
    const hasPit = !!latest.pit;
    const hasFld = !!latest.fld;
    if (!hasBat && !hasPit && !hasFld) return "";

    let tab = STATE.bsPlayerTab || "auto";
    if (tab === "auto" || (tab === "batting" && !hasBat) || (tab === "pitching" && !hasPit) || (tab === "fielding" && !hasFld)) {
      tab = hasPit ? "pitching" : (hasBat ? "batting" : "fielding");
    }

    const tabsHtml = [
      hasBat ? `<button type="button" class="pill-btn${tab === "batting" ? " active" : ""}" data-bs-player-tab="batting">Batting</button>` : "",
      hasPit ? `<button type="button" class="pill-btn${tab === "pitching" ? " active" : ""}" data-bs-player-tab="pitching">Pitching</button>` : "",
      hasFld ? `<button type="button" class="pill-btn${tab === "fielding" ? " active" : ""}" data-bs-player-tab="fielding">Fielding</button>` : "",
    ].filter(Boolean).join("");

    const kvRows = (pairs) => pairs
      .filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== "—")
      .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join("");

    let body = "";
    if (tab === "pitching" && hasPit) {
      const r = latest.pit;
      const stripItems = [
        ["PC", hasVal(bsPick(r, ["pc", "PC"])) ? fmtInt(bsPick(r, ["pc", "PC"])) : "—"],
        ["PC/IP", hasVal(bsPick(r, ["pc_ip", "PC_IP", "pc_per_ip"])) ? fmtDec(bsPick(r, ["pc_ip", "PC_IP", "pc_per_ip"]), 1) : "—"],
        ["avg GSc", hasVal(bsPick(r, ["gsc_avg", "avg_gsc", "gsc", "GSc"])) ? fmtDec(bsPick(r, ["gsc_avg", "avg_gsc", "gsc", "GSc"]), 1) : "—"],
        ["QS", hasVal(bsPick(r, ["qs", "QS"])) ? fmtInt(bsPick(r, ["qs", "QS"])) : "—"],
        ["Maddux", hasVal(bsPick(r, ["maddux", "Maddux"])) ? fmtInt(bsPick(r, ["maddux", "Maddux"])) : "—"],
        ["WPA", hasVal(bsPick(r, ["wpa", "WPA"])) ? bsFmtSigned(bsPick(r, ["wpa", "WPA"]), 2) : "—"],
        ["RE24", hasVal(bsPick(r, ["re24", "RE24"])) ? bsFmtSigned(bsPick(r, ["re24", "RE24"]), 2) : "—"],
      ];
      const stripHtml = `<div class="bs-strip">${stripItems.map(([k, v]) => `<div class="bs-strip-item"><span class="bs-strip-k">${esc(k)}</span><span class="bs-strip-v">${v}</span></div>`).join("")}</div>`;

      const reliefPairs = [
        ["HLD / BS", (hasVal(bsPick(r, ["hld", "HLD"])) || hasVal(bsPick(r, ["bs", "BS"]))) ? `${fmtInt(bsPick(r, ["hld", "HLD"]) || 0)} / ${fmtInt(bsPick(r, ["bs", "BS"]) || 0)}` : "—"],
        ["IRS%", bsFmtPct(bsPick(r, ["irs_pct", "IRS_pct", "IRS%"]), 1)],
        ["SD / MD", (hasVal(bsPick(r, ["sd", "SD"])) || hasVal(bsPick(r, ["md", "MD"]))) ? `${fmtInt(bsPick(r, ["sd", "SD"]) || 0)} / ${fmtInt(bsPick(r, ["md", "MD"]) || 0)}` : "—"],
      ];
      const battedPairs = [
        ["GB%", bsFmtPct(bsPick(r, ["gb_pct", "GB_pct", "GB%"]), 1)],
        ["FB%", bsFmtPct(bsPick(r, ["fb_pct", "FB_pct", "FB%"]), 1)],
        ["HR/FB", bsFmtPct(bsPick(r, ["hr_fb", "HR_FB", "HR/FB"]), 1)],
        ["K%", bsFmtPct(bsPick(r, ["k_pct", "K_pct", "K%"]), 1)],
        ["BB%", bsFmtPct(bsPick(r, ["bb_pct", "BB_pct", "BB%"]), 1)],
        ["FIP / xFIP", (hasVal(bsPick(r, ["fip", "FIP"])) || hasVal(bsPick(r, ["xfip", "xFIP"]))) ? `${hasVal(bsPick(r, ["fip", "FIP"])) ? fmtDec(bsPick(r, ["fip", "FIP"]), 2) : "—"} / ${hasVal(bsPick(r, ["xfip", "xFIP"])) ? fmtDec(bsPick(r, ["xfip", "xFIP"]), 2) : "—"}` : "—"],
      ];
      const splitsObj = r.splits || {};
      const restObj = r.rest || splitsObj.rest || {};
      const splitPairs = [
        ["Home", esc(bsFmtSplitLine(r.home || splitsObj.home))],
        ["Away", esc(bsFmtSplitLine(r.away || splitsObj.away))],
        ["As Starter", esc(bsFmtSplitLine(splitsObj.as_sp))],
        ["As Reliever", esc(bsFmtSplitLine(splitsObj.as_rp))],
        ["0 Days Rest", esc(bsFmtSplitLine(restObj["0"]))],
        ["1 Day Rest", esc(bsFmtSplitLine(restObj["1"]))],
        ["2 Days Rest", esc(bsFmtSplitLine(restObj["2"]))],
        ["3 Days Rest", esc(bsFmtSplitLine(restObj["3"]))],
        ["4+ Days Rest", esc(bsFmtSplitLine(restObj["4+"] || restObj["4_days"] || restObj["4"] || r.rest_4))],
      ];
      if (r.batteries && typeof r.batteries === "object") {
        const bats = Object.values(r.batteries).filter(b => b && b.name && num(b.g, 0) > 0).sort((a, b) => num(b.g, 0) - num(a.g, 0));
        if (bats.length) {
          const topB = bats[0];
          splitPairs.push(["Top Catcher", `${esc(topB.name)} (${bsFmtSplitLine(topB)})`]);
        }
      }
      body = `<div class="bs-split-grid">
        <div class="bs-split-card"><h4>Batted Ball &amp; Command</h4><table class="bs-kv-table"><tbody>${kvRows(battedPairs) || '<tr><td colspan="2">—</td></tr>'}</tbody></table></div>
        <div class="bs-split-card"><h4>Bullpen / Leverage</h4><table class="bs-kv-table"><tbody>${kvRows(reliefPairs) || '<tr><td colspan="2">—</td></tr>'}</tbody></table></div>
        <div class="bs-split-card"><h4>Home / Away &amp; Rest</h4><table class="bs-kv-table"><tbody>${kvRows(splitPairs) || '<tr><td colspan="2">—</td></tr>'}</tbody></table></div>
      </div>`;
    } else if (tab === "batting" && hasBat) {
      const r = latest.bat;
      const stripItems = [
        ["ISO", hasVal(bsPick(r, ["iso", "ISO"])) ? fmtRate(bsPick(r, ["iso", "ISO"]), 3) : "—"],
        ["BABIP", hasVal(bsPick(r, ["babip", "BABIP"])) ? fmtRate(bsPick(r, ["babip", "BABIP"]), 3) : "—"],
        ["wOBA", hasVal(bsPick(r, ["woba", "wOBA"])) ? fmtRate(bsPick(r, ["woba", "wOBA"]), 3) : "—"],
        ["wRC+", hasVal(bsPick(r, ["wrc_plus", "wRC+", "wRC_plus"])) ? fmtInt(bsPick(r, ["wrc_plus", "wRC+", "wRC_plus"])) : "—"],
        ["WPA", hasVal(bsPick(r, ["wpa", "WPA"])) ? bsFmtSigned(bsPick(r, ["wpa", "WPA"]), 2) : "—"],
        ["RE24", hasVal(bsPick(r, ["re24", "RE24"])) ? bsFmtSigned(bsPick(r, ["re24", "RE24"]), 2) : "—"],
        ["Clutch", hasVal(bsPick(r, ["clutch", "Clutch"])) ? bsFmtSigned(bsPick(r, ["clutch", "Clutch"]), 2) : "—"],
      ];
      const stripHtml = `<div class="bs-strip">${stripItems.map(([k, v]) => `<div class="bs-strip-item"><span class="bs-strip-k">${esc(k)}</span><span class="bs-strip-v">${v}</span></div>`).join("")}</div>`;

      const sitObj = r.situational || r.splits || {};
      const spray = r.spray || {};
      const bbObj = r.bb_mix || r.batted_ball || {};
      const sitPairs = [
        ["2-Out RBI", hasVal(bsPick(r, ["rbi_2out", "two_out_rbi", "2out_rbi"])) ? fmtInt(bsPick(r, ["rbi_2out", "two_out_rbi", "2out_rbi"])) : "—"],
        ["RISP", esc(bsFmtSplitLine(r.risp || sitObj.risp))],
        ["Bases Loaded", esc(bsFmtSplitLine(r.loaded || r.bases_loaded || sitObj.bases_loaded))],
        ["Hit Streak (Max)", hasVal(bsPick(r, ["hit_streak_max", "max_hit_streak", "hit_streak", "streaks"])) ? esc(String(bsPick(r, ["hit_streak_max", "max_hit_streak", "hit_streak", "streaks"]))) : "—"],
      ];
      let sprayDisp = "—";
      if (hasVal(r.lf_pct) || hasVal(r.cf_pct) || hasVal(r.rf_pct)) {
        sprayDisp = `${bsFmtPct(r.lf_pct, 0)} / ${bsFmtPct(r.cf_pct, 0)} / ${bsFmtPct(r.rf_pct, 0)}`;
      } else if (spray && typeof spray === "object") {
        const sLf = num(spray.lf, 0) + num(spray.lcf, 0);
        const sCf = num(spray.cf, 0);
        const sRf = num(spray.rcf, 0) + num(spray.rf, 0);
        const sTot = sLf + sCf + sRf;
        if (sTot > 0) {
          sprayDisp = `${Math.round((sLf / sTot) * 100)}% / ${Math.round((sCf / sTot) * 100)}% / ${Math.round((sRf / sTot) * 100)}%`;
        }
      }
      const bbGb = num(bbObj.gb, 0), bbFb = num(bbObj.fb, 0), bbLd = num(bbObj.ld, 0), bbPu = num(bbObj.pu, 0);
      const bbTot = bbGb + bbFb + bbLd + bbPu;
      const fmtBbPct = (pctKeys, rawVal) => {
        const p = bsPick(bbObj, pctKeys) !== undefined ? bsPick(bbObj, pctKeys) : bsPick(r, pctKeys);
        if (hasVal(p)) return bsFmtPct(p, 1);
        if (bbTot > 0) return `${((rawVal / bbTot) * 100).toFixed(1)}%`;
        return "—";
      };
      const sprayPairs = [
        ["Spray LF / CF / RF", sprayDisp],
        ["GB%", fmtBbPct(["gb_pct", "GB%"], bbGb)],
        ["FB%", fmtBbPct(["fb_pct", "FB%"], bbFb)],
        ["LD%", fmtBbPct(["ld_pct", "LD%"], bbLd)],
        ["PU%", fmtBbPct(["pu_pct", "PU%"], bbPu)],
      ];
      const splitPairs = [
        ["Home", esc(bsFmtSplitLine(r.home || sitObj.home))],
        ["Away", esc(bsFmtSplitLine(r.away || sitObj.away))],
        ["vs LHP", esc(bsFmtSplitLine(r.vs_lhp || sitObj.vs_lhp || sitObj.vs_l))],
        ["vs RHP", esc(bsFmtSplitLine(r.vs_rhp || sitObj.vs_rhp || sitObj.vs_r))],
      ];
      body = `<div class="bs-split-grid">
        <div class="bs-split-card"><h4>Situational &amp; Streaks</h4><table class="bs-kv-table"><tbody>${kvRows(sitPairs) || '<tr><td colspan="2">—</td></tr>'}</tbody></table></div>
        <div class="bs-split-card"><h4>Spray &amp; Batted Ball</h4><table class="bs-kv-table"><tbody>${kvRows(sprayPairs) || '<tr><td colspan="2">—</td></tr>'}</tbody></table></div>
        <div class="bs-split-card"><h4>Home / Away &amp; Platoon</h4><table class="bs-kv-table"><tbody>${kvRows(splitPairs) || '<tr><td colspan="2">—</td></tr>'}</tbody></table></div>
      </div>`;
    } else if (tab === "fielding" && hasFld) {
      const f = latest.fld;
      const byPos = Array.isArray(f.by_position) ? f.by_position : (f.positions && typeof f.positions === "object" ? Object.entries(f.positions).map(([pos, val]) => Object.assign({ pos }, val)) : [f]);
      const trs = byPos.map(row => {
        const net = bsPick(row, ["net_pm", "fld_net", "plus_minus", "net", "drs"]);
        const csPct = bsPick(row, ["cs_pct", "CS%"]);
        const pb = bsPick(row, ["pb", "PB"]);
        return `<tr>
          <td class="center"><strong>${esc(row.pos || row.position || "—")}</strong></td>
          <td>${hasVal(row.inn || row.Inn) ? esc(String(row.inn || row.Inn)) : "—"}</td>
          <td>${hasVal(row.plays_made) ? fmtInt(row.plays_made) : "—"}</td>
          <td>${hasVal(row.chances || row.ch) ? fmtInt(row.chances || row.ch) : "—"}</td>
          <td class="bold">${hasVal(net) ? bsFmtSigned(net, 1) : "—"}</td>
          <td>${hasVal(csPct) ? bsFmtPct(csPct, 1) : "—"}</td>
          <td>${hasVal(pb) ? fmtInt(pb) : "—"}</td>
        </tr>`;
      }).join("");
      body = `<div class="table-wrap"><table class="stats"><thead><tr><th class="center">Pos</th><th>Inn</th><th>Plays</th><th>Ch</th><th>Fielding +/-</th><th>CS%</th><th>PB</th></tr></thead><tbody>${trs}</tbody></table></div>`;
    }

    return `
      <h2 class="section-title">Splits &amp; Breakdowns (S${latest.season})</h2>
      <div class="pill-nav" style="margin:0 0 8px;">${tabsHtml}</div>
      ${body}
    `;
  }

  function renderTeamBoxscoreSections(bsEntry, fid, s, abbr) {
    if (!bsEntry || (!bsEntry.summary && !bsEntry.players)) return { headerExtra: "", bodyHtml: "", teamObj: null };
    const tm = bsGetTeamSummary(bsEntry, fid, abbr, "");
    const headerLines = [];
    let bodyHtml = "";

    if (tm) {
      const haHome = (tm.home_w !== undefined && tm.home_l !== undefined) ? `${tm.home_w}-${tm.home_l}` : bsFmtSplitWL(tm.home || (tm.splits && tm.splits.home));
      const haAway = (tm.away_w !== undefined && tm.away_l !== undefined) ? `${tm.away_w}-${tm.away_l}` : bsFmtSplitWL(tm.away || (tm.splits && tm.splits.away));
      const oneRun = (tm.one_run_w !== undefined && tm.one_run_l !== undefined) ? `${tm.one_run_w}-${tm.one_run_l}` : bsFmtSplitWL(tm.one_run || tm["1_run"] || (tm.splits && tm.splits.one_run));
      const extraInn = (tm.extra_w !== undefined && tm.extra_l !== undefined) ? `${tm.extra_w}-${tm.extra_l}` : bsFmtSplitWL(tm.extra_inn || tm.extras || (tm.splits && tm.splits.extra_inn));
      const streak = tm.longest_streak || ((tm.w_streak_max || tm.l_streak_max) ? `W${tm.w_streak_max || 0} / L${tm.l_streak_max || 0}` : ((tm.max_win_streak || tm.max_loss_streak) ? `W${tm.max_win_streak || 0} / L${tm.max_loss_streak || 0}` : ""));
      const parts = [];
      if (haHome !== "—" || haAway !== "—") parts.push(`<strong>Home:</strong> ${esc(haHome)} &nbsp;|&nbsp; <strong>Away:</strong> ${esc(haAway)}`);
      if (oneRun !== "—") parts.push(`<strong>1-Run:</strong> ${esc(oneRun)}`);
      if (extraInn !== "—") parts.push(`<strong>Extra-Inn:</strong> ${esc(extraInn)}`);
      if (streak) parts.push(`<strong>Longest W/L:</strong> ${esc(streak)}`);
      if (parts.length) headerLines.push(`<p>${parts.join(" &nbsp;|&nbsp; ")}</p>`);

      const stripItems = [];
      if (hasVal(tm.pc || tm.PC)) stripItems.push(["Team PC", fmtInt(tm.pc || tm.PC)]);
      if (hasVal(tm.qs || tm.QS)) stripItems.push(["QS", fmtInt(tm.qs || tm.QS)]);
      if (hasVal(tm.gsc_avg || tm.avg_gsc || tm.GSc)) stripItems.push(["avg GSc", fmtDec(tm.gsc_avg || tm.avg_gsc || tm.GSc, 1)]);
      if (hasVal(tm.fld_net)) stripItems.push(["fld_net +/-", bsFmtSigned(tm.fld_net, 1)]);
      const pog = bsGetPogLeaders(bsEntry, fid, abbr, tm);
      if (pog.length) {
        const pogTxt = pog.slice(0, 3).map(p => `<a href="#/players/${esc(p.slug || slugify(p.player || p.name))}">${esc(p.player || p.name)}</a> (${fmtInt(p.pog || p.count || 0)})`).join(", ");
        stripItems.push(["POG Leaders", pogTxt]);
      }
      if (hasVal(tm.bat_wpa)) stripItems.push(["Bat WPA", bsFmtSigned(tm.bat_wpa, 2)]);
      if (hasVal(tm.bat_re24)) stripItems.push(["Bat RE24", bsFmtSigned(tm.bat_re24, 2)]);
      if (hasVal(tm.avg_li)) stripItems.push(["Bat Avg LI", fmtDec(tm.avg_li, 2)]);
      if (hasVal(tm.pit_wpa)) stripItems.push(["Pit WPA", bsFmtSigned(tm.pit_wpa, 2)]);
      if (hasVal(tm.pit_re24)) stripItems.push(["Pit RE24", bsFmtSigned(tm.pit_re24, 2)]);
      if (hasVal(tm.avg_li_pit)) stripItems.push(["Pit Avg LI", fmtDec(tm.avg_li_pit, 2)]);
      if (stripItems.length) {
        bodyHtml += `<h2 class="section-title" id="sec-bs-${fid}-${s}">Pitching, Fielding &amp; Leverage Summary</h2>
          <div class="bs-strip">${stripItems.map(([k, v]) => `<div class="bs-strip-item"><span class="bs-strip-k">${esc(k)}</span><span class="bs-strip-v">${v}</span></div>`).join("")}</div>`;
      }
      if (tm.tto && typeof tm.tto === "object") {
        const ttoKeys = ["1", "2", "3+"].filter(k => tm.tto[k]);
        if (ttoKeys.length) {
          const ttoRows = ttoKeys.map(k => {
            const o = tm.tto[k];
            return `<tr><td class="center"><strong>${k === "3+" ? "3rd+" : (k === "1" ? "1st" : "2nd")}</strong></td><td>${fmtInt(o.ab || 0)}</td><td>${fmtInt(o.h || 0)}</td><td>${fmtInt(o.hr || 0)}</td><td>${fmtInt(o.bb || 0)}</td><td>${fmtInt(o.so || 0)}</td><td>${hasVal(o.avg) ? fmtRate(o.avg, 3) : "—"}</td><td>${hasVal(o.obp) ? fmtRate(o.obp, 3) : "—"}</td><td>${hasVal(o.slg) ? fmtRate(o.slg, 3) : "—"}</td><td><strong>${hasVal(o.ops) ? fmtRate(o.ops, 3) : "—"}</strong></td></tr>`;
          }).join("");
          bodyHtml += `<h3 class="section-sub" style="margin:10px 0 4px;font-size:12.5px;">Pitching Allowed — Times Through Order (S${s} PBP)</h3>
            <div class="table-wrap"><table class="stats"><thead><tr><th class="center">TTO</th><th>AB</th><th>H</th><th>HR</th><th>BB</th><th>SO</th><th>BA</th><th>OBP</th><th>SLG</th><th>OPS</th></tr></thead><tbody>${ttoRows}</tbody></table></div>`;
        }
      }
    }

    const games = bsGetTeamGames(bsEntry, fid, abbr, tm);
    if (games.length) {
      const pidMapTs = bsBuildPidMap(bsEntry);
      const bsTeamsMap = bsGetMergedSource(bsEntry, "teams") || {};
      const resolveOpp = (oppFid, fallbackLabel) => {
        const fStr = oppFid !== undefined && oppFid !== null && oppFid !== "" ? String(oppFid) : "";
        const bsTmRec = fStr && !Array.isArray(bsTeamsMap) ? bsTeamsMap[fStr] : null;
        const ab = (fStr ? getCanonicalAbbr(fStr, (bsTmRec && bsTmRec.abbr) || "") : "") || (bsTmRec && bsTmRec.abbr) || fallbackLabel || "—";
        const full = (fStr ? getCanonicalTeamName(fStr, (bsTmRec && bsTmRec.name) || ab) : "") || (bsTmRec && bsTmRec.name) || ab;
        if (fStr && /^\d+$/.test(fStr)) {
          return `<a href="#/teams/${esc(fStr)}/${s}" title="${esc(full)}">${esc(ab)}</a>`;
        }
        return esc(ab);
      };
      const trs = games.slice(0, 10).map(rawG => {
        const g = Array.isArray(rawG) ? bsNormalizeSummaryGameRow(rawG) : rawG;
        const gidVal = g && (g.gid || g.game_id || g.id) ? String(g.gid || g.game_id || g.id) : "";
        const dt = (g && g.date) || "—";
        const isHome = g && (String(g.home_fid || g.hf) === String(fid));
        const oppFid = g ? (isHome ? (g.away_fid || g.af) : (g.home_fid || g.hf)) : "";
        const oppFallback = g ? (isHome ? (g.away || g.away_abbr) : (g.home || g.home_abbr)) : "";
        const oppCell = (g && g.opponent) ? esc(g.opponent) : `${isHome ? "vs" : "@"} ${resolveOpp(oppFid, oppFallback)}`;
        const score = (g && g.score) || (g && hasVal(g.rs) && hasVal(g.ra) ? `${Number(g.rs) > Number(g.ra) ? "W" : "L"} ${g.rs}-${g.ra}` : (g && hasVal(g.ar) && hasVal(g.hr) ? `${isHome ? (Number(g.hr) > Number(g.ar) ? "W" : "L") : (Number(g.ar) > Number(g.hr) ? "W" : "L")} ${isHome ? `${g.hr}-${g.ar}` : `${g.ar}-${g.hr}`}` : "—"));
        const boxHref = gidVal ? `#/boxes/${s}/${esc(gidVal)}` : "";
        const dtCell = boxHref ? `<a href="${boxHref}">${esc(dt)}</a>` : esc(dt);
        const scoreCell = boxHref ? `<a href="${boxHref}"><strong>${esc(score)}</strong></a> <a class="bref-box-link" href="${boxHref}">boxscore</a>` : `<strong>${esc(score)}</strong>`;
        const park = (g && (g.park || g.ballpark)) || "—";
        const decParts = [];
        if (g && g.wp) decParts.push(`W: ${bsPlayerLink(g.wp, pidMapTs)}`);
        if (g && g.lp) decParts.push(`L: ${bsPlayerLink(g.lp, pidMapTs)}`);
        if (g && g.sv) decParts.push(`SV: ${bsPlayerLink(g.sv, pidMapTs)}`);
        const decHtml = decParts.length ? decParts.join(" / ") : esc((g && g.decision) || "—");
        const pogTxt = bsCleanPog(g && (g.pog || g.player_of_game));
        const pogPid = (g && g.pog_pid) || "";
        let pogCell = "";
        if (pogTxt && pogPid && pidMapTs[String(pogPid)]) {
          pogCell = `<a href="#/players/${esc(pidMapTs[String(pogPid)].slug)}">${esc(pogTxt)}</a>`;
        } else if (pogTxt) {
          pogCell = esc(pogTxt);
        } else if (pogPid) {
          pogCell = bsPlayerLink(pogPid, pidMapTs);
        }
        return `<tr>
          <td class="center">${dtCell}</td>
          <td class="left">${oppCell}</td>
          <td class="center">${scoreCell}</td>
          <td class="left">${esc(park)}</td>
          <td class="left">${decHtml}</td>
          <td class="left">${pogCell}</td>
        </tr>`;
      }).join("");
      const pastBsSeasons = getBoxscoreSeasonsDesc().filter(y => Number(y) !== Number(s));
      const pastBsHtml = pastBsSeasons.length
        ? `<div class="bs-past-seasons" style="margin:6px 0 0;font-size:11.5px;color:#444;">Past seasons with box scores: ${pastBsSeasons.map(y => `<a href="#/teams/${esc(fid)}/${y}/schedule">S${y}</a>`).join(", ")}</div>`
        : "";
      bodyHtml += `<h2 class="section-title">Recent Games (Last 10) <span class="sub"><a href="#/teams/${esc(fid)}/${s}/schedule">Schedule &amp; Results &raquo;</a></span></h2>
        <div class="table-wrap"><table class="stats"><thead><tr><th class="center">Date</th><th class="left">Opponent</th><th class="center">Score</th><th class="left">Park</th><th class="left">W/L Pitcher</th><th class="left">POG</th></tr></thead><tbody>${trs}</tbody></table></div>${pastBsHtml}`;
    }

    return { headerExtra: headerLines.join(""), bodyHtml, teamObj: tm };
  }

  function renderBoxscoreRecordsSection(bsEntries, lf, ff, selectedSeason, availSeasons) {
    if (!bsEntries || !bsEntries.length) return "";
    const targetSeason = selectedSeason ? Number(selectedSeason) : Number(bsEntries[0].season);
    const activeEntries = bsEntries.filter(en => Number(en.season) === targetSeason);
    if (!activeEntries.length) return "";

    const abbrToInfo = {};
    const fidToInfo = {};
    toFranchiseArray(STATE.index && STATE.index.franchises).forEach(fr => {
      if (!fr || fr.fid === undefined) return;
      const fidStr = String(fr.fid);
      const ab = String(getCanonicalAbbr(fidStr, fr.abbr || "") || fr.abbr || "").toUpperCase();
      const lgStr = String(fr.lg || "").toUpperCase().includes("NL") ? "NL" : (String(fr.lg || "").toUpperCase().includes("AL") ? "AL" : String(fr.lg || "").toUpperCase());
      const info = { fid: fidStr, abbr: ab, lg: lgStr };
      fidToInfo[fidStr] = info;
      if (ab) abbrToInfo[ab] = info;
    });

    const matchesFilter = (r) => {
      let rowFids = [];
      let rowLgs = [];
      if (r.fid !== undefined && r.fid !== null && r.fid !== "") {
        const fs = String(r.fid);
        rowFids.push(fs);
        if (fidToInfo[fs] && fidToInfo[fs].lg) rowLgs.push(fidToInfo[fs].lg);
      }
      const tms = Array.isArray(r.teams) ? r.teams : (r.team || r.abbr ? [r.team || r.abbr] : []);
      tms.forEach(t => {
        const ab = String(t || "").toUpperCase();
        const inf = abbrToInfo[ab];
        if (inf) {
          if (!rowFids.includes(inf.fid)) rowFids.push(inf.fid);
          if (inf.lg && !rowLgs.includes(inf.lg)) rowLgs.push(inf.lg);
        }
      });
      if (r.lg || r.league) {
        const directLg = String(r.lg || r.league).toUpperCase().includes("NL") ? "NL" : "AL";
        if (!rowLgs.includes(directLg)) rowLgs.push(directLg);
      }
      if (ff && ff !== "ALL") {
        if (!rowFids.includes(String(ff))) return false;
      }
      if (lf && lf !== "ALL") {
        if (!rowLgs.includes(String(lf).toUpperCase())) return false;
      }
      return true;
    };

    const getRowTeamLabel = (r) => {
      if (ff && ff !== "ALL" && fidToInfo[String(ff)]) return fidToInfo[String(ff)].abbr;
      if (r.team || r.abbr) return String(r.team || r.abbr);
      if (Array.isArray(r.teams) && r.teams.length) return r.teams.join("/");
      return "";
    };

    const batRows = [], pitRows = [], fldRows = [], pogRows = [];
    activeEntries.forEach(entry => {
      const s = entry.season;
      if (entry.players) {
        bsNormalizeBucketList(entry.players, "batting").forEach(r0 => {
          if (!matchesFilter(r0)) return;
          const r = (ff && ff !== "ALL") ? bsGetTeamStint(r0, ff, fidToInfo[String(ff)] && fidToInfo[String(ff)].abbr) : r0;
          const cleanNm = bsCleanPlayerName(r.player || r.name || "");
          if (!cleanNm) return;
          const tmLbl = getRowTeamLabel(r);
          batRows.push(Object.assign({}, r, { season: s, slug: slugify(cleanNm), player: cleanNm, meta: `S${s}${tmLbl ? " " + tmLbl : ""}` }));
        });
        bsNormalizeBucketList(entry.players, "pitching").forEach(r0 => {
          if (!matchesFilter(r0)) return;
          const r = (ff && ff !== "ALL") ? bsGetTeamStint(r0, ff, fidToInfo[String(ff)] && fidToInfo[String(ff)].abbr) : r0;
          const cleanNm = bsCleanPlayerName(r.player || r.name || "");
          if (!cleanNm) return;
          const tmLbl = getRowTeamLabel(r);
          pitRows.push(Object.assign({}, r, { season: s, slug: slugify(cleanNm), player: cleanNm, meta: `S${s}${tmLbl ? " " + tmLbl : ""}` }));
        });
        bsNormalizeBucketList(entry.players, "fielding").forEach(r0 => {
          if (!matchesFilter(r0)) return;
          const r = (ff && ff !== "ALL") ? bsGetTeamStint(r0, ff, fidToInfo[String(ff)] && fidToInfo[String(ff)].abbr) : r0;
          const cleanNm = bsCleanPlayerName(r.player || r.name || "");
          if (!cleanNm) return;
          const tmLbl = getRowTeamLabel(r);
          fldRows.push(Object.assign({}, r, { season: s, slug: slugify(cleanNm), player: cleanNm, meta: `S${s}${tmLbl ? " " + tmLbl : ""}` }));
        });
      }
      const pogListRec = bsGetMergedSource(entry, "pog_leaders");
      if (Array.isArray(pogListRec)) {
        pogListRec.forEach(p => {
          if (!matchesFilter(p)) return;
          const cleanNm = bsCleanPlayerName(p.player || p.name || "");
          if (!cleanNm) return;
          const tmLbl = getRowTeamLabel(p);
          pogRows.push({
            season: s,
            slug: slugify(cleanNm),
            player: cleanNm,
            meta: `S${s}${tmLbl ? " " + tmLbl : ""}`,
            pog: num(p.pog !== undefined ? p.pog : p.count),
          });
        });
      }
    });

    const cards = [];
    const addCard = (title, rows, key, fmt) => {
      const valid = rows.filter(r => hasVal(r[key])).sort((a, b) => Number(b[key]) - Number(a[key])).slice(0, 5);
      if (!valid.length) return;
      const trs = valid.map((r, i) => `<tr><td class="rank">${i + 1}.</td><td class="left"><a href="#/players/${esc(r.slug)}">${esc(r.player)}</a> <span class="rec-meta">(${esc(r.meta)})</span></td><td class="bold">${fmt(r[key])}</td></tr>`).join("");
      cards.push(`<div class="rec-card"><h3><span>${esc(title)}</span></h3><table class="mini"><tbody>${trs}</tbody></table></div>`);
    };
    addCard("PC (Pitching)", pitRows, "pc", fmtInt);
    addCard("QS (Quality Starts)", pitRows, "qs", fmtInt);
    addCard("avg GSc", pitRows, pitRows.some(r => hasVal(r.gsc_avg)) ? "gsc_avg" : "avg_gsc", v => fmtDec(v, 1));
    addCard("WPA (Pitching)", pitRows, "wpa", v => bsFmtSigned(v, 2));
    addCard("WPA (Batting)", batRows, "wpa", v => bsFmtSigned(v, 2));
    addCard("RE24 (Batting)", batRows, "re24", v => bsFmtSigned(v, 2));
    addCard("2-Out RBI", batRows, batRows.some(r => hasVal(r.rbi_2out)) ? "rbi_2out" : "two_out_rbi", fmtInt);
    addCard("Fielding +/-", fldRows, fldRows.some(r => hasVal(r.net_pm)) ? "net_pm" : "fld_net", v => bsFmtSigned(v, 1));
    addCard("POG", pogRows, "pog", fmtInt);

    const seasonsList = Array.isArray(availSeasons) && availSeasons.length ? availSeasons : bsEntries.map(e => Number(e.season));
    const seasonSel = `<label style="font-size:12px;font-weight:400;margin-left:10px;">Season: <select id="bs-leaders-season-select" style="font-size:12px;padding:1px 4px;">${
      seasonsList.map(y => `<option value="${y}"${Number(y) === targetSeason ? " selected" : ""}>S${y}</option>`).join("")
    }</select></label>`;

    if (!cards.length) return `<h2 class="section-title">Season Leaders ${seasonSel}</h2><div class="empty-note">No records found.</div>`;
    return `<h2 class="section-title">Season Leaders ${seasonSel}</h2><div class="rec-grid">${cards.join("")}</div>`;
  }

  async function fetchGzipJsonQuiet(url) {
    try {
      const res = await fetch(url);
      if (!res || !res.ok) return null;
      if (typeof DecompressionStream === "function" && res.body && typeof res.body.pipeThrough === "function") {
        const ds = new DecompressionStream("gzip");
        const stream = res.body.pipeThrough(ds);
        const text = await new Response(stream).text();
        return JSON.parse(text);
      }
      // Fallback if environment lacks DecompressionStream (e.g., already decoded by server)
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  async function ensureBoxscoreGamesLoaded(seasonNum) {
    const s = Number(seasonNum);
    if (!s || isNaN(s) || s < 68) return null;
    if (Object.prototype.hasOwnProperty.call(STATE.boxscoreGamesCache, s)) {
      return STATE.boxscoreGamesCache[s];
    }
    const pad = padSeason2(s);
    let data = await fetchGzipJsonQuiet(`data/boxscores/games/s${pad}_games.json.gz`);
    if (!data) {
      data = await fetchJsonQuiet(`data/boxscores/games/s${pad}_games.json`);
    }
    if (!data || typeof data !== "object") {
      STATE.boxscoreGamesCache[s] = null;
      return null;
    }
    STATE.boxscoreGamesCache[s] = data;
    return data;
  }

  function bsFindGameInCollection(gamesData, gid) {
    if (!gamesData || typeof gamesData !== "object") return null;
    const gStr = String(gid);
    const pool = (gamesData.games && typeof gamesData.games === "object") ? gamesData.games : gamesData;
    if (Array.isArray(pool)) {
      return pool.find(g => g && (String(g.gid || g.game_id || g.id || "") === gStr)) || null;
    }
    if (pool[gStr]) return pool[gStr];
    for (const [k, v] of Object.entries(pool)) {
      if (v && typeof v === "object" && (String(k) === gStr || String(v.gid || v.game_id || v.id || "") === gStr)) {
        return v;
      }
    }
    return null;
  }

  function bsNormalizeSummaryGameRow(raw) {
    if (!raw) return null;
    // Compact array schema from hbd_boxscore_scraper.py:
    // ["gid","date","po","af","hf","ar","hr","ah","hh","ae","he","park","pog_pid","pog","aline","hline","wp","lp","sv"]
    if (Array.isArray(raw)) {
      return {
        gid: String(raw[0] || ""),
        date: raw[1] || "",
        po: Boolean(raw[2]),
        af: raw[3] !== undefined && raw[3] !== null ? String(raw[3]) : "",
        hf: raw[4] !== undefined && raw[4] !== null ? String(raw[4]) : "",
        ar: raw[5],
        hr: raw[6],
        ah: raw[7],
        hh: raw[8],
        ae: raw[9],
        he: raw[10],
        park: raw[11] || "",
        pog_pid: raw[12] !== undefined && raw[12] !== null ? String(raw[12]) : "",
        pog: raw[13] || "",
        aline: Array.isArray(raw[14]) ? raw[14] : (typeof raw[14] === "string" ? raw[14].split("") : []),
        hline: Array.isArray(raw[15]) ? raw[15] : (typeof raw[15] === "string" ? raw[15].split("") : []),
        wp: raw[16] || "",
        lp: raw[17] || "",
        sv: raw[18] || "",
      };
    }
    if (typeof raw === "object") {
      return {
        gid: String(raw.gid || raw.game_id || raw.id || ""),
        date: raw.date || raw.game_date || "",
        po: Boolean(raw.po || raw.playoffs || raw.is_playoff),
        af: raw.af !== undefined ? String(raw.af) : (raw.away_fid !== undefined ? String(raw.away_fid) : ""),
        hf: raw.hf !== undefined ? String(raw.hf) : (raw.home_fid !== undefined ? String(raw.home_fid) : ""),
        away_name: raw.away_name || raw.away || raw.away_team || "",
        home_name: raw.home_name || raw.home || raw.home_team || "",
        ar: bsPick(raw, ["ar", "away_r", "away_runs"]),
        hr: bsPick(raw, ["hr", "home_r", "home_runs"]),
        ah: bsPick(raw, ["ah", "away_h", "away_hits"]),
        hh: bsPick(raw, ["hh", "home_h", "home_hits"]),
        ae: bsPick(raw, ["ae", "away_e", "away_errors"]),
        he: bsPick(raw, ["he", "home_e", "home_errors"]),
        park: raw.park || raw.ballpark || raw.stadium || "",
        pog_pid: raw.pog_pid !== undefined ? String(raw.pog_pid) : "",
        pog: raw.pog || raw.player_of_game || "",
        aline: Array.isArray(raw.aline) ? raw.aline : (typeof raw.aline === "string" ? raw.aline.split("") : (Array.isArray(raw.away_line) ? raw.away_line : [])),
        hline: Array.isArray(raw.hline) ? raw.hline : (typeof raw.hline === "string" ? raw.hline.split("") : (Array.isArray(raw.home_line) ? raw.home_line : [])),
        wp: raw.wp || raw.winning_pitcher || "",
        lp: raw.lp || raw.losing_pitcher || "",
        sv: raw.sv || raw.save_pitcher || "",
      };
    }
    return null;
  }

  function bsFindSummaryGameRow(summaryData, gid) {
    if (!summaryData || typeof summaryData !== "object") return null;
    const gStr = String(gid);
    const list = summaryData._games || summaryData.games || summaryData.box_scores || summaryData.recent_games;
    if (Array.isArray(list)) {
      for (const item of list) {
        const norm = bsNormalizeSummaryGameRow(item);
        if (norm && norm.gid === gStr) return norm;
      }
    } else if (list && typeof list === "object" && list[gStr]) {
      return bsNormalizeSummaryGameRow(list[gStr]);
    }
    // Also check team-local games arrays
    if (summaryData.teams && typeof summaryData.teams === "object") {
      for (const t of Object.values(summaryData.teams)) {
        if (!t || typeof t !== "object") continue;
        const tList = t.games || t.recent_games || t.box_scores;
        if (!Array.isArray(tList)) continue;
        for (const item of tList) {
          const norm = bsNormalizeSummaryGameRow(item);
          if (norm && norm.gid === gStr) return norm;
        }
      }
    }
    return null;
  }

  function bsCleanPlayerName(nm) {
    if (nm === null || nm === undefined) return "";
    const s = String(nm).trim();
    if (!s || /^(null|undefined|none|n\/a)$/i.test(s)) return "";
    return s.replace(/,\s*[WLSBH](?:,\s*[WLSBH])?\s*\([^)]*\)\s*$/i, "").replace(/\s*\(\d+-\d+\)\s*$/, "").trim();
  }

  function bsCleanPog(val) {
    if (val === null || val === undefined) return "";
    const s = String(val).trim();
    if (!s || /^(null|undefined|none|n\/a)$/i.test(s)) return "";
    return s;
  }

  function bsBuildPidMap(bsEntry) {
    const map = {};
    const addObj = (o) => {
      if (!o || typeof o !== "object") return;
      const pid = o.pid !== undefined && o.pid !== null ? String(o.pid) : "";
      const rawName = o.player || o.name || "";
      const name = bsCleanPlayerName(rawName);
      if (pid && name) map[pid] = { name, slug: slugify(name) };
    };
    if (bsEntry && bsEntry.players) {
      ["batting", "pitching", "fielding"].forEach(cat => {
        bsNormalizeBucketList(bsEntry.players, cat).forEach(r => {
          const p = r.pid !== undefined ? String(r.pid) : (r._key && /^\d+$/.test(r._key) ? r._key : "");
          const name = bsCleanPlayerName(r.player || r.name || "");
          if (p && name) map[p] = { name, slug: slugify(name) };
        });
      });
    }
    if (STATE.playerIndex && typeof STATE.playerIndex === "object") {
      Object.values(STATE.playerIndex).forEach(addObj);
    }
    return map;
  }

  function bsPlayerLink(val, pidMap, fallbackName) {
    if (val && typeof val === "object") {
      const pid = val.pid !== undefined && val.pid !== null ? String(val.pid) : "";
      const name = bsCleanPlayerName(val.name || val.player || (pid && pidMap[pid] ? pidMap[pid].name : "") || fallbackName || "");
      if (!name) return "";
      const sl = slugify(name);
      return `<a href="#/players/${esc(sl)}">${esc(name)}</a>`;
    }
    const cleanFb = bsCleanPlayerName(fallbackName);
    if (val === undefined || val === null || val === "") return cleanFb ? `<a href="#/players/${esc(slugify(cleanFb))}">${esc(cleanFb)}</a>` : "";
    const s = String(val).trim();
    if (!s || /^(null|undefined|none)$/i.test(s)) return "";
    if (/^\d+$/.test(s) && pidMap[s]) {
      return `<a href="#/players/${esc(pidMap[s].slug)}">${esc(pidMap[s].name)}</a>`;
    }
    if (/^\d+$/.test(s) && cleanFb) {
      return `<a href="#/players/${esc(slugify(cleanFb))}">${esc(cleanFb)}</a>`;
    }
    const cleaned = bsCleanPlayerName(s);
    if (!cleaned) return "";
    return `<a href="#/players/${esc(slugify(cleaned))}">${esc(cleaned)}</a>`;
  }

  function bsBuildBoxRows(rawList, pidMap) {
    if (!Array.isArray(rawList)) return [];
    return rawList.map(r => {
      if (!r || typeof r !== "object") return null;
      const pid = r.pid !== undefined && r.pid !== null ? String(r.pid) : "";
      const name = r.name || r.player || (pid && pidMap[pid] ? pidMap[pid].name : (pid ? `Player ${pid}` : "—"));
      return Object.assign({}, r, { _pid: pid, _name: name, _slug: r.slug || (pid && pidMap[pid] ? pidMap[pid].slug : slugify(name)) });
    }).filter(Boolean);
  }

  function bsParseDateRank(dt) {
    const m = String(dt || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s*(AM|PM2|PM)?/i);
    if (!m) return 0;
    const yr = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    const mo = Number(m[1]), dy = Number(m[2]);
    const slot = (m[4] || "").toUpperCase();
    const sRank = slot === "AM" ? 1 : (slot === "PM" ? 2 : (slot === "PM2" ? 3 : 0));
    return yr * 100000 + mo * 1000 + dy * 10 + sRank;
  }

  function bsGetCumulativeThroughGame(seasonNum, bsEntry, gamesCacheObj, targetGid) {
    if (!bsEntry || !bsEntry.summary || !gamesCacheObj) return null;
    if (!STATE.boxscoreCumCache) STATE.boxscoreCumCache = {};
    const sKey = String(seasonNum);
    if (!STATE.boxscoreCumCache[sKey]) {
      const gamesDict = (gamesCacheObj.games && typeof gamesCacheObj.games === "object" && !Array.isArray(gamesCacheObj.games))
        ? gamesCacheObj.games
        : gamesCacheObj;
      const srcGames = bsEntry.summary._games || bsEntry.summary.games || [];
      const regGames = (Array.isArray(srcGames) ? srcGames : Object.values(srcGames))
        .map(g => bsNormalizeSummaryGameRow(g))
        .filter(g => g && g.gid && !g.po);
      regGames.sort((a, b) => (bsParseDateRank(a.date) - bsParseDateRank(b.date)) || String(a.gid).localeCompare(String(b.gid)));

      const batTot = {};
      const pitTot = {};
      const byGid = {};

      for (const sg of regGames) {
        const gid = String(sg.gid);
        const fg = gamesDict[gid];
        if (!fg || typeof fg !== "object") continue;
        const bSnap = {};
        const pSnap = {};

        const bArr = Array.isArray(fg.b) ? fg.b : [];
        for (const r of bArr) {
          if (!Array.isArray(r) || r.length < 13) continue;
          const pid = String(r[1] ?? "");
          if (!pid) continue;
          if (!batTot[pid]) batTot[pid] = { ab: 0, h: 0, bb: 0, b2: 0, b3: 0, hr: 0 };
          const t = batTot[pid];
          t.ab += num(r[4] || 0);
          t.h += num(r[6] || 0);
          t.bb += num(r[8] || 0);
          t.b2 += num(r[10] || 0);
          t.b3 += num(r[11] || 0);
          t.hr += num(r[12] || 0);
          const tb = t.h + t.b2 + 2 * t.b3 + 3 * t.hr;
          const ba = t.ab > 0 ? t.h / t.ab : null;
          const obpDen = t.ab + t.bb;
          const obp = obpDen > 0 ? (t.h + t.bb) / obpDen : null;
          const slg = t.ab > 0 ? tb / t.ab : null;
          const ops = (obp !== null && slg !== null) ? (obp + slg) : null;
          bSnap[pid] = { ba, obp, slg, ops };
        }

        const pArr = Array.isArray(fg.p) ? fg.p : [];
        for (const r of pArr) {
          if (!Array.isArray(r) || r.length < 8) continue;
          const pid = String(r[1] ?? "");
          if (!pid) continue;
          if (!pitTot[pid]) pitTot[pid] = { thirds: 0, er: 0 };
          const t = pitTot[pid];
          t.thirds += ipToThirds(r[4], String(r[4] || "0"));
          t.er += num(r[7] || 0);
          const era = t.thirds > 0 ? (t.er * 27) / t.thirds : null;
          pSnap[pid] = { era };
        }

        byGid[gid] = { b: bSnap, p: pSnap };
      }
      STATE.boxscoreCumCache[sKey] = byGid;
    }
    return STATE.boxscoreCumCache[sKey][String(targetGid)] || null;
  }

  function renderBoxBattingTable(title, rawRows, pidMap, extraFoot) {
    const rows = bsBuildBoxRows(rawRows, pidMap);
    if (!rows.length) return "";
    let totAB = 0, totR = 0, totH = 0, totRBI = 0, totBB = 0, totSO = 0, totPA = 0, tot2B = 0, tot3B = 0, totHR = 0, totSB = 0, totCS = 0, totTB = 0, totLOB = 0, tot2OutRBI = 0;
    const notes2B = [], notes3B = [], notesHR = [], notesSB = [], notesCS = [];

    const trs = rows.map(r => {
      const ab = num(bsPick(r, ["ab", "AB"]) || 0);
      const rn = num(bsPick(r, ["r", "R"]) || 0);
      const h = num(bsPick(r, ["h", "H"]) || 0);
      const rbi = num(bsPick(r, ["rbi", "RBI"]) || 0);
      const bb = num(bsPick(r, ["bb", "BB"]) || 0);
      const so = num(bsPick(r, ["so", "SO", "k", "K"]) || 0);
      const hbp = num(bsPick(r, ["hbp", "HBP"]) || 0);
      const sf = num(bsPick(r, ["sf", "SF"]) || 0);
      const sh = num(bsPick(r, ["sh", "SH"]) || 0);
      const pa = hasVal(bsPick(r, ["pa", "PA"])) ? num(bsPick(r, ["pa", "PA"])) : (ab + bb + hbp + sf + sh);
      const b2 = num(bsPick(r, ["2b", "2B", "b2", "doubles"]) || 0);
      const b3 = num(bsPick(r, ["3b", "3B", "b3", "triples"]) || 0);
      const hr = num(bsPick(r, ["hr", "HR"]) || 0);
      const sb = num(bsPick(r, ["sb", "SB"]) || 0);
      const cs = num(bsPick(r, ["cs", "CS"]) || 0);
      const lob = num(bsPick(r, ["lob", "LOB"]) || 0);
      const rbi2 = num(bsPick(r, ["two_out_rbi", "2out_rbi", "rbi_2out"]) || 0);
      const tb = hasVal(bsPick(r, ["tb", "TB"])) ? num(bsPick(r, ["tb", "TB"])) : (h + b2 + 2 * b3 + 3 * hr);

      totAB += ab; totR += rn; totH += h; totRBI += rbi; totBB += bb; totSO += so; totPA += pa;
      tot2B += b2; tot3B += b3; totHR += hr; totSB += sb; totCS += cs; totTB += tb; totLOB += lob; tot2OutRBI += rbi2;

      if (b2 > 0) notes2B.push(`${esc(r._name)}${b2 > 1 ? ` ${b2}` : ""}`);
      if (b3 > 0) notes3B.push(`${esc(r._name)}${b3 > 1 ? ` ${b3}` : ""}`);
      if (hr > 0) notesHR.push(`${esc(r._name)}${hr > 1 ? ` ${hr}` : ""}`);
      if (sb > 0) notesSB.push(`${esc(r._name)}${sb > 1 ? ` ${sb}` : ""}`);
      if (cs > 0) notesCS.push(`${esc(r._name)}${cs > 1 ? ` ${cs}` : ""}`);

      const baVal = bsPick(r, ["ba", "BA", "avg", "AVG"]);
      const obpVal = bsPick(r, ["obp", "OBP"]);
      const slgVal = bsPick(r, ["slg", "SLG"]);
      const opsVal = bsPick(r, ["ops", "OPS"]);
      const pos = r.pos || r.position || "";
      const posHtml = pos ? `<span class="bref-pos-tag">${esc(pos)}</span>` : "";

      return `<tr>
        <td class="left"><a href="#/players/${esc(r._slug)}">${esc(r._name)}</a>${posHtml}</td>
        <td>${ab}</td><td>${rn}</td><td>${h}</td><td>${rbi}</td><td>${bb}</td><td>${so}</td><td>${pa}</td>
        <td>${hasVal(baVal) ? fmtRate(baVal, 3) : ""}</td>
        <td>${hasVal(obpVal) ? fmtRate(obpVal, 3) : ""}</td>
        <td>${hasVal(slgVal) ? fmtRate(slgVal, 3) : ""}</td>
        <td>${hasVal(opsVal) ? fmtRate(opsVal, 3) : ""}</td>
      </tr>`;
    }).join("");

    const footParts = [];
    if (notes2B.length) footParts.push(`<strong>2B:</strong> ${notes2B.join("; ")}`);
    if (notes3B.length) footParts.push(`<strong>3B:</strong> ${notes3B.join("; ")}`);
    if (notesHR.length) footParts.push(`<strong>HR:</strong> ${notesHR.join("; ")}`);
    if (totTB > 0) footParts.push(`<strong>TB:</strong> ${totTB}`);
    if (totRBI > 0) footParts.push(`<strong>RBI:</strong> ${totRBI}`);
    if (tot2OutRBI > 0) footParts.push(`<strong>2-out RBI:</strong> ${tot2OutRBI}`);
    if (notesSB.length) footParts.push(`<strong>SB:</strong> ${notesSB.join("; ")}`);
    if (notesCS.length) footParts.push(`<strong>CS:</strong> ${notesCS.join("; ")}`);
    const teamLob = (extraFoot && hasVal(extraFoot.lob)) ? extraFoot.lob : (totLOB > 0 ? totLOB : null);
    if (teamLob !== null) footParts.push(`<strong>Team LOB:</strong> ${teamLob}`);

    const footHtml = footParts.length ? `<div class="bref-box-footnotes"><strong>BATTING</strong> &mdash; ${footParts.join(". ")}.</div>` : "";
    return `
      <h2 class="section-title">${esc(title)} Batting</h2>
      <div class="table-wrap">
        <table class="bref-box-tbl">
          <thead><tr><th class="left">Batting</th><th>AB</th><th>R</th><th>H</th><th>RBI</th><th>BB</th><th>SO</th><th>PA</th><th>BA</th><th>OBP</th><th>SLG</th><th>OPS</th></tr></thead>
          <tbody>${trs}</tbody>
          <tfoot><tr><td class="left">Team Totals</td><td>${totAB}</td><td>${totR}</td><td>${totH}</td><td>${totRBI}</td><td>${totBB}</td><td>${totSO}</td><td>${totPA}</td><td></td><td></td><td></td><td></td></tr></tfoot>
        </table>
      </div>
      ${footHtml}
    `;
  }

  function renderBoxPitchingTable(title, rawRows, pidMap) {
    const rows = bsBuildBoxRows(rawRows, pidMap);
    if (!rows.length) return "";
    const hasBF = rows.some(r => hasVal(bsPick(r, ["bf", "BF", "tbf", "TBF"])));
    let totThirds = 0, totH = 0, totR = 0, totER = 0, totBB = 0, totSO = 0, totHR = 0, totBF = 0, totPit = 0, totGB = 0, totFB = 0;

    const trs = rows.map(r => {
      const ipRaw = bsPick(r, ["ip", "IP"]);
      const thirds = ipToThirds(ipRaw, String(ipRaw || "0"));
      const h = num(bsPick(r, ["h", "H"]) || 0);
      const rn = num(bsPick(r, ["r", "R"]) || 0);
      const er = num(bsPick(r, ["er", "ER"]) || 0);
      const bb = num(bsPick(r, ["bb", "BB"]) || 0);
      const so = num(bsPick(r, ["so", "SO", "k", "K"]) || 0);
      const hr = num(bsPick(r, ["hr", "HR"]) || 0);
      const eraVal = bsPick(r, ["era", "ERA"]);
      const bf = bsPick(r, ["bf", "BF", "tbf", "TBF"]);
      const pit = bsPick(r, ["pc", "PC", "pit", "Pit", "pitches"]);
      const gb = bsPick(r, ["gb", "GB"]);
      const fb = bsPick(r, ["fb", "FB"]);
      const gsc = bsPick(r, ["gsc", "GSc", "game_score"]);
      const dec = r.dec || r.decision || "";

      totThirds += thirds; totH += h; totR += rn; totER += er; totBB += bb; totSO += so; totHR += hr;
      if (hasVal(bf)) totBF += num(bf);
      if (hasVal(pit)) totPit += num(pit);
      if (hasVal(gb)) totGB += num(gb);
      if (hasVal(fb)) totFB += num(fb);

      const decHtml = dec ? `<span class="bref-dec-tag">${esc(dec)}</span>` : "";
      return `<tr>
        <td class="left"><a href="#/players/${esc(r._slug)}">${esc(r._name)}</a>${decHtml}</td>
        <td>${thirdsToIpStr(thirds)}</td><td>${h}</td><td>${rn}</td><td>${er}</td><td>${bb}</td><td>${so}</td><td>${hr}</td>
        <td>${hasVal(eraVal) ? fmtDec(eraVal, 2) : ""}</td>
        ${hasBF ? `<td>${hasVal(bf) ? fmtInt(bf) : ""}</td>` : ""}
        <td>${hasVal(pit) ? fmtInt(pit) : ""}</td>
        <td>${hasVal(gb) ? fmtInt(gb) : ""}</td>
        <td>${hasVal(fb) ? fmtInt(fb) : ""}</td>
        <td>${hasVal(gsc) ? fmtInt(gsc) : ""}</td>
      </tr>`;
    }).join("");

    const teamEra = totThirds > 0 ? fmtDec((totER * 27) / totThirds, 2) : "";
    return `
      <h2 class="section-title">${esc(title)} Pitching</h2>
      <div class="table-wrap">
        <table class="bref-box-tbl">
          <thead><tr><th class="left">Pitching</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>BB</th><th>SO</th><th>HR</th><th>ERA</th>${hasBF ? "<th>BF</th>" : ""}<th>Pit</th><th>GB</th><th>FB</th><th>GSc</th></tr></thead>
          <tbody>${trs}</tbody>
          <tfoot><tr><td class="left">Team Totals</td><td>${thirdsToIpStr(totThirds)}</td><td>${totH}</td><td>${totR}</td><td>${totER}</td><td>${totBB}</td><td>${totSO}</td><td>${totHR}</td><td>${teamEra}</td>${hasBF ? `<td>${totBF || ""}</td>` : ""}<td>${totPit || ""}</td><td>${totGB || ""}</td><td>${totFB || ""}</td><td></td></tr></tfoot>
        </table>
      </div>
    `;
  }

  function renderBoxFieldingTable(title, rawRows, pidMap) {
    const rows = bsBuildBoxRows(rawRows, pidMap);
    if (!rows.length) return "";
    let totPO = 0, totA = 0, totE = 0, totDP = 0, totSB = 0, totCS = 0, totPB = 0, totPlus = 0, totMinus = 0;
    const notesE = [], notesDP = [];

    const trs = rows.map(r => {
      const po = num(bsPick(r, ["po", "PO"]) || 0);
      const a = num(bsPick(r, ["a", "A"]) || 0);
      const e = num(bsPick(r, ["e", "E"]) || 0);
      const dp = num(bsPick(r, ["dp", "DP"]) || 0);
      const sb = num(bsPick(r, ["sb", "SB"]) || 0);
      const cs = num(bsPick(r, ["cs", "CS"]) || 0);
      const pb = num(bsPick(r, ["pb", "PB"]) || 0);
      const plus = num(bsPick(r, ["plus", "+"]) || 0);
      const minus = num(bsPick(r, ["minus", "-"]) || 0);
      const net = hasVal(bsPick(r, ["net", "fld_net", "Net"])) ? num(bsPick(r, ["net", "fld_net", "Net"])) : (plus - minus);
      totPO += po; totA += a; totE += e; totDP += dp; totSB += sb; totCS += cs; totPB += pb; totPlus += plus; totMinus += minus;
      if (e > 0) notesE.push(`${esc(r._name)}${e > 1 ? ` ${e}` : ""}`);
      if (dp > 0) notesDP.push(`${esc(r._name)}${dp > 1 ? ` ${dp}` : ""}`);
      const pos = r.pos || r.position || "";
      const posHtml = pos ? `<span class="bref-pos-tag">${esc(pos)}</span>` : "";
      return `<tr>
        <td class="left"><a href="#/players/${esc(r._slug)}">${esc(r._name)}</a>${posHtml}</td>
        <td>${po}</td><td>${a}</td><td>${e}</td><td>${dp}</td><td>${sb}</td><td>${cs}</td><td>${pb}</td>
        <td>${plus}</td><td>${minus}</td><td>${bsFmtSigned(net, 1)}</td>
      </tr>`;
    }).join("");

    const footParts = [];
    if (notesE.length) footParts.push(`<strong>E:</strong> ${notesE.join("; ")}`);
    if (notesDP.length) footParts.push(`<strong>DP:</strong> ${notesDP.join("; ")}`);
    const footHtml = footParts.length ? `<div class="bref-box-footnotes"><strong>FIELDING</strong> &mdash; ${footParts.join(". ")}.</div>` : "";
    return `
      <h2 class="section-title">${esc(title)} Fielding</h2>
      <div class="table-wrap">
        <table class="bref-box-tbl">
          <thead><tr><th class="left">Fielding</th><th>PO</th><th>A</th><th>E</th><th>DP</th><th>SB</th><th>CS</th><th>PB</th><th>+</th><th>&minus;</th><th>Net</th></tr></thead>
          <tbody>${trs}</tbody>
          <tfoot><tr><td class="left">Team Totals</td><td>${totPO}</td><td>${totA}</td><td>${totE}</td><td>${totDP}</td><td>${totSB}</td><td>${totCS}</td><td>${totPB}</td><td>${totPlus}</td><td>${totMinus}</td><td>${bsFmtSigned(totPlus - totMinus, 1)}</td></tr></tfoot>
        </table>
      </div>
      ${footHtml}
    `;
  }

  async function renderTeamSchedule(fid, seasonNum) {
    const s = Number(seasonNum);
    const fStr = String(fid);
    const [sd, fhAll, bsEntry] = await Promise.all([
      ensureSeasonLoaded(s),
      ensureHistoryLoaded("franchises_history"),
      ensureBoxscoresLoaded(s),
    ]);
    const f = getFranchise(fid);
    const fhMap = {};
    if (fhAll && Array.isArray(fhAll.franchises)) {
      fhAll.franchises.forEach(rec => { if (rec && rec.fid !== undefined) fhMap[String(rec.fid)] = rec; });
    } else if (fhAll && fhAll.franchises && typeof fhAll.franchises === "object") {
      Object.assign(fhMap, fhAll.franchises);
    }
    const resolveTm = (targetFid, fallback) => {
      const k = targetFid !== undefined && targetFid !== null ? String(targetFid) : "";
      const fo = k ? fhMap[k] : null;
      const hr = fo && fo.history_by_season && (fo.history_by_season[String(s)] || fo.history_by_season[s]);
      const name = (hr && hr.team_name) || (k ? getCanonicalTeamName(k, fallback || k) : (fallback || ""));
      const abbr = (k ? getCanonicalAbbr(k, (fo && fo.current_abbr) || "") : "") || fallback || k;
      return { fid: k, name, abbr };
    };
    const tmInfo = resolveTm(fStr, f.name);

    const sidebarHtml = `
      <aside class="bref-ts-sidebar">
        <div class="ts-sb-title">${s} ${esc(tmInfo.abbr)} Menu</div>
        <a href="#/teams/${esc(fStr)}/${s}">${s} ${esc(tmInfo.abbr)} Stats</a>
        <a href="#/teams/${esc(fStr)}">${esc(tmInfo.abbr)} History</a>
        <a href="#/teams/${esc(fStr)}/${s}/schedule" class="ts-sb-active">Schedule &amp; Results</a>
        <a href="#/records/franchise/${esc(fStr)}">Franchise Records</a>
        <div class="ts-sb-hdr">On this page</div>
        <a href="javascript:void(0)" onclick="document.getElementById('sec-sched-sum-${esc(fStr)}-${s}')?.scrollIntoView({behavior:'smooth'})">Season Summary</a>
        <a href="javascript:void(0)" onclick="document.getElementById('sec-sched-spl-${esc(fStr)}-${s}')?.scrollIntoView({behavior:'smooth'})">Team Win/Loss Splits</a>
        <a href="javascript:void(0)" onclick="document.getElementById('sec-sched-gbg-${esc(fStr)}-${s}')?.scrollIntoView({behavior:'smooth'})">Team Game-by-Game Schedule</a>
      </aside>
    `;

    if (!bsEntry || !bsEntry.summary) {
      return `<div class="bref-ts-wrap">${sidebarHtml}<div class="bref-ts-main">
        <h1 class="page-title">${s} ${esc(tmInfo.name)} Schedule and Results</h1>
        <div class="empty-note">No game-by-game schedule available for Season ${s}.</div>
      </div></div>`;
    }

    const pidMap = bsBuildPidMap(bsEntry);
    const srcGames = bsEntry.summary._games || bsEntry.summary.games || [];
    const teamGames = (Array.isArray(srcGames) ? srcGames : Object.values(srcGames))
      .map(g => bsNormalizeSummaryGameRow(g))
      .filter(g => g && g.gid && (String(g.af) === fStr || String(g.hf) === fStr));

    // Sort chronologically oldest -> newest for Gm# 1..N
    const parseDateRank = (dt) => {
      const m = String(dt || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s*(AM|PM2|PM)?/i);
      if (!m) return 0;
      const yr = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
      const mo = Number(m[1]), dy = Number(m[2]);
      const slot = (m[4] || "").toUpperCase();
      const sRank = slot === "AM" ? 1 : (slot === "PM" ? 2 : (slot === "PM2" ? 3 : 0));
      return yr * 100000 + mo * 1000 + dy * 10 + sRank;
    };
    teamGames.sort((a, b) => (parseDateRank(a.date) - parseDateRank(b.date)) || (String(a.gid).localeCompare(String(b.gid))));

    if (!teamGames.length) {
      return `<div class="bref-ts-wrap">${sidebarHtml}<div class="bref-ts-main">
        <h1 class="page-title">${s} ${esc(tmInfo.name)} Schedule and Results</h1>
        <div class="empty-note">No games found for ${esc(tmInfo.name)} in Season ${s}.</div>
      </div></div>`;
    }

    // Compute season summary & splits chronologically
    let cumW = 0, cumL = 0, rs = 0, ra = 0;
    let homeW = 0, homeL = 0, homeRS = 0, homeRA = 0;
    let roadW = 0, roadL = 0, roadRS = 0, roadRA = 0;
    let oneW = 0, oneL = 0, oneRS = 0, oneRA = 0;
    let extW = 0, extL = 0, extRS = 0, extRA = 0;
    let blowW = 0, blowL = 0, blowRS = 0, blowRA = 0;
    let shutoutBy = 0, shutoutOpp = 0;
    let curStreakType = "", curStreakLen = 0;
    let maxWinStreak = 0, maxWinEnd = null, maxLossStreak = 0, maxLossEnd = null;
    let mostRS = -1, mostRSGame = null, mostRA = -1, mostRAGame = null;
    const oppMap = {};

    const rows = teamGames.map((g, idx) => {
      const isHome = String(g.hf) === fStr;
      const myR = num(isHome ? g.hr : g.ar);
      const opR = num(isHome ? g.ar : g.hr);
      const oppFid = String(isHome ? g.af : g.hf);
      const oppInfo = resolveTm(oppFid, "");
      const won = myR > opR;
      const alLen = Array.isArray(g.aline) ? g.aline.length : (typeof g.aline === "string" ? g.aline.replace(/,/g, "").trim().length : 0);
      const hlLen = Array.isArray(g.hline) ? g.hline.length : (typeof g.hline === "string" ? g.hline.replace(/,/g, "").trim().length : 0);
      const innCount = Math.max(alLen, hlLen) || 9;
      const isExtra = innCount > 9;
      const diff = Math.abs(myR - opR);

      if (won) { cumW++; } else { cumL++; }
      rs += myR; ra += opR;
      if (isHome) { if (won) homeW++; else homeL++; homeRS += myR; homeRA += opR; }
      else { if (won) roadW++; else roadL++; roadRS += myR; roadRA += opR; }
      if (diff === 1) { if (won) oneW++; else oneL++; oneRS += myR; oneRA += opR; }
      if (isExtra) { if (won) extW++; else extL++; extRS += myR; extRA += opR; }
      if (diff >= 5) { if (won) blowW++; else blowL++; blowRS += myR; blowRA += opR; }
      if (myR === 0) shutoutBy++;
      if (opR === 0) shutoutOpp++;
      if (myR > mostRS) { mostRS = myR; mostRSGame = g; }
      if (opR > mostRA) { mostRA = opR; mostRAGame = g; }

      if (!oppMap[oppFid]) oppMap[oppFid] = { fid: oppFid, abbr: oppInfo.abbr, w: 0, l: 0, rs: 0, ra: 0 };
      if (won) oppMap[oppFid].w++; else oppMap[oppFid].l++;
      oppMap[oppFid].rs += myR; oppMap[oppFid].ra += opR;

      const sType = won ? "+" : "-";
      if (curStreakType === sType) curStreakLen++;
      else { curStreakType = sType; curStreakLen = 1; }
      if (won && curStreakLen > maxWinStreak) { maxWinStreak = curStreakLen; maxWinEnd = g; }
      if (!won && curStreakLen > maxLossStreak) { maxLossStreak = curStreakLen; maxLossEnd = g; }

      const boxHref = `#/boxes/${s}/${esc(g.gid)}`;
      const winCell = g.wp ? bsPlayerLink(g.wp, pidMap) : "";
      const lossCell = g.lp ? bsPlayerLink(g.lp, pidMap) : "";
      const saveCell = g.sv ? bsPlayerLink(g.sv, pidMap) : "";
      return {
        gm: idx + 1,
        date: g.date || "",
        boxHref,
        tmAbbr: tmInfo.abbr,
        at: isHome ? "" : "@",
        oppFid,
        oppAbbr: oppInfo.abbr,
        wl: won ? "W" : "L",
        myR, opR,
        inn: innCount !== 9 ? String(innCount) : "",
        rec: `${cumW}-${cumL}`,
        winCell, lossCell, saveCell,
        streak: sType.repeat(Math.min(curStreakLen, 12)),
      };
    });

    const pct = (w, l) => (w + l) > 0 ? fmtRate(w / (w + l), 3) : "";
    const totG = cumW + cumL;
    const pythPct = (rs > 0 || ra > 0) ? Math.pow(rs, 1.83) / (Math.pow(rs, 1.83) + Math.pow(ra, 1.83)) : null;
    const pythW = pythPct !== null ? Math.round(pythPct * totG) : 0;

    const sumRowsHtml = [
      ["Record", `${cumW}-${cumL}`, pct(cumW, cumL)],
      ["Pyth W-L%", pythPct !== null ? `${pythW}-${totG - pythW}` : "", pythPct !== null ? fmtRate(pythPct, 3) : ""],
      ["Home / Away", `${homeW}-${homeL} / ${roadW}-${roadL}`, `Home ${pct(homeW, homeL)}, Road ${pct(roadW, roadL)}`],
      ["Longest Winning Streak", String(maxWinStreak), maxWinEnd ? `last on <a href="#/boxes/${s}/${esc(maxWinEnd.gid)}">${esc(maxWinEnd.date)}</a>` : ""],
      ["Longest Losing Streak", String(maxLossStreak), maxLossEnd ? `last on <a href="#/boxes/${s}/${esc(maxLossEnd.gid)}">${esc(maxLossEnd.date)}</a>` : ""],
      ["Most Runs Scored", String(mostRS), mostRSGame ? `<a href="#/boxes/${s}/${esc(mostRSGame.gid)}">${esc(mostRSGame.date)}</a>` : ""],
      ["Most Runs Allowed", String(mostRA), mostRAGame ? `<a href="#/boxes/${s}/${esc(mostRAGame.gid)}">${esc(mostRAGame.date)}</a>` : ""],
      ["Times Shutout by Opponent", String(shutoutBy), ""],
      ["Times Opponent Shutout", String(shutoutOpp), ""],
      ["1-Run Games", `${oneW}-${oneL}`, pct(oneW, oneL)],
      ["Extra-Innings", `${extW}-${extL}`, pct(extW, extL)],
      ["Blowouts (5+ Runs)", `${blowW}-${blowL}`, pct(blowW, blowL)],
    ].map(([k, v, n]) => `<tr><td class="lbl">${esc(k)}</td><td class="val">${esc(v)}</td><td class="note">${n}</td></tr>`).join("");

    const splitTbl = (title, items) => `<h4>${esc(title)}</h4><table><thead><tr><th>Split</th><th>W</th><th>L</th><th>RS</th><th>RA</th><th>W-L%</th></tr></thead><tbody>${
      items.map(([lbl, w, l, r1, r2]) => `<tr><td>${lbl}</td><td>${w}</td><td>${l}</td><td>${r1}</td><td>${r2}</td><td>${pct(w, l)}</td></tr>`).join("")
    }</tbody></table>`;

    const oppItems = Object.values(oppMap)
      .sort((a, b) => a.abbr.localeCompare(b.abbr))
      .map(o => [`<a href="#/teams/${esc(o.fid)}/${s}">${esc(o.abbr)}</a>`, o.w, o.l, o.rs, o.ra]);

    const splitsHtml = `
      <div class="bref-splits-grid">
        <div class="bref-split-card">
          ${splitTbl("Overall", [["Overall", cumW, cumL, rs, ra]])}
          ${splitTbl("Home/Road", [["Home", homeW, homeL, homeRS, homeRA], ["Road", roadW, roadL, roadRS, roadRA]])}
        </div>
        <div class="bref-split-card">
          ${splitTbl("Extra-Innings", [["9-Inning Games", totG - (extW + extL), 0, rs - extRS, ra - extRA].slice(0,5)])}
          ${splitTbl("One-Run Games", [["One Run", oneW, oneL, oneRS, oneRA]])}
          ${splitTbl("Blowouts (5+ Runs)", [["Blowout", blowW, blowL, blowRS, blowRA]])}
        </div>
        <div class="bref-split-card">
          ${splitTbl("Opponent", oppItems)}
        </div>
      </div>
    `.replace(
      splitTbl("Extra-Innings", [["9-Inning Games", totG - (extW + extL), 0, rs - extRS, ra - extRA].slice(0,5)]),
      splitTbl("Extra-Innings", [
        ["9-Inning Games", cumW - extW, cumL - extL, rs - extRS, ra - extRA],
        ["ExtraInning", extW, extL, extRS, extRA],
      ])
    );

    const gbgRowsHtml = rows.map(r => `<tr>
      <td class="center">${r.gm}</td>
      <td class="left"><a href="${r.boxHref}">${esc(r.date)}</a></td>
      <td class="center"><a href="${r.boxHref}">boxscore</a></td>
      <td class="center">${esc(r.tmAbbr)}</td>
      <td class="center">${r.at}</td>
      <td class="center"><a href="#/teams/${esc(r.oppFid)}/${s}">${esc(r.oppAbbr)}</a></td>
      <td class="center">${r.wl}</td>
      <td class="center">${r.myR}</td>
      <td class="center">${r.opR}</td>
      <td class="center">${r.inn}</td>
      <td class="center">${r.rec}</td>
      <td class="left">${r.winCell}</td>
      <td class="left">${r.lossCell}</td>
      <td class="left">${r.saveCell}</td>
      <td class="left">${r.streak}</td>
    </tr>`).join("");

    return `<div class="bref-ts-wrap">${sidebarHtml}<div class="bref-ts-main">
      <h1 class="page-title">${s} ${esc(tmInfo.name)} Schedule and Results</h1>
      <h2 class="section-title" id="sec-sched-sum-${esc(fStr)}-${s}">Season Summary</h2>
      <table class="bref-sched-summary"><tbody>${sumRowsHtml}</tbody></table>
      <h2 class="section-title" id="sec-sched-spl-${esc(fStr)}-${s}">Team Win/Loss Splits</h2>
      ${splitsHtml}
      <h2 class="section-title" id="sec-sched-gbg-${esc(fStr)}-${s}">Team Game-by-Game Schedule</h2>
      <div class="table-wrap">
        <table class="bref-sched-tbl">
          <thead><tr><th>Gm#</th><th>Date</th><th></th><th>Tm</th><th></th><th>Opp</th><th>W/L</th><th>R</th><th>RA</th><th>Inn</th><th>W-L</th><th>Win</th><th>Loss</th><th>Save</th><th>Streak</th></tr></thead>
          <tbody>${gbgRowsHtml}</tbody>
        </table>
      </div>
    </div></div>`;
  }

  async function renderBoxScoresIndex(seasonArg, teamFidArg, dateArg) {
    const [bsIdx, fhAll] = await Promise.all([
      ensureBoxscoresIndexLoaded(),
      ensureHistoryLoaded("franchises_history"),
    ]);
    const availSeasons = bsIdx ? getBoxscoreSeasonsDesc() : [];
    const targetSeason = seasonArg
      ? Number(seasonArg)
      : (availSeasons.length ? availSeasons[0] : 68);
    if (teamFidArg) {
      return renderTeamSchedule(teamFidArg, targetSeason);
    }
    const bsEntry = await ensureBoxscoresLoaded(targetSeason);

    if (!bsEntry || !bsEntry.summary) {
      return `<h1 class="page-title">Season ${targetSeason} Scores</h1><div class="empty-note">No scores available for Season ${targetSeason}.</div>`;
    }

    const fhMap = {};
    if (fhAll && Array.isArray(fhAll.franchises)) {
      fhAll.franchises.forEach(rec => { if (rec && rec.fid !== undefined) fhMap[String(rec.fid)] = rec; });
    } else if (fhAll && fhAll.franchises && typeof fhAll.franchises === "object") {
      Object.assign(fhMap, fhAll.franchises);
    }
    const resolveTm = (fidVal, fallbackName) => {
      const fStr = fidVal !== undefined && fidVal !== null && fidVal !== "" ? String(fidVal) : "";
      const fo = fStr ? fhMap[fStr] : null;
      const hr = fo && fo.history_by_season && (fo.history_by_season[String(targetSeason)] || fo.history_by_season[targetSeason]);
      const name = (hr && hr.team_name) || (fStr ? getCanonicalTeamName(fStr, fallbackName || fStr) : (fallbackName || ""));
      const abbr = fStr ? getCanonicalAbbr(fStr, (fo && fo.current_abbr) || "") : "";
      return { fid: fStr, name, abbr: abbr || name };
    };

    const pidMap = bsBuildPidMap(bsEntry);
    const srcGames = bsEntry.summary._games || bsEntry.summary.games || [];
    const rawList = (Array.isArray(srcGames) ? srcGames : Object.values(srcGames))
      .map(g => bsNormalizeSummaryGameRow(g))
      .filter(g => g && g.gid);

    const dayKey = (dt) => String(dt || "").split(" ")[0] || String(dt || "");
    const dateSet = Array.from(new Set(rawList.map(g => dayKey(g.date)))).filter(Boolean);
    const parseDay = (d) => {
      const m = String(d || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
      if (!m) return 0;
      const yr = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
      return yr * 10000 + Number(m[1]) * 100 + Number(m[2]);
    };
    dateSet.sort((a, b) => parseDay(b) - parseDay(a));
    const activeDate = (dateArg && dateSet.includes(dateArg)) ? dateArg : (dateSet[0] || "");
    const games = rawList.filter(g => dayKey(g.date) === activeDate);

    const seasonPills = availSeasons.length > 1
      ? `<div class="pill-nav" style="margin:0 0 8px;">${availSeasons.map(y => `<a href="#/boxes/${y}" class="pill-btn${y === targetSeason ? " active" : ""}">S${y}</a>`).join("")}</div>`
      : "";
    const dateCounts = {};
    rawList.forEach(g => {
      const k = dayKey(g.date);
      if (k) dateCounts[k] = (dateCounts[k] || 0) + 1;
    });
    const monthsMap = {};
    const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    dateSet.forEach(d => {
      const m = String(d).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
      if (!m) return;
      const mo = Number(m[1]), dy = Number(m[2]);
      const yr = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
      const mk = `${yr}-${String(mo).padStart(2, "0")}`;
      if (!monthsMap[mk]) monthsMap[mk] = { yr, mo, days: {} };
      monthsMap[mk].days[dy] = { dateStr: d, count: dateCounts[d] || 0 };
    });
    const monthKeys = Object.keys(monthsMap).sort();
    const calHtml = monthKeys.length ? `<div class="bref-cal-wrap">${monthKeys.map(mk => {
      const info = monthsMap[mk];
      const firstDow = new Date(info.yr, info.mo - 1, 1).getDay();
      const daysInMo = new Date(info.yr, info.mo, 0).getDate();
      let cells = [];
      for (let i = 0; i < firstDow; i++) cells.push('<td class="cal-empty"></td>');
      for (let dy = 1; dy <= daysInMo; dy++) {
        const hit = info.days[dy];
        if (hit) {
          const isAct = hit.dateStr === activeDate;
          cells.push(`<td class="cal-has${isAct ? " cal-active" : ""}"><a href="#/boxes/${targetSeason}?date=${encodeURIComponent(hit.dateStr)}"><span class="cal-day">${dy}</span><span class="cal-cnt">${hit.count}g</span></a></td>`);
        } else {
          cells.push(`<td>${dy}</td>`);
        }
      }
      while (cells.length % 7 !== 0) cells.push('<td class="cal-empty"></td>');
      const weeks = [];
      for (let i = 0; i < cells.length; i += 7) weeks.push(`<tr>${cells.slice(i, i + 7).join("")}</tr>`);
      return `<div class="bref-cal-month">
        <div class="bref-cal-title">${monthNames[info.mo - 1]} ${info.yr}</div>
        <table class="bref-cal-tbl">
          <thead><tr><th>Sun</th><th>Mon</th><th>Tue</th><th>Wed</th><th>Thu</th><th>Fri</th><th>Sat</th></tr></thead>
          <tbody>${weeks.join("")}</tbody>
        </table>
      </div>`;
    }).join("")}</div>` : "";
    const datePills = calHtml;

    const cards = games.map(g => {
      const away = resolveTm(g.af, "Away");
      const home = resolveTm(g.hf, "Home");
      const boxHref = `#/boxes/${targetSeason}/${esc(g.gid)}`;
      const wpCell = g.wp ? `W: ${bsPlayerLink(g.wp, pidMap)}` : "";
      const lpCell = g.lp ? `L: ${bsPlayerLink(g.lp, pidMap)}` : "";
      const svCell = g.sv ? `S: ${bsPlayerLink(g.sv, pidMap)}` : "";
      const dec = [wpCell, lpCell, svCell].filter(Boolean).join(" &nbsp;");
      return `<div class="bref-sb-card">
        <table>
          <tr><td><a href="#/teams/${esc(away.fid)}/${targetSeason}/schedule">${esc(away.name)}</a></td><td class="sb-r">${esc(String(g.ar))}</td></tr>
          <tr><td><a href="#/teams/${esc(home.fid)}/${targetSeason}/schedule">${esc(home.name)}</a></td><td class="sb-r">${esc(String(g.hr))}</td></tr>
        </table>
        <div class="sb-meta"><span>${dec}</span><a href="${boxHref}">boxscore</a></div>
      </div>`;
    }).join("");

    return `
      <h1 class="page-title">Season ${targetSeason} Scores — ${esc(activeDate)}</h1>
      ${seasonPills}
      ${datePills}
      <div class="bref-sb-grid">${cards}</div>
    `;
  }

  async function renderBoxScore(gidArg, seasonArg) {
    const gid = String(gidArg || "").trim();
    if (!gid) return `<div class="empty-note">Missing game ID.</div>`;

    const [bsIdx, fhAll] = await Promise.all([
      ensureBoxscoresIndexLoaded(),
      ensureHistoryLoaded("franchises_history"),
    ]);

    const candidateSeasons = seasonArg
      ? [Number(seasonArg)]
      : (getBoxscoreSeasonsDesc().length ? getBoxscoreSeasonsDesc() : [68]);

    let foundSeason = Number(seasonArg || candidateSeasons[0] || 68);
    let bsEntry = null;
    let sumGame = null;
    let fullGame = null;

    for (const sNum of candidateSeasons) {
      const en = await ensureBoxscoresLoaded(sNum);
      if (en && en.summary) {
        const sg = bsFindSummaryGameRow(en.summary, gid);
        if (sg) {
          foundSeason = sNum;
          bsEntry = en;
          sumGame = sg;
          break;
        }
      }
      if (!bsEntry && en) {
        foundSeason = sNum;
        bsEntry = en;
      }
    }

    const gamesData = await ensureBoxscoreGamesLoaded(foundSeason);
    if (gamesData) {
      fullGame = bsFindGameInCollection(gamesData, gid);
    }

    if (!sumGame && !fullGame) {
      return `
        <h1 class="page-title">Box Score #${esc(gid)}</h1>
        <div class="empty-note">No box-score summary or game data found for game <strong>${esc(gid)}</strong> (Season ${foundSeason}). Upload <code>data/boxscores/s${padSeason2(foundSeason)}_summary.json</code> and <code>data/boxscores/games/s${padSeason2(foundSeason)}_games.json.gz</code> to view this box score.</div>
      `;
    }

    // Build franchise lookup
    const fhMap = {};
    if (fhAll && Array.isArray(fhAll.franchises)) {
      fhAll.franchises.forEach(rec => { if (rec && rec.fid !== undefined) fhMap[String(rec.fid)] = rec; });
    } else if (fhAll && fhAll.franchises && typeof fhAll.franchises === "object") {
      Object.assign(fhMap, fhAll.franchises);
    }
    const resolveTm = (fidVal, fallbackName) => {
      const fStr = fidVal !== undefined && fidVal !== null && fidVal !== "" ? String(fidVal) : "";
      const fo = fStr ? fhMap[fStr] : null;
      const hr = fo && fo.history_by_season && (fo.history_by_season[String(foundSeason)] || fo.history_by_season[foundSeason]);
      const name = (hr && hr.team_name) || (fStr ? getCanonicalTeamName(fStr, fallbackName || fStr) : (fallbackName || "—"));
      const abbr = fStr ? getCanonicalAbbr(fStr, (fo && fo.current_abbr) || "") : "";
      return { fid: fStr, name, abbr: abbr || name };
    };

    const g = Object.assign({}, sumGame || {}, fullGame || {});
    const awayTm = resolveTm(g.af || g.away_fid, g.away_name || g.away || "Away");
    const homeTm = resolveTm(g.hf || g.home_fid, g.home_name || g.home || "Home");
    const ar = bsPick(g, ["ar", "away_r", "away_runs"]);
    const hr = bsPick(g, ["hr", "home_r", "home_runs"]);
    const ah = bsPick(g, ["ah", "away_h", "away_hits"]);
    const hh = bsPick(g, ["hh", "home_h", "home_hits"]);
    const ae = bsPick(g, ["ae", "away_e", "away_errors"]);
    const he = bsPick(g, ["he", "home_e", "home_errors"]);
    const aWon = hasVal(ar) && hasVal(hr) && num(ar) > num(hr);
    const hWon = hasVal(ar) && hasVal(hr) && num(hr) > num(ar);
    const dt = g.date || g.game_date || `Season ${foundSeason}`;
    const isPo = Boolean(g.po || g.playoffs || g.is_playoff);
    const park = g.park || g.ballpark || g.stadium || "";

    const pidMap = bsBuildPidMap(bsEntry);
    const awayLink = awayTm.fid ? `<a href="#/teams/${esc(awayTm.fid)}/${foundSeason}">${esc(awayTm.name)}</a>` : esc(awayTm.name);
    const homeLink = homeTm.fid ? `<a href="#/teams/${esc(homeTm.fid)}/${foundSeason}">${esc(homeTm.name)}</a>` : esc(homeTm.name);

    const aline = Array.isArray(g.aline) ? g.aline : (Array.isArray(g.away_line) ? g.away_line : []);
    const hline = Array.isArray(g.hline) ? g.hline : (Array.isArray(g.home_line) ? g.home_line : []);
    const maxInn = Math.max(9, aline.length, hline.length);
    const innHeaders = [];
    for (let i = 1; i <= maxInn; i++) innHeaders.push(`<th>${i}</th>`);
    const fmtInnCells = (line) => {
      const cells = [];
      for (let i = 0; i < maxInn; i++) {
        const v = i < line.length ? line[i] : "";
        cells.push(`<td>${v === null || v === undefined || v === "" ? (i < 9 ? "0" : "") : esc(String(v))}</td>`);
      }
      return cells.join("");
    };

    const linescoreHtml = `
      <div class="bref-linescore-wrap">
        <table class="bref-linescore">
          <thead><tr><th class="tm-col"></th>${innHeaders.join("")}<th class="rhe-sep">R</th><th>H</th><th>E</th></tr></thead>
          <tbody>
            <tr><td class="tm-col"><strong>${awayLink}</strong></td>${fmtInnCells(aline)}<td class="rhe-sep rhe-r">${hasVal(ar) ? fmtInt(ar) : "—"}</td><td>${hasVal(ah) ? fmtInt(ah) : "—"}</td><td>${hasVal(ae) ? fmtInt(ae) : "—"}</td></tr>
            <tr><td class="tm-col"><strong>${homeLink}</strong></td>${fmtInnCells(hline)}<td class="rhe-sep rhe-r">${hasVal(hr) ? fmtInt(hr) : "—"}</td><td>${hasVal(hh) ? fmtInt(hh) : "—"}</td><td>${hasVal(he) ? fmtInt(he) : "—"}</td></tr>
          </tbody>
        </table>
      </div>
    `;

    const decParts = [];
    if (g.wp || g.winning_pitcher) decParts.push(`<strong>WP:</strong> ${bsPlayerLink(g.wp || g.winning_pitcher, pidMap)}`);
    if (g.lp || g.losing_pitcher) decParts.push(`<strong>LP:</strong> ${bsPlayerLink(g.lp || g.losing_pitcher, pidMap)}`);
    if (g.sv || g.save_pitcher) decParts.push(`<strong>SV:</strong> ${bsPlayerLink(g.sv || g.save_pitcher, pidMap)}`);
    const decisionsHtml = decParts.length ? `<div class="bref-box-decisions">${decParts.join(" &nbsp;&middot;&nbsp; ")}</div>` : "";

    const pogHtml = (g.pog || g.pog_pid) ? bsPlayerLink(g.pog_pid || g.pog, pidMap, g.pog) : "";

    let tablesHtml = "";
    if (fullGame) {
      const unpackCompact = (arr, kind) => {
        const away = [], home = [];
        if (!Array.isArray(arr)) return { away, home };
        arr.forEach(item => {
          if (!Array.isArray(item)) return;
          const side = item[0];
          let obj = null;
          if (kind === "b") {
            obj = { pid: item[1], name: item[2], pos: item[3], ab: item[4], r: item[5], h: item[6], rbi: item[7], bb: item[8], so: item[9], b2: item[10], b3: item[11], hr: item[12], sb: item[13], cs: item[14] };
          } else if (kind === "p") {
            obj = { pid: item[1], name: item[2], dec: item[3], ip: item[4], h: item[5], r: item[6], er: item[7], bb: item[8], so: item[9], hr: item[10], pc: item[11], gb: item[12], fb: item[13], gsc: item[14] };
          } else if (kind === "f") {
            obj = { pid: item[1], name: item[2], pos: item[3], po: item[4], a: item[5], e: item[6], dp: item[7], sb: item[8], cs: item[9], pb: item[10] };
          }
          if (obj) {
            if (side === "a") away.push(obj);
            else if (side === "h") home.push(obj);
          }
        });
        return { away, home };
      };
      const isCompactB = Array.isArray(fullGame.b) && fullGame.b.length && Array.isArray(fullGame.b[0]);
      const isCompactP = Array.isArray(fullGame.p) && fullGame.p.length && Array.isArray(fullGame.p[0]);
      const isCompactF = Array.isArray(fullGame.f) && fullGame.f.length && Array.isArray(fullGame.f[0]);
      const cb = isCompactB ? unpackCompact(fullGame.b, "b") : null;
      const cp = isCompactP ? unpackCompact(fullGame.p, "p") : null;
      const cf = isCompactF ? unpackCompact(fullGame.f, "f") : null;

      const aBat = cb ? cb.away : (fullGame.ab || fullGame.away_batting || (fullGame.away && fullGame.away.batting) || (fullGame.b && (fullGame.b.away || fullGame.b[0])));
      const hBat = cb ? cb.home : (fullGame.hb || fullGame.home_batting || (fullGame.home && fullGame.home.batting) || (fullGame.b && (fullGame.b.home || fullGame.b[1])));
      const aPit = cp ? cp.away : (fullGame.ap || fullGame.away_pitching || (fullGame.away && fullGame.away.pitching) || (fullGame.p && (fullGame.p.away || fullGame.p[0])));
      const hPit = cp ? cp.home : (fullGame.hp || fullGame.home_pitching || (fullGame.home && fullGame.home.pitching) || (fullGame.p && (fullGame.p.home || fullGame.p[1])));
      const aFld = cf ? cf.away : (fullGame.afld || fullGame.away_fielding || (fullGame.away && fullGame.away.fielding) || (fullGame.f && (fullGame.f.away || fullGame.f[0])));
      const hFld = cf ? cf.home : (fullGame.hfld || fullGame.home_fielding || (fullGame.home && fullGame.home.fielding) || (fullGame.f && (fullGame.f.home || fullGame.f[1])));

      const gamesPack = STATE.boxscoreGamesCache && STATE.boxscoreGamesCache[foundSeason];
      const cumSnap = gamesPack ? bsGetCumulativeThroughGame(foundSeason, bsEntry, gamesPack, gid) : null;
      const attachBatCum = (arr) => Array.isArray(arr) ? arr.map(r => {
        const snap = cumSnap && r && r.pid !== undefined ? cumSnap.b[String(r.pid)] : null;
        if (!snap) return r;
        return Object.assign({}, r, {
          ba: hasVal(r.ba) ? r.ba : snap.ba,
          obp: hasVal(r.obp) ? r.obp : snap.obp,
          slg: hasVal(r.slg) ? r.slg : snap.slg,
          ops: hasVal(r.ops) ? r.ops : snap.ops,
        });
      }) : arr;
      const attachPitCum = (arr) => Array.isArray(arr) ? arr.map(r => {
        const snap = cumSnap && r && r.pid !== undefined ? cumSnap.p[String(r.pid)] : null;
        if (!snap) return r;
        return Object.assign({}, r, { era: hasVal(r.era) ? r.era : snap.era });
      }) : arr;
      tablesHtml += renderBoxBattingTable(awayTm.name, attachBatCum(aBat), pidMap, fullGame.away_meta);
      tablesHtml += renderBoxBattingTable(homeTm.name, attachBatCum(hBat), pidMap, fullGame.home_meta);
      tablesHtml += renderBoxPitchingTable(awayTm.name, attachPitCum(aPit), pidMap);
      tablesHtml += renderBoxPitchingTable(homeTm.name, attachPitCum(hPit), pidMap);
      tablesHtml += renderBoxFieldingTable(awayTm.name, aFld, pidMap);
      tablesHtml += renderBoxFieldingTable(homeTm.name, hFld, pidMap);

      if (Array.isArray(fullGame.pbp) && fullGame.pbp.length) {
        const pbpRows = fullGame.pbp.map(ev => {
          if (typeof ev === "string") return `<tr><td colspan="4" class="left">${esc(ev)}</td></tr>`;
          return `<tr>
            <td class="center">${esc(ev.inn || ev.inning || "")}</td>
            <td class="center">${esc(ev.score || "")}</td>
            <td class="center">${esc(ev.outs !== undefined ? ev.outs : "")}</td>
            <td class="left">${esc(ev.desc || ev.play || ev.text || "")}</td>
          </tr>`;
        }).join("");
        tablesHtml += `
          <details class="bref-box-pbp">
            <summary>Play-by-Play (${fullGame.pbp.length} events)</summary>
            <div class="bref-box-pbp-body">
              <table class="bref-box-tbl"><thead><tr><th class="center">Inn</th><th class="center">Score</th><th class="center">Outs</th><th class="left">Play Description</th></tr></thead><tbody>${pbpRows}</tbody></table>
            </div>
          </details>
        `;
      }
    } else {
      tablesHtml = `<div class="empty-note">Detailed game stats unavailable.</div>`;
    }

    return `
      <h1 class="page-title">${awayLink} at ${homeLink} Box Score, ${esc(dt)}${isPo ? `<span class="bref-box-badge">Playoffs</span>` : ""}</h1>
      <div class="bref-box-scorebox">
        <div class="bref-box-teamcard">
          <div class="tm-name">${awayLink}</div>
          <div class="tm-score${hWon ? " loser" : ""}">${hasVal(ar) ? fmtInt(ar) : "—"}</div>
        </div>
        <div class="bref-box-teamcard">
          <div class="tm-name">${homeLink}</div>
          <div class="tm-score${aWon ? " loser" : ""}">${hasVal(hr) ? fmtInt(hr) : "—"}</div>
        </div>
        <div class="bref-box-meta">
          <div><strong>Season:</strong> <a href="#/seasons/${foundSeason}">Season ${foundSeason}</a>${isPo ? " &middot; <strong>Postseason</strong>" : ""}</div>
          ${park ? `<div><strong>Ballpark:</strong> ${esc(park)}</div>` : ""}
          ${pogHtml ? `<div><strong>Player of the Game:</strong> ${pogHtml}</div>` : ""}
          <div><strong>Game ID:</strong> ${esc(gid)}</div>
        </div>
      </div>
      ${linescoreHtml}
      ${decisionsHtml}
      ${tablesHtml}
    `;
  }

  /* ---------------- Ratings (data/ratings/ratings_history.json) ---------------- */
  async function ensureRatingsLoaded() {
    if (STATE.ratingsLoaded) return STATE.ratingsData;
    STATE.ratingsLoaded = true;
    try {
      const resp = await fetch("data/ratings/ratings_history.json");
      if (!resp.ok) {
        STATE.ratingsData = null;
        return null;
      }
      const raw = await resp.json();
      if (raw && typeof raw === "object") {
        STATE.ratingsData = raw.players ? raw : { players: raw };
      } else {
        STATE.ratingsData = null;
      }
    } catch (_) {
      STATE.ratingsData = null;
    }
    return STATE.ratingsData;
  }

  async function ensureProjectionsLoaded() {
    if (STATE.projectionsLoaded) return STATE.projectionsData;
    STATE.projectionsLoaded = true;
    try {
      const resp = await fetch("data/ratings/projections.json");
      if (!resp.ok) {
        STATE.projectionsData = null;
        return null;
      }
      const raw = await resp.json();
      if (raw && typeof raw === "object" && raw.players) {
        STATE.projectionsData = raw;
      } else {
        STATE.projectionsData = null;
      }
    } catch (_) {
      STATE.projectionsData = null;
    }
    return STATE.projectionsData;
  }

  function findPlayerProjections(p, pRatings) {
    const pd = STATE.projectionsData;
    if (!pd || !pd.players) return null;
    const players = pd.players;
    const pid = (pRatings && pRatings.pid) || (p && p.pid);
    if (pid && players[String(pid)]) return players[String(pid)];
    const slug = slugify((p && p.name) || (pRatings && (pRatings.player || pRatings.name)) || "");
    if (!slug) return null;
    const vals = Object.values(players);
    return vals.find(x => x && x.slug === slug) || null;
  }

  const LOWER_RATING_KEY_MAP = {
    ov: "OV", ra: "RA", gl: "GL", as: "AS", aa: "AA", pc: "PC",
    du: "DU", he: "HE", sp: "SP", pa: "PA", tp: "TP", mk: "MK",
    cn: "CN", pw: "PW", vslhp: "bat_LH", vsrhp: "bat_RH",
    bat_lh: "bat_LH", bat_rh: "bat_RH",
    be: "BE", br: "BR", bu: "BU", pp: "PP",
    st: "ST", ct: "CT", vslhb: "pit_LH", vsrhb: "pit_RH",
    pit_lh: "pit_LH", pit_rh: "pit_RH",
    ve: "VE", gb: "GB",
    p1: "P1", p2: "P2", p3: "P3", p4: "P4", p5: "P5",
    ht: "HT", wt: "WT",
  };
  function normalizeRatingsDictKeys(d) {
    if (!d || typeof d !== "object") return null;
    const out = {};
    let hasAny = false;
    Object.keys(d).forEach(k => {
      const ck = LOWER_RATING_KEY_MAP[String(k).toLowerCase()] || k;
      out[ck] = d[k];
      hasAny = true;
    });
    return hasAny ? out : null;
  }
  function unwrapRatingsDict(obj) {
    if (!obj || typeof obj !== "object") return null;
    const raw = (obj.ratings && typeof obj.ratings === "object") ? obj.ratings : obj;
    return normalizeRatingsDictKeys(raw);
  }
  function getSnapshotCurrent(rec) {
    if (!rec || !Array.isArray(rec.snapshots) || !rec.snapshots.length) return null;
    const rank = { "Current": 5, "RegularSeason": 4, "Opening Day": 3, "Scan": 2, "Spring Training": 1 };
    const nonProj = rec.snapshots.filter(s => s && typeof s === "object" && String(s.event || "").toLowerCase() !== "projected" && s.ratings);
    if (!nonProj.length) return null;
    nonProj.sort((a, b) => (Number(a.season || 0) - Number(b.season || 0)) || ((rank[a.event] || 0) - (rank[b.event] || 0)));
    return nonProj[nonProj.length - 1];
  }
  function getSnapshotProjected(rec) {
    if (!rec || !Array.isArray(rec.snapshots) || !rec.snapshots.length) return null;
    const projs = rec.snapshots.filter(s => s && typeof s === "object" && String(s.event || "").toLowerCase() === "projected" && s.ratings);
    if (!projs.length) return null;
    projs.sort((a, b) => Number(a.season || 0) - Number(b.season || 0));
    return projs[projs.length - 1];
  }
  async function ensureProspectsLoaded() {
    if (STATE.prospectsLoaded) return STATE.prospectsData;
    STATE.prospectsLoaded = true;
    try {
      const resp = await fetch("data/ratings/prospects_index.json");
      if (!resp.ok) { STATE.prospectsData = null; return null; }
      const raw = await resp.json();
      STATE.prospectsData = (raw && Array.isArray(raw.rows)) ? raw : null;
    } catch (_) {
      STATE.prospectsData = null;
    }
    return STATE.prospectsData;
  }
  function levelBadgeHtml(lv) {
    const s = String(lv || "").trim();
    if (!s) return "";
    const u = s.toUpperCase();
    const labelMap = { "FA_ML": "FA - ML", "FA_MILB": "FA - MiLB", "FA_TC": "Tryout Camp", "IFA_POOL": "IFA Pool" };
    const disp = labelMap[u] || s;
    const cls = "lv-" + s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return `<span class="level-badge ${esc(cls)}">${esc(disp)}</span>`;
  }
  function fmtFaDemand(val) {
    if (val === null || val === undefined || val === "") return "—";
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return "—";
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2).replace(/\.00$/, "")}M`;
    if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
    return `$${Math.round(n)}`;
  }

  function getLatestSeasonRatingsObj(rec) {
    if (!rec || !rec.seasons || typeof rec.seasons !== "object") return null;
    if (hasVal(rec.latest_season) && rec.seasons[String(rec.latest_season)]) {
      return rec.seasons[String(rec.latest_season)];
    }
    const keys = Object.keys(rec.seasons).map(Number).filter(n => !isNaN(n)).sort((a, b) => b - a);
    return keys.length ? rec.seasons[String(keys[0])] : null;
  }

  function getCanonicalTeamName(fid, fallback) {
    const fStr = String(fid !== undefined && fid !== null ? fid : "").trim();
    const abbr = getCanonicalAbbr(fStr, "");
    const fh = STATE.history && STATE.history.franchises_history;
    if (fh && fh.franchises && fStr) {
      const fo = Array.isArray(fh.franchises)
        ? fh.franchises.find(x => x && String(x.fid) === fStr)
        : fh.franchises[fStr];
      if (fo) {
        const cn = String(fo.current_name || fo.name || fo.s67_name || "").trim();
        if (cn && cn !== abbr && cn !== fStr) return cn;
      }
    }
    const list = toFranchiseArray(STATE.index && STATE.index.franchises);
    const idxObj = list.find(x => String(x.fid) === fStr);
    if (idxObj) {
      const nm = String(idxObj.current_team_name || idxObj.name || "").trim();
      if (nm && nm !== abbr && nm !== fStr) return nm;
      if (Array.isArray(idxObj.eras)) {
        for (let i = idxObj.eras.length - 1; i >= 0; i--) {
          const en = String(idxObj.eras[i] && idxObj.eras[i].team_name || "").trim();
          if (en && en !== abbr && en !== fStr) return en;
        }
      }
    }
    return fallback || abbr || fStr;
  }

  const HIST_ABBR_TO_FID = {
    col: "4784",
    kan: "4778",
    mex: "4790",
    stl: "4776",
    "st. louis": "4776",
    "st louis": "4776",
    van: "4799",
    bos: "4779",
    hou: "4776",
    elp: "4793",
    no: "4777",
    tb: "4792",
    cin: "4787",
    cle: "4797",
    was: "4797",
    dur: "4778",
    sal: "4799",
    sco: "4782",
    bur: "4773",
    mad: "4770",
    mem: "4793",
    alb: "4800",
    // Verified by owner + season overlap against franchises_history.json (v8)
    sf: "4798",
    swb: "4797",
    csp: "4800",
    mon: "4789",
    cub: "4794",
    tor: "4773",
    hel: "4773",
    ny2: "4772",
    jac: "4775",
    sj: "4785",
    laa: "4798",
    hun: "4779",
    nas: "4775",
    wic: "4795",
    tre: "4779",
    jax: "4792",
    boi: "4782",
    ch1: "4786",
    dov: "4795",
  };

  function resolveCanonicalTeamForSeason(fid, seasonNum, fallback) {
    const fStr = String(fid !== undefined && fid !== null ? fid : "").trim();
    const sNum = Number(seasonNum || 0);
    const fh = STATE.history && STATE.history.franchises_history;
    const list = fh && fh.franchises
      ? (Array.isArray(fh.franchises) ? fh.franchises : Object.values(fh.franchises))
      : [];
    let fo = null;
    if (fStr && list.length) {
      fo = list.find(x => x && String(x.fid) === fStr) || null;
    }
    const getAllHistNames = (x) => {
      const names = [];
      if (!x) return names;
      if (x.current_name) names.push(String(x.current_name).trim());
      if (x.s67_name) names.push(String(x.s67_name).trim());
      if (x.name) names.push(String(x.name).trim());
      if (x.history_by_season && typeof x.history_by_season === "object") {
        Object.values(x.history_by_season).forEach(hr => {
          if (hr && hr.team_name) names.push(String(hr.team_name).trim());
        });
      }
      return Array.from(new Set(names.filter(Boolean)));
    };
    if (!fo && list.length && fallback) {
      const fb = String(fallback).trim().toLowerCase();
      // 0. Season-scoped disambiguation for shared historical names/abbreviations
      let seasonAliasFid = null;
      if (fb === "philadelphia phillies" && sNum > 0) {
        if (sNum <= 2) seasonAliasFid = "4781";      // S1 BAL
        else if (sNum <= 6) seasonAliasFid = "4796"; // S4 NOR
      } else if (fb === "pit" && sNum > 0) {
        seasonAliasFid = sNum >= 68 ? "4797" : "4795"; // S68 Pittsburgh Bridges vs <=S67 Crawfords
      } else if (fb === "fla" && sNum > 0) {
        seasonAliasFid = sNum >= 68 ? "4779" : "4797"; // S68 Florida Vice City vs <=S67 Side Winders
      } else if (fb === "hon" && sNum > 0) {
        seasonAliasFid = sNum >= 60 ? "4800" : "4798"; // S62-S66 CamdenGhost (OMA) vs S48 Booyah2011 (SAC)
      } else if (fb === "lou" && sNum > 0) {
        if (sNum <= 54) seasonAliasFid = "4795";      // S52-S53 lsutiger1972 (RIC)
        else if (sNum <= 57) seasonAliasFid = "4792"; // S55-S57 awind (MNT)
        else seasonAliasFid = "4774";                 // S58-S61 editor21 (AUS)
      } else if (fb === "nb" && sNum > 0) {
        seasonAliasFid = sNum <= 51 ? "4786" : "4794"; // S50 buddy996 (IA) vs S52-S53 russilini (PHI)
      } else if (fb === "ok" && sNum > 0) {
        seasonAliasFid = sNum <= 53 ? "4792" : "4798"; // S53 buddy996 (MNT) vs S54-S56 ampipe100 (SAC)
      } else if (fb === "paw" && sNum > 0) {
        seasonAliasFid = sNum <= 57 ? "4797" : "4779"; // S54-S57 aaron611 (PIT) vs S58-S60 Bizzart888 (FLA)
      } else if (fb === "tol" && sNum > 0) {
        seasonAliasFid = sNum <= 60 ? "4773" : "4771"; // S58-S60 eric1214 (HAR) vs S61-S62 thumper64 (NY1)
      } else if (fb === "ari" && sNum > 0) {
        seasonAliasFid = sNum <= 54 ? "4800" : "4785"; // S52-S54 phlsfan (OMA) vs S55-S58 peteskin/danknuggz (TAC)
      } else if (fb === "cha" && sNum > 0) {
        seasonAliasFid = sNum <= 58 ? "4774" : "4795"; // S48-S56 bigronnie (AUS) vs S61-S67 lfkbibanul (RIC)
      }
      if (seasonAliasFid) {
        fo = list.find(x => x && String(x.fid) === seasonAliasFid) || null;
      }
      // 1. Direct historical abbreviation alias lookup
      if (!fo && HIST_ABBR_TO_FID[fb]) {
        const aliasFid = HIST_ABBR_TO_FID[fb];
        fo = list.find(x => x && String(x.fid) === aliasFid) || null;
      }
      // 2. Exact abbr / current / season name / historical names match
      if (!fo) {
        fo = list.find(x => {
          if (!x) return false;
          const abbr = String(x.current_abbr || x.abbr || "").toLowerCase();
          if (abbr && fb === abbr) return true;
          const cn = String(x.current_name || x.s67_name || x.name || "").toLowerCase();
          const hbs = x.history_by_season && sNum ? (x.history_by_season[String(sNum)] || x.history_by_season[sNum]) : null;
          const hName = hbs ? String(hbs.team_name || "").toLowerCase() : "";
          const hAbbr = hbs ? String(hbs.abbr || "").toLowerCase() : "";
          if (hAbbr && fb === hAbbr) return true;
          if (cn && (fb === cn || cn.endsWith(" " + fb))) return true;
          if (hName && (fb === hName || hName.endsWith(" " + fb))) return true;
          return false;
        }) || null;
      }
      // 3. Scan all historical season names (catches renamed teams like "Colorado Mountaineers" for S59-S66)
      if (!fo && fb.length >= 3) {
        const histExact = list.filter(x => getAllHistNames(x).some(nm => {
          const nl = nm.toLowerCase();
          return nl === fb || nl.endsWith(" " + fb);
        }));
        if (histExact.length === 1) fo = histExact[0];
      }
      // 4a. Unique city/state prefix match against active season name, then current_name
      if (!fo && fb.length >= 3) {
        const seasonPrefix = sNum ? list.filter(x => {
          if (!x || !x.history_by_season) return false;
          const hbs = x.history_by_season[String(sNum)] || x.history_by_season[sNum];
          const hName = hbs ? String(hbs.team_name || "").toLowerCase() : "";
          return Boolean(hName && hName.startsWith(fb + " "));
        }) : [];
        if (seasonPrefix.length === 1) fo = seasonPrefix[0];
        if (!fo) {
          const curOnly = list.filter(x => {
            if (!x) return false;
            const cn = String(x.current_name || x.name || "").toLowerCase();
            return Boolean(cn && cn.startsWith(fb + " "));
          });
          if (curOnly.length === 1) fo = curOnly[0];
        }
      }
      // 4b. Unique city/state prefix match across all historical names (catches renamed teams like "Colorado" -> 4784)
      if (!fo && fb.length >= 3) {
        const histPrefix = list.filter(x => getAllHistNames(x).some(nm => nm.toLowerCase().startsWith(fb + " ")));
        if (histPrefix.length === 1) fo = histPrefix[0];
      }
      // 5. Mascot suffix fallback (excluding generic city/geographic words)
      if (!fo) {
        const GENERIC_CITY_SUFFIXES = new Set(["city", "bay", "beach", "state", "springs", "falls", "valley", "hill", "hills", "park", "port", "harbor", "island", "lake", "river", "heights", "town", "village"]);
        const fbTokens = fb.split(/\s+/).filter(Boolean);
        const mascot = fbTokens[fbTokens.length - 1];
        if (mascot && mascot.length >= 4 && !GENERIC_CITY_SUFFIXES.has(mascot)) {
          const matches = list.filter(x => getAllHistNames(x).some(nm => nm.toLowerCase().endsWith(" " + mascot)));
          if (matches.length === 1) fo = matches[0];
        }
      }
      // 6. Fallback against STATE.index.franchises
      if (!fo) {
        const idxList = toFranchiseArray(STATE.index && STATE.index.franchises);
        const idxHit = idxList.find(x => {
          const ab = String(x.abbr || "").toLowerCase();
          const nm = String(x.name || "").toLowerCase();
          return (ab && fb === ab) || (nm && (fb === nm || nm.endsWith(" " + fb) || nm.startsWith(fb + " ")));
        });
        if (idxHit) {
          const hitFid = String(idxHit.fid);
          fo = list.find(x => x && String(x.fid) === hitFid) || null;
          if (!fo) return { fid: hitFid, name: idxHit.name || getCanonicalTeamName(hitFid, fallback) };
        }
      }
    }
    if (fo) {
      const resolvedFid = fo.fid !== undefined && fo.fid !== null ? String(fo.fid) : fStr;
      if (sNum && fo.history_by_season) {
        const hbs = fo.history_by_season[String(sNum)] || fo.history_by_season[sNum];
        if (hbs && hbs.team_name && String(hbs.team_name).trim() !== "") {
          return { fid: resolvedFid, name: String(hbs.team_name).trim() };
        }
        // If sNum <= 67 and s67_name exists (e.g. fid 4784 Colorado Mountaineers before S68 move to Tucson)
        if (sNum <= 67 && fo.s67_name && String(fo.s67_name).trim() !== "") {
          return { fid: resolvedFid, name: String(fo.s67_name).trim() };
        }
      }
      const cn = String(fo.current_name || fo.name || fo.s67_name || "").trim();
      if (cn) return { fid: resolvedFid, name: cn };
    }
    return { fid: fStr || null, name: getCanonicalTeamName(fStr, fallback) || fallback || "" };
  }

  function resolveOwnerForTeamSeason(fid, seasonNum) {
    const fStr = String(fid !== undefined && fid !== null ? fid : "").trim();
    if (!fStr) return "";
    const sNum = Number(seasonNum || 0);
    const fh = STATE.history && STATE.history.franchises_history;
    const list = fh && fh.franchises
      ? (Array.isArray(fh.franchises) ? fh.franchises : Object.values(fh.franchises))
      : [];
    const fo = list.find(x => x && String(x.fid) === fStr);
    if (!fo) return "";
    if (sNum && fo.history_by_season) {
      const hbs = fo.history_by_season[String(sNum)] || fo.history_by_season[sNum];
      const ow = hbs && String(hbs.owner || "").trim();
      if (ow && ow !== "—" && ow !== "-" && ow.toUpperCase() !== "NONE") return ow;
    }
    if (sNum && sNum <= 67 && fo.s67_owner) {
      const ow67 = String(fo.s67_owner).trim();
      if (ow67 && ow67 !== "—" && ow67 !== "-" && ow67.toUpperCase() !== "NONE") return ow67;
    }
    const curOw = String(fo.current_owner || fo.owner || fo.s67_owner || "").trim();
    if (curOw && curOw !== "—" && curOw !== "-" && curOw.toUpperCase() !== "NONE") return curOw;
    return "";
  }

  function findPlayerRatings(p) {
    const rd = STATE.ratingsData;
    if (!rd || !rd.players || !p) return null;
    const players = rd.players;
    const pid = String(p.pid || p._player_id || "").trim();
    if (pid && players[pid]) return players[pid];
    const targetSlug = slugify(p.name || p.player || "");
    if (!targetSlug) return null;
    const vals = Object.values(players);
    for (let i = 0; i < vals.length; i++) {
      const rec = vals[i];
      if (!rec) continue;
      if (pid && String(rec.pid || "") === pid) return rec;
      if (slugify(rec.player || rec.name || "") === targetSlug) return rec;
    }
    return null;
  }

  function getPlayerAgeForSeason(playerRef, seasonNum, profBio) {
    const s = Number(seasonNum);
    if (!s || isNaN(s)) return null;
    const curS = Number((STATE.index && STATE.index.current_season) || getLoadedSeasonsDesc()[0] || 68);
    if (profBio && hasVal(profBio.age)) {
      const a = num(profBio.age) - (curS - s);
      if (a >= 15 && a <= 60) return a;
    }
    const rec = findPlayerRatings(playerRef);
    if (rec) {
      if (rec.seasons && rec.seasons[String(s)] && hasVal(rec.seasons[String(s)].age)) {
        const ea = Number(rec.seasons[String(s)].age);
        if (ea >= 15 && ea <= 60) return ea;
      }
      const latest = getLatestSeasonRatingsObj(rec) || {};
      const refAge = hasVal(rec.age) ? Number(rec.age) : (hasVal(latest.age) ? Number(latest.age) : null);
      const refS = hasVal(rec.latest_season) ? Number(rec.latest_season) : (hasVal(latest.season) ? Number(latest.season) : curS);
      if (refAge !== null && refS > 0) {
        const a = refAge - (refS - s);
        if (a >= 15 && a <= 60) return a;
      }
    }
    return null;
  }

  function computeTeamWeightedAges(sd, fid, seasonNum) {
    const fStr = String(fid);
    const s = Number(seasonNum || sd.season || 0);
    let batNum = 0, batDen = 0;
    (sd.batting || []).forEach(r => {
      if (String(r.fid) !== fStr) return;
      const age = getPlayerAgeForSeason(r, s, null);
      const w = Math.max(0, num(r.AB));
      if (age !== null && w > 0) { batNum += age * w; batDen += w; }
    });
    let pitNum = 0, pitDen = 0;
    (sd.pitching || []).forEach(r => {
      if (String(r.fid) !== fStr) return;
      const age = getPlayerAgeForSeason(r, s, null);
      const w = Math.max(0, ipToThirds(r.IP, r.IP_str));
      if (age !== null && w > 0) { pitNum += age * w; pitDen += w; }
    });
    return {
      batAge: batDen > 0 ? batNum / batDen : null,
      pAge: pitDen > 0 ? pitNum / pitDen : null,
    };
  }

  function fmtRatingVal(v) {
    if (v === null || v === undefined || v === "") return "—";
    return esc(v);
  }

  function buildPlayerRatingsSection(rec, projEntry) {
    if (!rec) return "";
    const mode = STATE.ratingsMode === "events" ? "events" : "summary";
    const rows = [];
    const ditrExclNote = (projEntry && Array.isArray(projEntry.ditr_seasons) && projEntry.ditr_seasons.length)
      ? `<div class="ditr-excl-note"><strong>Diamond in the Rough (${esc(projEntry.ditr_seasons.map(x => `S${x}`).join(", "))}):</strong> Season${projEntry.ditr_seasons.length > 1 ? "s" : ""} excluded from projection model training and YoY deceleration fitting.</div>`
      : "";

    const snapCur = !rec.current ? getSnapshotCurrent(rec) : null;
    const curR = unwrapRatingsDict(rec.current) || (snapCur ? unwrapRatingsDict(snapCur) : null);
    if (curR) {
      rows.push({
        event: "Current",
        season: snapCur && snapCur.season ? `S${snapCur.season}` : "",
        ht: curR.HT || (snapCur && snapCur.ht) || rec.height || "",
        wt: curR.WT || (snapCur && snapCur.wt) || rec.weight || "",
        r: curR,
        cls: "rating-current-row",
      });
    }
    // Insert BBRef Predicted row directly ABOVE the in-game Projected row
    if (projEntry && projEntry.pred_ratings && typeof projEntry.pred_ratings === "object") {
      const pr = projEntry.pred_ratings;
      rows.push({
        event: "BBRef Predicted",
        season: (rec.projected && hasVal(rec.projected.as_of_season)) ? `S${rec.projected.as_of_season}` : "",
        ht: pr.HT || (curR && curR.HT) || rec.height || "",
        wt: pr.WT || (curR && curR.WT) || rec.weight || "",
        r: pr,
        ovPm: hasVal(projEntry.ov_pm) ? Number(projEntry.ov_pm) : 0,
        ovLow: hasVal(projEntry.ov_low) ? Number(projEntry.ov_low) : null,
        ovHigh: hasVal(projEntry.ov_high) ? Number(projEntry.ov_high) : null,
        cls: "rating-bbref-row",
      });
    }
    const snapProj = !rec.projected ? getSnapshotProjected(rec) : null;
    const projR = unwrapRatingsDict(rec.projected) || (snapProj ? unwrapRatingsDict(snapProj) : null);
    if (projR) {
      rows.push({
        event: (rec.projected && rec.projected.event) || (snapProj && snapProj.event) || "Projected",
        season: (rec.projected && hasVal(rec.projected.as_of_season)) ? `S${rec.projected.as_of_season}` : (snapProj && snapProj.season ? `S${snapProj.season}` : ""),
        ht: projR.HT || (snapProj && snapProj.ht) || rec.height || "",
        wt: projR.WT || (snapProj && snapProj.wt) || rec.weight || "",
        r: projR,
        cls: "rating-proj-row",
      });
    }

    const seasonsObj = (rec.seasons && typeof rec.seasons === "object") ? rec.seasons : {};
    const seasonNums = Object.keys(seasonsObj).map(Number).filter(n => !isNaN(n)).sort((a, b) => b - a);

    seasonNums.forEach(s => {
      const sObj = seasonsObj[String(s)];
      if (!sObj || typeof sObj !== "object") return;
      if (mode === "events" && sObj.events) {
        if (Array.isArray(sObj.events) && sObj.events.length) {
          sObj.events.forEach(ev => {
            if (!ev || typeof ev !== "object") return;
            const er = unwrapRatingsDict(ev) || {};
            rows.push({
              event: ev.event || ev.type || "Season",
              season: `S${ev.season || s}`,
              ht: er.HT || ev.ht || ev.height || rec.height || "",
              wt: er.WT || ev.wt || ev.weight || rec.weight || "",
              r: er,
              cls: "",
            });
          });
          return;
        }
        if (typeof sObj.events === "object" && Object.keys(sObj.events).length) {
          const evOrder = ["RegularSeason", "Opening Day", "Spring Training"];
          const evKeys = Object.keys(sObj.events).sort((a, b) => {
            const ia = evOrder.indexOf(a), ib = evOrder.indexOf(b);
            return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
          });
          evKeys.forEach(ek => {
            const evVal = sObj.events[ek];
            const er = unwrapRatingsDict(evVal);
            if (!er) return;
            rows.push({
              event: ek,
              season: `S${s}`,
              ht: er.HT || rec.height || "",
              wt: er.WT || rec.weight || "",
              r: er,
              cls: "",
            });
          });
          return;
        }
      }
      const primary = unwrapRatingsDict(sObj) || {};
      rows.push({
        event: sObj.primary_event || sObj.event || "RegularSeason",
        season: `S${s}`,
        ht: primary.HT || sObj.ht || sObj.height || rec.height || "",
        wt: primary.WT || sObj.wt || sObj.weight || rec.weight || "",
        r: primary,
        cls: "",
      });
    });

    if (!seasonNums.length && Array.isArray(rec.snapshots) && rec.snapshots.length) {
      const snaps = rec.snapshots.filter(s => s && typeof s === "object" && String(s.event || "").toLowerCase() !== "projected" && s.ratings);
      snaps.sort((a, b) => Number(b.season || 0) - Number(a.season || 0));
      const seenS = new Set();
      snaps.forEach(sv => {
        const sk = `${sv.season}-${sv.event || ""}`;
        if (mode !== "events") {
          if (seenS.has(sv.season)) return;
          seenS.add(sv.season);
        } else if (seenS.has(sk)) {
          return;
        }
        seenS.add(sk);
        const er = unwrapRatingsDict(sv) || {};
        rows.push({
          event: sv.event || "Spring Training",
          season: sv.season ? `S${sv.season}` : "",
          ht: er.HT || sv.ht || rec.height || "",
          wt: er.WT || sv.wt || rec.weight || "",
          r: er,
          cls: "",
        });
      });
    }

    if (!rows.length) return "";

    const genCols = ["OV", "RA", "GL", "AS", "AA", "PC", "DU", "HE", "SP", "PA", "TP", "MK"];
    const bpCols = [
      ["CN", "CN"], ["PW", "PW"], ["bat_LH", "LH (b)"], ["bat_RH", "RH (b)"],
      ["BE", "BE"], ["BR", "BR"], ["BU", "BU"], ["PP", "PP"],
      ["ST", "ST"], ["CT", "CT"], ["pit_LH", "LH (p)"], ["pit_RH", "RH (p)"],
      ["VE", "VE"], ["GB", "GB"],
      ["P1", "P1"], ["P2", "P2"], ["P3", "P3"], ["P4", "P4"], ["P5", "P5"],
    ];

    const RATING_TIPS = {
      HT: "Height",
      WT: "Weight (lbs)",
      OV: "Overall player rating (0–100)",
      RA: "Fielding Range",
      GL: "Glove / Hands (error avoidance)",
      AS: "Arm Strength",
      AA: "Arm Accuracy",
      PC: "Pitch Calling / Catcher defense",
      DU: "Durability — determines recovery cycle length between appearances/starts",
      HE: "Health",
      SP: "Speed",
      PA: "Patience / Discipline",
      TP: "Team Player / Chemistry",
      MK: "Makeup (development & consistency)",
      CN: "Contact (batting)",
      PW: "Power (batting)",
      bat_LH: "Batting vs. Left-Handed Pitching",
      bat_RH: "Batting vs. Right-Handed Pitching",
      BE: "Batting Eye (plate discipline / walks)",
      BR: "Baserunning",
      BU: "Bunting",
      PP: "PP (pitching/batting profile rating)",
      ST: "Stamina — determines how long a pitcher can pitch in a single game",
      CT: "Control (pitching)",
      pit_LH: "Pitching vs. Left-Handed Batters",
      pit_RH: "Pitching vs. Right-Handed Batters",
      VE: "Velocity (pitching)",
      GB: "Groundball tendency (pitching)",
      P1: "Primary pitch rating",
      P2: "Secondary pitch rating",
      P3: "Third pitch rating",
      P4: "Fourth pitch rating",
      P5: "Fifth pitch rating",
    };
    const rThClean = (k, lbl, cls) => {
      const classes = [cls || "", RATING_TIPS[k] ? "rating-th-tip" : ""].filter(Boolean).join(" ");
      return `<th${classes ? ` class="${classes}"` : ""}${RATING_TIPS[k] ? ` title="${esc(RATING_TIPS[k])}"` : ""}>${esc(lbl)}</th>`;
    };

    // Compute season-aligned Age for every Ratings History row
    const _baseAgeRaw = (projEntry && hasVal(projEntry.age) && Number(projEntry.age) > 0)
      ? Number(projEntry.age)
      : (hasVal(rec.age) && Number(rec.age) > 0 ? Number(rec.age)
      : (snapCur && hasVal(snapCur.age) && Number(snapCur.age) > 0 ? Number(snapCur.age) : null));
    const _allSNums = rows
      .map(rw => { const m = String(rw.season || "").match(/(\d+)/); return m ? Number(m[1]) : 0; })
      .filter(n => n > 0);
    const _curSNum = (snapCur && Number(snapCur.season) > 0)
      ? Number(snapCur.season)
      : (_allSNums.length ? Math.max(..._allSNums) : Number(STATE.activeSeason || 68));
    const resolveRowAge = (rw) => {
      if (rw.cls === "rating-bbref-row" || rw.cls === "rating-proj-row") return "—";
      if (hasVal(rw.age) && Number(rw.age) > 0) return String(Math.round(Number(rw.age)));
      if (rw.cls === "rating-current-row") return _baseAgeRaw !== null ? String(Math.round(_baseAgeRaw)) : "—";
      const m = String(rw.season || "").match(/(\d+)/);
      if (m && _baseAgeRaw !== null) {
        const derived = Math.round(_baseAgeRaw) - (_curSNum - Number(m[1]));
        if (derived >= 14 && derived <= 65) return String(derived);
      }
      return "—";
    };

    const genHead = `<tr><th class="left">Event</th><th class="center">Season</th><th class="center">Age</th>${rThClean("HT", "HT", "center")}${rThClean("WT", "WT", "center")}${genCols.map(k => rThClean(k, k)).join("")}</tr>`;
    const genBody = rows.map(row => {
      const r = row.r || {};
      const rowAge = resolveRowAge(row);
      const cells = genCols.map(k => {
        if (k === "OV" && row.cls === "rating-bbref-row" && row.ovPm > 0) {
          const tip = `Est. range: ${row.ovLow}–${row.ovHigh} OV`;
          return `<td class="rating-th-tip" title="${esc(tip)}">${fmtRatingVal(r[k])} <span class="ov-pm-band">&plusmn;${row.ovPm}</span></td>`;
        }
        return `<td>${fmtRatingVal(r[k])}</td>`;
      }).join("");
      return `<tr class="${row.cls}"><td class="left">${esc(row.event)}</td><td class="center">${esc(row.season)}</td><td class="center">${esc(rowAge)}</td><td class="center">${fmtRatingVal(row.ht)}</td><td class="center">${fmtRatingVal(row.wt)}</td>${cells}</tr>`;
    }).join("");

    const bpHead = `<tr><th class="left">Event</th><th class="center">Season</th><th class="center">Age</th>${bpCols.map(([k, lbl]) => rThClean(k, lbl)).join("")}</tr>`;
    const bpBody = rows.map(row => {
      const r = row.r || {};
      const rowAge = resolveRowAge(row);
      return `<tr class="${row.cls}"><td class="left">${esc(row.event)}</td><td class="center">${esc(row.season)}</td><td class="center">${esc(rowAge)}</td>${bpCols.map(([k]) => `<td>${fmtRatingVal(r[k])}</td>`).join("")}</tr>`;
    }).join("");

    const toggleHtml = `
      <div class="pill-nav" style="margin-bottom:8px;">
        <button type="button" class="pill-btn${mode === "summary" ? " active" : ""}" data-ratings-mode="summary">Season Summary</button>
        <button type="button" class="pill-btn${mode === "events" ? " active" : ""}" data-ratings-mode="events">All Events</button>
      </div>`;

    let estCardHtml = "";
    let compsHtml = "";
    if (projEntry && projEntry.pred_line) {
      const isP = projEntry.role === "P";
      const modelTip = "";
      const mkRow = (label, ln, cls) => {
        if (!ln) return "";
        if (isP) {
          return `<tr class="${cls}"><td class="left"><strong>${esc(label)}</strong></td><td>${Number(ln.ERA).toFixed(2)}</td><td>${Number(ln.WHIP).toFixed(3)}</td><td>${Number(ln.K9).toFixed(2)}</td><td>${Number(ln.BB9).toFixed(2)}</td><td>${Number(ln.HR9).toFixed(2)}</td><td>${esc(ln.ERA_PLUS)}</td></tr>`;
        }
        return `<tr class="${cls}"><td class="left"><strong>${esc(label)}</strong></td><td>${fmtRate(ln.BA, 3)}</td><td>${fmtRate(ln.OBP, 3)}</td><td>${fmtRate(ln.SLG, 3)}</td><td class="bold">${fmtRate(ln.OPS, 3)}</td><td>${esc(ln.OPS_PLUS)}</td><td>${Number(ln.HR600).toFixed(1)}</td><td>${Number(ln.BB_PCT).toFixed(1)}%</td><td>${Number(ln.K_PCT).toFixed(1)}%</td><td>${Number(ln.SB600).toFixed(1)}</td></tr>`;
      };
      const headCols = isP
        ? `<th class="left">Estimate</th><th>ERA</th><th>WHIP</th><th>K/9</th><th>BB/9</th><th>HR/9</th><th>ERA+</th>`
        : `<th class="left">Estimate</th><th>BA</th><th>OBP</th><th>SLG</th><th>OPS</th><th>OPS+</th><th>HR/600</th><th>BB%</th><th>K%</th><th>SB/600</th>`;
      const rangeText = isP
        ? (Array.isArray(projEntry.era_range) ? `20th–80th pct ERA range: <strong>${Number(projEntry.era_range[0]).toFixed(2)}–${Number(projEntry.era_range[1]).toFixed(2)}</strong>` : "")
        : (Array.isArray(projEntry.ops_range) ? `20th–80th pct OPS range: <strong>${fmtRate(projEntry.ops_range[0], 3)}–${fmtRate(projEntry.ops_range[1], 3)}</strong>` : "");
      estCardHtml = `
        <div class="proj-card" title="${esc(modelTip)}">
          <h2 class="section-title" style="margin-top:0;">Estimated MLB Stat Line</h2>
          <div class="table-wrap"><table class="stats">
            <thead><tr>${headCols}</tr></thead>
            <tbody>
              ${mkRow("Current", projEntry.cur_line, "rating-current-row")}
              ${mkRow("BBRef Predicted", projEntry.pred_line, "rating-bbref-row")}
              ${mkRow("In-Game Projected", projEntry.proj_line, "rating-proj-row")}
            </tbody>
          </table></div>
          ${rangeText ? `<div class="proj-range-note">${rangeText}</div>` : ""}
        </div>`;

      if (Array.isArray(projEntry.comps) && projEntry.comps.length) {
        const compRows = projEntry.comps.map(c => {
          const st = c.stats || {};
          const statStr = isP
            ? `${Number(st.ERA).toFixed(2)} ERA · ${Number(st.WHIP).toFixed(3)} WHIP · ${Number(st.K9).toFixed(2)} K/9 · ${Number(st.IP).toFixed(1)} IP`
            : `${fmtRate(st.BA, 3)}/${fmtRate(st.OBP, 3)}/${fmtRate(st.SLG, 3)} (${fmtRate(st.OPS, 3)} OPS) · ${st.HR} HR · ${st.PA} PA`;
          return `<tr><td class="left"><a href="#/players/${esc(c.slug)}">${esc(c.name)}</a></td><td class="center">S${esc(c.season)}</td><td class="center">${esc(c.team)}</td><td class="left">${esc(statStr)}</td></tr>`;
        }).join("");
        compsHtml = `
          <h2 class="section-title" style="margin-top:16px;">Top 5 Closest MLB Comps</h2>
          <div class="table-wrap"><table class="stats">
            <thead><tr><th class="left">Player</th><th class="center">Season</th><th class="center">Tm</th><th class="left">Actual MLB Line</th></tr></thead>
            <tbody>${compRows}</tbody>
          </table></div>`;
      }
    }

    return `
      ${ditrExclNote}${estCardHtml}
      <h2 class="section-title" style="margin-top:16px;">Ratings History</h2>
      ${toggleHtml}
      <h3 class="sub-title" style="margin:6px 0 4px;font-size:12.5px;">General &amp; Fielding Ratings</h3>
      <div class="table-wrap"><table class="stats"><thead>${genHead}</thead><tbody>${genBody}</tbody></table></div>
      <h3 class="sub-title" style="margin:10px 0 4px;font-size:12.5px;">Batting &amp; Pitching Ratings</h3>
      <div class="table-wrap"><table class="stats"><thead>${bpHead}</thead><tbody>${bpBody}</tbody></table></div>
      ${compsHtml}
    `;
  }

  /* ---------------- Coaches ---------------- */
  function flattenCoachesHistory(raw) {
    if (!raw) return [];
    const rows = [];
    if (Array.isArray(raw)) {
      raw.forEach(st => { if (st && typeof st === "object") rows.push(st); });
      return rows;
    }
    if (raw.coaches && typeof raw.coaches === "object" && !Array.isArray(raw.coaches)) {
      Object.values(raw.coaches).forEach(c => {
        if (!c || typeof c !== "object") return;
        const cid = c.cid;
        const coach = c.coach || c.name || "";
        const seasonsObj = c.seasons || {};
        Object.keys(seasonsObj).forEach(sk => {
          const stints = seasonsObj[sk];
          const arr = Array.isArray(stints) ? stints : (stints ? [stints] : []);
          arr.forEach(st => {
            if (!st || typeof st !== "object") return;
            rows.push(Object.assign({ cid, coach, season: Number(st.season || sk) }, st));
          });
        });
      });
      return rows;
    }
    if (raw.teams && typeof raw.teams === "object") {
      Object.values(raw.teams).forEach(tm => {
        const list = tm && Array.isArray(tm.coaches) ? tm.coaches : [];
        list.forEach(st => { if (st && typeof st === "object") rows.push(st); });
      });
    }
    return rows;
  }

  async function ensureCoachesIndexLoaded() {
    if (STATE.coachesIndexLoaded) return STATE.coachesIndex;
    STATE.coachesIndexLoaded = true;
    try {
      const resp = await fetch("data/coaches/index.json");
      STATE.coachesIndex = resp.ok ? await resp.json() : null;
    } catch (_) {
      STATE.coachesIndex = null;
    }
    return STATE.coachesIndex;
  }

  async function ensureCoachesSnapshotLoaded(seasonNum) {
    const s = Number(seasonNum);
    if (!s || isNaN(s)) return null;
    if (STATE.coachesSnapshots[s] !== undefined) return STATE.coachesSnapshots[s];
    const pad = String(s).padStart(2, "0");
    try {
      const resp = await fetch(`data/coaches/snapshots/c${pad}.json`);
      if (!resp.ok) {
        STATE.coachesSnapshots[s] = null;
        return null;
      }
      const raw = await resp.json();
      const rows = flattenCoachesHistory(raw);
      STATE.coachesSnapshots[s] = rows;
      return rows;
    } catch (_) {
      STATE.coachesSnapshots[s] = null;
      return null;
    }
  }

  async function ensureCoachesHistoryLoaded() {
    if (STATE.coachesHistoryLoaded) return STATE.coachesHistory;
    STATE.coachesHistoryLoaded = true;
    try {
      const resp = await fetch("data/coaches/coaches_history.json");
      STATE.coachesHistory = resp.ok ? await resp.json() : null;
    } catch (_) {
      STATE.coachesHistory = null;
    }
    return STATE.coachesHistory;
  }

  function getCoachesAvailableSeasons() {
    const out = new Set();
    if (STATE.coachesIndex && Array.isArray(STATE.coachesIndex.available_seasons)) {
      STATE.coachesIndex.available_seasons.forEach(s => { const n = Number(s); if (!isNaN(n)) out.add(n); });
    }
    if (STATE.coachesHistory && Array.isArray(STATE.coachesHistory.available_seasons)) {
      STATE.coachesHistory.available_seasons.forEach(s => { const n = Number(s); if (!isNaN(n)) out.add(n); });
    }
    return Array.from(out).sort((a, b) => b - a);
  }

  function formatCoachLevelLabel(lv) {
    const s = String(lv || "");
    if (s === "HiA") return "High A";
    if (s === "LoA") return "Low A";
    if (s === "RL") return "Rookie";
    return s;
  }

  function normalizeCoachLevelKey(lv) {
    const s = String(lv || "").toLowerCase().replace(/\s+/g, "");
    if (s === "higha" || s === "hia") return "HiA";
    if (s === "lowa" || s === "loa") return "LoA";
    if (s === "rookie" || s === "rl") return "RL";
    if (s === "ml") return "ML";
    if (s === "aaa") return "AAA";
    if (s === "aa") return "AA";
    return String(lv || "");
  }

  function formatCoachRatingLabel(k) {
    const map = {
      impact: "Impact",
      col: "COL",
      hitting_iq: "Hitting IQ",
      pitching_iq: "Pitching IQ",
      fielding_iq: "Fielding IQ",
      baserunning_iq: "Baserunning IQ",
      patience: "Patience",
      strategy: "Strategy",
      discipline: "Discipline",
      loyalty: "Loyalty",
    };
    const lk = String(k).toLowerCase();
    if (map[lk]) return map[lk];
    return String(k).replace(/_/g, " ").replace(/\b\w/g, ch => ch.toUpperCase());
  }

  function getDynamicCoachRatingKeys(rows) {
    const preferred = [
      "impact", "col",
      "hitting_iq", "pitching_iq", "fielding_iq", "baserunning_iq",
      "patience", "strategy", "discipline", "loyalty",
    ];
    const found = new Set();
    rows.forEach(r => {
      const rt = r && r.ratings;
      if (!rt || typeof rt !== "object") return;
      Object.keys(rt).forEach(k => {
        if (k === "season") return;
        const v = rt[k];
        if (v !== null && v !== undefined && v !== "") found.add(k);
      });
    });
    const out = [];
    preferred.forEach(pk => {
      for (const fk of found) {
        if (fk.toLowerCase() === pk && !out.includes(fk)) out.push(fk);
      }
    });
    Array.from(found).sort().forEach(fk => {
      if (!out.includes(fk)) out.push(fk);
    });
    return out;
  }

  function coachRatingSortVal(v) {
    if (v === null || v === undefined || v === "") return -Infinity;
    if (typeof v === "number") return v;
    const m = String(v).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : String(v).toLowerCase();
  }

  function coachSalarySortVal(v) {
    if (v === null || v === undefined || v === "") return -Infinity;
    const s = String(v).replace(/[$,\s]/g, "").toUpperCase();
    const m = s.match(/(-?\d+(?:\.\d+)?)([KM]?)/);
    if (!m) return -Infinity;
    let n = parseFloat(m[1]);
    if (m[2] === "M") n *= 1e6;
    else if (m[2] === "K") n *= 1e3;
    return n;
  }

  async function renderTeamCoachesSection(fid, seasonNum, opts) {
    const fStr = String(fid);
    const options = opts || {};
    const cIdx = await ensureCoachesIndexLoaded();
    let targetSeason = seasonNum ? Number(seasonNum) : null;
    let rows = null;

    if (cIdx && Array.isArray(cIdx.available_seasons) && cIdx.available_seasons.length) {
      const avail = cIdx.available_seasons.map(Number).filter(n => !isNaN(n)).sort((a, b) => b - a);
      if (!targetSeason) targetSeason = avail[0];
      if (avail.includes(targetSeason)) {
        rows = await ensureCoachesSnapshotLoaded(targetSeason);
      }
    }
    if (!rows) {
      // Fallback: only read coachesHistory if already loaded or index wasn't present
      if (!cIdx || STATE.coachesHistoryLoaded) {
        const ch = STATE.coachesHistoryLoaded ? STATE.coachesHistory : await ensureCoachesHistoryLoaded();
        if (!ch) return "";
        const allRows = flattenCoachesHistory(ch);
        if (!targetSeason) {
          const sns = Array.from(new Set(allRows.map(r => Number(r.season)).filter(n => !isNaN(n)))).sort((a, b) => b - a);
          targetSeason = sns[0] || null;
        }
        rows = targetSeason ? allRows.filter(r => Number(r.season) === targetSeason) : allRows;
      } else {
        return "";
      }
    }
    if (!rows || !rows.length) return "";

    const levelOrder = { ML: 1, AAA: 2, AA: 3, HiA: 4, LoA: 5, RL: 6 };
    const teamRows = rows.filter(r => String(r.fid) === fStr);
    if (!teamRows.length) return "";
    teamRows.sort((a, b) => {
      const la = levelOrder[normalizeCoachLevelKey(a.level)] || 99;
      const lb = levelOrder[normalizeCoachLevelKey(b.level)] || 99;
      if (la !== lb) return la - lb;
      return String(a.role || "").localeCompare(String(b.role || ""));
    });

    const ratingKeys = getDynamicCoachRatingKeys(teamRows);
    const cols = [
      { key: "level", label: "Level", align: "center", render: r => esc(formatCoachLevelLabel(r.level)) },
      { key: "role", label: "Role", align: "left", render: r => esc(r.role || "—") },
      { key: "coach", label: "Coach", align: "left", render: r => `<strong>${esc(r.coach || "—")}</strong>` },
      { key: "age", label: "Age", align: "center", render: r => hasVal(r.age) ? esc(r.age) : "—" },
      { key: "salary", label: "Salary", sortVal: r => coachSalarySortVal(r.salary), render: r => esc(r.salary || "—") },
    ];
    ratingKeys.forEach(rk => {
      cols.push({
        key: `rt_${rk}`,
        label: formatCoachRatingLabel(rk),
        align: "center",
        sortVal: r => coachRatingSortVal(r.ratings && r.ratings[rk]),
        render: r => {
          const val = r.ratings && r.ratings[rk];
          return hasVal(val) ? esc(val) : "—";
        },
      });
    });

    const titleSuffix = targetSeason ? ` (S${targetSeason})` : "";
    const moreLink = options.showBrowseLink
      ? ` <a href="#/coaches" style="font-size:11px;font-weight:400;margin-left:8px;">Browse all coaches &raquo;</a>`
      : "";
    return `
      <h2 class="section-title" id="sec-coaches-${esc(fStr)}-${esc(targetSeason || "cur")}">Coaching Staff${titleSuffix}${moreLink}</h2>
      ${buildSortableTable(`tbl-team-coaches-${fStr}-${targetSeason || "cur"}`, cols, teamRows)}
    `;
  }

  async function renderCoaches() {
    const cIdx = await ensureCoachesIndexLoaded();
    let availSeasons = getCoachesAvailableSeasons();
    let rows = [];
    let usingHistory = false;

    if (!cIdx) {
      const ch = await ensureCoachesHistoryLoaded();
      if (!ch) {
        return `
          <h1 class="page-title">Coaches Directory</h1>
          <div class="empty-note">No coaches dataset found at <code>data/coaches/</code> yet. Upload <code>data/coaches/index.json</code>, <code>data/coaches/coaches_history.json</code>, <code>data/coaches/coaches_flat.csv</code>, and <code>data/coaches/snapshots/</code> to browse coaching staffs.</div>
        `;
      }
      usingHistory = true;
      rows = flattenCoachesHistory(ch);
      if (!availSeasons.length) {
        availSeasons = Array.from(new Set(rows.map(r => Number(r.season)).filter(n => !isNaN(n)))).sort((a, b) => b - a);
      }
    }

    if (STATE.coachesSeason === null) {
      STATE.coachesSeason = availSeasons.length ? availSeasons[0] : "ALL";
    }

    if (!usingHistory) {
      if (STATE.coachesSeason === "ALL") {
        const ch = await ensureCoachesHistoryLoaded();
        if (ch) {
          rows = flattenCoachesHistory(ch);
        } else if (availSeasons.length) {
          const snap = await ensureCoachesSnapshotLoaded(availSeasons[0]);
          rows = snap || [];
        }
      } else {
        const snap = await ensureCoachesSnapshotLoaded(STATE.coachesSeason);
        if (snap) {
          rows = snap;
        } else {
          const ch = await ensureCoachesHistoryLoaded();
          if (ch) {
            rows = flattenCoachesHistory(ch).filter(r => Number(r.season) === Number(STATE.coachesSeason));
          }
        }
      }
    } else if (STATE.coachesSeason !== "ALL") {
      rows = rows.filter(r => Number(r.season) === Number(STATE.coachesSeason));
    }

    // Build canonical franchise dropdown options
    const fhAll = await ensureHistoryLoaded("franchises_history");
    const fhByFid = {};
    if (fhAll && Array.isArray(fhAll.franchises)) {
      fhAll.franchises.forEach(rec => { if (rec && rec.fid !== undefined) fhByFid[String(rec.fid)] = rec; });
    }
    const franList = toFranchiseArray(STATE.index && STATE.index.franchises).map(f => {
      const fhRec = fhByFid[String(f.fid)] || null;
      const abbr = getCanonicalAbbr(f.fid, (fhRec && fhRec.current_abbr) || f.abbr);
      const name = (fhRec && (fhRec.current_name || fhRec.s67_name)) || f.name || abbr;
      return { fid: String(f.fid), abbr, name };
    }).sort((a, b) => a.abbr.localeCompare(b.abbr));

    const uniqueRoles = Array.from(new Set(rows.map(r => r.role).filter(Boolean))).sort();
    const levelChoices = ["ML", "AAA", "AA", "HiA", "LoA", "RL"];

    // Apply filters
    const term = String(STATE.coachesSearch || "").trim().toLowerCase();
    let filtered = rows.filter(r => {
      if (STATE.coachesFid !== "ALL" && String(r.fid) !== String(STATE.coachesFid)) return false;
      if (STATE.coachesLevel !== "ALL" && normalizeCoachLevelKey(r.level) !== STATE.coachesLevel) return false;
      if (STATE.coachesRole !== "ALL" && String(r.role || "") !== STATE.coachesRole) return false;
      if (term) {
        const hay = `${r.coach || ""} ${r.team_name || ""} ${r.team_code || ""} ${r.role || ""} ${r.specialty || ""}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    const totalMatched = filtered.length;
    const cap = 500;
    const truncated = filtered.length > cap;
    if (truncated) filtered = filtered.slice(0, cap);

    const ratingKeys = getDynamicCoachRatingKeys(filtered.length ? filtered : rows.slice(0, 100));
    const cols = [];
    if (STATE.coachesSeason === "ALL") {
      cols.push({ key: "season", label: "Season", align: "center", render: r => `S${esc(r.season)}` });
    }
    cols.push(
      { key: "coach", label: "Coach", align: "left", render: r => `<strong>${esc(r.coach || "—")}</strong>` },
      {
        key: "team_code",
        label: "Team",
        align: "left",
        render: r => {
          const abbr = getCanonicalAbbr(r.fid, r.team_code || "");
          const label = r.team_name ? `${abbr} — ${r.team_name}` : abbr;
          return r.fid ? `<a href="#/teams/${esc(r.fid)}/${esc(r.season)}">${esc(label)}</a>` : esc(label);
        },
      },
      { key: "level", label: "Level", align: "center", render: r => esc(formatCoachLevelLabel(r.level)) },
      { key: "role", label: "Role", align: "left", render: r => esc(r.role || "—") },
      { key: "age", label: "Age", align: "center", render: r => hasVal(r.age) ? esc(r.age) : "—" },
      { key: "salary", label: "Salary", sortVal: r => coachSalarySortVal(r.salary), render: r => esc(r.salary || "—") },
    );
    ratingKeys.forEach(rk => {
      cols.push({
        key: `rt_${rk}`,
        label: formatCoachRatingLabel(rk),
        align: "center",
        sortVal: r => coachRatingSortVal(r.ratings && r.ratings[rk]),
        render: r => {
          const val = r.ratings && r.ratings[rk];
          return hasVal(val) ? esc(val) : "—";
        },
      });
    });

    if (filtered.some(r => hasVal(r.years_exp))) cols.push({ key: "years_exp", label: "Exp", align: "center", render: r => hasVal(r.years_exp) ? esc(r.years_exp) : "—" });
    if (filtered.some(r => hasVal(r.years_w_team))) cols.push({ key: "years_w_team", label: "Tm Yrs", align: "center", render: r => hasVal(r.years_w_team) ? esc(r.years_w_team) : "—" });
    if (filtered.some(r => hasVal(r.contract))) cols.push({ key: "contract", label: "Contract", align: "center", render: r => hasVal(r.contract) ? esc(r.contract) : "—" });
    if (filtered.some(r => hasVal(r.specialty))) cols.push({ key: "specialty", label: "Specialty", align: "left", render: r => hasVal(r.specialty) ? esc(r.specialty) : "—" });

    const seasonOpts = `<option value="ALL"${STATE.coachesSeason === "ALL" ? " selected" : ""}>All Seasons</option>` +
      availSeasons.map(sn => `<option value="${sn}"${Number(STATE.coachesSeason) === sn ? " selected" : ""}>S${sn}</option>`).join("");
    const franOpts = `<option value="ALL"${STATE.coachesFid === "ALL" ? " selected" : ""}>All Franchises</option>` +
      franList.map(f => `<option value="${esc(f.fid)}"${String(STATE.coachesFid) === f.fid ? " selected" : ""}>${esc(f.abbr)} — ${esc(f.name)}</option>`).join("");
    const levelOpts = `<option value="ALL"${STATE.coachesLevel === "ALL" ? " selected" : ""}>All Levels</option>` +
      levelChoices.map(lv => `<option value="${lv}"${STATE.coachesLevel === lv ? " selected" : ""}>${esc(formatCoachLevelLabel(lv))}</option>`).join("");
    const roleOpts = `<option value="ALL"${STATE.coachesRole === "ALL" ? " selected" : ""}>All Roles</option>` +
      uniqueRoles.map(rl => `<option value="${esc(rl)}"${STATE.coachesRole === rl ? " selected" : ""}>${esc(rl)}</option>`).join("");

    const meta = (cIdx && cIdx.meta) || {};
    const summaryText = meta.season_count
      ? `${fmtInt(meta.season_count)} seasons (S${availSeasons[availSeasons.length - 1]}–S${availSeasons[0]}) · ${fmtInt(meta.unique_coach_count || 0)} unique coaches · ${fmtInt(meta.total_stints || 0)} stints`
      : `${fmtInt(availSeasons.length)} season(s) loaded`;

    return `
      <h1 class="page-title">Satchel Paige Coaches</h1>
      <p class="coaches-meta-note">${esc(summaryText)}${truncated ? ` &nbsp;&middot;&nbsp; Showing first ${cap} of ${fmtInt(totalMatched)} matching stints — narrow by Season, Franchise, Level, Role, or Search.` : ` &nbsp;&middot;&nbsp; Showing ${fmtInt(totalMatched)} stint${totalMatched === 1 ? "" : "s"}.`}</p>
      <div class="coaches-toolbar">
        <label>Season: <select id="coaches-season-select">${seasonOpts}</select></label>
        <label>Franchise: <select id="coaches-fid-select">${franOpts}</select></label>
        <label>Level: <select id="coaches-level-select">${levelOpts}</select></label>
        <label>Role: <select id="coaches-role-select">${roleOpts}</select></label>
        <label>Search: <input type="text" id="coaches-search" placeholder="Coach, team, role…" value="${esc(STATE.coachesSearch)}" /></label>
        <a class="coaches-btn-csv" href="data/coaches/coaches_flat.csv" download>Download CSV</a>
      </div>
      ${filtered.length ? buildSortableTable("tbl-coaches", cols, filtered) : `<div class="empty-note">No coaches match the current filters.</div>`}
    `;
  }

  async function renderRatings() {
    await ensureHistoryLoaded("franchises_history");
    const rd = await ensureRatingsLoaded();
    if (!rd || !rd.players || !Object.keys(rd.players).length) {
      return `
        <h1 class="page-title">Active Player Ratings</h1>
        <div class="empty-note">No ratings data available.</div>
      `;
    }

    const tab = STATE.ratingsTab === "projected" ? "projected" : "current";
    const grp = ["batting", "pitching", "general"].includes(STATE.ratingsGroup) ? STATE.ratingsGroup : "batting";
    const lf = STATE.leagueFilter || "ALL";
    const ff = String(STATE.ratingsFid || "ALL");
    const under27 = !!STATE.ratingsUnder27;
    const q = String(STATE.ratingsSearch || "").trim().toLowerCase();

    const franchises = toFranchiseArray(STATE.index && STATE.index.franchises)
      .map(f => ({
        fid: String(f.fid),
        abbr: getCanonicalAbbr(f.fid, f.abbr),
        fullName: getCanonicalTeamName(f.fid, f.name),
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const getTeamLg = (fid) => {
      const f = getFranchise(fid) || {};
      const lg = String(f.lg || "").toUpperCase();
      if (lg.startsWith("AL")) return "AL";
      if (lg.startsWith("NL")) return "NL";
      const fh = STATE.history && STATE.history.franchises_history;
      if (fh && fh.franchises) {
        const fo = Array.isArray(fh.franchises) ? fh.franchises.find(x => String(x.fid) === String(fid)) : fh.franchises[String(fid)];
        if (fo && fo.lg) return String(fo.lg).toUpperCase().startsWith("AL") ? "AL" : (String(fo.lg).toUpperCase().startsWith("NL") ? "NL" : "");
      }
      return "";
    };

    const rows = [];
    Object.values(rd.players).forEach(rec => {
      if (!rec || typeof rec !== "object") return;
      const latest = getLatestSeasonRatingsObj(rec) || {};
      const fid = String(hasVal(rec.fid) ? rec.fid : (hasVal(latest.fid) ? latest.fid : ""));
      const rawTeam = rec.team || latest.team || rec.latest_team || fid;
      const abbr = getCanonicalAbbr(fid, rawTeam);
      const lg = getTeamLg(fid);
      const rawAge = hasVal(rec.age) ? rec.age : latest.age;
      const ageNum = hasVal(rawAge) ? Number(rawAge) : null;
      const pos = rec.pos || latest.pos || rec.latest_pos || "";
      const bt = rec.b_t || latest.b_t || "";

      if (lf !== "ALL" && lg !== lf) return;
      if (ff !== "ALL" && fid !== ff) return;
      if (under27 && (ageNum === null || ageNum > 27)) return;
      const pName = String(rec.player || rec.name || "");
      if (q && !pName.toLowerCase().includes(q) && !abbr.toLowerCase().includes(q) && !String(pos).toLowerCase().includes(q)) return;

      const curObj = unwrapRatingsDict(rec.current) || unwrapRatingsDict(latest) || {};
      const projObj = unwrapRatingsDict(rec.projected) || curObj;
      const rObj = (tab === "projected" ? projObj : curObj) || {};
      const ovRaw = hasVal(rObj.OV) ? rObj.OV : (hasVal(rec.overall) ? rec.overall : latest.overall);

      rows.push({
        pid: rec.pid || "",
        player: pName,
        slug: slugify(pName),
        fid,
        team: abbr,
        lg,
        pos,
        age: ageNum,
        b_t: bt,
        ov: hasVal(ovRaw) ? Number(ovRaw) : null,
        ...rObj,
      });
    });

    const numCol = (key, label) => ({
      key,
      label,
      render: r => hasVal(r[key]) ? esc(r[key]) : "—",
    });

    const baseCols = [
      { key: "player", label: "Player", align: "left", render: r => `<a href="#/players/${esc(r.slug)}"><strong>${esc(r.player)}</strong></a>` },
      { key: "team", label: "Tm", align: "center", render: r => r.fid ? `<a href="#/teams/${esc(r.fid)}">${esc(r.team)}</a>` : esc(r.team) },
      { key: "pos", label: "Pos", align: "center" },
      { key: "age", label: "Age", align: "center", render: r => hasVal(r.age) ? fmtInt(r.age) : "—" },
      { key: "b_t", label: "B/T", align: "center" },
      numCol("OV", "OV"),
    ];
    let groupCols = [];
    if (grp === "batting") {
      groupCols = [
        numCol("CN", "CN"), numCol("PW", "PW"), numCol("bat_LH", "LH"), numCol("bat_RH", "RH"),
        numCol("BE", "BE"), numCol("BR", "BR"), numCol("BU", "BU"), numCol("PP", "PP"),
        numCol("SP", "SP"), numCol("PA", "PA"),
      ];
    } else if (grp === "pitching") {
      groupCols = [
        numCol("ST", "ST"), numCol("CT", "CT"), numCol("pit_LH", "LH"), numCol("pit_RH", "RH"),
        numCol("VE", "VE"), numCol("GB", "GB"),
        numCol("P1", "P1"), numCol("P2", "P2"), numCol("P3", "P3"), numCol("P4", "P4"), numCol("P5", "P5"),
      ];
    } else {
      groupCols = [
        numCol("RA", "RA"), numCol("GL", "GL"), numCol("AS", "AS"), numCol("AA", "AA"),
        numCol("PC", "PC"), numCol("DU", "DU"), numCol("HE", "HE"), numCol("SP", "SP"),
        numCol("PA", "PA"), numCol("TP", "TP"), numCol("MK", "MK"),
      ];
    }

    const controlsHtml = `
      <div class="ratings-controls">
        <div class="rec-ctrl-group">
          <button type="button" class="pill-btn${tab === "current" ? " active" : ""}" data-ratings-tab="current">Current</button>
          <button type="button" class="pill-btn${tab === "projected" ? " active" : ""}" data-ratings-tab="projected">Projected</button>
        </div>
        <div class="rec-ctrl-group">
          <button type="button" class="pill-btn${grp === "batting" ? " active" : ""}" data-ratings-group="batting">Batting</button>
          <button type="button" class="pill-btn${grp === "pitching" ? " active" : ""}" data-ratings-group="pitching">Pitching</button>
          <button type="button" class="pill-btn${grp === "general" ? " active" : ""}" data-ratings-group="general">General</button>
        </div>
        <div class="rec-ctrl-group">
          ${["ALL", "AL", "NL"].map(lg => `<button type="button" class="pill-btn${lf === lg ? " active" : ""}" data-lg-filter="${lg}">${lg === "ALL" ? "All" : lg}</button>`).join("")}
        </div>
        <div class="rec-ctrl-group">
          <label class="rec-lbl" for="ratings-fid-select">Team:</label>
          <select id="ratings-fid-select">
            <option value="ALL"${ff === "ALL" ? " selected" : ""}>All Teams</option>
            ${franchises.map(f => `<option value="${f.fid}"${f.fid === ff ? " selected" : ""}>${esc(f.abbr)}${f.fullName && f.fullName !== f.abbr ? ` — ${esc(f.fullName)}` : ""}</option>`).join("")}
          </select>
        </div>
        <label style="cursor:pointer;display:flex;align-items:center;gap:4px;">
          <input type="checkbox" id="ratings-under27"${under27 ? " checked" : ""} />
          Age &le; 27
        </label>
        <input type="text" id="ratings-search" class="ratings-search" placeholder="Search player, team, pos…" value="${esc(STATE.ratingsSearch || "")}" />
        <a class="ratings-csv-link" href="data/ratings/ratings_flat.csv" download="ratings_flat.csv">Download CSV</a>
      </div>`;

    const tblId = `ratings-${tab}-${grp}`;
    if (!STATE.sortState[tblId]) {
      STATE.sortState[tblId] = { key: "OV", dir: "desc" };
    }
    return `
      <h1 class="page-title">Active Player Ratings (${tab === "projected" ? "Projected" : "Current"})</h1>
      <p style="margin:0 0 6px;color:#555;font-size:12px;">Showing <strong>${rows.length}</strong> player${rows.length === 1 ? "" : "s"}.${tab === "projected" ? " Projected ratings default to current after age 27." : ""}</p>
      ${controlsHtml}
      ${buildSortableTable(tblId, baseCols.concat(groupCols), rows)}
    `;
  }

  /* ---------------- Budgets (data/budgets/budgets_history.json) ---------------- */
  const BUDGET_CATS = [
    ["player_payroll", "Player", "player_payroll_final"],
    ["prospect_payroll", "Prospect", "prospect_payroll_final"],
    ["coaches_payroll", "Coaches", "coaches_payroll_final"],
    ["college_scouting", "College", "college_scouting_final"],
    ["high_school_scouting", "HS", "high_school_scouting_final"],
    ["international_scouting", "Intl", "international_scouting_final"],
    ["advanced_scouting", "Adv", "advanced_scouting_final"],
    ["training", "Training", "training_final"],
    ["medical", "Medical", "medical_final"],
  ];

  function parseBudgetNum(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    const cleaned = String(v).replace(/[$,\s]/g, "");
    if (!cleaned || cleaned === "-" || cleaned === "—") return null;
    const n = Number(cleaned);
    return isFinite(n) ? n : null;
  }

  function fmtBudget(v) {
    const n = parseBudgetNum(v);
    if (n === null) return "—";
    if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (Math.abs(n) >= 1e3) return `$${Math.round(n / 1e3)}K`;
    return `$${Number.isInteger(n) ? n : n.toFixed(1)}M`;
  }

  function fmtBudgetFull(v) {
    const n = parseBudgetNum(v);
    if (n === null) return "—";
    if (Math.abs(n) < 1000) return `$${Number.isInteger(n) ? n : n.toFixed(1)}M`;
    return `$${Math.round(n).toLocaleString()}`;
  }

  function normalizeBudgetRow(raw, fidHint, seasonHint) {
    if (!raw || typeof raw !== "object") return null;
    const vals = (raw.values && typeof raw.values === "object") ? raw.values : raw;
    const fid = String(hasVal(raw.fid) ? raw.fid : (hasVal(vals.fid) ? vals.fid : (fidHint !== undefined ? fidHint : "")));
    const season = Number(hasVal(raw.season) ? raw.season : (hasVal(vals.season) ? vals.season : (seasonHint !== undefined ? seasonHint : 0)));
    if (!fid || !season) return null;
    const aliases = {
      college_scouting: ["college_scouting", "coll_scout"],
      college_scouting_final: ["college_scouting_final", "coll_scout_final"],
      international_scouting: ["international_scouting", "int_l_scout"],
      international_scouting_final: ["international_scouting_final", "int_l_scout_final"],
    };
    const pick = (key) => {
      const ks = aliases[key] || [key];
      for (let i = 0; i < ks.length; i++) {
        const v = parseBudgetNum(vals[ks[i]] !== undefined ? vals[ks[i]] : raw[ks[i]]);
        if (v !== null) return v;
      }
      return null;
    };
    const out = { fid, season };
    let sum = 0, hasAny = false;
    BUDGET_CATS.forEach(([k, , fk]) => {
      const val = pick(k);
      const fval = pick(fk);
      out[k] = val;
      out[fk] = fval;
      if (val !== null) { sum += val; hasAny = true; }
    });
    const totRaw = parseBudgetNum(vals.total_budget ?? vals.total ?? raw.total_budget ?? raw.total ?? raw.total_spending);
    out.total_budget = totRaw !== null ? totRaw : (hasAny ? sum : null);
    return out;
  }

  async function ensureBudgetsLoaded() {
    if (STATE.budgetsLoaded) return STATE.budgetsData;
    if (STATE.budgetsPromise) return STATE.budgetsPromise;
    STATE.budgetsPromise = (async () => {
    try {
      const resp = await fetch("data/budgets/budgets_history.json");
      if (!resp.ok) { STATE.budgetsData = null; return null; }
      const raw = await resp.json();
      if (!raw || typeof raw !== "object") { STATE.budgetsData = null; return null; }
      const byFid = {};
      const bySeason = {};
      const add = (row) => {
        if (!row) return;
        if (!byFid[row.fid]) byFid[row.fid] = {};
        byFid[row.fid][row.season] = row;
        if (!bySeason[row.season]) bySeason[row.season] = {};
        bySeason[row.season][row.fid] = row;
      };
      if (raw.by_franchise && typeof raw.by_franchise === "object") {
        Object.entries(raw.by_franchise).forEach(([fk, sm]) => {
          if (!sm || typeof sm !== "object") return;
          const seasonsObj = sm.seasons && typeof sm.seasons === "object" ? sm.seasons : sm;
          Object.entries(seasonsObj).forEach(([sk, rv]) => add(normalizeBudgetRow(rv, fk, sk)));
        });
      } else if (raw.franchises && typeof raw.franchises === "object") {
        Object.entries(raw.franchises).forEach(([fk, sm]) => {
          if (!sm || typeof sm !== "object") return;
          const seasonsObj = sm.seasons && typeof sm.seasons === "object" ? sm.seasons : sm;
          Object.entries(seasonsObj).forEach(([sk, rv]) => add(normalizeBudgetRow(rv, fk, sk)));
        });
      } else if (raw.by_season && typeof raw.by_season === "object") {
        Object.entries(raw.by_season).forEach(([sk, fm]) => {
          if (!fm || typeof fm !== "object") return;
          Object.entries(fm).forEach(([fk, rv]) => add(normalizeBudgetRow(rv, fk, sk)));
        });
      }
      const listCand = Array.isArray(raw) ? raw : (Array.isArray(raw.rows) ? raw.rows : (Array.isArray(raw.records) ? raw.records : (Array.isArray(raw.budgets) ? raw.budgets : null)));
      if (listCand) {
        listCand.forEach(rv => add(normalizeBudgetRow(rv)));
      }
      STATE.budgetsData = Object.keys(byFid).length ? { byFid, bySeason } : null;
    } catch (_) {
      STATE.budgetsData = null;
    } finally {
      STATE.budgetsLoaded = true;
      STATE.budgetsPromise = null;
    }
    return STATE.budgetsData;
    })();
    return STATE.budgetsPromise;
  }

  function getBudgetRow(fid, seasonNum) {
    const bd = STATE.budgetsData;
    if (!bd) return null;
    const fMap = bd.byFid[String(fid)];
    return fMap ? (fMap[Number(seasonNum)] || null) : null;
  }

  function renderFranchiseBudgetSection(fid, yrMap) {
    const bd = STATE.budgetsData;
    if (!bd || !bd.byFid[String(fid)]) return "";
    const bMap = bd.byFid[String(fid)];
    const seasons = Object.keys(bMap).map(Number).filter(n => !isNaN(n)).sort((a, b) => b - a);
    if (!seasons.length) return "";

    const rows = seasons.map(s => {
      const b = bMap[s];
      const y = yrMap[s] || {};
      return {
        season: s,
        wl: hasVal(y.w) && hasVal(y.l) ? `${y.w}-${y.l}` : "—",
        pct: hasVal(y.pct) ? y.pct : null,
        finish: [y.finishDisp, y.playoffs].filter(Boolean).join(" · ") || "—",
        ...b,
      };
    });

    const catCell = (r, key, fkey) => {
      const v = r[key], fv = r[fkey];
      if (v === null || v === undefined) return "—";
      const diff = fv !== null && fv !== undefined && Math.abs(fv - v) > 0;
      const tip = diff ? `Opening: ${fmtBudgetFull(v)} → Final: ${fmtBudgetFull(fv)}` : fmtBudgetFull(v);
      return `<span title="${esc(tip)}">${fmtBudget(v)}${diff ? "*" : ""}</span>`;
    };

    const cols = [
      { key: "season", label: "Season", align: "center", render: r => `<a href="#/teams/${esc(fid)}/${r.season}"><strong>S${r.season}</strong></a>` },
      { key: "wl", label: "W-L", align: "center" },
      { key: "pct", label: "W-L%", render: r => r.pct !== null ? fmtRate(r.pct, 3) : "—" },
      { key: "finish", label: "Finish / Playoffs", align: "left" },
      { key: "total_budget", label: "Total", render: r => `<span title="${esc(fmtBudgetFull(r.total_budget))}">${fmtBudget(r.total_budget)}</span>` },
      ...BUDGET_CATS.map(([k, lbl, fk]) => ({ key: k, label: lbl, render: r => catCell(r, k, fk) })),
    ];

    return `
      <div style="margin-top:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h2 class="section-title" style="margin-bottom:4px;">Budget &amp; Payroll History</h2>
          <a class="ratings-csv-link" href="data/budgets/budgets_flat.csv" download="budgets_flat.csv">Download CSV</a>
        </div>
        ${buildSortableTable(`tbl-budget-${fid}`, cols, rows)}
      </div>
    `;
  }

  function renderTeamSeasonBudgetStrip(fid, seasonNum) {
    const bd = STATE.budgetsData;
    const s = Number(seasonNum);
    const row = getBudgetRow(fid, s);
    if (!bd || !row) return "";
    const seasonAll = Object.values(bd.bySeason[s] || {});
    const totalTeams = seasonAll.length;

    const getRankStr = (key) => {
      if (totalTeams < 2 || row[key] === null || row[key] === undefined) return "";
      const vals = seasonAll.map(x => x[key]).filter(v => v !== null && v !== undefined).sort((a, b) => b - a);
      const rk = vals.indexOf(row[key]) + 1;
      return rk > 0 ? `#${rk} of ${vals.length}` : "";
    };

    const chips = [
      `<div class="budget-chip budget-total" title="${esc(fmtBudgetFull(row.total_budget))}"><div class="bk">Total Budget</div><div class="bv">${fmtBudget(row.total_budget)}</div>${getRankStr("total_budget") ? `<div class="br">${getRankStr("total_budget")}</div>` : ""}</div>`,
      ...BUDGET_CATS.map(([k, lbl, fk]) => {
        const v = row[k], fv = row[fk];
        const diff = fv !== null && fv !== undefined && Math.abs(fv - v) > 0;
        const tip = diff ? `Opening: ${fmtBudgetFull(v)} → Final: ${fmtBudgetFull(fv)}` : fmtBudgetFull(v);
        const rk = getRankStr(k);
        return `<div class="budget-chip" title="${esc(tip)}"><div class="bk">${esc(lbl)}</div><div class="bv">${fmtBudget(v)}${diff ? "*" : ""}</div>${rk ? `<div class="br">${rk}</div>` : ""}</div>`;
      }),
    ].join("");

    return `
      <div class="budget-strip">
        <div class="budget-strip-head">
          <span>Season ${s} Team Budget &amp; League Rank</span>
          <a href="data/budgets/budgets_flat.csv" download="budgets_flat.csv" style="font-size:11px;font-weight:700;color:#701118;">Download CSV</a>
        </div>
        <div class="budget-grid">${chips}</div>
      </div>
    `;
  }

  /* ---------------- Router ---------------- */
  function setActiveNav(key) {
    document.querySelectorAll("#main-nav a[data-nav]").forEach(a => {
      a.classList.toggle("active", a.getAttribute("data-nav") === key);
    });
  }


  function renderPlayerPhase1PbpSection(bsPlMap, pid, pname) {
    if (!bsPlMap || typeof bsPlMap !== "object") return "";
    const seasons = Object.keys(bsPlMap).map(Number).filter(n => !isNaN(n)).sort((a, b) => b - a);
    const blocks = [];
    const lookup = (map) => {
      if (!map || typeof map !== "object") return null;
      if (pid && map[String(pid)]) return map[String(pid)];
      const tSlug = slugify(pname || "");
      return Object.values(map).find(x => x && (x.slug === tSlug || slugify(x.name || "") === tSlug)) || null;
    };
    seasons.forEach(s => {
      const sd = bsPlMap[String(s)];
      if (!sd) return;
      const b = lookup(sd.batting);
      const p = lookup(sd.pitching);
      const f = lookup(sd.fielding);
      if (!b && !p && !f) return;
      const cards = [];
      if (b && (hasVal(b.pli) || hasVal(b.wpa_li) || hasVal(b.sb_pct) || b.baserunning)) {
        const br = b.baserunning || {};
        const kvs = [];
        if (hasVal(b.pli)) kvs.push(["pLI", fmtDec(b.pli, 2)]);
        if (hasVal(b.wpa_li)) kvs.push(["WPA/LI", bsFmtSigned(b.wpa_li, 2)]);
        if (hasVal(b.wpa)) kvs.push(["WPA", bsFmtSigned(b.wpa, 2)]);
        if (hasVal(b.re24)) kvs.push(["RE24", bsFmtSigned(b.re24, 2)]);
        if (hasVal(b.sb_pct)) kvs.push(["SB%", `${fmtDec(b.sb_pct, 1)}%`]);
        if (hasVal(br.ebt)) kvs.push(["Extra Bases Taken", fmtInt(br.ebt)]);
        if (hasVal(br.picked_off)) kvs.push(["Picked Off", fmtInt(br.picked_off)]);
        if (kvs.length) {
          cards.push(`<div class="pbp-phase1-box"><h4>Batting &amp; Baserunning (S${s})</h4>${kvs.map(([k, v]) => `<div class="pbp-kv-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join("")}</div>`);
        }
      }
      if (p && (hasVal(p.pli) || hasVal(p.gmli) || hasVal(p.wpa_li) || hasVal(p.wp) || hasVal(p.balk) || p.tto)) {
        const kvs = [];
        if (hasVal(p.pli)) kvs.push(["pLI", fmtDec(p.pli, 2)]);
        if (hasVal(p.gmli)) kvs.push(["gmLI", fmtDec(p.gmli, 2)]);
        if (hasVal(p.wpa_li)) kvs.push(["WPA/LI", bsFmtSigned(p.wpa_li, 2)]);
        if (hasVal(p.wpa)) kvs.push(["WPA", bsFmtSigned(p.wpa, 2)]);
        if (hasVal(p.re24)) kvs.push(["RE24", bsFmtSigned(p.re24, 2)]);
        if (hasVal(p.wp)) kvs.push(["Wild Pitches", fmtInt(p.wp)]);
        if (hasVal(p.balk)) kvs.push(["Balks", fmtInt(p.balk)]);
        let ttoMini = "";
        if (p.tto && typeof p.tto === "object") {
          const tKeys = ["1", "2", "3+"].filter(k => p.tto[k] && (p.tto[k].ab || 0) > 0);
          if (tKeys.length) {
            ttoMini = `<table class="stats" style="margin-top:6px;font-size:10.5px;"><thead><tr><th class="center">TTO</th><th>AB</th><th>OPS</th></tr></thead><tbody>${tKeys.map(k => `<tr><td class="center">${k === "3+" ? "3+" : k}</td><td>${fmtInt(p.tto[k].ab)}</td><td><strong>${hasVal(p.tto[k].ops) ? fmtRate(p.tto[k].ops, 3) : "—"}</strong></td></tr>`).join("")}</tbody></table>`;
          }
        }
        cards.push(`<div class="pbp-phase1-box"><h4>Pitching Leverage &amp; TTO (S${s})</h4>${kvs.map(([k, v]) => `<div class="pbp-kv-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join("")}${ttoMini}</div>`);
      }
      if (f && (hasVal(f.of_assists) || hasVal(f.oaa_est) || hasVal(f.raa_est) || f.catcher)) {
        const kvs = [];
        if (hasVal(f.oaa_est)) kvs.push(["OAA (est)", bsFmtSigned(f.oaa_est, 0)]);
        if (hasVal(f.raa_est)) kvs.push(["RAA (est)", bsFmtSigned(f.raa_est, 2)]);
        if (hasVal(f.of_assists) && Number(f.of_assists) > 0) kvs.push(["OF Assists", fmtInt(f.of_assists)]);
        const c = f.catcher;
        let cExtra = "";
        if (c && typeof c === "object") {
          const cAny = (c.wp || 0) + (c.pb || 0) + ((c.cs_by_base && c.cs_by_base["2B"]) ? ((c.cs_by_base["2B"].sb || 0) + (c.cs_by_base["2B"].cs || 0)) : 0) + ((c.cs_by_base && c.cs_by_base["3B"]) ? ((c.cs_by_base["3B"].sb || 0) + (c.cs_by_base["3B"].cs || 0)) : 0);
          if (cAny > 0) {
            kvs.push(["Catcher WP / PB", `${fmtInt(c.wp || 0)} / ${fmtInt(c.pb || 0)}`]);
            if (c.cs_by_base) {
              cExtra = `<table class="stats" style="margin-top:6px;font-size:10.5px;"><thead><tr><th class="center">Base</th><th>SB</th><th>CS</th><th>CS%</th></tr></thead><tbody>${["2B", "3B", "HP"].map(bk => {
                const o = c.cs_by_base[bk] || {};
                return `<tr><td class="center">${bk}</td><td>${fmtInt(o.sb || 0)}</td><td>${fmtInt(o.cs || 0)}</td><td>${hasVal(o.pct) ? `${fmtDec(o.pct, 1)}%` : "—"}</td></tr>`;
              }).join("")}</tbody></table>`;
            }
          }
        }
        if (kvs.length || cExtra) {
          cards.push(`<div class="pbp-phase1-box"><h4>Fielding &amp; Catching (S${s})</h4>${kvs.map(([k, v]) => `<div class="pbp-kv-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join("")}${cExtra}</div>`);
        }
      }
      if (cards.length) {
        blocks.push(`<div class="pbp-phase1-grid">${cards.join("")}</div>`);
      }
    });
    if (!blocks.length) return "";
    return `<div class="pbp-phase1-wrap"><h2 class="section-title">Advanced Play-by-Play Metrics (S68+)</h2>${blocks.join("")}</div>`;
  }

  const PROSPECT_TOOL_META = {
    DU: ["DU", "Durability — determines recovery cycle length between appearances/starts"],
    MK: ["MK", "Makeup (development & consistency)"],
    HE: ["HE", "Health / injury risk"],
    PA: ["PA", "Patience / Discipline"],
    TP: ["TP", "Team Player / Chemistry"],
    PW: ["PW", "Power (batting)"],
    CN: ["CN", "Contact (batting)"],
    BE: ["BE", "Batting Eye (plate discipline / walks)"],
    bat_RH: ["bRH", "Batting vs. Right-Handed Pitching"],
    bat_LH: ["bLH", "Batting vs. Left-Handed Pitching"],
    SP: ["SP", "Speed"],
    BR: ["BR", "Baserunning"],
    RA: ["RA", "Fielding Range"],
    GL: ["GL", "Glove / Hands (error avoidance)"],
    AS: ["AS", "Arm Strength"],
    AA: ["AA", "Arm Accuracy"],
    PC: ["PC", "Pitch Calling / Catcher defense"],
    VE: ["VE", "Velocity (pitching)"],
    CT: ["CT", "Control (pitching)"],
    ST: ["ST", "Stamina — determines how long a pitcher can pitch in a single game"],
    P1: ["P1", "Primary pitch rating"],
    P2: ["P2", "Secondary pitch rating"],
    P3: ["P3", "Third pitch rating"],
    pit_RH: ["pRH", "Pitching vs. Right-Handed Batters"],
    pit_LH: ["pLH", "Pitching vs. Left-Handed Batters"],
    GB: ["GB", "Groundball tendency (pitching)"],
    PP: ["PP", "Push Pull Tendency"],
  };

  const DEFAULT_H_TOOL_KEYS = ["DU", "MK", "HE", "PA", "TP", "PW", "CN", "BE", "bat_RH", "bat_LH", "SP", "BR", "RA", "GL", "AS", "AA", "PC"];
  const DEFAULT_P_TOOL_KEYS = ["DU", "MK", "HE", "PA", "TP", "VE", "CT", "ST", "P1", "P2", "P3", "pit_RH", "pit_LH", "GB", "PP"];
  const LEGACY_H_TOOL_SPEC = [
    [0, "PW", "PW"], [1, "CN", "CN"], [2, "BE", "BE"], [3, "bat_RH", "bRH"],
    [4, "SP", "SP"], [5, "RA", "RA"], [6, "GL", "GL"], [8, "MK", "MK"], [9, "HE", "HE"],
  ];
  const LEGACY_P_TOOL_SPEC = [
    [0, "pit_RH", "pRH"], [1, "pit_LH", "pLH"], [2, "CT", "CT"], [3, "P1", "P1"],
    [4, "P2", "P2"], [5, "P3", "P3"], [6, "ST", "ST"], [7, "DU", "DU"],
    [8, "VE", "VE"], [9, "GB", "GB"], [10, "MK", "MK"], [11, "HE", "HE"],
  ];

  function getProspectToolSpec(pIdx, isP) {
    const keys = pIdx && (isP ? pIdx.p_tool_keys : pIdx.h_tool_keys);
    if (Array.isArray(keys) && keys.length > 0) {
      return keys.map((k, idx) => {
        const meta = PROSPECT_TOOL_META[k] || [k, k];
        return { idx, key: k, label: meta[0], tip: meta[1] };
      });
    }
    const legacy = isP ? LEGACY_P_TOOL_SPEC : LEGACY_H_TOOL_SPEC;
    return legacy.map(([idx, key, label]) => {
      const meta = PROSPECT_TOOL_META[key] || [label, key];
      return { idx, key, label: meta[0], tip: meta[1] };
    });
  }

  function cleanPosLabel(raw) {
    if (raw === null || raw === undefined) return "";
    if (Array.isArray(raw)) {
      const parts = raw.map(x => String(x || "").replace(/['"\[\]]/g, "").trim()).filter(Boolean);
      return parts.join("/");
    }
    let s = String(raw).trim();
    if (!s) return "";
    if (s.startsWith("[") || s.includes("'")) {
      const inner = s.replace(/^\[+|\]+$/g, "");
      const parts = inner.split(",").map(x => x.replace(/['"\[\]\s]+/g, "").trim()).filter(Boolean);
      if (parts.length) return parts.join("/");
    }
    return s.replace(/^\[+|\]+$/g, "").replace(/['"]/g, "").trim();
  }

  function hasRealAge(age) {
    if (age === null || age === undefined || age === "") return false;
    const n = Number(age);
    return Number.isFinite(n) && n > 0;
  }

  function fmtProspectAge(r) {
    if (!r || !hasRealAge(r.age)) return `<span title="Age unavailable">&mdash;</span>`;
    const n = Number(r.age);
    return r.ae ? `<span class="age-est" title="Estimated age from snapshot history">${n}</span>` : String(n);
  }

  function getIntlBudgetInfo() {
    const manual = STATE.prospectFilters && STATE.prospectFilters.intlBudget;
    if (manual !== null && manual !== undefined && manual !== "" && !isNaN(Number(manual))) {
      return { budgetM: Math.max(0, Math.min(30, Number(manual))), season: null, source: "manual" };
    }
    const bd = STATE.budgetsData;
    if (bd && bd.byFid && bd.byFid["4778"]) {
      const fMap = bd.byFid["4778"];
      const seasons = Object.keys(fMap).map(Number).filter(n => !isNaN(n)).sort((a, b) => b - a);
      for (const s of seasons) {
        const row = fMap[s];
        const rawF = row && row.international_scouting_final;
        const rawO = row && row.international_scouting;
        const v = (rawF !== null && rawF !== undefined && rawF !== "") ? rawF : rawO;
        const n = parseBudgetNum(v);
        if (n !== null && n >= 0) {
          const budgetM = n > 1000 ? Math.round((n / 1e6) * 10) / 10 : n;
          return { budgetM, season: s, source: "budget" };
        }
      }
    }
    return { budgetM: 12, season: null, source: "fallback" }; // fallback $12M only when KC INTL budget unavailable
  }

  function getIntlBudgetFromState() {
    return getIntlBudgetInfo().budgetM;
  }

  function computeIfaScoutingBand(intlBudgetM, isP) {
    const b = Math.max(0, Math.min(25, Number(intlBudgetM) || 0));
    // Calibrated heuristic: HBD does not publish exact scouting-variance coefficients.
    // Higher INTL budget tightens uncertainty; lower budget widens it.
    const pm = isP
      ? Math.round(Math.max(6, Math.min(28, 24 - b * 1.25)))
      : Math.round(Math.max(5, Math.min(26, 22 - b * 1.15)));
    const note = `Est. uncertainty at $${b.toFixed(b % 1 ? 1 : 0)}M INTL budget`;
    return { pm, budgetM: b, label: `±${pm}`, note };
  }

  function computeIfaBidGuidance(r, intlBudgetM, isP) {
    const band = computeIfaScoutingBand(intlBudgetM, isP);
    const metric = Number(isP ? (r.era_plus || 0) : (r.ops_plus || 0));
    const adjMetric = Math.max(60, metric - band.pm * 0.45);
    const ageNum = hasRealAge(r.age) ? Number(r.age) : 18;
    const ageFactor = ageNum <= 17 ? 1.25 : (ageNum <= 19 ? 1.15 : (ageNum <= 21 ? 1.0 : 0.85));
    const aboveRepl = Math.max(0, adjMetric - 85);
    const rawMax = Math.pow(aboveRepl, 1.35) * 14500 * ageFactor;
    const maxBid = Math.max(0, Math.round(rawMax / 25000) * 25000);
    const ask = Number(r.fa_demand || 0);
    let verdict = "Watch";
    let cls = "ifa-verdict-value";
    if (ask > 0) {
      if (maxBid >= ask * 1.35) { verdict = "Strong Bid"; cls = "ifa-verdict-strong"; }
      else if (maxBid >= ask * 0.90) { verdict = "Value Bid"; cls = "ifa-verdict-value"; }
      else { verdict = "Pass"; cls = "ifa-verdict-pass"; }
    }
    const tip = `Risk-adjusted est. ${isP ? "ERA+" : "OPS+"}: ${Math.round(adjMetric)} (after ${band.label} uncertainty discount), age factor ${ageFactor.toFixed(2)}×. ${band.note}`;
    return { maxBid, ask, verdict, cls, band, tip };
  }

    function renderProspectRowCells(r, isP, showTeam, showDemand, toolSpec, ifaOpts) {
    const t = r.t || [];
    const spec = Array.isArray(toolSpec) && toolSpec.length ? toolSpec : getProspectToolSpec(null, isP);
    const predOv = `${r.pred_ov}${r.pm > 0 ? ` <span class="pm-band">&plusmn;${r.pm}</span>` : ""}`;
    const projStr = r.proj_ov !== null && r.proj_ov !== undefined ? String(r.proj_ov) : "—";
    const ageHtml = fmtProspectAge(r);
    const posStr = cleanPosLabel(r.pos) || "—";
    const discCls = r.disc >= 15 ? "disc-strong" : (r.disc > 0 ? "disc-pos" : (r.disc < 0 ? "disc-neg" : ""));
    const discStr = r.disc > 0 ? `+${r.disc}` : String(r.disc);
    const teamAbbr = r.fid ? getCanonicalAbbr(r.fid, r.fid) : (r.prev_team || (r.prev_fid ? getCanonicalAbbr(r.prev_fid, r.prev_fid) : ""));
    let teamInner = "—";
    if (r.fid) {
      teamInner = `<a href="#/teams/${esc(r.fid)}" title="${esc(getCanonicalTeamName(r.fid, teamAbbr))}">${esc(teamAbbr)}</a>`;
    } else if (r.is_fa) {
      teamInner = teamAbbr ? `<span style="color:#666;" title="Previous team">${esc(teamAbbr)}</span>` : "FA";
    }
    const teamCell = showTeam ? `<td class="center">${teamInner}</td>` : "";
    const demandCell = showDemand ? `<td class="right">${esc(fmtFaDemand(r.fa_demand))}</td>` : "";
    const badges = [];
    if (r.is_tc) badges.push(`<span class="status-badge badge-tc" title="Active Tryout Camp player">TC</span>`);
    else if (r.ever_tc) badges.push(`<span class="status-badge badge-ever-tc" title="Signed from Tryout Camp">Ever TC</span>`);
    if (r.is_ifa) {
      if (r.ifa_status === "pool" || r.level === "IFA_POOL") {
        badges.push(`<span class="status-badge badge-ifa-pool" title="Unsigned International Free Agent pool prospect">IFA Pool</span>`);
      } else {
        const sLbl = r.ifa_signed_season ? ` S${r.ifa_signed_season}` : "";
        badges.push(`<span class="status-badge badge-ifa" title="Signed International Free Agent${sLbl}">IFA${esc(sLbl)}</span>`);
      }
    }
    if (r.is_ditr) {
      const ds = Array.isArray(r.ditr_s) && r.ditr_s.length ? r.ditr_s.map(s => `S${s}`).join(", ") : "";
      badges.push(`<span class="status-badge badge-ditr" title="Diamond in the Rough${ds ? ` (${ds})` : ""} — excluded from projection training">DITR${ds ? ` ${esc(ds)}` : ""}</span>`);
    }
    const toolCells = spec.map(sp => {
      const v = t[sp.idx];
      return `<td>${v !== null && v !== undefined && v !== "" ? esc(v) : "—"}</td>`;
    }).join("");
    const estCell = isP
      ? `<td><strong>${r.era_plus}</strong> <span class="pm-band">(${fmtDec(r.era, 2)})</span></td>`
      : `<td><strong>${r.ops_plus}</strong> <span class="pm-band">(${fmtRate(r.ops, 3)})</span></td>`;
    let ifaExtraCells = "";
    if (ifaOpts && ifaOpts.showIfaCols) {
      const g = computeIfaBidGuidance(r, ifaOpts.intlBudgetM, isP);
      const baseMetric = Number(isP ? (r.era_plus || 0) : (r.ops_plus || 0));
      const lo = Math.max(40, baseMetric - g.band.pm);
      const hi = baseMetric + g.band.pm;
      ifaExtraCells = `<td class="center" title="${esc(g.band.note)}"><span class="pm-band">${lo}–${hi} (${g.band.label})</span></td><td class="right" title="${esc(g.tip)}"><strong>${g.maxBid > 0 ? esc(fmtFaDemand(g.maxBid)) : "$0"}</strong> <span class="ifa-verdict-pill ${g.cls}">${esc(g.verdict)}</span></td>`;
    }
    return `<td class="left"><a href="#/players/${esc(r.slug)}"><strong>${esc(r.name)}</strong></a>${badges.join("")}</td>${teamCell}<td class="center">${levelBadgeHtml(r.level)}</td><td class="center">${esc(posStr)}</td><td class="center">${ageHtml}</td><td>${r.cur_ov}</td><td><strong>${predOv}</strong></td><td>${projStr}</td>${demandCell}${toolCells}${estCell}${ifaExtraCells}<td class="${discCls}">${discStr}</td>`;
  }

  function renderTeamMilbSection(fid, pIdx) {
    if (!pIdx || !Array.isArray(pIdx.rows)) {
      return `<div class="empty-note">Prospects &amp; Minor League ratings index is unavailable.</div>`;
    }
    const fStr = String(fid);
    const lv = STATE.teamMilbLevel || "ALL";
    const role = STATE.teamMilbRole || "B";
    const isP = role === "P" || role === "SP" || role === "RP";
    const toolSpec = getProspectToolSpec(pIdx, isP);
    const rows = pIdx.rows.filter(r => {
      if (String(r.fid) !== fStr) return false;
      if (r.level === "ML") return false;
      if (lv !== "ALL" && r.level !== lv) return false;
      if (role === "B" && r.role !== "B") return false;
      if (role === "P" && r.role !== "P") return false;
      const pClean = cleanPosLabel(r.pos);
      if (role === "SP" && !(r.role === "P" && pClean === "SP")) return false;
      if (role === "RP" && !(r.role === "P" && pClean === "RP")) return false;
      return true;
    });
    rows.sort((a, b) => isP ? (b.era_plus - a.era_plus) : (b.ops_plus - a.ops_plus));

    const toolHead = toolSpec.map(sp => `<th title="${esc(sp.tip)}">${esc(sp.label)}</th>`).join("");
    const trs = rows.map(r => `<tr>${renderProspectRowCells(r, isP, false, false, toolSpec)}</tr>`).join("");
    const allLevels = ["ALL", "AAA", "AA", "High A", "Low A", "Rookie"];
    return `
      <h2 class="section-title">Minor League System (${rows.length})</h2>
      <div class="milb-filter-bar">
        <label>Level:
          <select id="milb-level-sel">
            ${allLevels.map(l => `<option value="${esc(l)}"${lv === l ? " selected" : ""}>${esc(l === "ALL" ? "All MiLB" : l)}</option>`).join("")}
          </select>
        </label>
        <div class="pill-nav" style="margin:0;">
          ${[["B", "Hitters"], ["P", "Pitchers"], ["SP", "SP"], ["RP", "RP"]].map(([k, lbl]) =>
            `<button type="button" class="pill-btn${role === k ? " active" : ""}" data-milb-role="${k}">${lbl}</button>`
          ).join("")}
        </div>
        <span style="margin-left:auto;font-size:11px;color:#666;">Sorted by Predicted MLB ${isP ? "ERA+" : "OPS+"} &middot; <a href="#/prospects">League-wide Prospects &rarr;</a></span>
      </div>
      ${rows.length ? `<div class="table-wrap prospects-table-wrap"><table class="stats prospects-table"><thead><tr><th class="left">Player</th><th class="center">Level</th><th class="center">Pos</th><th class="center">Age</th><th>Cur OV</th><th>Pred OV</th><th>Proj OV</th>${toolHead}<th>Est ${isP ? "ERA+" : "OPS+"}</th><th title="OV Discount / Sleeper Score: predicted MLB output minus typical output for this OV">Sleeper</th></tr></thead><tbody>${trs}</tbody></table></div>` : `<div class="empty-note">No players match these filters.</div>`}
    `;
  }

  async function renderProspects() {
    const pIdx = await ensureProspectsLoaded();
    await ensureHistoryLoaded("franchises_history");
    await ensureBudgetsLoaded();
    if (!pIdx || !Array.isArray(pIdx.rows)) {
      return `<h1 class="page-title">Prospects &amp; Trade Targets</h1><div class="empty-note">Could not load <code>data/ratings/prospects_index.json</code>.</div>`;
    }
    const pf = STATE.prospectFilters;
    const isP = pf.role === "P" || pf.role === "SP" || pf.role === "RP";
    const toolSpec = getProspectToolSpec(pIdx, isP);
    const maxAgeNum = pf.maxAge !== "" ? Number(pf.maxAge) : null;

    const filtered = pIdx.rows.filter(r => {
      const isFaLv = r.level === "FA_ML" || r.level === "FA_MILB" || r.level === "FA_TC";
      const isIfaPoolRow = r.level === "IFA_POOL" || r.ifa_status === "pool";
      const isIfaSignedRow = Boolean(r.is_ifa) && !isIfaPoolRow;
      const pClean = cleanPosLabel(r.pos);
      if (pf.level === "MILB" && (r.level === "ML" || isFaLv || isIfaPoolRow)) return false;
      if (pf.level === "FA_ALL" && !isFaLv) return false;
      if (pf.level === "IFA_POOL" && !isIfaPoolRow) return false;
      if (pf.level === "IFA_SIGNED" && !isIfaSignedRow) return false;
      if (pf.level !== "MILB" && pf.level !== "ALL" && pf.level !== "FA_ALL" && pf.level !== "IFA_POOL" && pf.level !== "IFA_SIGNED" && r.level !== pf.level) return false;
      if (pf.role === "B" && r.role !== "B") return false;
      if (pf.role === "P" && r.role !== "P") return false;
      if (pf.role === "SP" && !(r.role === "P" && pClean === "SP")) return false;
      if (pf.role === "RP" && !(r.role === "P" && pClean === "RP")) return false;
      if (pf.excludeKC && String(r.fid) === "4778" && !isIfaPoolRow) return false;
      if (pf.fid !== "ALL" && String(r.fid) !== String(pf.fid)) return false;
      if (pf.pos !== "ALL" && pClean !== pf.pos) return false;
      if (maxAgeNum && !isNaN(maxAgeNum) && (!hasRealAge(r.age) || Number(r.age) > maxAgeNum)) return false;
      if (pf.flagFilter === "DITR" && !r.is_ditr) return false;
      if (pf.flagFilter === "TC" && !r.is_tc) return false;
      if (pf.flagFilter === "EVER_TC" && !r.ever_tc) return false;
      if (pf.flagFilter === "FA" && !r.is_fa) return false;
      if (pf.flagFilter === "IFA" && !r.is_ifa) return false;
      if (pf.flagFilter === "IFA_POOL" && !isIfaPoolRow) return false;
      return true;
    });

    const sortKey = pf.sortKey || (isP ? "era_plus" : "ops_plus");
    const dir = pf.sortDir || -1;
    const getSortVal = (r, k) => {
      if (k === "name") return r.name || "";
      if (k === "age") return hasRealAge(r.age) ? Number(r.age) : null;
      if (k === "cur_ov") return r.cur_ov;
      if (k === "pred_ov") return r.pred_ov;
      if (k === "proj_ov") return r.proj_ov === null ? -1 : r.proj_ov;
      if (k === "fa_demand") return r.fa_demand === null || r.fa_demand === undefined ? -1 : Number(r.fa_demand);
      if (k === "ops_plus") return r.ops_plus || 0;
      if (k === "era_plus") return r.era_plus || 0;
      if (k === "disc") return r.disc || 0;
      if (k.startsWith("t")) return (r.t || [])[Number(k.slice(1))] || 0;
      return 0;
    };
    filtered.sort((a, b) => {
      const va = getSortVal(a, sortKey), vb = getSortVal(b, sortKey);
      if (sortKey === "age") {
        const aMissing = va === null, bMissing = vb === null;
        if (aMissing && bMissing) return 0;
        if (aMissing) return 1;
        if (bMissing) return -1;
        return dir * (va - vb);
      }
      if (typeof va === "string") return dir * va.localeCompare(vb);
      return dir * (va - vb);
    });

    const pageSize = 75;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const page = Math.max(0, Math.min(totalPages - 1, pf.page || 0));
    pf.page = page;
    const pageRows = filtered.slice(page * pageSize, (page + 1) * pageSize);

    const isIfaPoolView = pf.level === "IFA_POOL" || pf.flagFilter === "IFA_POOL";
    const intlInfo = getIntlBudgetInfo();
    const intlBudgetM = intlInfo.budgetM;
    const ifaBand = computeIfaScoutingBand(intlBudgetM, isP);
    const ifaOpts = { showIfaCols: isIfaPoolView, intlBudgetM };
    const isFaView = isIfaPoolView || pf.level === "FA_ALL" || pf.level === "FA_ML" || pf.level === "FA_MILB" || pf.level === "FA_TC" || pf.flagFilter === "FA" || pf.flagFilter === "TC";
    const showDemand = isFaView || pageRows.some(r => r.fa_demand !== null && r.fa_demand !== undefined && Number(r.fa_demand) > 0);

    const teamsSet = new Set();
    const posSet = new Set();
    pIdx.rows.forEach(r => {
      if (r.fid) teamsSet.add(String(r.fid));
      const pClean = cleanPosLabel(r.pos);
      if (pClean && ((isP && r.role === "P") || (!isP && r.role === "B"))) posSet.add(pClean);
    });
    const teamOpts = Array.from(teamsSet).sort((a, b) => getCanonicalTeamName(a, a).localeCompare(getCanonicalTeamName(b, b)));
    const posOpts = Array.from(posSet).sort();

    const sTh = (k, lbl, tip, cls) => {
      const arrow = sortKey === k ? (dir < 0 ? " &darr;" : " &uarr;") : "";
      return `<th class="sortable-th${cls ? " " + cls : ""}" data-prospect-sort="${k}"${tip ? ` title="${esc(tip)}"` : ""}>${esc(lbl)}${arrow}</th>`;
    };
    const toolHead = toolSpec.map(sp => sTh(`t${sp.idx}`, sp.label, sp.tip)).join("");
    const askHead = showDemand ? sTh("fa_demand", "Ask", isIfaPoolView ? "IFA signing ask / demand" : "Free Agent asking salary", "right") : "";
    const ifaHeads = isIfaPoolView
      ? `<th class="center" title="${esc(ifaBand.note)}">Range (${esc(ifaBand.label)})</th><th class="right" title="Heuristic max recommended signing bonus &amp; verdict vs. Ask, adjusted for age and INTL scouting budget">Rec. Max Bid</th>`
      : "";
    const totalCols = 9 + (showDemand ? 1 : 0) + (isIfaPoolView ? 2 : 0) + toolSpec.length;

    const trs = pageRows.map(r => `<tr>${renderProspectRowCells(r, isP, true, showDemand, toolSpec, ifaOpts)}</tr>`).join("");
    const levels = [["MILB", "MiLB Only"], ["ALL", "All Levels"], ["IFA_POOL", "IFA Pool"], ["IFA_SIGNED", "Signed IFAs"], ["FA_ALL", "All FAs + TC"], ["FA_ML", "FA - ML"], ["FA_MILB", "FA - MiLB"], ["FA_TC", "Tryout Camp"], ["AAA", "AAA"], ["AA", "AA"], ["High A", "High A"], ["Low A", "Low A"], ["Rookie", "Rookie"], ["ML", "ML"]];
    const ifaBudgetBar = isIfaPoolView
      ? `<div class="ifa-budget-bar">
          <label><strong>INTL Scouting Budget ($M):</strong> <input type="number" id="pr-intl-budget" min="0" max="30" step="0.5" value="${esc(intlBudgetM)}" style="width:62px;" /></label>
          <span>Est. ${isP ? "ERA+" : "OPS+"} uncertainty: <strong>${esc(ifaBand.label)}</strong></span>
        </div>`
      : "";

    return `
      <h1 class="page-title">Prospects &amp; Trade Targets</h1>
      <div class="prospects-filter-bar">
        <label>Level:
          <select id="pr-level">${levels.map(([k, lbl]) => `<option value="${k}"${pf.level === k ? " selected" : ""}>${lbl}</option>`).join("")}</select>
        </label>
        <div class="pill-nav" style="margin:0;">
          ${[["B", "Hitters"], ["P", "Pitchers"], ["SP", "SP"], ["RP", "RP"]].map(([k, lbl]) =>
            `<button type="button" class="pill-btn${pf.role === k ? " active" : ""}" data-prospect-role="${k}">${lbl}</button>`
          ).join("")}
        </div>
        <label>Max Age:
          <input type="number" id="pr-max-age" min="16" max="45" placeholder="Any" value="${esc(pf.maxAge)}" />
        </label>
        <label>Pos:
          <select id="pr-pos"><option value="ALL">All</option>${posOpts.map(p => `<option value="${esc(p)}"${pf.pos === p ? " selected" : ""}>${esc(p)}</option>`).join("")}</select>
        </label>
        <label>Franchise:
          <select id="pr-fid"><option value="ALL">All Teams</option>${teamOpts.map(f => `<option value="${esc(f)}"${String(pf.fid) === f ? " selected" : ""}>${esc(getCanonicalTeamName(f, f))}</option>`).join("")}</select>
        </label>
        <label>Flag:
          <select id="pr-flag">
            ${[["ALL", "All"], ["DITR", "DITR Only"], ["IFA", "All IFAs"], ["IFA_POOL", "IFA Pool"], ["TC", "Tryout Campers"], ["EVER_TC", "Ever TC"], ["FA", "Free Agents"]].map(([k, lbl]) => `<option value="${k}"${pf.flagFilter === k ? " selected" : ""}>${lbl}</option>`).join("")}
          </select>
        </label>
        <label style="font-weight:700;cursor:pointer;">
          <input type="checkbox" id="pr-exclude-kc"${pf.excludeKC ? " checked" : ""} /> Exclude KC
        </label>
      </div>
      ${ifaBudgetBar}
      <div class="prospects-pager">
        <span>Showing <strong>${filtered.length ? page * pageSize + 1 : 0}–${Math.min(filtered.length, (page + 1) * pageSize)}</strong> of <strong>${fmtInt(filtered.length)}</strong></span>
        ${totalPages > 1 ? `<button type="button" class="btn" data-prospect-page="${page - 1}"${page <= 0 ? " disabled" : ""}>&larr; Prev</button><span>Page ${page + 1} / ${totalPages}</span><button type="button" class="btn" data-prospect-page="${page + 1}"${page >= totalPages - 1 ? " disabled" : ""}>Next &rarr;</button>` : ""}
      </div>
      <div class="table-wrap prospects-table-wrap"><table class="stats prospects-table"><thead><tr>${sTh("name", "Player", "", "left")}<th class="center">Team</th><th class="center">Level</th><th class="center">Pos</th>${sTh("age", "Age", "Dotted underline = estimated from snapshot history; — = unavailable", "center")}${sTh("cur_ov", "Cur OV")}${sTh("pred_ov", "Pred OV", "BBRef Predicted OV with ± uncertainty band")}${sTh("proj_ov", "Proj OV", "In-game Projected OV")}${askHead}${toolHead}${sTh(isP ? "era_plus" : "ops_plus", isP ? "Est ERA+" : "Est OPS+", "Predicted MLB output from BBRef Predicted ratings")}${ifaHeads}${sTh("disc", "Sleeper", "OV Discount / Sleeper Score: predicted MLB output minus typical output for this OV")}</tr></thead><tbody>${trs || `<tr><td colspan="${totalCols}" class="center" style="padding:14px;color:#666;">No matching players.</td></tr>`}</tbody></table></div>
    `;
  }

  async function handleRoute() {
    const rawHash = (window.location.hash || "#/").replace(/^#/, "") || "/";
    const qIdx = rawHash.indexOf("?");
    const hash = qIdx >= 0 ? rawHash.slice(0, qIdx) : rawHash;
    const hashQuery = qIdx >= 0 ? new URLSearchParams(rawHash.slice(qIdx + 1)) : new URLSearchParams();
    const parts = hash.split("/").filter(Boolean);
    const routeKey = (parts[0] || "").toLowerCase();
    const content = document.getElementById("content");
    if (!content) return;

    const navSeasonWrap = document.querySelector(".nav-right");
    if (navSeasonWrap) navSeasonWrap.style.display = (["playoffs", "teams", "coaches", "ratings", "prospects", "records", "leaders", "awards", "ballparks", "feats", "boxes"].includes(routeKey) || (routeKey === "seasons" && parts.length === 1)) ? "none" : "";

    let html = "";
    try {
    if (!parts.length) {
      setActiveNav("home");
      html = await renderHome();
    } else if (routeKey === "teams") {
      setActiveNav("teams");
      if (parts.length === 1) html = await renderTeams();
      else if (parts.length === 2) html = await renderFranchise(parts[1]);
      else if (parts.length >= 4 && parts[3].toLowerCase() === "schedule") html = await renderTeamSchedule(parts[1], parts[2]);
      else html = await renderTeamSeason(parts[1], parts[2]);
    } else if (routeKey === "prospects") {
      setActiveNav("prospects");
      html = await renderProspects();
    } else if (routeKey === "players") {
      setActiveNav("players");
      if (parts.length === 1) html = await renderPlayers();
      else html = await renderPlayer(parts[1]);
    } else if (routeKey === "seasons") {
      setActiveNav("seasons");
      if (parts.length === 1) html = await renderSeasons();
      else {
        STATE.activeSeason = Number(parts[1]);
        populateGlobalSeasonSelect();
        html = await renderSeasonDetail(parts[1]);
      }
    } else if (routeKey === "leaders") {
      setActiveNav("records");
      if ((parts[1] || "").toLowerCase() === "franchise" && parts[2]) {
        html = await renderRecords(parts[2]);
      } else if (parts[1] && /^\d+$/.test(parts[1])) {
        STATE.activeSeason = Number(parts[1]);
        STATE.recordsScope = "yearly";
        populateGlobalSeasonSelect();
        html = await renderRecords(undefined);
      } else {
        STATE.recordsScope = "yearly";
        html = await renderRecords(undefined);
      }
    } else if (routeKey === "playoffs") {
      setActiveNav("playoffs");
      html = await renderPlayoffs(parts[1], parts[2]);
    } else if (routeKey === "awards") {
      setActiveNav("awards");
      html = await renderAwards();
    } else if (routeKey === "boxes") {
      setActiveNav("teams");
      const teamParam = hashQuery.get("team") || null;
      const dateParam = hashQuery.get("date") || null;
      if (parts.length === 1) html = await renderBoxScoresIndex(null, teamParam, dateParam);
      else if (parts.length === 2 && /^\d+$/.test(parts[1]) && Number(parts[1]) < 1000) html = await renderBoxScoresIndex(Number(parts[1]), teamParam, dateParam);
      else if (parts.length >= 3) html = await renderBoxScore(parts[2], parts[1]);
      else html = await renderBoxScore(parts[1], null);
    } else if (routeKey === "feats") {
      setActiveNav("records");
      STATE.recordsScope = "feats";
      html = await renderRecords("ALL");
    } else if (routeKey === "records") {
      setActiveNav("records");
      if ((parts[1] || "").toLowerCase() === "franchise" && parts[2]) {
        html = await renderRecords(parts[2]);
      } else {
        html = await renderRecords("ALL");
      }
    } else if (routeKey === "ratings") {
      setActiveNav("ratings");
      html = await renderRatings();
    } else if (routeKey === "coaches") {
      setActiveNav("coaches");
      html = await renderCoaches();
    } else if (routeKey === "ballparks") {
      setActiveNav("ballparks");
      html = await renderBallparks();
    } else {
      setActiveNav("home");
      html = await renderHome();
    }
    } catch (routeErr) {
      html = `<div class="empty-note">Error rendering view: ${esc(routeErr && routeErr.message ? routeErr.message : routeErr)}</div>`;
    }

    content.innerHTML = html;
  }

  /* ---------------- Events ---------------- */
  function bindEvents() {
    window.addEventListener("hashchange", handleRoute);
    ensureBoxscoresIndexLoaded();
    document.addEventListener("change", (e) => {
      if (e.target && e.target.id === "milb-level-sel") {
        STATE.teamMilbLevel = e.target.value || "ALL";
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "aw-season-sel") {
        STATE.awardsSeason = Number(e.target.value) || null;
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "pr-level") {
        STATE.prospectFilters.level = e.target.value || "MILB";
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "pr-max-age") {
        STATE.prospectFilters.maxAge = e.target.value || "";
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "pr-pos") {
        STATE.prospectFilters.pos = e.target.value || "ALL";
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "pr-fid") {
        STATE.prospectFilters.fid = e.target.value || "ALL";
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "pr-flag") {
        STATE.prospectFilters.flagFilter = e.target.value || "ALL";
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "pr-exclude-kc") {
        STATE.prospectFilters.excludeKC = Boolean(e.target.checked);
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "pr-intl-budget") {
        const v = e.target.value;
        STATE.prospectFilters.intlBudget = (v === "" || isNaN(Number(v))) ? null : Math.max(0, Math.min(30, Number(v)));
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }
      if (e.target && e.target.id === "rec-fid-select") {
        const nextFid = String(e.target.value || "ALL");
        STATE.recordsFid = nextFid;
        STATE.recordsExpand = null;
        const targetHash = nextFid === "ALL" ? "#/records" : `#/records/franchise/${encodeURIComponent(nextFid)}`;
        if (window.location.hash !== targetHash) {
          window.location.hash = targetHash;
        } else {
          handleRoute();
        }
      } else if (e.target && e.target.id === "bs-leaders-season-select") {
        STATE.bsLeadersSeason = Number(e.target.value);
        handleRoute();
      } else if (e.target && e.target.id === "rec-qual-toggle") {
        STATE.recordsQual = !!e.target.checked;
        handleRoute();
      } else if (e.target && e.target.id === "bp-season-select") {
        STATE.ballparksSeason = Number(e.target.value);
        handleRoute();
      } else if (e.target && e.target.id === "ratings-fid-select") {
        STATE.ratingsFid = String(e.target.value || "ALL");
        handleRoute();
      } else if (e.target && e.target.id === "ratings-under27") {
        STATE.ratingsUnder27 = !!e.target.checked;
        handleRoute();
      } else if (e.target && e.target.id === "coaches-season-select") {
        STATE.coachesSeason = e.target.value === "ALL" ? "ALL" : Number(e.target.value);
        handleRoute();
      } else if (e.target && e.target.id === "coaches-fid-select") {
        STATE.coachesFid = String(e.target.value || "ALL");
        handleRoute();
      } else if (e.target && e.target.id === "coaches-level-select") {
        STATE.coachesLevel = String(e.target.value || "ALL");
        handleRoute();
      } else if (e.target && e.target.id === "coaches-role-select") {
        STATE.coachesRole = String(e.target.value || "ALL");
        handleRoute();
      }
    });

    document.addEventListener("input", (e) => {
      if (e.target && e.target.id === "ratings-search") {
        STATE.ratingsSearch = e.target.value;
        handleRoute();
      } else if (e.target && e.target.id === "coaches-search") {
        STATE.coachesSearch = e.target.value;
        handleRoute();
      }
    });

    // Global season switcher
    const sel = document.getElementById("global-season-select");
    if (sel) {
      sel.addEventListener("change", () => {
        STATE.activeSeason = Number(sel.value);
        const h = window.location.hash || "#/";
        if (h.startsWith("#/leaders")) window.location.hash = `#/leaders/${STATE.activeSeason}`;
        else if (h === "#/seasons" || h.startsWith("#/seasons/")) window.location.hash = `#/seasons/${STATE.activeSeason}`;
        else if (/^#\/teams\/\d+\/\d+/.test(h)) {
          const fid = h.split("/")[2];
          window.location.hash = `#/teams/${fid}/${STATE.activeSeason}`;
        } else handleRoute();
      });
    }

    // Delegated clicks for tabs, sorting, A-Z filter
    document.addEventListener("click", (e) => {
      const sortTh = e.target.closest("th.sortable");
      if (sortTh) {
        const tid = sortTh.getAttribute("data-table");
        const key = sortTh.getAttribute("data-key");
        const cur = STATE.sortState[tid];
        if (cur && cur.key === key) STATE.sortState[tid] = { key, dir: cur.dir === "asc" ? "desc" : "asc" };
        else STATE.sortState[tid] = { key, dir: (key === "name" || key === "player" || key === "ERA" || key === "WHIP") ? "asc" : "desc" };
        handleRoute();
        return;
      }

      const tTab = e.target.closest("[data-team-tab]");
      if (tTab) {
        STATE.teamTab = tTab.getAttribute("data-team-tab");
        handleRoute();
        return;
      }

      const sTab = e.target.closest("[data-season-tab]");
      if (sTab) {
        STATE.seasonTab = sTab.getAttribute("data-season-tab");
        handleRoute();
        return;
      }

      const lgBtn = e.target.closest("[data-lg-filter]");
      if (lgBtn) {
        STATE.leagueFilter = lgBtn.getAttribute("data-lg-filter");
        handleRoute();
        return;
      }

      const pMode = e.target.closest("[data-player-mode]");
      if (pMode) {
        STATE.playerMode = pMode.getAttribute("data-player-mode");
        handleRoute();
        return;
      }

      const rScope = e.target.closest("[data-rec-scope]");
      if (rScope) {
        STATE.recordsScope = rScope.getAttribute("data-rec-scope");
        handleRoute();
        return;
      }

      const rExp = e.target.closest("[data-rec-expand]");
      if (rExp) {
        const pair = rExp.getAttribute("data-rec-expand").split("|");
        STATE.recordsExpand = { cat: pair[0], key: pair[1] };
        handleRoute();
        return;
      }

      const rBack = e.target.closest("[data-rec-back]");
      if (rBack) {
        STATE.recordsExpand = null;
        handleRoute();
        return;
      }

      const pViewTab = e.target.closest("[data-player-view-tab]");
      if (pViewTab) {
        STATE.playerViewTab = pViewTab.getAttribute("data-player-view-tab") || "stats";
        handleRoute();
        return;
      }

      const tViewTab = e.target.closest("[data-team-view-tab]");
      if (tViewTab) {
        STATE.teamViewTab = tViewTab.getAttribute("data-team-view-tab") || "stats";
        handleRoute();
        return;
      }

      const awTab = e.target.closest("[data-awards-tab]");
      if (awTab) {
        STATE.awardsTab = awTab.getAttribute("data-awards-tab") || "major";
        handleRoute();
        return;
      }
      const awLg = e.target.closest("[data-aw-title-lg]");
      if (awLg) {
        STATE.awardsTitleLg = awLg.getAttribute("data-aw-title-lg") || "MLB";
        handleRoute();
        return;
      }
      const awPlSort = e.target.closest("[data-aw-pl-sort]");
      if (awPlSort) {
        STATE.awardsLeaderSort = awPlSort.getAttribute("data-aw-pl-sort") || "total";
        handleRoute();
        return;
      }
      const awFrSort = e.target.closest("[data-aw-fr-sort]");
      if (awFrSort) {
        STATE.awardsFrSort = awFrSort.getAttribute("data-aw-fr-sort") || "total";
        handleRoute();
        return;
      }
      const awHofSort = e.target.closest("[data-aw-hof-sort]");
      if (awHofSort) {
        STATE.awardsHofSort = awHofSort.getAttribute("data-aw-hof-sort") || "season";
        handleRoute();
        return;
      }
      const milbRole = e.target.closest("[data-milb-role]");
      if (milbRole) {
        STATE.teamMilbRole = milbRole.getAttribute("data-milb-role") || "B";
        handleRoute();
        return;
      }

      const prRole = e.target.closest("[data-prospect-role]");
      if (prRole) {
        const nextRole = prRole.getAttribute("data-prospect-role") || "B";
        const wasP = STATE.prospectFilters.role === "P" || STATE.prospectFilters.role === "SP" || STATE.prospectFilters.role === "RP";
        const nowP = nextRole === "P" || nextRole === "SP" || nextRole === "RP";
        STATE.prospectFilters.role = nextRole;
        if (wasP !== nowP) {
          STATE.prospectFilters.pos = "ALL";
          STATE.prospectFilters.sortKey = nowP ? "era_plus" : "ops_plus";
          STATE.prospectFilters.sortDir = -1;
        }
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }

      const prSort = e.target.closest("[data-prospect-sort]");
      if (prSort) {
        const k = prSort.getAttribute("data-prospect-sort");
        if (STATE.prospectFilters.sortKey === k) {
          STATE.prospectFilters.sortDir = -1 * (STATE.prospectFilters.sortDir || -1);
        } else {
          STATE.prospectFilters.sortKey = k;
          STATE.prospectFilters.sortDir = (k === "name" || k === "age") ? 1 : -1;
        }
        STATE.prospectFilters.page = 0;
        handleRoute();
        return;
      }

      const prPage = e.target.closest("[data-prospect-page]");
      if (prPage && !prPage.disabled) {
        STATE.prospectFilters.page = Math.max(0, Number(prPage.getAttribute("data-prospect-page") || 0));
        handleRoute();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      const rtMode = e.target.closest("[data-ratings-mode]");
      if (rtMode) {
        STATE.ratingsMode = rtMode.getAttribute("data-ratings-mode");
        handleRoute();
        return;
      }

      const rtTab = e.target.closest("[data-ratings-tab]");
      if (rtTab) {
        STATE.ratingsTab = rtTab.getAttribute("data-ratings-tab");
        handleRoute();
        return;
      }

      const rtGrp = e.target.closest("[data-ratings-group]");
      if (rtGrp) {
        STATE.ratingsGroup = rtGrp.getAttribute("data-ratings-group");
        handleRoute();
        return;
      }

      const dhBtn = e.target.closest("[data-dh-filter]");
      if (dhBtn) {
        STATE.dhEraFilter = dhBtn.getAttribute("data-dh-filter");
        handleRoute();
        return;
      }

      const flBtn = e.target.closest("[data-feats-level]");
      if (flBtn) {
        STATE.featsLevel = flBtn.getAttribute("data-feats-level");
        handleRoute();
        return;
      }

      const bsPTab = e.target.closest("[data-bs-player-tab]");
      if (bsPTab) {
        STATE.bsPlayerTab = bsPTab.getAttribute("data-bs-player-tab");
        handleRoute();
        return;
      }

      const azBtn = e.target.closest("[data-az]");
      if (azBtn) {
        STATE.playerAZ = azBtn.getAttribute("data-az");
        handleRoute();
        return;
      }
    });

    // Search
    const searchInput = document.getElementById("search-input");
    const searchResults = document.getElementById("search-results");
    const searchForm = document.getElementById("search-form");

    const runSearch = async (q) => {
      if (!searchResults) return;
      const term = String(q || "").trim().toLowerCase();
      if (term.length < 2) { searchResults.classList.remove("open"); searchResults.innerHTML = ""; return; }
      const matches = [];
      toFranchiseArray(STATE.index && STATE.index.franchises).forEach(f => {
        if (f.name.toLowerCase().includes(term) || f.abbr.toLowerCase().includes(term)) {
          matches.push({ label: `${f.name} (${f.abbr})`, kind: "Team", href: `#/teams/${f.fid}` });
        }
      });
      getLoadedSeasonsDesc().forEach(s => {
        if (`season ${s}`.includes(term) || `s${s}` === term || String(s) === term) {
          matches.push({ label: `Season ${s}`, kind: "Season", href: `#/seasons/${s}` });
        }
      });
      const idx = buildPlayerIndex();
      Object.values(idx).forEach(p => {
        if (matches.length < 18 && p.name.toLowerCase().includes(term)) {
          matches.push({ label: p.name, kind: "Player", href: `#/players/${p.slug}` });
        }
      });
      if (!matches.length) {
        searchResults.innerHTML = `<div class="search-item" style="color:#777;">No matches</div>`;
      } else {
        searchResults.innerHTML = matches.slice(0, 15).map(m =>
          `<div class="search-item" data-href="${esc(m.href)}"><span>${esc(m.label)}</span><span class="kind">${esc(m.kind)}</span></div>`
        ).join("");
      }
      searchResults.classList.add("open");
    };

    if (searchInput) {
      searchInput.addEventListener("input", () => runSearch(searchInput.value));
      searchInput.addEventListener("focus", () => { if (searchInput.value.trim().length >= 2) runSearch(searchInput.value); });
    }
    if (searchResults) {
      searchResults.addEventListener("click", (e) => {
        const item = e.target.closest(".search-item[data-href]");
        if (item) {
          window.location.hash = item.getAttribute("data-href");
          searchResults.classList.remove("open");
          if (searchInput) searchInput.value = "";
        }
      });
    }
    if (searchForm) {
      searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const first = searchResults && searchResults.querySelector(".search-item[data-href]");
        if (first) {
          window.location.hash = first.getAttribute("data-href");
          searchResults.classList.remove("open");
          if (searchInput) searchInput.value = "";
        }
      });
    }
    document.addEventListener("click", (e) => {
      if (searchResults && !e.target.closest(".search-wrap")) searchResults.classList.remove("open");
    });

    // Loader modal
    const modal = document.getElementById("loader-modal");
    const openModal = () => { if (modal) modal.classList.add("open"); };
    const closeModal = () => { if (modal) modal.classList.remove("open"); };
    const openTop = document.getElementById("open-loader-top");
    const openFoot = document.getElementById("open-loader-foot");
    const closeBtn = document.getElementById("close-loader-btn");
    const pickDir = document.getElementById("pick-dir-btn");
    const pickFiles = document.getElementById("pick-files-btn");
    const dirInput = document.getElementById("dir-input");
    const filesInput = document.getElementById("files-input");

    if (openTop) openTop.addEventListener("click", openModal);
    if (openFoot) openFoot.addEventListener("click", openModal);
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (modal) modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
    if (pickDir && dirInput) pickDir.addEventListener("click", () => dirInput.click());
    if (pickFiles && filesInput) pickFiles.addEventListener("click", () => filesInput.click());
    if (dirInput) dirInput.addEventListener("change", (e) => handleLocalFiles(e.target.files));
    if (filesInput) filesInput.addEventListener("change", (e) => handleLocalFiles(e.target.files));
  }

  // Expose minimal API for automated verification
  window.__BREF_APP__ = { STATE, handleRoute, ensureBoxscoresLoaded, ensureBoxscoresIndexLoaded, ensureBoxscoreGamesLoaded, renderBoxScoresIndex, renderBoxScore, renderHome, renderTeams, renderFranchise, renderTeamSeason, renderPlayers, renderPlayer, renderSeasons, renderSeasonDetail, renderLeaders, renderPlayoffs, renderAwards, renderBallparks, renderRecords, renderRatings, renderCoaches, toFranchiseArray, toSeasonArray, normalizeLoadedIndex };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
