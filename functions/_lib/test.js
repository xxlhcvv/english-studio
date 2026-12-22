// Word test: question generation + server-side grading, ported from api/test.py.
import { all, first, run, json, abort, bodyJson, USER_ID} from "./util.js";
import { recordReview, recordTestCorrect} from "./srs.js";

const TYPES = {
en2cn: "英译中", cn2en: "中译英", spell: "单词拼写",
choice: "选择题", listen: "听音辨词", dictation: "纯听写",
};
const INPUT_TYPES = ["cn2en", "spell", "dictation"];
const OPTION_COUNT = { easy: 3, normal: 4, hard: 5};

const CANDIDATE_SQL = `
SELECT w.id, w.word, w.ipa, w.pos, w.meaning, w.unit_id,
u.title AS unit_title, t.book_name, t.stage
FROM words w JOIN units u ON u.id = w.unit_id
JOIN textbooks t ON t.id = u.textbook_id
LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id =?
LEFT JOIN favorites f ON f.word_id = w.id AND f.user_id =?
LEFT JOIN wrong_words ww ON ww.word_id = w.id AND ww.user_id =?
WHERE w.meaning <> ''`;

const normEn = (s) => (s || "").toLowerCase().replace(/[^a-z0-9']/g, "").trim();
const normCn = (s) => (s || "").replace(/[\s，。；、,.;:!?！？"'“”‘’()（）[\]\-—_/]/g, "");
const CN_SPLIT = /[;；,，、/|]/;

function senses(meanings) {
const out = [], seen = new Set();
for (const m of meanings) {
for (const part of (m || "").split(CN_SPLIT)) {
const p = normCn(part);
if (p &&!seen.has(p)) { seen.add(p); out.push(p);}
}
const whole = normCn(m);
if (whole &&!seen.has(whole)) { seen.add(whole); out.push(whole);}
}
return out;
}
function matchCn(answer, meanings, strict = false) {
const a = normCn(answer);
if (!a) return false;
const wholes = meanings.map(normCn).filter(Boolean);
if (wholes.includes(a)) return true;
if (strict) return false;
if (a.length >= 2) for (const s of senses(meanings)) if (s.includes(a)) return true;
return false;
}
const matchEn = (answer, word) => {
const a = normEn(answer).replace(/ /g, "");
return!!a && a === normEn(word).replace(/ /g, "");
};
function posInt(value, msg) {
const n = Number(value);
if (!Number.isInteger(n) || n <= 0) abort(400, msg);
return n;
}
function scopeWhere(scope, data) {
switch (scope) {
case "all": return ["", [], "全部词库"];
case "primary": return [" AND t.stage =?", ["小学"], "小学英语"];
case "junior": return [" AND t.stage =?", ["初中"], "初中英语"];
case "senior": return [" AND t.stage =?", ["高中"], "高中英语"];
case "book":
if (!data.book_id) abort(400, "选择册次时缺少 book_id");
return [" AND t.id =?", [posInt(data.book_id, "book_id 必须是正整数")], "指定册次"];
case "unit":
if (!data.unit_id) abort(400, "选择单元时缺少 unit_id");
return [" AND w.unit_id =?", [posInt(data.unit_id, "unit_id 必须是正整数")], "指定单元"];
case "studied": return [" AND p.word_id IS NOT NULL", [], "已学习单词"];
case "unmastered": return [" AND p.word_id IS NOT NULL AND p.status <> 'mastered'", [], "未掌握单词"];
case "favorite": return [" AND f.word_id IS NOT NULL", [], "收藏单词"];
case "wrong": return [" AND ww.word_id IS NOT NULL AND ww.resolved = 0", [], "错题单词"];
default: abort(400, "未知的测试范围");
}
}
function editDistance(a, b) {
if (a === b) return 0;
let prev = Array.from({ length: b.length + 1}, (_, i) => i);
for (let i = 1; i <= a.length; i++) {
const cur = [i];
for (let j = 1; j <= b.length; j++)
cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1]!== b[j - 1]? 1: 0)));
prev = cur;
}
return prev[b.length];
}
const ipaKey = (s) => (s || "").toLowerCase().replace(/[\s/ˈˌː()]/g, "");
const shuffle = (arr) => {
const a = [...arr];
for (let i = a.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[a[i], a[j]] = [a[j], a[i]];
}
return a;
};
const sample = (arr, n) => shuffle(arr).slice(0, n);
const choice = (arr) => arr[Math.floor(Math.random() * arr.length)];

