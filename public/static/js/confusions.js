/* 易混词对比：聚合错题里的真实「答成」记录 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, openDetail } = window.ELS;

  const wrap = document.getElementById("cfWrap");

  function side(item, cls) {
    return '<div class="cf-side ' + cls + '">' +
      '<button class="cf-word" data-word="' + item.word_id + '">' + esc(item.word) + "</button>" +
      '<div class="cf-ipa">' + (item.ipa ? "/" + esc(item.ipa) + "/" : "音标缺失") + "</div>" +
      '<div class="cf-mean">' + esc(item.meaning) + "</div>" +
      '<button class="act-btn" data-speak="' + escAttr(item.word) + '" title="播放发音">' + icon("speaker") + "</button>" +
    "</div>";
  }

  function card(item) {
    return '<article class="confuse-card">' +
      side(item.a, "left") +
      '<div class="cf-vs"><span>易混</span><b>×' + item.count + "</b></div>" +
      side(item.b, "right") +
      '<p class="cf-hint">' + esc(item.hint) + "</p>" +
    "</article>";
  }

  async function load() {
    try {
      const d = await api.get("/api/wrong/confusions");
      if (!d.items.length) {
        wrap.innerHTML = '<div class="empty" style="padding:44px 20px">' +
          "<h4>还没有易混词对</h4>" +
          "<p>当你在中译英 / 拼写 / 听音题里把 A 答成 B 时，这里会自动生成对比卡。</p>" +
          '<p style="margin-top:14px"><a class="btn btn-primary" href="/test?scope=wrong">先做一轮错题测试</a></p>' +
          "</div>";
        return;
      }
      document.getElementById("cfHint").textContent =
        "共 " + d.total + " 组 · 按错误次数排序 · 点击单词查看详情";
      wrap.innerHTML = '<div class="confuse-list">' + d.items.map(card).join("") + "</div>";
    } catch (e) {
      toast("易混词加载失败：" + e.message, "err");
      wrap.innerHTML = '<div class="empty"><h4>加载失败</h4><p>' + esc(e.message) + "</p></div>";
    }
  }

  wrap.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-word]");
    if (b) openDetail(Number(b.dataset.word));
  });

  load();
})();
