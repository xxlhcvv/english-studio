/* 导出打印：默写纸 / 背诵版 / CSV / Anki */
(function () {
  "use strict";
  const { api, toast, esc } = window.ELS;

  const bookSel = document.getElementById("expBook");
  const unitSel = document.getElementById("expUnit");
  const hint = document.getElementById("exportHint");

  function currentBookWords() {
    const opt = bookSel.options[bookSel.selectedIndex];
    return opt ? Number(opt.dataset.words || 0) : 0;
  }

  function params() {
    const p = new URLSearchParams();
    if (bookSel.value) p.set("book_id", bookSel.value);
    if (unitSel.value) p.set("unit_id", unitSel.value);
    return p;
  }

  function refreshLinks() {
    const p = params();
    const csv = new URLSearchParams(p);
    document.getElementById("csvLink").href = "/api/export/words.csv?" + csv.toString();
    document.getElementById("ankiLink").href = "/api/export/words.anki.txt?" + csv.toString();
    const words = unitSel.value
      ? Number(((unitSel.options[unitSel.selectedIndex] || {}).dataset || {}).words || 0)
      : currentBookWords();
    hint.textContent = words ? "当前范围约 " + words + " 个单词" : "";
  }

  async function loadBooks() {
    try {
      const d = await api.get("/api/library");
      let html = "";
      ["小学", "初中", "高中"].forEach((stage) => {
        if (!d.stages[stage]) return;
        html += '<optgroup label="' + esc(stage) + '">';
        d.stages[stage].forEach((b) => {
          html += '<option value="' + b.id + '" data-words="' + b.words + '">' +
            esc(b.book_name) + "（" + b.words + " 词）</option>";
        });
        html += "</optgroup>";
      });
      bookSel.innerHTML = html;
      await loadUnits();
      refreshLinks();
    } catch (e) {
      toast("教材列表加载失败：" + e.message, "err");
    }
  }

  async function loadUnits() {
    if (!bookSel.value) return;
    try {
      const d = await api.get("/api/books/" + bookSel.value + "/units");
      unitSel.innerHTML = '<option value="">整个册次</option>' +
        d.units.map((u) => '<option value="' + u.id + '" data-words="' + u.words + '">' +
          esc(u.title) + "（" + u.words + " 词）</option>").join("");
      refreshLinks();
    } catch (e) {
      toast("单元列表加载失败：" + e.message, "err");
    }
  }

  function version() {
    const checked = document.querySelector('input[name="expVersion"]:checked');
    return checked ? checked.value : "recite";
  }

  function buildPrintUrl() {
    const p = params();
    p.set("version", version());
    p.set("cols", document.getElementById("expCols").checked ? "2" : "1");
    p.set("answers", document.getElementById("expAnswers").checked ? "1" : "0");
    return "/export/print?" + p.toString();
  }

  document.getElementById("printBtn").addEventListener("click", () => {
    if (!bookSel.value) {
      toast("请先选择教材册次", "err");
      return;
    }
    window.open(buildPrintUrl(), "_blank");
  });

  bookSel.addEventListener("change", async () => {
    await loadUnits();
    refreshLinks();
  });
  unitSel.addEventListener("change", refreshLinks);

  document.querySelectorAll(".version-card").forEach((card) => {
    card.addEventListener("click", () => {
      document.querySelectorAll(".version-card").forEach((c) => c.classList.remove("on"));
      card.classList.add("on");
    });
  });

  loadBooks();
})();
