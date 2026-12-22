/* 错题本：列表、筛选排序、掌握/移出/恢复 */
(function () {
  "use strict";
  const { api, toast, esc, fmtDate, openDetail, confirm, withBusy } = window.ELS;

  const state = { status: "active", sort: "count", stage: "", bookId: "", unitId: "", page: 1, pages: 1 };
  const listEl = document.getElementById("wrongList");
  const pagerEl = document.getElementById("wrongPager");
  const bookSel = document.getElementById("bookSel");
  const unitSel = document.getElementById("unitSel");
  const SOURCE_TEXT = { test: "测试", review: "复习" };
  let listSeq = 0;
  let unitsSeq = 0;
  let actionBusy = false;

  async function loadBooks() {
    try {
      const d = await api.get("/api/library");
      let html = '<option value="">全部教材</option>';
      const order = ["小学", "初中", "高中"].concat(Object.keys(d.stages).filter((k) => k !== "小学" && k !== "初中" && k !== "高中"));
      order.forEach((stage) => {
        if (!d.stages[stage]) return;
        html += '<optgroup label="' + esc(stage) + '">';
        d.stages[stage].forEach((b) => {
          html += '<option value="' + b.id + '">' + esc(b.book_name) + "</option>";
        });
        html += "</optgroup>";
      });
      bookSel.innerHTML = html;
    } catch (e) {
      toast("教材列表加载失败：" + e.message, "err");
    }
  }

  async function loadUnits(bookId) {
    const seq = ++unitsSeq;
    if (!bookId) {
      unitSel.innerHTML = '<option value="">全部单元</option>';
      state.unitId = "";
      return;
    }
    try {
      const d = await api.get("/api/books/" + bookId + "/units");
      if (seq !== unitsSeq || String(bookId) !== String(state.bookId)) return;
      unitSel.innerHTML = '<option value="">全部单元</option>' + (d.units || []).map((u) =>
        '<option value="' + u.id + '">' + esc(u.title) + "</option>").join("");
      state.unitId = "";
    } catch (e) {
      if (seq !== unitsSeq) return;
      toast("单元列表加载失败：" + e.message, "err");
    }
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  async function loadSummary() {
    try {
      const s = await api.get("/api/wrong/summary");
      setText("wwActive", s.active);
      setText("wwMistakes", s.mistakes);
      setText("wwResolved", s.resolved);
      setText("wwLast", s.last_wrong_at ? fmtDate(s.last_wrong_at) : "—");
    } catch (e) {
      toast("错题统计加载失败：" + e.message, "err");
    }
  }

  function renderRow(it) {
    const resolved = it.resolved === 1;
    return '<div class="wrong-row" data-id="' + it.word_id + '">' +
      '<div class="wrong-main">' +
        '<div class="wrong-word">' + esc(it.word) +
          (it.ipa ? '<span class="ipa">/' + esc(it.ipa) + "/</span>" : "") +
          (it.pos ? '<span class="chip chip-brand">' + esc(it.pos) + "</span>" : "") +
          (resolved ? '<span class="chip chip-ok">已掌握</span>' : '<span class="chip chip-warn">待巩固</span>') +
        "</div>" +
        '<div class="wrong-mean">' + esc(it.meaning) + "</div>" +
        '<div class="wrong-meta">' + esc(it.stage) + " · " + esc(it.book_name) + " · " + esc(it.unit_title) +
          " · 最近错误 " + esc(fmtDate(it.last_wrong_at)) +
          " · 来源 " + esc(SOURCE_TEXT[it.source] || it.source) + "</div>" +
        (it.wrong_answer && !resolved
          ? '<div class="wrong-answer">上次错误答案：' + esc(it.wrong_answer) + "</div>" : "") +
      "</div>" +
      '<div class="wrong-side">' +
        '<span class="wrong-count">错 ' + it.wrong_count + " 次</span>" +
        '<div class="wrong-actions">' +
          '<button class="btn btn-sm" data-act="detail" data-id="' + it.word_id + '">详情</button>' +
          (resolved
            ? '<button class="btn btn-sm" data-act="restore" data-id="' + it.word_id + '">重新加入</button>'
            : '<button class="btn btn-sm btn-ok" data-act="mastered" data-id="' + it.word_id + '">标记已掌握</button>' +
              '<button class="btn btn-sm" data-act="remove" data-id="' + it.word_id + '">移出</button>') +
        "</div>" +
      "</div>" +
    "</div>";
  }

  function renderPager(data) {
    if (data.pages <= 1) {
      pagerEl.innerHTML = '<span>共 ' + data.total + " 个错题</span>";
      return;
    }
    pagerEl.innerHTML =
      '<button class="btn btn-sm" data-page="' + (state.page - 1) + '"' + (state.page <= 1 ? " disabled" : "") + ">上一页</button>" +
      "<span>第 " + state.page + " / " + data.pages + " 页 · 共 " + data.total + " 个</span>" +
      '<button class="btn btn-sm" data-page="' + (state.page + 1) + '"' + (state.page >= data.pages ? " disabled" : "") + ">下一页</button>";
  }

  async function loadList() {
    const seq = ++listSeq;
    listEl.innerHTML = '<div class="word-list"><div class="word-row"><div class="skeleton" style="height:16px;width:60%"></div></div></div>';
    try {
      const q = "/api/wrong?status=" + state.status + "&sort=" + state.sort +
        "&stage=" + encodeURIComponent(state.stage) +
        "&book_id=" + encodeURIComponent(state.bookId) +
        "&unit_id=" + encodeURIComponent(state.unitId) + "&page=" + state.page;
      const d = await api.get(q);
      if (seq !== listSeq) return; /* 只渲染最新一次列表请求 */
      d.items = d.items || [];
      state.pages = Math.max(1, Number(d.pages) || 1);
      if (state.page > state.pages) {
        /* 处理完最后一页最后一条等情况：页码钳制回退后重新加载 */
        state.page = state.pages;
        return loadList();
      }
      if (!d.items.length) {
        const msg = state.status === "resolved" ? "还没有已掌握的错题"
          : state.status === "all" ? "错题本还是空的" : "当前没有待巩固的错题";
        listEl.innerHTML = '<div class="empty" style="padding:44px 20px">' +
          '<div class="empty-ico"><svg class="ico"><use href="#i-check"></use></svg></div>' +
          "<h4>" + msg + "</h4>" +
          "<p>去「单词测试」做一轮练习，答错的单词会自动收录在这里</p>" +
          '<p style="margin-top:14px"><a class="btn btn-primary btn-sm" href="/test">开始测试</a></p></div>';
        pagerEl.innerHTML = "";
        return;
      }
      listEl.innerHTML = '<div class="wrong-list">' + d.items.map(renderRow).join("") + "</div>";
      renderPager(d);
    } catch (e) {
      if (seq !== listSeq) return;
      listEl.innerHTML = '<div class="empty"><h4>错题加载失败</h4><p>' + esc(e.message) + "</p></div>";
      pagerEl.innerHTML = "";
    }
  }

  async function doAction(act, wordId, btn) {
    if (act === "detail") { openDetail(wordId); return; }
    if (actionBusy) return; /* 防重复点击叠确认框 / 重复提交 */
    actionBusy = true;
    try {
      await withBusy(btn, async () => {
        if (act === "mastered") {
          const ok = await confirm("标记为已掌握后，该错题会转入历史记录，之后再次答错会自动回到待巩固。", {
            title: "标记已掌握", okText: "标记掌握"
          });
          if (!ok) return;
        }
        try {
          await api.post("/api/wrong/" + wordId + "/resolve", { action: act });
          toast(act === "mastered" ? "已标记为掌握" : act === "remove" ? "已移出错题本" : "已重新加入错题本");
          await Promise.all([loadSummary(), loadList()]);
        } catch (e) {
          toast(e.message, "err");
        }
      });
    } finally {
      actionBusy = false;
    }
  }

  document.querySelectorAll("#statusSeg button").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#statusSeg button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      state.status = b.dataset.status;
      state.page = 1;
      loadList();
    });
  });
  document.getElementById("sortSel").addEventListener("change", (e) => {
    state.sort = e.target.value;
    state.page = 1;
    loadList();
  });
  document.getElementById("stageSel").addEventListener("change", (e) => {
    state.stage = e.target.value;
    state.page = 1;
    loadList();
  });
  bookSel.addEventListener("change", () => {
    state.bookId = bookSel.value;
    state.unitId = ""; /* 先清单元再加载，避免带着旧册的 unit_id 查列表 */
    unitSel.value = "";
    loadUnits(state.bookId);
    state.page = 1;
    loadList();
  });
  unitSel.addEventListener("change", () => {
    state.unitId = unitSel.value;
    state.page = 1;
    loadList();
  });

  listEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (btn) {
      e.stopPropagation();
      doAction(btn.dataset.act, Number(btn.dataset.id), btn);
      return;
    }
    const row = e.target.closest(".wrong-row");
    if (row) openDetail(Number(row.dataset.id));
  });

  pagerEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-page]");
    if (!b || b.disabled) return;
    state.page = Math.max(1, Math.min(state.pages || 1, Number(b.dataset.page) || 1));
    loadList();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  loadSummary();
  loadBooks();
  loadList();
})();
