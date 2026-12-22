// Core API handlers, ported from api/dashboard.py, review.py, study.py,
// library.py, wrong.py, stats.py, settings.py. Response shapes match the
// Flask version so the existing frontend JS works unchanged.
import { all, first, run, json, abort, toInt, bodyJson, todayStr, addDays, NOW_SQL, USER_ID } from "./util.js";
import { schedule, recordReview, touchSession } from "./srs.js";

const q = (url, name) => url.searchParams.get(name);
const qInt = (url, name, dflt) => {
  const v = url.searchParams.get(name);
  const n = v === null ? NaN : Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : dflt;
};
const likeEscape = (s) => s.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");

// ---------- dashboard: GET /api/overview ----------
const WORD_TEST_MODES = new Set(["en2cn", "cn2en", "spell", "choice", "listen", "dictation"]);
export async function overview(db) {
  const today = todayStr();
  const total = (await first(db, "SELECT COUNT(*) AS c FROM words")).c;
  const prog = await first(db, `
    SELECT COUNT(*) AS studied, SUM(status='mastered') AS mastered,
           SUM(status='learning') AS learning, SUM(status='fuzzy') AS fuzzy,
           SUM(next_review <= ?) AS due
    FROM user_word_progress WHERE user_id = ?`, today, USER_ID);
  const days = Array.from({ length: 30 }, (_, i) => addDays(today, i - 29));
  const rows = {};
  for (const r of await all(db, `
    SELECT day, SUM(words_studied) AS words_studied, SUM(duration_sec) AS duration_sec
    FROM study_sessions WHERE user_id = ? AND day >= ? GROUP BY day ORDER BY day`,
    USER_ID, days[0])) rows[r.day] = r;
  const trend = (list) => list.map((d) => ({ day: d, words: rows[d]?.words_studied || 0 }));
  const duration7 = days.slice(-7).map((d) => ({ day: d, seconds: rows[d]?.duration_sec || 0 }));

  const active = (await all(db, `
    SELECT day FROM study_sessions WHERE user_id = ?
    GROUP BY day HAVING SUM(words_studied) > 0 ORDER BY day`, USER_ID)).map((r) => r.day);
  let streak = 0;
  let cursor = active.length && active[active.length - 1] !== today ? addDays(today, -1) : today;
  const aset = new Set(active);
  while (aset.has(cursor)) { streak++; cursor = addDays(cursor, -1); }

  const goals = await first(db, "SELECT * FROM daily_goals WHERE user_id = ?", USER_ID);
  const studiedToday = new Set((await all(db, `
    SELECT word_id FROM user_word_progress WHERE user_id = ? AND date(last_seen) = ?`,
    USER_ID, today)).map((r) => r.word_id));
  const reviewedBefore = new Set((await all(db, `
    SELECT DISTINCT word_id FROM review_records WHERE user_id = ? AND date(created_at) < ?`,
    USER_ID, today)).map((r) => r.word_id));
  const todayReviews = [...studiedToday].filter((id) => reviewedBefore.has(id)).length;
  const todayTests = (await all(db, `
    SELECT mode FROM test_records WHERE user_id = ? AND date(created_at) = ?`, USER_ID, today))
    .filter((r) => (r.mode || "").split(",").some((p) => WORD_TEST_MODES.has(p.trim()))).length;

  const tests = await first(db, `
    SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c, COALESCE(SUM(total),0) AS t
    FROM test_records WHERE user_id = ? AND total > 0`, USER_ID);
  const accuracy = tests.t ? Math.round(tests.c * 1000 / tests.t) / 10 : 0;

  const recent = [];
  const seen = new Set();
  for (const r of await all(db, `
    SELECT rr.word_id, rr.created_at, rr.grade, w.word, w.meaning
    FROM review_records rr JOIN words w ON w.id = rr.word_id
    WHERE rr.user_id = ? ORDER BY rr.id DESC LIMIT 60`, USER_ID)) {
    if (seen.has(r.word_id)) {
      const item = recent.find((x) => x.word_id === r.word_id);
      if (item) item.times++;
      continue;
    }
    if (recent.length >= 8) continue;
    seen.add(r.word_id);
    recent.push({ word_id: r.word_id, created_at: r.created_at, grade: r.grade,
                  word: r.word, meaning: r.meaning, times: 1 });
  }
  const totalDuration = (await first(db,
    "SELECT COALESCE(SUM(duration_sec),0) AS s FROM study_sessions WHERE user_id = ?",
    USER_ID)).s;

  return json({
    cards: {
      total, studied: prog.studied || 0, mastered: prog.mastered || 0, due: prog.due || 0,
      today_words: studiedToday.size, today_duration: rows[today]?.duration_sec || 0,
      days_total: active.length, streak, total_duration: totalDuration,
    },
    mastery: { mastered: prog.mastered || 0, learning: prog.learning || 0,
               fuzzy: prog.fuzzy || 0, new: total - (prog.studied || 0) },
    trend7: trend(days.slice(-7)), trend30: trend(days), duration7,
    goals: { new_target: goals?.new_target ?? 20, review_target: goals?.review_target ?? 30,
             today_new: studiedToday.size - todayReviews, today_review: todayReviews,
             today_test: todayTests, today_grammar: null },
    tests: { count: tests.n, accuracy },
    recent,
  });
}

