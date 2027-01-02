"""Programs out of an archive run locked in, or not at all (docs/decisions/0078)."""
import contextlib
import io
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import r12_program_lock as lock

HERE = Path(__file__).resolve().parent


def fresh(**known):
    """A state as at the start of a program; `known` overrides it."""
    return mock.patch.dict(lock._state, {"why": None, "asked": False, "told": False, "unlocked": False, **known})


class Locked(unittest.TestCase):
    def setUp(self) -> None:
        if lock.why_not() is not None:
            if os.environ.get("CRAFTLY_REQUIRE_SANDBOX") == "1":
                self.fail(f"CRAFTLY_REQUIRE_SANDBOX=1 but {lock.why_not()}")
            self.skipTest(str(lock.why_not()))
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.outside = Path(td.name)
        self.work = self.outside / "work"
        self.work.mkdir()

    def python(self, code: str, **how) -> subprocess.CompletedProcess:
        return lock.run([sys.executable, "-c", code], work=self.work, **how)

    def test_an_ordinary_program_runs_as_before(self) -> None:
        (self.work / "helper.py").write_text("VALUE = 41\n", encoding="utf-8")
        p = self.python("import helper, sys, json; open('made.txt', 'w').write('ok'); print(json.dumps([helper.VALUE + 1, sys.stdin.read(), 'বাংলা'], ensure_ascii=False)); print('e', file=sys.stderr); sys.exit(3)",
                        stdin="প্রশ্ন", env={"PYTHONPATH": str(self.work)})
        self.assertEqual((p.returncode, p.stdout, p.stderr), (3, '[42, "প্রশ্ন", "বাংলা"]\n', "e\n"))
        self.assertEqual((self.work / "made.txt").read_text(), "ok")
        self.assertEqual((self.work / "made.txt").stat().st_uid, os.getuid())

    def test_it_sees_no_file_of_the_computer(self) -> None:
        (self.outside / "secret").write_text("secret", encoding="utf-8")
        p = self.python(f"""
import os
for path in ({str(self.outside / 'secret')!r}, '/etc/passwd', '/etc/shadow', {str(HERE / 'r12_validator.py')!r}, os.path.expanduser('~root') + '/.ssh', '/home', '/root', '/var', '/.old/etc/passwd'):
    try:
        found = os.listdir(path) if os.path.isdir(path) else open(path).read()
    except OSError:
        found = ''
    if found:
        print(path)
print(sorted(os.listdir('/tmp')) == [os.path.relpath({str(self.work)!r}, '/tmp').split('/')[0]] or os.listdir('/tmp') == [])
""")
        self.assertEqual((p.stdout, p.stderr), ("True\n", ""))

    def test_it_writes_into_its_own_folder_only(self) -> None:
        marks = [self.outside / "mark", Path(os.__file__).parent / "craftly_mark", Path("/tmp/craftly_mark"), Path("/usr/craftly_mark"), Path("/craftly_mark")]
        self.python(f"""
for path in {[str(m) for m in marks]!r}:
    try:
        open(path, 'w').write('x')
    except OSError:
        pass
""")
        self.assertEqual([str(m) for m in marks if m.exists()], [])

    def test_it_has_no_network_and_sees_no_other_process(self) -> None:
        p = self.python("""
import os, socket
print([name for _, name in socket.if_nameindex() if name != 'lo'], [p for p in os.listdir('/proc') if p.isdigit()] in ([], ['1']))
for family, where in ((socket.AF_INET, ('1.1.1.1', 53)), (socket.AF_INET, ('127.0.0.1', 22))):
    try:
        socket.socket(family).connect(where)
        print('connected', where)
    except OSError:
        pass
""")
        self.assertEqual((p.stdout, p.stderr), ("[] True\n", ""))

    def test_it_holds_no_rights_and_nothing_of_our_environment(self) -> None:
        with mock.patch.dict(os.environ, {"CRAFTLY_API_KEY": "crft_secret", "PYTHONSTARTUP": "/x"}):
            p = self.python("""
import ctypes, os
c = ctypes.CDLL(None)
print(c.mount(b'tmpfs', b'/tmp', b'tmpfs', 0, None), c.unshare(0x10000000), c.sethostname(b'x', 1), c.chroot(b'/'))
print(sorted(k for k in os.environ if k not in ('OLDPWD', 'PWD', 'LC_CTYPE')), os.environ['HOME'] == os.getcwd())
""")
        self.assertEqual(p.stdout, "-1 -1 -1 -1\n['HOME', 'LANG', 'PATH', 'PYTHONDONTWRITEBYTECODE', 'PYTHONUTF8'] True\n")

    def test_too_much_time_memory_or_output_ends_it(self) -> None:
        began = time.monotonic()
        with self.assertRaises(subprocess.TimeoutExpired):
            self.python("import subprocess, sys; subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)  # craftly-left-running'], start_new_session=True)\nwhile True: pass", timeout=1)
        self.assertLess(time.monotonic() - began, 10)
        self.assertIn("MemoryError", self.python("x = bytearray(3 << 30)").stderr)
        p = self.python("while True: print('x' * 100000)", timeout=20)
        self.assertNotEqual(p.returncode, 0)
        self.assertLessEqual(len(p.stdout), lock.OUTPUT_BYTES)

    def test_nothing_it_started_stays_behind(self) -> None:
        self.python("import subprocess, sys; subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(61)'], start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)")
        time.sleep(0.3)
        lines = [Path(p, "cmdline").read_bytes() for p in Path("/proc").iterdir() if p.name.isdigit() and Path(p, "cmdline").exists()]
        self.assertFalse([x for x in lines if b"time.sleep(61)" in x])
        self.assertNotIn(str(self.outside), Path("/proc/self/mountinfo").read_text())

    def test_every_run_of_archive_code_goes_through_the_lock(self) -> None:
        for file in sorted(HERE.glob("r12_*.py")):
            if file.name in ("r12_program_lock.py", "r12_golden_eval.py", "r12_rubric.py"):  # the last two run a command of the person at the computer
                continue
            self.assertNotRegex(file.read_text(encoding="utf-8"), r"subprocess\.(run|Popen|call|check_\w+)|os\.(system|popen|exec|spawn)", file.name)


