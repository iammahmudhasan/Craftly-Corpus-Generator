"""Section O10 of the prompt: the checker it carries, the downloadable copy, and what they catch."""

import io
import json
import re
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

import build_corpus_check
import corpus_check
import r12_validator
from prompt_examples import PROMPT_NAME, example_files

HERE = Path(__file__).resolve().parent
PROMPT = (HERE.parent / "public" / PROMPT_NAME).read_text(encoding="utf-8")
FILES = example_files(PROMPT)
SIZE = "it must be 200-800 KB"  # the example batch is small on purpose


def block(name: str) -> str:
    return re.search(rf"^```python {re.escape(name)}\n(.*?)^```$", PROMPT, re.M | re.S).group(1)


def problems(raw: bytes) -> list[str]:
    return [f"{w}: {y}" for w, y in corpus_check.check_zip(raw) if SIZE not in y]


def finished(change=None, edit_files=None) -> bytes:
    """The example batch as an AI leaves it in work/: nothing computed yet. finish() must complete it."""
    files = dict(FILES)
    cases = [json.loads(x) for x in files["cases.jsonl"].splitlines()]
    for c in cases:
        for q in c["passages"] + c["citations"]:
            q.pop("char_start"), q.pop("char_end")
        for m in c["messages"]:
            if m.pop("execution_receipt", None):
                m["content"] = "?"
        for k in ("hypotheses", "noise"):
            if not c[k]:
                del c[k]
    if change:
        change({c["case_id"]: c for c in cases})
    man = json.loads(files["manifest.json"])
    for k in ("sha256", "case_count", "format_version", "contract", "target_mix_tag"):
        del man[k]
    files["cases.jsonl"] = "".join(json.dumps(c, ensure_ascii=False) + "\n" for c in cases)
    files["manifest.json"] = json.dumps(man)
    if edit_files:
        edit_files(files)
    with tempfile.TemporaryDirectory() as td:
        for p, t in files.items():
            dest = Path(td, "work", p)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(t, encoding="utf-8", newline="\n")
        corpus_check.finish(str(Path(td, "work")), str(Path(td, "corpus.zip")))
        return Path(td, "corpus.zip").read_bytes()


class Copies(unittest.TestCase):
    def test_prompt_and_download_hold_the_current_checker(self):
        self.assertEqual(block("corpus_check.py"), (HERE / "corpus_check.py").read_text(encoding="utf-8"))
        self.assertEqual(build_corpus_check.OUT.read_text(encoding="utf-8"), build_corpus_check.bundle(),
                         "run python3 -I static-suite/build_corpus_check.py")
        self.assertEqual(PROMPT, (HERE.parent / PROMPT_NAME).read_text(encoding="utf-8"))

    def test_the_get_checker_program_finds_it_in_the_attached_prompt(self):
        with tempfile.TemporaryDirectory() as td:
            Path(td, "in").mkdir()
            Path(td, "in", "prompt (1).md").write_text(PROMPT, encoding="utf-8")
            code = block("get_checker.py").replace('(".", "/mnt", "/home", "/tmp")', '(".",)')
            run = lambda: subprocess.run([sys.executable, "-I", "-c", code], cwd=td, capture_output=True, text=True, check=True).stdout
            self.assertEqual(run(), "ready\n")
            self.assertEqual(Path(td, "corpus_check.py").read_text(encoding="utf-8"), block("corpus_check.py"))
            Path(td, "in", "corpus_check (2).py").write_bytes(build_corpus_check.OUT.read_bytes())
            run()  # the complete gate wins over the copy in the prompt
            self.assertEqual(Path(td, "corpus_check.py").read_bytes(), build_corpus_check.OUT.read_bytes())

    def test_download_runs_the_whole_gate_and_names_each_case(self):
        env = {"__name__": "bundle"}
        exec(compile(build_corpus_check.bundle(), "corpus_check.py", "exec"), env)
        self.assertEqual(env["full_check"](finished()), [])
        broken = finished(lambda c: [c[i].update(skill="search") for i in ("ref-srq-01", "ref-state-02")])
        self.assertEqual({w for w, _ in env["full_check"](broken)}, {"ref-srq-01", "ref-state-02"})