// ---------- review ----------
const LEECH_MIN = 3;
async function leechRows(db) {
  return all(db, `
    SELECT rr.word_id, COUNT(*) AS forgot_times, MAX(rr.created_at) AS last_at
    FROM review_records rr WHERE rr.user_id = ? AND rr.grade = 'forgot'
    GROUP BY rr.word_id HAVING COUNT(*) >= ?
    ORDER BY forgot_times DESC, last_at DESC`, USER_ID, LEECH_MIN);
}
export async function reviewLeech(db) {
  const rows = await leechRows(db);
  const ids = rows.map((r) => r.word_id);
  const counts = Object.fromEntries(rows.map((r) => [r.word_id, r.forgot_times]));
  let items = [];
  if (ids.length) {
    const ph = ids.map(() => "?").join(",");
    const detail = await all(db, `
      SELECT w.id AS word_id, w.word, w.ipa, w.pos, w.meaning,
             u.title AS unit_title, t.book_name, t.stage
      FROM words w JOIN units u ON u.id = w.unit_id
      JOIN textbooks t ON t.id = u.textbook_id WHERE w.id IN (${ph})`, ...ids);
    const order = Object.fromEntries(ids.map((id, i) => [id, i]));
    items = detail.sort((a, b) => order[a.word_id] - order[b.word_id])
      .map((r) => ({ ...r, forgot_times: counts[r.word_id] || 0 }));
  }
  return json({ items, total: items.length, min_times: LEECH_MIN });
}

export async function reviewOverview(db) {
  const today = todayStr();
  const p = await first(db, `
    SELECT COUNT(*) AS studied,
           SUM(CASE WHEN status='mastered' THEN 1 ELSE 0 END) AS mastered,
           SUM(CASE WHEN status='learning' THEN 1 ELSE 0 END) AS learning,
           SUM(CASE WHEN status='fuzzy' THEN 1 ELSE 0 END) AS fuzzy,
           SUM(CASE WHEN next_review <= ? THEN 1 ELSE 0 END) AS due,
           MIN(CASE WHEN next_review <= ? THEN next_review END) AS oldest_due
    FROM user_word_progress WHERE user_id = ?`, today, today, USER_ID);
  const total = (await first(db, "SELECT COUNT(*) AS c FROM words")).c;
  const reviewedToday = (await first(db, `
    SELECT COUNT(DISTINCT word_id) AS c FROM review_records
    WHERE user_id = ? AND date(created_at) = ?`, USER_ID, today)).c;
  const buckets = {};
  for (const r of await all(db, `
    SELECT next_review AS day, COUNT(*) AS c FROM user_word_progress
    WHERE user_id = ? AND next_review >= ? AND next_review <= ? GROUP BY next_review`,
    USER_ID, addDays(today, 1), addDays(today, 7))) buckets[r.day] = r.c;
  const upcoming = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today, i + 1);
    return { day: d, count: buckets[d] || 0 };
  });
  return json({
    studied: p.studied || 0, mastered: p.mastered || 0, learning: p.learning || 0,
    fuzzy: p.fuzzy || 0, due: p.due || 0, oldest_due: p.oldest_due,
    new_left: Math.max(0, total - (p.studied || 0)), total,
    reviewed_today: reviewedToday, upcoming,
  });
}

export async function reviewQueue(db, url) {
  const limit = Math.min(50, Math.max(1, qInt(url, "limit", 20)));
  const stage = (q(url, "stage") || "").trim();
  const leechOnly = ["1", "true"].includes(q(url, "leech"));
  const newOnly = ["1", "true"].includes(q(url, "new_only"));
  const includeNew = !["0", "false"].includes(q(url, "include_new") ?? "1") && !leechOnly;
  let cond = "", args = [];
  if (["小学", "初中", "高中"].includes(stage)) { cond += " AND t.stage = ?"; args.push(stage); }

  let forgotCounts = {};
  if (leechOnly) {
    const rows = await leechRows(db);
    if (!rows.length)
      return json({ items: [], due_total: 0, new_count: 0, limit, stage: stage || "全部", leech: true });
    const ids = rows.map((r) => r.word_id);
    forgotCounts = Object.fromEntries(rows.map((r) => [r.word_id, r.forgot_times]));
    cond += ` AND w.id IN (${ids.map(() => "?").join(",")})`;
    args.push(...ids);
  }

  let items = [];
  if (!newOnly) {
    const dueRows = await all(db, `
      SELECT w.id, w.word, w.ipa, w.pos, w.meaning, w.unit_id,
             u.title AS unit_title, t.book_name, t.stage,
             p.status, p.familiarity, p.next_review, p.study_count, 0 AS is_new
      FROM user_word_progress p
      JOIN words w ON w.id = p.word_id JOIN units u ON u.id = w.unit_id
      JOIN textbooks t ON t.id = u.textbook_id
      WHERE p.user_id = ? AND p.next_review <= ?${cond}
      ORDER BY p.next_review ASC, p.familiarity ASC, p.study_count DESC LIMIT ?`,
      USER_ID, todayStr(), ...args, limit);
    items = dueRows.map((r) => ({ ...r, forgot_count: forgotCounts[r.id] || 0 }));
  }
  if (leechOnly) {
    items.sort((a, b) => b.forgot_count - a.forgot_count);
    items = items.slice(0, limit);
    return json({ items, due_total: items.length, new_count: 0, limit,
                  stage: stage || "全部", leech: true });
  }
  const dueTotal = (await first(db, `
    SELECT COUNT(*) AS c FROM user_word_progress p
    JOIN words w ON w.id = p.word_id JOIN units u ON u.id = w.unit_id
    JOIN textbooks t ON t.id = u.textbook_id
    WHERE p.user_id = ? AND p.next_review <= ?${cond}`, USER_ID, todayStr(), ...args)).c;

  let newCount = 0;
  if (includeNew && items.length < limit) {
    const newRows = await all(db, `
      SELECT w.id, w.word, w.ipa, w.pos, w.meaning, w.unit_id,
             u.title AS unit_title, t.book_name, t.stage,
             'new' AS status, 0 AS familiarity, NULL AS next_review,
             0 AS study_count, 1 AS is_new
      FROM words w JOIN units u ON u.id = w.unit_id
      JOIN textbooks t ON t.id = u.textbook_id
      LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
      WHERE p.word_id IS NULL${cond} ORDER BY w.id LIMIT ?`,
      USER_ID, ...args, limit - items.length);
    newCount = newRows.length;
    items.push(...newRows.map((r) => ({ ...r, forgot_count: 0 })));
  }
  return json({ items, due_total: dueTotal, new_count: newCount, limit,
                stage: stage || "全部", leech: false });
}

