/* 今日学习：新词卡片 → 到期复习 → 10 题小测 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, speak, fmtSec, openDetail } = window.ELS;

  const GRADE_TEXT = { forgot: "完全忘记", fuzzy: "不太熟悉", good: "基本掌握", easy: "非常熟悉" };
  const GRADE_CLASS = { forgot: "btn-bad", fuzzy: "btn-warn", good: "btn-soft", easy: "btn-ok" };
  const NEW_GRADES = [
    ["easy", "认识", "btn-ok"],
    ["fuzzy", "有点模糊", "btn-warn"],
    ["forgot", "不认识", "btn-bad"]
  ];

  const state = {
    phase: "idle",
    newTarget: 20,
    reviewTarget: 30,
    items: [],
    idx: 0,
    revealed: false,
    busy: false,
    done: { new: 0, review: 0 },
    testQs: [],
    testIdx: 0,
    answers: {},
    testResult: null,
    startTs: 0,
    starting: false
  };

  const setupEl = document.getElementById("dailySetup");
  const stageEl = document.getElementById("dailyStage");

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function markStep(step, done) {
    document.querySelectorAll(".dstep").forEach((el) => {
      const order = ["new", "review", "test"];
      const cur = order.indexOf(step);
      const mine = order.indexOf(el.dataset.step);
      el.classList.toggle("on", mine === cur && !done);
      el.classList.toggle("done", mine < cur || (mine === cur && done));
    });
  }

  async function boot() {
    try {
      const [g, o] = await Promise.all([api.get("/api/goals"), api.get("/api/overview")]);
      state.newTarget = Math.max(1, Math.min(50, Number(g.new_target) || 20));
      const reviewTarget = g.review_target == null ? 30 : Number(g.review_target);
      state.reviewTarget = Number.isFinite(reviewTarget) ? Math.max(0, Math.min(50, reviewTarget)) : 30;
      setText("dgNew", state.newTarget);
      setText("dgReview", state.reviewTarget);
      setText("dsNew", "0 / " + state.newTarget);
      setText("dsReview", "0 / " + state.reviewTarget);
      setText("dsTest", "0 题");
      const due = (o.cards && o.cards.due) || 0;
      setText("dailyHint", due ? "当前有 " + due + " 个到期复习" : "今天暂时没有到期复习，可直接学新词");
    } catch (e) {
      toast("今日目标加载失败：" + e.message, "err");
    }
  }

  /* ---------- 阶段 1：新词 ---------- */
  async function startFlow() {
    if (state.starting) return;
    state.starting = true;
    setupEl.hidden = true;
    state.startTs = Date.now();
    state.done = { new: 0, review: 0 };
    markStep("new", false);
    stageEl.innerHTML = '<div class="stage"><p class="muted center" style="padding:40px 0">正在准备今日新词…</p></div>';
    try {
      const q = await api.get("/api/review/queue?limit=" + state.newTarget +
        "&new_only=1&include_new=1");
      if (!(q.items || []).length) {
        toast("词库里已经没有新词了，直接进入复习");
        return startReview();
      }
      state.phase = "new";
      state.items = q.items;
      state.idx = 0;
      state.revealed = false;
      renderCard("new");
    } catch (e) {
      toast("新词加载失败：" + e.message, "err");
      startReview();
    } finally {
      state.starting = false;
    }
  }

  /* ---------- 阶段 2：复习 ---------- */
  async function startReview() {
    if (state.reviewTarget <= 0) {
      markStep("review", true);
      return startTest();
    }
    markStep("review", false);
    stageEl.innerHTML = '<div class="stage"><p class="muted center" style="padding:40px 0">正在准备到期复习…</p></div>';
    try {
      const q = await api.get("/api/review/queue?limit=" + state.reviewTarget + "&include_new=0");
      if (!(q.items || []).length) {
        toast("今天没有到期复习，直接进入小测");
        return startTest();
      }
      state.phase = "review";
      state.items = q.items;
      state.idx = 0;
      state.revealed = false;
      renderCard("review");
    } catch (e) {
      toast("复习队列加载失败：" + e.message, "err");
      startTest();
    }
  }

  function renderCard(phase) {
    if (state.idx >= state.items.length) {
      if (phase === "new") {
        markStep("new", true);
        setText("dsNew", state.done.new + " / " + state.newTarget);
        toast("新词阶段完成");
        return startReview();
      }
      markStep("review", true);
      setText("dsReview", state.done.review + " / " + state.reviewTarget);
      toast("复习阶段完成");
      return startTest();
    }
    state.revealed = false;
    const w = state.items[state.idx];
    const isNew = phase === "new";
    const tag = isNew
      ? '<span class="chip chip-info">新词</span>'
      : '<span class="chip chip-warn">到期复习</span>';
    const grades = isNew
      ? NEW_GRADES.map((g) => '<button class="btn ' + g[2] + '" data-grade="' + g[0] + '" disabled>' +
          g[1] + "</button>").join("")
      : Object.keys(GRADE_TEXT).map((g) =>
          '<button class="btn ' + GRADE_CLASS[g] + '" data-grade="' + g + '" disabled>' +
          GRADE_TEXT[g] + "</button>").join("");

    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="stage-top">' +
          "<span>" + esc(w.book_name) + " · " + esc(w.unit_title) + "</span>" +
          '<span class="right"><span class="stage-progress">' + (state.idx + 1) + " / " + state.items.length + "</span>" +
            '<button class="btn btn-sm" id="dailyEnd">提前结束并保存</button>' +
            '<button class="btn btn-sm" id="dSpeak">' + icon("speaker") + "发音</button></span>" +
        "</div>" +
        '<div class="review-card">' +
          '<div class="review-tags">' + tag + '<span class="chip">' + esc(phase === "new" ? "学新词" : "复习") + "</span></div>" +
          '<div class="review-word">' + esc(w.word) + "</div>" +
          '<div class="ipa-line">' + (w.ipa ? "/" + esc(w.ipa) + "/" : "音标缺失") +
            (w.pos ? ' · <span class="pos-text">' + esc(w.pos) + "</span>" : "") + "</div>" +
          '<div class="review-answer" id="dAnswer"><p class="muted">' +
            (isNew ? "先跟读两遍，再点「显示释义」" : "先回想中文意思，再点「显示释义」") + "</p></div>" +
          '<button class="btn btn-primary btn-block" id="dReveal">显示释义</button>' +
        "</div>" +
        '<div class="grade-bar" id="dGradeBar">' + grades + "</div>" +
      "</div>";

    document.getElementById("dSpeak").addEventListener("click", () => speak(w.word));
    document.getElementById("dReveal").addEventListener("click", reveal);
    document.querySelectorAll("#dGradeBar [data-grade]").forEach((b) => {
      b.addEventListener("click", () => grade(b.dataset.grade));
    });
    attachEnd();
    openDetailSafe(w);
  }

  function attachEnd() {
    const btn = document.getElementById("dailyEnd");
    if (!btn) return;
    btn.addEventListener("click", async () => {
      if (state.busy) return;
      if (state.phase === "new") {
        markStep("new", true);
        toast("已结束新词阶段，进入到期复习");
        startReview();
      } else if (state.phase === "review") {
        markStep("review", true);
        toast("已结束复习阶段，进入收尾小测");
        startTest();
      } else if (state.phase === "test") {
        await submitTest();
      }
    });
  }

  function openDetailSafe(w) {
    document.querySelector(".review-word").addEventListener("click", () => openDetail(w.id));
  }

  function setNavDisabled(disabled) {
    ["dailyEnd", "dSpeak"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });
  }

  async function reveal() {
    const w = state.items[state.idx];
    if (!w || state.revealed || state.busy) return;
    const idx = state.idx;
    const wordId = w.id;
    const phase = state.phase;
    state.revealed = true;
    const box = document.getElementById("dAnswer");
    const btn = document.getElementById("dReveal");
    btn.disabled = true;
    btn.textContent = "加载中…";
    setNavDisabled(true);
    try {
      const d = await api.get("/api/words/" + w.id);
      if (state.idx !== idx || state.phase !== phase ||
          !state.items[state.idx] || state.items[state.idx].id !== wordId) return;
      const meanings = (d.meanings || []).filter(Boolean);
      let html = meanings.length > 1
        ? "<ol>" + meanings.map((m) => "<li>" + esc(m) + "</li>").join("") + "</ol>"
        : '<div class="answer-main">' + esc(meanings[0] || d.meaning) + "</div>";
      const phrases = (d.phrases || []).slice(0, 3);
      if (phrases.length) {
        html += '<div class="answer-label" style="margin-top:12px">常见短语</div>' +
          phrases.map((p) => '<div class="p-item"><b>' + esc(p.en) + "</b> " + esc(p.cn || "") + "</div>").join("");
      }
      box.innerHTML = html;
      box.classList.add("on");
      btn.style.display = "none";
      document.querySelectorAll("#dGradeBar [data-grade]").forEach((b) => { b.disabled = false; });
    } catch (e) {
      if (state.idx !== idx || state.phase !== phase ||
          !state.items[state.idx] || state.items[state.idx].id !== wordId) return;
      state.revealed = false;
      btn.disabled = false;
      btn.textContent = "显示释义";
      box.innerHTML = '<p class="muted">释义加载失败：' + esc(e.message) + "</p>";
    } finally {
      if (state.idx === idx && state.phase === phase && !state.busy) setNavDisabled(false);
    }
  }

  async function grade(g) {
    if (!state.revealed || state.busy) return;
    const w = state.items[state.idx];
    if (!w) return;
    const idx = state.idx;
    const wordId = w.id;
    const phase = state.phase;
    state.busy = true;
    document.querySelectorAll("#dGradeBar [data-grade]").forEach((b) => { b.disabled = true; });
    setNavDisabled(true);
    try {
      await api.post("/api/progress", { word_id: w.id, grade: g });
      state.busy = false;
      /* 只有阶段 / 当前词 / 位置都没变才计数并推进 */
      if (state.idx !== idx || state.phase !== phase ||
          !state.items[state.idx] || state.items[state.idx].id !== wordId) return;
      if (phase === "new") state.done.new += 1;
      else state.done.review += 1;
      setText(phase === "new" ? "dsNew" : "dsReview",
        state.done[phase] + " / " + (phase === "new" ? state.newTarget : state.reviewTarget));
      state.idx += 1;
      window.ELS.refreshReminder();
      renderCard(phase);
    } catch (e) {
      state.busy = false;
      if (state.idx === idx && state.phase === phase &&
          state.items[state.idx] && state.items[state.idx].id === wordId) {
        document.querySelectorAll("#dGradeBar [data-grade]").forEach((b) => { b.disabled = false; });
        setNavDisabled(false);
      }
      toast("评分保存失败：" + e.message, "err");
    }
  }

  /* ---------- 阶段 3：小测 ---------- */
  async function startTest() {
    markStep("test", false);
    stageEl.innerHTML = '<div class="stage"><p class="muted center" style="padding:40px 0">正在出题…</p></div>';
    state.phase = "test";
    state.testQs = [];
    state.testIdx = 0;
    state.answers = {};
    state.testResult = null;
    let d;
    try {
      d = await api.post("/api/test/generate", {
        scope: "studied", types: ["en2cn", "choice"], count: 10, difficulty: "normal"
      });
    } catch (e) {
      try {
        d = await api.post("/api/test/generate", {
          scope: "all", types: ["en2cn", "choice"], count: 10, difficulty: "normal"
        });
      } catch (e2) {
        toast("小测出题失败：" + e2.message, "err");
        return finish();
      }
    }
    state.testQs = d.questions || [];
    state.testSession = d.session || "";
    if (!state.testQs.length) {
      toast("当前暂无可用小测题目，直接结算今日学习", "err");
      setText("dsTest", "0 题");
      return finish();
    }
    setText("dsTest", "0 / " + state.testQs.length);
    renderTest();
  }

  function renderTest() {
    const q = state.testQs[state.testIdx];
    if (!q) { finish(); return; }
    const n = state.testQs.length;
    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="stage-top">' +
          "<span>收尾小测 · 选择题</span>" +
          '<span class="right"><span class="stage-progress">' + (state.testIdx + 1) + " / " + n + "</span>" +
            '<button class="btn btn-sm" id="dailyEnd">提前结束并保存</button></span>' +
        "</div>" +
        '<div class="test-progress"><i style="width:' + Math.round(state.testIdx / n * 100) + '%"></i></div>' +
        '<div class="test-card">' +
          '<div class="test-tags"><span class="chip chip-brand">' + esc(q.type_name) + "</span>" +
            '<span class="chip">' + esc(q.book_name) + "</span></div>" +
          (q.type === "en2cn"
            ? '<div class="test-word">' + esc(q.prompt) + '</div><div class="test-sub">' + esc(q.sub || "") + "</div>"
            : '<div class="test-meaning">' + esc(q.prompt) + "</div>") +
          '<div class="test-options">' + q.options.map((opt, i) =>
            '<button class="test-option" data-value="' + escAttr(opt) + '">' +
            '<span class="opt-key">' + "ABCDE"[i] + "</span>" +
            '<span class="opt-text">' + esc(opt) + "</span></button>").join("") + "</div>" +
          '<div class="actions-row" style="margin-top:16px"><div class="grow"></div>' +
            '<button class="btn btn-primary" id="dNext" disabled>' +
            (state.testIdx === n - 1 ? "提交小测" : "下一题") + "</button></div>" +
        "</div>" +
      "</div>";

    const saved = state.answers[q.qid];
    const nextBtn = document.getElementById("dNext");
    if (saved) nextBtn.disabled = false;
    stageEl.querySelectorAll(".test-option").forEach((b) => {
      if (saved && b.dataset.value === saved) b.classList.add("on");
      b.addEventListener("click", () => {
        if (state.busy) return;
        stageEl.querySelectorAll(".test-option").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        state.answers[q.qid] = b.dataset.value;
        nextBtn.disabled = false;
      });
    });
    nextBtn.addEventListener("click", async () => {
      if (state.busy) return;
      state.testIdx += 1;
      if (state.testIdx < state.testQs.length) {
        setText("dsTest", state.testIdx + " / " + state.testQs.length);
        renderTest();
        return;
      }
      await submitTest();
    });
    attachEnd();
  }

  async function submitTest() {
    if (state.busy) return;
    state.busy = true;
    const answers = state.testQs.map((q) => ({
      word_id: q.word_id, type: q.type, answer: state.answers[q.qid] || ""
    }));
    try {
      state.testResult = await api.post("/api/test/submit", {
        session: state.testSession || "",
        answers, duration_sec: Math.max(1, Math.round((Date.now() - state.startTs) / 1000))
      });
      state.testSession = "";
      state.busy = false;
      window.ELS.refreshReminder();
      markStep("test", true);
      setText("dsTest", state.testQs.length + " / " + state.testQs.length);
      finish();
    } catch (e) {
      state.busy = false;
      toast("小测提交失败：" + e.message, "err");
      stageEl.innerHTML = '<div class="stage"><div class="empty" style="padding:44px 20px">' +
        "<h4>小测提交失败</h4><p>" + esc(e.message) + "</p>" +
        '<p style="margin-top:14px">' +
          '<button class="btn btn-primary" id="dRetrySubmit">重试提交</button> ' +
          '<button class="btn" id="dSkipFinish">直接结算</button>' +
        "</p></div></div>";
      document.getElementById("dRetrySubmit").addEventListener("click", submitTest);
      document.getElementById("dSkipFinish").addEventListener("click", finish);
    }
  }

  function finish() {
    state.phase = "done";
    markStep("test", true);
    const t = state.testResult;
    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="result-hero">' +
          '<div class="empty-ico">' + icon("check") + "</div>" +
          "<h3>今日学习完成</h3>" +
          "<p>新词 " + state.done.new + " 个 · 复习 " + state.done.review + " 个" +
            (t ? " · 小测正确率 " + t.accuracy + "%" : "") + "</p>" +
        "</div>" +
        '<div class="summary-grid">' +
          '<div><b>' + state.done.new + "</b><span>今日新词</span></div>" +
          '<div><b>' + state.done.review + "</b><span>今日复习</span></div>" +
          '<div><b>' + (t ? t.correct : 0) + "</b><span>小测答对</span></div>" +
          '<div><b>' + (t ? t.accuracy + "%" : "—") + "</b><span>小测正确率</span></div>" +
        "</div>" +
        '<div class="actions-row center" style="margin-top:18px">' +
          '<a class="btn btn-primary" href="/">回到首页看任务</a>' +
          '<a class="btn" href="/wrong">查看错题本</a>' +
          '<a class="btn" href="/stats">学习统计</a>' +
        "</div>" +
      "</div>";
  }

  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest("input, textarea, select")) return;
    if (document.getElementById("wordDrawer").classList.contains("open") || document.querySelector(".confirm-mask")) return;
    if (state.phase === "new" || state.phase === "review") {
      if (e.key === " " && !state.revealed) { e.preventDefault(); reveal(); return; }
      if (!state.revealed) return;
      const btns = document.querySelectorAll("#dGradeBar [data-grade]");
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < btns.length) btns[idx].click();
    } else if (state.phase === "test") {
      const opts = stageEl.querySelectorAll(".test-option");
      const n = Number(e.key);
      if (n >= 1 && n <= opts.length) { opts[n - 1].click(); return; }
      if (e.key === "Enter") {
        const nextBtn = document.getElementById("dNext");
        if (nextBtn && !nextBtn.disabled) nextBtn.click();
      }
    }
  });

  document.getElementById("dailyStart").addEventListener("click", startFlow);
  boot();
})();
