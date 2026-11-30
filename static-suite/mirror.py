"""Mirror a trusted TRAIN inbox into a private, read-only historical coverage index.

    python mirror.py TRAIN_DIRECTORY --store MIRROR_DIRECTORY
    python mirror.py TRAIN_DIRECTORY --store MIRROR_DIRECTORY --watch --interval 15

Use a dedicated empty store outside the inbox, separate from the author upload
store. Scans recurse into real directories, skip symlinks, and deduplicate ZIP
bytes while retaining every filename. They never modify inbox files. Unchanged
files use device, inode, size, modification and change times on a trusted local
filesystem. Read/archive errors are reported. A partial historical index may
include archives that failed current wire or diversity checks. It grants no
admission. Call current_store(root) to get (generation_path, status) together.
Use the returned status when reporting coverage. Stop watch mode with Ctrl-C.
"""
from __future__ import annotations

import argparse
from contextlib import closing, contextmanager
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import sqlite3
import stat
import sys
import tempfile
import time
import uuid

from archive_io import TOTAL, store_object
from screen import screen

MAX_PATHS = 100_000
MAX_ENTRIES = 1_000_000
GEN = re.compile(r"g-[a-f0-9]{32}")
SCHEMA = "craftly.training-directory-mirror.v1"


def _policy():
    h = hashlib.sha256()
    for name in ("mirror", "screen", "archive_io", "repairs", "structure", "v21_wire", "present_v21", "diversity"):
        h.update((Path(__file__).parent / (name + ".py")).read_bytes())
    return h.hexdigest()


POLICY = _policy()


def _write(path, obj):
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, prefix=".writing-", delete=False) as f:
        tmp = Path(f.name)
        try:
            json.dump(obj, f, allow_nan=False, separators=(",", ":"), sort_keys=True)
            f.write("\n")
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def current_store(mirror_root):
    """Return the pinned generation directory and its visibility/completeness status."""
    root = Path(mirror_root)
    pointer = root / "CURRENT.json"
    if not pointer.exists():
        return None, {"status":"uninitialized", "complete":False, "stale":False, "generation":None}
    status = json.loads(pointer.read_text(encoding="utf-8"))
    generation = status["generation"]
    if generation is None:
        return None, status
    if not isinstance(generation, str) or not GEN.fullmatch(generation):
        raise ValueError("invalid mirror generation pointer")
    path = root / "generations" / generation
    if path.is_symlink() or not path.is_dir():
        raise ValueError("mirror generation unavailable")
    return path, status


@contextmanager
def _writer(root):
    with (root / ".mirror-lock").open("a+b") as f:
        if os.name == "nt":
            import msvcrt
            if f.tell() == 0:
                f.write(b"x")
                f.flush()
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def _stamp(st):
    if os.name == "nt":
        # Windows scandir/Defender scans can lag st_dev/st_ino or touch st_ctime_ns after write.
        return [st.st_size, st.st_mtime_ns, st.st_mode]
    return [st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_mode]


def _list(source):
    if source.is_symlink() or not source.is_dir():
        raise ValueError("TRAIN inbox must be an available real directory")
    entries, symlinks, pending, visited = {}, 0, [source], 0
    while pending:
        folder = pending.pop()
        if folder.is_symlink() or not folder.resolve().is_relative_to(source):
            raise OSError("TRAIN directory changed while scanning")
        with os.scandir(folder) as walk:
            for item in walk:
                visited += 1
                if visited > MAX_ENTRIES:
                    raise ValueError("directory entry scan limit exceeded")
                path = folder / item.name
                if item.is_symlink():
                    symlinks += 1
                elif item.is_dir(follow_symlinks=False):
                    pending.append(path)
                elif item.name.lower().endswith(".zip"):
                    relative = path.relative_to(source).as_posix()
                    if len(entries) >= MAX_PATHS or len(relative) > 4096:
                        raise ValueError("TRAIN ZIP path or count exceeds mirror bounds")
                    stat_info = os.stat(path, follow_symlinks=False) if os.name == "nt" else item.stat(follow_symlinks=False)
                    entries[relative] = _stamp(stat_info)
    return entries, symlinks


