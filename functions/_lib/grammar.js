// Grammar classroom + quiz, ported from api/grammar.py.
// Response shapes match the Flask version so the existing frontend JS
// works unchanged.
import { all, first, run, json, abort, bodyJson, USER_ID } from "./util.js";

// These rows supplement the previous grammar point; merged into it after parsing.
const CONT_TITLES = new Set(["易错", "易错点", "例句", "常考", "拓展", "注意", "补充"]);

const MARKER_RE = /(结构公式|判断顺序|易错点|易错|例句|常考|拓展|注意)[：:]|(?<=[，,。；;])\s*如\s/g;
const PAIR_RE = /([A-Za-z][^。！？!?]*?[.!?])\s*[（(]([^）)]*)[）)]/g;

// Python str.strip(chars) / lstrip(chars): strip any of the given characters.
function stripChars(s, chars) {
  const set = new Set(chars);
  let a = 0, b = s.length;
  while (a < b && set.has(s[a])) a++;
  while (b > a && set.has(s[b - 1])) b--;
  return s.slice(a, b);
}
function lstripChars(s, chars) {
  const set = new Set(chars);
  let a = 0;
  while (a < s.length && set.has(s[a])) a++;
  return s.slice(a);
}

function splitTitle(text) {
  const m = text.match(/^([^：:]{1,30})[：:]\s*([\s\S]*)$/);
  if (m) return [m[1].trim(), m[2].trim()];
  // No colon: take the first short clause as the title so the whole book
  // does not show the placeholder 「语法要点」.
  const sep = text.search(/[，,；;。！!？?]/);
  const head0 = sep === -1 ? text : text.slice(0, sep);
  const rest = sep === -1 ? "" : lstripChars(text.slice(sep), "，,；;。 ");
  let head = head0.trim();
  if (!head) return ["语法要点", text];
  if (head.length > 30) head = head.slice(0, 26) + "…";
  return [head, rest];
}

export function parsePoint(content) {
  // Split one grammar text into title / desc / formula / examples / tips.
  const text = (content || "").trim();
  const [title, rest] = splitTitle(text);

  const marks = [];
  for (const m of rest.matchAll(MARKER_RE)) {
    marks.push({ start: m.index, end: m.index + m[0].length, label: m[1] || "如" });
  }

  const desc = marks.length ? stripChars(rest.slice(0, marks[0].start), " ，,。；;") : rest;
  let formula = "", examplesRaw = "";
  const tips = [], extra = [];
  marks.forEach(({ end, label }, i) => {
    const stop = i + 1 < marks.length ? marks[i + 1].start : rest.length;
    const value = stripChars(rest.slice(end, stop), " ，,。；;");
    if (!value) return;
    if (label === "结构公式") formula = value;
    else if (label === "如" || label === "例句") {
      examplesRaw += (examplesRaw ? " " : "") + value;
    } else if (label === "易错点" || label === "易错" || label === "注意") tips.push(value);
    else if (label === "判断顺序") extra.push("判断顺序：" + value);
    else extra.push(label + "：" + value);
  });

  const examples = [];
  for (const m of examplesRaw.matchAll(PAIR_RE)) {
    examples.push({ en: m[1].trim(), cn: m[2].trim() });
  }
  if (!examples.length && examplesRaw) {
    for (const part of examplesRaw.split(/[；;]/).map((x) => x.trim()).filter(Boolean)) {
      examples.push({ en: part, cn: "" });
    }
  }

  return { title, desc, formula, examples, tips, extra };
}

function payload(row) {
  return {
    id: row.id, stage: row.stage, book_id: row.book_id,
    book_name: row.book_name, unit_id: row.unit_id,
    unit_title: row.unit_title, unit_no: row.unit_no,
  };
}

// Flask request.args.get(name, default, type=int): a value int() cannot
// parse falls back to the default instead of erroring.
function parseIntStrict(value) {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!/^[+-]?\d(?:_?\d)*$/.test(s)) return null;
  return parseInt(s.replace(/_/g, ""), 10);
}
function qInt(url, name, dflt) {
  const v = url.searchParams.get(name);
  if (v === null) return dflt;
  const n = parseIntStrict(v);
  return n === null ? dflt : n;
}
// Python int(value) for JSON values: floats truncate, bools are 1/0,
// numeric strings parse, anything else raises.
function pyInt(value, message) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) abort(400, message);
    return Math.trunc(value);
  }
  if (typeof value === "string") {
    const n = parseIntStrict(value);
    if (n !== null) return n;
  }
  abort(400, message);
}
const likeEscape = (s) => s.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
const round1 = (correct, total) => Math.round((correct * 1000) / total) / 10;

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
const choice = (arr) => arr[Math.floor(Math.random() * arr.length)];

