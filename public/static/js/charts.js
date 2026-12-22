/* 轻量 SVG 图表（离线可用，无需外部 CDN） */
(function () {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";

  /* 数值清洗：NaN / Infinity / 负数 / 非数字一律按 0 处理 */
  function cleanValue(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function cleanValues(values) {
    return (values || []).map(cleanValue);
  }

  function niceMax(v) {
    if (!Number.isFinite(v) || v <= 0) return 4;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
    return step * p;
  }

  function el(tag, attrs) {
    const node = document.createElementNS(SVG, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    return node;
  }

  function setup(container, W, H) {
    container.innerHTML = "";
    const svg = el("svg", { viewBox: "0 0 " + W + " " + H, role: "img" });
    svg.style.width = "100%";
    svg.style.height = "auto";
    container.appendChild(svg);
    return svg;
  }

  function emptyText(svg, W, H, text) {
    const t = el("text", {
      x: W / 2, y: H / 2,
      "text-anchor": "middle",
      fill: "#b09a86",
      "font-size": "13"
    });
    t.textContent = text;
    svg.appendChild(t);
  }

  /* 抽稀横轴标签：等间隔取样，末位始终保留，且避免与末位挤在一起 */
  function labelIndices(n, maxLabels) {
    const set = new Set();
    if (n <= 0) return set;
    if (n <= maxLabels) {
      for (let i = 0; i < n; i++) set.add(i);
      return set;
    }
    const step = Math.ceil(n / maxLabels);
    for (let i = 0; i < n; i += step) set.add(i);
    const last = n - 1;
    if (!set.has(last)) {
      const prev = Math.max.apply(null, Array.from(set));
      if (last - prev < step * 0.7) set.delete(prev);
      set.add(last);
    }
    return set;
  }

  /* ---------- 柱状图 ---------- */
  function bar(container, opts) {
    if (!container) return;
    opts = opts || {};
    const values = cleanValues(opts.values);
    const labels = opts.labels || [];
    /* 窄屏用更小的画布，避免文字被等比缩到过小、标签挤在一起 */
    const narrow = (container.clientWidth || 640) < 460;
    const W = narrow ? 380 : 640, H = opts.height || 220;
    const padL = 36, padR = 14, padT = 14, padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const svg = setup(container, W, H);

    const max = niceMax(Math.max.apply(null, values.concat([0])));
    const ticks = 4;

    for (let i = 0; i <= ticks; i++) {
      const y = padT + plotH - (plotH * i) / ticks;
      svg.appendChild(el("line", {
        x1: padL, x2: W - padR, y1: y, y2: y,
        stroke: i === 0 ? "#e9d6c4" : "#f3e7da", "stroke-width": 1
      }));
      const t = el("text", {
        x: padL - 8, y: y + 4, "text-anchor": "end",
        fill: "#b09a86", "font-size": "11"
      });
      t.textContent = String(Math.round((max * i) / ticks));
      svg.appendChild(t);
    }

    const n = values.length || 1;
    const slot = plotW / n;
    const bw = Math.max(4, Math.min(34, slot * 0.56));
    const labelSet = labelIndices(n, narrow ? 5 : 8);

    values.forEach((v, i) => {
      const h = max > 0 ? (v / max) * plotH : 0;
      const x = padL + slot * i + (slot - bw) / 2;
      const y = padT + plotH - h;
      if (h > 0) {
        const rect = el("rect", {
          x: x, y: y, width: bw, height: h,
          rx: Math.min(4, bw / 2), fill: opts.color || "#f99746"
        });
        const title = el("title", {});
        title.textContent = (labels[i] || "") + "：" + v;
        rect.appendChild(title);
        svg.appendChild(rect);
      }
      if (labelSet.has(i)) {
        const t = el("text", {
          x: x + bw / 2, y: H - 8, "text-anchor": "middle",
          fill: "#b09a86", "font-size": "11"
        });
        t.textContent = labels[i] || "";
        svg.appendChild(t);
      }
    });

    if (!values.some((v) => v > 0)) emptyText(svg, W, H, opts.empty || "暂无学习记录");
  }

  /* ---------- 折线图 ---------- */
  function line(container, opts) {
    if (!container) return;
    opts = opts || {};
    const values = cleanValues(opts.values);
    const labels = opts.labels || [];
    const narrow = (container.clientWidth || 640) < 460;
    const W = narrow ? 380 : 640, H = opts.height || 220;
    const padL = 36, padR = 14, padT = 14, padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const svg = setup(container, W, H);

    const max = niceMax(Math.max.apply(null, values.concat([0])));
    const ticks = 4;

    for (let i = 0; i <= ticks; i++) {
      const y = padT + plotH - (plotH * i) / ticks;
      svg.appendChild(el("line", {
        x1: padL, x2: W - padR, y1: y, y2: y,
        stroke: i === 0 ? "#e9d6c4" : "#f3e7da", "stroke-width": 1
      }));
      const t = el("text", {
        x: padL - 8, y: y + 4, "text-anchor": "end",
        fill: "#b09a86", "font-size": "11"
      });
      t.textContent = String(Math.round((max * i) / ticks));
      svg.appendChild(t);
    }

    const n = values.length || 1;
    const gap = n > 1 ? plotW / (n - 1) : 0;
    const pts = values.map((v, i) => ({
      x: padL + gap * i,
      y: padT + plotH - (max > 0 ? (v / max) * plotH : 0),
      v: v
    }));

    const color = opts.color || "#f99746";
    const gid = "grad" + Math.random().toString(36).slice(2, 8);
    const defs = el("defs", {});
    const grad = el("linearGradient", { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 });
    grad.appendChild(el("stop", { offset: "0%", "stop-color": color, "stop-opacity": ".26" }));
    grad.appendChild(el("stop", { offset: "100%", "stop-color": color, "stop-opacity": "0" }));
    defs.appendChild(grad);
    svg.appendChild(defs);

    if (pts.length) {
      const d = pts.map((p, i) => (i ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1)).join(" ");
      const area = d + " L" + pts[pts.length - 1].x.toFixed(1) + " " + (padT + plotH) +
        " L" + pts[0].x.toFixed(1) + " " + (padT + plotH) + " Z";
      svg.appendChild(el("path", { d: area, fill: "url(#" + gid + ")" }));
      svg.appendChild(el("path", {
        d: d, fill: "none", stroke: color, "stroke-width": 2.2,
        "stroke-linejoin": "round", "stroke-linecap": "round"
      }));

      const labelSet = labelIndices(n, narrow ? 5 : 8);
      pts.forEach((p, i) => {
        const showDot = values.length <= 10 || i === pts.length - 1 || i % 5 === 0;
        if (showDot) {
          const c = el("circle", { cx: p.x, cy: p.y, r: 3.2, fill: "#fff", stroke: color, "stroke-width": 2 });
          const title = el("title", {});
          title.textContent = (labels[i] || "") + "：" + p.v;
          c.appendChild(title);
          svg.appendChild(c);
        }
        if (labelSet.has(i)) {
          const t = el("text", {
            x: p.x, y: H - 8, "text-anchor": "middle",
            fill: "#b09a86", "font-size": "11"
          });
          t.textContent = labels[i] || "";
          svg.appendChild(t);
        }
      });
    }

    if (!values.some((v) => v > 0)) emptyText(svg, W, H, opts.empty || "暂无学习记录");
  }

  /* ---------- 环形图 ---------- */
  function donut(container, items, opts) {
    if (!container) return;
    opts = opts || {};
    items = (items || []).map((it) => ({
      label: it && it.label != null ? it.label : "",
      value: cleanValue(it && it.value),
      color: (it && it.color) || "#eadfd3"
    }));
    const W = 300, H = opts.height || 220;
    const svg = setup(container, W, H);
    const total = items.reduce((s, it) => s + it.value, 0);
    const cx = 110, cy = H / 2, r = 62, sw = 20;

    svg.appendChild(el("circle", {
      cx: cx, cy: cy, r: r, fill: "none",
      stroke: "#f3e7da", "stroke-width": sw
    }));

    if (total > 0) {
      const C = 2 * Math.PI * r;
      let offset = 0;
      items.forEach((it) => {
        if (!it.value) return;
        const len = (it.value / total) * C;
        const dash = Math.max(0, len - 2.5); /* 小切片不让 dasharray 为负 */
        const c = el("circle", {
          cx: cx, cy: cy, r: r, fill: "none",
          stroke: it.color, "stroke-width": sw,
          "stroke-dasharray": dash + " " + Math.max(0, C - dash),
          "stroke-dashoffset": -offset,
          "stroke-linecap": "butt",
          transform: "rotate(-90 " + cx + " " + cy + ")"
        });
        const title = el("title", {});
        title.textContent = it.label + "：" + it.value + "（" + Math.round((it.value / total) * 100) + "%）";
        c.appendChild(title);
        svg.appendChild(c);
        offset += len;
      });
    }

    const num = el("text", {
      x: cx, y: cy - 2, "text-anchor": "middle",
      fill: "#3f2b17", "font-size": "24", "font-weight": "800"
    });
    num.textContent = String(total);
    svg.appendChild(num);
    const cap = el("text", {
      x: cx, y: cy + 20, "text-anchor": "middle",
      fill: "#b09a86", "font-size": "11.5"
    });
    cap.textContent = opts.centerLabel || "已学习";
    svg.appendChild(cap);

    let ly = cy - (items.length * 26) / 2 + 8;
    items.forEach((it) => {
      const dot = el("rect", { x: 205, y: ly - 9, width: 9, height: 9, rx: 3, fill: it.color });
      svg.appendChild(dot);
      const label = el("text", { x: 222, y: ly, fill: "#6d5540", "font-size": "12" });
      label.textContent = it.label;
      svg.appendChild(label);
      const val = el("text", { x: 288, y: ly, "text-anchor": "end", fill: "#9d8672", "font-size": "12" });
      val.textContent = String(it.value);
      svg.appendChild(val);
      ly += 26;
    });

    if (total === 0) emptyText(svg, W, H, "暂无数据");
  }

  window.Charts = { bar, line, donut };
})();
