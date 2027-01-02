"""Runs a Python program that came out of an archive, locked in (docs/decisions/0078).

Whoever made the archive wrote the program, so it is treated as hostile. It runs in namespaces of
its own: it sees the Python installation (read only), its own work folder and an empty /tmp, and
nothing else of the computer: no home folder, no other process, no network. It holds no rights and
can make no namespaces of its own; processor time, memory and file size are limited, and when its
time is over everything it started is killed.

Before the first program runs, a probe tries to break out (`_PROBE`). Where the lock does not hold
(macOS, Windows, most containers), nothing runs: `run` raises `ProgramLockUnavailable`. Only
`allow_unlocked()` changes that, for a program the person at the computer made themselves.
"""
from __future__ import annotations

import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import resource
except ImportError:  # Windows
    resource = None  # type: ignore[assignment]

MEMORY_BYTES = 2 * 1024 * 1024 * 1024
FILE_BYTES = 64 * 1024 * 1024
OUTPUT_BYTES = 8 * 1024 * 1024
PROCESSES = 128
_TOOLS = "/usr/sbin:/usr/bin:/sbin:/bin"

# Runs as "root" of a user namespace, which is nobody outside it. Builds a small file tree, makes it
# the whole world of the process, drops every right and starts the program.
_SETUP = f"""
set -eu
keep=$PATH; PATH={_TOOLS}
new=$1 work=$2 cwd=$3; shift 3
mount -t tmpfs -o mode=755,size=4m tmpfs "$new"
show() {{
  mkdir -p "$new$1"
  mount --rbind "$1" "$new$1"
  while read -r a b c d at opts rest; do
    case "$at" in "$new$1"|"$new$1"/*) mount -o "remount,bind,ro,${{opts#r[ow]}}" "$at";; esac
  done < /proc/self/mountinfo
}}
for d in /usr /bin /sbin /lib /lib32 /lib64; do
  if [ -L "$d" ]; then ln -s "$(readlink "$d")" "$new$d"; elif [ -d "$d" ]; then show "$d"; fi
done
mkdir -p "$new/etc" "$new/dev" "$new/proc" "$new/tmp" "$new/.old"
for f in /etc/ld.so.cache /etc/localtime /dev/null /dev/zero /dev/urandom /dev/random; do
  if [ -e "$f" ]; then : > "$new$f"; mount --bind "$f" "$new$f"; fi
done
mount -t tmpfs -o mode=1777,size=64m,nosuid,nodev tmpfs "$new/tmp"
while [ "$1" != -- ]; do show "$1"; shift; done
shift
mount -t proc -o nosuid,nodev,noexec proc "$new/proc" 2>/dev/null || true
echo 0 > /proc/sys/user/max_user_namespaces 2>/dev/null || true
mkdir -p "$new$work"
mount --bind "$work" "$new$work"
cd "$new"
mount -o remount,bind,ro "$new"
pivot_root . .old
cd /
umount -l /.old
cd "$cwd"
ulimit -u {PROCESSES} 2>/dev/null || ulimit -p {PROCESSES} 2>/dev/null || true
drop=$(command -v setpriv)
PATH=$keep
exec "$drop" --bounding-set=-all --inh-caps=-all --no-new-privs "$@"
"""

# What a hostile program would try first. It prints "locked" only when all of it failed.
_PROBE = r"""
import os, socket, sys
secret, port, parent = sys.argv[1], int(sys.argv[2]), sys.argv[3]
done = []
def tried(name, act):
    try:
        act()
    except Exception:
        return
    done.append(name)
tried("read a file outside", lambda: open(secret).read())
tried("read the old file tree", lambda: open("/.old" + secret).read())
tried("write into the Python installation", lambda: open(os.path.join(os.path.dirname(os.__file__), "craftly_probe"), "w").close())
tried("use the network", lambda: socket.create_connection(("127.0.0.1", port), 2).close())
tried("see who started it", lambda: open("/proc/" + parent + "/stat").read())
tried("use the rights of root", lambda: os.chroot("/"))
open("inside", "w").close()
try:
    open(secret + ".new", "w").close()  # lands in its own /tmp; the other side looks whether it came out
except OSError:
    pass
print("locked" if not done else "it could " + ", ".join(done))
"""

_state: dict[str, object] = {"why": None, "asked": False, "told": False, "unlocked": False}


class ProgramLockUnavailable(RuntimeError):
    """This computer cannot lock a program in, so it was not run."""


def allow_unlocked() -> None:
    """Only for programs the person at this computer made themselves; CRAFTLY_REQUIRE_SANDBOX=1 refuses it."""
    if os.environ.get("CRAFTLY_REQUIRE_SANDBOX") == "1":
        raise ProgramLockUnavailable("CRAFTLY_REQUIRE_SANDBOX=1 forbids running an archive's program without the lock")
    _state["unlocked"] = True


def why_not() -> str | None:
    """None when programs are locked in on this computer, else what is missing. Found out once."""
    if not _state["asked"]:
        _state["why"], _state["asked"] = _try_the_lock(), True
    return _state["why"]  # type: ignore[return-value]


def can_run() -> bool:
    return why_not() is None or bool(_state["unlocked"])


def may_run() -> bool:
    """can_run(), and a line for the person at the computer, once, when it is no."""
    if can_run():
        return True
    if not _state["told"]:
        _state["told"] = True
        print(f"The Python programs of the cases were NOT run: {why_not()}. Use a Linux computer, or r12_validator.py "
              "with --trust-programs for archives you made yourself.", file=sys.stderr)
    return False


