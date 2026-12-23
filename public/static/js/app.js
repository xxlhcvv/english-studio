/* English Learning Studio —— 通用前端逻辑（第一阶段） */
(function () {
  "use strict";

  const STATUS_TEXT = { new: "未学习", learning: "学习中", fuzzy: "待巩固", mastered: "已掌握" };

  /* ---------- 演示模式（只读） ---------- */
  /* 服务端发的 els_demo=1 标记；这里只做界面提示与请求兜底，
     真正的权限判断在 Functions 里（非 GET 一律 403） */
  const DEMO = /(?:^|;\s*)els_demo=1(?:;|$)/.test(document.cookie);
  const DEMO_BLOCK_TEXT = "演示模式为只读，不能修改、删除或导出数据";

  /* ---------- 本地设置缓存（发音 / 提醒 / 动效） ---------- */
  const SETTINGS_KEY = "els_settings";
  let settings = { tts_rate: 0.88, tts_accent: "en-GB", reminder_enabled: 1, reduce_motion: 0 };
  /* 只接受已定义且类型合理的字段：undefined / 坏类型不覆盖现有值，未知字段忽略 */
  function mergeSettings(next) {
    if (!next || typeof next !== "object") return;
    if (typeof next.tts_rate === "number" || typeof next.tts_rate === "string") {
      const rate = Number(next.tts_rate);
      if (Number.isFinite(rate) && rate > 0) settings.tts_rate = rate;
    }
    if (typeof next.tts_accent === "string" && next.tts_accent) settings.tts_accent = next.tts_accent;
    ["reminder_enabled", "reduce_motion"].forEach((key) => {
      const v = next[key];
      if (typeof v === "boolean") settings[key] = v ? 1 : 0;
      else if (v === 0 || v === 1) settings[key] = v;
    });
  }
  try {
    const cached = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    mergeSettings(cached);
  } catch (e) {
    /* 本地缓存损坏时使用默认设置 */
  }

  /* ---------- 请求封装 ---------- */
  function errorText(err, fallback) {
    if (typeof err === "string" && err) return err;
    if (err && typeof err === "object") {
      if (typeof err.message === "string" && err.message) return err.message;
      try {
        const text = JSON.stringify(err);
        if (text && text !== "{}" && text !== "[]") return text;
      } catch (e) { /* 循环引用等情况走兜底文案 */ }
    }
    if (err != null && typeof err !== "object") return String(err);
    return fallback;
  }

  async function request(url, options) {
    const opts = Object.assign({ headers: { Accept: "application/json" } }, options || {});
    /* 演示模式：写请求直接拦下，省一次往返，也避免界面出现半截状态 */
    if (DEMO && String(opts.method || "GET").toUpperCase() !== "GET") {
      throw new Error(DEMO_BLOCK_TEXT);
    }
    let controller = null;
    let timer = null;
    if (typeof AbortController !== "undefined" && !opts.signal) {
      controller = new AbortController();
      opts.signal = controller.signal;
      timer = setTimeout(() => controller.abort(), 15000);
    }
    let res;
    let data = null;
    try {
      res = await fetch(url, opts);
      try { data = await res.json(); } catch (e) {
        if (e && e.name === "AbortError") throw e;
        data = null;
      }
    } catch (e) {
      if (e && e.name === "AbortError") throw new Error("请求超时，请稍后重试");
      throw new Error("网络异常，请确认本地服务已启动");
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.status === 401 && location.pathname !== '/login') {
      location.href = '/login?next=' + encodeURIComponent(location.pathname);
    }
    if (!res.ok) {
      throw new Error(errorText(data && data.error, "请求失败（HTTP " + res.status + "）"));
    }
    return data == null ? {} : data;
  }

  /* 按钮 busy 辅助：禁用 + aria-busy，结束后恢复原禁用态；已在 busy 时直接忽略重复触发 */
  async function withBusy(btn, fn) {
    if (typeof fn !== "function") return undefined;
    if (!btn) return fn();
    if (btn.getAttribute && btn.getAttribute("aria-busy") === "true") return undefined;
    const prevDisabled = !!btn.disabled;
    btn.disabled = true;
    if (btn.setAttribute) btn.setAttribute("aria-busy", "true");
    try {
      return await fn();
    } finally {
      btn.disabled = prevDisabled;
      if (btn.removeAttribute) btn.removeAttribute("aria-busy");
    }
  }

  const api = {
    get: (url) => request(url),
    post: (url, body) => request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body || {})
    })
  };

  /* ---------- 设置生效 ---------- */
  function applySettings(next) {
    mergeSettings(next);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* 隐私模式忽略 */ }
    const reduced = !!Number(settings.reduce_motion);
    document.documentElement.classList.toggle("no-motion", reduced);
    if (window.ELSBackground) {
      if (reduced) window.ELSBackground.stop();
      else window.ELSBackground.start();
    }
    const dot = document.getElementById("reminderDot");
    if (dot && !Number(settings.reminder_enabled)) {
      dot.hidden = true;
      dot.textContent = "0";
    }
    document.dispatchEvent(new CustomEvent("els:settings", { detail: settings }));
  }

  async function loadSettings() {
    /* 演示模式不开放设置接口，直接用默认值渲染 */
    if (DEMO) { applySettings({}); return; }
    try {
      const data = await api.get("/api/settings");
      applySettings({
        tts_rate: data.tts_rate, tts_accent: data.tts_accent,
        reminder_enabled: data.reminder_enabled, reduce_motion: data.reduce_motion
      });
    } catch (e) {
      applySettings({});
    }
  }

  /* ---------- Toast ---------- */
  let toastTimer = null;
  function toast(message, type) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.setAttribute("role", type === "err" ? "alert" : "status");
    el.setAttribute("aria-live", type === "err" ? "assertive" : "polite");
    el.setAttribute("aria-atomic", "true");
    el.textContent = message;
    el.className = "toast show " + (type === "err" ? "err" : "ok");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = "toast"; }, 2400);
  }

  /* ---------- 图标 ---------- */
  function icon(name, cls) {
    return '<svg class="ico' + (cls ? " " + cls : "") + '"><use href="#i-' + name + '"></use></svg>';
  }

  /* ---------- 发音（Web Speech API） ---------- */
  /* 语音挑选：先按设置的口音精确匹配，再退到同语种（en-*），
     同分时优先 Natural / Online 这类高质量语音，避免用老式合成音读错音素 */
  function voiceScore(v, want) {
    const lang = String(v.lang || "").replace("_", "-").toLowerCase();
    let s = 0;
    if (lang === want) s += 100;
    else if (lang.slice(0, 2) === want.slice(0, 2)) s += 40;
    if (/^en/i.test(lang)) s += 10;
    if (/natural/i.test(v.name || "")) s += 6;
    if (/online|google/i.test(v.name || "")) s += 3;
    return s;
  }

  /* 语音列表缓存：getVoices() 在部分浏览器里是一次同步的跨进程查询，
     每点一次都重新取、重新排序会让首字发闷；列表变化时刷新一次即可 */
  let voicesCache = [];
  let voicePickCache = {};

  function refreshVoices() {
    if (!("speechSynthesis" in window)) return;
    voicesCache = (window.speechSynthesis.getVoices() || []).slice();
    voicePickCache = {};
  }

  if ("speechSynthesis" in window) {
    refreshVoices();
    window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
  }

  function pickVoice(lang) {
    if (!("speechSynthesis" in window)) return null;
    const want = String(lang || settings.tts_accent || "en-GB").replace("_", "-").toLowerCase();
    if (want in voicePickCache) return voicePickCache[want];
    if (!voicesCache.length) refreshVoices();
    /* 只用英文语音：拿中文语音读英文会念成怪音甚至没声音 */
    const english = voicesCache.filter((v) => /^en/i.test(String(v.lang || "")));
    if (!english.length) { voicePickCache[want] = null; return null; }
    english.sort((a, b) => voiceScore(b, want) - voiceScore(a, want));
    voicePickCache[want] = english[0] || null;
    return voicePickCache[want];
  }

  function hasEnglishVoice() {
    if (!("speechSynthesis" in window)) return false;
    if (!voicesCache.length) refreshVoices();
    return voicesCache.some((v) => /^en/i.test(v.lang));
  }

  /* 语音列表可能异步加载：等 voiceschanged，最多 1.2 秒 */
  function ensureEnglishVoice(cb) {
    if (!("speechSynthesis" in window)) { cb(false); return; }
    let done = false;
    const finish = (ok) => { if (!done) { done = true; cb(ok); } };
    const check = () => {
      if ((window.speechSynthesis.getVoices() || []).length) finish(hasEnglishVoice());
    };
    check();
    if (!done) {
      window.speechSynthesis.addEventListener("voiceschanged", check, { once: true });
      setTimeout(() => finish(hasEnglishVoice()), 1200);
    }
  }

  let voiceWarned = false;
  const VOICE_WARN = "本机没有英文语音包，听音辨词 / 听写会没声音。Windows 可到「设置 → 时间和语言 → 语言 → 英语(美国) → 选项 → 语音」里添加，或用 Edge 打开";

  let lastSayText = "";
  let lastSayAt = 0;

  function speak(text, opts) {
    if (!text) return;
    if (!("speechSynthesis" in window)) {
      toast("当前浏览器不支持语音播放，请使用 Chrome / Edge 打开", "err");
      return;
    }
    const o = opts || {};
    const synth = window.speechSynthesis;
    const wantLang = String(o.lang || settings.tts_accent || "en-GB").replace("_", "-");
    const rate = Number(o.rate) || Number(settings.tts_rate) || 0.88;

    /* 手抖连点同一个词：150ms 内只播一次，避免两次 cancel 相互打断 */
    const nowAt = Date.now();
    if (text === lastSayText && nowAt - lastSayAt < 150) return;
    lastSayText = text;
    lastSayAt = nowAt;

    const voice = pickVoice(wantLang);
    if (!voice && !voiceWarned) {
      voiceWarned = true;
      toast(VOICE_WARN, "err");
    }

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = voice ? voice.lang : wantLang;
    if (voice) utter.voice = voice;
    utter.rate = rate;

    const fire = function () {
      try {
        synth.speak(utter);
      } catch (e) {
        toast("发音播放失败：" + e.message, "err");
      }
    };

    /* Edge / Chrome 静默一段时间后引擎会卡在 paused，先唤醒再播 */
    if (synth.paused) {
      try { synth.resume(); } catch (e) { /* 忽略 */ }
    }

    /* 空闲时直接播。原来的写法无条件 cancel() + 等 60ms，
       每次点击都白等一截，空闲时还会让引擎重新起头，这是卡顿的主要来源 */
    if (!synth.speaking && !synth.pending) {
      fire();
      return;
    }

    /* 正在播上一句：cancel 后同一帧 speak 会被丢弃，隔两帧再播 */
    try { synth.cancel(); } catch (e) { /* 忽略 */ }
    requestAnimationFrame(function () {
      requestAnimationFrame(fire);
    });
  }

  /* 首次交互时用静音空句把语音引擎预热一遍：Windows 上第一次 speak
     要加载语音，不预热的话第一次点发音会明显顿一下 */
  (function warmUpVoice() {
    if (!("speechSynthesis" in window)) return;
    const warm = function () {
      document.removeEventListener("pointerdown", warm, true);
      document.removeEventListener("keydown", warm, true);
      try {
        if (!voicesCache.length) refreshVoices();
        const u = new SpeechSynthesisUtterance(" ");
        const v = pickVoice("en-GB");
        if (v) { u.voice = v; u.lang = v.lang; }
        u.volume = 0;
        u.rate = 2;
        window.speechSynthesis.speak(u);
      } catch (e) { /* 预热失败不影响正常播放 */ }
    };
    document.addEventListener("pointerdown", warm, true);
    document.addEventListener("keydown", warm, true);
  })();

  /* ---------- 格式化 ---------- */
  function fmtSec(sec) {
    sec = Number(sec) || 0;
    if (sec < 60) return sec + " 秒";
    if (sec < 3600) return Math.round(sec / 60) + " 分钟";
    return (sec / 3600).toFixed(1) + " 小时";
  }

  function fmtDate(str) {
    if (!str) return "—";
    const dt = String(str).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (dt) return dt[2] + "-" + dt[3] + " " + dt[4] + ":" + dt[5];
    const d = String(str).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (d) return d[2] + "-" + d[3];
    return str;
  }

  function statusChip(status) {
    const map = { new: "chip-muted", learning: "chip-info", fuzzy: "chip-warn", mastered: "chip-ok" };
    return '<span class="chip ' + (map[status] || "chip-muted") + '">' +
      (STATUS_TEXT[status] || STATUS_TEXT.new) + "</span>";
  }

  /* ---------- 单词详情抽屉 ---------- */
  const drawer = () => document.getElementById("wordDrawer");
  const drawerBody = () => document.getElementById("drawerBody");
  const detailBackdrop = () => document.getElementById("detailBackdrop");

  let detailSeq = 0;
  let drawerReturnFocus = null;

  function updateNoScroll() {
    const sidebarEl = document.getElementById("sidebar");
    const locked = !!((drawer() && drawer().classList.contains("open")) ||
      (sidebarEl && sidebarEl.classList.contains("open")));
    document.body.classList.toggle("no-scroll", locked);
    document.body.style.overflow = locked ? "hidden" : "";
  }

  function closeDrawer() {
    const d = drawer();
    if (!d) return;
    const wasOpen = d.classList.contains("open");
    detailSeq += 1; /* 作废在途详情请求，关闭后不再回填 */
    d.classList.remove("open");
    const backdrop = detailBackdrop();
    if (backdrop) backdrop.classList.remove("open");
    updateNoScroll();
    if (wasOpen) {
      const target = drawerReturnFocus;
      drawerReturnFocus = null;
      if (target && document.contains(target) && target.focus) target.focus();
      else if (d.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
    }
    d.setAttribute("aria-hidden", "true");
    if ("inert" in d) d.inert = true;
  }

  function openDrawer() {
    const d = drawer();
    if (!d) return;
    const wasOpen = d.classList.contains("open");
    if (!wasOpen) drawerReturnFocus = document.activeElement;
    if ("inert" in d) d.inert = false;
    d.classList.add("open");
    d.setAttribute("aria-hidden", "false");
    const backdrop = detailBackdrop();
    if (backdrop) backdrop.classList.add("open");
    updateNoScroll();
    if (!wasOpen) {
      const closeBtn = document.getElementById("drawerClose");
      if (closeBtn) closeBtn.focus();
    }
  }

  /* 抽屉初始为关闭态：支持 inert 时先设上，避免键盘能 Tab 进隐藏区域 */
  (function initDrawer() {
    const d = drawer();
    if (d && !d.classList.contains("open") && "inert" in d) d.inert = true;
  })();

  function explainAdvice(d, status, meanings, phrases) {
    if (!status || status === "new") {
      return "还没有学习记录：先跟读音标读两遍，再用「单词测试」检验记忆。";
    }
    if (status === "mastered") {
      return "已标记掌握：按复习计划在到期日回顾一次即可，不必每天重复。";
    }
    if (status === "fuzzy") {
      return "标记为不熟：建议今天用拼写或听音题型再练一次，答对后改为「已掌握」。";
    }
    return "正在学习：结合相关例句读一遍，并把常见搭配抄写一次加深记忆。";
  }

  function renderDetail(d) {
    const status = (d.progress && d.progress.status) || "new";
    const meanings = (d.meanings || []).filter(Boolean);
    const phrases = d.phrases || [];
    const grammar = d.grammar || [];
    const progress = d.progress;

    let html = "";
    html += '<div class="dw-word">' + esc(d.word) +
      '<button class="act-btn" data-speak="' + escAttr(d.word) + '" title="播放发音">' + icon("speaker") + "</button>" +
      "</div>";
    html += '<div class="dw-ipa">' + (d.ipa ? "/" + esc(d.ipa) + "/" : "音标缺失") + "</div>";
    html += '<div class="dw-meta">';
    if (d.pos) html += '<span class="chip chip-brand">' + esc(d.pos) + "</span>";
    html += statusChip(status);
    html += '<span class="chip">' + esc(d.stage) + " · " + esc(d.book_name) + "</span>";
    html += '<span class="chip">' + esc(d.unit_title) + "</span>";
    html += "</div>";

    html += '<div class="dw-section"><h4>中文释义</h4>';
    if (meanings.length > 1) {
      html += "<ol>" + meanings.map((m) => "<li>" + esc(m) + "</li>").join("") + "</ol>";
    } else {
      html += '<div class="line">' + esc(meanings[0] || d.meaning || "—") + "</div>";
    }
    html += "</div>";

    html += '<div class="dw-section"><h4>常见短语</h4>';
    if (phrases.length) {
      html += phrases.map((p) => '<div class="dw-phrase"><b>' + esc(p.en) + "</b><span>" +
        esc(p.cn || "") + "</span></div>").join("");
    } else {
      html += '<div class="line" style="color:#9aa0b2">该词条教材未收录短语</div>';
    }
    html += "</div>";

    const sentenceExamples = d.sentence_examples || [];
    html += '<div class="dw-section"><h4>相关例句</h4>';
    if (sentenceExamples.length) {
      html += sentenceExamples.map((ex) =>
        '<div class="dw-example"><b>' + esc(ex.en) + "</b>" +
        (ex.cn ? "<span>" + esc(ex.cn) + "</span>" : '<span class="muted">教材未配中文翻译</span>') +
        (ex.source ? '<small class="muted">' + esc(ex.source) + "</small>" : "") +
        "</div>").join("");
    } else {
      html += '<div class="line" style="color:#9aa0b2">语法例句中暂未出现该词，可参考上方常见短语。</div>';
    }
    html += "</div>";

    /* 本地 AI 讲解：只用词库已有数据拼装，不联网、不生成释义 */
    const similar = d.similar || [];
    let explain = '<div class="dw-explain" hidden>';
    explain += '<div class="dw-explain-row"><b>发音</b><span>' +
      (d.ipa ? "/" + esc(d.ipa) + "/" : "音标缺失") + "</span>" +
      '<button class="act-btn" type="button" data-speak="' + escAttr(d.word) + '" title="播放发音">' + icon("speaker") + "</button></div>";
    explain += '<div class="dw-explain-row"><b>词性</b><span>' + esc(d.pos || "教材未标注") + "</span></div>";
    explain += '<div class="dw-explain-row"><b>释义</b><span>' +
      esc(meanings.length ? meanings.join("；") : (d.meaning || "—")) + "</span></div>";
    explain += '<div class="dw-explain-row"><b>搭配</b><span>' +
      (phrases.length ? esc(phrases.slice(0, 4).map((p) => p.en).join("；")) : "教材未收录常见短语") + "</span></div>";
    explain += '<div class="dw-explain-row"><b>近形词</b><span>' +
      (similar.length ? esc(similar.join("、")) : "词库中暂无易混词") + "</span></div>";
    explain += '<div class="dw-explain-row"><b>出处</b><span>' + esc(d.stage) + " · " + esc(d.book_name) +
      " · " + esc(d.unit_title) + "（本单元 " + (d.unit_word_count || 0) + " 个词）</span></div>";
    explain += '<div class="dw-explain-row"><b>建议</b><span>' + esc(explainAdvice(d, status, meanings, phrases)) + "</span></div>";
    explain += "</div>";
    html += '<div class="dw-section dw-ai">' +
      '<div class="dw-ai-head"><h4>本地 AI 讲解</h4>' +
      '<button class="btn btn-sm btn-soft" type="button" data-act="explain">展开讲解</button></div>' +
      explain +
      '<p class="dw-ai-note">讲解由本地词库与规则拼装，不联网、不生成词库外的释义。</p>' +
      "</div>";

    if ((d.examples || []).length) {
      html += '<div class="dw-section"><h4>例句</h4>';
      html += d.examples.map((ex) => '<div class="line" style="padding:3px 0">' + esc(ex.en) +
        (ex.cn ? '<span style="color:#727889"> —— ' + esc(ex.cn) + "</span>" : "") +
        (ex.is_ai ? ' <span class="chip chip-info">AI 拓展</span>' : "") + "</div>").join("");
      html += "</div>";
    }

    html += '<div class="dw-section"><h4>学习状态</h4><div class="line">';
    if (progress) {
      html += "学习次数 " + (progress.study_count || 0) + " 次 · 熟悉度 " + (progress.familiarity || 0) +
        "/10<br>上次学习：" + esc(fmtDate(progress.last_seen)) +
        " · 下次复习：" + esc(progress.next_review || "未安排");
    } else {
      html += '<span style="color:#9aa0b2">尚未学习，可在单词学习中标记掌握程度</span>';
    }
    html += "</div></div>";

    if (grammar.length) {
      html += '<div class="dw-section"><h4>本单元语法</h4><div class="dw-grammar">' +
        grammar.map((g) => "<p>" + esc(g) + "</p>").join("") + "</div></div>";
    }

    html += '<div class="dw-actions">';
    html += '<button class="btn btn-soft" data-act="fav" data-id="' + d.id + '">' +
      (d.favorite ? "取消收藏" : "收藏单词") + "</button>";
    html += '<button class="btn btn-ok" data-act="mark" data-id="' + d.id + '" data-status="mastered">标记已掌握</button>';
    html += '<button class="btn btn-warn" data-act="mark" data-id="' + d.id + '" data-status="fuzzy">标记不熟</button>';
    html += "</div>";
    html += '<div class="dw-nav">';
    html += '<button class="btn" data-act="go" data-id="' + (d.prev_id || "") + '"' +
      (d.prev_id ? "" : " disabled") + ">" + icon("left") + "上一个</button>";
    html += '<button class="btn" data-act="go" data-id="' + (d.next_id || "") + '"' +
      (d.next_id ? "" : " disabled") + ">下一个" + icon("right") + "</button>";
    html += "</div>";

    drawerBody().innerHTML = html;
  }

  async function openDetail(wordId) {
    if (!wordId) return;
    const seq = ++detailSeq;
    openDrawer();
    drawerBody().innerHTML = '<div style="padding:20px 0"><div class="skeleton" style="height:34px;width:60%;margin-bottom:12px"></div>' +
      '<div class="skeleton" style="height:16px;width:40%;margin-bottom:24px"></div>' +
      '<div class="skeleton" style="height:14px;width:90%;margin-bottom:8px"></div>' +
      '<div class="skeleton" style="height:14px;width:75%"></div></div>';
    try {
      const data = await api.get("/api/words/" + wordId);
      if (seq !== detailSeq) return; /* 已切到别的词 / 已关闭，旧响应不覆盖 */
      renderDetail(data);
      drawerBody().dataset.wordId = String(wordId);
    } catch (e) {
      if (seq !== detailSeq) return;
      drawerBody().innerHTML = '<div class="empty"><h4>加载失败</h4><p>' + esc(e.message) + "</p></div>";
    }
  }

  /* 抽屉内交互 */
  document.addEventListener("click", async (ev) => {
    const btn = ev.target.closest("[data-act]");
    if (!btn) return;
    const act = btn.dataset.act;
    const id = btn.dataset.id;

    if (act === "fav") {
      await withBusy(btn, async () => {
        try {
          const r = await api.post("/api/favorites/toggle", { word_id: Number(id) });
          btn.textContent = r.favorite ? "取消收藏" : "收藏单词";
          toast(r.favorite ? "已加入收藏" : "已取消收藏");
          document.dispatchEvent(new CustomEvent("els:favorite", { detail: { wordId: Number(id), favorite: r.favorite } }));
        } catch (e) {
          toast(e.message, "err");
        }
      });
    } else if (act === "mark") {
      await withBusy(btn, async () => {
        try {
          await api.post("/api/progress/mark", { word_id: Number(id), status: btn.dataset.status });
          toast(btn.dataset.status === "mastered" ? "已标记为掌握" : "已标记为不熟");
          openDetail(Number(id));
          refreshReminder();
          document.dispatchEvent(new CustomEvent("els:progress", {
            detail: { wordId: Number(id), status: btn.dataset.status }
          }));
        } catch (e) {
          toast(e.message, "err");
        }
      });
    } else if (act === "explain") {
      const panel = btn.closest(".dw-ai").querySelector(".dw-explain");
      if (panel) {
        const expand = panel.hasAttribute("hidden");
        if (expand) panel.removeAttribute("hidden");
        else panel.setAttribute("hidden", "");
        btn.textContent = expand ? "收起讲解" : "展开讲解";
      }
    } else if (act === "go") {
      if (id) openDetail(Number(id));
    }
  });

  document.getElementById("drawerClose").addEventListener("click", closeDrawer);
  document.getElementById("detailBackdrop").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector(".confirm-mask")) closeDrawer();
  });

  document.addEventListener("click", (ev) => {
    const sp = ev.target.closest("[data-speak]");
    if (sp) { ev.stopPropagation(); speak(sp.dataset.speak); }
  });

  /* ---------- 侧栏（移动端） ---------- */
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebarBackdrop");
  const menuBtn = document.getElementById("menuBtn");

  function syncSidebar() {
    if (!sidebar) return;
    const mobile = !!(window.matchMedia && window.matchMedia("(max-width: 980px)").matches);
    if (!mobile) sidebar.classList.remove("open"); /* 桌面端常驻显示，清掉移动端打开态 */
    const open = sidebar.classList.contains("open");
    if (sidebarBackdrop) sidebarBackdrop.classList.toggle("open", open);
    if (menuBtn) menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    /* 桌面端侧栏常驻可见，只在移动端（离屏）关闭态设 inert */
    if ("inert" in sidebar) sidebar.inert = !open && mobile;
    updateNoScroll();
  }
  function setSidebar(open) {
    if (!sidebar) return;
    sidebar.classList.toggle("open", open);
    syncSidebar();
  }
  if (menuBtn) menuBtn.addEventListener("click", () => setSidebar(!sidebar.classList.contains("open")));
  if (sidebarBackdrop) sidebarBackdrop.addEventListener("click", () => setSidebar(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sidebar && sidebar.classList.contains("open") &&
        !document.querySelector(".confirm-mask")) setSidebar(false);
  });
  window.addEventListener("resize", syncSidebar);
  syncSidebar();

  /* ---------- 全局搜索 ---------- */
  const searchInput = document.getElementById("globalSearch");
  const searchPanel = document.getElementById("searchPanel");
  let searchTimer = null;
  let searchSeq = 0;

  function hideSearch() { searchPanel.classList.remove("open"); }

  function renderSearch(data, keyword) {
    if (!data.items || !data.items.length) {
      searchPanel.innerHTML = '<div class="search-empty">没有找到与「' + esc(keyword) + '」相关的单词</div>';
      searchPanel.classList.add("open");
      return;
    }
    searchPanel.innerHTML = data.items.map((w) =>
      '<div class="search-item" data-id="' + w.id + '">' +
        '<span class="w">' + esc(w.word) + "</span>" +
        '<span class="ipa">' + (w.ipa ? "/" + esc(w.ipa) + "/" : "") + "</span>" +
        '<span class="m">' + esc(w.meaning) + "</span>" +
      "</div>").join("") +
      (data.total > data.items.length
        ? '<div class="search-empty">共 ' + data.total + ' 条结果，按回车在单词学习中查看全部</div>' : "");
    searchPanel.classList.add("open");
  }

  if (searchInput && searchPanel) {
    let composingSearch = false;
    searchInput.addEventListener("compositionstart", () => { composingSearch = true; });
    searchInput.addEventListener("compositionend", () => { composingSearch = false; });
    searchInput.addEventListener("input", (e) => {
      if (composingSearch || e.isComposing) return; /* IME 组字期间不搜索 */
      const q = searchInput.value.trim();
      clearTimeout(searchTimer);
      const seq = ++searchSeq; /* 清空 / 改词都作废在途响应 */
      if (!q) { hideSearch(); return; }
      searchTimer = setTimeout(async () => {
        try {
          const data = await api.get("/api/search?q=" + encodeURIComponent(q));
          if (seq !== searchSeq) return;
          renderSearch(data, q);
        } catch (err) {
          if (seq !== searchSeq) return;
          searchPanel.innerHTML = '<div class="search-empty">' + esc(err.message) + "</div>";
          searchPanel.classList.add("open");
        }
      }, 240);
    });

    searchInput.addEventListener("keydown", (e) => {
      if (composingSearch || e.isComposing) return;
      const items = searchPanel.classList.contains("open") ? [...searchPanel.querySelectorAll(".search-item")] : [];
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
        e.preventDefault();
        const cur = items.findIndex((el) => el.classList.contains("active"));
        const next = e.key === "ArrowDown"
          ? (cur + 1) % items.length
          : (cur <= 0 ? items.length - 1 : cur - 1);
        items.forEach((el, idx) => el.classList.toggle("active", idx === next));
        items[next].scrollIntoView({ block: "nearest" });
        return;
      }
      if (e.key === "Enter") {
        const picked = searchPanel.classList.contains("open") ? searchPanel.querySelector(".search-item.active") : null;
        if (picked) {
          e.preventDefault();
          hideSearch();
          openDetail(Number(picked.dataset.id));
          return;
        }
        const q = searchInput.value.trim();
        if (q) window.location.href = "/words?q=" + encodeURIComponent(q);
      }
      if (e.key === "Escape") hideSearch();
    });

    searchPanel.addEventListener("click", (e) => {
      const item = e.target.closest(".search-item");
      if (!item) return;
      hideSearch();
      openDetail(Number(item.dataset.id));
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".top-search")) hideSearch();
    });
  }

  /* ---------- 学习提醒 ---------- */
  const reminderBtn = document.getElementById("reminderBtn");
  const reminderDot = document.getElementById("reminderDot");
  const bellPanel = document.getElementById("bellPanel");

  function setDueBadge(due) {
    if (!reminderDot) return;
    if (!Number(settings.reminder_enabled)) {
      reminderDot.hidden = true;
      reminderDot.textContent = "0";
      return;
    }
    if (due > 0) {
      reminderDot.hidden = false;
      reminderDot.textContent = due > 99 ? "99+" : String(due);
    } else {
      reminderDot.hidden = true;
      reminderDot.textContent = "0";
    }
  }

  async function refreshReminder() {
    if (DEMO) { setDueBadge(0); return; } /* 复习提醒依赖个人进度，演示模式不查 */
    if (!Number(settings.reminder_enabled)) {
      setDueBadge(0);
      return;
    }
    try {
      const s = await api.get("/api/stats/summary");
      setDueBadge(s.due || 0);
      if (reminderBtn) reminderBtn.dataset.due = String(s.due || 0);
    } catch (e) { /* 忽略提醒加载失败 */ }
  }

  function hideBell() {
    if (!bellPanel) return;
    bellPanel.hidden = true;
    if (reminderBtn) reminderBtn.classList.remove("on");
  }

  async function openBell() {
    if (!bellPanel || !reminderBtn) return;
    bellPanel.hidden = false;
    reminderBtn.classList.add("on");
    bellPanel.innerHTML = '<div class="bell-head"><span>学习提醒</span><b>加载中…</b></div>' +
      '<div class="bell-body"><div class="skeleton" style="height:34px;margin:9px 0"></div>' +
      '<div class="skeleton" style="height:34px;margin:9px 0"></div></div>';
    try {
      const [s, q] = await Promise.all([
        api.get("/api/stats/summary"),
        api.get("/api/review/queue?limit=5&include_new=0")
      ]);
      const due = s.due || 0;
      setDueBadge(due);
      let html = '<div class="bell-head"><span>学习提醒</span><b>' +
        (due ? due + " 个待复习" : "暂无到期") + "</b></div>";
      if (due > 0 && (q.items || []).length) {
        html += '<div class="bell-list">' + (q.items || []).slice(0, 5).map((w) =>
          '<div class="bell-item"><div class="bell-word">' + esc(w.word) +
          '<span>' + esc(w.meaning) + "</span></div>" +
          "<small>" + esc(w.book_name) + " · " + esc(w.unit_title) + "</small></div>"
        ).join("") + "</div>";
        html += '<div class="bell-foot"><span>按到期顺序展示前 5 个</span>' +
          '<a class="btn btn-primary btn-sm" href="/review">去复习</a></div>';
      } else {
        html += '<div class="bell-body"><div class="bell-empty">今天没有到期的单词' +
          "<br><small>可以学几个新词，或做一次单词测试</small></div>" +
          '<div class="bell-acts"><a class="btn btn-sm" href="/words">学新词</a>' +
          '<a class="btn btn-sm btn-soft" href="/test">做测试</a></div></div>';
      }
      bellPanel.innerHTML = html;
    } catch (e) {
      bellPanel.innerHTML = '<div class="bell-head"><span>学习提醒</span></div>' +
        '<div class="bell-empty">' + esc(e.message) + "</div>";
    }
  }

  if (reminderBtn && bellPanel) {
    reminderBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (bellPanel.hidden) openBell();
      else hideBell();
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".bell-wrap")) hideBell();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !document.querySelector(".confirm-mask")) hideBell();
    });
    refreshReminder();
  }

  /* ---------- 学习时长心跳 ---------- */
  (function heartbeat() {
    if (DEMO) return; /* 演示模式不记学习时长，避免任何写入 */
    if (document.body.dataset.track !== "1") return;
    let last = Date.now();
    function flush(ev) {
      const leaving = ev && (ev.type === "pagehide" || document.visibilityState !== "visible");
      if (!leaving && document.visibilityState !== "visible") { last = Date.now(); return; }
      const now = Date.now();
      const sec = Math.round((now - last) / 1000);
      last = now;
      if (sec >= 5 && sec <= 3600) {
        fetch("/api/sessions/heartbeat", {
          method: "POST",
          keepalive: !!leaving,
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ duration_sec: sec })
        }).catch(() => {});
      }
    }
    setInterval(flush, 30000);
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
  })();

  /* ---------- 自定义确认弹窗（替代 window.confirm） ---------- */
  let confirmOpen = false;
  let confirmSeq = 0;
  function confirmDialog(message, opts) {
    opts = opts || {};
    if (confirmOpen) return Promise.resolve(false); /* 同时只允许一个确认框 */
    confirmOpen = true;
    return new Promise((resolve) => {
      const uid = ++confirmSeq;
      const prevFocus = document.activeElement;
      const mask = document.createElement("div");
      mask.className = "confirm-mask";
      mask.innerHTML =
        '<div class="confirm-box" role="dialog" aria-modal="true"' +
          ' aria-labelledby="confirmTitle' + uid + '" aria-describedby="confirmDesc' + uid + '">' +
          '<h4 id="confirmTitle' + uid + '">' + esc(opts.title || "请确认") + "</h4>" +
          '<p id="confirmDesc' + uid + '">' + esc(message) + "</p>" +
          '<div class="confirm-acts">' +
            '<button class="btn btn-sm" data-act="cancel">' + esc(opts.cancelText || "取消") + "</button>" +
            '<button class="btn btn-sm ' + (opts.danger ? "btn-bad" : "btn-primary") + '" data-act="ok">' +
              esc(opts.okText || "确定") + "</button>" +
          "</div>" +
        "</div>";
      document.body.appendChild(mask);
      requestAnimationFrame(() => mask.classList.add("open"));

      const cancelBtn = mask.querySelector('[data-act="cancel"]');
      const okBtn = mask.querySelector('[data-act="ok"]');
      let finished = false;
      function done(val) {
        if (finished) return; /* 幂等：重复触发只结算一次 */
        finished = true;
        confirmOpen = false;
        document.removeEventListener("keydown", onKey);
        mask.classList.remove("open");
        setTimeout(() => mask.remove(), 180);
        if (prevFocus && document.contains(prevFocus) && prevFocus.focus) prevFocus.focus();
        resolve(val);
      }
      const onKey = (e) => {
        if (e.key === "Escape") {
          if (!e.repeat) done(false);
        } else if (e.key === "Enter") {
          if (e.repeat) return;
          if (document.activeElement === cancelBtn) return; /* 焦点在取消上时 Enter 走取消 */
          e.preventDefault();
          done(true);
        } else if (e.key === "Tab") {
          const focusables = [cancelBtn, okBtn].filter((b) => b && !b.disabled);
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          } else if (focusables.indexOf(document.activeElement) < 0) {
            e.preventDefault();
            (opts.danger ? cancelBtn : okBtn).focus();
          }
        }
      };
      document.addEventListener("keydown", onKey);
      mask.addEventListener("click", (e) => {
        const btn = e.target.closest ? e.target.closest("[data-act]") : null;
        if (e.target === mask || (btn && btn.dataset.act === "cancel")) done(false);
        else if (btn && btn.dataset.act === "ok") done(true);
      });
      /* 危险操作默认聚焦取消，避免回车误确认 */
      const initial = opts.danger ? cancelBtn : okBtn;
      if (initial) initial.focus();
    });
  }

  /* ---------- HTML 转义 ---------- */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function escAttr(str) { return esc(str).replace(/"/g, "&quot;"); }

  /* ---------- 演示模式界面 ---------- */
  /* 演示只开放单词 / 语法 / 音标 / 规则四个模块，其余入口置灰并说明 */
  const DEMO_LINKS = new Set([
    "/words", "/words.html",
    "/grammar", "/grammar.html", "/grammar/quiz", "/grammar-quiz", "/grammar-quiz.html",
    "/phonetics", "/phonetics.html",
    "/rules", "/rules.html"
  ]);
  const DEMO_CLOSED_TEXT = "演示模式只开放单词、语法、音标、规则四个模块";

  function demoLinkAllowed(href) {
    try {
      const path = new URL(href, location.href).pathname.replace(/\/+$/, "") || "/";
      return DEMO_LINKS.has(path);
    } catch (e) {
      return false;
    }
  }

  function initDemoUI() {
    document.documentElement.classList.add("is-demo");

    document.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href") || "";
      if (href.charAt(0) !== "/" || demoLinkAllowed(href)) return;
      a.removeAttribute("href");
      a.classList.add("demo-off");
      a.setAttribute("title", "演示模式不开放该入口");
      a.addEventListener("click", (e) => {
        e.preventDefault();
        toast(DEMO_CLOSED_TEXT, "err");
      });
    });

    /* 学习提醒依赖个人复习数据，演示模式直接收起 */
    const bell = document.getElementById("reminderBtn");
    if (bell) bell.hidden = true;

    const bar = document.createElement("div");
    bar.className = "demo-bar";
    bar.innerHTML = '<b>演示模式</b><span>只读浏览</span><a href="/api/demo/exit">密码登录</a>';
    document.body.appendChild(bar);

    if (new URLSearchParams(location.search).get("demo") === "closed") {
      toast(DEMO_CLOSED_TEXT, "err");
    }
  }

  /* ---------- 导出 ---------- */
  window.ELS = {
    api, toast, speak, hasEnglishVoice, ensureEnglishVoice,
    icon, esc, escAttr, fmtSec, fmtDate, STATUS_TEXT,
    statusChip, openDetail, closeDrawer, refreshReminder, confirm: confirmDialog, withBusy,
    applySettings, loadSettings, getSettings: () => settings
  };

  loadSettings();

  if (DEMO) initDemoUI();

  /* 依赖发音的页面：进页面就检查一次英文语音包，缺了就提前提示，
     免得听写题点了播放没反应还不知道原因 */
  (function checkVoiceEarly() {
    const needVoice = ["/test", "/phonetics", "/review", "/daily"];
    if (needVoice.indexOf(location.pathname) < 0) return;
    ensureEnglishVoice(function (ok) {
      if (!ok && !voiceWarned) {
        voiceWarned = true;
        toast(VOICE_WARN, "err");
      }
    });
  })();
})();
