// /api/* router. All routes except POST /api/login require a valid session.
import {
  json, fail, HttpError, isAuthed, isDemo, makeSession, sessionCookie, clearCookie,
  demoCookie, clearDemoCookie, safeEqual, bodyJson, DEMO_HOME, DEMO_PAGES,
} from "../_lib/util.js";
import * as h from "../_lib/handlers.js";
import { testOptions, testGenerate, testSubmit } from "../_lib/test.js";
import { grammarOverview, grammarList, grammarQuiz, grammarQuizSubmit } from "../_lib/grammar.js";
import { phoneticsList, phoneticsQuiz, phoneticsRecord } from "../_lib/phonetics.js";
import * as ex from "../_lib/export.js";
import { placementQuestions, placementSubmit } from "../_lib/placement.js";
import { rulesData, rulesSummary } from "../_lib/rules.js";
import { backupExport, backupList, backupRestore } from "../_lib/backup.js";
import { aiAsk, aiDialogues, aiDialogue, aiDialogueRecord, aiAdvice } from "../_lib/ai.js";

async function login(request, env) {
  if (!env.APP_PASSWORD)
    return fail(503, "服务端未设置 APP_PASSWORD，请先在 Cloudflare 环境变量中配置");
  let username = "", password = "", next = "/";
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const data = await bodyJson(request);
    username = data.username || ""; password = data.password || ""; next = data.next || "/";
  } else {
    const form = await request.formData();
    username = form.get("username") || "";
    password = form.get("password") || "";
    next = form.get("next") || "/";
  }
  if (!String(next).startsWith("/") || String(next).startsWith("//")) next = "/";
  let ok = safeEqual(password, env.APP_PASSWORD);
  if (ok && env.APP_USER) ok = safeEqual(String(username).trim(), env.APP_USER);
  const wantsJson = ct.includes("application/json");
  if (!ok) {
    // slow down brute force a little, like the Flask version
    await new Promise((r) => setTimeout(r, 800));
    if (wantsJson) return fail(401, "账号或密码不正确，请重新输入");
    const loc = `/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent("账号或密码不正确，请重新输入")}`;
    return new Response(null, { status: 303, headers: { location: loc } });
  }
  const token = await makeSession(env.APP_PASSWORD);
  // 密码登录成功后清掉只读演示标记，恢复完整权限
  if (wantsJson) {
    const headers = new Headers({ "content-type": "application/json; charset=utf-8" });
    headers.append("set-cookie", sessionCookie(token));
    headers.append("set-cookie", clearDemoCookie());
    return new Response(JSON.stringify({ ok: true, next }), { status: 200, headers });
  }
  const headers = new Headers({ location: next });
  headers.append("set-cookie", sessionCookie(token));
  headers.append("set-cookie", clearDemoCookie());
  return new Response(null, { status: 303, headers });
}

// 演示入口：只发只读标记，不发会话，不需要密码，也不碰数据库
async function demoLogin(request) {
  let next = DEMO_HOME;
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    next = (await bodyJson(request)).next || DEMO_HOME;
  } else {
    const form = await request.formData().catch(() => null);
    if (form) next = form.get("next") || DEMO_HOME;
  }
  // 演示访客只能落在开放模块的页面上，其他目标一律回单词页
  const raw = String(next);
  const pathname = raw.startsWith("/") && !raw.startsWith("//")
    ? new URL("http://x" + raw).pathname.replace(/\/+$/, "") || "/" : "";
  if (!DEMO_PAGES.has(pathname)) next = DEMO_HOME;
  if (ct.includes("application/json"))
    return json({ ok: true, demo: true, next }, 200, { "set-cookie": demoCookie() });
  return new Response(null, {
    status: 303,
    headers: { location: next, "set-cookie": demoCookie() },
  });
}

function demoExit() {
  return new Response(null, {
    status: 303, headers: { location: "/login", "set-cookie": clearDemoCookie() },
  });
}

