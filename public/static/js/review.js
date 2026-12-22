/* 智能背词：到期队列 + 记忆等级评分 + 轮次结算 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, speak, fmtSec, fmtDate, openDetail } = window.ELS;

  const GRADE_TEXT = { forgot: "完全忘记", fuzzy: "不太熟悉", good: "基本掌握", easy: "非常熟悉" };
  const GRADE_CLASS = { forgot: "btn-bad", fuzzy: "btn-warn", good: "btn-soft", easy: "btn-ok" };
  const GRADE_HINT = { forgot: "很快再复习", fuzzy: "缩短复习间隔", good: "正常延长间隔", easy: "更久后复习" };

  const state = {
    stage: "",
    limit: 20,
    includeNew: true,
    leech: false,
    items: [],
    idx: 0,
    revealed: false,
    results: [],
    startTs: 0,
    busy: false,
    starting: false,
    settled: false
  };

  const stageEl = document.getElementById("reviewStage");
  const setupEl = document.getElementById("setupPanel");

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /* ---------- 总览 ---------- */
  async function loadOverview() {
    try {
      const d = await api.get("/api/review/overview");
      setText("rvDue", d.due);
      setText("rvFuzzy", d.fuzzy);
      setText("rvMastered", d.mastered);
      setText("rvToday", d.reviewed_today);
      const box = document.getElementById("upcomingBars");
      const upcoming = d.upcoming || [];
      const max = Math.max(1, ...upcoming.map((x) => x.count || 0));
      box.innerHTML = upcoming.map((x) => {
        const h = Math.round((x.count / max) * 34);
        return '<span class="ubar" title="' + esc(x.day) + "：" + x.count + ' 个">' +
          '<i style="height:' + (6 + h) + 'px"></i>' +
          "<em>" + esc(fmtDate(x.day)) + "</em></span>";
      }).join("");
    } catch (e) {
      toast("学习数据加载失败：" + e.message, "err");
    }
  }

  /* ---------- 顽固词 ---------- */
  async function loadLeech() {
    try {
      const d = await api.get("/api/review/leech");
      const panel = document.getElementById("leechPanel");
      if (!(d.items || []).length) {
        panel.hidden = true;
        return;
      }
      panel.hidden = false;
      document.getElementById("leechList").innerHTML = d.items.slice(0, 10).map((w) =>
        '<button class="leech-chip" data-word="' + w.word_id + '">' +
          "<b>" + esc(w.word) + "</b>" +
          '<span>' + esc(w.meaning) + "</span>" +
          '<em>忘记 ' + w.forgot_times + " 次</em>" +
        "</button>").join("") +
        (d.items.length > 10 ? '<span class="muted" style="font-size:12px">还有 ' + (d.items.length - 10) + " 个…</span>" : "");
      document.querySelectorAll("#leechList .leech-chip").forEach((b) => {
        b.addEventListener("click", () => openDetail(Number(b.dataset.word)));
      });
    } catch (e) {
      /* 顽固词加载失败不影响正常背词 */
    }
  }

  /* ---------- 开始一轮 ---------- */
  async function startRound(leech) {
    if (state.starting) return;
    state.starting = true;
    const btn = leech ? document.getElementById("startLeech") : document.getElementById("startBtn");
    const otherBtn = leech ? document.getElementById("startBtn") : document.getElementById("startLeech");
    const originText = btn.textContent;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.textContent = "正在准备…";
    if (otherBtn) otherBtn.disabled = true;
    try {
      const url = leech
        ? "/api/review/queue?limit=" + state.limit + "&stage=" + encodeURIComponent(state.stage) + "&leech=1"
        : "/api/review/queue?limit=" + state.limit +
          "&stage=" + encodeURIComponent(state.stage) +
          "&include_new=" + (state.includeNew ? "1" : "0");
      const q = await api.get(url);
      if (!(q.items || []).length) {
        setText("queueHint", leech ? "暂时没有「完全忘记」3 次以上的顽固词" : "今天没有到期的单词" + (state.includeNew ? "，也没有可补充的新词" : ""));
        toast(leech ? "还没有顽固词，先把到期复习做完吧" : "当前范围没有需要复习的单词", "err");
        return;
      }
      state.leech = !!leech;
      state.items = q.items;
      state.idx = 0;
      state.results = [];
      state.revealed = false;
      state.startTs = Date.now();
      setupEl.hidden = true;
      setText("queueHint", "");
      renderCard();
      if (leech) {
        toast("顽固词强化：" + q.items.length + " 个词");
      } else if (q.new_count > 0) {
        let msg = "本轮补充 " + q.new_count + " 个新词";
        if (q.due_total > 0) msg += " · 到期 " + q.due_total + " 个";
        toast(msg);
      }
    } catch (e) {
      toast(e.message, "err");
    } finally {
      state.starting = false;
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      btn.textContent = originText;
      if (otherBtn) otherBtn.disabled = false;
    }
  }

  function currentWord() {
    return state.items[state.idx];
  }

  /* ---------- 单词卡片 ---------- */
  function renderCard() {
    if (state.idx >= state.items.length) { renderSummary(true); return; }
    const w = currentWord();
    state.settled = false;
    state.revealed = false;
    const statusChip = w.is_new
      ? '<span class="chip chip-info">新词</span>'
      : '<span class="chip chip-warn">到期复习</span>';
    const leechChip = Number(w.forgot_count) >= 3
      ? '<span class="chip chip-bad">顽固词 · 忘记 ' + w.forgot_count + " 次</span>" : "";
    const mastering = w.familiarity >= 6 ? '<span class="chip chip-ok">熟悉度 ' + w.familiarity + '/10</span>'
      : '<span class="chip">熟悉度 ' + (w.familiarity || 0) + "/10</span>";

    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="stage-top">' +
          "<span>" + esc(w.book_name) + " · " + esc(w.unit_title) + "</span>" +
          '<span class="right">' +
            '<span class="stage-progress">' + (state.idx + 1) + " / " + state.items.length + "</span>" +
            '<button class="btn btn-sm" data-speak="' + escAttr(w.word) + '">' + icon("speaker") + "发音</button>" +
            '<button class="btn btn-sm" id="detailBtn">详情</button>' +
            '<button class="btn btn-sm" id="endBtn">结束本轮</button>' +
          "</span>" +
        "</div>" +
        '<div class="review-card">' +
          '<div class="review-tags">' + statusChip + leechChip + mastering +
            (w.next_review ? '<span class="chip">上次安排 ' + esc(fmtDate(w.next_review)) + "</span>" : "") +
          "</div>" +
          '<div class="review-word">' + esc(w.word) + "</div>" +
          '<div class="ipa-line">' + (w.ipa ? "/" + esc(w.ipa) + "/" : "音标缺失") +
            (w.pos ? ' · <span class="pos-text">' + esc(w.pos) + "</span>" : "") + "</div>" +
          '<div class="review-answer" id="reviewAnswer">' +
            '<p class="muted">先在心里回想它的中文意思，再点下方「显示答案」</p>' +
          "</div>" +
          '<button class="btn btn-primary btn-block" id="revealBtn">显示答案</button>' +
        "</div>" +
        '<div class="grade-bar" id="gradeBar">' +
          Object.keys(GRADE_TEXT).map((g) =>
            '<button class="btn ' + GRADE_CLASS[g] + '" data-grade="' + g + '" disabled>' +
            GRADE_TEXT[g] + "<small>" + GRADE_HINT[g] + "</small></button>").join("") +
        "</div>" +
        '<p class="muted center" style="margin-top:14px;font-size:12px">快捷键：1 完全忘记 · 2 不太熟悉 · 3 基本掌握 · 4 非常熟悉</p>' +
      "</div>";

    document.getElementById("revealBtn").addEventListener("click", revealAnswer);
    document.getElementById("endBtn").addEventListener("click", () => { if (!state.busy) renderSummary(false); });
    document.getElementById("detailBtn").addEventListener("click", () => { if (!state.busy) openDetail(w.id); });
    document.querySelectorAll("#gradeBar [data-grade]").forEach((b) => {
      b.addEventListener("click", () => grade(b.dataset.grade));
    });
  }

  function setNavDisabled(disabled) {
    ["endBtn", "detailBtn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });
  }

  async function revealAnswer() {
    const w = currentWord();
    if (!w || state.revealed || state.busy) return;
    const idx = state.idx;
    const wordId = w.id;
    state.revealed = true;
    const answer = document.getElementById("reviewAnswer");
    const btn = document.getElementById("revealBtn");
    btn.disabled = true;
    btn.textContent = "加载释义…";
    setNavDisabled(true);
    try {
      const d = await api.get("/api/words/" + w.id);
      if (state.idx !== idx || !currentWord() || currentWord().id !== wordId) return;
      const meanings = (d.meanings || []).filter(Boolean);
      let html = '<div class="answer-label">中文释义</div>';
      html += meanings.length > 1
        ? "<ol>" + meanings.map((m) => "<li>" + esc(m) + "</li>").join("") + "</ol>"
        : '<div class="answer-main">' + esc(meanings[0] || d.meaning) + "</div>";
      const phrases = (d.phrases || []).slice(0, 4);
      if (phrases.length) {
        html += '<div class="answer-label" style="margin-top:14px">常见短语</div>';
        html += phrases.map((p) => '<div class="p-item"><b>' + esc(p.en) + "</b> " + esc(p.cn || "") + "</div>").join("");
      }
      html += '<div class="muted" style="margin-top:12px;font-size:12px">' +
        esc(d.book_name) + " · " + esc(d.unit_title) + "</div>";
      answer.innerHTML = html;
      answer.classList.add("on");
      btn.style.display = "none";
      document.querySelectorAll("#gradeBar [data-grade]").forEach((b) => { b.disabled = false; });
    } catch (e) {
      if (state.idx !== idx || !currentWord() || currentWord().id !== wordId) return;
      state.revealed = false;
      btn.disabled = false;
      btn.textContent = "显示答案";
      answer.innerHTML = '<p class="muted">释义加载失败：' + esc(e.message) + "</p>";
    } finally {
      if (state.idx === idx && currentWord() && currentWord().id === wordId && !state.busy) {
        setNavDisabled(false);
      }
    }
  }

  async function grade(g) {
    if (!state.revealed || state.busy || state.settled) return;
    const w = currentWord();
    if (!w) return;
    const idx = state.idx;
    const wordId = w.id;
    state.busy = true;
    document.querySelectorAll("#gradeBar [data-grade]").forEach((b) => { b.disabled = true; });
    setNavDisabled(true);
    try {
      const r = await api.post("/api/progress", { word_id: w.id, grade: g });
      state.results.push({
        word_id: w.id, word: w.word, ipa: w.ipa, grade: g,
        next_review: r.progress && r.progress.next_review,
        interval_days: r.progress && r.progress.interval_days
      });
      state.busy = false;
      /* 只有当前词 / 位置没变才推进，避免旧响应跳题 */
      if (state.idx === idx && currentWord() && currentWord().id === wordId && !state.settled) {
        state.idx += 1;
        renderCard();
      }
    } catch (e) {
      state.busy = false;
      if (state.idx === idx && currentWord() && currentWord().id === wordId && !state.settled) {
        document.querySelectorAll("#gradeBar [data-grade]").forEach((b) => { b.disabled = false; });
        setNavDisabled(false);
      }
      toast("评分保存失败：" + e.message, "err");
    }
  }

  /* ---------- 结算 ---------- */
  function renderSummary(allDone) {
    state.settled = true;
    if (!state.results.length) {
      setupEl.hidden = false;
      stageEl.innerHTML = "";
      toast("本轮还没有评分记录");
      return;
    }
    const total = state.results.length;
    const weak = state.results.filter((r) => r.grade === "forgot" || r.grade === "fuzzy");
    const good = total - weak.length;
    const seconds = Math.max(1, Math.round((Date.now() - state.startTs) / 1000));
    const byDay = {};
    state.results.forEach((r) => {
      if (!r.next_review) return;
      byDay[r.next_review] = (byDay[r.next_review] || 0) + 1;
    });
    const days = Object.keys(byDay).sort();

    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="result-hero">' +
          '<div class="empty-ico">' + icon("check") + "</div>" +
          "<h3>" + (allDone ? (state.leech ? "顽固词强化完成" : "本轮智能背词完成") : "本轮已结束") + "</h3>" +
          "<p>共复习 " + total + " 个单词 · 用时 " + esc(fmtSec(seconds)) + "</p>" +
        "</div>" +
        '<div class="summary-grid">' +
          '<div><b>' + total + "</b><span>本轮学习</span></div>" +
          '<div><b class="ok">' + good + "</b><span>记忆良好</span></div>" +
          '<div><b class="bad">' + weak.length + "</b><span>需要重点复习</span></div>" +
          '<div><b>' + esc(fmtSec(seconds)) + "</b><span>本轮用时</span></div>" +
        "</div>" +
        (weak.length
          ? '<div class="panel"><div class="panel-head"><h3>需要重点复习</h3><span class="sub">已按 SRS 缩短间隔</span></div>' +
            '<div class="panel-body"><div class="weak-list">' +
            weak.map((r) => '<button class="chip chip-warn weak-chip" data-word="' + r.word_id + '">' +
              esc(r.word) + "</button>").join("") +
            "</div></div></div>"
          : "") +
        '<div class="panel"><div class="panel-head"><h3>下一次复习安排</h3><span class="sub">由记忆等级自动计算</span></div>' +
          '<div class="panel-body">' +
          (days.length
            ? '<div class="next-list">' + days.map((d) =>
              '<div class="next-row"><span>' + esc(fmtDate(d)) + "</span><b>" + byDay[d] + " 个</b></div>").join("") + "</div>"
            : '<p class="muted">暂无复习安排</p>') +
          "</div></div>" +
        '<div class="actions-row center" style="margin-top:18px">' +
          '<button class="btn btn-primary" id="againBtn">再来一轮</button>' +
          '<a class="btn" href="/test">去单词测试</a>' +
          '<a class="btn" href="/">返回首页</a>' +
        "</div>" +
      "</div>";

    document.getElementById("againBtn").addEventListener("click", () => {
      if (state.leech) {
        stageEl.innerHTML = "";
        startRound(true);
        return;
      }
      stageEl.innerHTML = "";
      setupEl.hidden = false;
      loadOverview();
      loadLeech();
    });
    stageEl.querySelectorAll(".weak-chip").forEach((b) => {
      b.addEventListener("click", () => openDetail(Number(b.dataset.word)));
    });
    loadOverview();
    loadLeech();
    window.ELS.refreshReminder();
  }

  /* ---------- 设置区交互 ---------- */
  document.querySelectorAll("#stageSeg button").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#stageSeg button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      state.stage = b.dataset.stage;
    });
  });
  document.getElementById("limitSel").addEventListener("change", (e) => {
    state.limit = Number(e.target.value) || 20;
  });
  document.getElementById("includeNew").addEventListener("change", (e) => {
    state.includeNew = e.target.checked;
  });
  document.getElementById("startBtn").addEventListener("click", () => startRound(false));
  document.getElementById("startLeech").addEventListener("click", () => startRound(true));

  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (setupEl.hidden === false || !state.items.length || state.settled || state.busy) return;
    if (e.target.closest("input, textarea, select")) return;
    if (document.getElementById("wordDrawer").classList.contains("open") || document.querySelector(".confirm-mask")) return;
    const map = { "1": "forgot", "2": "fuzzy", "3": "good", "4": "easy" };
    if (e.key === " " && !state.revealed) { e.preventDefault(); revealAnswer(); }
    else if (map[e.key] && state.revealed) grade(map[e.key]);
  });

  loadOverview();
  loadLeech();
})();