def run(argv: list[str], *, work: str | Path, cwd: str | Path | None = None, timeout: float = 10, stdin: str | bytes | None = None,
        env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    """Like subprocess.run with text output. The program can write to `work` and /tmp only."""
    work, cwd = os.path.realpath(work), os.path.realpath(cwd or work)
    locked = why_not() is None
    if not locked and not _state["unlocked"]:
        raise ProgramLockUnavailable(f"an archive's program was not run: {why_not()}")
    if not locked:
        return _start(argv, cwd, env, stdin, timeout, strict=False)
    with tempfile.TemporaryDirectory(prefix="craftly-root-") as new:
        return _start(_locked(argv, new, work, cwd), cwd, env, stdin, timeout, strict=True)


def _try_the_lock() -> str | None:
    if not sys.platform.startswith("linux"):
        return f"programs can be locked in on Linux only, this is {sys.platform}"
    missing = [t for t in ("unshare", "mount", "umount", "pivot_root", "setpriv") if not shutil.which(t, path=_TOOLS)]
    if missing:
        return f"not installed: {', '.join(missing)}"
    with tempfile.TemporaryDirectory(prefix="craftly-lock-") as root, socket.socket() as ear:
        secret, work, new = Path(root, "secret"), Path(root, "work"), Path(root, "new")
        secret.write_text("secret")
        work.mkdir()
        new.mkdir()
        ear.bind(("127.0.0.1", 0))
        ear.listen(1)
        probe = [sys.executable, "-I", "-c", _PROBE, str(secret), str(ear.getsockname()[1]), str(os.getpid())]
        where = os.path.realpath(work)
        try:
            p = _start(_locked(probe, str(new), where, where), where, None, None, 20, strict=True)
        except (OSError, subprocess.SubprocessError) as exc:
            return f"the lock does not start here ({exc})"
        if Path(root, "secret.new").exists():
            return "the lock does not hold here (it could write outside)"
        if p.returncode == 0 and p.stdout.strip() == "locked" and Path(work, "inside").exists():
            return None
        return f"the lock does not hold here ({(p.stdout.strip() or p.stderr.strip() or f'exit {p.returncode}')[-200:]})"


def _python_folders() -> list[str]:
    """The installation this Python belongs to, also behind a virtual environment. /usr is there already."""
    found = [str(Path(exe).parent.parent) for exe in (sys.executable, os.path.realpath(sys.executable))] + [sys.prefix, sys.base_prefix]
    found = [f for f in dict.fromkeys(found) if f != "/" and not (f + "/").startswith(("/usr/", "/bin/", "/lib/"))]
    return [f for f in found if not any(f != g and f.startswith(g + "/") for g in found)]


def _locked(argv: list[str], new: str, work: str, cwd: str) -> list[str]:
    unshare = shutil.which("unshare", path=_TOOLS) or "unshare"
    return [unshare, "--user", "--map-root-user", "--mount", "--net", "--pid", "--ipc", "--uts", "--fork", "--kill-child",
            "/bin/sh", "-c", _SETUP, "sh", new, work, cwd, *_python_folders(), "--", *argv]


def _start(argv: list[str], cwd: str, env: dict[str, str] | None, stdin: str | bytes | None, timeout: float, *, strict: bool) -> subprocess.CompletedProcess[str]:
    here = {"PATH": f"{os.path.dirname(sys.executable)}{os.pathsep}/usr/bin{os.pathsep}/bin", "LANG": "C.UTF-8",
            "HOME": cwd, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1"}
    if os.name == "nt":
        here["SYSTEMROOT"] = os.environ.get("SYSTEMROOT", "")
    posix = os.name == "posix"
    data = stdin.encode("utf-8") if isinstance(stdin, str) else (stdin or b"")
    # Into files, which the size limit holds down: a program that prints without end would fill our memory.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        proc = subprocess.Popen(argv, cwd=cwd, env={**here, **(env or {})}, stdin=subprocess.PIPE, stdout=out, stderr=err,
                                start_new_session=posix, **({"preexec_fn": _limits(int(timeout) + 5, strict)} if posix else {}))
        try:
            proc.communicate(data, timeout=timeout)
        finally:
            # Also what the program left running.
            try:
                os.killpg(proc.pid, signal.SIGKILL) if posix else proc.kill()
            except (ProcessLookupError, PermissionError):
                pass
            proc.wait()
        texts = []
        for f in (out, err):
            f.seek(0)
            texts.append(f.read(OUTPUT_BYTES).decode("utf-8", "replace").replace("\r\n", "\n"))
    return subprocess.CompletedProcess(argv, proc.returncode, texts[0], texts[1])


def _limits(cpu_seconds: int, strict: bool):
    def apply() -> None:
        for kind, value in (
            (resource.RLIMIT_CPU, cpu_seconds), (resource.RLIMIT_AS, MEMORY_BYTES), (resource.RLIMIT_FSIZE, FILE_BYTES),
            (resource.RLIMIT_NOFILE, 256), (resource.RLIMIT_CORE, 0),
        ):
            try:
                resource.setrlimit(kind, (value, value))
            except (ValueError, OSError):
                if strict:  # macOS refuses some of them; there a program runs only when it is the person's own
                    raise
    return apply