def _read(source, label, expected):
    path = source / label
    size_idx = 0 if os.name == "nt" else 2
    if not stat.S_ISREG(expected[-1]) or not 0 < expected[size_idx] <= TOTAL:
        raise ValueError("not a regular nonempty ZIP within the 32 MiB limit")
    if path.is_symlink() or not path.resolve().is_relative_to(source):
        raise OSError("source path changed during scan")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    with os.fdopen(os.open(path, flags), "rb") as f:
        if _stamp(os.fstat(f.fileno())) != expected:
            raise OSError("source metadata changed before read")
        raw = f.read(expected[size_idx]+1)
        if len(raw) != expected[size_idx] or _stamp(os.fstat(f.fileno())) != expected:
            raise OSError("source changed during read")
    return raw


def _link(src, dest):
    if dest.exists():
        return
    try:
        os.link(src, dest)
    except OSError:
        # Some filesystems disable hard links. Both paths are in the private store.
        shutil.copyfile(src, dest)


def _copy_index(previous, stage):
    src = previous / "diversity.sqlite"
    if src.exists():
        with closing(sqlite3.connect(src.as_uri()+"?mode=ro", uri=True)) as old:
            with closing(sqlite3.connect(stage/"diversity.sqlite")) as new:
                old.backup(new)
    prior_candidates = previous / "candidates"
    if prior_candidates.is_dir():
        for p in prior_candidates.glob("*.zip"):
            _link(p, stage / "candidates" / p.name)


def _summary(result):
    answer = {k:result[k] for k in ("decision","code","batch_id","case_count","role_row_count",
                                     "candidate_sha256","historical_wire_issues","reasons") if k in result}
    answer["indexed"] = result["decision"] in {"BASELINED","EXISTING"}
    return answer


def _clean(root, keep):
    # Current + previous allow overlapping readers. Also retain recently published
    # generations for ten minutes so paged queries can finish a pinned snapshot.
    cutoff = time.time() - 600
    for path in (root/"generations").iterdir():
        if (path.name not in keep and GEN.fullmatch(path.name) and path.is_dir()
                and not path.is_symlink() and path.stat().st_mtime < cutoff):
            shutil.rmtree(path)


def _snapshot(source, root, previous, prior_status):
    names, skipped = _list(source)
    old = json.loads((previous/"INVENTORY.json").read_text(encoding="utf-8")) if previous else {}
    prior = old.get("files", {})
    same_policy = old.get("policy") == POLICY
    if (same_policy and prior_status["status"] in {"complete","partial"} and not old.get("read_errors")
            and old.get("skipped_symlinks") == skipped and names == {k:v["stamp"] for k,v in prior.items()}):
        return dict(prior_status, changed=False)

    generation = "g-" + uuid.uuid4().hex
    generations = root / "generations"
    stage = Path(tempfile.mkdtemp(prefix=".building-", dir=generations))
    try:
        for name in ("originals", "candidates"):
            (stage/name).mkdir()
        files, by_hash, read_errors = {}, {}, {}
        for label, stamp in sorted(names.items()):
            previous_file = prior.get(label, {})
            key = previous_file.get("sha256") if previous_file.get("stamp") == stamp else None
            record = files[label] = {"stamp":stamp}
            if key and previous and (previous/"originals"/(key+".zip")).is_file():
                _link(previous/"originals"/(key+".zip"), stage/"originals"/(key+".zip"))
            else:
                try:
                    data = _read(source, label, stamp)
                except (OSError, ValueError) as exc:
                    read_errors[label] = record["error"] = str(exc)[:300]
                    continue
                key = hashlib.sha256(data).hexdigest()
                if not (stage/"originals"/(key+".zip")).exists():
                    if previous and (previous/"originals"/(key+".zip")).is_file():
                        _link(previous/"originals"/(key+".zip"), stage/"originals"/(key+".zip"))
                    else:
                        store_object(stage/"originals", data)
            record["sha256"] = key
            by_hash.setdefault(key, []).append(label)

        # Every current original is now present, including exact nested ZIP twins.
        old_results = old.get("archives", {})
        incremental = previous is not None and same_policy and old_results.keys() <= by_hash.keys()
        if incremental:
            _copy_index(previous, stage)
        results = {}
        for key in sorted(by_hash):
            if incremental and old_results.get(key, {}).get("indexed"):
                results[key] = old_results[key]
                continue
            result = screen((stage/"originals"/(key+".zip")).read_bytes(), stage, mode="baseline")
            if result.get("http_status", 500) >= 500:
                raise RuntimeError("historical indexing worker unavailable")
            results[key] = _summary(result)
        check_names, check_skipped = _list(source)
        if (check_names, check_skipped) != (names, skipped):
            raise OSError("TRAIN contents changed during scan; snapshot was not published")

        unindexed = [{"sha256":key, "paths":by_hash[key], "code":r["code"],
                      "reasons":r.get("reasons", [])} for key,r in results.items() if not r["indexed"]]
        complete = not (unindexed or read_errors)
        status = dict(generation=generation, status="complete" if complete else "partial",
                      complete=complete, stale=False, zip_paths=len(files), unique_archives=len(results),
                      indexed_archives=sum(r["indexed"] for r in results.values()),
                      distinct_indexed_candidates=len({r["candidate_sha256"] for r in results.values()
                                                       if r["indexed"]}),
                      historical_wire_holds=sum(bool(r.get("historical_wire_issues")) for r in results.values()),
                      duplicate_paths=sum(len(paths)-1 for paths in by_hash.values()),
                      skipped_symlinks=skipped, read_errors=read_errors, unindexed=unindexed,
                      added_paths=len(files.keys()-prior.keys()), removed_paths=len(prior.keys()-files.keys()),
                      replaced_paths=sum(files[k].get("sha256") != prior[k].get("sha256")
                                         for k in files.keys() & prior.keys()),
                      scan_method="incremental" if incremental else "rebuild", scanned_at_unix=int(time.time()))
        inventory = dict(schema=SCHEMA,policy=POLICY,files=files,archives=results,
                         skipped_symlinks=skipped,read_errors=read_errors)
        _write(stage/"INVENTORY.json", inventory)
        _write(stage/"STATUS.json", status)
        os.rename(stage, generations/generation)
        _write(root/"CURRENT.json", status)
        try:
            _clean(root, {generation, prior_status.get("generation")})
        except OSError:
            # Index publication has succeeded. A later scan can retry housekeeping.
            pass
        return dict(status, changed=True)
    finally:
        if stage.exists():
            shutil.rmtree(stage)


