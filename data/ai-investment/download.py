"""Download the public datasets used in the AI investment topic proposal.

Run from any directory: python data/ai-investment/download.py
Existing files are never overwritten; remove a specific file yourself to refresh it.
"""

import csv
import hashlib
import io
import json
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parent
FILES = {
    "owid/ai_private_investment_by_region.csv": "https://ourworldindata.org/grapher/private-investment-in-artificial-intelligence.csv?v=1&csvType=full&useColumnShortNames=false",
    "owid/ai_private_investment_by_region.metadata.json": "https://ourworldindata.org/grapher/private-investment-in-artificial-intelligence.metadata.json?v=1&csvType=full&useColumnShortNames=false",
    "owid/cset_ai_private_funding_by_country.csv": "https://ourworldindata.org/grapher/private-investment-in-artificial-intelligence-cset.csv?v=1&csvType=full&useColumnShortNames=false",
    "owid/cset_ai_private_funding_by_country.metadata.json": "https://ourworldindata.org/grapher/private-investment-in-artificial-intelligence-cset.metadata.json?v=1&csvType=full&useColumnShortNames=false",
    "owid/ai_corporate_deals_by_type.csv": "https://ourworldindata.org/grapher/corporate-investment-in-artificial-intelligence-by-type.csv?v=1&csvType=full&useColumnShortNames=false",
    "owid/ai_corporate_deals_by_type.metadata.json": "https://ourworldindata.org/grapher/corporate-investment-in-artificial-intelligence-by-type.metadata.json?v=1&csvType=full&useColumnShortNames=false",
    "owid/generative_ai_external_funding.csv": "https://ourworldindata.org/grapher/global-investment-in-generative-ai.csv?v=1&csvType=full&useColumnShortNames=false",
    "owid/generative_ai_external_funding.metadata.json": "https://ourworldindata.org/grapher/global-investment-in-generative-ai.metadata.json?v=1&csvType=full&useColumnShortNames=false",
    "owid/us_data_center_construction_monthly.csv": "https://ourworldindata.org/grapher/monthly-spending-data-center-us.csv?v=1&csvType=full&useColumnShortNames=false",
    "owid/us_data_center_construction_monthly.metadata.json": "https://ourworldindata.org/grapher/monthly-spending-data-center-us.metadata.json?v=1&csvType=full&useColumnShortNames=false",
    "owid/data_center_electricity_demand_share.csv": "https://ourworldindata.org/grapher/data-centers-share-electricity-demand.csv?v=1&csvType=full&useColumnShortNames=false",
    "owid/data_center_electricity_demand_share.metadata.json": "https://ourworldindata.org/grapher/data-centers-share-electricity-demand.metadata.json?v=1&csvType=full&useColumnShortNames=false",
    "epoch/ai_companies_funding_rounds.csv": "https://epoch.ai/data/ai_companies_funding_rounds.csv",
    "epoch/all_ai_models.csv": "https://epoch.ai/data/all_ai_models.csv",
    "cset/country_ai_activity_metrics.zip": "https://zenodo.org/api/records/22772306/files/cat.zip/content",
}


def record(path, source=None):
    data = path.read_bytes()
    result = {
        "path": path.relative_to(ROOT).as_posix(),
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }
    if source:
        result["source_url"] = source
    if path.suffix == ".csv":
        with io.TextIOWrapper(io.BytesIO(data), encoding="utf-8-sig", newline="") as stream:
            result["rows_excluding_header"] = max(0, sum(1 for _ in csv.reader(stream)) - 1)
    return result


def main():
    manifest = {"checked_at_utc": datetime.now(timezone.utc).isoformat(), "files": []}
    for filename, url in FILES.items():
        target = ROOT / filename
        if not target.exists():
            request = Request(url, headers={"User-Agent": "Academic course data download/1.0"})
            with urlopen(request, timeout=120) as response:
                content = response.read()
            if target.suffix == ".csv" and not content.startswith((b"Entity,", b"Id,", b"Model,")):
                raise ValueError(f"Unexpected CSV response: {url}")
            if target.suffix == ".json":
                json.loads(content)
            if target.suffix == ".zip":
                with ZipFile(io.BytesIO(content)) as archive:
                    archive.testzip()
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
        manifest["files"].append(record(target, url))
        print(f"{filename}: {target.stat().st_size} bytes")

    with ZipFile(ROOT / "cset/country_ai_activity_metrics.zip") as archive:
        for member in archive.infolist():
            if member.is_dir():
                continue
            if not member.filename.startswith("cat/") or not member.filename.endswith(".csv") or "/" in member.filename[4:]:
                raise ValueError(f"Unexpected archive member: {member.filename}")
            target = ROOT / "cset/extracted" / member.filename.removeprefix("cat/")
            if not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.read(member))
            manifest["files"].append(record(target, "https://zenodo.org/records/22772306"))
            print(f"cset/extracted/{target.name}: {target.stat().st_size} bytes")

    (ROOT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {len(manifest['files'])} files and manifest.json")


if __name__ == "__main__":
    main()