// ---------- study / favorites / goals / heartbeat ----------
async function requireWord(db, wordId) {
  if (!(await first(db, "SELECT 1 AS x FROM words WHERE id = ?", wordId)))
    abort(404, "单词不存在");
}
export async function postProgress(db, request) {
  const data = await bodyJson(request);
  const wordId = toInt(data.word_id, 0);
  if (wordId <= 0) abort(400, "缺少 word_id");
  if (!["forgot", "fuzzy", "good", "easy"].includes(data.grade))
    abort(400, "grade 需为 forgot / fuzzy / good / easy");
  await requireWord(db, wordId);
  const plan = await recordReview(db, wordId, data.grade, true);
  return json({ ok: true, progress: plan });
}
export async function postProgressMark(db, request) {
  const data = await bodyJson(request);
  const wordId = toInt(data.word_id, 0);
  if (wordId <= 0) abort(400, "缺少 word_id");
  if (!["mastered", "fuzzy", "learning"].includes(data.status))
    abort(400, "status 需为 mastered / fuzzy / learning");
  await requireWord(db, wordId);
  const grade = { mastered: "easy", fuzzy: "fuzzy", learning: "forgot" }[data.status];
  let fam = { mastered: 6, fuzzy: 2, learning: 0 }[data.status];
  const prev = await first(db, `SELECT ease, familiarity, next_review
    FROM user_word_progress WHERE user_id = ? AND word_id = ?`, USER_ID, wordId);
  const ease = prev?.ease || 2.5;
  let nextReview = schedule(grade, 0, ease).next_review;
  if (data.status === "mastered" && prev) {
    fam = Math.max(fam, prev.familiarity || 0);
    if (prev.next_review && prev.next_review > nextReview) nextReview = prev.next_review;
  }
  await run(db, `INSERT INTO user_word_progress
    (user_id, word_id, status, familiarity, ease, study_count, last_seen, next_review)
    VALUES (?,?,?,?,?,0,${NOW_SQL},?)
    ON CONFLICT(user_id, word_id) DO UPDATE SET
      status = excluded.status, familiarity = excluded.familiarity, ease = excluded.ease,
      last_seen = excluded.last_seen, next_review = excluded.next_review,
      updated_at = ${NOW_SQL}`, USER_ID, wordId, data.status, fam, ease, nextReview);
  return json({ ok: true, status: data.status });
}
export async function postFavoriteToggle(db, request) {
  const data = await bodyJson(request);
  const wordId = toInt(data.word_id, 0);
  if (wordId <= 0) abort(400, "缺少 word_id");
  await requireWord(db, wordId);
  const exists = await first(db,
    "SELECT 1 AS x FROM favorites WHERE user_id = ? AND word_id = ?", USER_ID, wordId);
  if (exists) await run(db, "DELETE FROM favorites WHERE user_id = ? AND word_id = ?", USER_ID, wordId);
  else await run(db, "INSERT INTO favorites(user_id, word_id) VALUES (?,?)", USER_ID, wordId);
  return json({ ok: true, favorite: !exists });
}
export async function getFavorites(db) {
  const rows = await all(db, `
    SELECT w.id, w.word, w.ipa, w.pos, w.meaning, w.unit_id,
           u.title AS unit_title, t.book_name, t.stage,
           p.status, p.familiarity, 1 AS favorite
    FROM favorites f JOIN words w ON w.id = f.word_id
    JOIN units u ON u.id = w.unit_id JOIN textbooks t ON t.id = u.textbook_id
    LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = f.user_id
    WHERE f.user_id = ? ORDER BY f.created_at DESC`, USER_ID);
  return json({ items: rows, total: rows.length });
}
export async function postHeartbeat(db, request) {
  const data = await bodyJson(request);
  const dur = toInt(data.duration_sec, 0);
  if (dur < 0 || dur > 3600) abort(400, "duration_sec 非法");
  await touchSession(db, 0, dur);
  return json({ ok: true });
}
export async function goals(db, request) {
  if (request.method === "POST") {
    const data = await bodyJson(request);
    const newT = Math.max(1, Math.min(200, toInt(data.new_target ?? 20, 20)));
    const revT = Math.max(0, Math.min(300, toInt(data.review_target ?? 30, 30)));
    await run(db, `INSERT INTO daily_goals(user_id, new_target, review_target, updated_at)
      VALUES (?,?,?,${NOW_SQL})
      ON CONFLICT(user_id) DO UPDATE SET new_target = excluded.new_target,
        review_target = excluded.review_target, updated_at = excluded.updated_at`,
      USER_ID, newT, revT);
  }
  const row = await first(db, "SELECT * FROM daily_goals WHERE user_id = ?", USER_ID);
  return json(row || { new_target: 20, review_target: 30 });
}

