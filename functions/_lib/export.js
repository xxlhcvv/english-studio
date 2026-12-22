// Export: CSV (Excel-ready, BOM) and Anki TSV, plus print-page data.
// Ported from english-studio/api/export.py; headers, columns, filenames and
// validation messages match the Flask version.
import { all, abort, USER_ID } from "./util.js";

const WORD_SQL = `
SELECT w.id, w.word, w.ipa, w.pos, w.meaning,
       u.title AS unit_title, t.book_name, t.stage,
       (SELECT group_concat(p.en || ' —— ' || COALESCE(p.cn, ''), '；')
          FROM phrases p WHERE p.word_id = w.id) AS phrases
FROM words w
JOIN units u ON u.id = w.unit_id
JOIN textbooks t ON t.id = u.textbook_id
WHERE w.meaning <> ''
`;

const STAGES = ["小学", "初中", "高中"];

// Flask request.args.get(name, type=int): unparsable values become None.
function intParam(url, name) {
  const v = url.searchParams.get(name);
  if (v === null || !/^[+-]?\d+$/.test(v.trim())) return null;
  return parseInt(v.trim(), 10);
}

function scopeClause(url) {
  const where = [], args = [];
  const stage = url.searchParams.get("stage");
  if (stage) {
    if (!STAGES.includes(stage)) abort(400, "学段只能是小学 / 初中 / 高中");
    where.push("t.stage = ?");
    args.push(stage);
  }
  const bookId = intParam(url, "book_id");
  if (bookId) { where.push("t.id = ?"); args.push(bookId); }
  const unitId = intParam(url, "unit_id");
  if (unitId) { where.push("w.unit_id = ?"); args.push(unitId); }
  return { clause: where.length ? " AND " + where.join(" AND ") : "", args };
}

