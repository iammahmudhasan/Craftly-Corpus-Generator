import unittest

import r12_csv_companion as cc

CSV = "period,metric,value,unit\nQ3,baseline_load,93,kWh\n"


def members(companion):
    m = {"exhibits/k-1/e1.csv": CSV.encode()}
    if companion is not None:
        m["exhibits/k-1/e1.txt"] = companion.encode()
    return m


class CsvCompanionTests(unittest.TestCase):
    def check(self, companion):
        return cc.csv_companion_error("k-1", "e1", "exhibits/k-1/e1.csv", None, "exhibits/k-1/", CSV, members(companion))

    def test_no_companion_is_fine(self):
        self.assertIsNone(self.check(None))

    def test_identical_companion_is_fine(self):
        self.assertIsNone(self.check(CSV.replace("\n", "\r\n")))

    def test_prose_companion_is_refused(self):
        err = self.check("Measurement Log\nQ3 average reading: 93 kWh\n")
        self.assertIn("quoted as the CSV text itself", err)


if __name__ == "__main__":
    unittest.main()
