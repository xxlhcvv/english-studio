/* 我的收藏 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, openDetail, statusChip, withBusy } = window.ELS;

  const grid = document.getElementById("favGrid");
  const countChip = document.getElementById("favCount");
  const searchInput = document.getElementById("favSearch");
  const stageSelect = document.getElementById("favStage");

  const state = { items: [], q: "", stage: "" };

  function render() {
    const list = state.items.filter((w) => {
      if (state.stage && w.stage !== state.stage) return false;
      if (state.q) {
        const q = state.q.toLowerCase();
        if (!(String(w.word || "").toLowerCase().includes(q) || String(w.meaning || "").includes(state.q))) return false;
      }
      return true;
    });

    countChip.textContent = "共 " + state.items.length + " 个收藏" +
      (list.length !== state.items.length ? " · 当前显示 " + list.length : "");

    if (!state.items.length) {
      grid.innerHTML = '<div class="panel" style="grid-column:1/-1"><div class="empty">' +
        '<div class="empty-ico">' + icon("star") + "</div>" +
        "<h4>还没有收藏单词</h4><p>在「单词学习」里点击星标即可收藏，方便日后重点复习</p>" +
        '<p style="margin-top:14px"><a class="btn btn-primary btn-sm" href="/words">去单词学习</a></p>' +
        "</div></div>";
      return;
    }

    if (!list.length) {
      grid.innerHTML = '<div class="panel" style="grid-column:1/-1"><div class="empty">' +
        "<h4>没有匹配的收藏单词</h4><p>试试换个关键词或学段</p></div></div>";
      return;
    }

    grid.innerHTML = list.map((w) =>
      '<div class="fav-card" data-id="' + w.id + '">' +
        '<div class="top"><span class="w">' + esc(w.word) + "</span>" +
          '<span class="ipa">' + (w.ipa ? "/" + esc(w.ipa) + "/" : "") + "</span>" +
          (w.pos ? '<span class="chip chip-brand" style="margin-left:auto">' + esc(w.pos) + "</span>" : "") +
        "</div>" +
        '<div class="m">' + esc(w.meaning || "") + "</div>" +
        '<div class="src">' + esc(w.stage) + " · " + esc(w.book_name) + " · " + esc(w.unit_title) + "</div>" +
        '<div class="acts">' + statusChip(w.status || "new") +
          '<button class="act-btn" data-fav-act="speak" data-text="' + escAttr(w.word) + '" title="发音">' + icon("speaker") + "</button>" +
          '<button class="act-btn" data-fav-act="remove" data-id="' + w.id + '" title="取消收藏">' + icon("close") + "</button>" +
        "</div>" +
      "</div>").join("");
  }

  async function load() {
    try {
      const data = await api.get("/api/favorites");
      state.items = data.items || [];
      render();
    } catch (e) {
      toast("收藏加载失败：" + e.message, "err");
      grid.innerHTML = '<div class="panel" style="grid-column:1/-1"><div class="empty"><h4>加载失败</h4><p>' +
        esc(e.message) + "</p></div></div>";
    }
  }

  let timer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = searchInput.value.trim(); render(); }, 200);
  });

  stageSelect.addEventListener("change", () => {
    state.stage = stageSelect.value;
    render();
  });

  grid.addEventListener("click", async (ev) => {
    const act = ev.target.closest("[data-fav-act]");
    if (act) {
      ev.stopPropagation();
      if (act.dataset.favAct === "speak") {
        window.ELS.speak(act.dataset.text);
      } else if (act.dataset.favAct === "remove") {
        const id = Number(act.dataset.id);
        await withBusy(act, async () => {
          try {
            await api.post("/api/favorites/toggle", { word_id: id });
            state.items = state.items.filter((w) => w.id !== id);
            render();
            toast("已取消收藏");
          } catch (e) {
            toast(e.message, "err");
          }
        });
      }
      return;
    }
    const card = ev.target.closest(".fav-card");
    if (card && card.dataset.id) openDetail(Number(card.dataset.id));
  });

  document.addEventListener("els:favorite", (ev) => {
    if (!ev.detail.favorite) {
      state.items = state.items.filter((w) => w.id !== ev.detail.wordId);
      render();
    } else {
      load();
    }
  });

  document.addEventListener("DOMContentLoaded", load);
})();
