"""Coverage mirror integration tests with independent temporary TRAIN folders."""
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from archive_io import canonical_zip, digest
import mirror
from test_structure import encode, fixture


def package(batch):
    obj = json.loads(json.dumps(fixture()).replace("v21-test", batch))
    return canonical_zip(encode(obj))


class MirrorTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.inbox = self.root/"TRAIN"
        self.inbox.mkdir()
        self.store = self.root/"mirror"
        self.a = package("v21-fixture-a")
        self.b = package("v21-fixture-b")

    def scan(self):
        return mirror.scan(self.inbox, self.store)

    def batch_count(self):
        path, status = mirror.current_store(self.store)
        database = path/"diversity.sqlite"
        if not database.exists():
            return 0
        with sqlite3.connect(database) as db:
            n = db.execute("SELECT COUNT(*) FROM div_archives").fetchone()[0]
        db.close()
        return n

    def test_add_rename_replace_remove_and_no_change(self):
        (self.inbox/"one.zip").write_bytes(self.a)
        state = self.scan()
        self.assertTrue(state["complete"])
        self.assertEqual(self.batch_count(), 1)
        with patch.object(mirror, "_read", side_effect=AssertionError("no-change reread")), \
             patch.object(mirror, "screen", side_effect=AssertionError("no-change screen")):
            self.assertFalse(self.scan()["changed"])
        folder = self.inbox/"sub"
        folder.mkdir()
        (folder/"alias.ZIP").write_bytes(self.a)
        with patch.object(mirror, "screen", side_effect=AssertionError("duplicate rescreen")):
            state=self.scan()
        self.assertEqual((state["zip_paths"],state["unique_archives"],state["duplicate_paths"]),(2,1,1))
        (folder/"alias.ZIP").rename(folder/"twin.zip")
        state=self.scan()
        self.assertEqual((state["added_paths"],state["removed_paths"]),(1,1))
        (self.inbox/"two.zip").write_bytes(self.b)
        with patch.object(mirror,"screen",wraps=mirror.screen) as checked:
            state=self.scan()
            self.assertEqual(checked.call_count,1)
        self.assertEqual((state["scan_method"],self.batch_count()),("incremental",2))
        (folder/"twin.zip").unlink()
        (self.inbox/"one.zip").write_bytes(self.b)
        state=self.scan()
        self.assertEqual((state["replaced_paths"],state["scan_method"],self.batch_count()),(1,"rebuild",1))
        self.assertEqual((state["zip_paths"],state["duplicate_paths"]),(2,1))
        (self.inbox/"one.zip").unlink()
        (self.inbox/"two.zip").unlink()
        state=self.scan()
        self.assertTrue(state["complete"])
        self.assertEqual(self.batch_count(),0)

    def test_partial_and_recovery(self):
        (self.inbox/"one.zip").write_bytes(self.a)
        (self.inbox/"damaged.zip").write_bytes(b"bad")
        state=self.scan()
        self.assertEqual((state["status"],state["complete"],state["stale"]),("partial",False,False))
        self.assertEqual(state["unindexed"][0]["paths"],["damaged.zip"])
        self.assertEqual(self.batch_count(),1)
        (self.inbox/"damaged.zip").write_bytes(self.b)
        self.assertTrue(self.scan()["complete"])
        self.assertEqual(self.batch_count(),2)

    def test_incomplete_enumeration_keeps_prior_generation_and_marks_stale(self):
        (self.inbox/"one.zip").write_bytes(self.a)
        original=self.scan()
        with patch.object(mirror, "_list", side_effect=PermissionError("unreadable training inbox")):
            stale=self.scan()
        self.assertEqual(stale["status"],"unavailable")
        self.assertTrue(stale["stale"])
        self.assertFalse(stale["complete"])
        generation,status=mirror.current_store(self.store)
        self.assertEqual(original["generation"],generation.name)
        self.assertFalse(status["complete"])
        self.assertTrue(self.scan()["complete"])

    def test_nested_twin_custody_before_indexing(self):
        from io import BytesIO
        from zipfile import ZipFile, ZIP_STORED
        mixed=BytesIO()
        with ZipFile(BytesIO(self.a)) as z, ZipFile(mixed,"w",ZIP_STORED) as merged:
            for item in z.infolist():
                merged.writestr(item,z.read(item))
            merged.writestr("inner.ZIP",self.b)
        (self.inbox/"wrapped.zip").write_bytes(mixed.getvalue())
        state=self.scan()
        self.assertFalse(state["complete"])
        (self.inbox/"inner.zip").write_bytes(self.b)
        state=self.scan()
        self.assertEqual((state["complete"],self.batch_count()),(True,2))
        path,_=mirror.current_store(self.store)
        self.assertEqual((path/"originals"/(digest(mixed.getvalue())+".zip")).read_bytes(),mixed.getvalue())

    def test_skip_links_and_forbid_state_in_source(self):
        (self.root/"outside.zip").write_bytes(self.a)
        try:
            os.symlink(self.root/"outside.zip",self.inbox/"linked.zip")
        except OSError:
            self.skipTest("test account cannot create symlinks")
        state=self.scan()
        self.assertEqual((state["zip_paths"],state["skipped_symlinks"]),(0,1))
        with self.assertRaisesRegex(ValueError,"disjoint"):
            mirror.scan(self.inbox,self.inbox/"state")
        wrong=self.root/"upload"
        wrong.mkdir()
        (wrong/"diversity.sqlite").touch()
        with self.assertRaisesRegex(ValueError,"dedicated"):
            mirror.scan(self.inbox,wrong)

    def test_bad_train_content_is_unindexed(self):
        records=fixture()
        records["MANIFEST.json"]["partition"]="test"
        (self.inbox/"wrong.zip").write_bytes(canonical_zip(encode(records)))
        state=self.scan()
        self.assertFalse(state["complete"])
        self.assertEqual((state["indexed_archives"],self.batch_count()),(0,0))


if __name__ == "__main__":
    unittest.main()