export async function grammarOverview(db) {
  const rows = await all(db, `
    SELECT t.id AS book_id, t.stage, t.book_name, t.sort_order,
           (SELECT COUNT(*) FROM grammar_points g
              JOIN units u ON u.id = g.unit_id WHERE u.textbook_id = t.id) AS points
    FROM textbooks t ORDER BY t.sort_order`);

  const stages = new Map();
  for (const r of rows) {
    if (!stages.has(r.stage)) stages.set(r.stage, { stage: r.stage, points: 0, books: [] });
    const item = stages.get(r.stage);
    item.points += r.points || 0;
    item.books.push({ id: r.book_id, book_name: r.book_name, points: r.points || 0 });
  }
  const order = ["小学", "初中", "高中"];
  const result = order.filter((s) => stages.has(s)).map((s) => stages.get(s));
  for (const [s, item] of stages) if (!order.includes(s)) result.push(item);

  const unitCount = (await first(db,
    "SELECT COUNT(DISTINCT unit_id) AS c FROM grammar_points")).c;
  return json({ stages: result, total: result.reduce((sum, s) => sum + s.points, 0),
                units: unitCount });
}

export async function grammarList(db, url) {
  const page = Math.max(1, qInt(url, "page", 1));
  const per = Math.min(50, Math.max(5, qInt(url, "per", 8)));
  const stage = url.searchParams.get("stage");
  const bookId = qInt(url, "book_id", null);
  const unitId = qInt(url, "unit_id", null);
  const q = (url.searchParams.get("q") || "").trim();

  const where = [], args = [];
  if (stage) { where.push("t.stage = ?"); args.push(stage); }
  if (bookId) { where.push("t.id = ?"); args.push(bookId); }
  if (unitId) { where.push("u.id = ?"); args.push(unitId); }
  if (q) {
    where.push("g.content LIKE ? ESCAPE '\\'");
    args.push("%" + likeEscape(q) + "%");
  }
  const clause = where.length ? " WHERE " + where.join(" AND ") : "";

  const rows = await all(db, `
    SELECT g.id, g.content, g.unit_id, u.unit_no, u.title AS unit_title,
           t.id AS book_id, t.book_name, t.stage
    FROM grammar_points g
    JOIN units u ON u.id = g.unit_id
    JOIN textbooks t ON t.id = u.textbook_id
    ${clause}
    ORDER BY t.sort_order, u.sort_order, g.sort_order, g.id`, ...args);

  const items = [];
  for (const r of rows) {
    const parsed = parsePoint(r.content);
    if (CONT_TITLES.has(parsed.title) && items.length &&
        items[items.length - 1].unit_id === r.unit_id) {
      const prev = items[items.length - 1];
      if (parsed.title === "例句") {
        if (parsed.examples.length) prev.examples.push(...parsed.examples);
        else if (parsed.desc) prev.examples.push({ en: parsed.desc, cn: "" });
      } else if (["易错", "易错点", "注意"].includes(parsed.title)) {
        if (parsed.desc) prev.tips.push(parsed.desc);
      } else {
        prev.tips.push(parsed.title + "：" + parsed.desc);
      }
      continue;
    }
    if (CONT_TITLES.has(parsed.title)) parsed.title = "要点补充";
    items.push({ ...parsed, ...payload(r) });
  }

  const total = items.length;
  const start = (page - 1) * per;
  return json({
    items: items.slice(start, start + per), total, raw_total: rows.length,
    page, pages: total ? Math.ceil(total / per) : 1, per,
  });
}

