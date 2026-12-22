/* English Learning Studio —— 系统设置 */
(function () {
  "use strict";

  const { api, toast, esc, confirm, withBusy } = window.ELS;
  const $ = (id) => document.getElementById(id);

  const OVERVIEW = [
    ["total_words", "词库总量"],
    ["studied", "已学单词"],
    ["mastered", "已掌握"],
    ["due", "待复习"],
    ["wrong_active", "待巩固错题"],
    ["favorites", "收藏单词"],
    ["review_records", "复习记录"],
    ["test_records", "测试记录"]
  ];

  function fmtSize(bytes) {
    if (!bytes) return "0 KB";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1024 / 1024).toFixed(2) + " MB";
  }

  function renderOverview(ov) {
    if (!ov) return;
    $("dataOverview").innerHTML = OVERVIEW.map((pair) =>
      '<div class="data-cell"><span>' + pair[1] + "</span><b>" + (ov[pair[0]] || 0) + "</b></div>"
    ).join("") +
      '<div class="data-cell"><span>数据库大小</span><b>' + fmtSize(ov.db_size) + "</b></div>";
  }

  function fill(data) {
    data = data || {};
    if (data.tts_rate != null) {
      $("ttsRate").value = data.tts_rate;
      $("rateVal").textContent = Number(data.tts_rate).toFixed(2);
    }
    if (data.tts_accent != null) $("ttsAccent").value = data.tts_accent;
    if (data.reminder_enabled != null) $("reminderSwitch").checked = !!Number(data.reminder_enabled);
    if (data.reduce_motion != null) $("motionSwitch").checked = !!Number(data.reduce_motion);
    renderOverview(data.overview);
    $("setUpdated").textContent = data.updated_at ? "上次保存：" + data.updated_at : "尚未保存过设置";
  }

  async function load() {
    try {
      fill(await api.get("/api/settings"));
    } catch (e) {
      toast(e.message, "err");
    }
    try {
      const g = await api.get("/api/goals");
      $("newTarget").value = g.new_target;
      $("reviewTarget").value = g.review_target;
    } catch (e) {
      /* 目标加载失败时保留占位，不影响其他设置 */
    }
    loadBackups();
  }

  async function loadBackups() {
    try {
      const d = await api.get("/api/backup/list");
      $("backupHint").textContent = "保留最近 " + d.keep + " 份 · 目录 " + d.folder;
      if (!(d.items || []).length) {
        $("backupList").innerHTML = '<p class="muted" style="font-size:12.5px">云端版无自动备份文件，请点上方「下载数据备份」手动保存 SQL 备份。</p>';
        return;
      }
      $("backupList").innerHTML = d.items.map((b) =>
        '<div class="backup-row">' +
          '<span class="bk-kind">' + esc(b.kind) + "</span>" +
          '<span class="bk-name">' + esc(b.name) + "</span>" +
          '<span class="bk-time">' + esc(b.mtime) + "</span>" +
          '<span class="bk-size">' + fmtSize(b.size) + "</span>" +
        "</div>").join("");
    } catch (e) {
      $("backupHint").textContent = "备份列表加载失败";
    }
  }

  let restoreBusy = false;
  async function restoreBackup() {
    if (restoreBusy) return;
    const input = $("restoreFile");
    const file = input.files && input.files[0];
    if (!file) {
      toast("请先选择 .sql 备份文件", "err");
      return;
    }
    restoreBusy = true;
    const btn = $("restoreBtn");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    let keepBusy = false;
    try {
      const ok = await confirm("恢复会覆盖当前全部学习记录（词库、进度、错题）。云端版无法自动留快照，建议先下载一份当前备份再恢复。确定继续吗？",
        { title: "从备份恢复", okText: "恢复", danger: true });
      if (!ok) return;
      btn.textContent = "正在校验并恢复…";
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/backup/restore", { method: "POST", body: fd, headers: { Accept: "application/json" } });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const err = data && data.error;
        throw new Error(typeof err === "string" && err ? err : "恢复失败（HTTP " + res.status + "）");
      }
      toast("恢复成功：共 " + (data && data.words) + " 个单词，页面即将刷新");
      setTimeout(() => window.location.reload(), 1400);
      keepBusy = true; /* 成功后保持禁用，等页面刷新 */
    } catch (e) {
      toast(e.message, "err");
    } finally {
      if (!keepBusy) {
        restoreBusy = false;
        btn.disabled = false;
        btn.removeAttribute("aria-busy");
        btn.textContent = "恢复此备份";
      }
    }
  }

  async function saveGoals() {
    const nt = Number($("newTarget").value);
    const rt = Number($("reviewTarget").value);
    if (!Number.isFinite(nt) || nt < 1 || nt > 200) {
      toast("每日新词需在 1 – 200 之间", "err");
      return;
    }
    if (!Number.isFinite(rt) || rt < 0 || rt > 300) {
      toast("每日复习需在 0 – 300 之间", "err");
      return;
    }
    await withBusy($("saveGoals"), async () => {
      try {
        const g = await api.post("/api/goals", { new_target: nt, review_target: rt });
        if (g.new_target != null) $("newTarget").value = g.new_target;
        if (g.review_target != null) $("reviewTarget").value = g.review_target;
        toast("每日目标已更新");
      } catch (e) {
        toast(e.message, "err");
      }
    });
  }

  async function saveTts() {
    const rate = Number($("ttsRate").value);
    const accent = $("ttsAccent").value;
    await withBusy($("saveTts"), async () => {
      try {
        const data = await api.post("/api/settings", { tts_rate: rate, tts_accent: accent });
        fill(data);
        window.ELS.applySettings({ tts_rate: data.tts_rate, tts_accent: data.tts_accent });
        toast("发音设置已保存");
      } catch (e) {
        toast(e.message, "err");
      }
    });
  }

  async function saveFlag(key, on, el) {
    if (el) {
      el.disabled = true;
      el.setAttribute("aria-busy", "true");
    }
    try {
      const payload = {};
      payload[key] = on ? 1 : 0;
      const data = await api.post("/api/settings", payload);
      fill(data);
      window.ELS.applySettings(payload);
      if (key === "reminder_enabled") toast(on ? "已开启学习提醒" : "已关闭学习提醒");
      else toast(on ? "已开启减少动效" : "已关闭减少动效");
    } catch (e) {
      if (el) el.checked = !on; /* 保存失败回滚开关状态 */
      toast(e.message, "err");
    } finally {
      if (el) {
        el.disabled = false;
        el.removeAttribute("aria-busy");
      }
    }
  }

  function testSpeak() {
    if (!("speechSynthesis" in window)) {
      toast("当前浏览器不支持语音播放，请使用 Chrome / Edge", "err");
      return;
    }
    /* 统一走 ELS.speak：由它挑高质量的同口音语音，并处理「语音列表还没加载」的情况。
       accent 用下拉框当前值，rate 用滑块当前值，方便试听后再保存。 */
    window.ELS.speak("Hello! Welcome to English Learning Studio.", {
      lang: $("ttsAccent").value,
      rate: Number($("ttsRate").value) || 0.88
    });
  }

  $("ttsRate").addEventListener("input", () => {
    $("rateVal").textContent = Number($("ttsRate").value).toFixed(2);
  });
  $("saveGoals").addEventListener("click", saveGoals);
  $("saveTts").addEventListener("click", saveTts);
  $("testSpeak").addEventListener("click", testSpeak);
  $("reminderSwitch").addEventListener("change", () => {
    saveFlag("reminder_enabled", $("reminderSwitch").checked, $("reminderSwitch"));
  });
  $("motionSwitch").addEventListener("change", () => {
    saveFlag("reduce_motion", $("motionSwitch").checked, $("motionSwitch"));
  });
  $("refreshData").addEventListener("click", async () => {
    await withBusy($("refreshData"), async () => {
      try {
        const data = await api.get("/api/settings");
        renderOverview(data.overview);
        loadBackups();
        toast("概览已刷新");
      } catch (e) {
        toast(e.message, "err");
      }
    });
  });
  $("restoreBtn").addEventListener("click", restoreBackup);

  load();
})();
