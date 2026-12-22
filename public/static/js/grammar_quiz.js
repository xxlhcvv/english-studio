/* 语法配套练习：生成 → 逐题作答与解析 → 成绩写入 test_records */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, fmtSec } = window.ELS;

  const state = {
    stage: "小学",
    count: 8,
    types: ["fill", "choice", "fix"],
    items: [],
    idx: 0,
    results: [],
    startTs: 0,
    answered: false,
    busy: false
  };

  const setupEl = document.getElementById("gqSetup");
  const stageEl = document.getElementById("gqStage");

  document.querySelectorAll("#gqStageSeg button").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#gqStageSeg button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      state.stage = b.dataset.stage;
    });
  });
  document.getElementById("gqCount").addEventListener("change", (e) => {
    state.count = Number(e.target.value) || 8;
  });
  document.querySelectorAll("#gqTypes input").forEach((i) => {
    i.addEventListener("change", () => {
      state.types = [...document.querySelectorAll("#gqTypes input:checked")].map((x) => x.value);
    });
  });

  async function start() {
    if (state.busy) return;
    if (!state.types.length) {
      toast("请至少选择一种题型", "err");
      return;
    }
    state.busy = true;
    const btn = document.getElementById("gqStart");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.textContent = "正在出题…";
    try {
      const url = "/api/grammar/quiz?stage=" + encodeURIComponent(state.stage) +
        "&count=" + state.count + "&types=" + state.types.join(",");
      const d = await api.get(url);
      state.items = d.items || [];
      state.idx = 0;
      state.results = [];
      if (!state.items.length) {
        setupEl.hidden = false;
        stageEl.innerHTML = '<div class="stage"><div class="empty" style="padding:44px 20px">' +
          "<h4>暂无可用题目</h4><p>当前学段 / 题型下没有可练习的语法题，换个学段或题型再试</p></div></div>";
        toast("当前范围暂无可用题目", "err");
        return;
      }
      state.startTs = Date.now();
      setupEl.hidden = true;
      renderQuestion();
    } catch (e) {
      setupEl.hidden = false;
      toast(e.message, "err");
    } finally {
      state.busy = false;
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      btn.textContent = "开始练习";
    }
  }
  document.getElementById("gqStart").addEventListener("click", start);

  function renderQuestion() {
    const q = state.items[state.idx];
    if (!q) {
      setupEl.hidden = false;
      stageEl.innerHTML = '<div class="stage"><div class="empty" style="padding:44px 20px">' +
        "<h4>暂无可用题目</h4><p>换个学段或题型再试</p></div></div>";
      return;
    }
    const n = state.items.length;
    state.answered = false;
    const progress = Math.round((state.idx / n) * 100);
    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="stage-top">' +
          "<span>" + esc(q.book_name) + " · " + esc(q.unit_title) + "</span>" +
          '<span class="right"><span class="stage-progress">' + (state.idx + 1) + " / " + n + "</span>" +
            '<button class="btn btn-sm" id="gqQuit">结束练习</button></span>' +
        "</div>" +
        '<div class="test-progress"><i style="width:' + progress + '%"></i></div>' +
        '<div class="test-card gq-card">' +
          '<div class="test-tags"><span class="chip chip-brand">' + esc(q.type_name) + "</span>" +
            '<span class="chip">解析取「易错提醒」</span></div>' +
          '<div class="gq-prompt">' + esc(q.prompt) + "</div>" +
          '<div class="test-sub">' + esc(q.sub || "") + "</div>" +
          '<div class="test-options gq-options">' + q.options.map((opt, i) =>
            '<button class="test-option" data-value="' + escAttr(opt) + '">' +
            '<span class="opt-key">' + "ABCDE"[i] + "</span>" +
            '<span class="opt-text">' + esc(opt) + "</span></button>").join("") + "</div>" +
          '<div class="gq-explain" id="gqExplain" hidden></div>' +
          '<div class="actions-row" style="margin-top:16px">' +
            '<div class="grow"></div>' +
            '<button class="btn btn-primary" id="gqNext" disabled>' +
              (state.idx === n - 1 ? "提交成绩" : "下一题") + "</button>" +
          "</div>" +
        "</div>" +
      "</div>";

    stageEl.querySelectorAll(".gq-options .test-option").forEach((b) => {
      b.addEventListener("click", () => answer(b));
    });
    document.getElementById("gqNext").addEventListener("click", next);
    document.getElementById("gqQuit").addEventListener("click", quit);
  }

  function answer(btn) {
    if (state.answered) return;
    state.answered = true;
    const q = state.items[state.idx];
    const picked = btn.dataset.value;
    const ok = picked === q.answer;
    stageEl.querySelectorAll(".gq-options .test-option").forEach((b) => {
      b.disabled = true;
      if (b.dataset.value === q.answer) b.classList.add("is-ok");
      else if (b === btn) b.classList.add("is-bad");
    });
    const ex = document.getElementById("gqExplain");
    ex.hidden = false;
    ex.innerHTML = '<b class="' + (ok ? "ok" : "bad") + '">' + (ok ? "答对了" : "答错了") + "</b>" +
      '<span>正确答案：<b>' + esc(q.answer) + "</b></span>" +
      '<p>' + esc(q.explain || "该语法点暂无补充说明") + "</p>";
    document.getElementById("gqNext").disabled = false;
    if (ex.scrollIntoView) {
      ex.scrollIntoView({ block: "nearest", behavior: "smooth" });
      // 底部 Tab 会遮住视口下沿，再补一点偏移，保证解析和「下一题」露出来
      setTimeout(() => window.scrollBy({ top: 110, behavior: "smooth" }), 260);
    }
    state.results.push({
      point_id: q.point_id, type: q.type, correct: ok,
      prompt: q.prompt, answer: q.answer, picked: picked, explain: q.explain,
      type_name: q.type_name, book_name: q.book_name, unit_title: q.unit_title
    });
  }

  async function next() {
    if (state.busy) return;
    state.idx += 1;
    if (state.idx < state.items.length) {
      renderQuestion();
      return;
    }
    await submit();
  }

  async function submit() {
    if (state.busy) return; /* 防双击重复写入成绩 */
    state.busy = true;
    const nextBtn = document.getElementById("gqNext");
    const quitBtn = document.getElementById("gqQuit");
    if (nextBtn) { nextBtn.disabled = true; nextBtn.setAttribute("aria-busy", "true"); }
    if (quitBtn) quitBtn.disabled = true;
    const seconds = Math.max(1, Math.round((Date.now() - state.startTs) / 1000));
    let result = null;
    try {
      result = await api.post("/api/grammar/quiz/submit", {
        items: state.results.map((r) => ({ point_id: r.point_id, type: r.type, correct: r.correct })),
        duration_sec: seconds
      });
    } catch (e) {
      toast("成绩保存失败：" + e.message, "err");
    } finally {
      state.busy = false;
    }
    const total = state.results.length;
    const correct = state.results.filter((r) => r.correct).length;
    const wrong = state.results.filter((r) => !r.correct);
    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="result-hero">' +
          '<div class="empty-ico">' + icon("check") + "</div>" +
          "<h3>语法练习完成</h3>" +
          "<p>共 " + total + " 题 · 正确 " + correct + " 题 · 用时 " + esc(fmtSec(seconds)) +
            (result ? " · 已记入学习统计" : "") + "</p>" +
        "</div>" +
        '<div class="summary-grid">' +
          '<div><b>' + total + "</b><span>总题数</span></div>" +
          '<div><b class="ok">' + correct + "</b><span>正确</span></div>" +
          '<div><b class="bad">' + (total - correct) + "</b><span>错误</span></div>" +
          '<div><b>' + (total ? Math.round(correct * 100 / total) : 0) + "%</b><span>正确率</span></div>" +
        "</div>" +
        (wrong.length
          ? '<div class="panel"><div class="panel-head"><h3>需要回看的知识点</h3>' +
            '<span class="sub">解析来自语法点的易错提醒</span></div><div class="panel-body result-list">' +
            wrong.map((r) =>
              '<div class="result-row is-bad"><div class="result-main">' +
                '<div class="result-word">' + esc(r.type_name) +
                  '<span class="chip chip-muted">' + esc(r.book_name) + " · " + esc(r.unit_title) + "</span></div>" +
                '<div class="result-line">' + esc(r.prompt).replace(/\n/g, " ") + "</div>" +
                '<div class="result-line">你选了：<b class="bad">' + esc(r.picked) + "</b>　正确：<b class=\"ok\">" +
                  esc(r.answer) + "</b></div>" +
                '<div class="result-line">' + esc(r.explain || "") + "</div>" +
              "</div></div>").join("") +
            "</div></div>"
          : '<p class="muted center" style="margin:0 0 14px">全部答对，可以继续挑战下一组语法点</p>') +
        '<div class="actions-row center" style="margin-top:18px">' +
          '<button class="btn btn-primary" id="gqAgain">再练一轮</button>' +
          '<a class="btn" href="/grammar">返回语法课堂</a>' +
          '<a class="btn" href="/stats">查看统计</a>' +
        "</div>" +
      "</div>";
    document.getElementById("gqAgain").addEventListener("click", () => {
      stageEl.innerHTML = "";
      setupEl.hidden = false;
    });
  }

  async function quit() {
    if (state.busy) return;
    if (!(await window.ELS.confirm("结束后本轮不计成绩，确定结束吗？", { title: "结束练习", okText: "结束" }))) return;
    stageEl.innerHTML = "";
    setupEl.hidden = false;
  }

  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (setupEl.hidden === false || !state.items.length || state.idx >= state.items.length || state.busy) return;
    if (e.target.closest("input, textarea, select")) return;
    if (document.getElementById("wordDrawer").classList.contains("open") || document.querySelector(".confirm-mask")) return;
    if (!state.answered) {
      const n = Number(e.key);
      const opts = stageEl.querySelectorAll(".gq-options .test-option");
      if (n >= 1 && n <= opts.length) opts[n - 1].click();
    } else if (e.key === "Enter") {
      const nextBtn = document.getElementById("gqNext");
      if (nextBtn && !nextBtn.disabled) nextBtn.click();
    }
  });
})();
