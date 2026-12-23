/* 音标训练：48 个国际音标表 + 听音素选音标 */
(function () {
  "use strict";
  const { api, toast, esc, escAttr, icon, speak } = window.ELS;

  const state = {
    groups: [],
    filter: "all",
    items: [],
    idx: 0,
    correct: 0,
    answered: false,
    startTs: 0,
    busy: false
  };

  const boardEl = document.getElementById("phBoard");
  const quizEl = document.getElementById("phQuiz");
  const segEl = document.getElementById("phSeg");
  const hintEl = document.getElementById("phScopeHint");

  const SCOPE_TEXT = { all: "全部音标", vowel: "元音（20 个）", consonant: "辅音（28 个）" };

  /* ---------- 音标单独发音 ----------
     卡片上有两个喇叭：上面的读「这一个音素」，下面的读「整个单词」。
     浏览器合成音发不出纯音素（/f/ 会被念成字母名 F），所以单音一律用真人录音：
     static/audio/ipa/<音标符号>.mp3，48 个音标各一个文件。录音取自
     Wikimedia Commons 开放许可的 IPA 单音素录音（多为 CC BY-SA 3.0），
     8 个双元音和 tr/dr 由单音录音 crossfade 拼接；逐个来源见同目录
     CREDITS.txt。mp3 是为了兼容 iOS Safari。 */
  const PH_BASE = "/static/audio/ipa/";
  const PH_FILE_ALIAS = { "ɡ": "g" }; /* 数据里是 U+0261，音频文件名用 ASCII 的 g */

  /* 复合音的读法说明，只用于按钮提示文案 */
  const PH_GLIDE = {
    "eɪ": "/e/ 滑向 /ɪ/", "aɪ": "/a/ 滑向 /ɪ/", "ɔɪ": "/ɔ/ 滑向 /ɪ/",
    "əʊ": "/ə/ 滑向 /ʊ/", "aʊ": "/a/ 滑向 /ʊ/",
    "ɪə": "/ɪ/ 滑向 /ə/", "eə": "/e/ 滑向 /ə/", "ʊə": "/ʊ/ 滑向 /ə/",
    "tr": "/t/ 连着 /r/", "dr": "/d/ 连着 /r/", "ts": "/t/ 连着 /s/", "dz": "/d/ 连着 /z/"
  };

  function phUrl(sym) {
    const f = PH_FILE_ALIAS[sym] || sym;
    return PH_BASE + encodeURIComponent(f) + ".mp3?v=2";
  }

  function demoTip(sym) {
    const g = PH_GLIDE[sym];
    if (g) return "听 /" + sym + "/ 本身：" + g + "，一口气滑过去";
    return "听 /" + sym + "/ 单独怎么发";
  }

  /* ---- 播放：优先 Web Audio，不支持时退回 <audio> ---- */
  let audioCtx = null;
  let audioBuf = {};
  let playingStop = null;

  function stopPhoneme() {
    if (playingStop) {
      try { playingStop(); } catch (e) { /* 忽略 */ }
      playingStop = null;
    }
    document.querySelectorAll(".ph-card.playing").forEach((el) => el.classList.remove("playing"));
  }

  function loadBuffer(ctx, url) {
    if (audioBuf[url]) return Promise.resolve(audioBuf[url]);
    return fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error("音频缺失：" + url);
        return r.arrayBuffer();
      })
      .then((buf) => new Promise((res, rej) => ctx.decodeAudioData(buf, res, rej)))
      .then((decoded) => { audioBuf[url] = decoded; return decoded; });
  }

  /* 退化方案：<audio> 直接播 */
  function playSeq(url, onEnd, onFail) {
    const a = new Audio(url);
    a.addEventListener("ended", () => { playingStop = null; if (onEnd) onEnd(); });
    a.addEventListener("error", () => { playingStop = null; if (onFail) onFail(); });
    playingStop = () => { try { a.pause(); } catch (e) { /* 忽略 */ } };
    const p = a.play();
    if (p && p.catch) p.catch(() => { if (onFail) onFail(); });
  }

  function playSymbol(sym, word, cardEl) {
    const url = phUrl(sym);
    const markOff = () => { if (cardEl) cardEl.classList.remove("playing"); };
    const fallback = () => {
      markOff();
      /* 录音取不到时退回读例词，至少有声音 */
      if (word) speak(word, { rate: 0.7 });
    };

    stopPhoneme();
    if (cardEl) cardEl.classList.add("playing");

    if (!window.AudioContext && !window.webkitAudioContext) { playSeq(url, markOff, fallback); return; }
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
    } catch (e) { playSeq(url, markOff, fallback); return; }

    const ctx = audioCtx;
    loadBuffer(ctx, url).then((buf) => {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      src.connect(gain);
      gain.connect(ctx.destination);
      const start = ctx.currentTime + 0.02;
      gain.gain.setValueAtTime(1, start);
      src.start(start);
      const timer = setTimeout(() => {
        playingStop = null;
        markOff();
      }, Math.max(0, (start + buf.duration - ctx.currentTime) * 1000) + 80);
      playingStop = () => { clearTimeout(timer); try { src.stop(); } catch (e) { /* 已结束 */ } };
    }).catch(() => playSeq(url, markOff, fallback));
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /* ---------- 加载音标表 ---------- */
  function renderBoard() {
    const groups = state.groups.filter((g) =>
      state.filter === "all" || (state.filter === "vowel" ? g.category === "元音" : g.category === "辅音"));
    if (!groups.length) {
      boardEl.innerHTML = '<div class="empty"><h4>暂无音标数据</h4><p>请先运行 scripts/seed_phonetics.py 初始化音标库</p></div>';
      return;
    }
    boardEl.innerHTML = groups.map((g) => {
      const cards = g.items.map((it) =>
        '<div class="ph-card">' +
          '<button class="ph-sym-btn" type="button" data-kind="sound" data-sym="' + escAttr(it.symbol) + '"' +
            ' data-word="' + escAttr(it.example_word) + '"' +
            ' title="' + escAttr(demoTip(it.symbol)) + '" aria-label="' + escAttr("试听音标 " + it.symbol + " 的单独发音") + '">' +
            '<span class="ph-sym">/' + esc(it.symbol) + "/</span>" + icon("speaker") +
          "</button>" +
          '<button class="ph-word-btn" type="button" data-kind="word" data-word="' + escAttr(it.example_word) + '"' +
            ' title="' + escAttr("听例词 " + it.example_word + " 的发音" + (it.tip ? " · " + it.tip : "")) + '">' +
            '<span class="ph-ex">' + esc(it.example_word) + icon("speaker") + "</span>" +
            '<span class="ph-ipa">/' + esc(it.example_ipa) + "/</span>" +
            '<span class="ph-cn">' + esc(it.example_cn) + "</span>" +
          "</button>" +
        "</div>").join("");
      return '<div class="ph-group">' +
        '<div class="ph-group-head">' +
          '<span class="chip ' + (g.category === "元音" ? "chip-brand" : "chip-info") + '">' + esc(g.category) + "</span>" +
          "<b>" + esc(g.sub_category) + "</b><small>" + g.items.length + " 个</small>" +
        "</div>" +
        '<div class="ph-grid">' + cards + "</div>" +
      "</div>";
    }).join("");
  }

  function updateStats(d) {
    setText("phTotal", d.total);
    setText("phVowel", d.vowels);
    setText("phCons", d.consonants);
    setText("phAcc", d.stats && d.stats.practice_count
      ? d.stats.accuracy + "%"
      : "暂无练习");
    const accCard = document.getElementById("phAcc");
    if (accCard) accCard.title = d.stats && d.stats.practice_count
      ? "已完成 " + d.stats.practice_count + " 轮听辨练习"
      : "完成一轮听辨训练后展示";
  }

  async function loadData(render) {
    try {
      const d = await api.get("/api/phonetics");
      state.groups = d.groups || [];
      updateStats(d);
      if (render !== false) renderBoard();
    } catch (e) {
      toast("音标数据加载失败：" + e.message, "err");
      if (render !== false) {
        boardEl.innerHTML = '<div class="empty"><h4>加载失败</h4><p>' + esc(e.message) + "</p></div>";
      }
    }
  }

  /* ---------- 训练设置 ---------- */
  function quizSetup() {
    quizEl.innerHTML =
      '<div class="ph-setup">' +
        '<div class="field"><label>每轮题数</label>' +
          '<select class="select" id="phCount">' +
            '<option value="10" selected>10 题</option>' +
            '<option value="15">15 题</option>' +
            '<option value="20">20 题</option>' +
          "</select></div>" +
        '<div class="field"><label>出题范围</label>' +
          '<div class="muted" id="phScopeHint">跟随左侧筛选：' + SCOPE_TEXT[state.filter] + "</div></div>" +
        '<button class="btn btn-primary" id="phStart">开始听辨训练</button>' +
        '<p class="ph-note">练习不需要麦克风：系统播放这一个音素（真人录音，不带例词），你只需要选出正确的音标符号。</p>' +
      "</div>";
    bindSetup();
  }

  function bindSetup() {
    const startBtn = document.getElementById("phStart");
    if (startBtn) startBtn.addEventListener("click", startQuiz);
    const countSel = document.getElementById("phCount");
    if (countSel) {
      countSel.addEventListener("change", () => { state.count = Number(countSel.value); });
      state.count = Number(countSel.value);
    }
    const hint = document.getElementById("phScopeHint");
    if (hint) hint.textContent = "跟随左侧筛选：" + SCOPE_TEXT[state.filter];
  }

  async function startQuiz() {
    if (state.busy) return;
    state.busy = true;
    const btn = document.getElementById("phStart");
    if (btn) { btn.disabled = true; btn.textContent = "正在出题…"; }
    try {
      const count = state.count || 10;
      const d = await api.get("/api/phonetics/quiz?count=" + count + "&group=" + state.filter);
      state.items = d.items || [];
      state.idx = 0;
      state.correct = 0;
      state.answered = false;
      if (!state.items.length) {
        toast("当前范围暂无可用题目，换个筛选再试", "err");
        quizSetup(); /* 恢复 setup 与开始按钮文案 */
        return;
      }
      state.startTs = Date.now();
      renderQuestion();
    } catch (e) {
      toast(e.message, "err");
      quizSetup();
    } finally {
      state.busy = false;
      const startBtn = document.getElementById("phStart");
      if (startBtn && startBtn.textContent === "正在出题…") {
        startBtn.disabled = false;
        startBtn.textContent = "开始听辨训练";
      }
    }
  }

  function renderQuestion() {
    const it = state.items[state.idx];
    const n = state.items.length;
    if (!it) { quizSetup(); return; }
    const pct = Math.round((state.idx / n) * 100);
    quizEl.innerHTML =
      '<div class="ph-quiz-top"><span>第 ' + (state.idx + 1) + " / " + n + " 题</span>" +
        '<span class="muted">已答对 ' + state.correct + " 题</span></div>" +
      '<div class="test-progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="ph-listen">' +
        '<div class="ph-listen-label">听发音，选出正确的音标</div>' +
        '<button class="btn btn-primary ph-play" id="phPlay">' + icon("speaker") + " 播放发音</button>" +
        '<div class="ph-play-tip">可以重复播放，再选出答案</div>' +
      "</div>" +
      '<div class="ph-options">' + (it.options || []).map((s) =>
        '<button class="ph-option" data-sym="' + escAttr(s) + '"><b>/' + esc(s) + "/</b></button>"
      ).join("") + "</div>" +
      '<div class="ph-feedback" id="phFeedback" hidden></div>';

    state.answered = false;
    /* 听辨考的是「这一个音素」，所以放的是 48 个真人录音里的那一段，
       不读例词（读例词会把音节信息带出来，题目就变成猜首音了）。 */
    playSymbol(it.answer);
    const play = document.getElementById("phPlay");
    if (play) play.addEventListener("click", () => playSymbol(it.answer));
    quizEl.querySelectorAll(".ph-option").forEach((btn) => {
      btn.addEventListener("click", () => answer(btn.dataset.sym));
    });
  }

  function answer(sym) {
    if (state.answered) return;
    const it = state.items[state.idx];
    if (!it) return;
    state.answered = true;
    const ok = sym === it.answer;
    if (ok) state.correct += 1;

    quizEl.querySelectorAll(".ph-option").forEach((btn) => {
      const s = btn.dataset.sym;
      btn.disabled = true;
      if (s === it.answer) btn.classList.add("ok");
      else if (s === sym) btn.classList.add("bad");
    });

    const fb = document.getElementById("phFeedback");
    const last = state.idx >= state.items.length - 1;
    fb.hidden = false;
    fb.className = "ph-feedback " + (ok ? "is-ok" : "is-bad");
    fb.innerHTML =
      '<div class="ph-fb-head">' + (ok ? "回答正确" : "正确答案：/" + esc(it.answer) + "/") + "</div>" +
      '<div class="ph-fb-word">' + esc(it.example_word) +
        '<span class="ipa">/' + esc(it.example_ipa) + "/</span>" +
        '<span class="muted">' + esc(it.example_cn) + "</span></div>" +
      '<div class="ph-fb-line">' + esc(it.category) + " · " + esc(it.sub_category) +
        (it.tip ? " · " + esc(it.tip) : "") + "</div>" +
      '<div class="actions-row" style="margin-top:12px">' +
        '<button class="btn btn-primary btn-sm" id="phNext">' +
          (last ? "查看本轮结果" : "下一题") + "</button>" +
        '<button class="btn btn-sm" id="phReplay">' + icon("speaker") + " 再听音素</button>" +
        '<button class="btn btn-sm" id="phWordPlay">' + icon("speaker") + " 听例词</button>" +
      "</div>";

    const next = document.getElementById("phNext");
    if (next) {
      next.focus();
      next.addEventListener("click", nextQuestion);
    }
    const replay = document.getElementById("phReplay");
    if (replay) replay.addEventListener("click", () => playSymbol(it.answer));
    const wordPlay = document.getElementById("phWordPlay");
    if (wordPlay) wordPlay.addEventListener("click", () => speak(it.example_word, { rate: 0.7 }));
  }

  function nextQuestion() {
    if (state.idx >= state.items.length - 1) {
      finishQuiz();
      return;
    }
    state.idx += 1;
    renderQuestion();
  }

  let recording = false;
  async function finishQuiz() {
    if (recording) return;
    recording = true;
    const total = state.items.length;
    const correct = state.correct;
    const duration = Math.max(1, Math.round((Date.now() - state.startTs) / 1000));
    const accuracy = total ? Math.round((correct * 100) / total) : 0;

    quizEl.innerHTML =
      '<div class="result-hero"><div class="empty-ico">' + icon("check") + "</div>" +
        "<h3>本轮听辨完成</h3><p>正确率 " + accuracy + "% · 用时 " + duration + " 秒</p></div>" +
      '<div class="summary-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));max-width:100%">' +
        "<div><b>" + total + "</b><span>题目数</span></div>" +
        '<div><b class="ok">' + correct + "</b><span>答对</span></div>" +
        '<div><b class="bad">' + (total - correct) + "</b><span>答错</span></div>" +
      "</div>" +
      '<div class="actions-row center">' +
        '<button class="btn btn-primary" id="phAgain">再练一轮</button>' +
        '<button class="btn" id="phToBoard">回到音标表</button>' +
      "</div>";

    const again = document.getElementById("phAgain");
    if (again) again.addEventListener("click", () => { quizSetup(); startQuiz(); });
    const back = document.getElementById("phToBoard");
    if (back) back.addEventListener("click", () => {
      quizSetup();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    try {
      await api.post("/api/phonetics/record", { total: total, correct: correct, duration_sec: duration });
      await loadData(false);
    } catch (e) {
      toast("练习记录保存失败：" + e.message, "err");
    } finally {
      recording = false;
    }
  }

  /* ---------- 事件 ---------- */
  if (segEl) {
    segEl.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-group]");
      if (!btn) return;
      state.filter = btn.dataset.group;
      segEl.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
      renderBoard();
      const hint = document.getElementById("phScopeHint");
      if (hint) hint.textContent = "跟随左侧筛选：" + SCOPE_TEXT[state.filter];
    });
  }

  boardEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-kind]");
    if (!btn) return;
    const card = btn.closest(".ph-card");
    if (btn.dataset.kind === "sound") {
      playSymbol(btn.dataset.sym, btn.dataset.word, card);
      return; /* 单音的 playing 状态由播放本身控制，不用定时器硬关 */
    }
    speak(btn.dataset.word);
    if (card) {
      card.classList.add("playing");
      setTimeout(() => card.classList.remove("playing"), 600);
    }
  });

  bindSetup();
  /* 服务端模板有缓存，文案在这里也落一份，改完不用重启就能看到正确提示 */
  let boardHint = document.getElementById("phBoardHint");
  if (!boardHint && boardEl) {
    const panel = boardEl.closest(".panel");
    boardHint = panel && panel.querySelector(".panel-head .sub");
  }
  if (boardHint) boardHint.textContent = "上面的大喇叭读这个音本身，下面的例词读整个单词";

  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!state.items.length || state.idx >= state.items.length) return;
    if (e.target.closest("input, textarea, select")) return;
    if (document.getElementById("wordDrawer").classList.contains("open") || document.querySelector(".confirm-mask")) return;
    const it = state.items[state.idx];
    if (!it) return;
    if (!state.answered) {
      const n = Number(e.key);
      const opts = quizEl.querySelectorAll(".ph-option");
      if (n >= 1 && n <= opts.length) {
        opts[n - 1].click();
      } else if (e.key === " ") {
        e.preventDefault();
        playSymbol(it.answer);
      }
    } else if (e.key === "Enter") {
      const nextBtn = document.getElementById("phNext");
      if (nextBtn) nextBtn.click();
    } else if (e.key === " ") {
      e.preventDefault();
      playSymbol(it.answer);
    }
  });

  document.addEventListener("DOMContentLoaded", () => loadData(true));
})();

