"""Read-only local prototype for the AI investment visualization coursework.

Run from anywhere: python ai-investment-dashboard-studio/server.py
Open http://127.0.0.1:8766/ . No external API or JavaScript dependency.
"""

import csv
import json
import ai_assistant
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


ROOT = Path(__file__).resolve().parent
DATA = ROOT.parent / "data" / "ai-investment"
PROCESSED = DATA / "processed"
FIELDS = ("General purpose", "Software", "Hardware", "Semiconductor", "Computer Vision",
          "NLP", "Robotics", "Simulation")
APPLICATION_FIELDS = ("Healthcare and Life Sciences", "Transportation", "Biotechnology", "Finance",
                      "Professional services", "Media and Entertainment", "Sales, retail, commerce, marketing",
                      "Manufacturing", "Energy and natural resources", "Real estate", "Consumer goods",
                       "Education", "Agriculture", "Gaming", "Cyber Security", "Lending and Investments")
EXCLUDED_GEOGRAPHIES = frozenset(("taiwan", "chinese taipei"))


def load(name):
    with (PROCESSED / name).open(encoding="utf-8-sig", newline="") as stream:
        rows = list(csv.DictReader(stream))
    if name == "cset_country_field_year.csv":
        return [row for row in rows if row["country"].strip().casefold() not in EXCLUDED_GEOGRAPHIES]
    return rows


def matrix(rows, year, funding):
    if year not in range(2016, 2026) or funding not in ("disclosed", "estimated"):
        raise ValueError("年份或融资口径不在可用范围内")
    subset = [r for r in rows if r["year"] == str(year) and r["funding_type"] == funding
               and r["country"].lower() != "missing"
               and r["country"].strip().casefold() not in EXCLUDED_GEOGRAPHIES and r["complete"] == "true"]
    totals = sorted((r for r in subset if r["field"] == "All"),
                    key=lambda r: float(r["value_million_usd"]), reverse=True)
    countries = [r["country"] for r in totals[:8]]
    lookup = {(r["country"], r["field"]): r for r in subset}
    cells = []
    for country in countries:
        for field in FIELDS:
            row = lookup.get((country, field))
            cells.append({"country": country, "field": field,
                          "value": float(row["value_million_usd"]) if row and row["value_million_usd"] else None,
                          "source_file": row["source_file"] if row else None})
    applications = {}
    for country in countries:
        selected = [lookup[(country, field)] for field in APPLICATION_FIELDS if (country, field) in lookup]
        applications[country] = sorted(({
            "field": r["field"], "value": float(r["value_million_usd"]),
            "source_file": r["source_file"],
        } for r in selected if r["value_million_usd"]), key=lambda r: r["value"], reverse=True)[:10]
    return {"year": year, "funding": funding, "countries": countries, "fields": FIELDS,
            "cells": cells, "applications": applications, "ranking_basis": "All（不与领域数值相加）",
            "note": "按同一来源的 All 类别选前 8 个已知国家；缺失单元格不是 0。领域标签可重叠。"}


def analysis(rows, year, baseline, funding, country):
    """Same-source, same-field time series and two-year comparison; never sum field tags."""
    current = matrix(rows, year, funding)
    if baseline not in range(2016, 2026) or baseline == year:
        raise ValueError("基准年份须在 2016—2025 年且不同于当前年份")
    if country not in current["countries"]:
        raise ValueError("请选择当前矩阵中展示的国家")
    subset = [r for r in rows if r["funding_type"] == funding and r["complete"] == "true"]
    lookup = {(r["country"], r["field"], int(r["year"])): r for r in subset}

    def amount(row):
        return float(row["value_million_usd"]) if row and row["value_million_usd"] != "" else None

    trends = []
    for field in APPLICATION_FIELDS:
        for period in range(2016, 2026):
            row = lookup.get((country, field, period))
            trends.append({"field": field, "year": period, "value": amount(row),
                           "source_file": row["source_file"] if row else None})
    comparisons = []
    for name in current["countries"]:
        for field in FIELDS:
            now = lookup.get((name, field, year))
            before = lookup.get((name, field, baseline))
            current_value, baseline_value = amount(now), amount(before)
            delta = current_value - baseline_value if current_value is not None and baseline_value is not None else None
            comparisons.append({"country": name, "field": field, "current": current_value,
                                "baseline": baseline_value, "delta": delta,
                                "pct": delta / baseline_value * 100 if delta is not None and baseline_value > 0 else None,
                                "source_file": now["source_file"] if now else before["source_file"] if before else None})
    return {"year": year, "baseline": baseline, "funding": funding, "country": country,
            "years": list(range(2016, 2026)), "application_fields": APPLICATION_FIELDS,
            "fields": FIELDS, "countries": current["countries"], "trends": trends, "comparisons": comparisons,
            "note": "仅同源、同口径、同领域比较；缺失不当作零，基期为零不计算百分比。标签可重叠。"}


def overview():
    raw = load("owid_indicators.csv")
    manifest = json.loads((DATA / "manifest.json").read_text(encoding="utf-8"))
    urls = {r["path"]: r["source_url"] for r in manifest["files"]}
    return {"snapshot_utc": manifest["checked_at_utc"], "sources": urls,
            "owid": [{**r, "value": float(r["value"]) if r["value"] else None} for r in raw]}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        if not urlsplit(self.path).path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path.startswith("/api/"):
            try:
                if url.path == "/api/overview":
                    result = overview()
                elif url.path == "/api/capabilities":
                    result = {"analysis_qa": True, "version": 2}
                elif url.path == "/api/matrix":
                    args = parse_qs(url.query)
                    year = int(args.get("year", ["2025"])[0])
                    funding = args.get("funding", ["disclosed"])[0]
                    result = matrix(load("cset_country_field_year.csv"), year, funding)
                elif url.path == "/api/analysis":
                    args = parse_qs(url.query)
                    year = int(args.get("year", ["2025"])[0])
                    baseline = int(args.get("baseline", ["2020"])[0])
                    funding = args.get("funding", ["disclosed"])[0]
                    country = args.get("country", ["United States"])[0]
                    result = analysis(load("cset_country_field_year.csv"), year, baseline, funding, country)
                else:
                    self.send_error(404, "Unknown API endpoint")
                    return
                payload = json.dumps(result, ensure_ascii=False).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(payload)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(payload)
            except (ValueError, KeyError) as exc:
                payload = json.dumps({"error": str(exc)}, ensure_ascii=False).encode("utf-8")
                self.send_response(400)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(payload)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(payload)
            return
        if url.path not in ("/", "/index.html", "/app.js", "/style.css", "/ask.css", "/theme.css"):
            self.send_error(404)
            return
        self.path = url.path
        super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != "/api/ask":
            self.send_error(404)
            return
        try:
            origin = self.headers.get("Origin")
            if origin and origin != "http://" + self.headers.get("Host", ""):
                raise ValueError("仅允许本地页面提交问题")
            if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
                raise ValueError("请求格式无效")
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 2048:
                raise ValueError("请求长度无效")
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError("请求格式无效")
            result = ai_assistant.assisted_answer(payload.get("question"), payload.get("selection"), overview(),
                                                   load("cset_country_field_year.csv"))
            content = json.dumps(result, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
        except (ValueError, TypeError, json.JSONDecodeError) as exc:
            content = json.dumps({"error": str(exc)}, ensure_ascii=False).encode("utf-8")
            self.send_response(400)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 8766), Handler) as server:
        print("Open http://127.0.0.1:8766/ (Ctrl+C to stop)")
        server.serve_forever()