function pickOptions(correctValue, pool, key, need, excludeMeaning = null, prefer = null) {
const norm = key === "meaning"? normCn: normEn;
const seen = new Set([norm(correctValue)]);
const out = [];
let shuffled = shuffle(pool);
if (prefer) {
const want = new Set([...prefer].map((p) => p.toLowerCase()));
shuffled.sort((a, b) => (want.has((a.word || "").toLowerCase())? 0: 1) -
(want.has((b.word || "").toLowerCase())? 0: 1));
}
for (const relax of [false, true]) {
for (const w of shuffled) {
if (out.length >= need) return out;
const val = key === "meaning"? w.meaning: w.word;
const nv = norm(val);
if (!nv || seen.has(nv)) continue;
if (!relax && excludeMeaning && normCn(w.meaning) === excludeMeaning) continue;
seen.add(nv);
out.push(val);
}
if (!excludeMeaning) break;
}
return out;
}
function pickListenOptions(word, pool, need) {
const target = ipaKey(word.ipa);
const seen = new Set([normEn(word.word)]);
const excludeCn = normCn(word.meaning);
let cands = pool.filter((w) => w.id!== word.id && w.ipa);
if (target) {
cands = shuffle(cands).sort((a, b) =>
editDistance(target, ipaKey(a.ipa)) - editDistance(target, ipaKey(b.ipa)));
}
const out = [];
for (const w of cands) {
const nv = normEn(w.word);
if (!nv || seen.has(nv)) continue;
if (excludeCn && normCn(w.meaning) === excludeCn) continue;
seen.add(nv);
out.push(w.word);
if (out.length >= need) return out;
}
if (out.length < need)
out.push(...pickOptions(word.word, pool, "word", need - out.length, excludeCn));
return out;
}
async function confusionMap(db) {
const out = {};
for (const r of await all(db, `SELECT word_id, wrong_answer FROM wrong_words
WHERE user_id =? AND resolved = 0`, USER_ID)) {
const raw = (r.wrong_answer || "").split(" · ")[0].trim().toLowerCase();
if (raw) (out[r.word_id] ||= new Set()).add(raw);
}
return out;
}
function buildQuestion(word, qtype, pool, difficulty, qid, prefer) {
const need = OPTION_COUNT[difficulty] || 4;
const q = { qid, word_id: word.id, type: qtype, type_name: TYPES[qtype],
book_name: word.book_name, unit_title: word.unit_title};
const sub = [word.ipa? `/${word.ipa}/`: "", word.pos].filter(Boolean).join(" ");
if (qtype === "en2cn") {
q.prompt = word.word; q.sub = sub;
q.options = shuffle([word.meaning,
...pickOptions(word.meaning, pool, "meaning", need - 1, null, prefer)]);
} else if (qtype === "choice") {
q.prompt = word.meaning; q.sub = word.pos;
q.options = shuffle([word.word,
...pickOptions(word.word, pool, "word", need - 1, normCn(word.meaning), prefer)]);
} else if (qtype === "listen") {
q.prompt = "听发音，选出你听到的单词"; q.speak = word.word;
q.options = shuffle([word.word,...pickListenOptions(word, pool, need - 1)]);
} else if (qtype === "dictation") {
q.prompt = "纯听写：听发音，写出完整单词"; q.speak = word.word;
} else {
q.prompt = word.meaning; q.sub = word.pos;
if (qtype === "spell") {
const letters = word.word.length;
if (difficulty === "easy")
q.hint = letters <= 1? "共 1 个字母"
: `${word.word[0]} ${"_ ".repeat(letters - 1)}· 共 ${letters} 个字母`;
else if (difficulty === "normal") q.hint = `共 ${letters} 个字母`;
else q.hint = "";
}
}
return q;
}

