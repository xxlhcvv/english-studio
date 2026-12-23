// Local test harness: node:sqlite-backed D1 shim + direct Function calls.
// Usage: node tests/run-tests.mjs [path-to-studio.db]
// Seeds a temp DB from the export script output, then exercises:
// login (bad/good), auth gate, dashboard, review queue, progress grading,
// test generate/submit (incl. duplicate submit), wrong/favorites, stats,
// settings, library/words/search, placeholder 501s.
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SRC_DB = process.argv[2] ||
  path.join(ROOT, "..", "english-studio", "db", "studio.db");

// --- build import.sql from the source db and load it ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "els-cf-test-"));
const importSql = path.join(tmp, "import.sql");
execFileSync("python3", [path.join(ROOT, "scripts/export-db.py"), SRC_DB, importSql],
  { stdio: "inherit" });
const sqlite = new DatabaseSync(path.join(tmp, "test.db"));
sqlite.exec(fs.readFileSync(importSql, "utf8"));

// --- D1 shim ---
function stmt(sql, args = []) {
  return {
    bind: (...a) => stmt(sql, a),
    async all() { return { results: sqlite.prepare(sql).all(...args) }; },
    async first() { return sqlite.prepare(sql).get(...args) ?? null; },
    async run() {
      const r = sqlite.prepare(sql).run(...args);
      return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
  };
}
const DB = {
  prepare: (sql) => stmt(sql),
  async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
};
const env = { DB, APP_PASSWORD: "test-password-123" };

const { onRequest } = await import(path.join(ROOT, "functions/api/[[path]].js"));

let cookie = "";
async function call(method, p, body, useCookie = true) {
  const headers = {};
  if (useCookie && cookie) headers.cookie = cookie;
  let payload;
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const request = new Request("http://localhost" + p, { method, headers, body: payload });
  const res = await onRequest({ request, env, params: {} });
  const setCookie = res.headers.get("set-cookie");
  const sessionMatch = setCookie && setCookie.match(/els_session=([^;,]+)/);
  if (sessionMatch && sessionMatch[1]) cookie = "els_session=" + sessionMatch[1];
  let data = null;
  try { data = await res.clone().json(); } catch {}
  const text = await res.clone().text().catch(() => "");
  return { status: res.status, data, text, headers: res.headers };
}

let pass = 0, fail = 0;
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log("  ok  ", name); }
  else { fail++; console.log("  FAIL", name, extra); }
}

console.log("== auth ==");
let r = await call("GET", "/api/overview", undefined, false);
check("no cookie -> 401", r.status === 401, r.status);
r = await call("POST", "/api/login", { password: "wrong" }, false);
check("bad password -> 401", r.status === 401, r.status);
r = await call("POST", "/api/login", { password: "test-password-123" }, false);
check("good password -> 200 + cookie", r.status === 200 && !!cookie, r.status);

console.log("== dashboard / library ==");
r = await call("GET", "/api/overview");
check("overview cards", r.status === 200 && typeof r.data.cards.total === "number" &&
  Array.isArray(r.data.trend7) && r.data.goals, JSON.stringify(r.data).slice(0, 200));
const totalWords = r.data.cards.total;
r = await call("GET", "/api/library");
check("library stages", r.status === 200 && r.data.total === totalWords);
r = await call("GET", "/api/words?per=5&page=1");
check("words list", r.status === 200 && r.data.items.length > 0 && r.data.total === totalWords);
const firstWord = r.data.items[0];
r = await call("GET", `/api/words/${firstWord.id}`);
check("word detail", r.status === 200 && r.data.word === firstWord.word &&
  Array.isArray(r.data.meanings));
r = await call("GET", `/api/search?q=${encodeURIComponent(firstWord.word)}`);
check("search finds word", r.status === 200 && r.data.items.some((w) => w.id === firstWord.id));

console.log("== review / progress ==");
r = await call("GET", "/api/review/overview");
check("review overview", r.status === 200 && typeof r.data.due === "number" &&
  r.data.upcoming.length === 7);
