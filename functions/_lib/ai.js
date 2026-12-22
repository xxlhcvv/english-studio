// AI 英语老师：/api/ai/ask 调 Gemini；情景对话与学习建议保留本地逻辑。
// Ported from english-studio api/ai.py + services/tutor.py (build_advice /
// dialogues / record_dialogue / detect_mode). The original tutor answered
// purely from local rules; ask now goes to Gemini, with an exact local
// word-library hit (if any) passed as context and returned in `words` so
// the existing frontend (static/js/ai.js) keeps rendering unchanged.
//
// All handlers return a JSON Response (json()/fail() from util.js), like
// handlers.js / test.js; validation errors throw via abort() and are
// turned into {error} responses by the router.
import {
  USER_ID, json, fail, abort, all, first, run, todayStr, bodyJson,
} from "./util.js";
import DIALOGUES from "./data-dialogues.js";

const MODES = ["word", "grammar", "translate", "correct"];
const TITLES = {
  word: "单词讲解",
  grammar: "语法讲解",
  translate: "翻译助手",
  correct: "拼写与格式检查",
};

const CN_RE = /[\u4e00-\u9fa5]/;
const TOKEN_RE = /[A-Za-z][A-Za-z']*/g;
const GRAMMAR_HINTS = [
  "语法", "时态", "现在时", "过去时", "将来时", "进行时", "完成时",
  "句型", "结构", "用法", "词性", "冠词", "介词", "从句", "复数",
  "比较级", "最高级", "被动", "疑问", "否定", "动词", "名词", "代词", "形容词", "副词",
];
const SENTENCE_STARTERS = new Set([
  "a", "an", "the", "i", "he", "she", "it", "we", "they", "you",
  "this", "that", "these", "those", "my", "his", "her", "there", "please",
]);

// Same guessing rules as tutor.detect_mode().
function detectMode(text) {
  if (CN_RE.test(text))
    return GRAMMAR_HINTS.some((h) => text.includes(h)) ? "grammar" : "translate";
  const tokens = text.match(TOKEN_RE) || [];
  if (!tokens.length) return "translate";
  if (tokens.length === 1) return "word";
  if (tokens.length >= 4 || /[.!?]$/.test(text) ||
      SENTENCE_STARTERS.has(tokens[0].toLowerCase()))
    return "correct";
  if (tokens.length <= 3) return "word";
  return "grammar";
}

// Exact local word-library hit (tutor._lookup_word exact branch + _detail),
// so the frontend word block and the model context share one source.
// Returns null when not found; never fabricates an entry.
async function lookupWordExact(db, text) {
  const row = await first(db, `
    SELECT w.id, w.word, w.ipa, w.pos, w.meaning, w.unit_id,
           u.unit_no, u.title AS unit_title, t.book_name, t.stage
    FROM words w
    JOIN units u ON u.id = w.unit_id
    JOIN textbooks t ON t.id = u.textbook_id
    WHERE lower(w.word) = ? ORDER BY w.id LIMIT 1`, text.trim().toLowerCase());
  if (!row) return null;
  const item = { ...row };
  item.meanings = (await all(db,
    "SELECT cn FROM word_meanings WHERE word_id = ? ORDER BY sort_order", row.id))
    .map((r) => r.cn);
  item.phrases = await all(db,
    "SELECT en, cn FROM phrases WHERE word_id = ? ORDER BY sort_order LIMIT 6", row.id);
  item.similar = [];
  return item;
}

const MODE_PROMPTS = {
  word: "讲解这个英文单词或短语：给出音标、词性、中文释义，并给 1-2 个简单例句（附中文翻译）。",
  grammar: "讲解这个英语语法问题：先讲清规则，再给 1-2 个例句（附中文翻译），最后提醒常见错误。",
  translate: "做翻译：中文输入就译成英文，英文输入就译成中文；先给出译文，再简要说明关键词或句式。",
  correct: "检查并改正这句英文的拼写与语法。第一行只写修改后的完整英文句子（没有错误就原样写出原句），不要加任何标签；从第二行起用中文逐条说明改了哪里、为什么。",
};

function systemPrompt(mode, localWord) {
  let prompt =
    "你是英语老师，面向中国中小学生，用中文讲解，简洁准确，不编造。" +
    "只回答英语学习相关的问题；不确定的内容要说明不确定，不要杜撰释义、音标或出处。" +
    MODE_PROMPTS[mode];
  if (localWord) {
    prompt +=
      "\n本地教材词库中查到该词条目如下，讲解时以它的音标、词性和释义为准，不要与之矛盾：" +
      JSON.stringify({
        word: localWord.word, ipa: localWord.ipa, pos: localWord.pos,
        meaning: localWord.meaning, meanings: localWord.meanings,
        phrases: localWord.phrases,
        stage: localWord.stage, book_name: localWord.book_name,
        unit_no: localWord.unit_no, unit_title: localWord.unit_title,
      });
  } else {
    prompt += "\n本地教材词库中没有查到对应条目，不要声称释义来自本地教材词库。";
  }
  return prompt;
}

// correct 模式：corrected 取模型文本首行（已在 prompt 中要求首行即改后句），
// 清掉可能的标签/列表符号/代码围栏；拿不到可用首行时回退到原句。
function extractCorrected(modelText, original) {
  const lines = modelText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (const raw of lines) {
    if (/^```/.test(raw)) continue;
    const line = raw
      .replace(/^(?:[-*•]|\d+[.、)])\s*/, "")
      .replace(/^(?:修改后|改正后|正确句子|corrected(?: sentence)?)\s*[:：]\s*/i, "")
      .replace(/^\*\*(.+)\*\*$/, "$1")
      .replace(/^["“](.+)["”]$/, "$1")
      .trim();
    if (!line) continue;
    // A bare label line ("修改后的句子是：") is not the sentence itself.
    if (/[:：]$/.test(line) && CN_RE.test(line)) continue;
    return line;
  }
  return original;
}

export async function aiAsk(db, request, env) {
  const data = await bodyJson(request);
  const text = String(data.text ?? "").trim();
  const rawMode = String(data.mode ?? "auto").trim();
  if (!text) abort(400, "请输入要查询的内容");
  // Python len() counts code points; [...text] matches that, .length does not.
  if ([...text].length > 200) abort(400, "内容过长，请控制在 200 个字符以内");
  const mode = MODES.includes(rawMode) ? rawMode : detectMode(text);

  const apiKey = String(env?.GEMINI_API_KEY ?? "").trim();
  if (!apiKey)
    return fail(503, "AI 老师未配置：服务端未设置 GEMINI_API_KEY，请先在 Cloudflare 环境变量中配置 GEMINI_API_KEY 后再使用");

  // Local exact hit only for short English input (word / phrase / translate);
  // a sentence or Chinese question cannot be a words-table entry. Lookup is
  // best-effort context: a DB hiccup must not block the Gemini answer.
  let localWord = null;
  if (db && !CN_RE.test(text) && (text.match(TOKEN_RE) || []).length <= 3) {
    try { localWord = await lookupWordExact(db, text); }
    catch (err) { console.error("aiAsk local word lookup failed", err); }
  }

  const model = String(env?.GEMINI_MODEL || "gemini-3.5-flash-lite").trim() ||
    "gemini-3.5-flash-lite";
  // fetch is injectable for tests: env.__fetch (mock) wins, else global fetch.
  const doFetch = env?.__fetch || globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let resp;
  try {
    resp = await doFetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        // Key goes in the header only, never in the URL query string.
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt(mode, localWord) }] },
          contents: [{ role: "user", parts: [{ text }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 800 },
        }),
        signal: controller.signal,
      });
  } catch (err) {
    const timedOut = err && (err.name === "AbortError" || err.name === "TimeoutError");
    return fail(502, timedOut
      ? "AI 服务请求超时，请稍后再试"
      : "AI 服务请求失败（网络错误），请稍后再试");
  } finally {
    clearTimeout(timer);
  }

  const status = resp?.status ?? (resp?.ok ? 200 : 0);
  if (status !== 200) {
    // Surface Google's error message (never the key) so a bad key / quota /
    // model problem is diagnosable from the page instead of a bare 502.
    let detail = "";
    try {
      const errPayload = await resp.json();
      detail = String(errPayload?.error?.message || errPayload?.error?.status || "").slice(0, 200);
    } catch { /* non-JSON upstream body: status alone is enough */ }
    console.error("aiAsk upstream error", status, detail);
    return fail(502, `AI 服务暂时不可用（上游返回 ${status || "未知状态"}${detail ? "：" + detail : ""}），请稍后再试`);
  }

  let payload;
  try { payload = await resp.json(); }
  catch { return fail(502, "AI 服务返回了无法解析的内容，请稍后再试"); }
  const modelText = (payload?.candidates?.[0]?.content?.parts || [])
    .map((p) => (typeof p?.text === "string" ? p.text : ""))
    .join("")
    .trim();
  if (!modelText)
    return fail(502, "AI 服务未返回可用内容，请换个问法再试");

  const base = {
    title: TITLES[mode],
    intro: modelText,
    mode,
    engine: "gemini",
    words: localWord ? [localWord] : [],
    phrases: [],
    items: [],
    similar: [],
  };
  if (mode === "translate")
    base.direction = CN_RE.test(text) ? "cn2en" : "en2cn";
  if (mode === "correct") {
    // Keep the original correct-block fields so the frontend never breaks,
    // even when the model only returns plain text.
    base.original = text;
    base.corrected = extractCorrected(modelText, text);
    base.suggestions = [];
    base.spelling = [];
    base.note = "由 Gemini AI 生成，请结合课本核对；深度语法请结合语法课堂确认。";
  }
  return json(base);
}

// ---------------- 情景对话（本地数据，tutor.list_dialogues 等） ----------------

export function aiDialogues() {
  return json({
    items: DIALOGUES.map((d) => ({
      id: d.id,
      title: d.title,
      desc: d.desc || "",
      level: d.level || "",
      icon: d.icon || "ai",
      turns: (d.turns || []).length,
    })),
  });
}

export function aiDialogue(id) {
  const data = DIALOGUES.find((d) => d.id === id);
  if (!data) abort(404, "对话场景不存在");
  return json(data);
}

// Python int() semantics for record_dialogue: "3" ok, 3.7 truncates,
// null / "3.5" / non-numeric raise.
function toPyInt(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^[+-]?\d+$/.test(value.trim()))
    return parseInt(value.trim(), 10);
  abort(400, "correct / total 必须是数字");
}

export async function aiDialogueRecord(db, request) {
  const data = await bodyJson(request);
  const dialogueId = data.dialogue_id;
  // Validation order and messages match tutor.record_dialogue / api/ai.py:
  // unknown dialogue is a 400 here (the GET detail route is the 404 one).
  if (!DIALOGUES.some((d) => d.id === dialogueId)) abort(400, "对话场景不存在");
  const total = toPyInt("total" in data ? data.total : 0);
  const correctRaw = toPyInt("correct" in data ? data.correct : 0);
  if (total <= 0 || total > 50) abort(400, "题目数量不合法");
  const correct = Math.max(0, Math.min(total, correctRaw));
  await run(db,
    "INSERT INTO test_records(user_id, mode, total, correct) VALUES (?,?,?,?)",
    USER_ID, "dialogue", total, correct);
  return json({ ok: true, dialogue_id: dialogueId, correct, total });
}

// ---------------- 学习建议（tutor.build_advice 本地移植） ----------------

export async function aiAdvice(db) {
  const today = todayStr(); // Asia/Shanghai, not localtime
  const count = async (sql, ...args) =>
    Number((await first(db, sql, ...args))?.c || 0);

  const due = await count(`SELECT COUNT(*) AS c FROM user_word_progress
    WHERE user_id = ? AND next_review IS NOT NULL
      AND date(next_review) <= ?`, USER_ID, today);
  const fuzzy = await count(
    "SELECT COUNT(*) AS c FROM user_word_progress WHERE user_id = ? AND status = 'fuzzy'",
    USER_ID);
  const wrong = await count(
    "SELECT COUNT(*) AS c FROM wrong_words WHERE user_id = ? AND resolved = 0",
    USER_ID);
  const studied = await count(
    "SELECT COUNT(*) AS c FROM user_word_progress WHERE user_id = ?", USER_ID);
  const todayWords = await count(`SELECT COALESCE(SUM(words_studied), 0) AS c
    FROM study_sessions WHERE user_id = ? AND day = ?`, USER_ID, today);
  const goals = await first(db,
    "SELECT new_target, review_target FROM daily_goals WHERE user_id = ?", USER_ID);
  const newTarget = goals ? goals.new_target : 20;
  const reviewTarget = goals ? goals.review_target : 30;
  const tests = await first(db, `SELECT COUNT(*) AS n,
      COALESCE(SUM(correct), 0) AS c, COALESCE(SUM(total), 0) AS t
    FROM test_records WHERE user_id = ?`, USER_ID) || { n: 0, c: 0, t: 0 };
  const accuracy = tests.t
    ? Math.round((tests.c * 100.0 / tests.t) * 10) / 10
    : null;

  const stageRows = await all(db, `
    SELECT t.stage, COUNT(w.id) AS total,
           COALESCE(SUM(CASE WHEN p.status = 'mastered' THEN 1 ELSE 0 END), 0) AS mastered,
           COALESCE(SUM(CASE WHEN p.word_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS studied
    FROM textbooks t
    JOIN units u ON u.textbook_id = t.id
    JOIN words w ON w.unit_id = u.id
    LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
    GROUP BY t.stage`, USER_ID);
  let weakest = null;
  for (const r of stageRows) {
    if (!r.studied) continue;
    const rate = r.total ? r.mastered * 1.0 / r.total : 0;
    if (!weakest || rate < weakest.rate)
      weakest = { stage: r.stage, rate, studied: r.studied, total: r.total };
  }

  const items = [];
  if (!studied) {
    items.push({
      icon: "book", tone: "brand",
      title: "从第一组单词开始",
      desc: "词库已按小学 / 初中 / 高中教材整理好，先学 10 个词建立学习记录，随后首页与本页都会给出针对性的安排。",
      href: "/words", label: "开始学习",
    });
  } else {
    if (due) items.push({
      icon: "loop", tone: "warn",
      title: `有 ${due} 个单词到了复习时间`,
      desc: "间隔重复的复习惯性比学新词更重要，今天先清掉到期的单词，记忆会更牢。",
      href: "/review", label: "去复习",
    });
    if (wrong) items.push({
      icon: "wrong", tone: "bad",
      title: `错题本还有 ${wrong} 个待巩固`,
      desc: "这些词至少错了一次，重新做对并标记掌握后才会移出待巩固列表。",
      href: "/wrong", label: "查看错题",
    });
    if (todayWords < newTarget) items.push({
      icon: "book", tone: "info",
      title: `今日新词进度 ${todayWords} / ${newTarget}`,
      desc: `距离今天的目标还差 ${newTarget - todayWords} 个单词，可以在单词学习中按单元继续。`,
      href: "/words", label: "学新词",
    });
    if (accuracy !== null && accuracy < 70) items.push({
      icon: "test", tone: "warn",
      title: `测试正确率 ${accuracy.toFixed(1)}%，偏低`,
      desc: "建议先把错题对应的单元过一遍，再做一次英译中与听音辨词，先保证认识再追求速度。",
      href: "/test", label: "做测试",
    });
    if (weakest && weakest.rate < 0.5) items.push({
      icon: "target", tone: "info",
      title: `${weakest.stage}阶段的掌握率最低（${(weakest.rate * 100).toFixed(1)}%）`,
      desc: `已学 ${weakest.studied} / ${weakest.total} 词，优先复习这个学段可以更快提升整体掌握率。`,
      href: "/words?stage=" + weakest.stage, label: "去复习",
    });
    if (fuzzy >= 5) items.push({
      icon: "phonetic", tone: "info",
      title: `有 ${fuzzy} 个词标记为「不熟」`,
      desc: "可以先做音标听辨，把发音和拼写对应起来，再回来背这些词会轻松很多。",
      href: "/phonetics", label: "音标训练",
    });
  }
  if (!items.length) items.push({
    icon: "check", tone: "ok",
    title: "今日安排已经完成",
    desc: "目标内的新词与复习都已完成，可以自由探索语法课堂，或和 AI 老师做一次情景对话。",
    href: "/grammar", label: "去语法课堂",
  });

  return json({
    items: items.slice(0, 5),
    summary: {
      due, wrong, fuzzy, studied,
      today_words: todayWords, new_target: newTarget,
      review_target: reviewTarget, accuracy,
      tests: tests.n,
    },
  });
}
