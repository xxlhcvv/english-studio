/* 我的：移动端聚合页，复用首页与错题概览接口 */
(function () {
  "use strict";
  const { api, toast } = window.ELS;

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  async function load() {
    try {
      const [o, w, s] = await Promise.all([
        api.get("/api/overview"),
        api.get("/api/wrong/summary"),
        api.get("/api/settings")
      ]);
      const c = o.cards || {};
      setText("meStudied", c.studied || 0);
      setText("meMastered", c.mastered || 0);
      setText("meDue", c.due || 0);
      setText("meStreak", (c.streak || 0) + " 天");
      setText("meToday", c.today_words || 0);
      setText("meMistakes", w.active || 0);
      setText("meTests", (s.overview && s.overview.test_records) || 0);
    } catch (e) {
      toast("我的数据加载失败：" + e.message, "err");
    }
  }

  load();
})();