r = await call("GET", "/api/review/queue?limit=5");
check("review queue", r.status === 200 && Array.isArray(r.data.items));
const queueWord = r.data.items[0] || firstWord;
r = await call("POST", "/api/progress", { word_id: queueWord.id, grade: "forgot" });
check("grade forgot -> interval 0, learning",
  r.status === 200 && r.data.progress.interval_days === 0 &&
  r.data.progress.status === "learning", JSON.stringify(r.data));
r = await call("POST", "/api/progress", { word_id: queueWord.id, grade: "good" });
check("grade good -> interval 3", r.status === 200 && r.data.progress.interval_days === 3,
  JSON.stringify(r.data));
r = await call("POST", "/api/progress", { word_id: queueWord.id, grade: "bogus" });
check("bad grade -> 400", r.status === 400);
r = await call("POST", "/api/progress/mark", { word_id: queueWord.id, status: "mastered" });
check("mark mastered", r.status === 200 && r.data.status === "mastered");
r = await call("GET", "/api/review/leech");
check("leech list", r.status === 200 && Array.isArray(r.data.items));

console.log("== favorites / wrong ==");
r = await call("POST", "/api/favorites/toggle", { word_id: firstWord.id });
const favState = r.data.favorite;
check("favorite toggle", r.status === 200 && typeof favState === "boolean");
r = await call("GET", "/api/favorites");
check("favorites list matches toggle",
  r.data.items.some((w) => w.id === firstWord.id) === favState);
await call("POST", "/api/favorites/toggle", { word_id: firstWord.id }); // restore
r = await call("GET", "/api/wrong/summary");
check("wrong summary", r.status === 200 && typeof r.data.active === "number");
r = await call("GET", "/api/wrong?status=active&per=5");
check("wrong list", r.status === 200 && Array.isArray(r.data.items));
if (r.data.items.length) {
  const wid = r.data.items[0].word_id;
  const rr = await call("POST", `/api/wrong/${wid}/resolve`, { action: "restore" });
  check("wrong resolve restore", rr.status === 200 && rr.data.ok);
  const rr2 = await call("POST", `/api/wrong/${wid}/resolve`, { action: "bogus" });
  check("wrong resolve bad action -> 400", rr2.status === 400);
}
r = await call("GET", "/api/wrong/confusions");
check("wrong confusions", r.status === 200 && Array.isArray(r.data.items));

console.log("== test flow ==");
r = await call("GET", "/api/test/options");
check("test options", r.status === 200 && r.data.counts.total > 0 && r.data.types.length === 6);
r = await call("POST", "/api/test/generate",
  { scope: "all", types: ["en2cn", "choice"], count: 5, difficulty: "normal" });
check("test generate", r.status === 200 && r.data.questions.length === 5 && !!r.data.session,
  JSON.stringify(r.data).slice(0, 200));
const session = r.data.session;
const answers = r.data.questions.map((q) => ({
  word_id: q.word_id, type: q.type, answer: q.options ? q.options[0] : "",
}));
r = await call("POST", "/api/test/submit", { session, answers, duration_sec: 30 });
check("test submit graded", r.status === 200 && r.data.total === 5 &&
  typeof r.data.correct === "number" && r.data.items.length === 5,
  JSON.stringify(r.data).slice(0, 200));
r = await call("POST", "/api/test/submit", { session, answers, duration_sec: 30 });
check("duplicate submit -> 409", r.status === 409, r.status);

console.log("== stats / settings / goals ==");
r = await call("GET", "/api/stats/summary");
check("stats summary", r.status === 200 && r.data.total === totalWords);
r = await call("GET", "/api/stats/report?days=7");
check("stats report", r.status === 200 && r.data.daily.length === 7 &&
  r.data.heatmap.length === 84 && r.data.kpi);