// ---------- library / words / search ----------
const BASE_SELECT = `
SELECT w.id, w.word, w.ipa, w.pos, w.meaning, w.unit_id,
       u.title AS unit_title, t.book_name, t.stage,
       p.status, p.familiarity, f.user_id AS favorite
FROM words w JOIN units u ON u.id = w.unit_id
JOIN textbooks t ON t.id = u.textbook_id
LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
LEFT JOIN favorites f ON f.word_id = w.id AND f.user_id = ?`;
const wordPayload = (r) => ({
  id: r.id, word: r.word, ipa: r.ipa, pos: r.pos, meaning: r.meaning,
  unit_id: r.unit_id, unit_title: r.unit_title, book_name: r.book_name, stage: r.stage,
  status: r.status || "new", favorite: !!r.favorite, familiarity: r.familiarity || 0,
});

export async function getLibrary(db) {
  const rows = await all(db, `
    SELECT t.id, t.stage, t.book_name, t.grade, t.term, t.sort_order,
           (SELECT COUNT(*) FROM units u WHERE u.textbook_id = t.id) AS units,
           (SELECT COUNT(*) FROM words w JOIN units u ON u.id = w.unit_id
             WHERE u.textbook_id = t.id) AS words,
           (SELECT COUNT(*) FROM user_word_progress p
              JOIN words w ON w.id = p.word_id JOIN units u ON u.id = w.unit_id
             WHERE u.textbook_id = t.id AND p.user_id = ? AND p.status = 'mastered') AS mastered
    FROM textbooks t ORDER BY t.sort_order`, USER_ID);
  const stages = {};
  for (const r of rows) (stages[r.stage] ||= []).push(r);
  return json({ stages, total: rows.reduce((s, r) => s + r.words, 0) });
}
export async function getBookUnits(db, bookId) {
  const book = await first(db, "SELECT * FROM textbooks WHERE id = ?", bookId);
  if (!book) abort(404, "Not Found");
  const units = await all(db, `
    SELECT u.id, u.unit_no, u.title,
           (SELECT COUNT(*) FROM words w WHERE w.unit_id = u.id) AS words,
           (SELECT COUNT(*) FROM user_word_progress p JOIN words w ON w.id = p.word_id
             WHERE w.unit_id = u.id AND p.user_id = ? AND p.status = 'mastered') AS mastered
    FROM units u WHERE u.textbook_id = ? ORDER BY u.sort_order`, USER_ID, bookId);
  return json({ book, units });
}
export async function getUnit(db, unitId) {
  const unit = await first(db, `
    SELECT u.*, t.book_name, t.stage FROM units u
    JOIN textbooks t ON t.id = u.textbook_id WHERE u.id = ?`, unitId);
  if (!unit) abort(404, "Not Found");
  const gram = await all(db,
    "SELECT content FROM grammar_points WHERE unit_id = ? ORDER BY sort_order", unitId);
  return json({ unit, grammar: gram.map((g) => g.content) });
}
export async function getWords(db, url) {
  const page = Math.max(1, qInt(url, "page", 1));
  const per = Math.min(200, Math.max(5, qInt(url, "per", 50)));
  const where = [], args = [USER_ID, USER_ID];
  const unitId = qInt(url, "unit_id", 0), bookId = qInt(url, "book_id", 0);
  const stage = q(url, "stage"), status = q(url, "status"), fav = q(url, "favorite");
  const query = (q(url, "q") || "").trim();
  if (unitId) { where.push("w.unit_id = ?"); args.push(unitId); }
  if (bookId) { where.push("u.textbook_id = ?"); args.push(bookId); }
  if (stage) { where.push("t.stage = ?"); args.push(stage); }
  if (query) {
    where.push("(lower(w.word) LIKE ? ESCAPE '\\' OR w.meaning LIKE ? ESCAPE '\\')");
    args.push("%" + likeEscape(query.toLowerCase()) + "%",
              "%" + likeEscape(query) + "%");
  }
  if (status === "new") where.push("p.word_id IS NULL");
  else if (["learning", "mastered", "fuzzy"].includes(status)) {
    where.push("p.status = ?"); args.push(status);
  }
  if (fav === "1") where.push("f.user_id IS NOT NULL");
  const clause = where.length ? " WHERE " + where.join(" AND ") : "";
  const total = (await first(db,
    `SELECT COUNT(*) AS c FROM (${BASE_SELECT}${clause})`, ...args)).c;
  const rows = await all(db,
    `${BASE_SELECT}${clause} ORDER BY w.id LIMIT ? OFFSET ?`,
    ...args, per, (page - 1) * per);
  return json({ items: rows.map(wordPayload), total, page,
                pages: Math.ceil(total / per), per });
}
export async function getWordDetail(db, wordId) {
  const w = await first(db, `
    SELECT w.*, u.title AS unit_title, t.book_name, t.stage, t.id AS book_id
    FROM words w JOIN units u ON u.id = w.unit_id
    JOIN textbooks t ON t.id = u.textbook_id WHERE w.id = ?`, wordId);
  if (!w) abort(404, "Not Found");
  const data = { ...w };
  data.meanings = (await all(db,
    "SELECT cn FROM word_meanings WHERE word_id = ? ORDER BY sort_order", wordId))
    .map((r) => r.cn);
  data.phrases = await all(db,
    "SELECT en, cn FROM phrases WHERE word_id = ? ORDER BY sort_order", wordId);
  data.examples = await all(db,
    "SELECT en, cn, is_ai FROM examples WHERE word_id = ?", wordId);
  // sentence_examples / similar came from grammar parsing + tutor helpers in
  // the Flask version; not ported this round, empty lists keep the UI intact.
  data.sentence_examples = [];
  data.similar = [];
  data.unit_word_count = (await first(db,
    "SELECT COUNT(*) AS c FROM words WHERE unit_id = ?", w.unit_id)).c;
  data.grammar = (await all(db,
    "SELECT content FROM grammar_points WHERE unit_id = ? ORDER BY sort_order", w.unit_id))
    .map((r) => r.content);
  data.progress = await first(db,
    "SELECT * FROM user_word_progress WHERE user_id = ? AND word_id = ?", USER_ID, wordId);
  data.favorite = !!(await first(db,
    "SELECT 1 AS x FROM favorites WHERE user_id = ? AND word_id = ?", USER_ID, wordId));
  const prev = await first(db, `SELECT id FROM words WHERE unit_id = ? AND id < ?
    ORDER BY id DESC LIMIT 1`, w.unit_id, wordId);
  const next = await first(db, `SELECT id FROM words WHERE unit_id = ? AND id > ?
    ORDER BY id ASC LIMIT 1`, w.unit_id, wordId);
  data.prev_id = prev?.id ?? null;
  data.next_id = next?.id ?? null;
  return json(data);
}
export async function getSearch(db, url) {
  const query = (q(url, "q") || "").trim();
  if (!query) return json({ items: [], total: 0 });
  const like = "%" + likeEscape(query.toLowerCase()) + "%";
  const likeCn = "%" + likeEscape(query) + "%";
  const rows = await all(db, BASE_SELECT + `
    WHERE lower(w.word) LIKE ? ESCAPE '\\' OR w.meaning LIKE ? ESCAPE '\\'
    ORDER BY (lower(w.word) = ?) DESC, length(w.word) ASC, w.id ASC LIMIT 30`,
    USER_ID, USER_ID, like, likeCn, query.toLowerCase());
  const total = (await first(db, `SELECT COUNT(*) AS c FROM words w
    WHERE lower(w.word) LIKE ? ESCAPE '\\' OR w.meaning LIKE ? ESCAPE '\\'`,
    like, likeCn)).c;
  return json({ items: rows.map(wordPayload), total });
}
export async function statsSummary(db) {
  const total = (await first(db, "SELECT COUNT(*) AS c FROM words")).c;
  const row = await first(db, `
    SELECT SUM(status='mastered') AS mastered, SUM(status='learning') AS learning,
           SUM(status='fuzzy') AS fuzzy, COUNT(*) AS studied,
           SUM(next_review <= ?) AS due
    FROM user_word_progress WHERE user_id = ?`, todayStr(), USER_ID);
  return json({ total, studied: row.studied || 0, mastered: row.mastered || 0,
                learning: row.learning || 0, fuzzy: row.fuzzy || 0, due: row.due || 0 });
}