// 演示模式只放行单词 / 语法 / 音标 / 规则四个模块用到的只读接口
const DEMO_READ_ROUTES = new Set([
  "library", "words", "search",
  "grammar/overview", "grammar", "grammar/quiz",
  "phonetics", "phonetics/quiz",
  "rules",
]);
function demoAllows(method, route) {
  if (method !== "GET") return false;
  if (DEMO_READ_ROUTES.has(route)) return true;
  return /^words\/\d+$/.test(route) || /^books\/\d+\/units$/.test(route);
}

// 演示返回前抹掉个人学习痕迹：掌握状态、收藏、熟悉度、复习进度、已学计数、练习成绩
const PERSONAL_KEYS = new Set([
  "status", "favorite", "familiarity", "progress", "mastered", "stats",
  "study_count", "last_seen", "next_review", "ease", "interval_days",
]);
function stripPersonal(value) {
  if (Array.isArray(value)) { value.forEach(stripPersonal); return value; }
  if (!value || typeof value !== "object") return value;
  for (const key of Object.keys(value)) {
    if (PERSONAL_KEYS.has(key)) delete value[key];
    else stripPersonal(value[key]);
  }
  return value;
}
async function demoStrip(response) {
  if (!(response.headers.get("content-type") || "").includes("application/json"))
    return response;
  return json(stripPersonal(await response.json()), response.status);
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;
  const db = env.DB;
  try {
    if (path === "/api/login" && method === "POST") return await login(request, env);
    if (path === "/api/demo" && method === "POST") return await demoLogin(request);
    if (path === "/api/demo/exit") return demoExit();
    if (path === "/api/logout") {
      const headers = new Headers({ location: "/login" });
      headers.append("set-cookie", clearCookie());
      headers.append("set-cookie", clearDemoCookie());
      return new Response(null, { status: 303, headers });
    }

    const seg = path.split("/").filter(Boolean); // ["api", ...]
    const route = seg.slice(1).join("/");

    // 演示标记优先于会话：带着演示 cookie 就一律只读，避免误操作真的写入数据
    const demo = isDemo(request);
    if (demo) {
      if (!demoAllows(method, route))
        return fail(403, "演示模式只开放单词、语法、音标、规则四个学习模块");
    } else if (!(await isAuthed(request, env))) {
      return fail(401, "请先在登录页输入账号密码");
    }
    if (!db) return fail(503, "D1 绑定 DB 未配置");

    // 演示模式：响应去掉个人学习数据；同时忽略 status/favorite 过滤参数，
    // 否则可以靠筛选结果反推哪些词已掌握、已收藏
    const send = demo ? async (p) => demoStrip(await p) : async (p) => await p;
    const demoUrl = demo ? (() => {
      const u = new URL(url);
      u.searchParams.delete("status");
      u.searchParams.delete("favorite");
      return u;
    })() : url;

    if (method === "GET" && route === "overview") return await h.overview(db);
    if (method === "GET" && route === "review/leech") return await h.reviewLeech(db);
    if (method === "GET" && route === "review/overview") return await h.reviewOverview(db);
    if (method === "GET" && route === "review/queue") return await h.reviewQueue(db, url);
    if (method === "POST" && route === "progress") return await h.postProgress(db, request);
    if (method === "POST" && route === "progress/mark") return await h.postProgressMark(db, request);
    if (method === "POST" && route === "favorites/toggle") return await h.postFavoriteToggle(db, request);
    if (method === "GET" && route === "favorites") return await h.getFavorites(db);
    if (method === "POST" && route === "sessions/heartbeat") return await h.postHeartbeat(db, request);
    if (route === "goals" && (method === "GET" || method === "POST")) return await h.goals(db, request);
    if (method === "GET" && route === "library") return await send(h.getLibrary(db));
    if (method === "GET" && route === "words") return await send(h.getWords(db, demoUrl));
    if (method === "GET" && route === "search") return await send(h.getSearch(db, url));
    if (method === "GET" && route === "stats/summary") return await h.statsSummary(db);
    if (method === "GET" && route === "stats/report") return await h.statsReport(db, url);
    if (method === "GET" && route === "wrong/summary") return await h.wrongSummary(db);
    if (method === "GET" && route === "wrong") return await h.wrongList(db, url);
    if (method === "GET" && route === "wrong/confusions") return await h.wrongConfusions(db);
    if (method === "GET" && route === "settings") return await h.getSettings(db);
    if (method === "POST" && route === "settings") return await h.postSettings(db, request);
    if (method === "GET" && route === "test/options") return await testOptions(db);
    if (method === "POST" && route === "test/generate") return await testGenerate(db, request);
    if (method === "POST" && route === "test/submit") return await testSubmit(db, request);

    // grammar / phonetics
    if (method === "GET" && route === "grammar/overview") return await send(grammarOverview(db));
    if (method === "GET" && route === "grammar") return await send(grammarList(db, url));
    if (method === "GET" && route === "grammar/quiz") return await send(grammarQuiz(db, url));
    if (method === "POST" && route === "grammar/quiz/submit") return await grammarQuizSubmit(db, request);
    if (method === "GET" && route === "phonetics") return await send(phoneticsList(db));
    if (method === "GET" && route === "phonetics/quiz") return await send(phoneticsQuiz(db, url));
    if (method === "POST" && route === "phonetics/record") return await phoneticsRecord(db, request);
    // ai tutor (Gemini) / dialogues / advice
    if (method === "POST" && route === "ai/ask") return await aiAsk(db, request, env);
    if (method === "GET" && route === "ai/dialogues") return aiDialogues();
    if (method === "POST" && route === "ai/dialogue/record") return await aiDialogueRecord(db, request);
    if (method === "GET" && route === "ai/advice") return await aiAdvice(db);
    // export / print data
    if (method === "GET" && route === "export/words.csv") return await ex.exportWordsCsv(db, url);
    if (method === "GET" && route === "export/words.anki.txt") return await ex.exportWordsAnki(db, url);
    if (method === "GET" && route === "export/wrong.csv") return await ex.exportWrongCsv(db);
    if (method === "GET" && route === "export/wrong.anki.txt") return await ex.exportWrongAnki(db);
    if (method === "GET" && route === "export/favorites.csv") return await ex.exportFavoritesCsv(db);
    if (method === "GET" && route === "export/favorites.anki.txt") return await ex.exportFavoritesAnki(db);
    if (method === "GET" && route === "export/print") return json(await ex.exportPrintData(db, url));
    // placement / rules / backup
    if (method === "GET" && route === "placement/questions") return json(await placementQuestions(db));
    if (method === "POST" && route === "placement/submit") return json(await placementSubmit(db, request));
    if (method === "GET" && route === "rules") return await send(json(rulesData()));
    if (method === "GET" && route === "rules/summary") return json(rulesSummary());
    if (method === "GET" && route === "backup/export") return await backupExport(db);
    if (method === "GET" && route === "backup/list") return json(await backupList(db));
    if (method === "POST" && route === "backup/restore") return json(await backupRestore(db, request));

    let m;
    if (method === "GET" && (m = route.match(/^ai\/dialogues\/(.+)$/)))
      return aiDialogue(decodeURIComponent(m[1]));
    if (method === "GET" && (m = route.match(/^books\/(\d+)\/units$/)))
      return await send(h.getBookUnits(db, Number(m[1])));
    if (method === "GET" && (m = route.match(/^units\/(\d+)$/)))
      return await h.getUnit(db, Number(m[1]));
    if (method === "GET" && (m = route.match(/^words\/(\d+)$/)))
      return await send(h.getWordDetail(db, Number(m[1])));
    if (method === "POST" && (m = route.match(/^wrong\/(\d+)\/resolve$/)))
      return await h.wrongResolve(db, request, Number(m[1]));

    return fail(404, "接口不存在");
  } catch (err) {
    if (err instanceof HttpError) return fail(err.status, err.message);
    console.error(err);
    return fail(500, "服务器内部错误");
  }
}
