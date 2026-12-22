/* English Learning Studio —— AI 英语老师（本地智能辅导） */
(function () {
  "use strict";

  const { api, toast, esc, escAttr, icon } = window.ELS;

  /* ================= 学习建议 ================= */
  const advicePanel = document.getElementById("advicePanel");

  async function loadAdvice() {
    try {
      const data = await api.get("/api/ai/advice");
      const s = data.summary || {};
      const head =
        '<div class="panel-head">' +
          "<h3>学习建议</h3>" +
          '<span class="sub">根据本地学习记录实时生成</span>' +
          '<div class="right advice-sum">' +
            "<span>待复习 <b>" + (s.due || 0) + "</b></span>" +
            "<span>待巩固 <b>" + (s.wrong || 0) + "</b></span>" +
            "<span>今日新词 <b>" + (s.today_words || 0) + "/" + (s.new_target || 0) + "</b></span>" +
            (s.accuracy == null ? "" : "<span>正确率 <b>" + s.accuracy + "%</b></span>") +
          "</div>" +
        "</div>";
      const body = (data.items || []).map((it) =>
        '<a class="advice-card tone-' + esc(it.tone) + '" href="' + esc(it.href) + '">' +
          '<span class="advice-ico">' + icon(it.icon) + "</span>" +
          '<span class="advice-main"><b>' + esc(it.title) + "</b><small>" + esc(it.desc) + "</small></span>" +
          '<span class="advice-go">' + esc(it.label) + icon("right") + "</span>" +
        "</a>").join("");
      advicePanel.innerHTML = head + '<div class="panel-body"><div class="advice-grid">' + body + "</div></div>";
    } catch (e) {
      advicePanel.innerHTML = '<div class="panel-head"><h3>学习建议</h3></div>' +
        '<div class="panel-body"><div class="empty"><h4>建议加载失败</h4><p>' + esc(e.message) + "</p></div></div>";
    }
  }

  /* ================= 智能答疑 ================= */
  const modesEl = document.getElementById("askModes");
  const askForm = document.getElementById("askForm");
  const askText = document.getElementById("askText");
  const askSubmit = document.getElementById("askSubmit");
  const askHint = document.getElementById("askHint");
  const askResult = document.getElementById("askResult");

  const HINTS = {
    auto: "支持中文与英文，最多 200 字",
    word: "输入一个英文单词或短语，例如 harmful",
    grammar: "输入语法关键词，例如 一般现在时 / 比较级",
    translate: "中文查英文，或英文查中文",
    correct: "粘贴一句英文，只检查拼写与基础格式，不改写成复杂句式"
  };

  let mode = "auto";

  function setMode(next) {
    mode = next;
    Array.from(modesEl.querySelectorAll("button")).forEach((b) => {
      b.classList.toggle("on", b.dataset.mode === mode);
    });
    askHint.textContent = HINTS[mode] || HINTS.auto;
  }

  function wordBlock(w) {
    const meanings = (w.meanings || []).filter(Boolean);
    let html = '<div class="ai-word">';
    html += '<div class="ai-word-top">' +
      '<span class="w">' + esc(w.word) + "</span>" +
      (w.ipa ? '<span class="ipa">/' + esc(w.ipa) + "/</span>" : "") +
      '<button class="act-btn" type="button" data-speak="' + escAttr(w.word) + '" title="播放发音">' + icon("speaker") + "</button>" +
      '<span class="grow"></span>' +
      '<a class="btn btn-sm btn-soft" href="/words?q=' + encodeURIComponent(w.word) + '">在词库查看</a>' +
    "</div>";
    html += '<div class="ai-word-meta">' +
      (w.pos ? '<span class="chip chip-brand">' + esc(w.pos) + "</span>" : "") +
      '<span class="chip">' + esc(w.stage) + " · " + esc(w.book_name) + "</span>" +
      '<span class="chip">第 ' + esc(w.unit_no) + " 单元 " + esc(w.unit_title || "") + "</span>" +
    "</div>";
    if (meanings.length > 1) {
      html += "<ol class=\"ai-mean-list\">" + meanings.map((m) => "<li>" + esc(m) + "</li>").join("") + "</ol>";
    } else {
      html += '<div class="ai-mean">' + esc(meanings[0] || w.meaning || "—") + "</div>";
    }
    if (w.phrases && w.phrases.length) {
      html += '<div class="ai-sub"><h5>常见短语</h5>' +
        w.phrases.map((p) => '<div class="ai-phrase"><b>' + esc(p.en) + "</b><span>" + esc(p.cn || "") + "</span></div>").join("") +
      "</div>";
    }
    if (w.similar && w.similar.length) {
      html += '<div class="ai-sub"><h5>近形词</h5><div class="ai-chips">' +
        w.similar.map((s) => '<button class="chip chip-muted" type="button" data-similar="' + escAttr(s) + '">' + esc(s) + "</button>").join("") +
      "</div></div>";
    }
    html += "</div>";
    return html;
  }

  function phraseBlock(list) {
    return '<div class="ai-phrases">' + list.map((p) =>
      '<div class="ai-phrase"><b>' + esc(p.en) + "</b><span>" + esc(p.cn || "") + "</span>" +
      (p.book_name ? '<small class="muted">' + esc(p.stage) + " · " + esc(p.book_name) + "</small>" : "") +
      "</div>").join("") + "</div>";
  }

  function grammarBlock(g) {
    let html = '<div class="ai-grammar">';
    html += '<div class="gram-head"><b>' + esc(g.title) + "</b>" +
      '<span class="chip">' + esc(g.stage) + " · " + esc(g.book_name) + "</span></div>";
    if (g.desc) html += "<p>" + esc(g.desc) + "</p>";
    if (g.formula) html += '<div class="ai-formula">' + esc(g.formula) + "</div>";
    if (g.examples && g.examples.length) {
      html += '<ul class="ai-examples">' + g.examples.slice(0, 4).map((e) =>
        "<li><b>" + esc(e.en) + "</b>" + (e.cn ? "<span>" + esc(e.cn) + "</span>" : "") + "</li>").join("") + "</ul>";
    }
    if (g.tips && g.tips.length) {
      html += '<div class="ai-tips">' + g.tips.slice(0, 2).map((t) =>
        "<div>" + icon("bulb") + "<span>" + esc(t) + "</span></div>").join("") + "</div>";
    }
    html += "</div>";
    return html;
  }

  function correctBlock(r) {
    let html = '<div class="ai-correct">';
    html += '<div class="ai-line"><span class="lbl">原句</span><div class="orig">' + esc(r.original) + "</div></div>";
    html += '<div class="ai-line"><span class="lbl">修改后</span><div class="fixed">' + esc(r.corrected) +
      '<button class="act-btn" type="button" data-speak="' + escAttr(r.corrected) + '" title="播放发音">' + icon("speaker") + "</button></div></div>";
    if (r.suggestions && r.suggestions.length) {
      html += '<ul class="ai-sugg">' + r.suggestions.map((s) =>
        "<li><span class=\"from\">" + esc(s.from) + '</span>' + icon("right") +
        '<span class="to">' + esc(s.to) + "</span><small>" + esc(s.reason) + "</small></li>").join("") + "</ul>";
    }
    if (r.spelling && r.spelling.length) {
      html += '<div class="ai-spell"><h5>疑似拼写（仅提示，原句未改动）</h5><ul class="ai-sugg">' +
        r.spelling.map((s) =>
          '<li><span class="from">' + esc(s.word) + "</span>" + icon("right") +
          '<span class="to">' + esc(s.suggest) + "</span><small>" + esc(s.reason) + "</small></li>").join("") +
        "</ul></div>";
    }
    if (!(r.suggestions && r.suggestions.length) && !(r.spelling && r.spelling.length)) {
      html += '<div class="ai-ok">' + icon("check") + "<span>" + esc(r.intro) + "</span></div>";
    }
    if (r.note) html += '<p class="ai-note">' + esc(r.note) + "</p>";
    html += "</div>";
    return html;
  }

  function renderResult(data) {
    let html = "";
    if (data.title) {
      html += '<div class="ai-result-title"><b>' + esc(data.title) + '</b><span class="chip chip-muted">本地规则</span></div>';
    }
    if (data.intro) html += '<p class="ai-intro">' + esc(data.intro).replace(/\n/g, "<br>") + "</p>";

    if (data.mode === "correct") {
      html += correctBlock(data);
    } else {
      if (data.words && data.words.length) html += data.words.map(wordBlock).join("");
      if (data.phrases && data.phrases.length) html += phraseBlock(data.phrases);
      if (data.items && data.items.length) html += data.items.map(grammarBlock).join("");
      if (data.similar && data.similar.length && !(data.words || []).length) {
        html += '<div class="ai-sub"><h5>近形词</h5><div class="ai-chips">' +
          data.similar.map((s) => '<button class="chip chip-muted" type="button" data-similar="' + escAttr(s) + '">' + esc(s) + "</button>").join("") +
        "</div></div>";
      }
    }
    if (!html) {
      html = '<div class="empty"><h4>没有找到内容</h4><p>换一个关键词再试试。</p></div>';
    }
    askResult.innerHTML = html;
  }

  let askBusy = false;
  async function ask(text, forcedMode) {
    if (askBusy) return;
    const value = (text == null ? askText.value : text).trim();
    if (!value) {
      toast("请输入要查询的内容", "err");
      askText.focus();
      return;
    }
    askBusy = true;
    askSubmit.disabled = true;
    askSubmit.setAttribute("aria-busy", "true");
    askResult.innerHTML = '<div class="skeleton" style="height:24px;width:40%;margin-bottom:12px"></div>' +
      '<div class="skeleton" style="height:14px;width:85%;margin-bottom:8px"></div>' +
      '<div class="skeleton" style="height:14px;width:70%"></div>';
    try {
      const data = await api.post("/api/ai/ask", { text: value, mode: forcedMode || mode });
      renderResult(data);
    } catch (e) {
      askResult.innerHTML = '<div class="empty"><h4>提问失败</h4><p>' + esc(e.message) + "</p></div>";
    } finally {
      askBusy = false;
      askSubmit.disabled = false;
      askSubmit.removeAttribute("aria-busy");
    }
  }

  modesEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    setMode(btn.dataset.mode);
  });

  askForm.addEventListener("submit", (e) => {
    e.preventDefault();
    ask();
  });

  askText.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      ask();
    }
  });

  askResult.addEventListener("click", (e) => {
    const sim = e.target.closest("[data-similar]");
    if (!sim) return;
    askText.value = sim.dataset.similar;
    ask(sim.dataset.similar, "word");
  });

  /* ================= 情景对话 ================= */
  const scenesEl = document.getElementById("dlgScenes");
  const stageEl = document.getElementById("dlgStage");
  const dlgSub = document.getElementById("dlgSub");

  let scenes = [];
  let current = null;
  let turnIndex = 0;
  let correctCount = 0;
  let turnWrong = false;
  let busy = false;
  let nextTimer = null;
  let dialogueSeq = 0;
  let finishing = false;

  function clearNextTimer() {
    if (nextTimer) {
      clearTimeout(nextTimer);
      nextTimer = null;
    }
  }

  async function loadScenes() {
    try {
      const data = await api.get("/api/ai/dialogues");
      scenes = data.items || [];
      renderScenes();
    } catch (e) {
      scenesEl.innerHTML = '<div class="empty"><p>' + esc(e.message) + "</p></div>";
    }
  }

  function renderScenes() {
    scenesEl.innerHTML = scenes.map((s) =>
      '<button class="dlg-scene' + (current && current.id === s.id ? " on" : "") + '" type="button" data-id="' + escAttr(s.id) + '">' +
        '<span class="dlg-scene-ico">' + icon(s.icon) + "</span>" +
        '<span class="dlg-scene-main"><b>' + esc(s.title) + "</b><small>" + esc(s.level) + " · " + s.turns + " 轮</small></span>" +
      "</button>").join("");
  }

  async function startDialogue(id) {
    const seq = ++dialogueSeq;
    try {
      const data = await api.get("/api/ai/dialogues/" + encodeURIComponent(id));
      if (seq !== dialogueSeq) return; /* 已切到别的场景，旧响应不覆盖 */
      clearNextTimer();
      if (!(data.turns || []).length) {
        current = null;
        busy = false;
        renderScenes();
        dlgSub.textContent = "选择场景开始练习";
        stageEl.innerHTML = '<div class="empty">' +
          '<div class="empty-ico">' + icon("chat") + "</div>" +
          "<h4>该场景暂无对话内容</h4><p>换一个场景试试。</p></div>";
        toast("该场景暂无对话内容", "err");
        return;
      }
      current = data;
      turnIndex = 0;
      correctCount = 0;
      turnWrong = false;
      busy = false;
      finishing = false;
      dlgSub.textContent = data.title + " · " + data.level;
      renderScenes();
      renderTurn();
    } catch (e) {
      if (seq !== dialogueSeq) return;
      toast(e.message, "err");
    }
  }

  function renderTurn() {
    const t = current && (current.turns || [])[turnIndex];
    if (!t) {
      stageEl.innerHTML = '<div class="empty"><h4>该场景暂无对话内容</h4><p>换一个场景试试。</p></div>';
      return;
    }
    stageEl.innerHTML =
      '<div class="dlg-progress"><span>' + esc(current.title) + "</span><b>" +
        (turnIndex + 1) + " / " + current.turns.length + "</b></div>" +
      '<div class="dlg-npc"><div class="dlg-avatar">A</div><div class="dlg-bubble">' +
        "<p>" + esc(t.npc) + "</p><small>" + esc(t.cn) + "</small>" +
        '<button class="act-btn dlg-say" type="button" data-speak="' + escAttr(t.npc) + '" title="播放这句英文">' + icon("speaker") + "</button>" +
      "</div></div>" +
      '<div class="dlg-options" id="dlgOptions">' +
        (t.options || []).map((o, i) =>
          '<button class="dlg-opt" type="button" data-i="' + i + '">' +
            '<span class="dlg-opt-text">' + esc(o.text) + "</span><small>" + esc(o.cn) + "</small>" +
          "</button>").join("") +
      "</div>" +
      '<div class="dlg-feedback" id="dlgFeedback" hidden></div>';
  }

  function nextTurn() {
    nextTimer = null;
    if (!current) return;
    turnIndex += 1;
    turnWrong = false;
    busy = false;
    if (turnIndex >= (current.turns || []).length) {
      finishDialogue();
      return;
    }
    renderTurn();
  }

  async function finishDialogue() {
    if (!current || finishing) return;
    finishing = true;
    const scene = current;
    const seq = dialogueSeq;
    const total = (scene.turns || []).length;
    dlgSub.textContent = scene.title + " · 已完成";
    let saved = "";
    try {
      await api.post("/api/ai/dialogue/record", {
        dialogue_id: scene.id, correct: correctCount, total: total
      });
      saved = '<p class="dlg-saved">' + icon("check") + " 本次结果已记入学习统计（题型：情景对话）。</p>";
    } catch (e) {
      saved = '<p class="dlg-saved muted">成绩保存失败：' + esc(e.message) + "</p>";
    }
    if (current !== scene || seq !== dialogueSeq) return; /* 已切场景，旧结算不覆盖 */
    stageEl.innerHTML =
      '<div class="dlg-done">' +
        '<div class="dlg-done-ico">' + icon("check") + "</div>" +
        "<h4>" + esc(scene.title) + " 完成</h4>" +
        "<p>一次答对 <b>" + correctCount + "</b> / " + total + " 轮</p>" + saved +
        '<div class="actions-row center">' +
          '<button class="btn btn-primary" type="button" id="dlgAgain">再练一次</button>' +
          '<button class="btn" type="button" id="dlgSwitch">换个场景</button>' +
        "</div>" +
      "</div>";
    document.getElementById("dlgAgain").addEventListener("click", () => {
      clearNextTimer();
      finishing = false;
      busy = false;
      turnIndex = 0;
      correctCount = 0;
      turnWrong = false;
      dlgSub.textContent = current.title + " · " + current.level;
      renderTurn();
    });
    document.getElementById("dlgSwitch").addEventListener("click", () => {
      clearNextTimer();
      dialogueSeq += 1;
      finishing = false;
      busy = false;
      current = null;
      renderScenes();
      dlgSub.textContent = "选择场景开始练习";
      stageEl.innerHTML = '<div class="empty">' +
        '<div class="empty-ico">' + icon("chat") + "</div>" +
        "<h4>选一个场景</h4><p>每段对话 6 轮，选对才能继续；选错会给出原因，可以再试一次。</p></div>";
    });
  }

  scenesEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-id]");
    if (!btn) return;
    startDialogue(btn.dataset.id);
  });

  stageEl.addEventListener("click", (e) => {
    const opt = e.target.closest(".dlg-opt");
    if (!opt || busy || !current) return;
    const t = (current.turns || [])[turnIndex];
    if (!t) return;
    const choice = (t.options || [])[Number(opt.dataset.i)];
    const fb = document.getElementById("dlgFeedback");
    if (!choice) return;

    if (choice.ok) {
      busy = true;
      opt.classList.add("ok");
      Array.from(stageEl.querySelectorAll(".dlg-opt")).forEach((b) => { b.disabled = true; });
      if (!turnWrong) correctCount += 1;
      if (fb) {
        fb.hidden = false;
        fb.className = "dlg-feedback ok";
        fb.innerHTML = icon("check") + "<span>回答正确</span>";
      }
      const sceneAtAnswer = current;
      const idxAtAnswer = turnIndex;
      clearNextTimer();
      nextTimer = setTimeout(() => {
        if (current === sceneAtAnswer && turnIndex === idxAtAnswer) nextTurn();
      }, 900);
    } else {
      turnWrong = true;
      opt.classList.add("bad");
      opt.disabled = true;
      if (fb) {
        fb.hidden = false;
        fb.className = "dlg-feedback bad";
        fb.innerHTML = icon("close") + "<span>" + esc(choice.why || "这句话不太合适，再试一次。") + "</span>";
      }
    }
  });

  /* ================= 初始化 ================= */
  loadAdvice();
  loadScenes();
})();
