/* 单词测试：设置 → 答题 → 服务端判分 → 答题明细 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, speak, fmtSec, hasEnglishVoice, ensureEnglishVoice, confirm } = window.ELS;

  const state = {
    scope: "all", bookId: null, unitId: null, count: 10, diff: "normal",
    types: [], questions: [], idx: 0, answers: {}, startTs: 0, busy: false, meta: {}, session: ""
  };

  const setupEl = document.getElementById("testSetup");
  const stageEl = document.getElementById("testStage");
  const scopeSel = document.getElementById("scopeSel");
  const bookField = document.getElementById("bookField");
  const unitField = document.getElementById("unitField");
  const bookSel = document.getElementById("bookSel");
  const unitSel = document.getElementById("unitSel");

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /* ---------- 基础数据 ---------- */
  async function loadOptions() {
    try {
      const d = await api.get("/api/test/options");
      const c = d.counts;
      setText("tcTotal", c.total);
      setText("tcStudied", c.studied);
      setText("tcFav", c.favorite);
      setText("tcAcc", d.history.count ? d.history.accuracy + "%" : "—");
      setText("historyHint",
        d.history.count ? "历史测试 " + d.history.count + " 次 · 平均正确率 " + d.history.accuracy + "%"
          : "还没有测试记录，先从 10 题开始吧");

      const labels = {
        all: "全部词库（" + c.total + "）",
        primary: "小学英语（" + c.primary + "）",
        junior: "初中英语（" + c.junior + "）",
        senior: "高中英语（" + c.senior + "）",
        studied: "已学习单词（" + c.studied + "）",
        unmastered: "未掌握单词（" + c.unmastered + "）",
        favorite: "收藏单词（" + c.favorite + "）",
        wrong: "错题单词（" + c.wrong + "）"
      };
      [...scopeSel.options].forEach((o) => {
        if (labels[o.value]) o.textContent = labels[o.value];
      });

      document.getElementById("typeGrid").innerHTML = d.types.map((t) =>
        '<label class="check"><input type="checkbox" value="' + t.key + '" checked><span>' + esc(t.name) + "</span></label>"
      ).join("");
      state.types = d.types.map((t) => t.key);
      document.querySelectorAll("#typeGrid input").forEach((i) => {
        i.addEventListener("change", () => {
          state.types = [...document.querySelectorAll("#typeGrid input:checked")].map((x) => x.value);
        });
      });
    } catch (e) {
      toast("测试数据加载失败：" + e.message, "err");
    }
  }

  async function loadBooks() {
    try {
      const d = await api.get("/api/library");
      let html = "";
      const order = ["小学", "初中", "高中"].concat(Object.keys(d.stages).filter((k) => k !== "小学" && k !== "初中" && k !== "高中"));
      order.forEach((stage) => {
        if (!d.stages[stage]) return;
        html += '<optgroup label="' + esc(stage) + '">';
        d.stages[stage].forEach((b) => {
          html += '<option value="' + b.id + '">' + esc(b.book_name) + "（" + b.words + " 词）</option>";
        });
        html += "</optgroup>";
      });
      bookSel.innerHTML = html;
      state.bookId = Number(bookSel.value) || null;
      if (scopeSel.value === "unit") loadUnits(state.bookId);
    } catch (e) {
      toast("教材列表加载失败：" + e.message, "err");
    }
  }

  async function loadUnits(bookId) {
    if (!bookId) return;
    try {
      const d = await api.get("/api/books/" + bookId + "/units");
      unitSel.innerHTML = d.units.map((u) =>
        '<option value="' + u.id + '">' + esc(u.title) + "（" + u.words + " 词）</option>"
      ).join("");
      state.unitId = Number(unitSel.value) || null;
    } catch (e) {
      toast("单元列表加载失败：" + e.message, "err");
    }
  }

  /* ---------- 设置区 ---------- */
  scopeSel.addEventListener("change", () => {
    state.scope = scopeSel.value;
    bookField.hidden = !(state.scope === "book" || state.scope === "unit");
    unitField.hidden = state.scope !== "unit";
    if (bookField.hidden === false && !bookSel.options.length) loadBooks();
    if (state.scope === "unit" && state.bookId) loadUnits(state.bookId);
  });
  bookSel.addEventListener("change", () => {
    state.bookId = Number(bookSel.value) || null;
    if (state.scope === "unit") loadUnits(state.bookId);
  });
  unitSel.addEventListener("change", () => {
    state.unitId = Number(unitSel.value) || null;
  });
  document.getElementById("countSel").addEventListener("change", (e) => {
    state.count = Number(e.target.value) || 10;
  });
  document.querySelectorAll("#diffSeg button").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#diffSeg button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      state.diff = b.dataset.diff;
    });
  });

  async function startTest() {
    if (state.busy) return;
    const btn = document.getElementById("startTest");
    if (!state.types.length) { toast("请至少选择一种题型", "err"); return; }
    if ((state.scope === "book" || state.scope === "unit") && !state.bookId) {
      toast("请先选择教材册次", "err");
      return;
    }
    if (state.scope === "unit" && !state.unitId) { toast("请先选择单元", "err"); return; }
    state.busy = true;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.textContent = "正在出题…";
    try {
      const body = {
        scope: state.scope, types: state.types, count: state.count,
        difficulty: state.diff, book_id: state.bookId, unit_id: state.unitId
      };
      const d = await api.post("/api/test/generate", body);
      state.questions = d.questions || [];
      state.session = d.session || "";
      state.meta = { scope: d.scope, difficulty: d.difficulty, types: d.types };
      state.idx = 0;
      state.answers = {};
      if (!state.questions.length) {
        setupEl.hidden = false;
        stageEl.innerHTML = "";
        toast("当前范围暂无可用题目，换个范围再试", "err");
        return;
      }
      state.startTs = Date.now();
      setupEl.hidden = true;
      if (d.count != null && d.count < state.count) {
        toast("该范围只有 " + d.count + " 个单词，本轮出题 " + d.count + " 道");
      }
      renderQuestion();
    } catch (e) {
      setupEl.hidden = false;
      toast(e.message, "err");
    } finally {
      state.busy = false;
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      btn.textContent = "开始测试";
    }
  }
  document.getElementById("startTest").addEventListener("click", startTest);

  /* ---------- 答题 ---------- */
  const DIFF_TEXT = { easy: "简单", normal: "普通", hard: "挑战" };

  function renderQuestion() {
    const q = state.questions[state.idx];
    if (!q) {
      setupEl.hidden = false;
      stageEl.innerHTML = "";
      return;
    }
    const n = state.questions.length;
    const progress = Math.round(((state.idx) / n) * 100);
    let body = "";

    if (q.options) {
      body = '<div class="test-options">' + q.options.map((opt, i) =>
        '<button class="test-option" data-value="' + escAttr(opt) + '">' +
        '<span class="opt-key">' + "ABCDE"[i] + "</span>" +
        '<span class="opt-text">' + esc(opt) + "</span></button>").join("") + "</div>";
    } else {
      body = '<div class="test-input-row">' +
        '<input class="input test-input" id="answerInput" type="text" autocomplete="off" ' +
        'placeholder="输入英文单词" value="' + escAttr(state.answers[q.qid] || "") + '">' +
        "</div>";
    }

    let prompt = "";
    if (q.type === "en2cn") {
      prompt = '<div class="test-word">' + esc(q.prompt) + "</div>" +
        '<div class="test-sub">' + esc(q.sub || "") + "</div>";
    } else if (q.type === "listen") {
      prompt = '<div class="test-q">' + esc(q.prompt) + "</div>" +
        '<button class="btn btn-soft" id="replayBtn">' + icon("speaker") + "再听一遍</button>" +
        '<div class="test-hint" id="voiceTip" hidden>未检测到英文语音包：当前系统可能只安装了中文语音。' +
        "请在 Windows「设置 → 时间和语言 → 语言和区域」中添加英语后刷新页面；也可以直接根据选项作答。</div>";
    } else if (q.type === "dictation") {
      prompt = '<div class="test-q">' + esc(q.prompt) + "</div>" +
        '<button class="btn btn-soft" id="replayBtn">' + icon("speaker") + "再听一遍</button>" +
        '<div class="test-hint" id="voiceTip" hidden>未检测到英文语音包：当前系统可能只安装了中文语音。' +
        "请在 Windows「设置 → 时间和语言 → 语言和区域」中添加英语后刷新页面。</div>";
    } else {
      prompt = '<div class="test-meaning">' + esc(q.prompt) + "</div>" +
        '<div class="test-sub">' + esc(q.sub || "") + "</div>";
    }
    if (q.hint) prompt += '<div class="test-hint">提示：' + esc(q.hint) + "</div>";

    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="stage-top">' +
          "<span>" + esc(state.meta.scope) + " · " + esc(DIFF_TEXT[state.meta.difficulty] || "") + " · " +
            esc((state.meta.types || []).join(" / ")) + "</span>" +
          '<span class="right">' +
            '<span class="stage-progress">' + (state.idx + 1) + " / " + n + "</span>" +
            '<button class="btn btn-sm" id="quitBtn">退出测试</button>' +
          "</span>" +
        "</div>" +
        '<div class="test-progress"><i style="width:' + progress + '%"></i></div>' +
        '<div class="test-card">' +
          '<div class="test-tags"><span class="chip chip-brand">' + esc(q.type_name) + "</span>" +
            '<span class="chip">' + esc(q.book_name) + " · " + esc(q.unit_title) + "</span></div>" +
          prompt + body +
          '<div class="actions-row" style="margin-top:18px">' +
            '<button class="btn" id="skipBtn">跳过</button>' +
            '<div class="grow"></div>' +
            '<button class="btn btn-primary" id="nextBtn">' + (state.idx === n - 1 ? "提交测试" : "下一题") + "</button>" +
          "</div>" +
        "</div>" +
      "</div>";

    const nextBtn = document.getElementById("nextBtn");
    const saved = state.answers[q.qid];
    if (q.options) {
      nextBtn.disabled = !saved;
      stageEl.querySelectorAll(".test-option").forEach((b) => {
        if (saved && b.dataset.value === saved) b.classList.add("on");
        b.addEventListener("click", () => {
          stageEl.querySelectorAll(".test-option").forEach((x) => x.classList.remove("on"));
          b.classList.add("on");
          state.answers[q.qid] = b.dataset.value;
          nextBtn.disabled = false;
        });
      });
    } else {
      const input = document.getElementById("answerInput");
      input.addEventListener("input", () => { state.answers[q.qid] = input.value.trim(); });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) goNext();
      });
      setTimeout(() => input.focus(), 80);
    }

    document.getElementById("skipBtn").addEventListener("click", () => {
      state.answers[q.qid] = "";
      goNext();
    });
    nextBtn.addEventListener("click", goNext);
    document.getElementById("quitBtn").addEventListener("click", quitTest);

    if (q.type === "listen" || q.type === "dictation") {
      const replay = document.getElementById("replayBtn");
      const tip = document.getElementById("voiceTip");
      const play = () => {
        if (!hasEnglishVoice() && tip) tip.hidden = false;
        speak(q.speak || "");
      };
      replay.addEventListener("click", play);
      ensureEnglishVoice((ok) => {
        if (ok) setTimeout(() => speak(q.speak || ""), 300);
        else if (tip) tip.hidden = false;
      });
    }
  }

  function goNext() {
    if (state.busy) return;
    const q = state.questions[state.idx];
    if (!q) return;
    state.answers[q.qid] = String(state.answers[q.qid] || "").trim();
    state.idx += 1;
    if (state.idx >= state.questions.length) submitTest();
    else renderQuestion();
  }

  async function quitTest() {
    if (state.busy) return;
    if (!(await confirm("退出后本轮答题不会计分，确定退出吗？", { title: "退出测试", okText: "退出" }))) return;
    stageEl.innerHTML = "";
    setupEl.hidden = false;
  }

  /* ---------- 提交与结果 ---------- */
  async function submitTest() {
    if (state.busy) return;
    state.busy = true;
    stageEl.innerHTML = '<div class="stage"><div class="empty" style="padding:60px 20px">' +
      '<div class="skeleton" style="height:18px;width:40%;margin:0 auto 14px"></div>' +
      '<p class="muted">正在判分，请稍候…</p></div></div>';
    const answers = state.questions.map((q) => ({
      word_id: q.word_id, type: q.type, answer: state.answers[q.qid] || ""
    }));
    let d;
    try {
      d = await api.post("/api/test/submit", {
        session: state.session,
        answers, duration_sec: Math.max(1, Math.round((Date.now() - state.startTs) / 1000))
      });
    } catch (e) {
      state.busy = false;
      stageEl.innerHTML = '<div class="stage"><div class="empty" style="padding:50px 20px">' +
        "<h4>提交失败</h4><p>" + esc(e.message) + "</p>" +
        '<p style="margin-top:14px">' +
        '<button class="btn btn-primary" id="retrySubmit">重试提交</button> ' +
        '<button class="btn" id="restartTest">重新出题</button></p></div></div>';
      document.getElementById("retrySubmit").addEventListener("click", submitTest);
      document.getElementById("restartTest").addEventListener("click", () => {
        state.questions = []; state.idx = 0; state.answers = {}; state.session = "";
        stageEl.innerHTML = ""; setupEl.hidden = false;
      });
      return;
    }
    /* 已提交成功：后面渲染再失败也不能提示重试提交，避免重复写入 */
    state.busy = false;
    state.session = "";
    try {
      renderResult(d);
    } catch (e) {
      stageEl.innerHTML = '<div class="stage"><div class="empty" style="padding:50px 20px">' +
        "<h4>成绩已提交</h4><p>结果显示失败，请到学习统计或错题本查看本轮成绩，不要重复提交。</p>" +
        '<p style="margin-top:14px"><button class="btn btn-primary" id="backSetup">返回测试设置</button></p></div></div>';
      document.getElementById("backSetup").addEventListener("click", () => {
        state.questions = []; state.idx = 0; state.answers = {};
        stageEl.innerHTML = ""; setupEl.hidden = false;
      });
    }
    loadOptions();
    window.ELS.refreshReminder();
  }

  function renderResult(d) {
    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="result-hero">' +
          '<div class="empty-ico">' + icon("check") + "</div>" +
          "<h3>测试完成</h3>" +
          "<p>共 " + d.total + " 题 · 正确率 " + d.accuracy + "% · 用时 " + esc(fmtSec(d.duration_sec)) + "</p>" +
        "</div>" +
        '<div class="summary-grid">' +
          '<div><b>' + d.total + "</b><span>总题数</span></div>" +
          '<div><b class="ok">' + d.correct + "</b><span>正确</span></div>" +
          '<div><b class="bad">' + d.wrong + "</b><span>错误</span></div>" +
          '<div><b>' + d.accuracy + "%</b><span>正确率</span></div>" +
        "</div>" +
        (d.wrong
          ? '<p class="muted center" style="margin:0 0 14px">' + d.wrong + " 个答错的单词已加入错题本，并安排了近期复习</p>"
          : '<p class="muted center" style="margin:0 0 14px">全部答对，本轮没有新增错题</p>') +
        '<div class="panel"><div class="panel-head"><h3>答题明细</h3>' +
          '<span class="sub">正确答案由服务器按教材释义判定</span></div>' +
          '<div class="panel-body result-list">' +
          (d.items || []).map((it, i) =>
            '<div class="result-row ' + (it.correct ? "is-ok" : "is-bad") + '">' +
              '<span class="result-idx">' + (i + 1) + "</span>" +
              '<div class="result-main">' +
                '<div class="result-word">' + esc(it.word) +
                  (it.ipa ? '<span class="ipa">/' + esc(it.ipa) + "/</span>" : "") +
                  '<span class="chip chip-muted">' + esc(it.type_name) + "</span></div>" +
                '<div class="result-line">释义：' + esc(it.meaning) + " · " + esc(it.book_name) + " " + esc(it.unit_title) + "</div>" +
                '<div class="result-line">你的答案：<b class="' + (it.correct ? "ok" : "bad") + '">' +
                  esc(it.user_answer || "（未作答）") + "</b>　正确答案：<b class=\"ok\">" +
                  esc(it.correct_answer) + "</b></div>" +
              "</div>" +
              '<span class="result-mark">' + (it.correct ? "✓" : "✕") + "</span>" +
            "</div>").join("") +
          "</div></div>" +
        '<div class="actions-row center" style="margin-top:18px">' +
          '<button class="btn btn-primary" id="retryBtn">再测一次</button>' +
          '<a class="btn" href="/wrong">查看错题本</a>' +
          '<a class="btn" href="/">返回首页</a>' +
        "</div>" +
      "</div>";

    document.getElementById("retryBtn").addEventListener("click", () => {
      stageEl.innerHTML = "";
      setupEl.hidden = false;
    });
  }

  /* ---------- 入口 ---------- */
  (async function boot() {
    const p = new URLSearchParams(window.location.search);
    if (p.get("scope")) {
      const sc = p.get("scope");
      if ([...scopeSel.options].some((o) => o.value === sc)) {
        scopeSel.value = sc;
        state.scope = sc;
        bookField.hidden = !(sc === "book" || sc === "unit");
        unitField.hidden = sc !== "unit";
      }
    }
    await loadOptions();
    if (state.scope === "book" || state.scope === "unit") await loadBooks();
  })();

  /* 选择题支持数字键 1-5 快速选答案，回车进入下一题 */
  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (setupEl.hidden === false || !state.questions.length || state.busy) return;
    if (e.target.closest("input, textarea, select")) return;
    if (document.getElementById("wordDrawer").classList.contains("open") || document.querySelector(".confirm-mask")) return;
    const q = state.questions[state.idx];
    if (!q || !q.options) return;
    const opts = stageEl.querySelectorAll(".test-option");
    const n = Number(e.key);
    if (n >= 1 && n <= opts.length) {
      opts[n - 1].click();
    } else if (e.key === "Enter") {
      const nextBtn = document.getElementById("nextBtn");
      if (nextBtn && !nextBtn.disabled) nextBtn.click();
    }
  });
})();