export async function testOptions(db) {
const counts = {};
counts.total = (await first(db,
"SELECT COUNT(*) AS c FROM words WHERE meaning <> ''")).c;
for (const [key, stage] of [["primary", "小学"], ["junior", "初中"], ["senior", "高中"]])
counts[key] = (await first(db, `SELECT COUNT(*) AS c FROM words w
JOIN units u ON u.id = w.unit_id JOIN textbooks t ON t.id = u.textbook_id
WHERE t.stage =? AND w.meaning <> ''`, stage)).c;
counts.studied = (await first(db, `SELECT COUNT(*) AS c FROM user_word_progress p
JOIN words w ON w.id = p.word_id WHERE p.user_id =?`, USER_ID)).c;
counts.unmastered = (await first(db, `SELECT COUNT(*) AS c FROM user_word_progress p
JOIN words w ON w.id = p.word_id WHERE p.user_id =? AND p.status <> 'mastered'`,
USER_ID)).c;
counts.favorite = (await first(db,
"SELECT COUNT(*) AS c FROM favorites WHERE user_id =?", USER_ID)).c;
counts.wrong = (await first(db,
"SELECT COUNT(*) AS c FROM wrong_words WHERE user_id =? AND resolved = 0", USER_ID)).c;
const tests = await first(db, `SELECT COUNT(*) AS n,
COALESCE(AVG(CAST(correct AS REAL) / total), 0) AS acc
FROM test_records WHERE user_id =? AND total > 0`, USER_ID);
return json({
counts,
history: { count: tests.n, accuracy: Math.round((tests.acc || 0) * 1000) / 10},
types: Object.entries(TYPES).map(([key, name]) => ({ key, name})),
});
}

export async function testGenerate(db, request) {
const data = await bodyJson(request);
const scope = data.scope || "all";
const types = (data.types || []).filter((t) => t in TYPES);
if (!types.length) abort(400, "请至少选择一种题型");
const countRaw = Number(data.count || 10);
if (!Number.isFinite(countRaw)) abort(400, "参数必须是数字");
const count = Math.max(3, Math.min(50, Math.trunc(countRaw)));
const difficulty = data.difficulty in OPTION_COUNT? data.difficulty: "normal";
const [where, args, scopeLabel] = scopeWhere(scope, data);

let pool = await all(db, CANDIDATE_SQL + where + " ORDER BY w.id",
USER_ID, USER_ID, USER_ID,...args);
if (!pool.length) abort(400, "该范围下没有可用单词，请换一个范围");
if (difficulty === "easy") {
const short = pool.filter((w) => w.word.length <= 8);
if (short.length >= Math.min(count, 3)) pool = short;
} else if (difficulty === "hard") {
const long = pool.filter((w) => w.word.length >= 6);
if (long.length >= Math.min(count, 3)) pool = long;
}
const picked = sample(pool, Math.min(count, pool.length));
const allowedTypes = (w) => {
if (w.word.trim().includes(" ")) {
const allowed = types.filter((t) =>!INPUT_TYPES.includes(t));
return allowed.length? allowed: ["choice"];
}
return types;
};
const seq = picked.map((w) => choice(allowedTypes(w)));

let distractPool = pool;
if (pool.length < 12) {
const stageName = pool[0]?.stage;
if (stageName)
distractPool = await all(db, CANDIDATE_SQL + " AND t.stage =?",
USER_ID, USER_ID, USER_ID, stageName);
if (distractPool.length < 12)
distractPool = await all(db, CANDIDATE_SQL, USER_ID, USER_ID, USER_ID);
}
const confusions = await confusionMap(db);
const questions = picked.map((w, i) =>
buildQuestion(w, seq[i], distractPool, difficulty, i + 1, confusions[w.id]));

await run(db, `DELETE FROM test_sessions
WHERE created_at < datetime('now','-7 days','+8 hours')`);
const token = crypto.randomUUID().replace(/-/g, "");
const payload = questions.map((q) => ({ qid: q.qid, word_id: q.word_id,
type: q.type, options: q.options || []}));
await run(db, `INSERT INTO test_sessions(id, user_id, total, payload) VALUES (?,?,?,?)`,
token, USER_ID, questions.length, JSON.stringify(payload));
return json({
questions, count: questions.length, session: token, scope: scopeLabel,
difficulty, types: types.map((t) => TYPES[t]),
});
}

