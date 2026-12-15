import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

const app = new App({ name: "Long-tigravity", version: "1.0.0" }, {});

const state = {
  snapshot: null,
  loading: false,
  isDemoMode: false,
  trendRange: "24h",
};

const el = {
  subtitle: document.getElementById("qm-subtitle"),
  statusBadge: document.getElementById("qm-status-badge"),
  demoBtn: document.getElementById("qm-demo-btn"),
  refreshBtn: document.getElementById("qm-refresh-btn"),
  summary: document.getElementById("qm-summary"),
  planValue: document.getElementById("qm-plan-value"),
  creditsValue: document.getElementById("qm-credits-value"),
  checkedValue: document.getElementById("qm-checked-value"),
  notice: document.getElementById("qm-notice"),
  trendBar: document.getElementById("qm-trend-bar"),
  range24hBtn: document.getElementById("qm-range-24h"),
  range7dBtn: document.getElementById("qm-range-7d"),
  exportJsonBtn: document.getElementById("qm-export-json"),
  exportCsvBtn: document.getElementById("qm-export-csv"),
  content: document.getElementById("qm-content"),
  rawDetails: document.getElementById("qm-raw-details"),
  rawPre: document.getElementById("qm-raw-pre"),
};

function applyContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
}

function clearElement(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function formatTime(isoStr) {
  if (!isoStr) return "—";
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return String(isoStr);
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatResetLabel(resetAt, remainingPercent) {
  if (!resetAt) {
    return remainingPercent === 100 ? "满额 · 暂未开始计时" : "重置时间: 未知";
  }
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) {
    return `重置: ${resetAt}`;
  }
  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) {
    return `重置: ${target.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
  }
  const totalMin = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMin / (24 * 60));
  const hours = Math.floor((totalMin % (24 * 60)) / 60);
  const mins = totalMin % 60;
  const rel =
    days > 0 ? `${days} 天 ${hours} 小时后` : hours > 0 ? `${hours} 小时 ${mins} 分钟后` : `${mins} 分钟后`;
  return `${rel}重置 (${target.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })})`;
}

function getBadgeInfo(snapshot) {
  if (!snapshot) return { text: "等待数据", cls: "qm-badge--neutral" };
  if (snapshot.isDemo || snapshot.status === "demo") {
    return { text: "示例预览", cls: "qm-badge--info" };
  }
  if (snapshot.throttled) {
    return { text: `冷却缓存 · ${snapshot.cooldownRemainingSec}s`, cls: "qm-badge--warn" };
  }
  if (snapshot.status === "ok") {
    return snapshot.cached
      ? { text: `缓存 · ${snapshot.cacheAgeSec}s 前`, cls: "qm-badge--ok" }
      : { text: "实时数据", cls: "qm-badge--ok" };
  }
  if (snapshot.status === "cli_missing" || snapshot.status === "auth_required" || snapshot.status === "api_key_mode") {
    return { text: "需要配置", cls: "qm-badge--warn" };
  }
  return { text: "查询异常", cls: "qm-badge--danger" };
}

function setButtonsBusy(busy) {
  state.loading = busy;
  el.refreshBtn.disabled = busy;
  el.demoBtn.disabled = busy;
  el.refreshBtn.textContent = busy ? "查询中..." : "刷新";
}

function buildSparklineSvg(points, statusKey) {
  const svgNs = "http://www.w3.org/2000/svg";
  const width = 96;
  const height = 26;
  const padY = 3;
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("class", "qm-sparkline");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("aria-hidden", "true");

  const vals = points.map((p) => Number(p.pct));
  const minVal = Math.max(0, Math.min(...vals) - 4);
  const maxVal = Math.min(100, Math.max(...vals) + 4);
  const span = Math.max(8, maxVal - minVal);

  const coords = points
    .map((pt, idx) => {
      const x = points.length === 1 ? width / 2 : (idx / (points.length - 1)) * (width - 4) + 2;
      const y = height - padY - ((Number(pt.pct) - minVal) / span) * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const line = document.createElementNS(svgNs, "polyline");
  line.setAttribute("class", `qm-sparkline-line qm-sparkline-line--${statusKey}`);
  line.setAttribute("points", coords);
  svg.appendChild(line);
  return svg;
}

function renderQuotaCards(quotas, history) {
  const grid = document.createElement("div");
  grid.className = "qm-grid";

  for (const item of quotas) {
    const card = document.createElement("article");
    card.className = "qm-card";

    const top = document.createElement("div");
    top.className = "qm-card-top";

    const titleBox = document.createElement("div");
    const title = document.createElement("h3");
    title.className = "qm-card-title";
    title.textContent = item.group || "未知模型分组";
    titleBox.appendChild(title);

    if (item.window || item.bucketName) {
      const win = document.createElement("span");
      win.className = "qm-card-window";
      win.textContent =
        item.bucketName && item.window && item.bucketName !== item.window
          ? `${item.window} · ${item.bucketName}`
          : item.bucketName || item.window;
      titleBox.appendChild(win);
    }

    const pct = document.createElement("span");
    const statusKey = item.status || "unknown";
    pct.className = `qm-pct qm-pct--${statusKey}`;
    pct.textContent =
      item.remainingPercent !== null && item.remainingPercent !== undefined
        ? `${item.remainingPercent}%`
        : item.remainingText || "—";

    top.appendChild(titleBox);
    top.appendChild(pct);
    card.appendChild(top);

    const track = document.createElement("div");
    track.className = "qm-bar-track";
    const fill = document.createElement("div");
    fill.className = `qm-bar-fill qm-bar-fill--${statusKey}`;
    const widthVal =
      item.remainingPercent !== null && item.remainingPercent !== undefined
        ? Math.max(0, Math.min(100, item.remainingPercent))
        : 0;
    fill.style.width = `${widthVal}%`;
    track.appendChild(fill);
    card.appendChild(track);

    const meta = document.createElement("div");
    meta.className = "qm-card-meta";

    const leftMeta = document.createElement("span");
    leftMeta.textContent = item.remainingText ? `余量: ${item.remainingText}` : "按需查询 · 无后台轮询";

    const rightMeta = document.createElement("span");
    rightMeta.textContent = formatResetLabel(item.resetAt, item.remainingPercent);

    meta.appendChild(leftMeta);
    meta.appendChild(rightMeta);
    card.appendChild(meta);

    const trend =
      item.id && history
        ? history.ranges?.[state.trendRange]?.[item.id] || history.buckets?.[item.id] || null
        : null;
    if (trend && Array.isArray(trend.points) && trend.points.length >= 2) {
      const trendRow = document.createElement("div");
      trendRow.className = "qm-trend-row";
      trendRow.appendChild(buildSparklineSvg(trend.points, statusKey));

      const etaPill = document.createElement("span");
      etaPill.className = "qm-eta-pill";
      if (trend.burnRatePerHour && trend.etaText) {
        etaPill.textContent = `-${trend.burnRatePerHour}%/h · ${trend.etaText}`;
        if (trend.willExhaustBeforeReset === false) {
          etaPill.classList.add("qm-eta-pill--ok");
        } else if (trend.etaMinutes !== null && trend.etaMinutes <= 60) {
          etaPill.classList.add("qm-eta-pill--critical");
        } else if (trend.etaMinutes !== null && trend.etaMinutes <= 180) {
          etaPill.classList.add("qm-eta-pill--warn");
        }
      } else {
        etaPill.textContent = `近 ${trend.points.length} 次采样 · 消耗平稳`;
      }
      trendRow.appendChild(etaPill);
      card.appendChild(trendRow);
    }

    if (item.modelsSummary) {
      const desc = document.createElement("p");
      desc.className = "qm-card-desc";
      desc.textContent = item.modelsSummary;
      card.appendChild(desc);
    }

    grid.appendChild(card);
  }

  return grid;
}

function renderDiagnosticCard(snapshot) {
  const box = document.createElement("section");
  box.className = "qm-diag";

  const heading = document.createElement("h2");
  if (snapshot.status === "cli_missing") {
    heading.textContent = "未检测到 `agy` CLI";
  } else if (snapshot.status === "auth_required") {
    heading.textContent = "需要登录 Antigravity CLI";
  } else if (snapshot.status === "api_key_mode") {
    heading.textContent = "当前处于 Gemini API Key 模式";
  } else {
    heading.textContent = "未能读取实时额度";
  }
  box.appendChild(heading);

  if (snapshot.message) {
    const desc = document.createElement("p");
    desc.textContent = snapshot.message;
    box.appendChild(desc);
  }

  if (Array.isArray(snapshot.hints) && snapshot.hints.length > 0) {
    const list = document.createElement("ul");
    list.className = "qm-hints";
    for (const hint of snapshot.hints) {
      const li = document.createElement("li");
      li.textContent = hint;
      list.appendChild(li);
    }
    box.appendChild(list);
  }

  const actions = document.createElement("div");
  actions.className = "qm-diag-actions";

  const previewBtn = document.createElement("button");
  previewBtn.type = "button";
  previewBtn.className = "qm-btn qm-btn--ghost";
  previewBtn.textContent = "预览示例界面效果";
  previewBtn.addEventListener("click", () => {
    void triggerTool({ preview: true });
  });
  actions.appendChild(previewBtn);

  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.className = "qm-btn qm-btn--primary";
  retryBtn.textContent = "重新检测";
  retryBtn.addEventListener("click", () => {
    void triggerTool({ forceRefresh: true });
  });
  actions.appendChild(retryBtn);

  box.appendChild(actions);
  return box;
}

function renderSnapshot(snapshot) {
  state.snapshot = snapshot;
  state.isDemoMode = Boolean(snapshot?.isDemo);
  el.demoBtn.textContent = state.isDemoMode ? "返回实时" : "示例预览";

  const badge = getBadgeInfo(snapshot);
  el.statusBadge.textContent = badge.text;
  el.statusBadge.className = `qm-badge ${badge.cls}`;

  const hasSummaryData =
    Boolean(snapshot.plan) ||
    Boolean(snapshot.credits && snapshot.credits.remaining !== null) ||
    (Array.isArray(snapshot.quotas) && snapshot.quotas.length > 0);

  if (hasSummaryData) {
    el.summary.hidden = false;
    el.planValue.textContent = snapshot.plan || "未提供";
    if (snapshot.credits && snapshot.credits.remaining !== null) {
      el.creditsValue.textContent =
        snapshot.credits.total !== null
          ? `${snapshot.credits.remaining} / ${snapshot.credits.total}`
          : String(snapshot.credits.remaining);
    } else {
      el.creditsValue.textContent = "暂无数据";
    }
    el.checkedValue.textContent = formatTime(snapshot.checkedAt);
  } else {
    el.summary.hidden = true;
  }

  if (snapshot.message && (snapshot.isDemo || snapshot.throttled || snapshot.status === "ok")) {
    el.notice.hidden = false;
    el.notice.className = `qm-notice ${
      snapshot.throttled ? "qm-notice--warn" : snapshot.isDemo ? "qm-notice--info" : ""
    }`;
    el.notice.textContent = snapshot.message;
  } else {
    el.notice.hidden = true;
    el.notice.textContent = "";
  }

  clearElement(el.content);
  const hasQuotas = Array.isArray(snapshot.quotas) && snapshot.quotas.length > 0;
  el.trendBar.hidden = !hasQuotas;
  if (hasQuotas) {
    el.content.appendChild(renderQuotaCards(snapshot.quotas, snapshot.history));
  } else {
    el.content.appendChild(renderDiagnosticCard(snapshot));
  }

  const rawParts = [];
  if (snapshot.errorDetail) rawParts.push(`错误详情: ${snapshot.errorDetail}`);
  if (snapshot.rawExcerpt) rawParts.push(snapshot.rawExcerpt);

  if (rawParts.length > 0) {
    el.rawDetails.hidden = false;
    el.rawPre.textContent = rawParts.join("\n\n");
  } else {
    el.rawDetails.hidden = true;
    el.rawPre.textContent = "";
  }
}

function renderLoading(message = "正在查询剩余额度...") {
  clearElement(el.content);
  const loading = document.createElement("div");
  loading.className = "qm-loading";
  loading.textContent = message;
  el.content.appendChild(loading);
}

async function triggerTool(args) {
  if (state.loading) return;
  setButtonsBusy(true);
  try {
    const result = await app.callServerTool({
      name: "refresh_quota",
      arguments: args,
    });
    if (result?.structuredContent) {
      renderSnapshot(result.structuredContent);
    } else if (result?.content?.[0]?.text) {
      renderLoading(result.content[0].text);
    }
  } catch (err) {
    renderSnapshot({
      status: "error",
      isDemo: false,
      checkedAt: new Date().toISOString(),
      quotas: [],
      message: "调用 MCP 工具刷新失败，请检查插件运行状态。",
      hints: ["可在 Customizations > Installed > Long-tigravity > MCP 中重启服务。"],
      errorDetail: err?.message || String(err),
    });
  } finally {
    setButtonsBusy(false);
  }
}

function setTrendRange(nextRange) {
  state.trendRange = nextRange === "7d" ? "7d" : "24h";
  el.range24hBtn.classList.toggle("is-active", state.trendRange === "24h");
  el.range7dBtn.classList.toggle("is-active", state.trendRange === "7d");
  if (state.snapshot) {
    renderSnapshot(state.snapshot);
  }
}

function downloadExportFile(filename, mimeType, textContent) {
  const blob = new Blob([textContent], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportQuotaData(format) {
  const snap = state.snapshot;
  if (!snap) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  if (format === "json") {
    downloadExportFile(
      `long-tigravity-quota-${stamp}.json`,
      "application/json;charset=utf-8",
      `${JSON.stringify({ range: state.trendRange, snapshot: snap }, null, 2)}\n`,
    );
    return;
  }

  const rows = ["type,bucket_id,group,window,timestamp,remaining_percent,burn_rate_per_hour,eta_text,reset_at"];
  const escapeCsv = (val) => {
    const s = val === null || val === undefined ? "" : String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rangeBuckets = snap.history?.ranges?.[state.trendRange] || snap.history?.buckets || {};
  for (const q of Array.isArray(snap.quotas) ? snap.quotas : []) {
    const trend = q.id ? rangeBuckets[q.id] : null;
    rows.push(
      [
        "current",
        q.id || "",
        q.group || "",
        q.window || q.bucketName || "",
        snap.checkedAt || new Date().toISOString(),
        q.remainingPercent ?? "",
        trend?.burnRatePerHour ?? "",
        trend?.etaText ?? "",
        q.resetAt || "",
      ]
        .map(escapeCsv)
        .join(","),
    );
    for (const pt of Array.isArray(trend?.points) ? trend.points : []) {
      rows.push(
        [
          `history_${state.trendRange}`,
          q.id || "",
          q.group || "",
          q.window || q.bucketName || "",
          new Date(pt.ts).toISOString(),
          pt.pct,
          "",
          "",
          q.resetAt || "",
        ]
          .map(escapeCsv)
          .join(","),
      );
    }
  }
  downloadExportFile(`long-tigravity-quota-${state.trendRange}-${stamp}.csv`, "text/csv;charset=utf-8", `${rows.join("\n")}\n`);
}

el.range24hBtn.addEventListener("click", () => setTrendRange("24h"));
el.range7dBtn.addEventListener("click", () => setTrendRange("7d"));
el.exportJsonBtn.addEventListener("click", () => exportQuotaData("json"));
el.exportCsvBtn.addEventListener("click", () => exportQuotaData("csv"));

el.refreshBtn.addEventListener("click", () => {
  void triggerTool({ forceRefresh: true, preview: false });
});

el.demoBtn.addEventListener("click", () => {
  if (state.isDemoMode) {
    void triggerTool({ forceRefresh: false, preview: false });
  } else {
    void triggerTool({ preview: true });
  }
});

// Register all handlers BEFORE calling app.connect() so initial tool payloads are not missed.
app.ontoolinput = ({ arguments: args }) => {
  if (args?.preview) {
    renderLoading("正在生成示例预览...");
  } else {
    renderLoading("正在读取当前 Antigravity 额度...");
  }
};

app.ontoolresult = (result) => {
  setButtonsBusy(false);
  if (result?.structuredContent) {
    renderSnapshot(result.structuredContent);
    return;
  }
  const fallbackText = result?.content?.[0]?.text || "未收到结构化额度数据。";
  renderSnapshot({
    status: "error",
    isDemo: false,
    checkedAt: new Date().toISOString(),
    quotas: [],
    message: fallbackText,
    hints: ["请点击「刷新」重试，或点击「预览示例界面效果」查看布局。"],
  });
};

app.onhostcontextchanged = (ctx) => {
  applyContext(ctx);
};

async function init() {
  try {
    await app.connect();
    applyContext(app.getHostContext());
  } catch (err) {
    renderSnapshot({
      status: "error",
      isDemo: false,
      checkedAt: new Date().toISOString(),
      quotas: [],
      message: "未能连接到 Antigravity MCP App 宿主通道。",
      hints: ["请在 Antigravity App 的侧边栏或对话中打开本插件。"],
      errorDetail: err?.message || String(err),
    });
  }
}

void init();
