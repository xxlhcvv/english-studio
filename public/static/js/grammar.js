/* 语法课堂：学段 / 册 / 单元筛选 + 语法卡片手风琴 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon } = window.ELS;

  const state = { stage: "", bookId: "", unitId: "", q: "", page: 1, pages: 1, overview: null };
  const listEl = document.getElementById("gList");
  const pagerEl = document.getElementById("gPager");
  const bookSel = document.getElementById("gBook");
  const unitSel = document.getElementById("gUnit");
  const stageSeg = document.getElementById("gStageSeg");
  const searchInput = document.getElementById("gSearch");
  const scopeEl = document.getElementById("gScope");
  const countEl = document.getElementById("gCount");
  let searchTimer = null;
  let listSeq = 0;
  let unitsSeq = 0;

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /* ---------- 总览 ---------- */
  async function loadOverview() {
    try {
      const d = await api.get("/api/grammar/overview");
      state.overview = d;
      setText("gTotal", d.total);
      setText("gUnits", d.units);
      d.stages.forEach((s) => {
        const map = { "小学": "gPrimary", "初中": "gJunior", "高中": "gSenior" };
        if (map[s.stage]) setText(map[s.stage], s.points);
      });
      renderBookOptions();
    } catch (e) {
      toast("语法总览加载失败：" + e.message, "err");
    }
  }

  function renderBookOptions() {
    if (!state.overview) return;
    const stages = state.overview.stages.filter((s) => !state.stage || s.stage === state.stage);
    let html = '<option value="">全部册次</option>';
    stages.forEach((s) => {
      html += '<optgroup label="' + esc(s.stage) + '">';
      s.books.forEach((b) => {
        html += '<option value="' + b.id + '">' + esc(b.book_name) + "（" + b.points + " 个语法点）</option>";
      });
      html += "</optgroup>";
    });
    bookSel.innerHTML = html;
    bookSel.value = state.bookId || "";
    if (!bookSel.value && state.bookId) state.bookId = "";
  }

  async function loadUnits(bookId) {
    const seq = ++unitsSeq;
    state.unitId = "";
    if (!bookId) {
      unitSel.innerHTML = '<option value="">全部单元</option>';
      return true;
    }
    try {
      const d = await api.get("/api/books/" + bookId + "/units");
      if (seq !== unitsSeq || String(bookId) !== String(state.bookId)) return false;
      unitSel.innerHTML = '<option value="">全部单元</option>' + (d.units || []).map((u) =>
        '<option value="' + u.id + '">' + esc(u.title) + "</option>").join("");
      return true;
    } catch (e) {
      if (seq !== unitsSeq) return false;
      toast("单元列表加载失败：" + e.message, "err");
      return true;
    }
  }

  /* ---------- 列表 ---------- */
  function scopeText() {
    const parts = [];
    if (state.stage) parts.push(state.stage);
    if (state.bookId && bookSel.selectedOptions[0]) parts.push(bookSel.selectedOptions[0].textContent.replace(/（.*$/, ""));
    if (state.unitId && unitSel.selectedOptions[0]) parts.push(unitSel.selectedOptions[0].textContent);
    return parts.length ? parts.join(" · ") : "全部语法点";
  }

  function renderItem(it, idx) {
    const src = [it.stage, it.book_name, it.unit_title].filter(Boolean).join(" · ");
    let body = "";
    if (it.desc) body += '<p class="gram-desc">' + esc(it.desc) + "</p>";
    if (it.formula) {
      body += '<div class="gram-formula"><b>' + icon("stack") + "结构公式</b><span>" + esc(it.formula) + "</span></div>";
    }
    if (it.examples && it.examples.length) {
      body += '<div class="gram-sec"><h5>例句</h5><ul>' + it.examples.map((ex) =>
        "<li><span class=\"en\">" + esc(ex.en) + "</span>" +
        (ex.cn ? '<span class="cn">' + esc(ex.cn) + "</span>" : "") + "</li>").join("") + "</ul></div>";
    }
    if (it.tips && it.tips.length) {
      body += '<div class="gram-sec gram-tips"><h5>易错点 / 提示</h5><ul>' + it.tips.map((t) =>
        "<li>" + esc(t) + "</li>").join("") + "</ul></div>";
    }
    if (it.extra && it.extra.length) {
      body += '<div class="gram-sec"><h5>更多说明</h5><ul>' + it.extra.map((t) =>
        "<li>" + esc(t) + "</li>").join("") + "</ul></div>";
    }
    if (!body) body = '<p class="gram-desc muted">该语法点仅包含标题，教材原文已完整展示。</p>';

    return '<article class="gram-card" data-key="' + it.id + '">' +
      '<header class="gram-head" role="button" tabindex="0" aria-expanded="false">' +
        '<span class="gram-idx">' + String(idx + 1).padStart(2, "0") + "</span>" +
        '<div class="gram-title-wrap">' +
          '<div class="gram-title">' + esc(it.title) + "</div>" +
          '<div class="gram-src">' + esc(src) + "</div>" +
        "</div>" +
        '<span class="gram-toggle">' + icon("right") + "</span>" +
      "</header>" +
      '<div class="gram-body" hidden>' + body + "</div>" +
    "</article>";
  }

  function renderPager(data) {
    if (data.pages <= 1) {
      pagerEl.innerHTML = "";
      return;
    }
    pagerEl.innerHTML =
      '<button class="btn btn-sm" data-page="' + (state.page - 1) + '"' + (state.page <= 1 ? " disabled" : "") + ">上一页</button>" +
      "<span>第 " + state.page + " / " + data.pages + " 页</span>" +
      '<button class="btn btn-sm" data-page="' + (state.page + 1) + '"' + (state.page >= data.pages ? " disabled" : "") + ">下一页</button>";
  }

  async function loadList() {
    const seq = ++listSeq;
    listEl.innerHTML = '<div class="skeleton" style="height:74px;margin-bottom:10px"></div>' +
      '<div class="skeleton" style="height:74px;margin-bottom:10px"></div>' +
      '<div class="skeleton" style="height:74px"></div>';
    pagerEl.innerHTML = "";
    try {
      const q = "/api/grammar?stage=" + encodeURIComponent(state.stage) +
        "&book_id=" + encodeURIComponent(state.bookId) +
        "&unit_id=" + encodeURIComponent(state.unitId) +
        "&q=" + encodeURIComponent(state.q) + "&page=" + state.page;
      const d = await api.get(q);
      if (seq !== listSeq) return; /* 只渲染最新一次列表请求 */
      d.items = d.items || [];
      state.pages = d.pages || 1;
      scopeEl.textContent = scopeText();
      countEl.textContent = "共 " + (d.total || 0) + " 条语法讲解" +
        (d.raw_total > d.total ? "（已合并 " + (d.raw_total - d.total) + " 条易错 / 例句补充）" : "");
      if (!d.items.length) {
        listEl.innerHTML = '<div class="empty" style="padding:46px 20px">' +
          '<div class="empty-ico">' + icon("grammar") + "</div>" +
          "<h4>没有匹配的语法点</h4>" +
          "<p>换一个学段、册次或关键词试试</p>" +
          '<p style="margin-top:12px"><button class="btn btn-sm btn-soft" id="gEmptyReset">重置筛选</button></p>' +
          "</div>";
        const reset = document.getElementById("gEmptyReset");
        if (reset) reset.addEventListener("click", resetAll);
        return;
      }
      listEl.innerHTML = d.items.map((it, i) => renderItem(it, (state.page - 1) * (d.per || d.items.length) + i)).join("");
      renderPager(d);
      const first = listEl.querySelector(".gram-head");
      if (first) toggleCard(first, true);
    } catch (e) {
      if (seq !== listSeq) return;
      listEl.innerHTML = '<div class="empty"><h4>加载失败</h4><p>' + esc(e.message) + "</p></div>";
    }
  }

  /* ---------- 交互 ---------- */
  function toggleCard(head, forceOpen) {
    const card = head.closest(".gram-card");
    const body = card.querySelector(".gram-body");
    const open = forceOpen === undefined ? body.hidden : forceOpen;
    body.hidden = !open;
    card.classList.toggle("open", open);
    head.setAttribute("aria-expanded", open ? "true" : "false");
  }

  listEl.addEventListener("click", (e) => {
    const head = e.target.closest(".gram-head");
    if (head) toggleCard(head);
  });
  listEl.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const head = e.target.closest(".gram-head");
    if (!head) return;
    e.preventDefault();
    toggleCard(head);
  });

  pagerEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-page]");
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page);
    loadList();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  stageSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-stage]");
    if (!btn) return;
    state.stage = btn.dataset.stage;
    state.bookId = "";
    state.unitId = "";
    state.page = 1;
    stageSeg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
    renderBookOptions();
    loadUnits("");
    loadList();
  });

  bookSel.addEventListener("change", () => {
    state.bookId = bookSel.value;
    state.unitId = ""; /* 先清单元再加载 */
    state.page = 1;
    loadUnits(state.bookId).then((applied) => { if (applied) loadList(); });
  });

  unitSel.addEventListener("change", () => {
    state.unitId = unitSel.value;
    state.page = 1;
    loadList();
  });

  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = searchInput.value.trim();
      state.page = 1;
      loadList();
    }, 320);
  });

  function resetAll() {
    state.stage = "";
    state.bookId = "";
    state.unitId = "";
    state.q = "";
    state.page = 1;
    searchInput.value = "";
    stageSeg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.stage === ""));
    renderBookOptions();
    loadUnits("");
    loadList();
  }

  document.getElementById("gReset").addEventListener("click", resetAll);

  document.addEventListener("DOMContentLoaded", async () => {
    await loadOverview();
    loadList();
  });
})();