// ---------- wrong ----------
export async function wrongSummary(db) {
  const row = await first(db, `
    SELECT SUM(CASE WHEN resolved=0 THEN 1 ELSE 0 END) AS active,
           SUM(CASE WHEN resolved=1 THEN 1 ELSE 0 END) AS resolved,
           COALESCE(SUM(wrong_count),0) AS mistakes, MAX(last_wrong_at) AS last_wrong_at
    FROM wrong_words WHERE user_id = ?`, USER_ID);
  return json({ active: row.active || 0, resolved: row.resolved || 0,
                mistakes: row.mistakes || 0, last_wrong_at: row.last_wrong_at });
}
export async function wrongList(db, url) {
  const status = q(url, "status") || "active";
  const sort = q(url, "sort") || "count";
  const stage = q(url, "stage");
  const bookId = qInt(url, "book_id", 0), unitId = qInt(url, "unit_id", 0);
  const page = Math.max(1, qInt(url, "page", 1));
  const per = Math.min(50, Math.max(5, qInt(url, "per", 20)));
  const where = ["ww.user_id = ?"], args = [USER_ID];
  if (status === "active") where.push("ww.resolved = 0");
  else if (status === "resolved") where.push("ww.resolved = 1");
  if (["小学", "初中", "高中"].includes(stage)) { where.push("t.stage = ?"); args.push(stage); }
  if (bookId) { where.push("t.id = ?"); args.push(bookId); }
  if (unitId) { where.push("w.unit_id = ?"); args.push(unitId); }
  const order = sort === "count"
    ? "ww.wrong_count DESC, ww.last_wrong_at DESC"
    : "ww.last_wrong_at DESC, ww.wrong_count DESC";
  const clause = " WHERE " + where.join(" AND ");
  const joins = `FROM wrong_words ww JOIN words w ON w.id = ww.word_id
    JOIN units u ON u.id = w.unit_id JOIN textbooks t ON t.id = u.textbook_id`;
  const total = (await first(db, `SELECT COUNT(*) AS c ${joins}${clause}`, ...args)).c;
  const rows = await all(db, `
    SELECT ww.word_id, ww.wrong_answer, ww.wrong_count, ww.last_wrong_at,
           ww.resolved, ww.resolved_at, ww.source,
           w.word, w.ipa, w.pos, w.meaning, u.title AS unit_title, t.book_name, t.stage,
           p.status, p.familiarity
    ${joins}
    LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ww.user_id
    ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`, ...args, per, (page - 1) * per);
  return json({ items: rows, total, page, pages: Math.ceil(total / per), status, sort });
}
function confusionHint(a, b) {
  const wa = a.word.toLowerCase(), wb = b.word.toLowerCase();
  if (wa.length === wb.length && wa.length > 2) {
    const diff = [];
    for (let i = 0; i < wa.length; i++) if (wa[i] !== wb[i]) diff.push([wa[i], wb[i]]);
    if (diff.length >= 1 && diff.length <= 2)
      return `拼写只差 ${diff.length} 个字母：${diff.map(([x, y]) => `${x} ↔ ${y}`).join("、")}，写的时候要看清`;
    if (wa.length >= 4 && wa.slice(-2) === wb.slice(-2))
      return `词尾都是「-${wa.slice(-2)}」，只有前半部分不同，别用混`;
  }
  if (wa.includes(wb) || wb.includes(wa)) return "一个词是另一个词的一部分，注意多出来 / 少掉的字母";
  if ((a.meaning || "") === (b.meaning || "")) return "中文释义相同，靠词形与搭配区分";
  return "中文释义完全不同：先想清楚中文，再选英文";
}
export async function wrongConfusions(db) {
  const byWord = {};
  for (const r of await all(db, "SELECT id, word, ipa, meaning, unit_id FROM words ORDER BY id")) {
    const key = (r.word || "").trim().toLowerCase();
    if (!(key in byWord)) byWord[key] = r;
  }
  const rows = await all(db, `
    SELECT ww.word_id, ww.wrong_answer, ww.wrong_count, w.word, w.ipa, w.meaning
    FROM wrong_words ww JOIN words w ON w.id = ww.word_id
    WHERE ww.user_id = ? AND ww.resolved = 0`, USER_ID);
  const pairs = {}, seen = new Set();
  for (const r of rows) {
    const raw = (r.wrong_answer || "").split(" · ")[0].trim();
    if (!raw) continue;
    const other = byWord[raw.toLowerCase()];
    if (!other || other.id === r.word_id) continue;
    const key = [r.word_id, other.id].sort((a, b) => a - b).join("-");
    if (seen.has(key)) { pairs[key].count += r.wrong_count || 1; continue; }
    seen.add(key);
    pairs[key] = {
      count: r.wrong_count || 1,
      a: { word_id: r.word_id, word: r.word, ipa: r.ipa, meaning: r.meaning },
      b: { word_id: other.id, word: other.word, ipa: other.ipa, meaning: other.meaning },
    };
  }
  const items = Object.values(pairs).sort((x, y) => y.count - x.count).slice(0, 12);
  for (const item of items) item.hint = confusionHint(item.a, item.b);
  return json({ items, total: items.length });
}
export async function wrongResolve(db, request, wordId) {
  const data = await bodyJson(request);
  const action = data.action;
  if (!["mastered", "remove", "restore"].includes(action))
    abort(400, "action 需为 mastered / remove / restore");
  const row = await first(db,
    "SELECT * FROM wrong_words WHERE user_id = ? AND word_id = ?", USER_ID, wordId);
  if (!row) abort(404, "该单词不在错题本中");
  if (action === "restore") {
    await run(db, `UPDATE wrong_words SET resolved = 0, resolved_at = NULL
      WHERE user_id = ? AND word_id = ?`, USER_ID, wordId);
  } else {
    await run(db, `UPDATE wrong_words SET resolved = 1, resolved_at = ${NOW_SQL}
      WHERE user_id = ? AND word_id = ?`, USER_ID, wordId);
    if (action === "mastered") {
      const prev = await first(db, `SELECT ease, familiarity, next_review
        FROM user_word_progress WHERE user_id = ? AND word_id = ?`, USER_ID, wordId);
      const ease = prev?.ease || 2.5;
      let nextReview = schedule("easy", 0, ease).next_review;
      const fam = Math.max(6, prev?.familiarity || 0);
      if (prev?.next_review && prev.next_review > nextReview) nextReview = prev.next_review;
      await run(db, `INSERT INTO user_word_progress
        (user_id, word_id, status, familiarity, ease, study_count, last_seen, next_review)
        VALUES (?,?,?,?,?,0,${NOW_SQL},?)
        ON CONFLICT(user_id, word_id) DO UPDATE SET
          status = excluded.status, familiarity = excluded.familiarity, ease = excluded.ease,
          last_seen = excluded.last_seen, next_review = excluded.next_review,
          updated_at = ${NOW_SQL}`, USER_ID, wordId, "mastered", fam, ease, nextReview);
    }
  }
  return json({ ok: true, action });
}

