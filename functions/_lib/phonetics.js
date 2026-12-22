// Phonetics training, ported from api/phonetics.py.
// Response shapes match the Flask version so the existing frontend JS
// works unchanged.
import { all, first, run, json, abort, bodyJson, USER_ID } from "./util.js";

const SUB_ORDER = ["单元音", "双元音", "爆破音", "摩擦音", "破擦音", "鼻音", "舌侧音", "半元音"];
const GROUP_ALIAS = new Map([["all", null], ["vowel", "元音"], ["consonant", "辅音"]]);

// Python int(value): floats truncate, bools are 1/0, numeric strings parse,
// anything else raises.
function pyInt(value, message) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) abort(400, message);
    return Math.trunc(value);
  }
  if (typeof value === "string") {
    const s = value.trim();
    if (/^[+-]?\d(?:_?\d)*$/.test(s)) return parseInt(s.replace(/_/g, ""), 10);
  }
  abort(400, message);
}

function toIntClamped(value, dflt, low, high) {
  if (value === null || value === undefined || value === "") return dflt;
  const num = pyInt(value, "参数必须是数字");
  return Math.max(low, Math.min(high, num));
}

const round1 = (correct, total) => Math.round((correct * 1000) / total) / 10;

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function item(r) {
  return {
    id: r.id, symbol: r.symbol, category: r.category,
    sub_category: r.sub_category, example_word: r.example_word,
    example_ipa: r.example_ipa, example_cn: r.example_cn,
    tip: r.tip || "",
  };
}

export async function phoneticsList(db) {
  const rows = await all(db, "SELECT * FROM phonetics ORDER BY id");
  const groups = [];
  const index = new Map();
  for (const r of rows) {
    const key = r.category + "\u0000" + r.sub_category;
    if (!index.has(key)) {
      const group = { category: r.category, sub_category: r.sub_category, items: [] };
      index.set(key, group);
      groups.push(group);
    }
    index.get(key).items.push(item(r));
  }
  // Array.prototype.sort is stable, like Python's, so equal keys keep
  // first-seen order.
  groups.sort((a, b) => {
    const ia = SUB_ORDER.indexOf(a.sub_category);
    const ib = SUB_ORDER.indexOf(b.sub_category);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const stat = await first(db, `SELECT COUNT(*) AS n, COALESCE(SUM(correct), 0) AS correct,
                                       COALESCE(SUM(total), 0) AS total, MAX(created_at) AS last
                                FROM test_records WHERE user_id = ? AND mode = 'phonetics'`,
                           USER_ID);
  const accuracy = stat.total ? round1(stat.correct, stat.total) : 0;

  return json({
    groups,
    total: rows.length,
    vowels: rows.filter((r) => r.category === "元音").length,
    consonants: rows.filter((r) => r.category === "辅音").length,
    stats: {
      practice_count: stat.n || 0,
      accuracy,
      last_practice: stat.last,
    },
  });
}

export async function phoneticsQuiz(db, url) {
  const count = toIntClamped(url.searchParams.get("count"), 10, 5, 20);
  const group = url.searchParams.get("group") ?? "all";
  if (!GROUP_ALIAS.has(group)) abort(400, "group 需为 all / vowel / consonant");
  const category = GROUP_ALIAS.get(group);

  let sql = "SELECT * FROM phonetics";
  const args = [];
  if (category) { sql += " WHERE category = ?"; args.push(category); }
  const pool = await all(db, sql, ...args);
  if (pool.length < 4) abort(400, "音标数据不足，请先初始化音标库");

  // random.sample(pool, min(count, len(pool)))
  const picked = shuffle([...pool]).slice(0, Math.min(count, pool.length));
  const allRows = await all(db, "SELECT * FROM phonetics ORDER BY id");

  const items = [];
  for (const row of picked) {
    const distractors = shuffle(allRows.filter(
      (r) => r.id !== row.id && r.sub_category === row.sub_category));
    let options = distractors.slice(0, 3);
    if (options.length < 3) {
      const chosenIds = new Set(options.map((o) => o.id));
      const extra = shuffle(allRows.filter(
        (r) => r.id !== row.id && !chosenIds.has(r.id)));
      options = options.concat(extra.slice(0, 3 - options.length));
    }
    options = shuffle([row, ...options]);
    items.push({
      id: row.id,
      category: row.category,
      sub_category: row.sub_category,
      example_word: row.example_word,
      example_ipa: row.example_ipa,
      example_cn: row.example_cn,
      answer: row.symbol,
      options: options.map((o) => o.symbol),
    });
  }

  return json({ items, count: items.length, group });
}

export async function phoneticsRecord(db, request) {
  const data = await bodyJson(request);
  // Validate the raw total before clamping; otherwise 0 would clamp to 1
  // and write a fake total=1/correct=0 record.
  const rawTotal = data.total;
  if (rawTotal === null || rawTotal === undefined || rawTotal === "") {
    abort(400, "缺少 total 参数");
  }
  const total = pyInt(rawTotal, "total 必须是数字");
  if (total < 1) abort(400, "total 需大于 0");
  if (total > 50) abort(400, "total 不能超过 50");
  const correct = toIntClamped(data.correct, 0, 0, total);
  const duration = toIntClamped(data.duration_sec, 0, 0, 3600);

  await run(db, `INSERT INTO test_records(user_id, mode, total, correct, duration_sec)
                 VALUES (?,?,?,?,?)`,
            USER_ID, "phonetics", total, correct, duration);
  // Page dwell time is already tracked by the heartbeat; do not double-count.
  return json({ ok: true, total, correct, accuracy: round1(correct, total) });
}
