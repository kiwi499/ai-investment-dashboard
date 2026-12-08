"use strict";
// Browser-only equivalents of server.py's read-only matrix/analysis endpoints.
// No model key or AI call belongs in a GitHub Pages deployment.
const staticDashboard = (() => {
  const FIELDS = ["General purpose", "Software", "Hardware", "Semiconductor", "Computer Vision",
    "NLP", "Robotics", "Simulation"];
  const APPLICATION_FIELDS = ["Healthcare and Life Sciences", "Transportation", "Biotechnology", "Finance",
    "Professional services", "Media and Entertainment", "Sales, retail, commerce, marketing",
    "Manufacturing", "Energy and natural resources", "Real estate", "Consumer goods", "Education",
    "Agriculture", "Gaming", "Cyber Security", "Lending and Investments"];
  let bundle;
  const load = async () => bundle ||= fetch("./static-data.json").then(response => {
    if (!response.ok) throw new Error("无法读取静态数据快照");
    return response.json();
  });
  const result = value => ({ ok: true, json: async () => value });
  const amount = row => row && row.value_million_usd !== "" && row.value_million_usd !== null
    ? Number(row.value_million_usd) : null;
  function matrix(rows, year, funding) {
    year = Number(year);
    if (year < 2016 || year > 2025 || !Number.isInteger(year) || !["disclosed", "estimated"].includes(funding))
      throw new Error("年份或融资口径不在可用范围内");
    const subset = rows.filter(r => Number(r.year) === year && r.funding_type === funding &&
      r.country.toLowerCase() !== "missing" && !["taiwan", "chinese taipei"].includes(r.country.trim().toLowerCase()) &&
      r.complete === "true");
    const countries = subset.filter(r => r.field === "All")
      .sort((a, b) => Number(b.value_million_usd) - Number(a.value_million_usd))
      .slice(0, 8).map(r => r.country);
    const lookup = new Map(subset.map(r => [`${r.country}\u0000${r.field}`, r]));
    const cells = countries.flatMap(country => FIELDS.map(field => {
      const row = lookup.get(`${country}\u0000${field}`);
      return { country, field, value: amount(row), source_file: row?.source_file ?? null };
    }));
    const applications = Object.fromEntries(countries.map(country => [country,
      APPLICATION_FIELDS.map(field => lookup.get(`${country}\u0000${field}`))
        .filter(r => r && r.value_million_usd !== "")
        .map(r => ({ field: r.field, value: Number(r.value_million_usd), source_file: r.source_file }))
        .sort((a, b) => b.value - a.value).slice(0, 10)]));
    return { year, funding, countries, fields: FIELDS, cells, applications,
      ranking_basis: "All（不与领域数值相加）",
      note: "按同一来源的 All 类别选前 8 个已知国家；缺失单元格不是 0。领域标签可重叠。" };
  }
  function analysis(rows, year, baseline, funding, country) {
    year = Number(year); baseline = Number(baseline);
    const current = matrix(rows, year, funding);
    if (!Number.isInteger(baseline) || baseline < 2016 || baseline > 2025 || baseline === year)
      throw new Error("基准年份须在 2016—2025 年且不同于当前年份");
    if (!current.countries.includes(country)) throw new Error("请选择当前矩阵中展示的国家");
    const lookup = new Map(rows.filter(r => r.funding_type === funding && r.complete === "true")
      .map(r => [`${r.country}\u0000${r.field}\u0000${r.year}`, r]));
    const get = (name, field, period) => lookup.get(`${name}\u0000${field}\u0000${period}`);
    const trends = APPLICATION_FIELDS.flatMap(field => Array.from({ length: 10 }, (_, i) => {
      const period = i + 2016, row = get(country, field, period);
      return { field, year: period, value: amount(row), source_file: row?.source_file ?? null };
    }));
    const comparisons = current.countries.flatMap(name => FIELDS.map(field => {
      const now = get(name, field, year), before = get(name, field, baseline);
      const currentValue = amount(now), baselineValue = amount(before);
      const delta = currentValue !== null && baselineValue !== null ? currentValue - baselineValue : null;
      return { country: name, field, current: currentValue, baseline: baselineValue, delta,
        pct: delta !== null && baselineValue > 0 ? delta / baselineValue * 100 : null,
        source_file: now?.source_file ?? before?.source_file ?? null };
    }));
    return { year, baseline, funding, country, years: Array.from({ length: 10 }, (_, i) => i + 2016),
      application_fields: APPLICATION_FIELDS, fields: FIELDS, countries: current.countries, trends, comparisons,
      note: "仅同源、同口径、同领域比较；缺失不当作零，基期为零不计算百分比。标签可重叠。" };
  }
  return {
    overview: async () => result((await load()).overview),
    matrix: async (year, funding) => result(matrix((await load()).cset, year, funding)),
    analysis: async (year, baseline, funding, country) =>
      result(analysis((await load()).cset, year, baseline, funding, country)),
    // Export pure calculations for regression tests without network access.
    calculateMatrix: matrix, calculateAnalysis: analysis
  };
})();
if (typeof module !== "undefined") module.exports = staticDashboard;