// Python urllib.parse.quote(filename) with its default safe="/".
function pyQuote(s) {
  return encodeURIComponent(s)
    .replace(/%2F/g, "/")
    .replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function download(body, contentType, filename) {
  return new Response(body, {
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename*=UTF-8''${pyQuote(filename)}`,
    },
  });
}

// Python csv.writer defaults: QUOTE_MINIMAL, '"' doubled, CRLF line endings,
// None written as empty.
function csvField(value) {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function csvResponse(header, rows, filename) {
  const lines = [header, ...rows].map((r) => r.map(csvField).join(","));
  // BOM so Excel opens Chinese text correctly.
  return download("\ufeff" + lines.join("\r\n") + "\r\n",
    "text/csv; charset=utf-8", filename);
}

function ankiResponse(rows, filename) {
  const clean = (v) => String(v || "").replace(/\t/g, " ").replace(/\r/g, " ")
    .replace(/\n/g, " ").trim();
  const lines = ["#separator:tab", "#html:true",
    "#columns:单词\t音标\t释义\t短语 / 例句"];
  for (const [word, ipa, pos, meaning, phrases] of rows) {
    const extra = [];
    if (pos) extra.push(clean(pos));
    if (phrases) {
      extra.push(String(phrases).split("；").filter((x) => x.trim())
        .map(clean).join("<br>"));
    }
    lines.push([
      clean(word),
      ipa ? "/" + clean(ipa) + "/" : "",
      clean(meaning),
      extra.join("<br>"),
    ].join("\t"));
  }
  return download("\ufeff" + lines.join("\n") + "\n",
    "text/tab-separated-values; charset=utf-8", filename);
}

async function scopedWords(db, url) {
  const { clause, args } = scopeClause(url);
  const rows = await all(db,
    WORD_SQL + clause + " ORDER BY t.sort_order, u.sort_order, w.id", ...args);
  if (!rows.length) abort(404, "该范围内没有可导出的单词");
  return rows;
}

export async function exportWordsCsv(db, url) {
  const rows = await scopedWords(db, url);
  return csvResponse(
    ["单词", "音标", "词性", "释义", "常见短语", "册次", "单元", "学段"],
    rows.map((r) => [r.word, r.ipa, r.pos, r.meaning, r.phrases || "",
      r.book_name, r.unit_title, r.stage]),
    `单词表-${rows.length}词.csv`);
}

export async function exportWordsAnki(db, url) {
  const rows = await scopedWords(db, url);
  return ankiResponse(
    rows.map((r) => [r.word, r.ipa, r.pos, r.meaning, r.phrases]),
    `Anki单词卡-${rows.length}词.txt`);
}

export async function exportWrongCsv(db) {
  const rows = await all(db, `
        SELECT w.word, w.ipa, w.meaning, ww.wrong_answer, ww.wrong_count,
               ww.last_wrong_at, ww.resolved, t.book_name, u.title AS unit_title
        FROM wrong_words ww
        JOIN words w ON w.id = ww.word_id
        JOIN units u ON u.id = w.unit_id
        JOIN textbooks t ON t.id = u.textbook_id
        WHERE ww.user_id = ?
        ORDER BY ww.resolved, ww.wrong_count DESC, ww.last_wrong_at DESC
    `, USER_ID);
  return csvResponse(
    ["单词", "音标", "释义", "错误答案", "错误次数", "最近错误时间", "状态", "册次", "单元"],
    rows.map((r) => [r.word, r.ipa, r.meaning, r.wrong_answer || "", r.wrong_count,
      r.last_wrong_at, r.resolved ? "已掌握" : "待巩固", r.book_name, r.unit_title]),
    `错题本-${rows.length}条.csv`);
}

export async function exportWrongAnki(db) {
  const rows = await all(db, `
        SELECT w.word, w.ipa, w.meaning, ww.wrong_answer, ww.wrong_count
        FROM wrong_words ww JOIN words w ON w.id = ww.word_id
        WHERE ww.user_id = ? AND ww.resolved = 0
        ORDER BY ww.wrong_count DESC
    `, USER_ID);
  return ankiResponse(
    rows.map((r) => [r.word, r.ipa, "", r.meaning,
      `错 ${r.wrong_count} 次：${r.wrong_answer || ""}`]),
    `Anki错题卡-${rows.length}词.txt`);
}

export async function exportFavoritesCsv(db) {
  const rows = await all(db, `
        SELECT w.word, w.ipa, w.pos, w.meaning, t.book_name, u.title AS unit_title
        FROM favorites f
        JOIN words w ON w.id = f.word_id
        JOIN units u ON u.id = w.unit_id
        JOIN textbooks t ON t.id = u.textbook_id
        WHERE f.user_id = ?
        ORDER BY f.created_at DESC
    `, USER_ID);
  return csvResponse(
    ["单词", "音标", "词性", "释义", "册次", "单元"],
    rows.map((r) => [r.word, r.ipa, r.pos, r.meaning, r.book_name, r.unit_title]),
    `收藏单词-${rows.length}词.csv`);
}

export async function exportFavoritesAnki(db) {
  const rows = await all(db, `
        SELECT w.word, w.ipa, w.pos, w.meaning,
               (SELECT group_concat(p.en || ' —— ' || COALESCE(p.cn, ''), '；')
                  FROM phrases p WHERE p.word_id = w.id) AS phrases
        FROM favorites f JOIN words w ON w.id = f.word_id
        WHERE f.user_id = ? ORDER BY f.created_at DESC
    `, USER_ID);
  return ankiResponse(
    rows.map((r) => [r.word, r.ipa, r.pos, r.meaning, r.phrases]),
    `Anki收藏卡-${rows.length}词.txt`);
}

const VERSIONS = {
  recite: "背诵版（单词 + 音标 + 释义）",
  en2cn: "英译中默写（中文留白）",
  cn2en: "中译英默写（英文留白）",
};

// JSON version of collect_print() for GET /api/export/print. Parameter
// parsing mirrors app.py's /export/print page route.
export async function exportPrintData(db, url) {
  const bookId = intParam(url, "book_id");
  const unitId = intParam(url, "unit_id");
  const stage = url.searchParams.get("stage");
  const version = url.searchParams.get("version") || "recite";
  const cols = url.searchParams.get("cols") ?? "1";
  const answers = ["1", "true"].includes(url.searchParams.get("answers") ?? "1");

  if (!(bookId || unitId || stage)) abort(400, "请先选择要导出的册次或单元");
  if (stage && !STAGES.includes(stage)) abort(400, "学段只能是小学 / 初中 / 高中");
  if (!Object.hasOwn(VERSIONS, version)) abort(400, "未知的导出类型");

  const where = [], args = [];
  if (stage) { where.push("t.stage = ?"); args.push(stage); }
  if (bookId) { where.push("t.id = ?"); args.push(bookId); }
  if (unitId) { where.push("w.unit_id = ?"); args.push(unitId); }

  const rows = await all(db,
    WORD_SQL + (where.length ? " AND " + where.join(" AND ") : "") +
    " ORDER BY t.sort_order, u.sort_order, w.id", ...args);
  if (!rows.length) abort(404, "该范围下没有可导出的单词");

  const groups = [], index = new Map();
  for (const r of rows) {
    const key = r.book_name + "\u0000" + r.unit_title;
    if (!index.has(key)) {
      index.set(key, groups.length);
      groups.push({ book: r.book_name, unit: r.unit_title,
        title: r.book_name + " · " + r.unit_title, words: [] });
    }
    groups[index.get(key)].words.push(
      { word: r.word, ipa: r.ipa, pos: r.pos, meaning: r.meaning });
  }

  const title = unitId ? groups[0].title
    : bookId ? groups[0].book
    : stage + "英语";
  return {
    groups,
    version,
    version_name: VERSIONS[version],
    cols: String(cols) === "2" ? 2 : 1,
    answers: Boolean(answers),
    title,
    subtitle: `${VERSIONS[version]} · 共 ${rows.length} 个单词 · ${groups.length} 个单元`,
    count: rows.length,
  };
}
