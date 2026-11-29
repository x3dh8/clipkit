// Rising streamers: every 30 minutes, look at who's live in the categories you pick, keep a short daily history
// of their viewers and followers, and rank the channels that are growing fastest. Smaller, growing streamers
// have fewer clippers competing for their moments.

export const RISE_EVERY = 30 * 60 * 1000;   // how often to sample
export const RISE_KEEP_DAYS = 14;           // daily history kept per channel
export const RISE_MAX_CH = 500;             // channels tracked at once (least recently seen are dropped)
export const RISE_BANDS = { small: [50, 1000], mid: [500, 10000], any: [50, 30000] };
export const RISE_LANGS = ['en', 'es', 'pt', 'fr', 'de', 'it', 'ja', 'ko', 'ru', 'tr', 'any'];
export const JUST_CHATTING = { id: '509658', name: 'Just Chatting' };
const PAGES_PER_GAME = 5, FOLLOWER_CHECKS = 30, CLIP_TTL = 6 * 3600 * 1000;

const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dayNum = (d) => Date.parse(d + 'T00:00:00Z') / 86400000;
const fmt = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(Math.round(n));

export const emptyRise = () => ({ sampledAt: 0, firstAt: 0, ch: {} });

// Add one sample of live streams (Helix /streams items) to the history. `today` is the local day, YYYY-MM-DD.
// Channels already tracked are updated whatever their size; new ones are only added inside the viewer band.
export function addSample(rise, streams, today, now, band) {
  const [lo, hi] = band;
  for (const s of streams) {
    if (!s || s.type !== 'live' || !s.user_id) continue;
    let c = rise.ch[s.user_id];
    if (!c) {
      if (s.viewer_count < lo || s.viewer_count > hi) continue;
      c = rise.ch[s.user_id] = { id: s.user_id, first: now, d: {} };
    }
    if (c.lastSample === now) continue; // seen twice in one sample (listed in two queries)
    c.login = s.user_login; c.name = s.user_name; c.game = s.game_name; c.lang = s.language;
    c.seen = now; c.lastSample = now; c.viewers = s.viewer_count;
    const d = c.d[today] || (c.d[today] = [0, 0, 0, null]); // [sum of viewers, samples, peak, followers]
    d[0] += s.viewer_count; d[1]++; d[2] = Math.max(d[2], s.viewer_count);
  }
  if (!rise.firstAt) rise.firstAt = now;
  prune(rise, today);
}
export function prune(rise, today) {
  const cut = dayNum(today) - RISE_KEEP_DAYS;
  for (const c of Object.values(rise.ch)) for (const d of Object.keys(c.d)) if (dayNum(d) <= cut) delete c.d[d];
  const all = Object.values(rise.ch);
  for (const c of all) if (!Object.keys(c.d).length) delete rise.ch[c.id];
  const left = Object.values(rise.ch);
  if (left.length > RISE_MAX_CH) for (const c of left.sort((a, b) => a.seen - b.seen).slice(0, left.length - RISE_MAX_CH)) delete rise.ch[c.id];
}

