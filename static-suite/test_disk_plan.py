from pathlib import Path
import tempfile
import unittest

from api_adapter import disk_plan
from archive_io import canonical_zip
from test_structure import fixture, encode


class DiskPlanTests(unittest.TestCase):
    def test_plan_tracks_the_disk_and_blocks_false_gap_claims(self):
        with tempfile.TemporaryDirectory() as td:
            source, mirror = Path(td)/"train",Path(td)/"snapshot"
            source.mkdir()
            good=source/"one.zip"
            good.write_bytes(canonical_zip(encode(fixture())))
            status, plan=disk_plan(source,mirror)
            self.assertEqual(status,200)
            self.assertEqual(plan["coverage"]["distinct_primary_cases"],3)
            bad=source/"two.zip"
            bad.write_bytes(b"incomplete upload")
            status, plan=disk_plan(source,mirror)
            self.assertEqual(status,503)
            self.assertFalse(plan["disk"]["complete"])
            self.assertEqual(plan["coverage"]["suggested_gaps"],[])
            bad.unlink()
            good.unlink()
            status, plan=disk_plan(source,mirror)
            self.assertEqual(status,200)
            self.assertEqual(plan["coverage"]["archives"],0)