export async function testSubmit(db, request) {
const data = await bodyJson(request);
const answers = data.answers;
const token = data.session;
if (!token) abort(400, "缺少试卷编号，请重新出题后再提交");
if (!Array.isArray(answers) ||!answers.length) abort(400, "没有可提交的答案");
if (answers.length > 60) abort(400, "单次提交的题目过多");
const durRaw = Number(data.duration_sec || 0);
if (!Number.isFinite(durRaw)) abort(400, "参数必须是数字");
const duration = Math.max(0, Math.min(7200, Math.trunc(durRaw)));

const sess = await first(db, `SELECT id, total, payload, submitted, correct
FROM test_sessions WHERE id =? AND user_id =?`, token, USER_ID);
if (!sess) abort(400, "试卷不存在或已过期，请重新出题");
if (sess.submitted) return json({ error: "这份试卷已经提交过了，请重新出题"}, 409);
let payload;
try { payload = JSON.parse(sess.payload);}
catch { abort(400, "试卷数据损坏，请重新出题");}
const allowed = {};
for (const q of payload)
allowed[Number(q.word_id)] = { type: q.type, options: q.options || []};
if (answers.length!== payload.length) abort(400, "答案数量与试卷不符，请重新出题");

const ids = [];
for (const a of answers) {
const wid = Number(a?.word_id);
if (!Number.isInteger(wid)) abort(400, "题目数据不合法");
if (!(wid in allowed)) abort(400, "提交的题目不属于这份试卷");
if (a.type!== allowed[wid].type) abort(400, "题型与试卷不符");
ids.push(wid);
}
if (new Set(ids).size!== ids.length) abort(400, "同一道题重复提交");

const uniq = [...new Set(ids)].sort((a, b) => a - b);
const ph = uniq.map(() => "?").join(",");
const words = {};
for (const r of await all(db, `
SELECT w.id, w.word, w.ipa, w.pos, w.meaning, w.unit_id,
u.title AS unit_title, t.book_name, t.stage
FROM words w JOIN units u ON u.id = w.unit_id
JOIN textbooks t ON t.id = u.textbook_id WHERE w.id IN (${ph})`,...uniq))
words[r.id] = r;
const meanings = {};
for (const r of await all(db, `SELECT word_id, cn FROM word_meanings
WHERE word_id IN (${ph}) ORDER BY sort_order`,...uniq))
(meanings[r.word_id] ||= []).push(r.cn);

const items = [];
let correctN = 0;
const wrongWords = [], rightWords = [];
for (const a of answers) {
const wid = Number(a.word_id);
const qtype = allowed[wid].type;
const hasOptions = allowed[wid].options.length > 0;
const word = words[wid];
if (!word) abort(400, "题目中的单词不存在");
const ans = String(a.answer || "").trim().slice(0, 120);
const pool = [word.meaning,...(meanings[wid] || [])];
let correctAnswer, ok;
if (qtype === "en2cn") {
correctAnswer = word.meaning;
ok = matchCn(ans, pool, hasOptions);
} else {
correctAnswer = word.word;
ok = matchEn(ans, word.word);
}
if (ok) { correctN++; rightWords.push(wid);}
else wrongWords.push([wid, qtype, ans]);
items.push({
word_id: wid, word: word.word, ipa: word.ipa, pos: word.pos,
meaning: word.meaning, book_name: word.book_name, unit_title: word.unit_title,
type: qtype, type_name: TYPES[qtype], user_answer: ans,
correct_answer: correctAnswer, correct: ok,
});
}

const upd = await run(db, `UPDATE test_sessions
SET submitted = 1, correct =?, duration_sec =? WHERE id =? AND submitted = 0`,
correctN, duration, token);
if (!upd.meta?.changes)
return json({ error: "这份试卷已经提交过了，请重新出题"}, 409);

const mode = [...new Set(answers.map((a) => a.type).filter((t) => t in TYPES))].sort().join(",");
await run(db, `INSERT INTO test_records(user_id, mode, total, correct, duration_sec)
VALUES (?,?,?,?,?)`, USER_ID, mode, items.length, correctN, duration);

for (const [wid, qtype, ans] of wrongWords) {
await recordReview(db, wid, "forgot", false);
await run(db, `UPDATE wrong_words SET wrong_answer =?, source = 'test'
WHERE user_id =? AND word_id =?`,
`${ans || "（未作答）"} · ${TYPES[qtype]}`, USER_ID, wid);
}
for (const wid of rightWords) await recordTestCorrect(db, wid);

const total = items.length;
return json({
total, correct: correctN, wrong: total - correctN,
accuracy: Math.round(correctN * 1000 / total) / 10,
duration_sec: duration, items, wrong_added: wrongWords.length,
});
}