r = await call("GET", "/api/settings");
check("settings get", r.status === 200 && r.data.tts_accent && r.data.overview);
r = await call("POST", "/api/settings", { tts_rate: 1.0, tts_accent: "en-US" });
check("settings save", r.status === 200 && r.data.tts_rate === 1 && r.data.tts_accent === "en-US");
r = await call("POST", "/api/settings", { tts_accent: "fr-FR" });
check("settings bad accent -> 400", r.status === 400);
r = await call("GET", "/api/goals");
check("goals get", r.status === 200 && typeof r.data.new_target === "number");
r = await call("POST", "/api/goals", { new_target: 25, review_target: 40 });
check("goals save", r.status === 200 && r.data.new_target === 25);
r = await call("POST", "/api/sessions/heartbeat", { duration_sec: 60 });
check("heartbeat", r.status === 200 && r.data.ok);

console.log("== grammar / phonetics (seeded) ==");
// Seed phonetics + grammar points into the temp DB (old copy has none/few).
{
  const unit = sqlite.prepare("SELECT id FROM units ORDER BY id LIMIT 1").get();
  const stageRow = sqlite.prepare(
    "SELECT t.stage FROM textbooks t JOIN units u ON u.textbook_id=t.id WHERE u.id=?").get(unit.id);
  globalThis.__seedStage = stageRow.stage;
  const ph = [["iː","元音","单元音","sheep"],["ɪ","元音","单元音","ship"],["e","元音","单元音","bed"],
    ["æ","元音","单元音","cat"],["ɑː","元音","单元音","car"],["ɒ","元音","单元音","hot"],
    ["p","辅音","爆破音","pen"],["b","辅音","爆破音","book"],["t","辅音","爆破音","tea"],
    ["d","辅音","爆破音","dog"],["k","辅音","爆破音","cat"],["ɡ","辅音","爆破音","go"]];
  const insPh = sqlite.prepare(
    "INSERT OR IGNORE INTO phonetics(id,symbol,category,sub_category,example_word,example_ipa,example_cn,tip) VALUES (?,?,?,?,?,?,?,?)");
  ph.forEach((x, i) => insPh.run(900001 + i, x[0], x[1], x[2], x[3], "", "", ""));
  const gp = [
    "一般现在时：表示经常发生的动作。结构公式：主语 + 动词原形。例句：I go to school every day.（我每天去学校。）She likes apples.（她喜欢苹果。）易错点：第三人称单数动词要加 s。",
    "be 动词：am is are 的用法。例句：I am a student.（我是一名学生。）He is happy today.（他今天很开心。）They are good friends.（他们是好朋友。）",
    "there be 句型：表示某处有某物。例句：There is a book on the desk.（桌上有一本书。）There are two cats under the tree.（树下有两只猫。）",
    "比较级：形容词比较级加 er。例句：This box is bigger than that one.（这个箱子比那个大。）She runs faster than me.（她跑得比我快。）",
    "现在进行时：正在发生的动作。结构公式：be + 动词ing。例句：I am reading a book now.（我正在读书。）They are playing football.（他们正在踢足球。）",
    "情态动词 can：表示能力。例句：I can swim very well.（我游泳游得很好。）She can speak English.（她会说英语。）",
  ];
  const insGp = sqlite.prepare(
    "INSERT OR IGNORE INTO grammar_points(id,unit_id,content,sort_order) VALUES (?,?,?,?)");
  gp.forEach((c, i) => insGp.run(900001 + i, unit.id, c, 900 + i));
}
const seedStage = globalThis.__seedStage;
r = await call("GET", "/api/grammar/overview");
check("grammar overview", r.status === 200 && r.data.total >= 6 && Array.isArray(r.data.stages),
  JSON.stringify(r.data).slice(0, 200));
r = await call("GET", `/api/grammar?stage=${encodeURIComponent(seedStage)}&per=5`);
check("grammar list parsed", r.status === 200 && r.data.items.length > 0 &&
  typeof r.data.items[0].title === "string" && Array.isArray(r.data.items[0].examples));