class NotLocked(unittest.TestCase):
    def test_without_a_lock_nothing_runs(self) -> None:
        with fresh(asked=True, why="this is a test"), tempfile.TemporaryDirectory() as td:
            with self.assertRaisesRegex(lock.ProgramLockUnavailable, "was not run: this is a test"):
                lock.run([sys.executable, "-c", "open('ran', 'w')"], work=td)
            self.assertEqual(os.listdir(td), [])
            said = io.StringIO()
            with contextlib.redirect_stderr(said):
                self.assertEqual((lock.may_run(), lock.may_run()), (False, False))
            self.assertEqual(said.getvalue().count("were NOT run: this is a test"), 1)

    def test_only_an_explicit_word_runs_it_unlocked(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            with fresh(asked=True, why="this is a test"), mock.patch.dict(os.environ, {"CRAFTLY_REQUIRE_SANDBOX": "1"}):
                self.assertRaises(lock.ProgramLockUnavailable, lock.allow_unlocked)
                self.assertFalse(lock.can_run())
            with fresh(asked=True, why="this is a test"), mock.patch.dict(os.environ, {"CRAFTLY_API_KEY": "crft_secret"}):
                os.environ.pop("CRAFTLY_REQUIRE_SANDBOX", None)
                lock.allow_unlocked()
                p = lock.run([sys.executable, "-c", "import os; print(os.environ.get('CRAFTLY_API_KEY'), os.getcwd())"], work=td)
                self.assertEqual(p.stdout, f"None {os.path.realpath(td)}\n")

    def test_a_lock_that_leaks_does_not_count(self) -> None:
        plain = lambda argv, new, work, cwd: argv
        with mock.patch.object(lock, "_locked", plain), mock.patch.object(sys, "platform", "linux"):
            self.assertRegex(lock._try_the_lock() or "", "does not hold here|not installed")
        with mock.patch.object(sys, "platform", "darwin"):
            self.assertRegex(lock._try_the_lock() or "", "Linux only, this is darwin")


if __name__ == "__main__":
    unittest.main()
