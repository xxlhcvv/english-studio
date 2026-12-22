/* 动态背景：轻量雪花粒子（Canvas） */
(function () {
  "use strict";

  const canvas = document.getElementById("snowCanvas");
  if (!canvas || !canvas.getContext) return;

  let ctx = null;
  try { ctx = canvas.getContext("2d"); } catch (e) { ctx = null; }
  if (!ctx) return;
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let W = 0, H = 0, DPR = 1;
  let flakes = [];
  let raf = null;
  let last = 0;

  function build() {
    const count = Math.round(Math.min(110, Math.max(26, (W * H) / 22000)));
    flakes = [];
    for (let i = 0; i < count; i++) {
      flakes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 2.1 + 0.9,
        vy: Math.random() * 0.34 + 0.12,
        vx: Math.random() * 0.18 - 0.09,
        a: Math.random() * 0.42 + 0.24,
        sway: Math.random() * Math.PI * 2,
        swaySpeed: Math.random() * 0.003 + 0.0012
      });
    }
  }

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    build();
  }

  function draw(dt) {
    ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.sway += f.swaySpeed * dt;
      f.y += f.vy * dt * 0.055;
      f.x += (f.vx + Math.sin(f.sway) * 0.22) * dt * 0.055;

      if (f.y > H + 8) { f.y = -8; f.x = Math.random() * W; }
      if (f.x > W + 8) f.x = -8;
      if (f.x < -8) f.x = W + 8;

      ctx.beginPath();
      ctx.fillStyle = "rgba(255,255,255," + f.a.toFixed(2) + ")";
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function loop(ts) {
    if (!last) last = ts;
    const dt = Math.min(50, ts - last);
    last = ts;
    draw(dt);
    raf = requestAnimationFrame(loop);
  }

  /* 切回标签页 / 手动 start 时都要尊重「减少动效」：系统偏好、html.no-motion、
     或本地设置 els_settings.reduce_motion 任一开启都不启动 */
  function motionReduced() {
    if (reduced) return true;
    if (document.documentElement.classList.contains("no-motion")) return true;
    try {
      const saved = JSON.parse(localStorage.getItem("els_settings") || "null");
      if (saved && Number(saved.reduce_motion)) return true;
    } catch (e) { /* 本地设置损坏时忽略 */ }
    return false;
  }

  function start() {
    if (motionReduced() || raf) return;
    last = 0;
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = null;
    }
    ctx.clearRect(0, 0, W, H);
  }

  let timer = null;
  window.addEventListener("resize", function () {
    clearTimeout(timer);
    timer = setTimeout(resize, 180);
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop();
    else if (!motionReduced()) start();
  });

  resize();
  if (reduced) draw(0);
  else start();

  /* 供系统设置里的「减少动态效果」开关调用 */
  window.ELSBackground = {
    stop: stop,
    start: start,
    redraw: function () { draw(0); }
  };
})();