r = await call("GET", `/api/grammar/quiz?stage=${encodeURIComponent(seedStage)}&count=6`);
check("grammar quiz generated", r.status === 200 && r.data.items.length > 0 &&
  r.data.items.every((q) => q.options.length === 4 && q.options.includes(q.answer)),
  JSON.stringify(r.data).slice(0, 200));
const gqItems = (r.data.items || []).map((q, i) => ({ correct: i % 2 === 0 }));
r = await call("POST", "/api/grammar/quiz/submit", { items: gqItems, duration_sec: 20 });
check("grammar quiz submit graded", r.status === 200 && r.data.total === gqItems.length &&
  r.data.correct === gqItems.filter((x) => x.correct).length, JSON.stringify(r.data));
r = await call("GET", "/api/grammar/quiz?stage=bogus");
check("grammar quiz bad stage -> 400", r.status === 400);
r = await call("GET", "/api/phonetics");
check("phonetics list", r.status === 200 && r.data.total >= 12 && r.data.groups.length > 0 &&
  r.data.vowels >= 6 && r.data.consonants >= 6, JSON.stringify(r.data).slice(0, 200));
r = await call("GET", "/api/phonetics/quiz?count=5&group=all");
check("phonetics quiz", r.status === 200 && r.data.items.length === 5 &&
  r.data.items.every((q) => q.options.length === 4 && q.options.includes(q.answer)));
r = await call("POST", "/api/phonetics/record", { total: 5, correct: 4, duration_sec: 30 });
check("phonetics record", r.status === 200 && r.data.accuracy === 80);
r = await call("POST", "/api/phonetics/record", { total: 0, correct: 0 });
check("phonetics record total 0 -> 400", r.status === 400);

console.log("== ai (mock Gemini) ==");
delete env.GEMINI_API_KEY; delete env.__fetch;
r = await call("POST", "/api/ai/ask", { text: "apple", mode: "word" });
check("ai no key -> 503", r.status === 503 && /GEMINI_API_KEY/.test(r.data.error || ""), r.status);
env.GEMINI_API_KEY = "test-fake-key";
let seenUrl = "", seenHeaders = null;
env.__fetch = async (url, opts) => {
  seenUrl = String(url); seenHeaders = opts.headers;
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: "apple 是苹果，名词。" }] } }],
  }), { status: 200, headers: { "content-type": "application/json" } });
};
r = await call("POST", "/api/ai/ask", { text: "apple", mode: "word" });
check("ai mock success", r.status === 200 && r.data.engine === "gemini" &&
  /苹果/.test(r.data.intro || ""), JSON.stringify(r.data).slice(0, 200));
check("ai key in header not url", !seenUrl.includes("test-fake-key") &&
  (seenHeaders["x-goog-api-key"] === "test-fake-key" || seenHeaders["X-Goog-Api-Key"] === "test-fake-key"));
env.__fetch = async () => new Response("upstream boom", { status: 500 });
r = await call("POST", "/api/ai/ask", { text: "apple", mode: "word" });
check("ai upstream 500 -> 502 no key leak", r.status === 502 &&
  !JSON.stringify(r.data).includes("test-fake-key"), r.status);
delete env.GEMINI_API_KEY; delete env.__fetch;
r = await call("POST", "/api/ai/ask", { text: "x".repeat(201) });
check("ai too long -> 400", r.status === 400);
r = await call("GET", "/api/ai/dialogues");
check("ai dialogues list", r.status === 200 && r.data.items.length >= 1 && r.data.items[0].turns > 0);
const dlgId = r.data.items[0].id;
r = await call("GET", `/api/ai/dialogues/${dlgId}`);
check("ai dialogue detail", r.status === 200 && Array.isArray(r.data.turns));
r = await call("GET", "/api/ai/dialogues/nope");
check("ai dialogue unknown -> 404", r.status === 404);
r = await call("POST", "/api/ai/dialogue/record", { dialogue_id: dlgId, correct: 3, total: 4 });
check("ai dialogue record", r.status === 200 && r.data.ok && r.data.correct === 3);
r = await call("GET", "/api/ai/advice");
check("ai advice", r.status === 200 && Array.isArray(r.data.items) && r.data.summary &&
  typeof r.data.summary.studied === "number");

