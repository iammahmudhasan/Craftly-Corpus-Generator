import hashlib
import io
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path

from archive_io import IntakeError, canonical_zip, read_members, store_object

BASE = {"MANIFEST.json":b'{"files":[]}', "CASES.jsonl":b"{}", "ROLE-CANDIDATES.jsonl":b"{}",
        "coverage.json":b"{}"}


def zipped(items):
    b = io.BytesIO()
    with warnings.catch_warnings(), zipfile.ZipFile(b, "w") as z:
        warnings.simplefilter("ignore", UserWarning)
        for name, content in items:
            z.writestr(name,content)
    return b.getvalue()


class ArchiveTests(unittest.TestCase):
    def test_wrapper_and_duplicate(self):
        items = [("drop/", b"")] + [("drop/"+p,v) for p,v in BASE.items()]
        items.append(("drop/coverage.json", BASE["coverage.json"]))
        members, events = read_members(zipped(items))
        self.assertEqual(members, BASE)
        self.assertEqual(len(events),3)
        self.assertEqual(canonical_zip(members), canonical_zip(dict(reversed(list(BASE.items())))))

    def test_conflicting_entries(self):
        with self.assertRaises(IntakeError):
            read_members(zipped([*BASE.items(),("coverage.json", b"changed")]))

    def test_nested_custody(self):
        nested = canonical_zip(BASE)
        data = zipped([*BASE.items(), ("inner.zip",nested)])
        with tempfile.TemporaryDirectory() as td:
            with self.assertRaises(IntakeError):
                read_members(data,td)
            p=store_object(td,nested)
            self.assertEqual(p.name,hashlib.sha256(nested).hexdigest()+".zip")
            self.assertEqual(p,store_object(td,nested))
            members, events=read_members(data,td)
            self.assertEqual(members,BASE)
            self.assertEqual(events[0]["sha256"],p.stem)
            p.write_bytes(b"damaged")
            with self.assertRaises(IntakeError):
                read_members(data,td)


if __name__ == "__main__":
    unittest.main()
