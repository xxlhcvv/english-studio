/* 词汇量定级：抽样 → 逐题 → 估算词汇量与推荐起始册 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, fmtSec, speak } = window.ELS;

  const state = { items: [], idx: 0, answers: {}, startTs: 0, busy: false };
  const setupEl = document.getElementById("plSetup");
  const stageEl = document.getElementById("plStage");

  async function start() {
    if (state.busy) return;
    state.busy = true;
    const btn = document.getElementById("plStart");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.textContent = "正在抽题…";
    try {
      const d = await api.get("/api/placement/questions");
      state.items = d.items || [];
      state.idx = 0;
      state.answers = {};
      if (!state.items.length) {
        setupEl.hidden = false;
        document.getElementById("plHint").textContent = "当前暂无可用题目，请稍后再试";
        toast("当前暂无可用题目", "err");
        return;
      }
      state.startTs = Date.now();
      setupEl.hidden = true;
      document.getElementById("plHint").textContent = "";
      render();
    } catch (e) {
      setupEl.hidden = false;
      toast(e.message, "err");
    } finally {
      state.busy = false;
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      btn.textContent = "开始测评";
    }
  }
  document.getElementById("plStart").addEventListener("click", start);

  function render() {
    const q = state.items[state.idx];
    if (!q) {
      setupEl.hidden = false;
      stageEl.innerHTML = "";
      return;
    }
    const n = state.items.length;
    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="stage-top">' +
          "<span>词汇量定级 · " + esc(q.stage) + "</span>" +
          '<span class="right"><span class="stage-progress">' + (state.idx + 1) + " / " + n + "</span>" +
            '<button class="btn btn-sm" id="plQuit">退出</button></span>' +
        "</div>" +
        '<div class="test-progress"><i style="width:' + Math.round(state.idx / n * 100) + '%"></i></div>' +
        '<div class="test-card">' +
          '<div class="test-tags"><span class="chip chip-brand">英译中</span>' +
            '<span class="chip">' + esc(q.stage) + "</span></div>" +
          '<div class="test-word">' + esc(q.word) +
            '<button class="act-btn" data-speak="' + escAttr(q.word) + '" title="播放发音">' + icon("speaker") + "</button></div>" +
          '<div class="test-sub">' + (q.ipa ? "/" + esc(q.ipa) + "/ " : "") + esc(q.pos || "") + "</div>" +
          '<div class="test-options">' + (q.options || []).map((opt, i) =>
            '<button class="test-option" data-value="' + escAttr(opt) + '">' +
            '<span class="opt-key">' + "ABCDE"[i] + "</span>" +
            '<span class="opt-text">' + esc(opt) + "</span></button>").join("") + "</div>" +
          '<div class="actions-row" style="margin-top:16px">' +
            '<button class="btn" id="plSkip">不会，跳过</button><div class="grow"></div>' +
            '<button class="btn btn-primary" id="plNext" disabled>' +
              (state.idx === n - 1 ? "提交并查看结果" : "下一题") + "</button>" +
          "</div>" +
        "</div>" +
      "</div>";

    const nextBtn = document.getElementById("plNext");
    stageEl.querySelectorAll(".test-option").forEach((b) => {
      b.addEventListener("click", () => {
        stageEl.querySelectorAll(".test-option").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        state.answers[q.qid] = b.dataset.value;
        nextBtn.disabled = false;
      });
    });
    document.getElementById("plSkip").addEventListener("click", () => {
      state.answers[q.qid] = "";
      goNext();
    });
    nextBtn.addEventListener("click", goNext);
    document.getElementById("plQuit").addEventListener("click", async () => {
      if (await window.ELS.confirm("退出后本轮不计成绩，确定退出吗？", { title: "退出测评", okText: "退出" })) {
        stageEl.innerHTML = "";
        setupEl.hidden = false;
      }
    });
    setTimeout(() => speak(q.word), 200);
  }

  function goNext() {
    if (state.busy) return;
    state.idx += 1;
    if (state.idx < state.items.length) {
      render();
      return;
    }
    submit();
  }

  async function submit() {
    if (state.busy) return;
    state.busy = true;
    stageEl.innerHTML = '<div class="stage"><p class="muted center" style="padding:40px 0">正在估算词汇量…</p></div>';
    const answers = state.items.map((q) => ({ word_id: q.word_id, answer: state.answers[q.qid] || "" }));
    let d;
    try {
      d = await api.post("/api/placement/submit", {
        answers, duration_sec: Math.max(1, Math.round((Date.now() - state.startTs) / 1000))
      });
    } catch (e) {
      state.busy = false;
      toast(e.message, "err");
      stageEl.innerHTML = '<div class="empty"><h4>提交失败</h4>' +
        "<p>" + esc(e.message) + "</p>" +
        '<p style="margin-top:14px"><button class="btn btn-primary" id="plRetrySubmit">重试提交</button> ' +
        '<button class="btn" id="plBackSetup">返回测评设置</button></p></div>';
      document.getElementById("plRetrySubmit").addEventListener("click", submit);
      document.getElementById("plBackSetup").addEventListener("click", () => {
        stageEl.innerHTML = "";
        setupEl.hidden = false;
      });
      return;
    }
    /* 已提交成功：渲染失败不提示重复提交 */
    state.busy = false;
    try {
      renderResult(d);
    } catch (e) {
      stageEl.innerHTML = '<div class="empty"><h4>测评已提交</h4>' +
        "<p>结果显示失败，请稍后重新测评，不要重复提交本轮。</p>" +
        '<p style="margin-top:14px"><button class="btn btn-primary" id="plBackSetup2">返回测评设置</button></p></div>';
      document.getElementById("plBackSetup2").addEventListener("click", () => {
        stageEl.innerHTML = "";
        setupEl.hidden = false;
      });
    }
  }

  function renderResult(d) {
    d.recommend = d.recommend || {};
    const bookLink = d.recommend.book_id
      ? '<a class="btn btn-primary" href="/words?book_id=' + d.recommend.book_id + '">从「' +
        esc(d.recommend.book_name) + "」开始</a>"
      : "";
    stageEl.innerHTML =
      '<div class="stage">' +
        '<div class="result-hero">' +
          '<div class="empty-ico">' + icon("target") + "</div>" +
          "<h3>估计词汇量约 " + d.vocabulary + " 词</h3>" +
          "<p>共 " + d.total + " 题 · 正确率 " + d.accuracy + "% · 建议起点：" +
            esc(d.recommend.book_name) + "</p>" +
        "</div>" +
        '<div class="placement-recommend">' +
          '<div><span>推荐起始册</span><b>' + esc(d.recommend.book_name) + "</b>" +
            "<small>" + esc(d.recommend.reason) + "</small></div>" +
          bookLink +
        "</div>" +
        '<div class="panel"><div class="panel-head"><h3>学段正确率</h3>' +
          '<span class="sub">估算值 = 该学段正确率 × 该学段词量</span></div>' +
          '<div class="panel-body"><div class="pl-stage-list">' +
          (d.stage_stats || []).map((s) =>
            '<div class="pl-stage-row"><span>' + esc(s.stage) + "</span>" +
              '<div class="progress"><i style="width:' + Math.min(100, s.rate) + '%"></i></div>' +
              '<b>' + s.rate + "%</b><em>" + s.correct + " / " + s.total + "</em>" +
              '<small>约 ' + s.estimate + " 词 / 共 " + s.words_total + "</small></div>").join("") +
          "</div></div></div>" +
        '<div class="panel"><div class="panel-head"><h3>逐题明细</h3>' +
          '<span class="sub">答错的词已按学段标出，可回单词学习里重点看</span></div>' +
          '<div class="panel-body result-list">' +
          (d.detail || []).map((it) =>
            '<div class="result-row ' + (it.correct ? "is-ok" : "is-bad") + '">' +
              '<div class="result-main">' +
                '<div class="result-word">' + esc(it.word) +
                  (it.ipa ? '<span class="ipa">/' + esc(it.ipa) + "/</span>" : "") +
                  '<span class="chip chip-muted">' + esc(it.stage) + "</span></div>" +
                '<div class="result-line">正确释义：' + esc(it.meaning) +
                  "　你的选择：" + esc(it.your_answer || "（跳过）") + "</div>" +
              "</div></div>").join("") +
          "</div></div>" +
        '<div class="actions-row center" style="margin-top:18px">' +
          '<button class="btn" id="plAgain">再测一次</button>' + bookLink +
          '<a class="btn" href="/">返回首页</a>' +
        "</div>" +
      "</div>";
    document.getElementById("plAgain").addEventListener("click", () => {
      stageEl.innerHTML = "";
      setupEl.hidden = false;
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (setupEl.hidden === false || !state.items.length || state.busy || state.idx >= state.items.length) return;
    if (e.target.closest("input, textarea, select")) return;
    if (document.getElementById("wordDrawer").classList.contains("open") || document.querySelector(".confirm-mask")) return;
    const opts = stageEl.querySelectorAll(".test-option");
    const n = Number(e.key);
    if (n >= 1 && n <= opts.length) {
      opts[n - 1].click();
    } else if (e.key === "Enter") {
      const nextBtn = document.getElementById("plNext");
      if (nextBtn && !nextBtn.disabled) nextBtn.click();
    }
  });
})();