console.log("== export / placement / rules / backup ==");
r = await call("GET", "/api/export/words.csv");
check("export words.csv", r.status === 200 && (r.text.charCodeAt(0) === 0xfeff || r.text.startsWith("单词")) &&
  r.text.includes("单词") && (r.headers.get("content-disposition") || "").includes("attachment"),
  r.status);
r = await call("GET", "/api/export/words.anki.txt");
check("export words anki", r.status === 200 && r.text.includes("#separator:tab"));
r = await call("GET", "/api/export/wrong.csv");
check("export wrong.csv", r.status === 200 && r.text.includes("错误次数"));
r = await call("GET", "/api/export/favorites.csv");
check("export favorites.csv", r.status === 200 && r.text.includes("收藏") === false && r.text.includes("单词"));
r = await call("GET", "/api/export/words.csv?stage=bogus");
check("export bad stage -> 400", r.status === 400);
r = await call("GET", `/api/export/print?stage=${encodeURIComponent(seedStage)}&version=en2cn&cols=2&answers=1`);
check("export print data", r.status === 200 && r.data.count > 0 && r.data.groups.length > 0 &&
  r.data.version === "en2cn" && r.data.cols === 2, JSON.stringify(r.data).slice(0, 200));
r = await call("GET", "/api/export/print");
check("export print no scope -> 400", r.status === 400);
r = await call("GET", "/api/placement/questions");
check("placement questions", r.status === 200 && r.data.count > 0 &&
  r.data.items.every((q) => q.options.length === 4), JSON.stringify(r.data).slice(0, 200));
const pAnswers = r.data.items.map((q) => ({ word_id: q.word_id, answer: q.options[0] }));
r = await call("POST", "/api/placement/submit", { answers: pAnswers, duration_sec: 60 });
check("placement submit", r.status === 200 && r.data.total === pAnswers.length &&
  typeof r.data.vocabulary === "number" && r.data.recommend && r.data.detail.length === pAnswers.length,
  JSON.stringify(r.data).slice(0, 300));
r = await call("GET", "/api/rules/summary");
check("rules summary", r.status === 200 && r.data.letters === 26 && r.data.entries > 0,
  JSON.stringify(r.data));
r = await call("GET", "/api/rules");
check("rules data", r.status === 200 && Array.isArray(r.data.chapters) && Array.isArray(r.data.letters));
r = await call("GET", "/api/backup/list");
check("backup list compat", r.status === 200 && Array.isArray(r.data.items) && "keep" in r.data);
r = await call("GET", "/api/backup/export");
check("backup export sql", r.status === 200 && /CREATE TABLE/.test(r.text) &&
  /INSERT INTO/.test(r.text) && (r.headers.get("content-disposition") || "").includes(".sql"),
  r.status + " " + r.text.slice(0, 120));
const backupSql = r.text;
// restore round-trip via raw text body (restore overwrites temp DB with same data)
{
  const headers = { cookie, "content-type": "text/plain" };
  const req = new Request("http://localhost/api/backup/restore",
    { method: "POST", headers, body: backupSql });
  const res = await onRequest({ request: req, env, params: {} });
  const data = await res.json().catch(() => null);
  check("backup restore round-trip", res.status === 200 && data && data.ok && data.words > 0,
    res.status + " " + JSON.stringify(data));
}
r = await call("GET", "/api/overview");
check("data intact after restore", r.status === 200 && r.data.cards.total === totalWords);
for (const p of ["/api/grammar/overview", "/api/phonetics", "/api/ai/advice",
                 "/api/placement/questions", "/api/rules", "/api/export/words.csv",
                 "/api/backup/list"]) {
  r = await call("GET", p, undefined, false);
  check(`no cookie 401 ${p}`, r.status === 401, r.status);
}
r = await call("GET", "/api/nope");
check("unknown route -> 404", r.status === 404);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