def scan(directory, mirror_root):
    """Snapshot the explicit inbox. Concurrent writers fail closed."""
    directory, mirror_root = Path(directory), Path(mirror_root)
    if directory.is_symlink() or mirror_root.is_symlink():
        raise ValueError("supply real TRAIN and mirror directories")
    source, root = directory.resolve(), mirror_root.resolve()
    if source.is_relative_to(root) or root.is_relative_to(source):
        raise ValueError("TRAIN inbox and mirror store must be disjoint")
    root.mkdir(parents=True, exist_ok=True)
    with _writer(root):
        marker = root / "MIRROR.json"
        config = {"schema":SCHEMA, "directory":str(source)}
        if marker.exists():
            if json.loads(marker.read_text(encoding="utf-8")) != config:
                raise ValueError("store already belongs to another mirror")
        else:
            if any(p.name != ".mirror-lock" for p in root.iterdir()):
                raise ValueError("select a dedicated empty mirror store, separate from the author upload store")
            _write(marker, config)
        (root/"generations").mkdir(exist_ok=True)
        previous, prior_status = current_store(root)
        try:
            return _snapshot(source, root, previous, prior_status)
        except (OSError, ValueError, TypeError, sqlite3.Error, RuntimeError) as exc:
            status = dict(prior_status, status="unavailable", complete=False, stale=previous is not None,
                          error=str(exc)[:400] or type(exc).__name__, attempted_at_unix=int(time.time()))
            _write(root/"CURRENT.json", status)
            return dict(status, changed=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--store", required=True, type=Path)
    parser.add_argument("--watch", action="store_true")
    parser.add_argument("--interval", type=float, default=15.0, metavar="SECONDS")
    args = parser.parse_args()
    if not math.isfinite(args.interval) or args.interval <= 0:
        parser.error("--interval must be finite and positive")
    first = True
    try:
        while True:
            state = scan(args.directory, args.store)
            if first or state.get("changed"):
                print(json.dumps(state, ensure_ascii=True, allow_nan=False), flush=True)
            first = False
            if not args.watch:
                return 0 if state["complete"] else 2
            time.sleep(args.interval)
    except KeyboardInterrupt:
        return 0
    except (OSError, ValueError, RuntimeError, sqlite3.Error) as exc:
        print(json.dumps({"status":"error","complete":False,"error":str(exc)[:400]}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