// ---------- stats report ----------
const MODE_NAME = {
  en2cn: "英译中", cn2en: "中译英", spell: "单词拼写", choice: "选择题",
  listen: "听音辨词", phonetics: "音标听辨", dialogue: "情景对话",
  dictation: "纯听写", grammar: "语法练习", placement: "词汇定级",
};
function streakOf(activeDays) {
  if (!activeDays.length) return 0;
  const today = todayStr();
  let cursor = activeDays.includes(today) ? today : addDays(today, -1);
  const set = new Set(activeDays);
  let streak = 0;
  while (set.has(cursor)) { streak++; cursor = addDays(cursor, -1); }
  return streak;
}
export async function statsReport(db, url) {
  let days = qInt(url, "days", 30);
  if (![7, 30, 90].includes(days)) days = 30;
  const today = todayStr();
  const start = addDays(today, -(days - 1));
  const sessions = {}, testsByDay = {};
  for (const r of await all(db, `
    SELECT day, SUM(words_studied) AS words, SUM(duration_sec) AS seconds
    FROM study_sessions WHERE user_id = ? AND day >= ? GROUP BY day ORDER BY day`,
    USER_ID, start)) sessions[r.day] = r;
  for (const r of await all(db, `
    SELECT date(created_at) AS day, COUNT(*) AS n,
           COALESCE(SUM(correct),0) AS correct, COALESCE(SUM(total),0) AS total
    FROM test_records WHERE user_id = ? AND date(created_at) >= ? GROUP BY day`,
    USER_ID, start)) testsByDay[r.day] = r;
  const daily = Array.from({ length: days }, (_, i) => {
    const d = addDays(start, i), s = sessions[d], t = testsByDay[d];
    return { day: d, words: s?.words || 0, seconds: s?.seconds || 0,
             tests: t?.n || 0,
             accuracy: t?.total ? Math.round(t.correct * 1000 / t.total) / 10 : 0 };
  });
  const totalWords = (await first(db, "SELECT COUNT(*) AS c FROM words")).c;
  const prog = await first(db, `
    SELECT COUNT(*) AS studied, COALESCE(SUM(status='mastered'),0) AS mastered,
           COALESCE(SUM(status='learning'),0) AS learning,
           COALESCE(SUM(status='fuzzy'),0) AS fuzzy,
           COALESCE(SUM(next_review <= ?),0) AS due
    FROM user_word_progress WHERE user_id = ?`, today, USER_ID);
  const totalDuration = (await first(db,
    "SELECT COALESCE(SUM(duration_sec),0) AS s FROM study_sessions WHERE user_id = ?",
    USER_ID)).s;
  const active = (await all(db, `
    SELECT day FROM study_sessions WHERE user_id = ?
    GROUP BY day HAVING SUM(words_studied) > 0 OR SUM(duration_sec) > 0 ORDER BY day`,
    USER_ID)).map((r) => r.day);
  const allTests = await first(db, `
    SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c, COALESCE(SUM(total),0) AS t
    FROM test_records WHERE user_id = ?`, USER_ID);
  const reviewTotal = (await first(db,
    "SELECT COUNT(*) AS c FROM review_records WHERE user_id = ?", USER_ID)).c;
  const wrongActive = (await first(db,
    "SELECT COUNT(*) AS c FROM wrong_words WHERE user_id = ? AND resolved = 0", USER_ID)).c;
  const grammarTotal = (await first(db, "SELECT COUNT(*) AS c FROM grammar_points")).c;

  const stageRows = await all(db, `
    SELECT t.stage, COUNT(w.id) AS total,
           COALESCE(SUM(CASE WHEN p.word_id IS NOT NULL THEN 1 ELSE 0 END),0) AS studied,
           COALESCE(SUM(CASE WHEN p.status='mastered' THEN 1 ELSE 0 END),0) AS mastered
    FROM textbooks t JOIN units u ON u.textbook_id = t.id
    JOIN words w ON w.unit_id = u.id
    LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
    GROUP BY t.stage`, USER_ID);
  const order = ["小学", "初中", "高中"];
  const stageMap = Object.fromEntries(stageRows.map((r) => [r.stage, r]));
  const stages = [...order, ...stageRows.map((r) => r.stage).filter((s) => !order.includes(s))]
    .filter((name) => stageMap[name])
    .map((name) => {
      const r = stageMap[name];
      return { stage: name, total: r.total, studied: r.studied, mastered: r.mastered,
               mastery: r.total ? Math.round(r.mastered * 1000 / r.total) / 10 : 0 };
    });

  const heatStart = addDays(today, -83);
  const heatRows = {};
  for (const r of await all(db, `
    SELECT day, SUM(words_studied) AS words, SUM(duration_sec) AS seconds
    FROM study_sessions WHERE user_id = ? AND day >= ? GROUP BY day`,
    USER_ID, heatStart)) heatRows[r.day] = r;
  const heatmap = Array.from({ length: 84 }, (_, i) => {
    const d = addDays(heatStart, i), r = heatRows[d];
    return { day: d, words: r?.words || 0, seconds: r?.seconds || 0 };
  });
  const topWrong = await all(db, `
    SELECT w.id AS word_id, w.word, w.meaning, ww.wrong_count, ww.last_wrong_at, t.stage, t.book_name
    FROM wrong_words ww JOIN words w ON w.id = ww.word_id
    JOIN units u ON u.id = w.unit_id JOIN textbooks t ON t.id = u.textbook_id
    WHERE ww.user_id = ? AND ww.resolved = 0
    ORDER BY ww.wrong_count DESC, ww.last_wrong_at DESC LIMIT 5`, USER_ID);

  const modes = {};
  for (const r of await all(db, `
    SELECT mode, COUNT(*) AS n, COALESCE(SUM(correct),0) AS correct,
           COALESCE(SUM(total),0) AS total
    FROM test_records WHERE user_id = ? GROUP BY mode`, USER_ID)) {
    for (const key of (r.mode || "").split(",").map((s) => s.trim()).filter(Boolean)) {
      const m = modes[key] ||= { mode: key, name: MODE_NAME[key] || key,
                                 count: 0, correct: 0, total: 0 };
      m.count += r.n; m.correct += r.correct; m.total += r.total;
    }
  }
  const modeList = Object.values(modes).sort((a, b) => b.count - a.count);
  for (const m of modeList)
    m.accuracy = m.total ? Math.round(m.correct * 1000 / m.total) / 10 : 0;

  return json({
    range: days,
    kpi: {
      total_words: totalWords, studied: prog.studied || 0, mastered: prog.mastered || 0,
      learning: prog.learning || 0, fuzzy: prog.fuzzy || 0, due: prog.due || 0,
      mastery: totalWords ? Math.round((prog.mastered || 0) * 10000 / totalWords) / 100 : 0,
      total_duration: totalDuration, days_total: active.length, streak: streakOf(active),
      tests: allTests.n || 0,
      accuracy: allTests.t ? Math.round(allTests.c * 1000 / allTests.t) / 10 : 0,
      review_total: reviewTotal, wrong_active: wrongActive, grammar_total: grammarTotal,
    },
    daily, stages, heatmap, top_wrong: topWrong, modes: modeList,
  });
}

