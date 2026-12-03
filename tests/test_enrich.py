import base64
from contextlib import redirect_stderr, redirect_stdout
import csv
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools import enrich


PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aIwwAAAAASUVORK5CYII=")
KEYS = {"GEMINI_API_KEY": "fake-gemini", "PHOTOROOM_API_KEY": "fake-photoroom"}


def candidate(text):
    return json.dumps({"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": text}]}}]}).encode()


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


class CatalogEnrichmentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.catalog = self.base / "catalog.csv"
        self.output = self.base / "results"
        self.images = self.base / "photos"
        self.images.mkdir()
        (self.images / "mug.png").write_bytes(PNG)
        self.original = [
            dict(sku="M01", name="Mug", color="Blue", size="", price="249.99", image="mug.png", description=""),
            dict(sku="T02", name="Towel", color="Red", size="", price="0", image="", description="Existing copy."),
        ]
        self.write_input()

    def write_input(self):
        with self.catalog.open("w", encoding="utf-8", newline="") as target:
            writer = csv.DictWriter(target, fieldnames=enrich.FIELDS)
            writer.writeheader()
            writer.writerows(self.original)

    def run_cli(self, *args, env=KEYS):
        self.stderr = io.StringIO()
        with redirect_stderr(self.stderr), redirect_stdout(io.StringIO()):
            return enrich.main([str(self.catalog), str(self.output), *map(str, args)], env)

    def test_browser_escaped_skus_and_text_survive_the_cli_round_trip(self):
        self.original[0].update(sku="'00014", name="=sample")
        self.write_input()
        with patch.object(enrich, "post", return_value=candidate("Blue item.")):
            self.assertEqual(self.run_cli("--sku", "00014"), 0)
        data = self.output / "catalog-draft.csv"
        self.assertEqual(read_csv(data)[0]["name"], "'=sample")
        self.assertEqual(enrich.load_catalog(data)[0]["sku"], "00014")

    def test_text_only_preserves_existing_values_and_omits_price_from_requests(self):
        with patch.object(enrich, "post", side_effect=[candidate("Blue mug."), candidate("Red towel.")]) as api:
            self.assertEqual(self.run_cli(), 0)
        self.assertEqual(api.call_count, 2)
        url, headers, body = api.call_args_list[0].args
        self.assertIn("generateContent", url)
        self.assertEqual(headers["x-goog-api-key"], "fake-gemini")
        self.assertNotIn("249.99", body.decode())
        self.assertNotIn("mug.png", body.decode())
        parts = json.loads(body)["contents"][0]["parts"]
        self.assertEqual(len(parts), 1)
        self.assertEqual(json.loads(parts[0]["text"]), {"name": "Mug", "color": "Blue"})
        audit = read_csv(self.output / "review.csv")
        self.assertEqual([row["review_status"] for row in audit], ["needs_review"] * 2)
        self.assertEqual(audit[0]["description"], "")
        self.assertEqual(audit[1]["draft_description"], "Red towel.")
        imported = read_csv(self.output / "catalog-draft.csv")
        self.assertEqual(imported[0], {**self.original[0], "description": "Blue mug."})
        self.assertEqual(imported[1], self.original[1])
        self.assertEqual(read_csv(self.catalog), self.original)

    def test_gemini_image_and_photoroom_require_separate_opt_ins(self):
        with patch.object(enrich, "post", side_effect=[candidate("Blue mug."), PNG]) as api:
            status = self.run_cli("--sku", "M01", "--images-dir", self.images, "--attach-images", "--cutout-sku", "M01")
        self.assertEqual(status, 0)
        body = json.loads(api.call_args_list[0].args[2])
        self.assertEqual(body["contents"][0]["parts"][1]["inlineData"]["data"], base64.b64encode(PNG).decode())
        url, headers, data = api.call_args_list[1].args
        self.assertEqual(url, "https://sdk.photoroom.com/v1/segment")
        self.assertEqual(headers["x-api-key"], "fake-photoroom")
        self.assertIn(b'name="image_file"', data)
        self.assertIn(PNG, data)
        row = read_csv(self.output / "review.csv")[0]
        self.assertEqual((self.output / row["cutout_image"]).read_bytes(), PNG)
        self.assertEqual(read_csv(self.output / "catalog-draft.csv")[0]["image"], "mug.png")

    def test_cutout_only_uses_no_gemini_key_or_request(self):
        with patch.object(enrich, "post", return_value=PNG) as api:
            status = self.run_cli("--images-dir", self.images, "--cutout-sku", "M01", "--skip-description",
                                  env={"PHOTOROOM_API_KEY": "mock"})
        self.assertEqual(status, 0)
        self.assertEqual(api.call_count, 1)
        self.assertEqual(read_csv(self.output / "catalog-draft.csv"), self.original[:1])

    def test_cutout_does_not_send_photo_to_gemini_without_attach_flag(self):
        with patch.object(enrich, "post", side_effect=[candidate("Blue mug."), PNG]) as api:
            self.assertEqual(self.run_cli("--sku", "M01", "--images-dir", self.images, "--cutout-sku", "M01"), 0)
        self.assertNotIn("inlineData", api.call_args_list[0].args[2].decode())

    def test_missing_keys_and_existing_output_prevent_billable_work(self):
        with patch.object(enrich, "post") as api:
            self.assertEqual(self.run_cli(env={}), 2)
            self.assertIn("GEMINI_API_KEY", self.stderr.getvalue())
            self.assertFalse(self.output.exists())
            self.output.mkdir()
            self.assertEqual(self.run_cli(), 2)
            self.assertEqual(list(self.output.iterdir()), [])
            api.assert_not_called()

    def test_quota_stops_further_gemini_requests_but_keeps_per_row_errors(self):
        with patch.object(enrich, "post", side_effect=enrich.ProviderError("HTTP 429: retry later", True)) as api:
            self.assertEqual(self.run_cli(), 1)
        self.assertEqual(api.call_count, 1)
        audit = read_csv(self.output / "review.csv")
        self.assertEqual([row["review_status"] for row in audit], ["error", "error"])
        self.assertTrue(all("429" in row["error"] for row in audit))
        self.assertEqual(read_csv(self.output / "catalog-draft.csv"), self.original)

    def test_unsafe_image_references_make_no_request(self):
        (self.images / "link.png").symlink_to(self.images / "mug.png")
        for name in ("../mug.png", "link.png", "no-match.png", "https://example.com/mug.png"):
            with self.subTest(name=name):
                self.original[0]["image"] = name
                self.write_input()
                self.output = self.base / ("out-" + str(len(list(self.base.iterdir()))))
                with patch.object(enrich, "post") as api:
                    self.assertEqual(self.run_cli("--sku", "M01", "--images-dir", self.images, "--attach-images"), 1)
                    api.assert_not_called()

    def test_fabricated_number_or_price_requires_manual_review(self):
        with patch.object(enrich, "post", side_effect=[candidate("A blue 350 ml mug."), candidate("It costs $24.")]):
            self.assertEqual(self.run_cli(), 1)
        self.assertEqual(read_csv(self.output / "catalog-draft.csv"), self.original)
        self.assertTrue(all(row["draft_description"] == "" for row in read_csv(self.output / "review.csv")))

    def test_bad_provider_png_is_recorded_without_losing_draft(self):
        with patch.object(enrich, "post", side_effect=[candidate("Blue mug."), b"not an image"]):
            self.assertEqual(self.run_cli("--sku", "M01", "--images-dir", self.images, "--cutout-sku", "M01"), 1)
        result = read_csv(self.output / "review.csv")[0]
        self.assertIn("Photoroom", result["error"])
        self.assertEqual(result["draft_description"], "Blue mug.")
        self.assertEqual(result["cutout_image"], "")
        self.assertEqual(list((self.output / "cutouts").iterdir()), [])


if __name__ == "__main__":
    unittest.main()