// ============ grammar quiz ============
const QUIZ_TYPES = { fill: "语法填空", choice: "选正确形式", fix: "改错" };
const WORD_RE = /[A-Za-z][A-Za-z']*/g;
const STOP_WORDS = new Set(["the", "and", "but", "with", "this", "that", "there", "they", "them",
  "your", "have", "what", "when", "where", "which", "from", "for", "you",
  "are", "was", "were", "his", "her", "its", "our", "not", "can", "will"]);
const CJK_RE = /[\u4e00-\u9fa5]/;
const SENT_SPLIT_RE = /[。！？!?]|——|—|\/|；|;/;
const wordsOf = (s) => s.match(WORD_RE) || [];
const isLower = (w) => w === w.toLowerCase() && w !== w.toUpperCase();

function englishFragments(text, limit = 8) {
  // Cut English short sentences out of mixed Chinese/English grammar text,
  // dropping mixed-language fragments.
  const cleaned = (text || "").replace(/[（(][^）)]*[）)]/g, " ");
  const out = [];
  for (const part of cleaned.split(SENT_SPLIT_RE)) {
    let s = stripChars(part, " ，,。；;—-·\"'“”+=≈→＝");
    // Python \w is Unicode-aware; approximate it with Unicode property classes.
    s = s.replace(/^[^\p{L}\p{M}\p{N}\p{Pc}"']+/u, "").trim();
    if (!s || s.length > 100) continue;
    if (CJK_RE.test(s) || s.includes("、") || s.includes("，")) continue;
    if (wordsOf(s).length < 3) continue;
    if (!out.includes(s)) out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

function sentencesOf(parsed) {
  // Sentences usable for questions: examples first, then desc / formula / tips.
  const out = [];
  const add = (s) => { if (!out.includes(s)) out.push(s); };
  for (const ex of parsed.examples || []) englishFragments(ex.en || "").forEach(add);
  for (const key of ["desc", "formula"]) englishFragments(parsed[key] || "").forEach(add);
  for (const tip of parsed.tips || []) englishFragments(tip).forEach(add);
  return out;
}

const GENERIC_TITLES = new Set(["例句", "语法要点", "要点", "知识点", "语法", "句型", "示例", "重点", "用法"]);

function cleanSentenceCandidates(sentences) {
  // Keep only texts that look like complete sentences, excluding formulas,
  // word lists and arrow derivations.
  return sentences.filter((s) =>
    !/[=→>]/.test(s) && (s.split(",").length - 1) < 2 && wordsOf(s).length >= 4);
}

function explainOf(parsed) {
  const tips = parsed.tips.filter(Boolean).join("；");
  if (tips) return "易错提醒：" + tips;
  if (parsed.formula) return "结构公式：" + parsed.formula;
  return parsed.desc || parsed.title;
}

function makeFill(sentence, wordPool) {
  const words = [...sentence.matchAll(WORD_RE)]
    .map((m) => ({ word: m[0], start: m.index, end: m.index + m[0].length }));
  const cands = words.filter((w) =>
    w.word.length >= 4 && w.start > 0 && !STOP_WORDS.has(w.word.toLowerCase()));
  if (!cands.length) return null;
  // Python max() keeps the first of equal-length candidates.
  const target = cands.reduce((best, w) => (w.word.length > best.word.length ? w : best));
  const masked = sentence.slice(0, target.start) + "______" + sentence.slice(target.end);
  const options = [target.word];
  const pool = shuffle(wordPool.filter((w) =>
    isLower(w) && w.length >= 3 && Math.abs(w.length - target.word.length) <= 3 &&
    w.toLowerCase() !== target.word.toLowerCase()));
  for (const w of pool) {
    if (options.some((o) => o.toLowerCase() === w.toLowerCase())) continue;
    options.push(w);
    if (options.length === 4) break;
  }
  if (options.length < 4) return null;
  shuffle(options);
  return { prompt: masked, sub: "根据语法点补全句子", options, answer: target.word };
}

function normSent(s) {
  // Ignore punctuation/case differences when comparing sentences.
  return (s || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
}

function makeChoice(sentences, otherSentences, rule) {
  // The prompt gives only the rule name, never the example; distractors are
  // preferably same-stage sentences of similar word count.
  const ruleText = (rule || "").trim();
  if (!ruleText || GENERIC_TITLES.has(ruleText)) return null;
  const good = sentences.filter((s) => s.length >= 8 && wordsOf(s).length >= 4);
  if (!good.length) return null;
  const correct = choice(good);
  const need = wordsOf(correct).length;

  const seen = new Set([normSent(correct)]);
  const options = [correct];
  const take = (cands) => {
    for (const s of cands) {
      const key = normSent(s);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      options.push(s);
      if (options.length === 4) return true;
    }
    return false;
  };

  const near = shuffle(otherSentences.filter(
    (s) => Math.abs(wordsOf(s).length - need) <= 3));
  if (!take(near)) take(shuffle([...otherSentences]));

  if (options.length < 4) return null;
  shuffle(options);
  const prompt = `下列哪句英文符合这条语法规则？\n「${ruleText}」`;
  return { prompt, sub: "选出正确的一项", options, answer: correct };
}

function breakSentence(sentence) {
  // Introduce one definite writing error: drop apostrophes, or lowercase I.
  if (sentence.includes("'")) {
    const broken = sentence.replace(/'/g, "");
    return broken !== sentence ? broken : null;
  }
  if (/\bI\b/.test(sentence)) return sentence.replace(/\bI\b/g, "i");
  return null;
}

function makeFix(sentences, otherSentences) {
  const ok = (s) => !/[=→>]/.test(s) && wordsOf(s).length >= 4;
  const good = sentences.filter((s) => ok(s) && breakSentence(s));
  if (!good.length) return null;
  const correct = choice(good);
  const wrongs = [];
  for (const s of otherSentences) {
    if (!ok(s)) continue;
    const broken = breakSentence(s);
    if (broken && broken.toLowerCase() !== correct.toLowerCase()) wrongs.push(broken);
  }
  const uniqueWrongs = [...new Set(wrongs)];
  if (uniqueWrongs.length < 3) return null;
  shuffle(uniqueWrongs);
  const options = shuffle([correct, ...uniqueWrongs.slice(0, 3)]);
  return { prompt: "下面只有一句书写完全正确，请选出来。",
           sub: "注意撇号、大小写等易错点", options, answer: correct };
}

export async function grammarQuiz(db, url) {
  const stage = url.searchParams.get("stage") || "小学";
  if (!["小学", "初中", "高中"].includes(stage)) abort(400, "学段只能是小学 / 初中 / 高中");
  const countRaw = url.searchParams.get("count");
  const count = Math.max(3, Math.min(30,
    pyInt(countRaw || 8, "题量必须是数字")));
  const want = (url.searchParams.get("types") || "").split(",")
    .filter((t) => Object.hasOwn(QUIZ_TYPES, t));
  const wantTypes = want.length ? want : Object.keys(QUIZ_TYPES);

  const rows = await all(db, `
    SELECT g.id, g.content, u.title AS unit_title, t.book_name
    FROM grammar_points g
    JOIN units u ON u.id = g.unit_id
    JOIN textbooks t ON t.id = u.textbook_id
    WHERE t.stage = ?
    ORDER BY t.sort_order, u.sort_order, g.sort_order, g.id`, stage);

  const parsedPoints = [];
  let allSentences = [], wordPool = [], allExamples = [];
  for (const r of rows) {
    const parsed = parsePoint(r.content);
    const sentences = sentencesOf(parsed);
    if (!sentences.length) continue;
    const exSents = cleanSentenceCandidates(sentences);
    parsedPoints.push({ ...parsed, point_id: r.id, book_name: r.book_name,
                        unit_title: r.unit_title, sentences,
                        example_sentences: exSents });
    allSentences.push(...sentences);
    allExamples.push(...exSents);
    wordPool.push(...wordsOf(sentences.join(" ")).filter(isLower));
  }

  if (!parsedPoints.length) abort(400, "该学段暂无可生成练习的语法例句");

  wordPool = [...new Set(wordPool)];
  allSentences = [...new Set(allSentences)];
  allExamples = [...new Set(allExamples)];
  shuffle(parsedPoints);

  const items = [];
  for (const p of parsedPoints) {
    const sentSet = new Set(p.sentences);
    const exSet = new Set(p.example_sentences);
    const others = allSentences.filter((s) => !sentSet.has(s));
    const othersEx = allExamples.filter((s) => !exSet.has(s));
    let made = 0;
    const order = shuffle(["fill", "choice", "fix"].filter((t) => wantTypes.includes(t)));
    for (const qtype of order) {
      let q;
      if (qtype === "fill") q = makeFill(choice(p.sentences), wordPool);
      else if (qtype === "choice") q = makeChoice(p.example_sentences, othersEx, p.title);
      else q = makeFix(p.sentences, others);
      if (!q) continue;
      items.push({ ...q, qid: items.length + 1, point_id: p.point_id, type: qtype,
                   type_name: QUIZ_TYPES[qtype], explain: explainOf(p),
                   book_name: p.book_name, unit_title: p.unit_title });
      made++;
      if (made >= 2 || items.length >= count) break;
    }
    if (items.length >= count) break;
  }

  if (!items.length) abort(400, "该学段暂无可生成的练习题，换一个学段试试");
  return json({ items, stage, count: items.length,
                types: Object.entries(QUIZ_TYPES).map(([key, name]) => ({ key, name })) });
}

export async function grammarQuizSubmit(db, request) {
  const data = await bodyJson(request);
  const details = data.items;
  if (!Array.isArray(details) || !details.length) abort(400, "没有可提交的答题结果");
  if (details.length > 60) abort(400, "单次提交的题目过多");
  // Python: int(data.get("duration_sec") or 0) — falsy values (incl. []/{})
  // become 0 before conversion.
  const rawDuration = data.duration_sec;
  const durationValue = (!rawDuration ||
    (Array.isArray(rawDuration) && !rawDuration.length) ||
    (typeof rawDuration === "object" && !Object.keys(rawDuration).length))
    ? 0 : rawDuration;
  const duration = Math.max(0, Math.min(7200, pyInt(durationValue, "参数必须是数字")));

  const total = details.length;
  const correct = details.filter(
    (d) => d && typeof d === "object" && d.correct === true).length;
  await run(db, `INSERT INTO test_records(user_id, mode, total, correct, duration_sec)
                 VALUES (?,?,?,?,?)`, USER_ID, "grammar", total, correct, duration);
  return json({ total, correct, accuracy: round1(correct, total) });
}
