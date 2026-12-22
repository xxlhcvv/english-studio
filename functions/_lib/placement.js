// Vocabulary placement test: stratified sampling by stage, vocabulary
// estimate and recommended starting book. Ported from api/placement.py;
// logic and response fields match the Flask version. Both functions return
// plain objects for the route to jsonify.
import { all, first, run, abort, bodyJson, USER_ID} from "./util.js";

const STAGE_PLAN = [["小学", 9], ["初中", 8], ["高中", 7]];
const STAGE_ORDER = ["小学", "初中", "高中"];

function normCn(s) {
return String(s || "").replace(
/[\s，。；、,.;:!?！？"'“”‘’()（）[\]\-—_/]/g, "");
}

function shuffle(arr) {
for (let i = arr.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[arr[i], arr[j]] = [arr[j], arr[i]];
}
return arr;
}

// random.sample(rows, k): k distinct items, random order.
function sample(rows, k) {
return shuffle([...rows]).slice(0, k);
}

// Python round(): half-to-even, unlike Math.round's half-up. Matters at
// exact.5 boundaries, e.g. rate 6.25 -> 6.2, vocabulary 125 -> 120.
function pyRound(x) {
const floor = Math.floor(x);
const diff = x - floor;
if (diff > 0.5) return floor + 1;
if (diff < 0.5) return floor;
return floor % 2 === 0? floor: floor + 1;
}
const pyRound1 = (x) => pyRound(x * 10) / 10;

export async function placementQuestions(db) {
const stageWords = {};
for (const stage of STAGE_ORDER) {
stageWords[stage] = await all(db, `
SELECT w.id, w.word, w.ipa, w.pos, w.meaning
FROM words w
JOIN units u ON u.id = w.unit_id
JOIN textbooks t ON t.id = u.textbook_id
WHERE t.stage =? AND w.meaning <> ''
`, stage);
}

const allMeanings = [];
for (const rows of Object.values(stageWords)) {
for (const r of rows) allMeanings.push(r.meaning);
}

const items = [];
for (const [stage, want] of STAGE_PLAN) {
const rows = stageWords[stage] || [];
if (rows.length < 6) continue;
const pool = [...new Set(rows.map((r) => r.meaning))];
for (const r of sample(rows, Math.min(want, rows.length))) {
const options = [r.meaning];
const cands = pool.filter((m) => normCn(m)!== normCn(r.meaning));
shuffle(cands);
options.push(...cands.slice(0, 3));
if (options.length < 4) {
const extra = allMeanings.filter(
(m) => options.every((x) => normCn(m)!== normCn(x)));
shuffle(extra);
options.push(...extra.slice(0, 4 - options.length));
}
if (options.length < 4) continue;
shuffle(options);
items.push({ qid: items.length + 1, word_id: r.id, word: r.word,
ipa: r.ipa, pos: r.pos, stage, options});
}
}

if (!items.length) abort(400, "词库数据不足，暂时无法定级");
shuffle(items);
items.forEach((item, i) => { item.qid = i + 1;});
return { items, count: items.length,
stages: STAGE_PLAN.map(([stage, count]) => ({ stage, count}))};
}

// Python int(value) for JSON inputs: "12" and 12.9 pass, "1.5"/None fail.
function pyInt(value) {
if (typeof value === "boolean") return value? 1: 0;
if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
if (typeof value === "string" && /^[+-]?\d+$/.test(value.trim())) {
return parseInt(value.trim(), 10);
}
return null;
}

export async function placementSubmit(db, request) {
const data = await bodyJson(request);
const answers = data.answers;
if (!Array.isArray(answers) ||!answers.length) abort(400, "没有可提交的答案");
if (answers.length > 60) abort(400, "单次提交的题目过多");
const durationRaw = pyInt(data.duration_sec || 0);
if (durationRaw === null) abort(400, "参数必须是数字");
const duration = Math.max(0, Math.min(7200, durationRaw));

const parsed = answers.map((a) => {
const wid = a && typeof a === "object"? pyInt(a.word_id): null;
if (wid === null) abort(400, "题目数据不合法");
return { wid, answer: a.answer};
});
const ids = [...new Set(parsed.map((p) => p.wid))].sort((a, b) => a - b);
const ph = ids.map(() => "?").join(",");
const rows = await all(db, `
SELECT w.id, w.word, w.ipa, w.meaning, t.stage
FROM words w JOIN units u ON u.id = w.unit_id
JOIN textbooks t ON t.id = u.textbook_id
WHERE w.id IN (${ph})
`,...ids);
const words = new Map(rows.map((r) => [r.id, r]));

const stats = new Map();
const detail = [];
let correctN = 0;
for (const { wid, answer: rawAnswer} of parsed) {
if (!words.has(wid)) continue;
const w = words.get(wid);
const answer = String(rawAnswer || "").trim();
const ok = Boolean(answer) && normCn(answer) === normCn(w.meaning);
if (!stats.has(w.stage)) {
stats.set(w.stage, { stage: w.stage, total: 0, correct: 0});
}
const st = stats.get(w.stage);
st.total += 1;
if (ok) { st.correct += 1; correctN += 1;}
detail.push({ word: w.word, ipa: w.ipa, meaning: w.meaning,
stage: w.stage, your_answer: answer, correct: ok});
}

const stageTotals = {};
for (const r of await all(db, `
SELECT t.stage, COUNT(*) AS n FROM words w
JOIN units u ON u.id = w.unit_id
JOIN textbooks t ON t.id = u.textbook_id
GROUP BY t.stage
`)) stageTotals[r.stage] = r.n;

const stageList = [];
let vocabulary = 0;
const orderedStages = [...STAGE_ORDER,
...[...stats.keys()].filter((s) =>!STAGE_ORDER.includes(s))];
for (const stage of orderedStages) {
const st = stats.get(stage);
if (!st ||!st.total) continue;
const rate = st.correct / st.total;
const totalWords = stageTotals[stage] || 0;
const estimate = rate * totalWords;
vocabulary += estimate;
stageList.push({ stage, total: st.total, correct: st.correct,
rate: pyRound1(rate * 100), words_total: totalWords,
estimate: pyRound(estimate / 10) * 10});
}

if (!stageList.length) abort(400, "没有有效的答题记录");

let startStage = null, reason = "";
for (const entry of stageList) {
if (entry.rate < 60) {
startStage = entry.stage;
reason = `该学段正确率 ${pyRound(entry.rate)}%，从这一册开始补最稳`;
break;
}
}
if (startStage === null) {
startStage = stageList[stageList.length - 1].stage;
reason = "三个学段都达到 60%，建议从最高学段开始扩展词汇";
}

const book = await first(db, `SELECT id, book_name, stage FROM textbooks
WHERE stage =? ORDER BY sort_order LIMIT 1`, startStage);

await run(db, `INSERT INTO test_records(user_id, mode, total, correct, duration_sec)
VALUES (?,?,?,?,?)`,
USER_ID, "placement", detail.length, correctN, duration);

return {
total: detail.length,
correct: correctN,
accuracy: detail.length? pyRound1(correctN * 100 / detail.length): 0,
vocabulary: pyRound(vocabulary / 10) * 10,
stage_stats: stageList,
recommend: { stage: startStage, reason,
book_id: book? book.id: null,
book_name: book? book.book_name: startStage},
detail,
};
}