// ---------- settings ----------
const SETTINGS_DEFAULTS = { tts_rate: 0.88, tts_accent: "en-GB", reminder_enabled: 1, reduce_motion: 0 };
const ACCENTS = ["en-GB", "en-US"];
async function currentSettings(db) {
  const row = await first(db, "SELECT * FROM app_settings WHERE user_id = ?", USER_ID);
  const data = { ...SETTINGS_DEFAULTS };
  if (row) for (const k of Object.keys(SETTINGS_DEFAULTS)) data[k] = row[k];
  data.updated_at = row?.updated_at ?? null;
  return data;
}
async function settingsOverview(db) {
  const total = (await first(db, "SELECT COUNT(*) AS c FROM words")).c;
  const prog = await first(db, `
    SELECT COUNT(*) AS studied, COALESCE(SUM(status='mastered'),0) AS mastered,
           COALESCE(SUM(next_review <= ?),0) AS due
    FROM user_word_progress WHERE user_id = ?`, todayStr(), USER_ID);
  const count = async (sql) => (await first(db, sql, USER_ID)).c;
  return {
    total_words: total, studied: prog.studied || 0, mastered: prog.mastered || 0,
    due: prog.due || 0,
    favorites: await count("SELECT COUNT(*) AS c FROM favorites WHERE user_id = ?"),
    wrong_active: await count("SELECT COUNT(*) AS c FROM wrong_words WHERE user_id = ? AND resolved = 0"),
    review_records: await count("SELECT COUNT(*) AS c FROM review_records WHERE user_id = ?"),
    test_records: await count("SELECT COUNT(*) AS c FROM test_records WHERE user_id = ?"),
    db_size: 0, // D1 has no local file size; kept for response compatibility
  };
}
export async function getSettings(db) {
  const data = await currentSettings(db);
  data.overview = await settingsOverview(db);
  data.accents = ACCENTS;
  return json(data);
}
export async function postSettings(db, request) {
  const data = await bodyJson(request);
  const current = await currentSettings(db);
  let rate = current.tts_rate;
  if (data.tts_rate !== undefined && data.tts_rate !== null && data.tts_rate !== "") {
    rate = Number(data.tts_rate);
    if (!Number.isFinite(rate)) abort(400, "发音语速必须是数字");
    if (rate < 0.5 || rate > 1.3) abort(400, "发音语速需在 0.5 到 1.3 之间");
    rate = Math.round(rate * 100) / 100;
  }
  const accent = data.tts_accent ?? current.tts_accent;
  if (!ACCENTS.includes(accent)) abort(400, "口音只能是 en-GB（英式）或 en-US（美式）");
  const flag = (v, dflt) => {
    if (v === undefined || v === null) return dflt;
    if (typeof v === "boolean") return v ? 1 : 0;
    if ([0, 1, "0", "1"].includes(v)) return Number(v);
    abort(400, "开关参数只能是 0 或 1");
  };
  const reminder = flag(data.reminder_enabled, current.reminder_enabled);
  const motion = flag(data.reduce_motion, current.reduce_motion);
  await run(db, `INSERT INTO app_settings
    (user_id, tts_rate, tts_accent, reminder_enabled, reduce_motion, updated_at)
    VALUES (?,?,?,?,?,${NOW_SQL})
    ON CONFLICT(user_id) DO UPDATE SET tts_rate = excluded.tts_rate,
      tts_accent = excluded.tts_accent, reminder_enabled = excluded.reminder_enabled,
      reduce_motion = excluded.reduce_motion, updated_at = excluded.updated_at`,
    USER_ID, rate, accent, reminder, motion);
  const result = await currentSettings(db);
  result.overview = await settingsOverview(db);
  result.accents = ACCENTS;
  return json(result);
}
