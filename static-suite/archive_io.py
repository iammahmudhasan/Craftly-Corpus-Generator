"""Bounded V21 ZIP intake. Member data stays in memory and is never extracted."""
from __future__ import annotations

import hashlib
import io
import json
import os
from pathlib import Path
import stat
import tempfile
import unicodedata
import zipfile

TOTAL = 32 << 20
MEMBER = 8 << 20
MEMBERS = 4096
ROOTS = {"MANIFEST.json", "CASES.jsonl", "ROLE-CANDIDATES.jsonl", "coverage.json"}


class IntakeError(ValueError):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_file(path):
    with Path(path).open("rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= TOTAL:
            raise IntakeError("input must be a regular ZIP of at most 32 MiB")
        raw = stream.read(TOTAL + 1)
    if len(raw) != info.st_size:
        raise IntakeError("input changed during read")
    return raw


def store_object(folder, data):
    """Create once; an existing object must match. Safe to retry after a crash."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    name = folder / (digest(data) + ".zip")
    if name.exists():
        if read_file(name) != data:
            raise IntakeError("object storage integrity mismatch")
        return name
    with tempfile.NamedTemporaryFile(dir=folder, prefix=".partial-", delete=False) as f:
        tmp = Path(f.name)
    try:
        with tmp.open("wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        try:
            os.link(tmp, name)
        except FileExistsError:
            if read_file(name) != data:
                raise IntakeError("concurrent object storage integrity mismatch")
        if os.name != "nt":
            directory = os.open(folder, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
    finally:
        tmp.unlink(missing_ok=True)
    return name


def read_members(raw, known_originals=None):
    """Allow a harmless outer folder, exact twins, and independently retained nested ZIPs."""
    files, events = {}, []
    names, directories = {}, set()
    if not 0 < len(raw) <= TOTAL:
        raise IntakeError("compressed ZIP size outside V21 bounds")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        entries = z.infolist()
        if not 0 < len(entries) <= MEMBERS:
            raise IntakeError("ZIP member count outside V21 bounds")
        total = sum(i.file_size for i in entries)
        if total > TOTAL or any(i.file_size > MEMBER for i in entries):
            raise IntakeError("expanded ZIP exceeds V21 bounds")
        for i in entries:
            path = i.filename.rstrip("/") if i.is_dir() else i.filename
            parts = path.split("/")
            if (len(parts) > 64 or len(path.encode("utf-8")) > 4096 or i.orig_filename != i.filename or (i.is_dir() and i.filename != path + "/")
                    or any(p in ("", ".", "..") or ":" in p or "\\" in p
                           or any(ord(c) < 32 or ord(c) == 127 for c in p) for p in parts)):
                raise IntakeError("invalid ZIP member path")
            if i.flag_bits & 1 or i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                raise IntakeError("unsupported ZIP encoding")
            for prefix in range(1, len(parts)+1):
                subpath = "/".join(parts[:prefix])
                folded = unicodedata.normalize("NFC", subpath).casefold()
                if names.setdefault(folded, subpath) != subpath:
                    raise IntakeError("ambiguous path spelling")
                if prefix < len(parts):
                    directories.add(subpath)
            mode = stat.S_IFMT(i.external_attr >> 16)
            if i.is_dir():
                if mode not in (0, stat.S_IFDIR) or i.file_size:
                    raise IntakeError("invalid directory entry")
                directories.add(path)
                events.append({"level":"repair","rule":"omit_empty_directory_entry","member":path})
                continue
            if mode not in (0, stat.S_IFREG) or i.external_attr & 16:
                raise IntakeError("member must be a regular file")
            with z.open(i) as member:
                data = member.read(i.file_size + 1)
            if len(data) != i.file_size:
                raise IntakeError("incomplete archive member")
            if path in files:
                if files[path] != data:
                    raise IntakeError("conflicting duplicate ZIP member: " + path)
                events.append({"level":"repair","rule":"collapse_identical_member","member":path,
                               "sha256":digest(data)})
            else:
                files[path] = data
    if directories.intersection(files):
        raise IntakeError("file/directory collision")
    if "MANIFEST.json" not in files:
        candidates = [p[:-len("MANIFEST.json")] for p in files if p.endswith("/MANIFEST.json")]
        if len(candidates) == 1 and all(p.startswith(candidates[0]) for p in files):
            prefix = candidates[0]
            files = {p[len(prefix):]:data for p,data in files.items()}
            events.append({"level":"repair","rule":"remove_shared_folder","folder":prefix})
    if not ROOTS <= files.keys():
        raise IntakeError("missing V21 root members")
    nested = [p for p in files if p.lower().endswith(".zip")]
    if nested:
        manifest = json.loads(files["MANIFEST.json"])
        declared = {r["path"] for r in manifest["files"]}
        for p in nested:
            body = files[p]
            key = digest(body)
            stored = Path(known_originals) / (key + ".zip") if known_originals else None
            if p in declared or "/" in p or not stored or not stored.is_file() or read_file(stored) != body:
                raise IntakeError("nested ZIP requires separate original custody and review: " + p)
            del files[p]
            events.append({"level":"repair","rule":"detach_verified_nested_twin","member":p,"sha256":key})
    return files, events


def canonical_zip(members):
    if len(members) > MEMBERS or sum(map(len, members.values())) > TOTAL:
        raise IntakeError("repaired package exceeds V21 bounds")
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name in sorted(members):
            content = members[name]
            if len(content) > MEMBER:
                raise IntakeError("repaired member exceeds V21 bounds")
            info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o600) << 16
            z.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
    raw = out.getvalue()
    if len(raw) > TOTAL:
        raise IntakeError("repaired compressed ZIP exceeds V21 bounds")
    return raw
