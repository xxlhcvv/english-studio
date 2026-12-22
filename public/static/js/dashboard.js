/* 首页：学习驾驶舱 */
(function () {
  "use strict";
  const { api, toast, esc, fmtSec, fmtDate } = window.ELS;

  const GRADE_TEXT = { forgot: "忘记", fuzzy: "不熟", good: "掌握", easy: "很熟" };
  const GRADE_CLASS = { forgot: "chip-bad", fuzzy: "chip-warn", good: "chip-info", easy: "chip-ok" };

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function pct(part, all) {
    if (!all) return 0;
    return Math.min(100, Math.round((part / all) * 100));
  }

  /* 掌握率展示：非零但不足 1% 时保留一位小数，避免显示成 0% */
  function fmtPct(part, all) {
    if (!all) return "0%";
    const v = (part / all) * 100;
    if (v > 0 && v < 0.1) return "<0.1%";
    if (v > 0 && v < 1) return v.toFixed(1) + "%";
    return Math.round(v) + "%";
  }

  function fillTask(id, done, target) {
    const row = document.getElementById(id);
    if (!row) return;
    const num = row.querySelector(".num");
    const bar = row.querySelector(".progress i");
    const wrap = row.querySelector(".progress");
    if (num) num.textContent = done + " / " + target;
    if (bar) bar.style.width = pct(done, target) + "%";
    if (done >= target && target > 0) {
      row.classList.add("done");
      if (wrap) wrap.classList.add("ok");
    } else {
      row.classList.remove("done");
      if (wrap) wrap.classList.remove("ok");
    }
  }

  function greetingText() {
    const h = new Date().getHours();
    if (h < 6) return "夜深了，谢杰";
    if (h < 9) return "早上好，谢杰";
    if (h < 12) return "上午好，谢杰";
    if (h < 14) return "中午好，谢杰";
    if (h < 18) return "下午好，谢杰";
    return "晚上好，谢杰";
  }

  function todayText() {
    const d = new Date();
    const week = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"][d.getDay()];
    return d.getFullYear() + " 年 " + (d.getMonth() + 1) + " 月 " + d.getDate() + " 日 · " + week;
  }

  function mmdd(iso) {
    const p = String(iso).split("-");
    return p.length === 3 ? p[1] + "-" + p[2] : iso;
  }

  function render(data) {
    const c = data.cards || {};
    const m = data.mastery || {};
    const g = data.goals || {};

    setText("greeting", greetingText());
    setText("todayLine", todayText() + " · 今日已学习 " + (c.today_words || 0) + " 个单词");
    setText("heroToday", c.today_words || 0);
    setText("heroStreak", c.streak || 0);
    setText("heroMastery", fmtPct(m.mastered || 0, c.total || 0));

    setText("cTotal", c.total || 0);
    setText("cStudied", c.studied || 0);
    setText("cMastered", c.mastered || 0);
    setText("cDue", c.due || 0);
    setText("cToday", c.today_words || 0);
    setText("cDays", c.days_total || 0);
    setText("cStreak", c.streak || 0);

    fillTask("taskNew", g.today_new || 0, g.new_target || 20);
    fillTask("taskReview", g.today_review || 0,
      g.review_target == null ? 30 : (Number(g.review_target) || 0)); /* 0 是合法目标，不被 ||30 改掉 */
    fillTask("taskTest", g.today_test || 0, 1);
    setText("taskTestNum", (g.today_test || 0) + " / 1 次");
    const tbar = document.querySelector("#taskTestBar i");
    if (tbar) tbar.style.width = Math.min(100, (g.today_test || 0) * 100) + "%";

    /* 图表 */
    const t7 = data.trend7 || [];
    window.Charts.bar(document.getElementById("chart7"), {
      labels: t7.map((x) => mmdd(x.day)),
      values: t7.map((x) => x.words),
      color: "#f99746",
      empty: "还没有学习记录，去单词学习开始吧"
    });

    const t30 = data.trend30 || [];
    window.Charts.line(document.getElementById("chart30"), {
      labels: t30.map((x) => mmdd(x.day)),
      values: t30.map((x) => x.words),
      color: "#f97316",
      empty: "最近 30 天还没有学习记录"
    });

    window.Charts.donut(document.getElementById("chartMastery"), [
      { label: "已掌握", value: m.mastered || 0, color: "#f2a93b" },
      { label: "学习中", value: m.learning || 0, color: "#fb8b3c" },
      { label: "待巩固", value: m.fuzzy || 0, color: "#f6c87f" },
      { label: "未学习", value: m.new || 0, color: "#eadfd3" }
    ], { centerLabel: "已学习" });

    const d7 = data.duration7 || [];
    window.Charts.bar(document.getElementById("chartDuration"), {
      labels: d7.map((x) => mmdd(x.day)),
      values: d7.map((x) => Math.round((x.seconds || 0) / 60)),
      color: "#f4b26a",
      empty: "暂无学习时长记录"
    });

    setText("ovDuration", fmtSec(c.total_duration || 0));
    setText("ovMasteryRate", fmtPct(m.mastered || 0, c.total || 0));
    const bar = document.getElementById("ovMasteryBar");
    if (bar) bar.style.width = pct(m.mastered || 0, c.total || 0) + "%";
    setText("ovDue", (c.due || 0) + " 个");

    const tests = data.tests || {};
    setText("ovTestAcc", tests.count ? tests.accuracy + "%" : "暂无测试");
    const tb = document.getElementById("ovTestBar");
    if (tb) tb.style.width = Math.min(100, Number(tests.accuracy) || 0) + "%";

    renderRecent(data.recent || []);
  }

  function renderRecent(items) {
    const wrap = document.getElementById("recentWrap");
    if (!wrap) return;
    if (!items.length) {
      wrap.innerHTML = '<div class="empty">' +
        '<div class="empty-ico"><svg class="ico"><use href="#i-book"></use></svg></div>' +
        "<h4>还没有学习记录</h4><p>去「单词学习」选择教材，开始第一个单词的学习</p>" +
        '<p style="margin-top:12px"><a class="btn btn-primary btn-sm" href="/words">开始学习</a></p>' +
        "</div>";
      return;
    }
    wrap.innerHTML = '<table class="recent-table"><thead><tr>' +
      "<th>单词</th><th>释义</th><th>记忆等级</th><th>时间</th>" +
      "</tr></thead><tbody>" +
      items.map((r) => "<tr>" +
        '<td class="w">' + esc(r.word) +
        (r.times > 1 ? ' <small class="muted">复习 ' + r.times + " 次</small>" : "") + "</td>" +
        "<td>" + esc(r.meaning) + "</td>" +
        '<td><span class="chip ' + (GRADE_CLASS[r.grade] || "chip-muted") + '">' +
        (GRADE_TEXT[r.grade] || r.grade) + "</span></td>" +
        '<td class="time">' + esc(fmtDate(r.created_at)) + "</td>" +
        "</tr>").join("") +
      "</tbody></table>";
  }

  async function load() {
    try {
      const data = await api.get("/api/overview");
      render(data);
    } catch (e) {
      toast("首页数据加载失败：" + e.message, "err");
      const wrap = document.getElementById("recentWrap");
      if (wrap) {
        wrap.innerHTML = '<div class="empty"><h4>数据加载失败</h4><p>' + esc(e.message) + "</p></div>";
      }
    }
  }

  document.addEventListener("DOMContentLoaded", load);
})();