// Score every tracked channel and return the best, with plain-language reasons.
// skip: ids to leave out (streamers you already watch). now: ms. today: local day.
export function rankRising(rise, { skip = new Set(), band = RISE_BANDS.mid, now = Date.now(), today, limit = 30 } = {}) {
  const t = dayNum(today), out = [];
  // after 3+ days of checking the same categories, a channel that only now appears has grown into the size range
  const settled = rise.firstAt && now - rise.firstAt > 3 * 86400000;
  for (const c of Object.values(rise.ch)) {
    if (skip.has(c.id)) continue;
    const days = Object.entries(c.d).map(([d, v]) => ({ d, n: dayNum(d), avg: v[1] ? v[0] / v[1] : 0, samples: v[1], peak: v[2], f: v[3] })).sort((a, b) => a.n - b.n);
    const active = days.filter((x) => x.samples > 0);
    const samples = active.reduce((a, x) => a + x.samples, 0);
    if (!samples) continue; // one check is enough to show early signs; growth needs days
    const recent = active.filter((x) => x.n > t - 3), earlier = active.filter((x) => x.n <= t - 3);
    const avgNow = mean((recent.length ? recent : active).map((x) => x.avg));
    if (avgNow < band[0] * 0.6 || avgNow > band[1] * 1.5) continue;
    const reasons = []; let score = 0, early = true;
    // 1. viewers: last 3 days vs before
    if (recent.length && earlier.length) {
      const g = avgNow / Math.max(1, mean(earlier.map((x) => x.avg))) - 1;
      score += 50 * clamp(g, -0.5, 2); early = false;
      if (g >= 0.1) reasons.push({ top: g >= 0.4, text: `Viewers up ${Math.round(g * 100)}% vs last week` });
      else if (g <= -0.1) reasons.push({ text: `Viewers down ${Math.round(-g * 100)}%` });
    }
    // 2. followers per day
    const fd = days.filter((x) => x.f != null);
    if (fd.length >= 2 && fd[fd.length - 1].n > fd[0].n) {
      const f0 = fd[0].f, f1 = fd[fd.length - 1].f, per = (f1 - f0) / (fd[fd.length - 1].n - fd[0].n), pct = f0 ? per / f0 : 0;
      score += 8 * clamp(pct * 100, -2, 10);
      if (per >= 1 && pct >= 0.002) reasons.push({ top: pct >= 0.01, text: `+${fmt(per)} followers a day (${(pct * 100).toFixed(pct >= 0.1 ? 0 : 1)}%)` });
    }
    // newcomers: weren't big enough to show up before
    if (early && settled && c.first > rise.firstAt + 2 * 86400000 && now - c.first < 3 * 86400000) { score += 15; reasons.push({ text: 'New here: just started showing up at this size' }); }
    // 3. people already clip them and those clips get watched
    if (c.clips && c.clips.n) {
      const ratio = c.clips.views / Math.max(50, avgNow);
      score += 10 * Math.min(3, Math.log10(1 + ratio));
      if (c.clips.views >= 1000) reasons.push({ top: ratio >= 30, text: `Their clips got ${fmt(c.clips.views)} views this week` });
    }
    // early on, before there's history: lots of viewers for the follower count means new people are finding them
    const fLast = fd.length ? fd[fd.length - 1].f : null;
    if (early && fLast) { const vf = avgNow / fLast; score += 20 * Math.min(1, vf * 10); if (vf >= 0.05) reasons.push({ text: `${fmt(avgNow)} viewers with only ${fmt(fLast)} followers` }); }
    const live = c.seen && now - c.seen < 45 * 60 * 1000;
    out.push({ id: c.id, login: c.login, name: c.name, game: c.game, lang: c.lang, avatar: c.avatar || '', live, viewers: live ? c.viewers : null,
      avg: Math.round(avgNow), peak: Math.max(...active.map((x) => x.peak)), followers: fLast, days: active.length, early, score: Math.round(score * 10) / 10,
      clips: c.clips ? { n: c.clips.n, views: c.clips.views, top: c.clips.top || null } : null, reasons });
  }
  return out.sort((a, b) => b.score - a.score || b.avg - a.avg).slice(0, limit);
}

// ---------- the parts that talk to Twitch (w = the Watcher) ----------
// Cloudflare's free plan allows 50 outside requests per run, so one check is split into small steps
// (rise.job keeps the place) that run alongside everything else the auto clipper does each minute.

const OUT = new Error('budget');
const budgeted = (w, B) => (path, opts) => { if (B.left <= 0) throw OUT; B.left--; return w.helix(path, opts); };

export function startRising(w) {
  const cfg = w.cfg, games = (cfg.riseGames && cfg.riseGames.length ? cfg.riseGames : [JUST_CHATTING]).slice(0, 8);
  w.rise.job = { at: w.now(), day: w.localNow().day, games, gi: 0, page: 0, after: null, phase: 'streams', fDone: 0 };
}

