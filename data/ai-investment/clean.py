"""Build chart-ready, source-separated CSVs from the immutable local snapshot.

Run: python data/ai-investment/clean.py
Requires only the Python standard library. Outputs are regenerated in processed/.
"""

import csv
import hashlib
import json
from collections import Counter
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path


ROOT = Path(__file__).resolve().parent
OUT = ROOT / "processed"
MANIFEST = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))


def verify_snapshot():
    for item in MANIFEST["files"]:
        path = ROOT / item["path"]
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != item["sha256"]:
            raise ValueError(f"Missing or changed source snapshot: {path}")


def read_csv(relative):
    with (ROOT / relative).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def number(raw, context):
    if raw is None or not raw.strip():
        return ""
    try:
        value = Decimal(raw.strip())
    except InvalidOperation as exc:
        raise ValueError(f"Invalid number in {context}: {raw!r}") from exc
    if not value.is_finite() or value < 0:
        raise ValueError(f"Non-finite/negative number in {context}: {raw!r}")
    return str(value)


def save_csv(name, fields, rows):
    OUT.mkdir(exist_ok=True)
    with (OUT / name).open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def unique(rows, keys, label):
    seen = set()
    for row in rows:
        key = tuple(row[k] for k in keys)
        if key in seen:
            raise ValueError(f"Duplicate {label} key: {key}")
        seen.add(key)


def clean_owid(report):
    # Each CSV has a distinct measure, even when its unit is also USD.
    specs = [
        ("ai_private_investment_by_region", "Year", "Private investment in AI by region", "usd_2021", "external_private_ai_funding"),
        ("generative_ai_external_funding", "Year", "Global investment in generative AI", "usd_2021", "external_generative_ai_funding"),
        ("us_data_center_construction_monthly", "Month", "Data center construction", "usd_2021", "us_private_data_center_construction"),
        ("data_center_electricity_demand_share", "Year", "Share of total electricity demand coming from data centers", "percent", "data_center_electricity_share"),
    ]
    output = []
    for name, period_key, measure_key, unit, metric in specs:
        source = f"owid/{name}.csv"
        raw = read_csv(source)
        unique(raw, ("Entity", period_key), source)
        for row in raw:
            period = row[period_key].strip()
            if period_key == "Month":
                if date.fromisoformat(period + "-01").strftime("%Y-%m") != period:
                    raise ValueError(f"Bad month: {period}")
            elif not (2010 <= int(period) <= 2026):
                raise ValueError(f"Bad year: {period}")
            value = number(row[measure_key], source)
            if value and unit == "percent" and Decimal(value) > 100:
                raise ValueError(f"Invalid percentage: {value}")
            output.append({
                "metric": metric, "entity": row["Entity"].strip(),
                "code": row.get("Code", "").strip(), "period": period,
                "period_type": "month" if period_key == "Month" else "year",
                "value": value, "unit": unit,
                "status": "historical_source_series", "source_file": source,
            })
        report["inputs"][source] = {"rows": len(raw), "blank_values": sum(not r[measure_key].strip() for r in raw)}
    save_csv("owid_indicators.csv", ["metric", "entity", "code", "period", "period_type", "value", "unit", "status", "source_file"], output)
    report["outputs"]["owid_indicators.csv"] = len(output)


def clean_cset(report):
    output = []
    for kind in ("disclosed", "estimated"):
        source = f"cset/extracted/companies_yearly_{kind}.csv"
        raw = read_csv(source)
        unique(raw, ("country", "field", "year"), source)
        counts = Counter()
        for row in raw:
            # The dashboard deliberately excludes this source's separate geopolitical label.
            if row["country"].strip().casefold() in ("taiwan", "chinese taipei"):
                counts["geographic_rows_excluded"] += 1
                continue
            year = int(row["year"])
            if not 2016 <= year <= 2026:
                raise ValueError(f"Unexpected CSET year: {year}")
            complete = row["complete"].strip()
            if complete not in ("True", "False"):
                raise ValueError(f"Unexpected complete value: {complete!r}")
            if year == 2026:
                counts["2026_excluded_from_annual_comparison"] += 1
                continue
            if complete == "False":
                counts["incomplete_rows_retained_with_flag"] += 1
            value = number(row[f"{kind}_investment"], source)
            if not value:
                counts["missing_values"] += 1
            output.append({
                "country": row["country"].strip(), "field": row["field"].strip(),
                "year": str(year), "value_million_usd": value,
                "funding_type": kind, "complete": complete.lower(),
                "source_file": source,
            })
        report["inputs"][source] = {"rows": len(raw), "incomplete_rows_retained_with_flag": 0,
                                      "missing_values": 0, **counts}
    save_csv("cset_country_field_year.csv", ["country", "field", "year", "value_million_usd", "funding_type", "complete", "source_file"], output)
    report["outputs"]["cset_country_field_year.csv"] = len(output)


def clean_epoch(report):
    source = "epoch/ai_companies_funding_rounds.csv"
    raw = read_csv(source)
    unique(raw, ("Id",), source)
    counts = Counter()
    output = []
    for row in raw:
        if row["Status"] != "Closed":
            counts["not_closed_excluded"] += 1
            continue
        if row["Exclude from graph view"].strip().lower() in ("true", "1", "yes"):
            counts["graph_exclusion_flag"] += 1
            continue
        closed = row["Close date"].strip()
        date.fromisoformat(closed)
        equity = number(row["Funding (equity)"], source)
        debt = number(row["Funding (debt)"], source)
        if not equity:
            counts["missing_equity_retained_as_case"] += 1
        if debt:
            counts["with_debt_separate"] += 1
        output.append({
            "id": row["Id"].strip(), "company": row["Company"].strip(),
            "close_date": closed, "equity_usd": equity, "debt_usd": debt,
            "type": row["Type"].strip(), "confidence": row["Confidence"].strip(),
            "source_1": row["Source 1"].strip(), "source_2": row["Source 2"].strip(),
            "source_3": row["Source 3"].strip(), "source_file": source,
        })
    report["inputs"][source] = {"rows": len(raw), **counts}
    save_csv("epoch_closed_rounds.csv", ["id", "company", "close_date", "equity_usd", "debt_usd", "type", "confidence", "source_1", "source_2", "source_3", "source_file"], output)
    report["outputs"]["epoch_closed_rounds.csv"] = len(output)


def main():
    verify_snapshot()
    report = {"snapshot_checked_at_utc": MANIFEST["checked_at_utc"], "inputs": {}, "outputs": {},
              "rules": ["Raw files verified against manifest SHA-256 and never overwritten",
                         "2026 CSET rows excluded from complete-year comparison",
                         "Geographic rows excluded from dashboard dataset by project scope; original source archive not edited",
                         "CSET completeness flag preserved for retained rows (all retained rows are true in this snapshot)",
                        "Only closed Epoch rounds retained; equity and debt remain separate"]}
    clean_owid(report)
    clean_cset(report)
    clean_epoch(report)
    (OUT / "quality_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
