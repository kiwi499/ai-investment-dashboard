"use strict";

const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const colors = { World: "#1866df", "United States": "#0daaaa", China: "#ed7653", Europe: "#9b6ddd" };
const money = value => value === null || value === "" ? "未披露" : Number(value).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
let data;
let lastMatrix = null;
let lastAnalysis = null;
let analysisRequest = 0;
let pickedFields = [];
let historyView = "table";
let currentSelection = null;
let publicAskCode = "";
const applicationLabels = {
  "Healthcare and Life Sciences": "医疗与生命科学", Transportation: "交通运输", Biotechnology: "生物技术",
  Finance: "金融", "Professional services": "专业服务", "Media and Entertainment": "媒体与娱乐",
  "Sales, retail, commerce, marketing": "销售·零售·营销", Manufacturing: "制造业",
  "Energy and natural resources": "能源与自然资源", "Real estate": "房地产", "Consumer goods": "消费品",
  Education: "教育", Agriculture: "农业", Gaming: "游戏", "Cyber Security": "网络安全",
  "Lending and Investments": "借贷与投资"
};

function node(parent, tag, attributes = {}, label) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attributes)) n.setAttribute(k, v);
  if (label !== undefined) n.textContent = label;
  parent.appendChild(n);
  return n;
}
function detail(title, description, source, url, selection = null) {
  $("detail-heading").textContent = title;
  $("detail-text").textContent = `${description} · 来源文件：${source}`;
  currentSelection = selection;
  $("ask-selection").textContent = selection ? `当前选中：${title}` : "当前选中：该格子没有记录，请选其他数据点";
  const link = $("detail-link");
  if (url && /^https:\/\//.test(url)) { link.href = url; link.hidden = false; }
  else { link.removeAttribute("href"); link.hidden = true; }
}
function sourceURL(path) { return data.sources[path] || null; }
function clearSelection() {
  currentSelection = null;
  $("ask-selection").textContent = "当前选中：筛选已变化，请重新点击图表数据点";
  $("detail-heading").textContent = "请重新点选更新后的数据点";
  $("detail-text").textContent = "切换筛选条件后，之前的问答上下文不会自动沿用。";
  $("detail-link").hidden = true;
}
function options(element, items) {
  element.replaceChildren();
  for (const item of items) {
    const opt = document.createElement("option");
    opt.value = String(item.value ?? item);
    opt.textContent = String(item.label ?? item);
    element.appendChild(opt);
  }
  if (element._syncPopover) element._syncPopover();
}

function toneScale(values) {
  const sorted = values.filter(value => value !== null && Number.isFinite(value)).sort((a, b) => a - b);
  const percentile = sorted[Math.floor((sorted.length - 1) * .9)] || 0;
  const cap = Math.max(2000, percentile);
  return value => Math.min(1, Math.log1p(Math.max(0, value) / 100) / Math.log1p(cap / 100));
}
function enhanceFilters() {
  document.querySelectorAll(".filter-control select").forEach(select => {
    const wrapper = select.closest(".filter-control");
    let leaveTimer;
    const trigger = document.createElement("button");
    trigger.type = "button"; trigger.className = "filter-trigger";
    trigger.setAttribute("aria-label", select.getAttribute("aria-label") || "选择筛选条件");
    trigger.setAttribute("aria-expanded", "false");
    const menu = document.createElement("div"); menu.className = "filter-menu"; menu.hidden = true;
    const open = () => { clearTimeout(leaveTimer); document.querySelectorAll(".filter-control.open").forEach(other => {
      if (other !== wrapper) { other.classList.remove("open"); other.querySelector(".filter-menu").hidden = true;
        other.querySelector(".filter-trigger").setAttribute("aria-expanded", "false"); }
    }); wrapper.classList.add("open"); menu.hidden = false; trigger.setAttribute("aria-expanded", "true"); };
    const close = () => { clearTimeout(leaveTimer); wrapper.classList.remove("open"); menu.hidden = true; trigger.setAttribute("aria-expanded", "false"); };
    const sync = () => {
      trigger.textContent = `${select.selectedOptions[0]?.textContent || "请选择"} ⌄`;
      menu.replaceChildren();
      for (const option of select.options) {
        const button = document.createElement("button"); button.type = "button";
        button.textContent = option.textContent; button.className = "filter-option";
        button.setAttribute("aria-current", String(option.value === select.value));
        button.addEventListener("click", event => {
          event.preventDefault();
          const changed = select.value !== option.value;
          select.value = option.value; close(); sync(); trigger.focus();
          if (changed) select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        menu.appendChild(button);
      }
    };
    select.hidden = true;
    wrapper.append(trigger, menu);
    select._syncPopover = sync;
    sync();
    select.addEventListener("change", () => { sync(); document.querySelectorAll(".filter-control select").forEach(other => {
      if (other !== select && other._syncPopover) other._syncPopover();
    }); });
    wrapper.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") open(); });
    wrapper.addEventListener("pointerleave", event => {
      if (event.pointerType === "mouse") leaveTimer = setTimeout(close, 180);
    });
    menu.addEventListener("pointerenter", () => clearTimeout(leaveTimer));
    trigger.addEventListener("click", event => { event.preventDefault(); menu.hidden ? open() : close(); });
    wrapper.addEventListener("focusout", event => { if (!wrapper.contains(event.relatedTarget)) close(); });
    wrapper.addEventListener("keydown", event => {
      if (event.key === "Escape") { close(); trigger.focus(); }
      if (event.key === "ArrowDown" && event.target === trigger) {
        event.preventDefault(); open(); menu.querySelector("button")?.focus();
      }
    });
    document.addEventListener("pointerdown", event => { if (!wrapper.contains(event.target)) close(); });
  });
}

// Separate series per chart: no interpolation for absent years or months.
function lineChart(target, series, unitLabel, inspect, sharedCeiling = null) {
  const host = $(target); host.replaceChildren();
  const W = target === "trend-chart" ? 900 : 720, H = 315, L = 85, R = 25, T = 28, B = 50;
  const all = series.flatMap(s => s.rows).filter(r => r.value !== null);
  if (!all.length) { host.textContent = "该范围没有可展示的数值"; return; }
  const periods = [...new Set(all.map(r => r.period))].sort();
  const max = Math.max(...all.map(r => r.value));
  const ceiling = sharedCeiling || (max > 0 ? max * 1.1 : 1);
  const px = period => L + (periods.length === 1 ? .5 : periods.indexOf(period) / (periods.length - 1)) * (W - L - R);
  const py = v => H - B - v / ceiling * (H - T - B);
  const svg = node(host, "svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${unitLabel}时间序列，选中圆点查看详情` });
  for (let i = 0; i <= 4; i++) {
    const y = py(ceiling * i / 4);
    node(svg, "line", { x1: L, y1: y, x2: W - R, y2: y, class: "gridline" });
    node(svg, "text", { x: L - 8, y: y + 4, "text-anchor": "end", class: "axis-label" }, target === "electricity-chart" ? (ceiling * i / 4).toFixed(1) : (ceiling * i / 4 / 1e9).toFixed(1));
  }
  const ticks = [...new Set([0, Math.floor((periods.length - 1) / 2), periods.length - 1])];
  ticks.forEach(i => node(svg, "text", { x: px(periods[i]), y: H - 12, "text-anchor": i === 0 ? "start" : i === periods.length - 1 ? "end" : "middle", class: "axis-label" }, periods[i]));
  node(svg, "text", { x: L, y: 12, class: "axis-label" }, unitLabel);
  for (const s of series) {
    const points = s.rows.filter(r => r.value !== null).sort((a, b) => a.period.localeCompare(b.period));
    if (!points.length) continue;
    node(svg, "polyline", { points: points.map(r => `${px(r.period)},${py(r.value)}`).join(" "),
      fill: "none", stroke: s.color, "stroke-width": 3.2, "stroke-linecap": "round", "stroke-linejoin": "round" });
    for (const r of points) {
      const circle = node(svg, "circle", { cx: px(r.period), cy: py(r.value), r: points.length > 80 ? 4 : 6,
        fill: s.color, class: "focus-node", tabindex: 0, role: "button", "aria-label": `${s.name} ${r.period}：${r.value}` });
      node(circle, "title", {}, `${s.name} · ${r.period}: ${money(r.value)}`);
      circle.addEventListener("click", () => inspect(r));
      circle.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inspect(r); } });
    }
  }
}
function owidRows(metric) { return data.owid.filter(r => r.metric === metric); }
function renderTrends() {
  const funding = owidRows("external_private_ai_funding");
  lineChart("trend-chart", Object.entries(colors).map(([name, color]) => ({ name, color, rows: funding.filter(r => r.entity === name) })), "十亿美元", r => {
    detail(`${r.entity} · ${r.period}`, `${money(r.value / 1e9)} 十亿美元（私人企业外部融资）；不是科技公司的内部资本开支。`, r.source_file, sourceURL(r.source_file), { kind: "owid", metric: r.metric, entity: r.entity, period: r.period });
  });
}

function renderProducts() {
  if (!lastMatrix) return;
  const country = $("product-country").value;
  const rows = lastMatrix.applications[country] || [];
  $("product-title").textContent = `${country} · 应用相关领域融资排行`;
  $("product-period").textContent = `${lastMatrix.year} 年 · ${lastMatrix.funding === "disclosed" ? "已披露" : "含来源估计"}`;
  const host = $("product-chart"); host.replaceChildren();
  if (!rows.length) { host.textContent = "此国家／年份在选定应用领域暂无记录。"; return; }
  const max = Math.max(1, ...rows.map(r => r.value));
  for (const [index, row] of rows.entries()) {
    const button = document.createElement("button"); button.type = "button"; button.className = "product-row";
    const ordinal = document.createElement("span"); ordinal.className = "product-rank"; ordinal.textContent = String(index + 1).padStart(2, "0");
    const label = document.createElement("span"); label.className = "product-label"; label.textContent = applicationLabels[row.field] || row.field;
    const track = document.createElement("span"); track.className = "product-track";
    const bar = document.createElement("span"); bar.className = "product-bar"; bar.style.width = `${Math.max(1, row.value / max * 100)}%`; track.appendChild(bar);
    const value = document.createElement("span"); value.className = "product-value"; value.textContent = money(row.value);
    button.append(ordinal, label, track, value);
    button.title = `${country} · ${row.field} · ${lastMatrix.year}：${money(row.value)} 百万美元；非互斥领域`;
    button.addEventListener("click", () => detail(`${country} · ${applicationLabels[row.field] || row.field} · ${lastMatrix.year}`,
      `${money(row.value)} 百万美元，${lastMatrix.funding === "disclosed" ? "已披露" : "含来源估计"}；企业可跨多个领域，此金额不是互斥产品份额。`, row.source_file,
      sourceURL("cset/country_ai_activity_metrics.zip"),
      { kind: "cset", country, field: row.field, year: String(lastMatrix.year), funding_type: lastMatrix.funding }));
    host.appendChild(button);
  }
}

const csetSource = "cset/country_ai_activity_metrics.zip";
function inspectCset(country, field, year, funding, value, source, description) {
  detail(`${country} · ${applicationLabels[field] || field} · ${year}`,
    `${description}；当年原值 ${money(value)} 百万美元。`,
    source, sourceURL(csetSource), { kind: "cset", country, field, year: String(year), funding_type: funding });
}
function renderFieldPicks() {
  const host = $("field-picks"); host.replaceChildren();
  for (const field of lastAnalysis.application_fields) {
    const label = document.createElement("label"); label.className = "field-pick";
    const input = document.createElement("input"); input.type = "checkbox"; input.value = field;
    input.checked = pickedFields.includes(field);
    input.addEventListener("change", () => {
      if (input.checked && pickedFields.length >= 5) { input.checked = false; $("application-insight").textContent = "最多选择五个领域；请先取消一项，再加入新的领域。"; return; }
      pickedFields = input.checked ? [...pickedFields, field] : pickedFields.filter(name => name !== field);
      renderApplicationTimeline();
    });
    label.append(input, document.createTextNode(applicationLabels[field] || field));
    host.appendChild(label);
  }
}
function chooseTrendField(field) {
  if (!pickedFields.includes(field)) {
    pickedFields = pickedFields.length < 5 ? [...pickedFields, field] : [...pickedFields.slice(1), field];
  }
  renderFieldPicks();
  renderApplicationTimeline();
}
function renderApplicationTimeline() {
  const host = $("application-timeline"); host.replaceChildren();
  if (!pickedFields.length) { host.textContent = "勾选领域以比较年度走势。"; $("application-insight").textContent = ""; return; }
  const W = 900, H = 355, L = 88, R = 26, T = 30, B = 49;
  const years = lastAnalysis.years;
  const series = pickedFields.map((field, i) => ({
    field, color: ["#196bdd", "#0b9e9e", "#e06a43", "#8e57ba", "#b17916"][i],
    rows: lastAnalysis.trends.filter(r => r.field === field)
  }));
  const max = Math.max(1, ...series.flatMap(s => s.rows).filter(r => r.value !== null).map(r => r.value));
  const ceiling = max * 1.1;
  const px = year => L + (years.indexOf(year) / (years.length - 1)) * (W - L - R);
  const py = value => H - B - value / ceiling * (H - T - B);
  const svg = node(host, "svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": `所选领域 ${years[0]}—${years[years.length - 1]} 年融资变化，单位百万美元` });
  for (let i = 0; i <= 4; i++) {
    const y = py(ceiling * i / 4);
    node(svg, "line", { x1: L, y1: y, x2: W - R, y2: y, class: "gridline" });
    node(svg, "text", { x: L - 10, y: y + 5, "text-anchor": "end", class: "axis-label" }, money(Math.round(ceiling * i / 4)));
  }
  years.forEach(year => node(svg, "text", { x: px(year), y: H - 12, "text-anchor": "middle", class: "axis-label" }, String(year)));
  node(svg, "text", { x: L, y: 16, class: "axis-label" }, "百万美元 · CSET 企业领域融资");
  const legend = document.createElement("div"); legend.className = "analysis-legend";
  for (const s of series) {
    const item = document.createElement("span"); item.style.color = s.color;
    item.textContent = `● ${applicationLabels[s.field] || s.field}`; legend.appendChild(item);
    let segment = [];
    const draw = () => {
      if (segment.length >= 2) node(svg, "polyline", {
        points: segment.map(r => `${px(r.year)},${py(r.value)}`).join(" "),
        fill: "none", stroke: s.color, "stroke-width": 3.4, "stroke-linecap": "round", "stroke-linejoin": "round"
      });
      segment = [];
    };
    for (const row of s.rows) {
      if (row.value === null) { draw(); continue; }
      segment.push(row);
    }
    draw();
    for (const row of s.rows.filter(r => r.value !== null)) {
      const point = node(svg, "circle", { cx: px(row.year), cy: py(row.value), r: 5.5,
        fill: s.color, class: "focus-node", role: "button", tabindex: 0,
        "aria-label": `${applicationLabels[s.field] || s.field} ${row.year} 年 ${money(row.value)} 百万美元` });
      node(point, "title", {}, `${row.year} · ${money(row.value)} 百万美元`);
      const inspect = () => inspectCset(lastAnalysis.country, s.field, row.year, lastAnalysis.funding,
        row.value, row.source_file, "年度趋势中的原始记录");
      point.addEventListener("click", inspect);
      point.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); inspect(); } });
    }
  }
  host.appendChild(legend);
  const selectedYear = lastAnalysis.year;
  const notes = series.map(s => {
    const before = s.rows.find(r => r.year === 2016)?.value;
    const now = s.rows.find(r => r.year === selectedYear)?.value;
    if (before === null || before === undefined || now === null || now === undefined) return `${applicationLabels[s.field] || s.field}：首末年记录不足`;
    return `${applicationLabels[s.field] || s.field}：2016→${selectedYear} 年 ${money(before)}→${money(now)}，差额 ${signed(now - before)} 百万美元`;
  });
  const baseline = lastAnalysis.baseline;
  const movement = lastAnalysis.application_fields.map(field => {
    const from = lastAnalysis.trends.find(r => r.field === field && r.year === baseline)?.value;
    const to = lastAnalysis.trends.find(r => r.field === field && r.year === selectedYear)?.value;
    return from === null || from === undefined || to === null || to === undefined ? null :
      { field, delta: to - from };
  }).filter(Boolean);
  const increased = movement.filter(row => row.delta > 0).sort((a, b) => b.delta - a.delta);
  const declined = movement.filter(row => row.delta < 0).sort((a, b) => a.delta - b.delta);
  const format = rows => rows.slice(0, 2).map(row =>
    `${applicationLabels[row.field] || row.field} ${signed(row.delta)}`).join("、") || "无";
  $("application-insight").textContent = `候选应用标签逐项对照（${baseline}→${selectedYear} 年）：` +
    `${movement.length}/${lastAnalysis.application_fields.length} 个有两年记录，${increased.length} 个增加、` +
    `${declined.length} 个减少、${movement.length - increased.length - declined.length} 个持平。` +
    `增加幅度最大的两项：${format(increased)}；减少幅度最大的两项：${format(declined)}（均为百万美元）。` +
    `所选折线首末记录：${notes.join("；")}。`;
}
function signed(value) { return `${value > 0 ? "+" : ""}${money(value)}`; }
function renderApplicationHistory() {
  const host = $("application-history"); host.replaceChildren();
  const grid = document.createElement("div"); grid.className = "history-grid"; host.appendChild(grid);
  const head = document.createElement("span"); head.className = "history-label"; head.textContent = "企业应用领域 / 年份"; grid.appendChild(head);
  lastAnalysis.years.forEach(year => {
    const cell = document.createElement("span"); cell.className = "history-head";
    cell.textContent = String(year); grid.appendChild(cell);
  });
  const tone = toneScale(lastAnalysis.trends.map(r => r.value));
  const fields = [...lastAnalysis.application_fields].sort((a, b) =>
    (lastAnalysis.trends.find(r => r.field === b && r.year === lastAnalysis.year)?.value ?? -1) -
    (lastAnalysis.trends.find(r => r.field === a && r.year === lastAnalysis.year)?.value ?? -1));
  for (const field of fields) {
    const label = document.createElement("span"); label.className = "history-label";
    label.textContent = applicationLabels[field] || field; grid.appendChild(label);
    for (const row of lastAnalysis.trends.filter(r => r.field === field)) {
      const button = document.createElement("button"); button.type = "button";
      button.className = "history-cell" + (row.value === null ? " missing" : "");
      button.textContent = row.value === null ? "—" : money(row.value);
      button.title = `${applicationLabels[field] || field} · ${row.year}：${row.value === null ? "未记录" : money(row.value) + " 百万美元"}`;
      if (row.value !== null) {
        const t = tone(row.value);
        button.style.backgroundColor = `hsl(${198 - t * 9} ${52 + t * 13}% ${96 - t * 59}%)`;
        button.style.color = t > .77 ? "#fff" : "#153b6b";
        button.addEventListener("click", () => inspectCset(lastAnalysis.country, field, row.year,
          lastAnalysis.funding, row.value, row.source_file, "十年对照中的原始记录"));
      } else button.disabled = true;
      grid.appendChild(button);
    }
  }
}
// Each complete field is a ten-dimensional observation. Return centered PCA scores;
// normalize each field's log amounts first so proximity describes shape, not size.
function applicationPCA(analysis) {
  const excluded = [];
  const items = [];
  for (const field of analysis.application_fields) {
    const rows = analysis.years.map(year => analysis.trends.find(r => r.field === field && r.year === year));
    if (rows.some(r => !r || r.value === null || !Number.isFinite(r.value) || r.value < 0)) {
      excluded.push(field); continue;
    }
    const log = rows.map(r => Math.log1p(r.value));
    const average = log.reduce((sum, value) => sum + value, 0) / log.length;
    const variance = log.reduce((sum, value) => sum + (value - average) ** 2, 0) / log.length;
    if (variance < 1e-12) { excluded.push(field); continue; }
    items.push({ field, vector: log.map(value => (value - average) / Math.sqrt(variance)) });
  }
  if (items.length < 3) return { points: [], excluded, variance: [0, 0] };
  const dimensions = analysis.years.length;
  const center = Array.from({ length: dimensions }, (_, j) =>
    items.reduce((sum, item) => sum + item.vector[j], 0) / items.length);
  const centered = items.map(item => item.vector.map((value, j) => value - center[j]));
  const matrix = Array.from({ length: dimensions }, (_, i) =>
    Array.from({ length: dimensions }, (_, j) =>
      centered.reduce((sum, row) => sum + row[i] * row[j], 0) / (items.length - 1)));
  const vectors = Array.from({ length: dimensions }, (_, i) =>
    Array.from({ length: dimensions }, (_, j) => Number(i === j)));
  // Jacobi diagonalization of the real symmetric covariance matrix (10 × 10).
  for (let iteration = 0; iteration < dimensions * dimensions * 50; iteration++) {
    let p = 0, q = 1, largest = 0;
    for (let i = 0; i < dimensions; i++) for (let j = i + 1; j < dimensions; j++) {
      if (Math.abs(matrix[i][j]) > largest) { largest = Math.abs(matrix[i][j]); p = i; q = j; }
    }
    if (largest < 1e-10) break;
    const angle = 0.5 * Math.atan2(2 * matrix[p][q], matrix[q][q] - matrix[p][p]);
    const c = Math.cos(angle), s = Math.sin(angle);
    const app = matrix[p][p], aqq = matrix[q][q], apq = matrix[p][q];
    matrix[p][p] = c * c * app - 2 * c * s * apq + s * s * aqq;
    matrix[q][q] = s * s * app + 2 * c * s * apq + c * c * aqq;
    matrix[p][q] = matrix[q][p] = 0;
    for (let i = 0; i < dimensions; i++) {
      if (i !== p && i !== q) {
        const a = matrix[i][p], b = matrix[i][q];
        matrix[i][p] = matrix[p][i] = c * a - s * b;
        matrix[i][q] = matrix[q][i] = s * a + c * b;
      }
      const a = vectors[i][p], b = vectors[i][q];
      vectors[i][p] = c * a - s * b;
      vectors[i][q] = s * a + c * b;
    }
  }
  const sorted = Array.from({ length: dimensions }, (_, i) => i)
    .sort((a, b) => matrix[b][b] - matrix[a][a]).slice(0, 2);
  const eigen = sorted.map(i => Math.max(0, matrix[i][i]));
  const total = Array.from({ length: dimensions }, (_, i) => Math.max(0, matrix[i][i]))
    .reduce((a, b) => a + b, 0);
  const points = items.map((item, row) => ({
    field: item.field,
    x: centered[row].reduce((sum, value, j) => sum + value * vectors[j][sorted[0]], 0),
    y: centered[row].reduce((sum, value, j) => sum + value * vectors[j][sorted[1]], 0)
  }));
  return { points, excluded, variance: total ? eigen.map(value => value / total) : [0, 0] };
}
function renderApplicationPCA() {
  const host = $("application-pca"); host.replaceChildren();
  const { points, excluded, variance } = applicationPCA(lastAnalysis);
  if (points.length < 3 || variance[1] < 1e-8) {
    host.textContent = `该国家及口径下只有 ${points.length} 条可比较的完整非恒定十年序列，无法构建有意义的二维投影；请查看逐年金额表。`;
    return;
  }
  const W = 900, H = 500, left = 67, right = 25, top = 30, bottom = 55;
  const maxX = Math.max(1, ...points.map(p => Math.abs(p.x))) * 1.12;
  const maxY = Math.max(1, ...points.map(p => Math.abs(p.y))) * 1.16;
  const px = x => left + (x / maxX + 1) * (W - left - right) / 2;
  const py = y => top + (1 - y / maxY) * (H - top - bottom) / 2;
  const svg = node(host, "svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": `${points.length} 个企业应用领域十年走势 PCA 散点图，PC1 解释 ${(variance[0] * 100).toFixed(1)}%，PC2 解释 ${(variance[1] * 100).toFixed(1)}%` });
  node(svg, "line", { x1: px(0), x2: px(0), y1: top, y2: H - bottom, class: "pca-axis" });
  node(svg, "line", { x1: left, x2: W - right, y1: py(0), y2: py(0), class: "pca-axis" });
  node(svg, "text", { x: W - right, y: H - 12, "text-anchor": "end", class: "axis-label" },
    `PC1 · ${(variance[0] * 100).toFixed(1)}%`);
  node(svg, "text", { x: left, y: 18, class: "axis-label" }, `PC2 · ${(variance[1] * 100).toFixed(1)}%`);
  const hover = document.createElement("div"); hover.className = "pca-hover"; hover.hidden = true;
  hover.setAttribute("role", "tooltip"); host.appendChild(hover);
  const legend = document.createElement("div"); legend.className = "pca-key";
  const labels = points.map((point, index) => ({
    point, index, x: Math.min(W - right - 20, px(point.x) + 19),
    y: Math.max(top + 18, Math.min(H - bottom - 18, py(point.y) - 19))
  }));
  // Separate numbered badges, not the projected points; leaders retain true coordinates.
  for (let pass = 0; pass < 100; pass++) {
    for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i], b = labels[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dx) < 33 && Math.abs(dy) < 28) {
        const direction = dy === 0 ? (j % 2 ? 1 : -1) : Math.sign(dy);
        a.y -= direction * 1.3; b.y += direction * 1.3;
      }
    }
    labels.forEach(label => { label.y = Math.max(top + 17, Math.min(H - bottom - 17, label.y)); });
  }
  points.forEach((point, index) => {
    const badge = labels[index];
    const label = applicationLabels[point.field] || point.field;
    const number = String(index + 1).padStart(2, "0");
    const series = lastAnalysis.trends.filter(row => row.field === point.field);
    const first = series.find(row => row.year === lastAnalysis.years[0]);
    const latest = series.find(row => row.year === lastAnalysis.years.at(-1));
    const summary = `${number} · ${label}｜${lastAnalysis.country} · ${lastAnalysis.funding === "disclosed" ? "已披露" : "含来源估计"}\n` +
      `${first.year} 年：${money(first.value)}；${latest.year} 年：${money(latest.value)} 百万美元\n` +
      `首末年差额：${signed(latest.value - first.value)} 百万美元\n` +
      `PC1 ${point.x.toFixed(2)} · PC2 ${point.y.toFixed(2)}（标准化走势坐标，非融资金额）\n点击查看完整年度折线。`;
    const group = node(svg, "g", { class: "pca-point", role: "button", tabindex: 0,
      "aria-label": summary.replace(/\n/g, "，") });
    node(group, "circle", { cx: px(point.x), cy: py(point.y), r: 6, fill: "#1671d5" });
    node(group, "line", { x1: px(point.x), y1: py(point.y), x2: badge.x, y2: badge.y, class: "pca-leader" });
    node(group, "rect", { x: badge.x - 15, y: badge.y - 13, width: 30, height: 26, rx: 8, fill: "#1671d5" });
    node(group, "text", { x: badge.x, y: badge.y + 5, "text-anchor": "middle" }, number);
    const show = () => {
      hover.textContent = summary; hover.hidden = false;
      const rect = group.getBoundingClientRect(), bounds = host.getBoundingClientRect();
      const x = rect.left + rect.width / 2 - bounds.left + host.scrollLeft;
      hover.style.left = `${Math.max(6, Math.min(x - hover.offsetWidth / 2, host.scrollWidth - hover.offsetWidth - 6))}px`;
      const above = rect.top - bounds.top - hover.offsetHeight - 10;
      hover.style.top = `${above >= 0 ? above : rect.bottom - bounds.top + 10}px`;
    };
    group.addEventListener("pointerenter", show);
    group.addEventListener("pointerleave", () => { hover.hidden = true; });
    group.addEventListener("focus", show);
    group.addEventListener("blur", () => { hover.hidden = true; });
    const select = () => chooseTrendField(point.field);
    group.addEventListener("click", select);
    group.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(); }
    });
    const item = document.createElement("button"); item.type = "button";
    item.textContent = `${number} ${label}`; item.addEventListener("click", select); legend.appendChild(item);
  });
  host.appendChild(legend);
  const note = document.createElement("p"); note.className = "analysis-insight";
  note.textContent = `${points.length}/${lastAnalysis.application_fields.length} 个领域进入投影，` +
    `PC1 / PC2 共解释 ${((variance[0] + variance[1]) * 100).toFixed(1)}% 的标准化序列差异。` +
    (excluded.length ? `排除缺年份或全年恒定的领域：${excluded.map(f => applicationLabels[f] || f).join("、")}。` : "") +
    "点击编号在上方折线中查看原始金额；投影坐标不是融资额。";
  host.appendChild(note);
}
function showHistoryView() {
  const scatter = historyView === "pca";
  $("application-history").hidden = scatter;
  $("application-pca").hidden = !scatter;
  $("pca-explainer").hidden = !scatter;
  $("history-table-button").setAttribute("aria-pressed", String(!scatter));
  $("history-pca-button").setAttribute("aria-pressed", String(scatter));
  $("history-description").textContent = scatter ?
    "每个编号代表一个应用领域的十年走势；点击编号选中上方折线，核查原始金额。" :
    "下方热力表列出 2016—2025 年全部候选领域的原值；点击有金额的格子检查来源。";
  $("history-method").textContent = scatter ?
    "PCA 输入：每个领域 2016—2025 年的十维金额向量，逐年先取 log(1＋百万美元)，再在该领域内部减均值、除标准差；各领域向量居中后作 PCA。仅完整且非恒定的记录参与，不填补缺失。点的接近只表示标准化后的年度起伏较相似；坐标正负方向任意，不能据此判断投资规模、因果、类别边界或显著性。标签可重叠。" :
    "颜色按 log(1＋金额/100) 映射，以本图第 90 百分位为上限（最低 2000 百万美元）；大于上限时颜色饱和，但格内数字仍为原值。未记录 ≠ 0。";
  if (scatter) {
    if (lastAnalysis) renderApplicationPCA();
    else $("application-pca").textContent = $("analysis-error").hidden ? "跨年度数据读取中…" : "跨年度数据读取失败；请查看上方错误提示并重试。";
  }
}
function renderChangeMatrix() {
  const host = $("matrix-change"); host.replaceChildren();
  const metric = $("compare-metric").value;
  const rows = lastAnalysis.comparisons;
  const valid = rows.filter(row => row[metric] !== null);
  const max = Math.max(1, ...valid.map(row => Math.abs(row[metric])));
  const grid = document.createElement("div"); grid.className = "matrix-grid change-grid"; host.appendChild(grid);
  const head = document.createElement("span"); head.className = "column-label";
  head.textContent = `国家 / ${lastAnalysis.year}－${lastAnalysis.baseline}`; grid.appendChild(head);
  lastAnalysis.fields.forEach(field => {
    const label = document.createElement("span"); label.className = "column-label";
    label.textContent = field; grid.appendChild(label);
  });
  for (const country of lastAnalysis.countries) {
    const label = document.createElement("span"); label.className = "row-label"; label.textContent = country; grid.appendChild(label);
    for (const row of rows.filter(r => r.country === country)) {
      const button = document.createElement("button"); button.type = "button";
      button.dataset.field = row.field;
      const value = row[metric];
      button.textContent = value === null ? "—" : `${signed(Number(value.toFixed(metric === "pct" ? 1 : 2)))}${metric === "pct" ? "%" : ""}`;
      button.className = value === null ? "missing" : "change-cell";
      button.title = value === null ? (row.baseline === 0 && metric === "pct" ? "基期为零，百分比不定义" : "某年缺记录") :
        `${lastAnalysis.year}：${money(row.current)}；${lastAnalysis.baseline}：${money(row.baseline)}；${metric === "pct" ? "相对变化" : "差额"} ${button.textContent}`;
      if (value !== null) {
        const t = Math.sqrt(Math.abs(value) / max);
        button.style.backgroundColor = value > 0 ? `hsl(195 58% ${96 - t * 59}%)` :
          value < 0 ? `hsl(17 65% ${96 - t * 57}%)` : "#eaf0f6";
        button.style.color = t > .73 ? "#fff" : "#173b5c";
      }
      button.addEventListener("click", () => {
        const context = row.current === null || row.baseline === null ? "任一年缺失，差额不可计算" :
          row.baseline === 0 && metric === "pct" ? "基期为零，相对变化不定义" :
          `金额差额＝${money(row.current)}－${money(row.baseline)}＝${signed(row.delta)} 百万美元；` +
          (row.pct === null ? "基期为零，相对变化不定义" : `相对变化＝差额÷${money(row.baseline)}×100%＝${signed(Number(row.pct.toFixed(2)))}%`);
        detail(`${country} · ${row.field} · ${lastAnalysis.baseline}→${lastAnalysis.year}`,
          `${lastAnalysis.baseline} 年 ${row.baseline === null ? "缺记录" : money(row.baseline)}、${lastAnalysis.year} 年 ${row.current === null ? "缺记录" : money(row.current)}（百万美元）；${context}。同源同口径，不证明因果。`,
          row.source_file || `cset/extracted/companies_yearly_${lastAnalysis.funding}.csv`,
          sourceURL(csetSource), row.current === null ? null :
            { kind: "cset", country, field: row.field, year: String(lastAnalysis.year), funding_type: lastAnalysis.funding });
      });
      grid.appendChild(button);
    }
  }
  const most = [...valid].sort((a, b) => Math.abs(b[metric]) - Math.abs(a[metric]))[0];
  $("change-insight").textContent = most ?
    `${lastAnalysis.baseline}→${lastAnalysis.year} 年：${valid.length}/${rows.length} 个格子可计算${metric === "pct" ? "相对变化" : "差额"}；本视图变化幅度最大的格子是 ${most.country} / ${most.field}（${signed(Number(most[metric].toFixed(metric === "pct" ? 1 : 2)))}${metric === "pct" ? "%" : " 百万美元"}）。这是筛选范围内的描述性极值，不是因果或显著性结论。` :
    "所选年份没有足够的同口径记录可供对照。";
}
async function refreshAnalysis() {
  const request = ++analysisRequest;
  const year = $("year").value, funding = $("funding").value;
  const country = $("product-country").value;
  if ($("baseline-year").value === year) $("baseline-year").value = year === "2016" ? "2017" : String(Number(year) - 1);
  $("baseline-year")._syncPopover?.();
  const baseline = $("baseline-year").value;
  const params = new URLSearchParams({ year, funding, country, baseline });
  lastAnalysis = null;
  $("analysis-scope").textContent = "读取中…";
  for (const id of ["analysis-error", "change-error"]) $(id).hidden = true;
  for (const id of ["field-picks", "application-timeline", "application-history", "application-pca", "matrix-change"]) $(id).replaceChildren();
  if (historyView === "pca") $("application-pca").textContent = "跨年度数据读取中…";
  $("application-insight").textContent = "";
  $("change-insight").textContent = "";
  try {
    const response = await fetch(`/api/analysis?${params}`, { cache: "no-store" });
    if (!response.ok) {
      let message = "";
      try { message = (await response.json()).error || ""; } catch (_) { /* Older servers may return HTML. */ }
      throw new Error(response.status === 404 ?
        "当前服务没有跨年分析接口。请停止旧服务，重新运行 python ai-investment-dashboard/server.py，再强制刷新页面。" :
        `跨年分析接口返回 ${response.status}${message ? "：" + message : ""}`);
    }
    const result = await response.json();
    if (request !== analysisRequest || year !== $("year").value || funding !== $("funding").value ||
        country !== $("product-country").value || baseline !== $("baseline-year").value) return;
    lastAnalysis = result;
    $("analysis-scope").textContent = `${country} · ${funding === "disclosed" ? "已披露" : "含来源估计"}`;
    const available = result.application_fields;
    if (!pickedFields.length || pickedFields.some(field => !available.includes(field))) {
      pickedFields = result.trends.filter(r => r.year === result.year && r.value !== null)
        .sort((a, b) => b.value - a.value).slice(0, 3).map(r => r.field);
    }
    renderFieldPicks(); renderApplicationTimeline(); renderApplicationHistory(); renderChangeMatrix();
    if (historyView === "pca") renderApplicationPCA();
  } catch (error) {
    if (request !== analysisRequest) return;
    $("analysis-scope").textContent = "读取失败";
    for (const [panel, text] of [["analysis-error", "analysis-error-text"], ["change-error", "change-error-text"]]) {
      $(text).textContent = error.message;
      $(panel).hidden = false;
    }
    if (historyView === "pca") $("application-pca").textContent = "跨年度数据读取失败；请查看上方错误提示并重试。";
  }
}

