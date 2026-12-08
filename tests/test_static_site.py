"""Regression against the selected Python dashboard's deterministic calculations."""
import importlib.util
import json
import subprocess
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "code-and-data"))
spec = importlib.util.spec_from_file_location("dashboard_server_for_pages_test", ROOT / "code-and-data" / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


class StaticSiteTests(unittest.TestCase):
    def test_relative_assets_and_no_online_ai_endpoint(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "app.js").read_text(encoding="utf-8")
        for name in ("app.js", "static-data.js", "style.css", "ask.css", "theme.css"):
            self.assertIn(f'./{name}', html)
        self.assertNotIn("/api/", js)
        self.assertNotIn("DEEPSEEK_API_KEY", js)
        self.assertNotIn("fetch(", js)
        self.assertNotIn("async function ask(", js)
        self.assertTrue((ROOT / ".nojekyll").is_file())
        bundle = json.loads((ROOT / "static-data.json").read_text(encoding="utf-8"))
        self.assertEqual(len(bundle["overview"]["owid"]), 251)
        self.assertEqual(len(bundle["cset"]), 28321)
        self.assertFalse((ROOT / "deepseek_api.txt").exists())
        self.assertFalse(any(r["year"] == "2026" for r in bundle["cset"]))

    def test_browser_matrix_and_analysis_match_python(self):
        script = """
const fs = require('fs');
const api = require('./static-data.js');
const rows = JSON.parse(fs.readFileSync('static-data.json', 'utf8')).cset;
const results = [];
for (const [year, baseline, funding] of [[2025,2020,'disclosed'],[2020,2016,'estimated'],[2016,2025,'disclosed']]) {
  const matrix = api.calculateMatrix(rows, year, funding);
  results.push({matrix, analysis:api.calculateAnalysis(rows,year,baseline,funding,matrix.countries[0])});
}
console.log(JSON.stringify(results));
"""
        output = subprocess.run(["node", "-e", script], cwd=ROOT, capture_output=True,
                                encoding="utf-8", check=True)
        actual = json.loads(output.stdout)
        rows = server.load("cset_country_field_year.csv")
        for item, (year, baseline, funding) in zip(actual, (
            (2025, 2020, "disclosed"), (2020, 2016, "estimated"), (2016, 2025, "disclosed"))):
            expected_matrix = server.matrix(rows, year, funding)
            self.assertEqual(item["matrix"], json.loads(json.dumps(expected_matrix)))
            expected_analysis = server.analysis(rows, year, baseline, funding, expected_matrix["countries"][0])
            self.assertEqual(item["analysis"], json.loads(json.dumps(expected_analysis)))


if __name__ == "__main__":
    unittest.main()
