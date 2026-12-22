/* 单词学习：教材导航 + 浏览 / 卡片 / 测验三种模式 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, fmtSec, openDetail, withBusy } = window.ELS;

  const area = document.getElementById("studyArea");
  const pager = document.getElementById("pager");
  const bookList = document.getElementById("bookList");
  const unitList = document.getElementById("unitList");
  const unitHead = document.getElementById("unitHead");
  const unitSub = document.getElementById("unitSub");
  const scopeChip = document.getElementById("scopeChip");
  const statusFilter = document.getElementById("statusFilter");
  const perFilter = document.getElementById("perFilter");
  const wordSearch = document.getElementById("wordSearch");

  const detailCache = {};
  let loadSeq = 0;
  let bookSeq = 0;

  const state = {
    library: {},
    stage: "小学",
    bookId: null,
    bookName: "",
    unitId: null,
    unitTitle: "",
    unitCount: 0,
    mode: "browse",
    status: "",
    q: "",
    page: 1,
    per: 50,
    total: 0,
    pages: 1,
    items: [],
    deck: [],
    idx: 0,
    revealed: false,
    stats: { good: 0, bad: 0, start: 0 }
  };

  const params = new URLSearchParams(location.search);

  /* ---------- 工具 ---------- */
  function syncUrl() {
    const p = new URLSearchParams();
    if (state.bookId) p.set("book", state.bookId);
    if (state.unitId) p.set("unit", state.unitId);
    if (state.mode !== "browse") p.set("mode", state.mode);
    if (state.status) p.set("status", state.status);
    if (state.q) p.set("q", state.q);
    const url = "/words" + (p.toString() ? "?" + p.toString() : "");
    history.replaceState(null, "", url);
  }

  function setScope() {
    const parts = [state.bookName || "—"];
    parts.push(state.unitTitle || "全部单元");
    scopeChip.textContent = parts.join(" · ") + " · " + state.total + " 词";
  }

  function emptyBox(title, desc, action) {
    return '<div class="word-list"><div class="empty">' +
      '<div class="empty-ico">' + icon("book") + "</div>" +
      "<h4>" + esc(title) + "</h4><p>" + esc(desc) + "</p>" +
      (action ? '<p style="margin-top:14px">' + action + "</p>" : "") +
      "</div></div>";
  }

  async function ensureDetail(id) {
    if (detailCache[id]) return detailCache[id];
    const d = await api.get("/api/words/" + id);
    detailCache[id] = d;
    return d;
  }

  /* ---------- 教材导航 ---------- */
  function renderBooks() {
    const books = state.library[state.stage] || [];
    if (!books.length) {
      bookList.innerHTML = '<div class="empty" style="padding:20px 8px"><p>暂无教材数据</p></div>';
      return;
    }
    bookList.innerHTML = books.map((b) =>
      '<div class="book-item' + (b.id === state.bookId ? " active" : "") + '" data-book="' + b.id + '">' +
        icon("book") +
        "<span>" + esc(b.book_name) + "</span>" +
        '<span class="cnt">' + b.words + " 词</span>" +
      "</div>").join("");
  }

  function renderUnits(units) {
    state.unitCount = units.reduce((s, u) => s + u.words, 0);
    let html = '<div class="unit-item all' + (state.unitId ? "" : " active") + '" data-unit="">' +
      '<span class="u-title">全部单元</span><span class="cnt">' + state.unitCount + "</span></div>";
    html += units.map((u) =>
      '<div class="unit-item' + (u.id === state.unitId ? " active" : "") + '" data-unit="' + u.id + '">' +
        '<span class="u-no">U' + u.unit_no + "</span>" +
        '<span class="u-title" title="' + escAttr(u.title) + '">' + esc(u.title) + "</span>" +
        '<span class="cnt">' + u.words + "</span>" +
      "</div>").join("");
    unitList.innerHTML = html;
    unitHead.textContent = state.bookName || "单元";
    unitSub.textContent = units.length + " 个单元";
  }

  async function selectBook(book, unitId, skipLoad) {
    const seq = ++bookSeq;
    loadSeq += 1; /* 作废上一册在途的列表请求 */
    state.bookId = book.id;
    state.bookName = book.book_name;
    state.stage = book.stage;
    state.unitId = unitId || null;
    state.unitTitle = "";
    state.page = 1;
    state.deck = [];
    state.idx = 0;
    renderBooks();
    document.querySelectorAll("#stageSeg button").forEach((b) => {
      b.classList.toggle("on", b.dataset.stage === state.stage);
    });
    try {
      const data = await api.get("/api/books/" + book.id + "/units");
      if (seq !== bookSeq) return; /* 已切到别的册，旧单元不覆盖 */
      renderUnits(data.units || []);
      if (state.unitId) {
        const u = (data.units || []).find((x) => x.id === state.unitId);
        if (u) state.unitTitle = u.title;
        else state.unitId = null;
      }
      if (!skipLoad) await loadWords();
    } catch (e) {
      if (seq !== bookSeq) return;
      toast(e.message, "err");
    }
  }

  async function loadLibrary() {
    try {
      const data = await api.get("/api/library");
      state.library = data.stages || {};
      const all = Object.values(state.library).flat();
      const wantedBook = Number(params.get("book") || params.get("book_id")) || null;
      const wantedUnit = Number(params.get("unit") || params.get("unit_id")) || null;
      const wantedStage = params.get("stage");
      let book = all.find((b) => b.id === wantedBook);
      if (!book) {
        const qStage = all.length && all[0].stage;
        state.stage = (wantedStage && (state.library[wantedStage] || []).length) ? wantedStage :
          ((state.library["小学"] && state.library["小学"].length) ? "小学" : qStage);
        book = (state.library[state.stage] || [])[0];
      } else {
        state.stage = book.stage;
      }
      renderBooks();
      if (!book) {
        bookList.innerHTML = '<div class="empty" style="padding:20px 8px"><p>词库为空，请先运行导入脚本</p></div>';
        return;
      }
      await selectBook(book, wantedUnit, true);
      await loadWords();
    } catch (e) {
      toast("教材加载失败：" + e.message, "err");
      bookList.innerHTML = '<div class="empty" style="padding:20px 8px"><p>' + esc(e.message) + "</p></div>";
    }
  }

  /* ---------- 列表模式 ---------- */
  function renderList() {
    if (!state.items.length) {
      area.innerHTML = emptyBox("没有符合条件的单词", "试试切换单元、清除筛选条件，或换个关键词");
      pager.innerHTML = "";
      return;
    }
    area.innerHTML = '<div class="word-list">' + state.items.map((w) =>
      '<div class="word-row" data-id="' + w.id + '">' +
        '<span class="status-dot ' + (w.status || "new") + '"></span>' +
        '<div class="word-main">' +
          '<span class="w">' + esc(w.word) + "</span>" +
          (w.ipa ? '<span class="ipa">/' + esc(w.ipa) + "/</span>" : "") +
          (w.pos ? '<span class="pos">' + esc(w.pos) + "</span>" : "") +
        "</div>" +
        '<div class="word-mean">' + esc(w.meaning) + "</div>" +
        '<div class="word-src">' + esc(w.book_name) + " · " + esc(w.unit_title) + "</div>" +
        '<div class="word-acts">' +
          '<button class="act-btn" data-row-act="speak" data-text="' + escAttr(w.word) + '" title="播放发音">' + icon("speaker") + "</button>" +
          '<button class="act-btn' + (w.favorite ? " on" : "") + '" data-row-act="fav" data-id="' + w.id + '" title="收藏">' + icon("star") + "</button>" +
          '<button class="act-btn" data-row-act="master" data-id="' + w.id + '" title="标记已掌握">' + icon("check") + "</button>" +
        "</div>" +
      "</div>").join("") + "</div>";
    renderPager();
  }

  function renderPager() {
    if (state.pages <= 1) {
      pager.innerHTML = '<span>共 ' + state.total + ' 个单词</span>';
      return;
    }
    pager.innerHTML =
      '<button class="btn btn-sm" data-page="' + (state.page - 1) + '"' + (state.page <= 1 ? " disabled" : "") + ">" +
      icon("left") + "上一页</button>" +
      "<span>第 " + state.page + " / " + state.pages + " 页 · 共 " + state.total + " 个单词</span>" +
      '<button class="btn btn-sm" data-page="' + (state.page + 1) + '"' + (state.page >= state.pages ? " disabled" : "") + ">" +
      "下一页" + icon("right") + "</button>";
  }

  function patchRow(id, data) {
    const row = area.querySelector('.word-row[data-id="' + id + '"]');
    if (!row) return;
    if (data.status) {
      const dot = row.querySelector(".status-dot");
      if (dot) dot.className = "status-dot " + data.status;
    }
    if (typeof data.favorite === "boolean") {
      const btn = row.querySelector('[data-row-act="fav"]');
      if (btn) btn.classList.toggle("on", data.favorite);
    }
  }

  /* ---------- 卡片模式 ---------- */
  function deckDone(title) {
    const s = state.stats;
    const spent = s.start ? Math.max(1, Math.round((Date.now() - s.start) / 1000)) : 0;
    area.innerHTML = '<div class="stage"><div class="empty" style="padding:34px 20px">' +
      '<div class="empty-ico">' + icon("check") + "</div>" +
      "<h4>" + esc(title) + "</h4>" +
      "<p>本轮学习 " + state.stats.done + " 个单词 · 掌握 " + s.good + " 个 · 需重点复习 " + s.bad + " 个" +
      (spent ? " · 用时 " + fmtSec(spent) : "") + "</p>" +
      '<p style="margin-top:16px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' +
        '<button class="btn btn-primary" data-deck-act="restart">再来一轮</button>' +
        '<button class="btn" data-deck-act="browse">返回浏览模式</button>' +
      "</p></div></div>";
    pager.innerHTML = "";
  }

  function renderCard() {
    const deck = state.deck;
    if (!deck.length) {
      area.innerHTML = emptyBox("当前范围没有单词", "换一个单元或清除筛选条件后再试");
      pager.innerHTML = "";
      return;
    }
    if (state.idx >= deck.length) {
      deckDone("本轮学习完成");
      return;
    }
    const w = deck[state.idx];
    area.innerHTML =
      '<div class="stage">' +
        '<div class="stage-top">' +
          "<span>" + esc(w.book_name) + " · " + esc(w.unit_title) + "</span>" +
          '<span class="right">' +
            '<span class="stage-progress">' + (state.idx + 1) + " / " + deck.length + "</span>" +
            '<button class="btn btn-sm" data-speak="' + escAttr(w.word) + '">' + icon("speaker") + "发音</button>" +
            '<button class="btn btn-sm" data-deck-act="detail" data-id="' + w.id + '">详情</button>' +
            '<button class="btn btn-sm' + (w.favorite ? " btn-soft" : "") + '" data-deck-act="fav" data-id="' + w.id + '">' +
              icon("star") + (w.favorite ? "已收藏" : "收藏") + "</button>" +
          "</span>" +
        "</div>" +
        '<div class="flip-wrap"><div class="flip-card" id="flipCard">' +
          '<div class="flip-face">' +
            '<span class="tag">点击卡片查看释义</span>' +
            "<h2>" + esc(w.word) + "</h2>" +
            '<div class="ipa-line">' + (w.ipa ? "/" + esc(w.ipa) + "/" : "音标缺失") + "</div>" +
            '<div class="pos-line">' + (w.pos ? '<span class="chip chip-brand">' + esc(w.pos) + "</span>" : "") +
              '<span class="chip">' + esc(w.stage) + "</span></div>" +
            '<div class="hint">先在心里回想它的中文意思，再点击卡片翻转</div>' +
          "</div>" +
          '<div class="flip-face back">' +
            '<span class="tag">释义</span>' +
            "<h2>" + esc(w.word) + "</h2>" +
            '<div class="back-scroll" id="cardBack"><div class="line" style="color:#a7abbd;font-size:13px">加载释义中…</div></div>' +
            '<div class="hint">' + esc(w.book_name) + " · " + esc(w.unit_title) + "</div>" +
          "</div>" +
        "</div></div>" +
        '<div class="grade-bar">' +
          '<button class="btn btn-bad" data-grade="forgot">完全忘记<small>很快再复习</small></button>' +
          '<button class="btn btn-warn" data-grade="fuzzy">不太熟悉<small>缩短复习间隔</small></button>' +
          '<button class="btn btn-soft" data-grade="good">基本掌握<small>正常延长间隔</small></button>' +
          '<button class="btn btn-ok" data-grade="easy">非常熟悉<small>更久后复习</small></button>' +
        "</div>" +
        (state.total > deck.length
          ? '<p style="text-align:center;font-size:12px;color:#a7abbd;margin-top:12px">本轮加载 ' +
            deck.length + " 个单词（当前范围共 " + state.total + " 个），选择具体单元可继续学习其余单词</p>"
          : "") +
        '<div class="stage-nav">' +
          '<button class="btn btn-sm" data-deck-act="prev"' + (state.idx <= 0 ? " disabled" : "") + ">" + icon("left") + "上一张</button>" +
          '<button class="btn btn-sm" data-deck-act="flip">翻转卡片</button>' +
          '<button class="btn btn-sm" data-deck-act="next">下一张' + icon("right") + "</button>" +
        "</div>" +
      "</div>";

    const flip = document.getElementById("flipCard");
    if (flip) {
      flip.addEventListener("click", (ev) => {
        if (ev.target.closest("button, a, [data-speak]")) return;
        toggleFlip();
      });
    }
    state.flipLoaded = false;
  }

  async function toggleFlip() {
    const flip = document.getElementById("flipCard");
    if (!flip) return;
    flip.classList.toggle("flipped");
    const flipped = flip.classList.contains("flipped");
    if (!flipped || state.flipLoaded) return;
    state.flipLoaded = true;
    const w = state.deck[state.idx];
    if (!w) return;
    const idx = state.idx;
    const box = document.getElementById("cardBack");
    try {
      const d = await ensureDetail(w.id);
      if (state.idx !== idx || !state.deck[state.idx] || state.deck[state.idx].id !== w.id) return;
      const meanings = (d.meanings || []).filter(Boolean);
      const phrases = (d.phrases || []).slice(0, 5);
      let html = "";
      html += meanings.length > 1
        ? "<ol>" + meanings.map((m) => '<li class="m-item">' + esc(m) + "</li>").join("") + "</ol>"
        : '<div class="m-item" style="font-size:15px;font-weight:600">' + esc(meanings[0] || d.meaning) + "</div>";
      if (phrases.length) {
        html += '<div style="margin-top:12px;font-size:12px;color:#9aa0b2">常见短语</div>';
        html += phrases.map((p) => '<div class="p-item"><b>' + esc(p.en) + "</b> " + esc(p.cn || "") + "</div>").join("");
      }
      box.innerHTML = html;
    } catch (e) {
      if (state.idx !== idx || !state.deck[state.idx] || state.deck[state.idx].id !== w.id) return;
      box.innerHTML = '<div style="color:#d63c3c;font-size:13px">释义加载失败：' + esc(e.message) + "</div>";
      state.flipLoaded = false;
    }
  }

  /* ---------- 测验模式 ---------- */
  function renderQuiz() {
    const deck = state.deck;
    if (!deck.length) {
      area.innerHTML = emptyBox("当前范围没有单词", "换一个单元或清除筛选条件后再试");
      pager.innerHTML = "";
      return;
    }
    if (state.idx >= deck.length) {
      deckDone("本轮测验完成");
      return;
    }
    const w = deck[state.idx];
    area.innerHTML =
      '<div class="quiz-card">' +
        '<div class="stage-top">' +
          "<span>" + esc(w.book_name) + " · " + esc(w.unit_title) + "</span>" +
          '<span class="right"><span class="stage-progress">' + (state.idx + 1) + " / " + deck.length + "</span>" +
            '<button class="btn btn-sm" data-speak="' + escAttr(w.word) + '">' + icon("speaker") + "发音</button>" +
          "</span>" +
        "</div>" +
        '<div class="quiz-q">请先回想下面这个单词的中文意思</div>' +
        '<div class="quiz-word">' + esc(w.word) + "</div>" +
        '<div class="quiz-ipa">' + (w.ipa ? "/" + esc(w.ipa) + "/" : "") +
          (w.pos ? " · " + esc(w.pos) : "") + "</div>" +
        '<div class="quiz-input-row">' +
          '<input class="input" id="quizInput" placeholder="可写下你的答案，再对照（可选）">' +
          '<button class="btn btn-primary" data-deck-act="reveal">显示答案</button>' +
        "</div>" +
        '<div id="quizAnswer"></div>' +
        (state.total > deck.length
          ? '<p style="text-align:center;font-size:12px;color:#a7abbd;margin-top:12px">本轮加载 ' +
            deck.length + " 个单词（当前范围共 " + state.total + " 个），选择具体单元可继续测验其余单词</p>"
          : "") +
        '<div class="stage-nav">' +
          '<button class="btn btn-sm" data-deck-act="prev"' + (state.idx <= 0 ? " disabled" : "") + ">上一个</button>" +
          '<button class="btn btn-sm" data-deck-act="next">跳过</button>' +
        "</div>" +
      "</div>";

    const input = document.getElementById("quizInput");
    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) revealQuiz();
      });
      input.focus();
    }
  }

  async function revealQuiz() {
    const w = state.deck[state.idx];
    const box = document.getElementById("quizAnswer");
    if (!box || !w || state.revealed) return;
    const idx = state.idx;
    state.revealed = true;
    const mine = (document.getElementById("quizInput") || {}).value || "";
    box.innerHTML = '<div class="quiz-answer"><div class="line" style="color:#a7abbd;font-size:12px">加载答案…</div></div>';
    try {
      const d = await ensureDetail(w.id);
      if (state.idx !== idx || !state.deck[state.idx] || state.deck[state.idx].id !== w.id) return;
      const meanings = (d.meanings || []).filter(Boolean);
      const phrases = (d.phrases || []).slice(0, 3);
      let html = '<div class="quiz-answer">';
      html += '<div class="m">' + esc(meanings.length ? meanings.join("；") : d.meaning) + "</div>";
      if (phrases.length) {
        html += '<div class="ph">' + phrases.map((p) => "<b>" + esc(p.en) + "</b> " + esc(p.cn || "")).join(" · ") + "</div>";
      }
      if (mine.trim()) {
        html += '<div class="ph" style="color:#8b90a3">你的答案：' + esc(mine.trim()) + "</div>";
      }
      html += '<div class="ph" style="color:#9aa0b2">出处：' + esc(d.book_name) + " · " + esc(d.unit_title) + "</div>";
      html += "</div>";
      html += '<div class="quiz-actions">' +
        '<button class="btn btn-bad" data-quiz-grade="forgot">答错了</button>' +
        '<button class="btn btn-ok" data-quiz-grade="good">答对了</button>' +
        "</div>";
      box.innerHTML = html;
    } catch (e) {
      if (state.idx !== idx || !state.deck[state.idx] || state.deck[state.idx].id !== w.id) return;
      state.revealed = false; /* 加载失败允许重新点「显示答案」 */
      box.innerHTML = '<div class="quiz-answer" style="color:#d63c3c">答案加载失败：' + esc(e.message) + "</div>";
    }
  }

  /* ---------- 数据加载 ---------- */
  function loading() {
    if (state.mode === "browse") {
      area.innerHTML = '<div class="word-list">' +
        '<div class="word-row"><div class="skeleton" style="height:16px;width:55%"></div></div>' +
        '<div class="word-row"><div class="skeleton" style="height:16px;width:70%"></div></div>' +
        '<div class="word-row"><div class="skeleton" style="height:16px;width:45%"></div></div></div>';
    } else {
      area.innerHTML = '<div class="stage"><div class="skeleton" style="height:280px"></div></div>';
    }
    pager.innerHTML = "";
  }

  async function loadWords(opts) {
    opts = opts || {};
    const useDeck = state.mode !== "browse";
    const per = useDeck ? 100 : state.per;
    const page = useDeck ? 1 : state.page;

    let url = "/api/words?per=" + per + "&page=" + page;
    if (state.bookId) url += "&book_id=" + state.bookId;
    if (state.unitId) url += "&unit_id=" + state.unitId;
    if (state.q) url += "&q=" + encodeURIComponent(state.q);
    if (state.status === "favorite") url += "&favorite=1";
    else if (state.status) url += "&status=" + state.status;

    const seq = ++loadSeq;
    loading();
    try {
      const data = await api.get(url);
      if (seq !== loadSeq) return; /* 只渲染最新一次列表请求 */
      state.total = data.total || 0;
      state.pages = data.pages || 1;
      state.items = data.items || [];
      setScope();

      if (useDeck) {
        if (opts.keepDeck && state.deck.length) {
          // 卡片 / 测验切换时保留当前进度
        } else {
          state.deck = state.items;
          state.idx = 0;
          state.revealed = false;
          state.flipLoaded = false;
          state.stats = { good: 0, bad: 0, done: 0, start: Date.now() };
        }
        if (state.mode === "card") renderCard();
        else renderQuiz();
      } else {
        renderList();
      }
      syncUrl();
    } catch (e) {
      if (seq !== loadSeq) return;
      toast(e.message, "err");
      area.innerHTML = emptyBox("加载失败", e.message, '<button class="btn btn-primary btn-sm" data-deck-act="retry">重新加载</button>');
    }
  }

  async function grade(wordId, grade, markGood) {
    if (state.gradingBusy) return false;
    state.gradingBusy = true;
    try {
      const r = await api.post("/api/progress", { word_id: wordId, grade: grade });
      const nextStatus = (r && r.progress && r.progress.status) || "learning";
      state.stats.done = (state.stats.done || 0) + 1;
      if (markGood) state.stats.good += 1;
      else state.stats.bad += 1;
      window.ELS.refreshReminder();
      document.dispatchEvent(new CustomEvent("els:progress", { detail: { wordId: wordId, status: nextStatus } }));
      return true;
    } catch (e) {
      toast("保存学习进度失败：" + e.message, "err");
      return false;
    } finally {
      state.gradingBusy = false;
    }
  }

  function setDeckNavDisabled(disabled) {
    area.querySelectorAll("[data-grade], [data-quiz-grade], [data-deck-act]").forEach((b) => {
      b.disabled = disabled || (b.dataset.deckAct === "prev" && state.idx <= 0);
    });
  }

  async function nextCard() {
    state.idx += 1;
    state.revealed = false;
    state.flipLoaded = false;
    if (state.mode === "card") renderCard();
    else renderQuiz();
  }

  /* ---------- 事件 ---------- */
  bookList.addEventListener("click", (ev) => {
    if (state.gradingBusy) return;
    const item = ev.target.closest(".book-item");
    if (!item) return;
    const books = state.library[state.stage] || [];
    const book = books.find((b) => b.id === Number(item.dataset.book));
    if (book) { state.unitId = null; state.unitTitle = ""; selectBook(book); }
  });

  document.getElementById("stageSeg").addEventListener("click", (ev) => {
    if (state.gradingBusy) return;
    const btn = ev.target.closest("button[data-stage]");
    if (!btn) return;
    const stage = btn.dataset.stage;
    if (stage === state.stage) return;
    state.stage = stage;
    document.querySelectorAll("#stageSeg button").forEach((b) => b.classList.toggle("on", b === btn));
    renderBooks();
    const book = (state.library[stage] || [])[0];
    if (book) { state.unitId = null; state.bookId = null; selectBook(book); }
  });

  unitList.addEventListener("click", (ev) => {
    if (state.gradingBusy) return;
    const item = ev.target.closest(".unit-item");
    if (!item) return;
    const raw = item.dataset.unit;
    state.unitId = raw ? Number(raw) : null;
    state.unitTitle = raw ? (item.querySelector(".u-title").textContent || "") : "";
    state.page = 1;
    state.deck = [];
    state.idx = 0;
    unitList.querySelectorAll(".unit-item").forEach((el) => el.classList.toggle("active", el === item));
    loadWords();
  });

  document.getElementById("modeSeg").addEventListener("click", (ev) => {
    if (state.gradingBusy) return;
    const btn = ev.target.closest("button[data-mode]");
    if (!btn) return;
    const mode = btn.dataset.mode;
    if (mode === state.mode) return;
    const keep = (state.mode === "card" || state.mode === "quiz") && (mode === "card" || mode === "quiz");
    state.mode = mode;
    document.querySelectorAll("#modeSeg button").forEach((b) => b.classList.toggle("on", b === btn));
    if (mode === "browse") {
      state.page = 1;
      loadWords();
    } else {
      loadWords({ keepDeck: keep });
    }
  });

  statusFilter.addEventListener("change", () => {
    state.status = statusFilter.value;
    state.page = 1;
    state.deck = [];
    state.idx = 0;
    loadWords();
  });

  perFilter.addEventListener("change", () => {
    state.per = Number(perFilter.value) || 50;
    state.page = 1;
    loadWords();
  });

  let searchTimer = null;
  wordSearch.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = wordSearch.value.trim();
      state.page = 1;
      state.deck = [];
      state.idx = 0;
      loadWords();
    }, 320);
  });

  pager.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-page]");
    if (!btn || btn.disabled) return;
    const page = Number(btn.dataset.page);
    if (!page || page === state.page) return;
    state.page = page;
    loadWords();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  area.addEventListener("click", async (ev) => {
    const act = ev.target.closest("[data-row-act]");
    if (act) {
      ev.stopPropagation();
      const id = Number(act.dataset.id);
      if (act.dataset.rowAct === "speak") {
        window.ELS.speak(act.dataset.text);
      } else if (act.dataset.rowAct === "fav") {
        await withBusy(act, async () => {
          try {
            const r = await api.post("/api/favorites/toggle", { word_id: id });
            act.classList.toggle("on", r.favorite);
            const w = state.items.find((x) => x.id === id);
            if (w) w.favorite = r.favorite;
            toast(r.favorite ? "已加入收藏" : "已取消收藏");
          } catch (e) { toast(e.message, "err"); }
        });
      } else if (act.dataset.rowAct === "master") {
        await withBusy(act, async () => {
          try {
            await api.post("/api/progress/mark", { word_id: id, status: "mastered" });
            const row = act.closest(".word-row");
            if (row) {
              const dot = row.querySelector(".status-dot");
              if (dot) dot.className = "status-dot mastered";
            }
            const w = state.items.find((x) => x.id === id);
            if (w) w.status = "mastered";
            delete detailCache[id];
            toast("已标记为掌握");
            window.ELS.refreshReminder();
            document.dispatchEvent(new CustomEvent("els:progress", { detail: { wordId: id, status: "mastered" } }));
          } catch (e) { toast(e.message, "err"); }
        });
      }
      return;
    }

    const deckAct = ev.target.closest("[data-deck-act]");
    if (deckAct) {
      if (state.gradingBusy) return; /* 评分期间不切题 / 不导航 */
      const a = deckAct.dataset.deckAct;
      if (a === "prev") {
        if (state.idx > 0) {
          state.idx -= 1;
          state.revealed = false;
          state.flipLoaded = false;
          if (state.mode === "card") renderCard(); else renderQuiz();
        }
      } else if (a === "next") {
        nextCard();
      } else if (a === "flip") {
        toggleFlip();
      } else if (a === "reveal") {
        revealQuiz();
      } else if (a === "detail") {
        openDetail(Number(deckAct.dataset.id));
      } else if (a === "fav") {
        const id = Number(deckAct.dataset.id);
        await withBusy(deckAct, async () => {
          try {
            const r = await api.post("/api/favorites/toggle", { word_id: id });
            const w = state.deck.find((x) => x.id === id);
            if (w) w.favorite = r.favorite;
            deckAct.innerHTML = icon("star") + (r.favorite ? "已收藏" : "收藏");
            deckAct.classList.toggle("btn-soft", r.favorite);
            toast(r.favorite ? "已加入收藏" : "已取消收藏");
          } catch (e) { toast(e.message, "err"); }
        });
      } else if (a === "restart") {
        state.idx = 0;
        state.revealed = false;
        state.flipLoaded = false;
        state.stats = { good: 0, bad: 0, done: 0, start: Date.now() };
        if (state.mode === "card") renderCard(); else renderQuiz();
      } else if (a === "browse") {
        document.querySelector('#modeSeg button[data-mode="browse"]').click();
      } else if (a === "retry") {
        loadWords();
      }
      return;
    }

    const gradeBtn = ev.target.closest("[data-grade]");
    if (gradeBtn) {
      if (state.gradingBusy) return;
      const g = gradeBtn.dataset.grade;
      const w = state.deck[state.idx];
      if (!w) return;
      const idx = state.idx;
      setDeckNavDisabled(true);
      const ok = await grade(w.id, g, g === "good" || g === "easy");
      if (state.idx !== idx || !state.deck[state.idx] || state.deck[state.idx].id !== w.id) return;
      setDeckNavDisabled(false);
      if (ok) {
        toast(g === "forgot" ? "已记录：完全忘记" : g === "fuzzy" ? "已记录：不太熟悉" : g === "good" ? "已记录：基本掌握" : "已记录：非常熟悉");
        nextCard();
      }
      return;
    }

    const quizGrade = ev.target.closest("[data-quiz-grade]");
    if (quizGrade) {
      if (state.gradingBusy) return;
      const g = quizGrade.dataset.quizGrade;
      const w = state.deck[state.idx];
      if (!w) return;
      const idx = state.idx;
      setDeckNavDisabled(true);
      const ok = await grade(w.id, g, g === "good");
      if (state.idx !== idx || !state.deck[state.idx] || state.deck[state.idx].id !== w.id) return;
      setDeckNavDisabled(false);
      if (ok) nextCard();
      return;
    }

    const row = ev.target.closest(".word-row");
    if (row && row.dataset.id) {
      openDetail(Number(row.dataset.id));
    }
  });

  /* 详情抽屉中的操作同步回列表 */
  document.addEventListener("els:favorite", (ev) => {
    const { wordId, favorite } = ev.detail;
    delete detailCache[wordId];
    patchRow(wordId, { favorite });
    state.items.forEach((w) => { if (w.id === wordId) w.favorite = favorite; });
    state.deck.forEach((w) => { if (w.id === wordId) w.favorite = favorite; });
  });
  document.addEventListener("els:progress", (ev) => {
    const { wordId, status } = ev.detail;
    delete detailCache[wordId];
    const next = status || "learning";
    state.items.forEach((w) => { if (w.id === wordId) w.status = next; });
    state.deck.forEach((w) => { if (w.id === wordId) w.status = next; });
    const row = area.querySelector('.word-row[data-id="' + wordId + '"]');
    if (row) {
      const dot = row.querySelector(".status-dot");
      if (dot && (status || dot.classList.contains("new"))) {
        dot.className = "status-dot " + next;
      }
    }
  });

  /* 卡片模式键盘快捷键：空格翻面、1-4 评分、左右切卡 */
  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (state.gradingBusy) return;
    if (state.mode !== "card" || !state.deck.length || state.idx >= state.deck.length) return;
    if (e.target.closest("input, textarea, select")) return;
    if (document.getElementById("wordDrawer").classList.contains("open") || document.querySelector(".confirm-mask")) return;
    const map = { "1": "forgot", "2": "fuzzy", "3": "good", "4": "easy" };
    if (e.key === " ") {
      e.preventDefault();
      toggleFlip();
    } else if (e.key === "ArrowLeft" && state.idx > 0) {
      state.idx -= 1; state.revealed = false; state.flipLoaded = false; renderCard();
    } else if (e.key === "ArrowRight") {
      nextCard();
    } else if (map[e.key]) {
      const btn = area.querySelector('[data-grade="' + map[e.key] + '"]');
      if (btn) btn.click();
    }
  });

  /* ---------- 启动 ---------- */
  function boot() {
    if (params.get("mode") === "card" || params.get("mode") === "quiz") state.mode = params.get("mode");
    if (params.get("status")) state.status = params.get("status");
    if (params.get("q")) state.q = params.get("q");
    document.querySelectorAll("#modeSeg button").forEach((b) => {
      b.classList.toggle("on", b.dataset.mode === state.mode);
    });
    statusFilter.value = state.status;
    wordSearch.value = state.q;
    loadLibrary();
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