async function renderMatrix() {
  const year = $("year").value, funding = $("funding").value;
  const response = await fetch(`/api/matrix?year=${encodeURIComponent(year)}&funding=${encodeURIComponent(funding)}`);
  if (!response.ok) throw new Error("无法读取领域矩阵");
  const matrix = await response.json();
  if (year !== $("year").value || funding !== $("funding").value) return;
  lastMatrix = matrix;
  const countrySelect = $("product-country");
  const previousCountry = countrySelect.value;
  options(countrySelect, matrix.countries);
  if (matrix.countries.includes(previousCountry)) countrySelect.value = previousCountry;
  renderProducts();
  const host = $("matrix"); host.replaceChildren();
  const grid = document.createElement("div"); grid.className = "matrix-grid"; host.appendChild(grid);
  const head = document.createElement("span"); head.className = "column-label"; head.textContent = "国家 / 领域 →"; grid.appendChild(head);
  matrix.fields.forEach(field => { const label = document.createElement("span"); label.className = "column-label"; label.textContent = field; grid.appendChild(label); });
  const tone = toneScale(matrix.cells.map(c => c.value));
  for (const country of matrix.countries) {
    const name = document.createElement("span"); name.className = "row-label"; name.textContent = country; grid.appendChild(name);
    for (const cell of matrix.cells.filter(c => c.country === country)) {
      const b = document.createElement("button"); b.type = "button";
      b.dataset.field = cell.field;
      b.textContent = cell.value === null ? "—" : money(cell.value);
      b.title = `${country} / ${cell.field}：${cell.value === null ? "未记录" : `${money(cell.value)} 百万美元`}`;
      if (cell.value === null) b.className = "missing";
      else {
        const t = tone(cell.value);
        b.style.backgroundColor = `hsl(${198 - t * 9} ${52 + t * 13}% ${96 - t * 59}%)`;
        b.style.color = t > .77 ? "#fff" : "#153b6b";
      }
      b.addEventListener("click", () => detail(`${country} · ${cell.field} · ${year}`,
        cell.value === null ? "该国家与领域在来源表中无记录，不能当作 0。" : `${money(cell.value)} 百万美元；${funding === "disclosed" ? "已披露融资" : "来源含估计的融资"}。领域允许重叠，非互斥份额。`,
        cell.source_file || `cset/extracted/companies_yearly_${funding}.csv`, sourceURL("cset/country_ai_activity_metrics.zip"),
        cell.value === null ? null : { kind: "cset", country, field: cell.field, year, funding_type: funding }));
      grid.appendChild(b);
    }
  }
  await refreshAnalysis();
}
function renderConstruction() {
  const rows = owidRows("us_private_data_center_construction").filter(r => r.entity === "United States" && r.period >= "2015");
  const ceiling = Math.max(1, ...rows.filter(r => r.value !== null).map(r => r.value)) * 1.1;
  const host = $("construction-facets"); host.replaceChildren();
  const start = Number($("construction-period").value);
  const chart = document.createElement("div"); chart.id = "construction-selected"; chart.className = "chart";
  host.appendChild(chart);
  lineChart(chart.id, [{ name: "美国月度施工", color: "#1767df",
    rows: rows.filter(r => Number(r.period.slice(0, 4)) >= start && Number(r.period.slice(0, 4)) <= start + 2) }],
    "十亿美元 / 月", r => detail(`美国数据中心施工 · ${r.period}`,
      `${money(r.value / 1e9)} 十亿美元／月；私人建筑施工的实际在场支出，非季调。2026 年为部分月份，近期可能修订；不等于 AI 专用投资。`,
      r.source_file, sourceURL(r.source_file), { kind: "owid", metric: r.metric, entity: r.entity, period: r.period }), ceiling);
}
function renderElectricity() {
  const entity = $("energy-entity").value;
  const rows = owidRows("data_center_electricity_share").filter(r => r.entity === entity);
  lineChart("electricity-chart", [{ name: entity, color: "#0daaaa", rows }], "占总用电量的百分比 (%)", r => detail(`${entity} · ${r.period}`,
    `${money(r.value)}%；全部数据中心用电占当地总用电比例，不是 AI 专用用电，也不是投资金额。`, r.source_file, sourceURL(r.source_file), { kind: "owid", metric: r.metric, entity: r.entity, period: r.period }));
}
function enableEditorialMotion() {
  if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -25px 0px", threshold: 0.05 });
  for (const element of document.querySelectorAll(".section-title, .section > .panel, .product-workspace > .panel, .matrix-workspace > .panel, .infra-workspace > .panel")) {
    if (element.getBoundingClientRect().top < window.innerHeight + 20) continue;
    element.classList.add("reveal-pending");
    observer.observe(element);
  }
}
async function init() {
  enableEditorialMotion();
  const response = await fetch("/api/overview");
  if (!response.ok) throw new Error("数据接口不可用，请通过本地服务器运行页面");
  data = await response.json();
  $("snapshot").textContent = data.snapshot_utc.slice(0, 10) + "（UTC）";
  options($("year"), Array.from({ length: 10 }, (_, i) => 2025 - i));
  options($("year-matrix"), Array.from({ length: 10 }, (_, i) => 2025 - i));
  options($("baseline-year"), Array.from({ length: 10 }, (_, i) => 2025 - i));
  $("baseline-year").value = "2020";
  options($("construction-period"), [2015, 2018, 2021, 2024].map(start =>
    ({ value: start, label: `${start}—${start + 2}${start === 2024 ? "（部分年份）" : ""}` })));
  $("construction-period").value = "2024";
  options($("energy-entity"), [...new Set(owidRows("data_center_electricity_share").map(r => r.entity))].sort());
  $("energy-entity").value = "United States";
  enhanceFilters();
  renderTrends(); await renderMatrix(); renderConstruction(); renderElectricity();
  const initial = owidRows("external_private_ai_funding").find(r => r.entity === "World" && r.period === "2025");
  if (initial) detail("全球 · 2025", `${money(initial.value / 1e9)} 十亿美元，私人企业外部融资。`, initial.source_file,
    sourceURL(initial.source_file), { kind: "owid", metric: initial.metric, entity: initial.entity, period: initial.period });
  for (const [first, second] of [["year", "year-matrix"], ["funding", "funding-matrix"]]) {
    $(first).addEventListener("change", () => { $(second).value = $(first).value; clearSelection(); renderMatrix().catch(showError); });
    $(second).addEventListener("change", () => { $(first).value = $(second).value; clearSelection(); renderMatrix().catch(showError); });
  }
  $("product-country").addEventListener("change", () => { clearSelection(); renderProducts(); refreshAnalysis().catch(showError); });
  $("baseline-year").addEventListener("change", () => { clearSelection(); refreshAnalysis().catch(showError); });
  $("compare-metric").addEventListener("change", () => { clearSelection(); if (lastAnalysis) renderChangeMatrix(); });
  $("ask-toggle").addEventListener("click", () => {
    const open = $("ask-panel").hidden;
    $("ask-panel").hidden = !open;
    $("ask-toggle").setAttribute("aria-expanded", String(open));
    $("ask-toggle").textContent = open ? "收起问答 ▾" : "数据问答 ▴";
  });
  document.querySelector('a[href="#assistant"]').addEventListener("click", event => {
    event.preventDefault();
    if ($("ask-panel").hidden) $("ask-toggle").click();
    $("ask-question").focus();
  });
  for (const [id, view] of [["history-table-button", "table"], ["history-pca-button", "pca"]]) {
    $(id).addEventListener("click", () => { historyView = view; showHistoryView(); });
  }
  document.querySelectorAll("[data-retry-analysis]").forEach(button =>
    button.addEventListener("click", () => refreshAnalysis()));
  $("construction-period").addEventListener("change", () => { clearSelection(); renderConstruction(); });
  $("energy-entity").addEventListener("change", () => { clearSelection(); renderElectricity(); });
  $("ask-form").addEventListener("submit", ask);
  const analysisButton = document.createElement("button");
  analysisButton.type = "button";
  analysisButton.dataset.ask = "分析当前选中指标的多年走势与同口径对比";
  analysisButton.textContent = "分析走势与对照";
  document.querySelector(".quick-questions").appendChild(analysisButton);
  document.querySelectorAll("[data-ask]").forEach(button => button.addEventListener("click", () => {
    $("ask-question").value = button.dataset.ask;
    $("ask-form").requestSubmit();
  }));
}
function showError(error) { $("detail-heading").textContent = "读取失败"; $("detail-text").textContent = error.message; }
async function ask(event) {
  event.preventDefault();
  const question = $("ask-question").value.trim();
  const result = $("ask-result"); result.className = "ask-result"; result.replaceChildren();
  if (!currentSelection) { result.textContent = "请先点击有数值的图表点或应用领域柱条。"; return; }
  const selection = { ...currentSelection };
  $("ask-submit").disabled = true;
  $("ask-status").textContent = "本地取数 / 解析中";
  try {
    if (document.documentElement.dataset.publicDeployment === "true" && !publicAskCode) {
      publicAskCode = window.prompt("请输入课程演示问答访问码（由项目作者单独提供）：")?.trim() || "";
      if (!publicAskCode) throw new Error("公开页面的 AI 问答需要访问码；图表和来源核验仍可直接使用。");
    }
    const capabilities = await fetch("/api/capabilities", { cache: "no-store" });
    if (!capabilities.ok || !(await capabilities.json()).analysis_qa) {
      throw new Error("当前 8766 端口仍在运行旧版问答服务；请停止旧服务并从本课程目录重新运行 python ai-investment-dashboard-studio/server.py。");
    }
    const response = await fetch("/api/ask", { method: "POST", headers: {
        "Content-Type": "application/json", ...(publicAskCode ? { "X-Ask-Code": publicAskCode } : {})
      },
      body: JSON.stringify({ question, selection }) });
    const answer = await response.json();
    if (response.status === 403) publicAskCode = "";
    if (!response.ok) throw new Error(answer.error || "问答接口不可用");
    if (JSON.stringify(currentSelection) !== JSON.stringify(selection)) {
      result.textContent = "筛选或选点已经改变，旧问题的回答已丢弃；请重新提问。";
      $("ask-status").textContent = "请选择当前数据";
      return;
    }
    const paragraph = document.createElement("div"); paragraph.textContent = answer.text; result.appendChild(paragraph);
    const caution = document.createElement("p"); caution.className = "ask-caution"; caution.textContent = `核验提醒：${answer.caution}`; result.appendChild(caution);
    for (const citation of answer.evidence || []) {
      const label = `来源：${citation.file}`;
      if (citation.url && /^https:\/\//.test(citation.url)) {
        const link = document.createElement("a"); link.className = "ask-citation"; link.href = citation.url;
        link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = `${label} ↗`; result.appendChild(link);
      } else {
        const text = document.createElement("small"); text.textContent = label; result.appendChild(text);
      }
    }
    const mode = { ai_intent: "DeepSeek 识别意图 · 本地计算回答",
      ai_analysis: "DeepSeek 挑选证据 · 本地计算分析",
      offline_fallback: "AI 不可用 · 本地规则回答",
      offline_no_key: "未配置密钥 · 本地规则回答", local: "本地口径校验" }[answer.mode] || "本地核验";
    $("ask-status").textContent = mode;
    const status = document.createElement("div"); status.className = "ask-mode"; status.textContent = `回答依据：${answer.selection} · ${mode}`; result.appendChild(status);
  } catch (error) {
    result.className = "ask-result ask-error";
    result.textContent = `无法回答：${error.message}`;
    $("ask-status").textContent = "请求失败";
  } finally { $("ask-submit").disabled = false; }
}
init().catch(showError);