// Do as much of the current check as `budget` requests allow. Returns true when the check is finished.
export async function stepRising(w, budget) {
  const rise = w.rise, job = rise.job; if (!job) return true;
  const cfg = w.cfg, band = RISE_BANDS[cfg.riseBand] || RISE_BANDS.mid, B = { left: budget }, helix = budgeted(w, B);
  try {
    while (job.phase === 'streams') {
      const g = job.games[job.gi];
      if (!g) { job.phase = 'cands'; break; }
      const query = { game_id: g.id, type: 'live', first: '100' };
      if (cfg.riseLang && cfg.riseLang !== 'any') query.language = cfg.riseLang;
      if (job.after) query.after = job.after;
      const j = await helix('/streams', { query }), data = j.data || [];
      addSample(rise, data, job.day, job.at, band);
      const cursor = j.pagination && j.pagination.cursor;
      // sorted by viewers, so once they're below the size range the rest are too
      if (!cursor || !data.length || data[data.length - 1].viewer_count < band[0] || job.page + 1 >= PAGES_PER_GAME) { job.gi++; job.page = 0; job.after = null; }
      else { job.page++; job.after = cursor; }
    }
    if (job.phase === 'cands') {
      // the best candidates so far, wherever they're streaming now (they may have switched category)
      const ids = rankRising(rise, { band, now: job.at, today: job.day, limit: 100 }).map((x) => x.id).filter((id) => rise.ch[id] && rise.ch[id].lastSample !== job.at);
      if (ids.length) { const j = await helix('/streams', { query: { user_id: ids, type: 'live', first: '100' } }); addSample(rise, j.data || [], job.day, job.at, band); }
      job.phase = 'followers';
    }
    if (job.phase === 'followers') {
      // follower counts, once a day per channel (bigger channels first)
      const need = Object.values(rise.ch).filter((c) => c.lastSample === job.at && c.d[job.day] && c.d[job.day][3] == null)
        .sort((a, b) => (b.viewers || 0) - (a.viewers || 0)).slice(0, Math.min(B.left, FOLLOWER_CHECKS - job.fDone));
      await Promise.all(need.map(async (c) => {
        try { const j = await helix('/channels/followers', { query: { broadcaster_id: c.id, first: '1' } }); if (typeof j.total === 'number') c.d[job.day][3] = j.total; } catch (e) {}
      }));
      job.fDone += need.length;
      if (!need.length || job.fDone >= FOLLOWER_CHECKS) job.phase = 'done';
    }
  } catch (e) { if (e !== OUT) { await w.st.put('rise', rise); throw e; } }
  if (job.phase === 'done') { rise.sampledAt = job.at; delete rise.job; prune(rise, job.day); }
  await w.st.put('rise', rise);
  return !rise.job;
}

// Fill in avatars and this week's clips for the channels about to be shown (at most `budget` requests).
export async function enrichRising(w, list, budget = 15) {
  const rise = w.rise, now = w.now(), B = { left: budget }, helix = budgeted(w, B);
  let changed = false;
  try {
    const noPic = list.filter((x) => rise.ch[x.id] && !rise.ch[x.id].avatar).map((x) => x.id);
    for (let i = 0; i < noPic.length; i += 100) {
      const j = await helix('/users', { query: { id: noPic.slice(i, i + 100) } }).catch((e) => { if (e === OUT) throw e; return {}; });
      for (const u of j.data || []) if (rise.ch[u.id]) { rise.ch[u.id].avatar = u.profile_image_url; changed = true; }
    }
    const started = new Date(now - 7 * 86400000).toISOString();
    const stale = list.filter((x) => { const c = rise.ch[x.id] && rise.ch[x.id].clips; return rise.ch[x.id] && (!c || now - c.at > CLIP_TTL); }).slice(0, Math.max(0, B.left));
    await Promise.all(stale.map(async (x) => {
      try {
        const j = await helix('/clips', { query: { broadcaster_id: x.id, started_at: started, first: '100' } });
        const cl = j.data || [], top = cl.slice().sort((a, b) => b.view_count - a.view_count)[0];
        rise.ch[x.id].clips = { at: now, n: cl.length, views: cl.reduce((a, c) => a + c.view_count, 0), top: top ? { title: top.title, url: top.url, views: top.view_count } : null };
        changed = true;
      } catch (e) {}
    }));
  } catch (e) { if (e !== OUT) throw e; }
  if (changed) await w.st.put('rise', rise);
}
