/* 学习统计：KPI、趋势图、学段分布、12 周热力图、错题与题型统计 */
(function () {
  "use strict";
  const { api, toast, esc, fmtSec, openDetail } = window.ELS;

  const state = { days: 30 };
  const RANGE_TEXT = { 7: "近 7 天", 30: "近 30 天", 90: "近 90 天" };

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function mmdd(day) {
    return String(day).slice(5);
  }

  function fmtPct(v) {
    v = Number(v) || 0;
    if (v <= 0) return "0%";
    if (v < 0.1) return "<0.1%";
    if (v < 1) return v.toFixed(1) + "%";
    return Math.round(v) + "%";
  }

  function level(cell) {
    if (cell.words >= 30) return 4;
    if (cell.words >= 15) return 3;
    if (cell.words >= 5) return 2;
    if (cell.words >= 1) return 1;
    if (cell.seconds >= 60) return 1;
    return 0;
  }

  /* ---------- 图表 ---------- */
  function renderCharts(data) {
    const daily = data.daily || [];
    const labels = daily.map((d) => mmdd(d.day));

    window.Charts.bar(document.getElementById("chartWords"), {
      labels: labels,
      values: daily.map((d) => d.words),
      color: "#f99746",
      empty: "所选范围内还没有学习记录"
    });

    window.Charts.line(document.getElementById("chartTime"), {
      labels: labels,
      values: daily.map((d) => Math.round((d.seconds || 0) / 60)),
      color: "#f4a259",
      empty: "所选范围内还没有学习时长记录"
    });

    const testDays = daily.filter((d) => d.tests > 0);
    window.Charts.line(document.getElementById("chartAcc"), {
      labels: testDays.map((d) => mmdd(d.day)),
      values: testDays.map((d) => d.accuracy),
      color: "#2e9e74",
      empty: "所选范围内还没有测试记录"
    });

    setText("stWordsSub", RANGE_TEXT[data.range] + " · 单位：个");
    setText("stTimeSub", RANGE_TEXT[data.range] + " · 单位：分钟");
  }

  /* ---------- 学段 ---------- */
  function renderStages(stages) {
    const box = document.getElementById("stageList");
    if (!stages || !stages.length) {
      box.innerHTML = '<div class="empty"><h4>暂无学段数据</h4></div>';
      return;
    }
    box.innerHTML = stages.map((s) => {
      const width = Math.min(100, s.mastery || 0);
      return '<div class="stage-row">' +
        '<div class="stage-top"><b>' + esc(s.stage) + "</b>" +
          '<span class="muted">掌握 ' + s.mastered + " / " + s.total + "</span>" +
          '<span class="stage-pct">' + fmtPct(s.mastery) + "</span></div>" +
        '<div class="progress"><i style="width:' + width + '%"></i></div>' +
        '<div class="stage-sub">已学 ' + s.studied + " 个 · 词量 " + s.total + " 个</div>" +
      "</div>";
    }).join("");
  }

  /* ---------- 热力图 ---------- */
  function renderHeatmap(list) {
    const grid = document.getElementById("heatmap");
    const monthsEl = document.getElementById("heatMonths");
    if (!list || !list.length) {
      grid.innerHTML = "";
      monthsEl.innerHTML = "";
      return;
    }
    const first = new Date(list[0].day + "T00:00:00");
    const pad = (first.getDay() + 6) % 7; // 周一为一周起点
    const cells = [];
    for (let i = 0; i < pad; i++) cells.push(null);
    list.forEach((d) => cells.push(d));
    const cols = Math.ceil(cells.length / 7);

    grid.style.gridTemplateColumns = "repeat(" + cols + ", 14px)";
    grid.style.gridTemplateRows = "repeat(7, 14px)";
    grid.innerHTML = cells.map((c) => {
      if (!c) return '<span class="heat-cell empty"></span>';
      return '<span class="heat-cell lv' + level(c) + '" title="' + c.day + " · 学习 " + c.words +
        " 词 · " + Math.round((c.seconds || 0) / 60) + ' 分钟"></span>';
    }).join("");

    const monthLabels = [];
    for (let col = 0; col < cols; col++) {
      let month = "";
      for (let r = 0; r < 7; r++) {
        const c = cells[col * 7 + r];
        if (c) { month = c.day.slice(5, 7); break; }
      }
      monthLabels.push(month);
    }
    let last = "";
    monthsEl.style.gridTemplateColumns = "repeat(" + cols + ", 14px)";
    monthsEl.innerHTML = monthLabels.map((m) => {
      let text = "";
      if (m && m !== last) { text = Number(m) + "月"; last = m; }
      return "<span>" + text + "</span>";
    }).join("");

    const activeDays = list.filter((c) => c.words > 0 || c.seconds >= 60).length;
    const totalWords = list.reduce((s, c) => s + (c.words || 0), 0);
    setText("heatSummary", "近 12 周共学习 " + totalWords + " 词 · " + activeDays + " 天有学习记录");
  }

  /* ---------- 错题与题型 ---------- */
  function renderTopWrong(items) {
    const box = document.getElementById("topWrong");
    if (!items || !items.length) {
      box.innerHTML = '<div class="empty" style="padding:26px 10px"><h4>还没有待巩固的错题</h4>' +
        "<p>做一次单词测试，答错的词会自动进入错题本</p></div>";
      return;
    }
    box.innerHTML = '<div class="wrong-top-list">' + items.map((it, i) =>
      '<button class="wrong-top-row" data-word-id="' + it.word_id + '">' +
        '<span class="wt-rank">' + (i + 1) + "</span>" +
        '<span class="wt-main"><b>' + esc(it.word) + "</b>" +
          '<small class="muted">' + esc(it.meaning) + " · " + esc(it.book_name) + "</small></span>" +
        '<span class="wrong-count">错 ' + it.wrong_count + " 次</span>" +
      "</button>").join("") + "</div>";
  }

  function renderModes(modes) {
    const box = document.getElementById("modeStats");
    if (!modes || !modes.length) {
      box.innerHTML = '<div class="empty" style="padding:26px 10px"><h4>暂无测试记录</h4>' +
        '<p><a class="btn btn-sm btn-soft" href="/test">去做一次单词测试</a></p></div>';
      return;
    }
    box.innerHTML = modes.map((m) =>
      '<div class="mode-row">' +
        '<div class="mode-top"><b>' + esc(m.name) + "</b>" +
          '<span class="muted">' + m.count + " 次 · " + m.total + " 题</span>" +
          '<span class="mode-pct">' + m.accuracy + "%</span></div>" +
        '<div class="progress"><i style="width:' + Math.min(100, m.accuracy) + '%"></i></div>' +
      "</div>").join("");
  }

  /* ---------- 渲染 ---------- */
  function render(data) {
    const k = data.kpi || {};
    setText("stDuration", fmtSec(k.total_duration || 0));
    setText("stDays", (k.days_total || 0) + " 天");
    setText("stStreak", (k.streak || 0) + " 天");
    setText("stStudied", (k.studied || 0) + " / " + (k.total_words || 0));
    setText("stMastered", k.mastered || 0);
    setText("stMastery", fmtPct(k.mastery || 0));
    setText("stAcc", k.tests ? (k.accuracy || 0) + "%" : "暂无测试");
    setText("stDue", (k.due || 0) + " 个");

    renderCharts(data);
    renderStages(data.stages);
    renderHeatmap(data.heatmap);
    renderTopWrong(data.top_wrong);
    renderModes(data.modes);
  }

  async function load() {
    try {
      const data = await api.get("/api/stats/report?days=" + state.days);
      render(data);
    } catch (e) {
      toast("统计数据加载失败：" + e.message, "err");
    }
  }

  document.getElementById("stRange").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-days]");
    if (!btn) return;
    state.days = Number(btn.dataset.days);
    document.querySelectorAll("#stRange button").forEach((b) => b.classList.toggle("on", b === btn));
    load();
  });

  document.getElementById("topWrong").addEventListener("click", (e) => {
    const row = e.target.closest("[data-word-id]");
    if (row) openDetail(Number(row.dataset.wordId));
  });

  document.addEventListener("DOMContentLoaded", load);
})();
