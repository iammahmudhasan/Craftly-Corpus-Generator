import unittest

from r12_quote_sources import validate_quote_sources

EXHIBITS = [
    {"exhibit_id": "s1", "path": "exhibits/c-1/rfc.txt"},
    {"exhibit_id": "t1", "path": "exhibits/c-1/table.csv"},
    {"exhibit_id": "p1", "path": "exhibits/c-1/report.PDF", "text_path": "exhibits/c-1/report.txt"},
    {"exhibit_id": "d1", "path": "exhibits/c-1/guide.md", "role": "deliverable"},
]


class QuoteSourceTests(unittest.TestCase):
    def test_text_sources_pass(self):
        case = {"exhibits": EXHIBITS, "passages": [{"exhibit_id": "s1"}], "citations": [{"exhibit_id": "t1"}], "noise": [{"exhibit_id": "s1"}]}
        self.assertIsNone(validate_quote_sources("c-1", case))

    def test_binary_exhibit_refused(self):
        err = validate_quote_sources("c-1", {"exhibits": EXHIBITS, "citations": [{"exhibit_id": "s1"}, {"exhibit_id": "p1"}]})
        self.assertIn('citations[1] cites "p1" (.pdf)', err)

    def test_deliverable_refused(self):
        err = validate_quote_sources("c-1", {"exhibits": EXHIBITS, "passages": [{"exhibit_id": "d1"}]})
        self.assertIn("the deliverable the assistant writes", err)


if __name__ == "__main__":
    unittest.main()