class Checks(unittest.TestCase):
    def test_finish_completes_the_example_and_the_gate_accepts_it(self):
        raw = finished()
        self.assertEqual(problems(raw), [])
        res = r12_validator.validate_r12_zip_bytes(raw)
        self.assertTrue(res["ok"], res["defects"])

    def test_finish_drops_the_files_of_a_dropped_case(self):
        raw = finished(edit_files=lambda f: f.update({"exhibits/gone-01/w1.txt": "old page\n"}))
        self.assertEqual(problems(raw), [])

    def test_finish_writes_an_honest_review_and_keeps_a_persons(self):
        def change(c):
            c["ref-srq-01"].pop("review")
            c["ref-srq-02"]["review"] = {"reviewer": "reader-7", "date": "2026-12-24", "verdict": "approved"}
        raw = finished(change)
        self.assertEqual(problems(raw), [])
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            who = {c["case_id"]: c["review"]["reviewer"] for c in map(json.loads, z.read("cases.jsonl").decode().splitlines())}
        self.assertEqual(who.pop("ref-srq-02"), "reader-7")
        self.assertEqual(set(who.values()), {"craftly-auto-check"})

    def test_the_result_is_marked_in_the_zip(self):
        raw = finished()
        for passed, word in ((True, "pass"), (False, "fail")):
            marked = corpus_check.stamp(raw, passed)
            self.assertEqual(problems(marked), [])
            with zipfile.ZipFile(io.BytesIO(marked)) as z:
                self.assertEqual(json.loads(z.read("manifest.json"))["checker"]["result"], word)
            self.assertEqual(corpus_check.stamp(marked, passed), corpus_check.stamp(marked, passed))

    def test_every_problem_is_listed_at_once(self):
        def change(c):
            c["ref-srq-01"]["passages"] = "p1"
            c["ref-srq-02"]["facts"][0]["status"] = "supported"
            c["ref-hold-01"]["rights_status"] = ""
            c["ref-hold-02"].pop("approach_why")
            c["ref-state-01"]["review"] = {"reviewer": "reader-7", "date": "2026-12-24", "verdict": "needs_fix"}
            c["ref-ask-01"]["fork"]["extra"] = 1
            c["ref-resume-01"]["obligations"] = []
            c["ref-explain-02"]["check"] = {"type": "numeric", "value": 1}
            c["ref-chain-01"]["exhibits"][0]["kind"] = "doc"
        found = {p.split(":")[0] for p in problems(finished(change))}
        self.assertLessEqual({"ref-srq-01", "ref-srq-02", "ref-hold-01", "ref-hold-02", "ref-state-01", "ref-ask-01",
                              "ref-resume-01", "ref-explain-02", "ref-chain-01"}, found)

    def test_a_number_nobody_showed_is_refused_in_any_turn(self):
        def change(c):
            c["ref-resume-02"]["messages"][-1]["content"] += " ১২ মাসে ৯৮৭৬৫ টাকা।"
        self.assertTrue(any("98765" in p for p in problems(finished(change))))

    def test_manifest_and_library(self):
        def strip(f):
            man = json.loads(f["manifest.json"])
            for k in ("licence", "authors", "tools_used", "rights_status"):
                del man[k]
            f["manifest.json"] = json.dumps(man)
            f["library/index.json"] = json.dumps({"documents": [{"doc_id": "d1", "path": "library/d1.txt"}]})
            f["library/d1.txt"] = "A page.\n"
        text = "\n".join(problems(finished(edit_files=strip)))
        for word in ("licence", "authors", "tools_used", "rights_status", "version", "issued_at"):
            self.assertIn(word, text)

    def test_the_team_is_not_a_tool(self):
        team = [{"name": "Developed by Craftly's Development Team", "purpose": "drafting"}]
        def change(c):
            c["ref-srq-01"]["tools_used"] = team
        def manifest(f):
            f["manifest.json"] = json.dumps({**json.loads(f["manifest.json"]), "tools_used": team})
        self.assertEqual(sum("names the team" in t for t in problems(finished(change, edit_files=manifest))), 2)

    def test_advice_never_blocks(self):
        def change(c):
            c["ref-explain-02"]["conflicts"] = [{"conflict_id": "cf1", "topic": "nothing"}]
        raw = finished(change)
        self.assertEqual(problems(raw), [])
        self.assertTrue(any("nothing disagrees" in t for t in corpus_check.advice(raw)))

    def test_rules_the_website_has_and_the_checker_lacked(self):
        def change(c):
            c["ref-srq-01"]["answer_span"][0]["quote"] = "not the page"
            for e in c["ref-srq-02"]["exhibits"]:
                e["invented"], e["source_url"] = True, "https://a.example/p"
            c["ref-state-01"]["split"] = "sealed"
            c["ref-state-01"]["answer"] = "x" * 201
        text = "\n".join(problems(finished(change)))
        for words in ("answer_span.quote is not", "that page must be real", "sealed case is one exact value"):
            self.assertIn(words, text)

    def test_tool_calls_without_a_word_of_reasoning(self):
        def mute(cases):
            for c in cases.values():
                for m in c["messages"]:
                    if m.get("tool_calls"):
                        m["content"] = ""
                        m.pop("reasoning_content", None)
        self.assertTrue(any("short sentence of reasoning" in p for p in problems(finished(mute))))

    def test_advice_names_what_the_newest_archives_lack(self):
        def change(c):
            c["ref-resume-01"]["messages"][-1]["content"] = "মোট ৭৫০০, মানে 7500 টাকা।"
            c["ref-resume-01"]["language"] = "bn"
            page = next(e for e in c["ref-srq-01"]["exhibits"] if e["invented"] is False)
            for cid in ("ref-hold-01", "ref-hold-02", "ref-state-01", "ref-ask-01"):
                c[cid]["exhibits"].append({**page, "exhibit_id": "again", "source_url": "https://en.wikipedia.org/wiki/Tide"})
        raw = finished(change)
        text = "\n".join(corpus_check.advice(raw))
        for words in ("answer after the break", "mixes 0-9", "4 cases use the page", "are Wikipedia"):
            self.assertIn(words, text)

    def test_unusual_calc_results_print_like_the_gate(self):
        for expr, want in (("round(2.675, 2)", "2.68"), ("round(2.5)", "2"), ("400 * 1.15", "460"), ("(1800*28+4500)*12", "658800")):
            self.assertEqual(corpus_check.calc_text(corpus_check.calc(expr)), want)


if __name__ == "__main__":
    unittest.main()
