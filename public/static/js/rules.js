/* 发音规则：26 字母音素对应 + 拼读规则手册
   数据来自 /api/rules（data/rules.json），单音用 static/audio/ipa 的真人录音，
   单词用浏览器语音合成（跟工作台口音设置一致）。 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, speak } = window.ELS;

  const PH_BASE = "/static/audio/ipa/";
  const PH_ALIAS = { "ɡ": "g" };
  const SELF_KEY = "els.rules.self";

  const state = { data: null, letters: [], active: "A", query: "", phSet: {} };

  const mainEl = document.getElementById("rlMain");
  const tocEl = document.getElementById("rlToc");
  const searchEl = document.getElementById("rlSearch");

  /* ---------- 纯音素播放 ---------- */
  let audioCtx = null;
  let bufCache = {};
  let stopFn = null;

  function phUrl(sym) {
    return PH_BASE + encodeURIComponent(PH_ALIAS[sym] || sym) + ".mp3?v=2";
  }

  function stopAudio() {
    if (stopFn) {
      try { stopFn(); } catch (e) { /* 已经结束 */ }
      stopFn = null;
    }
    document.querySelectorAll(".rl-p.playing").forEach(function (el) {
      el.classList.remove("playing");
    });
  }

  function playFile(url, onEnd) {
    const a = new Audio(url);
    a.addEventListener("ended", onEnd);
    a.addEventListener("error", onEnd);
    stopFn = function () { try { a.pause(); } catch (e) { /* 忽略 */ } };
    const p = a.play();
    if (p && p.catch) p.catch(onEnd);
  }

  function playPhoneme(sym, btn) {
    if (!state.phSet[sym]) { toast("这个音没有单独录音", "warn"); return; }
    stopAudio();
    const done = function () {
      if (btn) btn.classList.remove("playing");
      stopFn = null;
    };
    if (btn) btn.classList.add("playing");

    if (!window.AudioContext && !window.webkitAudioContext) { playFile(phUrl(sym), done); return; }
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
    } catch (e) { playFile(phUrl(sym), done); return; }

    const ctx = audioCtx;
    const url = phUrl(sym);
    const task = bufCache[url]
      ? Promise.resolve(bufCache[url])
      : fetch(url).then(function (r) {
          if (!r.ok) throw new Error("音频缺失");
          return r.arrayBuffer();
        }).then(function (buf) {
          return new Promise(function (res, rej) { ctx.decodeAudioData(buf, res, rej); });
        }).then(function (decoded) { bufCache[url] = decoded; return decoded; });

    task.then(function (buf) {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      src.connect(gain);
      gain.connect(ctx.destination);
      const start = ctx.currentTime + 0.02;
      gain.gain.setValueAtTime(1, start);
      src.start(start);
      const timer = setTimeout(done, Math.max(0, (start + buf.duration - ctx.currentTime) * 1000) + 90);
      stopFn = function () { clearTimeout(timer); try { src.stop(); } catch (e) { /* 已结束 */ } };
    }).catch(function () {
      playFile(phUrl(sym), done);
    });
  }

  /* ---------- 单元格渲染 ---------- */
  function inline(text) {
    return esc(String(text == null ? "" : text)).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  }

  function phKey(p) {
    const m = String(p).match(/^\/([^/]+)\//);
    return m ? m[1].trim() : "";
  }

  function phChip(p) {
    const key = phKey(p);
    if (key && state.phSet[key]) {
      return '<button type="button" class="rl-p" data-ph="' + escAttr(key) + '" title="听 ' + escAttr(p) + ' 本身的读音">' +
        esc(p) + '<svg class="ico"><use href="#i-speaker"></use></svg></button>';
    }
    return '<span class="rl-p static">' + esc(p) + "</span>";
  }

  function wordChip(word, ipa, lang, zh) {
    return '<button type="button" class="rl-w" data-word="' + escAttr(word) + '"' +
      (lang ? ' data-lang="' + escAttr(lang) + '"' : "") +
      ' title="朗读 ' + escAttr(word) + (zh ? " · " + escAttr(zh) : "") + '">' +
      "<b>" + esc(word) + "</b>" +
      (ipa ? '<span class="ipa">' + esc(ipa) + "</span>" : "") +
      (zh ? '<span class="zh">' + esc(zh) + "</span>" : "") +
      '<svg class="ico"><use href="#i-speaker"></use></svg></button>';
  }

  function cellHTML(c) {
    if (c === null || c === undefined) return "";
    if (typeof c === "string") return inline(c);
    if (Array.isArray(c)) return c.map(cellHTML).join(" ");
    if (c.p) return phChip(c.p);
    if (c.say) return wordChip(c.say.w, c.say.ipa, c.say.lang, c.say.zh);
    if (c.w) return wordChip(c.w, c.ipa, c.lang, c.zh);
    if (c.ws) {
      return c.ws.map(function (pair) { return wordChip(pair[0], pair[1], null, pair[2]); }).join("");
    }
    if (c.tag) return '<span class="chip chip-muted">' + esc(c.tag) + "</span>";
    if (c.b) return "<b>" + inline(c.b) + "</b>";
    if (c.items) return c.items.map(cellHTML).join(" ");
    return "";
  }

  function textOf(c) {
    if (c === null || c === undefined) return "";
    if (typeof c === "string") return c;
    if (Array.isArray(c)) return c.map(textOf).join(" ");
    if (c.p) return c.p;
    if (c.say) return c.say.w + " " + c.say.ipa + " " + (c.say.zh || "");
    if (c.w) return c.w + " " + (c.ipa || "") + " " + (c.zh || "");
    if (c.ws) return c.ws.map(function (pair) { return pair[0] + " " + pair[1] + " " + (pair[2] || ""); }).join(" ");
    if (c.tag) return c.tag;
    if (c.b) return c.b;
    if (c.items) return c.items.map(textOf).join(" ");
    return "";
  }

  /* ---------- 各类块 ---------- */
  function blockTable(b) {
    const head = (b.head || []).map(function (h) { return "<th>" + inline(h) + "</th>"; }).join("");
    const body = (b.rows || []).map(function (row) {
      const tds = row.map(function (c) { return "<td>" + cellHTML(c) + "</td>"; }).join("");
      return '<tr data-search="' + escAttr(row.map(textOf).join(" ")) + '">' + tds + "</tr>";
    }).join("");
    return '<div class="rl-block">' +
      (b.title ? '<h4 class="rl-h4">' + inline(b.title) + "</h4>" : "") +
      '<div class="rl-scroll"><table class="rl-table"><thead><tr>' + head + "</tr></thead><tbody>" + body + "</tbody></table></div>" +
      "</div>";
  }

  function blockCallout(b) {
    return '<div class="rl-block">' +
      '<div class="rl-callout ' + esc(b.tone || "info") + '" data-search="' + escAttr((b.title || "") + " " + (b.text || "")) + '">' +
      (b.title ? '<div class="rl-callout-t">' + inline(b.title) + "</div>" : "") +
      '<div class="rl-callout-b">' + inline(b.text) + "</div>" +
      "</div></div>";
  }

  function blockList(b) {
    const items = (b.items || []).map(function (t) {
      return '<li data-search="' + escAttr(t) + '">' + inline(t) + "</li>";
    }).join("");
    return '<div class="rl-block">' +
      (b.title ? '<h4 class="rl-h4">' + inline(b.title) + "</h4>" : "") +
      '<ul class="rl-list">' + items + "</ul></div>";
  }

  function blockSteps(b) {
    const items = (b.items || []).map(function (t) {
      return '<li data-search="' + escAttr(t) + '">' + inline(t) + "</li>";
    }).join("");
    return '<div class="rl-block">' +
      (b.title ? '<h4 class="rl-h4">' + inline(b.title) + "</h4>" : "") +
      '<ol class="rl-steps">' + items + "</ol></div>";
  }

  function blockPairs(b) {
    const items = (b.items || []).map(function (p, i) {
      const text = (p.a.w + p.a.ipa + p.b.w + p.b.ipa + (p.note || ""));
      return '<div class="rl-pair" data-i="' + i + '" data-search="' + escAttr(text) + '">' +
        '<div class="rl-pair-row">' +
          '<button type="button" class="rl-pair-btn" data-word="' + escAttr(p.a.w) + '">' +
            '<span class="rl-pair-w">' + esc(p.a.w) + "</span>" +
            '<span class="ipa">' + esc(p.a.ipa) + "</span>" +
            '<svg class="ico"><use href="#i-speaker"></use></svg>' +
          "</button>" +
          '<span class="rl-pair-arrow">→</span>' +
          '<button type="button" class="rl-pair-btn on" data-word="' + escAttr(p.b.w) + '">' +
            '<span class="rl-pair-w">' + esc(p.b.w) + "</span>" +
            '<span class="ipa">' + esc(p.b.ipa) + "</span>" +
            '<svg class="ico"><use href="#i-speaker"></use></svg>' +
          "</button>" +
        "</div>" +
        '<div class="rl-pair-note">' + inline(p.note || "") + "</div>" +
        "</div>";
    }).join("");
    return '<div class="rl-block">' +
      (b.title ? '<h4 class="rl-h4">' + inline(b.title) + "</h4>" : "") +
      '<div class="rl-pairs">' + items + "</div></div>";
  }

  function blockChecklist(b) {
    const saved = loadSelf();
    const items = (b.items || []).map(function (t, i) {
      const on = saved.indexOf(i) >= 0 ? " checked" : "";
      return '<li data-search="' + escAttr(t) + '">' +
        '<label class="rl-check"><input type="checkbox" data-self="' + i + '"' + on + ">" +
        "<span>" + inline(t) + "</span></label></li>";
    }).join("");
    return '<div class="rl-block">' +
      (b.title ? '<h4 class="rl-h4">' + inline(b.title) + "</h4>" : "") +
      '<ul class="rl-checklist">' + items + "</ul>" +
      '<div class="rl-self-bar"><button class="btn btn-sm" id="rlSelfReset" type="button">清空勾选</button></div>' +
      "</div>";
  }

  /* ---------- 26 字母 ---------- */
  function letterRows(item) {
    return item.rows.map(function (r) {
      return "<tr>" +
        "<td>" + phChip(r.p) + "</td>" +
        '<td class="rl-words">' + (r.words || []).map(function (p) { return wordChip(p[0], p[1], null, p[2]); }).join("") + "</td>" +
        '<td class="rl-cond">' + esc(r.cond) + "</td>" +
        "</tr>";
    }).join("");
  }

  function renderLetterDetail(item) {
    return '<div class="rl-letter-head">' +
        '<span class="rl-letter-big">' + esc(item.letter) + "</span>" +
        '<div class="rl-letter-meta">' +
          '<div class="rl-letter-name">字母名 ' + esc(item.name) + "</div>" +
          '<div class="muted">' + esc(item.kind || "") + "字母 · " + item.rows.length + " 种常见读法</div>" +
        "</div>" +
        '<button type="button" class="btn btn-soft btn-sm" data-word="' + escAttr(item.letter) + '" data-name="1">' +
          icon("speaker") + "读字母名</button>" +
      "</div>" +
      '<div class="rl-scroll"><table class="rl-table rl-table-letter"><thead><tr>' +
        "<th>发音</th><th>例词</th><th>出现条件</th></tr></thead><tbody>" +
        letterRows(item) + "</tbody></table></div>" +
      (item.note ? '<div class="rl-callout brand rl-letter-note"><div class="rl-callout-t">记忆点</div>' +
        '<div class="rl-callout-b">' + inline(item.note) + "</div></div>" : "");
  }

  function blockLetters() {
    const grid = state.letters.map(function (item) {
      const text = [item.letter, item.name, item.kind].concat(item.rows.map(function (r) {
        return r.p + " " + r.cond + " " + (r.words || []).map(function (p) { return p[0] + p[1] + (p[2] || ""); }).join(" ");
      })).join(" ");
      return '<button type="button" class="rl-letter' + (item.letter === state.active ? " on" : "") + '"' +
        ' data-letter="' + escAttr(item.letter) + '" data-search="' + escAttr(text) + '">' +
        '<b>' + esc(item.letter) + "</b><span>" + esc(item.name) + "</span></button>";
    }).join("");

    const active = state.letters.filter(function (x) { return x.letter === state.active; })[0] || state.letters[0];
    return '<div class="rl-block rl-letters">' +
      '<div class="rl-letter-detail" id="rlLetterDetail">' + (active ? renderLetterDetail(active) : "") + "</div>" +
      '<div class="rl-letter-grid" id="rlLetterGrid">' + grid + "</div>" +
      '<p class="muted rl-letter-hint" id="rlLetterEmpty" hidden>没有匹配的字母</p>' +
      "</div>";
  }

  function renderBlock(b) {
    switch (b.type) {
      case "table": return blockTable(b);
      case "callout": return blockCallout(b);
      case "list": return blockList(b);
      case "steps": return blockSteps(b);
      case "pairs": return blockPairs(b);
      case "checklist": return blockChecklist(b);
      case "letters": return blockLetters();
      default: return "";
    }
  }

  function renderChapter(ch) {
    return '<section class="panel rl-sec" id="sec-' + escAttr(ch.id) + '" data-chapter="' + escAttr(ch.id) + '">' +
      '<div class="panel-head"><h3>' + esc(ch.title) + '</h3>' +
        '<span class="sub">' + esc(ch.tag || "") + "</span></div>" +
      '<div class="panel-body">' +
        (ch.lead ? '<p class="rl-lead">' + inline(ch.lead) + "</p>" : "") +
        (ch.blocks || []).map(renderBlock).join("") +
      "</div></section>";
  }

  function renderToc(chapters) {
    tocEl.innerHTML = chapters.map(function (ch, i) {
      return '<a class="rl-toc-item' + (i === 0 ? " on" : "") + '" href="#sec-' + escAttr(ch.id) + '">' +
        '<span class="rl-toc-tag">' + esc(ch.tag || "") + "</span>" +
        "<span>" + esc(ch.title) + "</span></a>";
    }).join("");
  }

  /* ---------- 自测勾选 ---------- */
  function loadSelf() {
    try {
      const arr = JSON.parse(localStorage.getItem(SELF_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveSelf(arr) {
    try { localStorage.setItem(SELF_KEY, JSON.stringify(arr)); } catch (e) { /* 忽略隐私模式 */ }
  }

  function updateSelfStat() {
    const boxes = mainEl.querySelectorAll("input[data-self]");
    const el = document.getElementById("rlSelf");
    if (!el) return;
    if (!boxes.length) { el.textContent = "—"; return; }
    let on = 0;
    boxes.forEach(function (b) { if (b.checked) on += 1; });
    el.innerHTML = on + "<small>/" + boxes.length + "</small>";
  }

  /* ---------- 搜索过滤 ---------- */
  function selectLetter(letter) {
    state.active = letter;
    const item = state.letters.filter(function (x) { return x.letter === letter; })[0];
    const detail = document.getElementById("rlLetterDetail");
    if (item && detail) {
      detail.innerHTML = renderLetterDetail(item);
      detail.hidden = false;
    }
    document.querySelectorAll(".rl-letter").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-letter") === letter);
    });
  }

  function applyFilter() {
    const q = state.query.trim().toLowerCase();
    const single = /^[a-z]$/.test(q);
    mainEl.querySelectorAll("[data-search]").forEach(function (el) {
      el.hidden = !!q && el.getAttribute("data-search").toLowerCase().indexOf(q) < 0;
    });

    /* 表：整表无匹配就藏；字母卡片全藏时给提示 */
    mainEl.querySelectorAll(".rl-table").forEach(function (tb) {
      let any = false;
      tb.querySelectorAll("tbody tr").forEach(function (tr) { if (!tr.hidden) any = true; });
      const wrap = tb.closest(".rl-scroll");
      if (wrap) wrap.hidden = !!q && !any;
    });

    const grid = document.getElementById("rlLetterGrid");
    if (grid) {
      let any = false;
      grid.querySelectorAll(".rl-letter").forEach(function (b) { if (!b.hidden) any = true; });
      const empty = document.getElementById("rlLetterEmpty");
      if (empty) empty.hidden = !q || any;
      const detail = document.getElementById("rlLetterDetail");
      if (detail) detail.hidden = !!q && !single;
    }

    /* 只输入一个字母时，直接展开这个字母的详情 */
    if (single) {
      const up = q.toUpperCase();
      if (state.letters.some(function (x) { return x.letter === up; }) && state.active !== up) {
        selectLetter(up);
      }
    }

    mainEl.querySelectorAll(".rl-sec").forEach(function (sec) {
      sec.querySelectorAll(".rl-block").forEach(function (blk) {
        if (!q) { blk.hidden = false; return; }
        let any = false;
        blk.querySelectorAll("[data-search]").forEach(function (c) {
          if (!c.hidden && !c.closest("[hidden]")) any = true;
        });
        const own = blk.getAttribute("data-search");
        if (!any && own && own.toLowerCase().indexOf(q) >= 0) any = true;
        blk.hidden = !any;
      });
      let shown = false;
      sec.querySelectorAll(".rl-block").forEach(function (blk) { if (!blk.hidden) shown = true; });
      sec.hidden = !!q && !shown;
    });
  }

  /* ---------- 滚动高亮 ---------- */
  function initSpy() {
    const links = Array.prototype.slice.call(tocEl.querySelectorAll(".rl-toc-item"));
    if (!("IntersectionObserver" in window)) return;
    const map = {};
    links.forEach(function (a) { map[a.getAttribute("href").slice(1)] = a; });
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) { a.classList.remove("on"); });
        const link = map[en.target.id];
        if (link) link.classList.add("on");
      });
    }, { rootMargin: "-96px 0px -68% 0px", threshold: 0 });
    mainEl.querySelectorAll(".rl-sec").forEach(function (sec) { io.observe(sec); });
  }

  /* ---------- 事件 ---------- */
  function bindEvents() {
    document.addEventListener("click", function (ev) {
      const ph = ev.target.closest("[data-ph]");
      if (ph) { playPhoneme(ph.getAttribute("data-ph"), ph); return; }

      const letter = ev.target.closest("[data-letter]");
      if (letter) {
        selectLetter(letter.getAttribute("data-letter"));
        return;
      }

      const word = ev.target.closest("[data-word]");
      if (word) {
        const text = word.getAttribute("data-word");
        const lang = word.getAttribute("data-lang") || undefined;
        if (word.getAttribute("data-name")) speak(text, { lang: "en-GB", rate: 0.7 });
        else speak(text, lang ? { lang: lang } : undefined);
        return;
      }

      if (ev.target.id === "rlSelfReset") {
        mainEl.querySelectorAll("input[data-self]").forEach(function (b) { b.checked = false; });
        saveSelf([]);
        updateSelfStat();
        toast("自测勾选已清空", "ok");
      }
    });

    document.addEventListener("change", function (ev) {
      const box = ev.target.closest("input[data-self]");
      if (!box) return;
      const i = Number(box.getAttribute("data-self"));
      let arr = loadSelf();
      if (box.checked) { if (arr.indexOf(i) < 0) arr.push(i); }
      else { arr = arr.filter(function (x) { return x !== i; }); }
      saveSelf(arr);
      updateSelfStat();
    });

    if (searchEl) {
      let timer = null;
      searchEl.addEventListener("input", function () {
        clearTimeout(timer);
        const val = searchEl.value;
        timer = setTimeout(function () {
          state.query = val;
          applyFilter();
        }, 120);
      });
    }

    tocEl.addEventListener("click", function (ev) {
      const a = ev.target.closest(".rl-toc-item");
      if (!a) return;
      ev.preventDefault();
      const id = a.getAttribute("href").slice(1);
      const sec = document.getElementById(id);
      if (sec) scrollToEl(sec);
      tocEl.querySelectorAll(".rl-toc-item").forEach(function (x) { x.classList.remove("on"); });
      a.classList.add("on");
    });

    bindFab();
  }

  /* 平滑滚动；不支持平滑动画（部分内嵌浏览器 / 老版本）时 700ms 后直接跳到位 */
  function scrollToEl(el, offset) {
    const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - (offset || 84));
    try {
      window.scrollTo({ top: top, behavior: "smooth" });
    } catch (e) {
      window.scrollTo(0, top);
      return;
    }
    setTimeout(function () {
      if (Math.abs(window.scrollY - top) > 32) window.scrollTo(0, top);
    }, 700);
  }

  /* 窄屏下目录会随页面滚走，给一个回到目录的浮动按钮 */
  function bindFab() {
    const fab = document.getElementById("rlTocFab");
    if (!fab) return;
    fab.addEventListener("click", function () {
      const side = document.querySelector(".rl-side");
      if (side) scrollToEl(side, 12);
      if (searchEl) setTimeout(function () { searchEl.focus({ preventScroll: true }); }, 760);
    });
    let ticking = false;
    function sync() {
      const narrow = window.matchMedia("(max-width: 980px)").matches;
      const show = narrow && window.scrollY > 480;
      if (fab.hidden === show) fab.hidden = !show;
    }
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; sync(); });
    }, { passive: true });
    window.addEventListener("resize", sync);
    sync();
  }

  /* ---------- 启动 ---------- */
  function countEntries(data) {
    let n = 0;
    (data.chapters || []).forEach(function (ch) {
      (ch.blocks || []).forEach(function (b) {
        if (b.type === "table") n += (b.rows || []).length;
        if (b.type === "list" || b.type === "steps" || b.type === "checklist" || b.type === "pairs") {
          n += (b.items || []).length;
        }
      });
    });
    n += (data.letters || []).reduce(function (sum, it) { return sum + it.rows.length; }, 0);
    return n;
  }

  async function boot() {
    let data;
    try {
      data = await api.get("/api/rules");
    } catch (e) {
      mainEl.innerHTML = '<div class="panel"><div class="panel-body">' +
        '<p class="muted">规则数据加载失败：' + esc(e.message || e) + "</p></div></div>";
      return;
    }
    state.data = data;
    state.letters = data.letters || [];

    (data.meta && data.meta.phonemes ? data.meta.phonemes : []).forEach(function (p) {
      state.phSet[p] = true;
    });

    mainEl.innerHTML = (data.chapters || []).map(renderChapter).join("");
    renderToc(data.chapters || []);
    initSpy();
    bindEvents();

    const entries = document.getElementById("rlEntries");
    if (entries) entries.innerHTML = countEntries(data) + "<small>条</small>";
    const sub = document.getElementById("rlTocSub");
    if (sub) sub.textContent = (data.chapters || []).length + " 章";
    updateSelfStat();
  }

  boot();
})();
