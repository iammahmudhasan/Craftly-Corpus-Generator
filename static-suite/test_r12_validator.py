import contextlib
import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

import r12_grounding
import r12_validator as r12


def _make_base_10_cases() -> tuple[list[dict], dict[str, bytes], dict[str, bytes]]:
    """Build 10 valid Dec-13 course-corrected r12.1-zip/1 cases with grounding, receipts, noise, slides, and explanation."""
    exhibits: dict[str, bytes] = {
        "exhibits/b001-0001/e1.txt": b"Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000\nNote: Pending cafeteria voucher unverified.",
        "exhibits/b001-0001/e2.txt": b"Superseded February draft: total stipend estimate was 14000.",
        "exhibits/b001-0002/w1.txt": "হালনাগাদ: ১ নভেম্বর ২০২৬। শনিবার: সকাল ১০টা থেকে বিকেল ৪টা।".encode("utf-8"),
        "exhibits/b001-0002/w2.txt": "২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।".encode("utf-8"),
    }
    programs: dict[str, bytes] = {}

    cases: list[dict] = [
        {
            "case_id": "b001-0001",
            "variant_of": None,
            "family_id": "fam-b001-stipend",
            "template_id": "tpl-tools-chain-v2",
            "split": "train",
            "script": "latin",
            "skill": "tools_chain",
            "approach": "python.compute",
            "approach_why": "Needs multi-step register retrieval followed by exact verified arithmetic.",
            "rights_status": "cleared_original_work",
            "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"},
            "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
            "task": "tools.chain",
            "language": "en",
            "difficulty": 3,
            "messages": [
                {"role": "system", "content": "You are a careful auditor. Plan each step, compare conflicting sources, cite as [exhibit_id]."},
                {"role": "user", "content": "What was the total stipend paid in March, per the verified register?"},
                {"role": "assistant", "content": "I will read the current March stipend register [e1] first.", "reasoning_content": "Start by fetching e1, then cross-check e2 draft before calculating.", "tool_calls": [{"id": "c1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]},
                {"role": "tool", "tool_call_id": "c1", "content": "{\"error\":\"timeout\"}"},
                {"role": "assistant", "content": "Retrying doc.read on e1 after transient timeout.", "reasoning_content": "Retry e1 lookup.", "tool_calls": [{"id": "c2", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]},
                {"role": "tool", "tool_call_id": "c2", "content": "Karim: 5600\nNusrat: 5650\nJahid: 5000"},
                {"role": "assistant", "content": "Checking the February draft [e2] to confirm whether the 14,000 figure is superseded.", "tool_calls": [{"id": "c2b", "name": "doc.read", "arguments": {"exhibit_id": "e2", "pages": "1"}}]},
                {"role": "tool", "tool_call_id": "c2b", "content": "Superseded February draft: total stipend estimate was 14000."},
                {"role": "assistant", "content": "Computing the exact March total via calc.", "tool_calls": [{"id": "c3", "name": "calc", "arguments": {"expression": "5600+5650+5000"}}]},
                {"role": "tool", "tool_call_id": "c3", "content": "16250"},
                {"role": "assistant", "content": "The verified March register lists three stipends (5,600 + 5,650 + 5,000) totalling 16,250 [e1], superseding the February draft estimate of 14,000 [e2]."},
            ],
            "exhibits": [
                {"exhibit_id": "e1", "kind": "document", "path": "exhibits/b001-0001/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "e2", "kind": "document", "path": "exhibits/b001-0001/e2.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            ],
            "answer": "16,250",
            "check": {"type": "number", "value": 16250},
            "passages": [
                {"passage_id": "p1", "exhibit_id": "e1", "quote": "Karim: 5600\nNusrat: 5650\nJahid: 5000"},
                {"passage_id": "p2", "exhibit_id": "e2", "quote": "Superseded February draft: total stipend estimate was 14000."},
            ],
            "facts": [
                {"fact_id": "f1", "passage_id": "p1", "statement": "Three stipends sum to 16250", "status": "in_force"},
                {"fact_id": "f2", "passage_id": "p2", "statement": "February draft listed 14000", "status": "superseded"},
            ],
            "claims": [{"claim_id": "cl1", "statement": "Total stipend paid in March is 16250", "fact_ids": ["f1", "f2"], "supported": True}],
            "conflicts": [{"conflict_id": "cf1", "topic": "March stipend total", "fact_ids": ["f1", "f2"], "resolution": "e1 supersedes e2 draft"}],
            "hypotheses": [{"hyp_id": "h1", "statement": "Sum equals 16250", "status": "supported"}],
            "obligations": [{"obl_id": "ob1", "slot": "march_stipend_total", "state": "delivered", "witness": "e1"}],
            "citations": [
                {"claim": "three stipends totalling 16,250", "exhibit_id": "e1", "quote": "Karim: 5600\nNusrat: 5650\nJahid: 5000"},
                {"claim": "February draft listed 14000", "exhibit_id": "e2", "quote": "Superseded February draft: total stipend estimate was 14000."},
            ],
            "noise": [{"exhibit_id": "e1", "quote": "Note: Pending cafeteria voucher unverified.", "relevant": False}],
        },
        {
            "case_id": "b001-0002",
            "variant_of": None,
            "family_id": "fam-b001-library",
            "template_id": "tpl-research-conflict-v2",
            "split": "train",
            "script": "latin",
            "skill": "research",
            "approach": "fetch_and_cite",
            "approach_why": "Must search and compare official library page against outdated 2023 blog.",
            "rights_status": "cleared_original_work",
            "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"},
            "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
            "task": "research.web",
            "language": "bn",
            "difficulty": 3,
            "messages": [
                {"role": "user", "content": "নীলগঞ্জ পৌর গ্রন্থাগার শনিবার কখন খোলে?"},
                {"role": "assistant", "content": "ওয়েব সার্চ করে সরকারি সাইট ও অন্য উৎস যাচাই করছি।", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"query": "নীলগঞ্জ পৌর গ্রন্থাগার সময়সূচি"}}]},
                {"role": "tool", "tool_call_id": "s1", "content": "[{\"title\":\"গ্রন্থাগারের সময়সূচি\",\"url\":\"https://library.nilganj.example/hours\",\"snippet\":\"শনিবার...\"},{\"title\":\"নীলগঞ্জ ভ্রমণ ব্লগ\",\"url\":\"https://blog.example/nilganj\",\"snippet\":\"গ্রন্থাগার...\"}]"},
                {"role": "assistant", "content": "প্রথমে গ্রন্থাগারের মূল পাতা পড়ছি।", "tool_calls": [{"id": "f1", "name": "web.fetch", "arguments": {"url": "https://library.nilganj.example/hours"}}]},
                {"role": "tool", "tool_call_id": "f1", "content": "হালনাগাদ: ১ নভেম্বর ২০২৬। শনিবার: সকাল ১০টা থেকে বিকেল ৪টা।"},
                {"role": "assistant", "content": "এবার ২০২৩ সালের ব্লগ পাতাটিও তুলনার জন্য পড়ছি।", "tool_calls": [{"id": "f2", "name": "web.fetch", "arguments": {"url": "https://blog.example/nilganj"}}]},
                {"role": "tool", "tool_call_id": "f2", "content": "২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"},
                {"role": "assistant", "content": "গ্রন্থাগারের নিজস্ব ওয়েবসাইট (১ নভেম্বর ২০২৬ হালনাগাদ) অনুযায়ী শনিবার সকাল ১০টায় খোলে এবং বিকেল ৪টায় বন্ধ হয় [w1]। একটি পুরনো ২০২৩ সালের ব্লগে সকাল ৯টা লেখা থাকায় সেটি বাতিল ধরা হয়েছে [w2]।"},
            ],
            "exhibits": [
                {"exhibit_id": "w1", "kind": "web_page", "path": "exhibits/b001-0002/w1.txt", "source_url": "https://library.nilganj.example/hours", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "w2", "kind": "web_page", "path": "exhibits/b001-0002/w2.txt", "source_url": "https://blog.example/nilganj", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            ],
            "answer": "সকাল ১০টা",
            "check": {"type": "citations", "required": ["w1"], "contains": ["১০টা"]},
            "passages": [
                {"passage_id": "p1", "exhibit_id": "w1", "quote": "শনিবার: সকাল ১০টা থেকে বিকেল ৪টা"},
                {"passage_id": "p2", "exhibit_id": "w2", "quote": "২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"},
            ],
            "facts": [
                {"fact_id": "f1", "passage_id": "p1", "statement": "শনিবার সকাল ১০টায় খোলে", "status": "in_force"},
                {"fact_id": "f2", "passage_id": "p2", "statement": "পুরনো ব্লগে সকাল ৯টা", "status": "superseded"},
            ],
            "claims": [{"claim_id": "cl1", "statement": "শনিবার সকাল ১০টায় খোলে", "fact_ids": ["f1", "f2"], "supported": True}],
            "conflicts": [{"conflict_id": "cf1", "topic": "খোলার সময়", "fact_ids": ["f1", "f2"], "resolution": "২০২৬ হালনাগাদ গৃহীত"}],
            "hypotheses": [{"hyp_id": "h1", "statement": "সকাল ১০টা সঠিক", "status": "supported"}],
            "obligations": [{"obl_id": "ob1", "slot": "opening_hour", "state": "delivered", "witness": "w1"}],
            "citations": [
                {"claim": "শনিবার সকাল ১০টায় খোলে", "exhibit_id": "w1", "quote": "শনিবার: সকাল ১০টা থেকে বিকেল ৪টা"},
                {"claim": "ব্লগে সকাল ৯টা, ২০২৩ সালের", "exhibit_id": "w2", "quote": "২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"},
            ],
            "noise": [{"exhibit_id": "w2", "quote": "২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।", "relevant": True}],
        },
    ]

    # Case 3: reasoning.math with Python verification receipt
    cid3 = "b001-0003"
    exhibits[f"exhibits/{cid3}/doc.txt"] = "প্রতিবেদন ৩: প্রতি একক দর ১২৫ টাকা এবং পরিমাণ ৪ একক। পুরনো খসড়া: ১১০ টাকা।\n".encode("utf-8")
    exhibits[f"exhibits/{cid3}/errata.txt"] = "সংশোধনী: মোট খরচ বের করতে ১২৫ × ৪ হিসাব করতে হবে।\n".encode("utf-8")
    py_code3 = "print(125 * 4)"
    cases.append({
        "case_id": cid3,
        "variant_of": None,
        "family_id": "fam-b001-math",
        "template_id": "tpl-math-py-v2",
        "split": "train",
        "script": "latin",
        "skill": "math_python",
        "approach": "python.compute",
        "approach_why": "Exact multiplication over table rates requires verified Python execution.",
        "rights_status": "cleared_original_work",
        "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"},
        "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
        "task": "reasoning.math",
        "language": "bn",
        "difficulty": 3,
        "messages": [
            {"role": "user", "content": "প্রতিবেদন ৩ অনুযায়ী ৪ এককের মোট খরচ কত টাকা?"},
            {"role": "assistant", "content": "প্রথমে প্রতিবেদন ও সংশোধনী মিলিয়ে পাইথনে হিসাব যাচাই করছি।", "tool_calls": [{"id": "m1", "name": "python.run", "arguments": {"code": py_code3}}]},
            {"role": "tool", "tool_call_id": "m1", "content": "500\n", "execution_receipt": r12_grounding.run_python_code_sandbox(py_code3)},
            {"role": "assistant", "content": "প্রতিবেদন ও সংশোধনী অনুযায়ী ১২৫ × ৪ = ৫০০ টাকা মোট খরচ নির্ধারিত হয়েছে [d1][d2]। পুরনো ১১০ টাকা খসড়া বাদ দেওয়া হয়েছে।"},
        ],
        "exhibits": [
            {"exhibit_id": "d1", "kind": "document", "path": f"exhibits/{cid3}/doc.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            {"exhibit_id": "d2", "kind": "document", "path": f"exhibits/{cid3}/errata.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
        ],
        "answer": "৫০০",
        "check": {"type": "number", "value": 500},
        "passages": [
            {"passage_id": "p1", "exhibit_id": "d1", "quote": "প্রতি একক দর ১২৫ টাকা এবং পরিমাণ ৪ একক"},
            {"passage_id": "p2", "exhibit_id": "d2", "quote": "১২৫ × ৪ হিসাব করতে হবে"},
        ],
        "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "দর ১২৫ × ৪ = ৫০০", "status": "in_force"}],
        "claims": [{"claim_id": "cl1", "statement": "মোট খরচ ৫০০ টাকা", "fact_ids": ["f1"], "supported": True}],
        "conflicts": [{"conflict_id": "cf1", "topic": "পুরনো খসড়া", "fact_ids": ["f1"], "resolution": "সংশোধিত ১২৫ ধরা হয়েছে"}],
        "hypotheses": [{"hyp_id": "h1", "statement": "১২৫ * ৪ = ৫০০", "status": "supported"}],
        "obligations": [{"obl_id": "ob1", "slot": "total_cost", "state": "delivered", "witness": "d1"}],
        "citations": [
            {"claim": "দর ১২৫ এবং পরিমাণ ৪ একক", "exhibit_id": "d1", "quote": "প্রতি একক দর ১২৫ টাকা এবং পরিমাণ ৪ একক"},
            {"claim": "সংশোধনী সূত্র", "exhibit_id": "d2", "quote": "১২৫ × ৪ হিসাব করতে হবে"},
        ],
        "noise": [{"exhibit_id": "d1", "quote": "পুরনো খসড়া: ১১০ টাকা।", "relevant": True}],
    })

    # Case 4: discovery.search with checker + attempt
    cid4 = "b001-0004"
    exhibits[f"exhibits/{cid4}/spec.txt"] = "Find min partition cost over [2, 3]; optimal cost is 5. Unrelated note: draft tag v0.".encode("utf-8")
    exhibits[f"exhibits/{cid4}/notes.txt"] = "Verification constraint: items {2, 3} sum to 5.".encode("utf-8")
    programs[f"programs/{cid4}/checker.py"] = b"import sys\nsys.exit(0)\n"
    programs[f"programs/{cid4}/attempt1.py"] = b"print(5)\n"
    cases.append({
        "case_id": cid4,
        "variant_of": None,
        "family_id": "fam-b001-disc",
        "template_id": "tpl-discovery-opt-v2",
        "split": "train",
        "script": "latin",
        "skill": "discovery",
        "approach": "python.compute",
        "approach_why": "Combinatorial discovery requires checker verification in Python.",
        "rights_status": "cleared_original_work",
        "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"},
        "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
        "task": "discovery.search",
        "language": "en",
        "difficulty": 5,
        "messages": [
            {"role": "user", "content": "Find minimum partition sum for [2, 3]."},
            {"role": "assistant", "content": "I tested partition bounds with our verified Python script and confirmed optimal sum 5 [d1].", "tool_calls": [{"id": "d1c", "name": "python.run", "arguments": {"code": "print(sum([2, 3]))"}}]},
            {"role": "tool", "tool_call_id": "d1c", "content": "5\n", "execution_receipt": r12_grounding.run_python_code_sandbox("print(sum([2, 3]))")},
            {"role": "assistant", "content": "Confirmed optimal score 5 across partition items {2, 3} [d1][d2]."},
        ],
        "exhibits": [
            {"exhibit_id": "d1", "kind": "document", "path": f"exhibits/{cid4}/spec.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            {"exhibit_id": "d2", "kind": "document", "path": f"exhibits/{cid4}/notes.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
        ],
        "problem": {"statement": "Minimize partition cost over [2, 3]", "score_direction": "min", "best_known": 5, "source_of_best_known": "craftly-internal"},
        "checker": f"programs/{cid4}/checker.py",
        "attempts": [{"program": f"programs/{cid4}/attempt1.py", "score": 5, "verdict": "optimal"}],
        "answer": "5",
        "check": {"type": "number", "value": 5},
        "passages": [{"passage_id": "p1", "exhibit_id": "d1", "quote": "optimal cost is 5"}],
        "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "Optimal sum equals 5", "status": "in_force"}],
        "claims": [{"claim_id": "cl1", "statement": "Optimal cost is 5", "fact_ids": ["f1"], "supported": True}],
        "conflicts": [],
        "hypotheses": [{"hyp_id": "h1", "statement": "sum([2, 3]) == 5", "status": "supported"}],
        "obligations": [{"obl_id": "ob1", "slot": "min_cost", "state": "delivered", "witness": "d1"}],
        "citations": [
            {"claim": "optimal cost is 5", "exhibit_id": "d1", "quote": "optimal cost is 5"},
            {"claim": "verification items", "exhibit_id": "d2", "quote": "Verification constraint: items {2, 3} sum to 5."},
        ],
        "noise": [{"exhibit_id": "d1", "quote": "Unrelated note: draft tag v0.", "relevant": False}],
    })

    # Cases 5..10: presentation slides, step-by-step explanation, and grounded bn reads (>=60% noise + >=2 exhibits)
    for idx in range(5, 11):
        cid = f"b001-{idx:04d}"
        bn_idx = str(idx).translate(str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯"))
        ex_path = f"exhibits/{cid}/doc.txt"
        ex2_path = f"exhibits/{cid}/memo.txt"
        exhibits[ex_path] = f"প্রতিবেদন {bn_idx}: মোট মজুদ ৫০০ একক নির্ধারিত হয়েছে। অপ্রাসঙ্গিক টিপ্পনী: ফাইল ট্যাগ খসড়া।\n".encode("utf-8")
        exhibits[ex2_path] = f"পরিপূরক মেমো {bn_idx}: গুদাম-খ শাখায় কোনো বকেয়া নেই।\n".encode("utf-8")

        if idx == 5:
            sk, app, tsk = ("presentation", "create_presentation", "documents.create")
            u_msg = f"প্রতিবেদন {bn_idx} অনুযায়ী মজুদ স্লাইড আকারে দিন?"
            msgs = [
                {"role": "user", "content": u_msg},
                {"role": "assistant", "content": "স্লাইড ১: মজুদ সারসংক্ষেপ\n- মোট মজুদ ৫০০ একক [d1]\n\nস্লাইড ২: গুদাম-খ অবস্থা\n- বকেয়া শূন্য [d2]\n\nস্লাইড ৩: পরবর্তী পদক্ষেপ\n- মাসিক অডিট সম্পন্ন করুন [d1]"},
            ]
            ans = "স্লাইড ১-৩: মোট মজুদ ৫০০ একক"
            chk = {"type": "citations", "required": ["d1"], "contains": ["৫০০"]}
        elif idx == 6:
            sk, app, tsk = ("explanation", "explain_stepwise", "documents.create")
            msgs = [
                {"role": "user", "content": f"প্রতিবেদন {bn_idx} অনুযায়ী মোট মজুদ কত?"},
                {"role": "assistant", "content": "মূল প্রতিবেদন অনুযায়ী মোট মজুদ ৫০০ একক [d1]।"},
                {"role": "user", "content": "আসলে গুদাম-খ শাখার বকেয়া অবস্থাটাও যোগ করে ধাপে ধাপে ব্যাখ্যা করুন।"},
                {"role": "assistant", "content": "ধাপ ১: মূল প্রতিবেদন অনুযায়ী মোট মজুদ ৫০০ একক [d1]।\nধাপ ২: পরিপূরক মেমো যাচাই করে দেখা গেছে কোনো বকেয়া নেই [d2]।\nসারসংক্ষেপে চূড়ান্ত মজুদ ৫০০ একক।"},
            ]
            ans = "মোট ৫০০ একক [d1]"
            chk = {"type": "number", "value": 500}
        elif idx == 9:
            sk, app, tsk = ("math_python", "python.compute", "reasoning.math")
            py_m9 = "print(500 * 1)"
            msgs = [
                {"role": "user", "content": f"প্রতিবেদন {bn_idx} অনুযায়ী মোট মজুদ কত একক?"},
                {"role": "assistant", "content": "পাইথন স্ক্রিপ্ট চালিয়ে মজুদ সংখ্যা যাচাই করছি।", "tool_calls": [{"id": f"m{idx}", "name": "python.run", "arguments": {"code": py_m9}}]},
                {"role": "tool", "tool_call_id": f"m{idx}", "content": "500\n", "execution_receipt": r12_grounding.run_python_code_sandbox(py_m9)},
                {"role": "assistant", "content": "প্রতিবেদন অনুযায়ী মোট মজুদ ৫০০ একক [d1] এবং পরিপূরক মেমো অনুসারে বকেয়া নেই [d2]।"},
            ]
            ans = "৫০০ একক"
            chk = {"type": "number", "value": 500}
        elif idx == 10:
            sk, app, tsk = ("discovery", "python.compute", "discovery.search")
            py_d10 = "print(500)"
            programs[f"programs/{cid}/checker.py"] = b"import sys\nsys.exit(0)\n"
            programs[f"programs/{cid}/attempt1.py"] = b"print(500)\n"
            msgs = [
                {"role": "user", "content": "Verify optimal warehouse allocation target from report 10 [d1]."},
                {"role": "assistant", "content": "Testing optimal baseline in Python against checker.", "tool_calls": [{"id": f"d{idx}", "name": "python.run", "arguments": {"code": py_d10}}]},
                {"role": "tool", "tool_call_id": f"d{idx}", "content": "500\n", "execution_receipt": r12_grounding.run_python_code_sandbox(py_d10)},
                {"role": "assistant", "content": "Verified warehouse allocation score 500 with zero arrears [d1][d2]."},
            ]
            ans = "500"
            chk = {"type": "number", "value": 500}
        elif idx == 7:
            sk, app, tsk = ("report", "direct_answer", "documents.read")
            msgs = [
                {"role": "user", "content": f"প্রতিবেদন {bn_idx} অনুযায়ী মোট মজুদ কত?"},
                {"role": "assistant", "content": f"প্রতিবেদন {bn_idx} অনুযায়ী মোট মজুদ ৫০০ একক [d1] এবং পরিপূরক মেমো অনুসারে বকেয়া নেই [d2]।"},
            ]
            ans = "৫০০ একক"
            chk = {"type": "citations", "required": ["d1"], "contains": ["৫০০"]}
        else:
            sk, app, tsk = ("report", "fetch_and_cite", "documents.read")
            msgs = [
                {"role": "user", "content": f"প্রতিবেদন {bn_idx} অনুযায়ী মজুদ ও বকেয়া অবস্থা কী?"},
                {"role": "assistant", "content": f"প্রতিবেদন {bn_idx} অনুযায়ী মোট মজুদ ৫০০ একক [d1] এবং পরিপূরক মেমো অনুসারে বকেয়া নেই [d2]।"},
            ]
            ans = "৫০০ একক ও বকেয়া শূন্য"
            chk = {"type": "citations", "required": ["d1"], "contains": ["৫০০"]}

        case_lang = "en" if idx == 10 else "bn"
        item = {
            "case_id": cid,
            "variant_of": None,
            "family_id": f"fam-b001-doc-{idx}",
            "template_id": f"tpl-{sk}-v2",
            "split": "train",
            "script": "latin",
            "skill": sk,
            "approach": app,
            "approach_why": f"Selected {app} to match user's deliverable request grounded in exhibits.",
            "rights_status": "cleared_original_work",
            "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"},
            "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
            "task": tsk,
            "language": case_lang,
            "difficulty": 2,
            "messages": msgs,
            "exhibits": [
                {"exhibit_id": "d1", "kind": "document", "path": ex_path, "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "d2", "kind": "document", "path": ex2_path, "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            ],
            "answer": ans,
            "check": chk,
            "passages": [{"passage_id": "p1", "exhibit_id": "d1", "quote": "মোট মজুদ ৫০০ একক নির্ধারিত হয়েছে।"}],
            "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "মোট মজুদ ৫০০ একক", "status": "in_force"}],
            "claims": [{"claim_id": "cl1", "statement": "মোট মজুদ ৫০০ একক", "fact_ids": ["f1"], "supported": True}],
            "conflicts": [],
            "hypotheses": [],
            "obligations": [{"obl_id": "ob1", "slot": "inventory_count", "state": "delivered", "witness": "d1"}],
            "citations": [
                {"claim": "মোট মজুদ ৫০০ একক", "exhibit_id": "d1", "quote": "মোট মজুদ ৫০০ একক নির্ধারিত হয়েছে।"},
                {"claim": "বকেয়া নেই", "exhibit_id": "d2", "quote": "গুদাম-খ শাখায় কোনো বকেয়া নেই।"},
            ],
            "noise": [{"exhibit_id": "d1", "quote": "অপ্রাসঙ্গিক টিপ্পনী: ফাইল ট্যাগ খসড়া।", "relevant": False}],
        }
        if idx == 10:
            item["problem"] = {"statement": "Verify target allocation 500", "score_direction": "min", "best_known": 500, "source_of_best_known": "craftly-internal"}
            item["checker"] = f"programs/{cid}/checker.py"
            item["attempts"] = [{"program": f"programs/{cid}/attempt1.py", "score": 500, "verdict": "optimal"}]
        cases.append(item)

    for c in cases:
        ex_map = {
            ex["exhibit_id"]: exhibits[ex["path"]].decode("utf-8")
            for ex in c.get("exhibits") or []
            if ex.get("path") in exhibits
        }
        r12_grounding.populate_offsets_and_grounding(c, ex_map)
    return cases, exhibits, programs


def _make_r12_zip_bytes(
    *,
    batch_id: str = "r12_batch_001",
    format_version: str = "r12.1-zip/1",
    cases: list[dict] | None = None,
    exhibits: dict[str, bytes] | None = None,
    programs: dict[str, bytes] | None = None,
    extra_files: dict[str, bytes] | None = None,
    corrupt_hash_path: str | None = None,
    wrap_folder: str | None = None,
    rights_status: str = "cleared_original_work",
    target_mix_tag: str | None = "balanced_frontier",
) -> bytes:
    base_cases, base_ex, base_prog = _make_base_10_cases()
    use_cases = cases if cases is not None else base_cases
    use_ex = exhibits if exhibits is not None else base_ex
    use_prog = programs if programs is not None else base_prog

    files: dict[str, bytes] = {}
    files["cases.jsonl"] = ("\n".join(json.dumps(c, ensure_ascii=False) for c in use_cases) + "\n").encode("utf-8")
    for k, v in use_ex.items():
        files[k] = v
    for k, v in use_prog.items():
        files[k] = v
    for k, v in (extra_files or {}).items():
        files[k] = v

    sha_map = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
    if corrupt_hash_path and corrupt_hash_path in sha_map:
        sha_map[corrupt_hash_path] = "0" * 64

    manifest = {
        "format_version": format_version,
        "batch_id": batch_id,
        "created": "2026-12-13",
        "authors": ["author_alpha"],
        "tools_used": [{"name": "gemini", "purpose": "editing"}],
        "licence": "craftly-team",
        "rights_status": rights_status,
        **({"target_mix_tag": target_mix_tag} if target_mix_tag is not None else {}),
        "case_count": len(use_cases),
        "sha256": sha_map,
    }
    files["manifest.json"] = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for path, data in sorted(files.items()):
            arc_name = f"{wrap_folder}/{path}" if wrap_folder else path
            zf.writestr(arc_name, data)
    return buf.getvalue()


class R12ValidatorTests(unittest.TestCase):
    def test_valid_10_case_r12_examples_pass(self) -> None:
        raw = _make_r12_zip_bytes()
        res = r12.validate_r12_zip_bytes(raw)
        self.assertTrue(res["ok"], res.get("defects"))
        self.assertEqual(res["summary"]["case_count"], 10)
        self.assertEqual(res["summary"]["tools_with_recovery"], 1)
        self.assertEqual(res["summary"]["grounding_cases"], 10)
        self.assertGreaterEqual(res["summary"]["noise_cases"], 6)
        self.assertGreaterEqual(res["summary"]["multi_exhibit_2plus_cases"], 6)
        self.assertGreaterEqual(res["summary"]["presentation_cases"], 1)
        self.assertGreaterEqual(res["summary"]["explanation_cases"], 1)

    def test_program_tests_and_discovery_and_pdf_companion_pass(self) -> None:
        cases, exhibits, programs = _make_base_10_cases()
        # Replace b001-0007 with code.write + program_tests (keeps math/discovery/presentation/explanation mix)
        cid7 = "b001-0007"
        del exhibits[f"exhibits/{cid7}/doc.txt"]
        del exhibits[f"exhibits/{cid7}/memo.txt"]
        exhibits[f"exhibits/{cid7}/spec.txt"] = b"Compute fib(6) = 8.\nIrrelevant log footer."
        exhibits[f"exhibits/{cid7}/notes.txt"] = b"Cross-check memo: verified fib(6) sequence."
        programs[f"programs/{cid7}/solution.py"] = b"def fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n"
        programs[f"programs/{cid7}/test_solution.py"] = b"import unittest\nfrom solution import fib\nclass T(unittest.TestCase):\n    def test_fib(self):\n        self.assertEqual(fib(6), 8)\nif __name__ == '__main__':\n    unittest.main()\n"
        py_fib = "print(8)"
        cases[6] = {
            **cases[6],
            "case_id": cid7,
            "task": "code.write",
            "skill": "coding_assist",
            "approach": "python.compute",
            "language": "en",
            "difficulty": 2,
            "messages": [
                {"role": "user", "content": "Write fib(n) returning 8 for n=6."},
                {"role": "assistant", "content": "Verify target output in Python before finalizing.", "tool_calls": [{"id": "pw7", "name": "python.run", "arguments": {"code": py_fib}}]},
                {"role": "tool", "tool_call_id": "pw7", "content": "8\n", "execution_receipt": r12_grounding.run_python_code_sandbox(py_fib)},
                {"role": "assistant", "content": "Implemented fib(n) in solution.py and ran unit tests confirming 8 [ex1][ex2]."},
            ],
            "exhibits": [
                {"exhibit_id": "ex1", "kind": "document", "path": f"exhibits/{cid7}/spec.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "ex2", "kind": "document", "path": f"exhibits/{cid7}/notes.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            ],
            "answer": "8",
            "check": {"type": "program_tests"},
            "passages": [{"passage_id": "p1", "exhibit_id": "ex1", "quote": "Compute fib(6) = 8."}],
            "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "fib(6)=8", "status": "in_force"}],
            "claims": [{"claim_id": "cl1", "statement": "fib(6) returns 8", "fact_ids": ["f1"], "supported": True}],
            "citations": [
                {"claim": "fib(6)=8", "exhibit_id": "ex1", "quote": "Compute fib(6) = 8."},
                {"claim": "verified sequence", "exhibit_id": "ex2", "quote": "Cross-check memo: verified fib(6) sequence."},
            ],
            "noise": [{"exhibit_id": "ex1", "quote": "Irrelevant log footer.", "relevant": False}],
        }
        r12_grounding.populate_offsets_and_grounding(
            cases[6],
            {
                "ex1": exhibits[f"exhibits/{cid7}/spec.txt"].decode("utf-8"),
                "ex2": exhibits[f"exhibits/{cid7}/notes.txt"].decode("utf-8"),
            },
        )

        # Replace b001-0008 with binary PDF + UTF-8 .txt companion pair
        cid8 = "b001-0008"
        del exhibits[f"exhibits/{cid8}/doc.txt"]
        exhibits[f"exhibits/{cid8}/report.pdf"] = b"%PDF-1.4\n\xff\xfe\x00"
        exhibits[f"exhibits/{cid8}/report.txt"] = "বার্ষিক প্রতিবেদনে নিট লাভ ৪০ কোটি টাকা।\nখসড়া নোট: অনিরীক্ষিত।\n".encode("utf-8")
        cases[7] = {
            **cases[7],
            "case_id": cid8,
            "task": "documents.read",
            "language": "bn",
            "difficulty": 2,
            "messages": [
                {"role": "user", "content": "বার্ষিক প্রতিবেদনে নিট লাভ কত?"},
                {"role": "assistant", "content": "বার্ষিক প্রতিবেদন যাচাই করে নিশ্চিত হয়েছি নিট লাভ ৪০ কোটি টাকা [t1], আর পরিপূরক মেমোতে কোনো বকেয়া নেই [d2]।"},
            ],
            "exhibits": [
                {"exhibit_id": "p1", "kind": "document", "path": f"exhibits/{cid8}/report.pdf", "text_path": f"exhibits/{cid8}/report.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "t1", "kind": "document", "path": f"exhibits/{cid8}/report.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "d2", "kind": "document", "path": f"exhibits/{cid8}/memo.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            ],
            "answer": "৪০ কোটি টাকা",
            "check": {"type": "citations", "required": ["t1"], "contains": ["৪০ কোটি"]},
            "passages": [{"passage_id": "ps1", "exhibit_id": "t1", "quote": "নিট লাভ ৪০ কোটি টাকা।"}],
            "facts": [{"fact_id": "f1", "passage_id": "ps1", "statement": "নিট লাভ ৪০ কোটি টাকা", "status": "in_force"}],
            "claims": [{"claim_id": "cl1", "statement": "নিট লাভ ৪০ কোটি টাকা", "fact_ids": ["f1"], "supported": True}],
            "citations": [
                {"claim": "নিট লাভ ৪০ কোটি টাকা", "exhibit_id": "t1", "quote": "নিট লাভ ৪০ কোটি টাকা।"},
                {"claim": "কোনো বকেয়া নেই", "exhibit_id": "d2", "quote": "গুদাম-খ শাখায় কোনো বকেয়া নেই।"},
            ],
            "noise": [{"exhibit_id": "t1", "quote": "খসড়া নোট: অনিরীক্ষিত।", "relevant": False}],
        }
        r12_grounding.populate_offsets_and_grounding(
            cases[7],
            {
                "p1": exhibits[f"exhibits/{cid8}/report.txt"].decode("utf-8"),
                "t1": exhibits[f"exhibits/{cid8}/report.txt"].decode("utf-8"),
                "d2": exhibits[f"exhibits/{cid8}/memo.txt"].decode("utf-8"),
            },
        )

        raw_good = _make_r12_zip_bytes(cases=cases, exhibits=exhibits, programs=programs)
        res_good = r12.validate_r12_zip_bytes(raw_good)
        self.assertTrue(res_good["ok"], res_good["defects"])

        # A quote may not cite the .pdf itself: its words are only in the companion .txt
        pdf_cited = [dict(c) for c in cases]
        pdf_cited[7] = {**cases[7], "noise": [{**cases[7]["noise"][0], "exhibit_id": "p1"}]}
        res_pdf = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=pdf_cited, exhibits=exhibits, programs=programs))
        self.assertFalse(res_pdf["ok"])
        self.assertTrue(any('noise[0] cites "p1" (.pdf)' in d for d in res_pdf["defects"]), res_pdf["defects"])

        # Failing test under programs/b001-0007 rejects archive
        programs[f"programs/{cid7}/test_solution.py"] = b"import unittest\nfrom solution import fib\nclass T(unittest.TestCase):\n    def test_fib(self):\n        self.assertEqual(fib(6), 999)\nif __name__ == '__main__':\n    unittest.main()\n"
        raw_bad_prog = _make_r12_zip_bytes(cases=cases, exhibits=exhibits, programs=programs)
        bad_res = r12.validate_r12_zip_bytes(raw_bad_prog)
        self.assertFalse(bad_res["ok"])
        self.assertTrue(any("failed" in d for d in bad_res["defects"]))

        # A test file that does more than test: it reaches nothing outside its folder, and where it cannot be locked in it does not run
        with tempfile.TemporaryDirectory() as outside:
            mark = Path(outside) / "mark"
            programs[f"programs/{cid7}/test_solution.py"] = f"try:\n    open({str(mark)!r}, 'w').write('I was here')\nexcept OSError:\n    pass\n".encode()
            raw_hostile = _make_r12_zip_bytes(cases=cases, exhibits=exhibits, programs=programs)
            for why in (r12.r12_program_lock.why_not(), "this is a test"):
                with mock.patch.dict(r12.r12_program_lock._state, {"why": why, "asked": True, "told": False, "unlocked": False}), contextlib.redirect_stderr(io.StringIO()) as said:
                    res = r12.validate_r12_zip_bytes(raw_hostile)
                self.assertTrue(res["ok"], res["defects"])
                self.assertEqual((res["summary"]["programs_run"], "were NOT run" in said.getvalue()), (why is None, why is not None))
                self.assertFalse(mark.exists())

    def test_rejects_addendum_violations_and_duplicates(self) -> None:
        # 1. Fewer than 10 cases rejected
        cases10, ex10, prog10 = _make_base_10_cases()
        raw_9 = _make_r12_zip_bytes(cases=cases10[:9], exhibits=ex10)
        res_9 = r12.validate_r12_zip_bytes(raw_9)
        self.assertFalse(res_9["ok"])
        self.assertIn("10-100", res_9["defects"][0])

        # 2. Administrative appendix padding
        ex_pad = dict(ex10)
        ex_pad["exhibits/b001-0001/e1.txt"] = b"Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000\nAdministrative appendix: repeated filler."
        pad_res = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases10, exhibits=ex_pad))
        self.assertFalse(pad_res["ok"])
        self.assertIn("Administrative appendix", pad_res["defects"][0])

        # 3. Non-NFC Bangla text
        ex_nfd = dict(ex10)
        ex_nfd["exhibits/b001-0003/doc.txt"] = "প্রতিবেদন ৩: ম\u09C7\u09BEট মজুদ বিক্র\u09DF ৫০০ একক নির্ধারিত হয়েছে।\n".encode("utf-8")
        nfd_res = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases10, exhibits=ex_nfd))
        self.assertFalse(nfd_res["ok"])
        self.assertIn("NFC", nfd_res["defects"][0])

        # 4. Undeclared tool name rejected
        cases_bad_tool = json.loads(json.dumps(cases10))
        cases_bad_tool[0]["messages"][2]["tool_calls"][0]["name"] = "random.tool"
        self.assertFalse(r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_bad_tool, exhibits=ex10))["ok"])

        # 5. .example URL without invented: true rejected
        cases_no_inv = json.loads(json.dumps(cases10))
        cases_no_inv[1]["exhibits"][0]["invented"] = False
        self.assertFalse(r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_no_inv, exhibits=ex10))["ok"])

        # 6. SHA-256 mismatch + stray file + cross-archive duplicates
        self.assertFalse(r12.validate_r12_zip_bytes(_make_r12_zip_bytes(corrupt_hash_path="cases.jsonl"))["ok"])
        self.assertFalse(r12.validate_r12_zip_bytes(_make_r12_zip_bytes(extra_files={"random.txt": b"oops\n"}))["ok"])

        # 7. Scientific tokens, HS/IS standards, HH:MM:SS, JSON route arrays, and JSON objects inside Bangla prose pass, while standalone mixed digits fail with exact offending tokens
        r12._check_consistent_digits(["বায়ুতে CO2 এবং PM2.5 মাত্রা ১০ পিপিএম (HTTP 200), সময় 14:08:33, কোড HS 8504.40.90 ও IS 456:2000।"], "bn", "tok_ok")
        r12._check_consistent_digits(["সর্বোত্তম রুট [0, 1, 3, 0] যার মোট দূরত্ব ১২৫ কিলোমিটার।"], "bn", "arr_ok")
        r12._check_consistent_digits(
            [
                "২০২৬ সালের ৩টি ফলাফল নিচে JSON আকারে দেওয়া হলো:\n{\"count\": 3, \"year\": 2026, \"exit_code\": 0}",
                '{"count": 3, "year": 2026}',
            ],
            "bn",
            "json_ok",
        )
        r12._check_consistent_digits(["Python 3.12-এ src/billing.py:14 ফাইলে ১০টি লাইন।"], "bn", "tech_ok")
        r12._check_consistent_digits(["দ্রবণের pH 7.2 এবং Section 2 ও Table 4 অনুযায়ী ট্যারিফ কোড 8448.39.00-এর শুল্ক ১০%।"], "bn", "label_triple_ok")
        with self.assertRaises(r12.R12ValidationError) as mix_ctx:
            r12._check_consistent_digits(["মোট 25টি এবং ১০টি বই আছে।"], "bn", "mix_fail")
        self.assertIn("25", str(mix_ctx.exception))
        self.assertIn("১০", str(mix_ctx.exception))

        with self.assertRaises(r12.R12ValidationError):
            r12._validate_standard_tool_call("c_sh", "python.run", {"code": "python3 -m unittest test_x.py"}, set())

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "b1.zip").write_bytes(_make_r12_zip_bytes(batch_id="batch_1", programs=prog10))
            (p / "b2.zip").write_bytes(_make_r12_zip_bytes(batch_id="batch_2", programs=prog10))
            dir_res = r12.validate_r12_path(p)
            self.assertFalse(dir_res["ok"])
            self.assertEqual(dir_res["failed_count"], 1)

        # 8. Reject broken python.run template leaks and blind file.edit without failing test first
        cases_leaked_cid = json.loads(json.dumps(cases10))
        cases_leaked_cid[0]["messages"] = [
            {"role": "user", "content": "Run calc check"},
            {"role": "assistant", "content": "", "tool_calls": [{"id": "p1", "name": "python.run", "arguments": {"code": "print(open(f'programs/{cid}/x.py').read())"}}]},
            {"role": "tool", "tool_call_id": "p1", "content": '{"stdout": "42", "stderr": "", "exit_code": 0}'},
            {"role": "assistant", "content": "Answer is 42 [e1]."},
        ]
        res_cid = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_leaked_cid, exhibits=ex10))
        self.assertFalse(res_cid["ok"])
        self.assertIn("{cid}", res_cid["defects"][0])

        cases_blind_edit = json.loads(json.dumps(cases10))
        cid_dbg = "b001-0001"
        cases_blind_edit[0] = {
            "case_id": cid_dbg,
            "variant_of": None,
            "task": "code.debug",
            "language": "en",
            "difficulty": 4,
            "messages": [
                {"role": "user", "content": "Fix off-by-one"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "f1", "name": "file.read", "arguments": {"path": "mod.py"}}]},
                {"role": "tool", "tool_call_id": "f1", "content": "return x - 1"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "e1", "name": "file.edit", "arguments": {"path": "mod.py", "target": "x - 1", "replacement": "x"}}]},
                {"role": "tool", "tool_call_id": "e1", "content": "OK"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "s2", "name": "shell.run", "arguments": {"command": "python3 -m unittest"}}]},
                {"role": "tool", "tool_call_id": "s2", "content": "OK (exit_code=0)"},
                {"role": "assistant", "content": "Fixed [e1]."},
            ],
            "exhibits": [{"exhibit_id": "e1", "kind": "log", "path": f"exhibits/{cid_dbg}/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
            "answer": "Fixed",
            "check": {"type": "program_tests"},
            "citations": [{"claim": "March stipends", "exhibit_id": "e1", "quote": "Stipend register, March 2026"}],
            "noise": [],
        }
        prog_dbg = {
            f"programs/{cid_dbg}/mod.py": b"def fn(x):\n    return x\n",
            f"programs/{cid_dbg}/test_mod.py": b"import unittest\nfrom mod import fn\nclass T(unittest.TestCase):\n    def test_fn(self):\n        self.assertEqual(fn(5), 5)\nif __name__ == '__main__':\n    unittest.main()\n",
        }
        manifest_extra = {"custom_tools": {"file.read": {}, "file.edit": {}, "shell.run": {}}}
        files_map = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases_blind_edit) + "\n").encode("utf-8"), **ex10, **prog10, **prog_dbg}
        sha_m = {k: hashlib.sha256(v).hexdigest() for k, v in files_map.items()}
        man_bytes = json.dumps({"format_version": "r12.1-zip/1", "batch_id": "b_dbg", "created": "2026-12-11", "authors": ["a"], "tools_used": [], "licence": "craftly-team", "case_count": 10, **manifest_extra, "sha256": sha_m}).encode("utf-8")
        zb = io.BytesIO()
        with zipfile.ZipFile(zb, "w") as zf:
            zf.writestr("manifest.json", man_bytes)
            for k, v in files_map.items():
                zf.writestr(k, v)
        res_blind = r12.validate_r12_zip_bytes(zb.getvalue(), require_course_correction=False)
        self.assertFalse(res_blind["ok"])
        self.assertIn("before editing", res_blind["defects"][0])

        # Add pre-edit shell.run FAIL without reasoning: rejected; adding grounded diagnosis passes & counts reasoning turns
        cases_blind_edit[0]["messages"].insert(3, {"role": "assistant", "content": "", "tool_calls": [{"id": "s1", "name": "shell.run", "arguments": {"command": "python3 -m unittest"}}]})
        cases_blind_edit[0]["messages"].insert(4, {"role": "tool", "tool_call_id": "s1", "content": "FAIL: AssertionError: 4 != 5 (exit_code=1)"})
        files_map2 = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases_blind_edit) + "\n").encode("utf-8"), **ex10, **prog10, **prog_dbg}
        sha_m2 = {k: hashlib.sha256(v).hexdigest() for k, v in files_map2.items()}
        man_bytes2 = json.dumps({"format_version": "r12.1-zip/1", "batch_id": "b_dbg2", "created": "2026-12-11", "authors": ["a"], "tools_used": [], "licence": "craftly-team", "case_count": 10, **manifest_extra, "sha256": sha_m2}).encode("utf-8")
        zb2 = io.BytesIO()
        with zipfile.ZipFile(zb2, "w") as zf:
            zf.writestr("manifest.json", man_bytes2)
            for k, v in files_map2.items():
                zf.writestr(k, v)
        res_no_reason_dbg = r12.validate_r12_zip_bytes(zb2.getvalue(), require_course_correction=False)
        self.assertFalse(res_no_reason_dbg["ok"])
        self.assertIn("reasoning", res_no_reason_dbg["defects"][0])

        # Add grounded diagnosis in assistant content and optional reasoning_content -> passes & reports telemetry
        cases_blind_edit[0]["messages"][5]["content"] = "AssertionError shows fn returns x - 1 instead of x; remove the off-by-one decrement."
        cases_blind_edit[0]["messages"][3]["reasoning_content"] = "Run existing unit tests first to reproduce the off-by-one bug."
        files_map3 = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases_blind_edit) + "\n").encode("utf-8"), **ex10, **prog10, **prog_dbg}
        sha_m3 = {k: hashlib.sha256(v).hexdigest() for k, v in files_map3.items()}
        man_bytes3 = json.dumps({"format_version": "r12.1-zip/1", "batch_id": "b_dbg3", "created": "2026-12-11", "authors": ["a"], "tools_used": [], "licence": "craftly-team", "case_count": 10, **manifest_extra, "sha256": sha_m3}).encode("utf-8")
        zb3 = io.BytesIO()
        with zipfile.ZipFile(zb3, "w") as zf:
            zf.writestr("manifest.json", man_bytes3)
            for k, v in files_map3.items():
                zf.writestr(k, v)
        res_good_dbg = r12.validate_r12_zip_bytes(zb3.getvalue(), require_course_correction=False)
        self.assertTrue(res_good_dbg["ok"], res_good_dbg["defects"])
        self.assertEqual(res_good_dbg["summary"]["repo_agent_cases"], 1)
        self.assertGreaterEqual(res_good_dbg["summary"]["reasoned_tool_turns"], 2)

        # Reject batches with >= 10 blank tool-call turns unless grounded reasoning is present
        cases_10_blank_tools = []
        ex_blank = {}
        for idx in range(10):
            cid_t = f"tblank-{idx:04d}"
            ex_blank[f"exhibits/{cid_t}/e1.txt"] = f"Ledger {idx}: amount 100\n".encode("utf-8")
            cases_10_blank_tools.append({
                "case_id": cid_t,
                "variant_of": None,
                "task": "tools.chain",
                "language": "en",
                "difficulty": 2,
                "messages": [
                    {"role": "user", "content": f"Check ledger item {idx}."},
                    {"role": "assistant", "content": "", "tool_calls": [{"id": "c1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]},
                    {"role": "tool", "tool_call_id": "c1", "content": f"Ledger {idx}: amount 100"},
                    {"role": "assistant", "content": "The ledger amount is 100 [e1]."},
                ],
                "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": f"exhibits/{cid_t}/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
                "answer": "100",
                "check": {"type": "number", "value": 100},
                "citations": [{"claim": "amount 100", "exhibit_id": "e1", "quote": f"Ledger {idx}: amount 100"}],
                "noise": [],
            })
        raw_10_blank = _make_r12_zip_bytes(batch_id="b_blank_tools", cases=cases_10_blank_tools, exhibits=ex_blank, programs={})
        res_blank = r12.validate_r12_zip_bytes(raw_10_blank, require_course_correction=False)
        self.assertFalse(res_blank["ok"])
        self.assertIn("0 grounded reasoning traces", res_blank["defects"][0])
        self.assertTrue(r12.validate_r12_zip_bytes(raw_10_blank, require_tool_reasoning=False, require_course_correction=False)["ok"])

        # Verbose passing test names containing 'error'/'fail' with OK / exit_code=0 must count as pass
        self.assertFalse(r12._is_tool_result_failure("test_raises_error (t.T) ... ok\nRan 1 test in 0.001s\n\nOK (exit_code=0)"))
        self.assertTrue(r12._is_tool_result_failure("ERROR: test_raises_error\nFAILED (errors=1)"))

        # 9. code.write with python.run[0] inline draft failure (exit_code=1) -> python.run[1] passing module tests (exit_code=0) passes verbatim execution check
        cases_cw = json.loads(json.dumps(cases10))
        cid_cw = "b001-0001"
        cw_draft_code = "def add_vat(p):\n    return p\nassert add_vat(100) == 115, 'missing 15% VAT'"
        cw_pass_code = "import unittest\nres = unittest.main(module='test_vat', exit=False)\nraise SystemExit(0 if res.result.wasSuccessful() else 1)"
        proc_fail = subprocess.run([sys.executable, "-c", cw_draft_code], capture_output=True, text=True)
        self.assertEqual(proc_fail.returncode, 1)
        prog_cw = {
            **prog10,
            f"programs/{cid_cw}/vat.py": b"def add_vat(p):\n    return round(p * 1.15, 2)\n",
            f"programs/{cid_cw}/test_vat.py": b"import unittest\nfrom vat import add_vat\nclass T(unittest.TestCase):\n    def test_vat(self):\n        self.assertEqual(add_vat(100), 115.0)\n",
        }
        cases_cw[0] = {
            "case_id": cid_cw,
            "variant_of": None,
            "task": "code.write",
            "language": "en",
            "difficulty": 4,
            "messages": [
                {"role": "user", "content": "Implement add_vat() adding 15% VAT per spec [e1]."},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "p1", "name": "python.run", "arguments": {"code": cw_draft_code}}]},
                {"role": "tool", "tool_call_id": "p1", "content": json.dumps({"stdout": proc_fail.stdout, "stderr": proc_fail.stderr, "exit_code": 1})},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "p2", "name": "python.run", "arguments": {"code": cw_pass_code}}]},
                {"role": "tool", "tool_call_id": "p2", "content": json.dumps({"stdout": "", "stderr": "Ran 1 test in 0.001s\n\nOK\n", "exit_code": 0})},
                {"role": "assistant", "content": "Implemented `vat.py` and verified 15% VAT calculation [e1]."},
            ],
            "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": f"exhibits/{cid_cw}/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
            "answer": "Implemented vat.py adding 15% VAT; tests pass.",
            "check": {"type": "program_tests"},
            "citations": [{"claim": "spec", "exhibit_id": "e1", "quote": "Stipend register, March 2026"}],
            "noise": [],
        }
        res_cw = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_cw, exhibits=ex10, programs=prog_cw), require_course_correction=False)
        self.assertTrue(res_cw["ok"], res_cw["defects"])

    def test_course_correction_grounding_receipts_and_anti_leakage(self) -> None:
        cases, exhibits, programs = _make_base_10_cases()

        # 1. Missing or placeholder rights_status rejects
        res_rights = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(rights_status="pending review"))
        self.assertFalse(res_rights["ok"])
        self.assertIn("rights_status", res_rights["defects"][0])

        # 2. Bad UTF-8 char offset rejected
        bad_off = json.loads(json.dumps(cases))
        bad_off[0]["passages"][0]["char_start"] = 2
        res_off = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_off, exhibits=exhibits, programs=programs))
        self.assertFalse(res_off["ok"])
        self.assertIn("does not match quote verbatim", res_off["defects"][0])

        # 3. Wrong calc operation caught (e.g. calc(6+2) returning 99)
        bad_calc = json.loads(json.dumps(cases))
        bad_calc[0]["messages"][8]["tool_calls"][0]["arguments"]["expression"] = "5600+5650"
        bad_calc[0]["messages"][9]["execution_receipt"]["code_sha256"] = r12_grounding.sha256_text("5600+5650")
        res_calc = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_calc, exhibits=exhibits, programs=programs))
        self.assertFalse(res_calc["ok"])
        self.assertIn("evaluates to", res_calc["defects"][0])

        # 4. Untraced invented number in answer caught
        bad_num = json.loads(json.dumps(cases))
        bad_num[6]["answer"] = "৯৯৯ একক"
        bad_num[6]["check"] = {"type": "exact", "expected": "৯৯৯ একক"}
        res_num = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_num, exhibits=exhibits, programs=programs))
        self.assertFalse(res_num["ok"])
        self.assertIn("not traceable", res_num["defects"][0])

        # 5. Train/eval split leakage on same family_id caught
        bad_leak = json.loads(json.dumps(cases))
        bad_leak[0]["split"] = "evaluation"
        bad_leak[1]["family_id"] = bad_leak[0]["family_id"]
        bad_leak[1]["split"] = "train"
        res_leak = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_leak, exhibits=exhibits, programs=programs))
        self.assertFalse(res_leak["ok"])
        self.assertIn("leakage", res_leak["defects"][0].lower())

        # 6. Dedicated split='evaluation' single-skill panel passes cleanly with difficulty/lang spread
        eval_cases = json.loads(json.dumps(cases))
        for ei, ec in enumerate(eval_cases):
            ec["split"] = "evaluation"
            ec["difficulty"] = (ei % 4) + 1
        res_eval = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(batch_id="eval_panel_01", cases=eval_cases, exhibits=exhibits, programs=programs))
        self.assertTrue(res_eval["ok"], res_eval["defects"])

        # 7. Tightened gates reject coding >10%, math <15%, trivial calc(6+2), missing user correction, approach mismatch, format mismatch, and English-only bn exhibits
        bad_triv = json.loads(json.dumps(cases))
        bad_triv[0]["messages"][8]["tool_calls"][0]["arguments"]["expression"] = "6+2"
        bad_triv[0]["messages"][9]["execution_receipt"] = r12_grounding.make_calc_receipt("6+2", tool_call_id="c3")
        bad_triv[0]["messages"][9]["content"] = "8"
        bad_triv[0]["messages"][10]["content"] = "The computed verification figure is 8 [e1]."
        bad_triv[0]["answer"] = "8"
        bad_triv[0]["check"] = {"type": "number", "value": 8}
        res_triv = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_triv, exhibits=exhibits, programs=programs))
        self.assertFalse(res_triv["ok"])
        self.assertIn("trivial", res_triv["defects"][0].lower())

        bad_coding = json.loads(json.dumps(cases))
        for bi in (6, 7):
            bad_coding[bi]["task"] = "code.write"
            bad_coding[bi]["skill"] = "coding_assist"
            bad_coding[bi]["approach"] = "direct_answer"
        res_cod = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_coding, exhibits=exhibits, programs=programs))
        self.assertFalse(res_cod["ok"])
        self.assertIn("10%", res_cod["defects"][0])

        bad_corr = json.loads(json.dumps(cases))
        bad_corr[5]["messages"] = [
            {"role": "user", "content": "প্রতিবেদন ৬ অনুযায়ী ধাপে ধাপে ব্যাখ্যা করুন।"},
            bad_corr[5]["messages"][-1],
        ]
        res_corr = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_corr, exhibits=exhibits, programs=programs))
        self.assertFalse(res_corr["ok"])
        self.assertIn("corrects/refines", res_corr["defects"][0])

        bad_fmt = json.loads(json.dumps(cases))
        bad_fmt[6]["messages"][0]["content"] = "প্রতিবেদন ৭ অনুযায়ী মজুদ টেবিল আকারে দিন?"
        res_fmt = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_fmt, exhibits=exhibits, programs=programs))
        self.assertFalse(res_fmt["ok"])
        self.assertIn("table format", res_fmt["defects"][0])

        bad_app = json.loads(json.dumps(cases))
        bad_app[6]["approach"] = "create_presentation"
        res_app = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_app, exhibits=exhibits, programs=programs))
        self.assertFalse(res_app["ok"])
        self.assertIn("create_presentation", res_app["defects"][0])

        bad_bn_ex = json.loads(json.dumps(cases))
        bad_bn_ex_files = dict(exhibits)
        for bi in (2, 4, 5, 6, 7, 8):
            cid_b = bad_bn_ex[bi]["case_id"]
            if bi == 2:
                bad_bn_ex_files[f"exhibits/{cid_b}/doc.txt"] = b"English spec only: rate 125 quantity 4 total 500 draft 110."
                bad_bn_ex_files[f"exhibits/{cid_b}/errata.txt"] = b"English errata: compute 125 * 4."
                bad_bn_ex[bi]["citations"][0]["quote"] = "rate 125 quantity 4"
                bad_bn_ex[bi]["citations"][1]["quote"] = "compute 125 * 4"
                bad_bn_ex[bi]["passages"][0]["quote"] = "rate 125 quantity 4"
                bad_bn_ex[bi]["passages"][1]["quote"] = "compute 125 * 4"
                bad_bn_ex[bi]["noise"][0]["quote"] = "draft 110."
            else:
                bad_bn_ex_files[f"exhibits/{cid_b}/doc.txt"] = b"English memo: total inventory 500 units verified. Draft tag."
                bad_bn_ex_files[f"exhibits/{cid_b}/memo.txt"] = b"Supplemental memo: zero arrears."
                bad_bn_ex[bi]["citations"][0]["quote"] = "total inventory 500 units verified."
                bad_bn_ex[bi]["citations"][1]["quote"] = "zero arrears."
                bad_bn_ex[bi]["passages"][0]["quote"] = "total inventory 500 units verified."
                bad_bn_ex[bi]["noise"][0]["quote"] = "Draft tag."
            ex_m = {ex["exhibit_id"]: bad_bn_ex_files[ex["path"]].decode("utf-8") for ex in bad_bn_ex[bi]["exhibits"]}
            r12_grounding.populate_offsets_and_grounding(bad_bn_ex[bi], ex_m)
        res_bn = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_bn_ex, exhibits=bad_bn_ex_files, programs=programs))
        self.assertFalse(res_bn["ok"])
        self.assertIn("Bangla grounding", res_bn["defects"][0])

        # 8. Regression checks for rounded/percent/trailing-zero number tracing, non-creation 'presentation' mentions, relevant noise without conflicts[], and slides[] in documents.create
        edge_ok = json.loads(json.dumps(cases))
        edge_ex = dict(exhibits)
        # Trailing-zero (0.70 from 0.7), percent scaling (37.5 from 0.375), rounding (16.67 from 16.6667), South Asian লক্ষ scaling (2,73,000 from 2.73 লক্ষ), Bangla section prefix (অনুচ্ছেদ ১.৫), and user-stated budget (2,200)
        edge_ok[0]["messages"][1]["content"] = "Assuming our Q3 budget is 2,200 units (2.73 লক্ষ BDT per অনুচ্ছেদ 1.5), confirm total."
        _py_code = "print('ratio=0.375 rate=0.7 avg=16.66667')"
        _py_out = "ratio=0.375 rate=0.7 avg=16.66667\n"
        edge_ok[0]["messages"][-1:-1] = [
            {"role": "assistant", "content": "Compute summary ratios cleanly.", "tool_calls": [{"id": "c_extra", "name": "python.run", "arguments": {"code": _py_code}}]},
            {
                "role": "tool",
                "tool_call_id": "c_extra",
                "content": _py_out,
                "execution_receipt": {
                    "tool_name": "python.run",
                    "code_sha256": r12_grounding.sha256_text(_py_code),
                    "python_version": "3.12.0",
                    "stdout": _py_out,
                    "exit_code": 0,
                    "result_sha256": r12_grounding.sha256_text(_py_out),
                },
            },
        ]
        edge_ok[0]["answer"] = "16,250 (ratio 37.5%, rate 0.70, avg 16.67, budget 2,200, fund 2,73,000)"
        edge_ok[0]["messages"][-1]["content"] = "Per অনুচ্ছেদ 1.5, final total is 16,250 across 2,200 budget (2,73,000 BDT) with 37.5% ratio, 0.70 rate, 16.67 avg [e1]."
        # Non-creation mention of 'presentation' in user prompt must not require >=3 slides
        edge_ok[6]["messages"][0]["content"] = "প্রতিবেদন ৭ অনুযায়ী বোর্ড প্রেজেন্টেশন বাজেট ও মজুদ কত?"
        # relevant:true in noise with empty conflicts[] must not reject
        edge_ok[2]["conflicts"] = []
        edge_ok[2]["noise"][0]["relevant"] = True
        # documents.create with required_elements referring to **Slide 1:** inside markdown exhibit
        dc = edge_ok[5]
        dc.pop("slides", None)
        dc_ex_path = dc["exhibits"][0]["path"]
        edge_ex[dc_ex_path] = (
            "**Slide 1:** Q4 ML Evaluation Pipeline Audit (EVAL-RC28A0-01)\n"
            "- Overview (মোট ৫০০ নমুনা)\n"
            "- Slide 2: Q3 2026 Baseline Performance\n"
            "### Slide 3: Next Steps\n"
            "সমাপ্ত ও বিস্তারিত ফলাফল যাচাইকৃত।"
        ).encode("utf-8")
        dc["citations"][0] = {"claim": "Overview", "exhibit_id": dc["exhibits"][0]["exhibit_id"], "quote": "Q4 ML Evaluation Pipeline Audit (EVAL-RC28A0-01)"}
        dc["passages"] = [{"passage_id": "p1", "exhibit_id": dc["exhibits"][0]["exhibit_id"], "quote": "Q4 ML Evaluation Pipeline Audit (EVAL-RC28A0-01)"}]
        dc["facts"] = [{"fact_id": "f1", "passage_id": "p1", "statement": "Audit scope.", "status": "in_force"}]
        dc["claims"] = [{"claim_id": "cl1", "statement": "Audit verified.", "fact_ids": ["f1"], "supported": True}]
        dc["noise"] = [{"exhibit_id": dc["exhibits"][0]["exhibit_id"], "quote": "Overview", "relevant": False}]
        r12_grounding.populate_offsets_and_grounding(
            dc,
            {ex["exhibit_id"]: edge_ex[ex["path"]].decode("utf-8") for ex in dc["exhibits"]},
        )
        dc["check"]["required_elements"] = [
            "Slide 1: Q4 ML Evaluation Pipeline Audit (EVAL-RC28A0-01)",
            "Slide 2: Q3 2026 Baseline Performance",
        ]
        res_edge = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=edge_ok, exhibits=edge_ex, programs=programs))
        self.assertTrue(res_edge["ok"], res_edge["defects"])

        # 9. Regression check: tools.chain calc("18*15") passes when prior tool returned formatted/unit or Bangla digits,
        # while truly standalone step-1 calc("18*15") fails deterministically.
        from r12_semantics import validate_dependent_tool_chain
        from r12_grounding import validate_case_receipts_doc_read_and_numbers

        comma_msgs = [
            {"role": "user", "content": "Report total revenue and scores 4,2."},
            {
                "role": "assistant",
                "content": "Annual ceiling is 10,000,000 across splits 4,2 (group 36,50,000 verified) [e1].",
            },
        ]
        validate_case_receipts_doc_read_and_numbers(
            "num-comma-scale-ok",
            "reasoning.math",
            comma_msgs,
            {"e1": "Revenue target 10M with sub-budget 36.5 lakh verified; pair scores: 4, 2."},
            "10,000,000; 4,2; 36,50,000",
            comma_msgs[1]["content"],
        )
        # Lowercase '10 m' (meters) must NOT act as 10M (10,000,000) scale cue
        with self.assertRaises(ValueError):
            validate_case_receipts_doc_read_and_numbers(
                "num-meters-fail",
                "reasoning.math",
                comma_msgs,
                {"e1": "Corridor width is 10 m and group total is 36,50,000; pair scores: 4, 2."},
                "10,000,000; 4,2; 36,50,000",
                comma_msgs[1]["content"],
            )

        formatted_chain_msgs = [
            {"role": "user", "content": "Compute batch total."},
            {"role": "assistant", "content": "Read rate table.", "tool_calls": [{"id": "t1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]},
            {"role": "tool", "tool_call_id": "t1", "content": "Rate=18.5kg\nShift=১৫hrs"},
            {"role": "assistant", "content": "Retry check on sheet 2.", "tool_calls": [{"id": "t2", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "2"}}]},
            {"role": "tool", "tool_call_id": "t2", "content": "Confirmed batch factor 18"},
            {"role": "assistant", "content": "Multiply retrieved figures.", "tool_calls": [{"id": "t3", "name": "calc", "arguments": {"expression": "18*15"}}]},
            {"role": "tool", "tool_call_id": "t3", "content": "270"},
            {"role": "assistant", "content": "Total is 270."},
        ]
        validate_dependent_tool_chain("r4b373-unit", "tools.chain", formatted_chain_msgs)
        standalone_chain_msgs = [
            {"role": "user", "content": "Compute batch total."},
            {"role": "assistant", "content": "Calculate product first.", "tool_calls": [{"id": "t1", "name": "calc", "arguments": {"expression": "18*15"}}]},
            {"role": "tool", "tool_call_id": "t1", "content": "270"},
            {"role": "assistant", "content": "Read e1.", "tool_calls": [{"id": "t2", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]},
            {"role": "tool", "tool_call_id": "t2", "content": "270 verified"},
            {"role": "assistant", "content": "Read e2.", "tool_calls": [{"id": "t3", "name": "doc.read", "arguments": {"exhibit_id": "e2", "pages": "1"}}]},
            {"role": "tool", "tool_call_id": "t3", "content": "Done"},
            {"role": "assistant", "content": "Total is 270."},
        ]
        with self.assertRaises(ValueError):
            validate_dependent_tool_chain("r4b373-bad", "tools.chain", standalone_chain_msgs)

        # 10. Regression check: 24/7 & ২৪/৭ idioms never false-fail as untraced "24", while ungrounded "24" fails
        validate_case_receipts_doc_read_and_numbers(
            "num-24-7-idiom-ok",
            "documents.read",
            [
                {"role": "user", "content": "Confirm operations monitoring schedule."},
                {"role": "assistant", "content": "Support runs 24/7 (২৪/৭) per policy [e1]."},
            ],
            {"e1": "Round-the-clock operations center stays staffed continuously."},
            "24/7",
            "Support runs 24/7 (২৪/৭) per policy [e1].",
        )
        with self.assertRaises(ValueError):
            validate_case_receipts_doc_read_and_numbers(
                "num-24-ungrounded-fail",
                "documents.read",
                [
                    {"role": "user", "content": "Confirm operations hours."},
                    {"role": "assistant", "content": "Total is 24 hours per policy [e1]."},
                ],
                {"e1": "Round-the-clock operations center stays staffed continuously."},
                "24",
                "Total is 24 hours per policy [e1].",
            )
        # 10b. Bangla date/ordinals, clock time, slash date, and programs/<cid>/ constants never false-fail
        validate_case_receipts_doc_read_and_numbers(
            "num-bn-ord-prog-ok",
            "discovery.search",
            [
                {"role": "user", "content": "Review solver capacity [e1]."},
                {
                    "role": "assistant",
                    "content": "২৪শে ডিসেম্বর 10:00 AM (14/12/2026) ও **ধারা ২৪** অনুযায়ী ২৫তম পরীক্ষায় CAPACITY 900 এবং limit 25 বজায় আছে [e1]।",
                },
            ],
            {"e1": "Policy bulletin issued cleanly."},
            "সক্ষমতা ৯০০ ও সীমা ২৫",
            "২৪শে ডিসেম্বর 10:00 AM (14/12/2026) ও **ধারা ২৪** অনুযায়ী ২৫তম পরীক্ষায় CAPACITY 900 এবং limit 25 বজায় আছে [e1]।",
            prog_files={"checker.py": b"CAPACITY = 900\nLIMIT = 25\n"},
        )
        with self.assertRaises(ValueError):
            validate_case_receipts_doc_read_and_numbers(
                "num-900-no-prog-fail",
                "documents.read",
                [
                    {"role": "user", "content": "Check capacity."},
                    {"role": "assistant", "content": "Total capacity is 900 units [e1]."},
                ],
                {"e1": "Policy bulletin issued cleanly."},
                "900",
                "Total capacity is 900 units [e1].",
            )

        # 11. Regression check: naive ISO-8601 timestamp (no Z) & legacy created_at fallback both validate cleanly
        self.assertIsNotNone(r12.CREATED_RE.fullmatch("2026-12-13T14:49:46.123456"))
        self.assertIsNotNone(r12.CREATED_RE.fullmatch("2026-12-13T14:49:46+0600"))

        # 12. Prompt-vs-validator parity: extract & run prompt's embedded Python helpers directly
        import re as _re

        prompt_path = Path(__file__).resolve().parent.parent / "Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
        prompt_md = prompt_path.read_text(encoding="utf-8")
        py_blocks = _re.findall(r"^```python\r?\n([\s\S]*?)^```\s*$", prompt_md, _re.M)
        ns: dict = {}
        for blk in py_blocks:
            if any(fn in blk for fn in ("def choose_r12_focus", "def slice_doc_pages", "def stamp_case_grounding_and_receipts")):
                exec(blk, ns)
        dossier = ns["build_long_dossier"]("Parity Check", 140)
        self.assertGreaterEqual(len(dossier), 90_000)
        excerpt = ns["slice_doc_pages"](dossier, 2, 3)
        self.assertIn(excerpt, dossier)
        self.assertTrue(excerpt.startswith("[Page 2]"))
        self.assertIn("[Page 3]", excerpt)
        self.assertNotIn("[Page 4]", excerpt)
        self.assertEqual(ns["slice_doc_pages"]("one page only", 1), "one page only")
        with self.assertRaises(ValueError):
            ns["slice_doc_pages"]("one page only", 2)
        syn_case = {
            "case_id": "parity-0001",
            "task": "documents.read",
            "language": "bn",
            "difficulty": 3,
            "messages": [
                {"role": "user", "content": "দৈনিক উৎপাদন কত?"},
                {"role": "assistant", "content": "দৈনিক উৎপাদন ২৫০ একক [e1]।"},
            ],
            "exhibits": [{"exhibit_id": "e1"}],
            "answer": "২৫০ একক",
            "check": {"type": "citations", "required": ["e1"]},
            "passages": [],
            "facts": [{"fact_id": "f1", "statement": "দৈনিক উৎপাদন ২৫০ একক।", "status": "active"}],
            "claims": [{"claim_id": "cl1", "statement": "উৎপাদন ২৫০ একক।", "fact_ids": ["f1"]}],
            "conflicts": [{"description": "পুরনো খসড়া বনাম নতুন সার্কুলার"}],
            "hypotheses": [{"hypothesis": "মান সঠিক", "status": "confirmed"}],
            "obligations": [{"deliverable": "output_rate", "status": "met"}],
            "citations": [{"claim": "২৫০", "exhibit_id": "e1", "quote": "২৫০ একক"}],
            "noise": [],
        }
        ns["stamp_case_grounding_and_receipts"](syn_case, {"e1": "দৈনিক উৎপাদন ২৫০ একক অনুমোদিত।"})
        ns["pre_zip_hard_gate"](syn_case, {"e1": "দৈনিক উৎপাদন ২৫০ একক অনুমোদিত।"})
        self.assertEqual(syn_case["hypotheses"][0]["status"], "supported")
        self.assertEqual(syn_case["conflicts"][0]["topic"], "পুরনো খসড়া বনাম নতুন সার্কুলার")
        self.assertEqual(syn_case["obligations"][0]["slot"], "output_rate")
        self.assertEqual(syn_case["obligations"][0]["state"], "delivered")
        bad_mix_case = json.loads(json.dumps(syn_case))
        bad_mix_case["messages"][1]["content"] = "দৈনিক ৮টি ধাপে 15 একক [e1]।"
        with self.assertRaises(AssertionError):
            ns["pre_zip_hard_gate"](bad_mix_case, {"e1": "দৈনিক উৎপাদন ২৫০ একক অনুমোদিত।"})

        # 13. Regression checks: prog_files cwd receipt, stderr AssertionError, feasible:false, discovery attempt3.py, & evaluation mix bypass
        import hashlib as _hl
        import r12_grounding as _r12g

        def _sha_s(t: str) -> str:
            return _hl.sha256(t.encode("utf-8")).hexdigest()

        cwd_code = "import helper_mod\nprint(helper_mod.VALUE)"
        cwd_out = "42\n"
        _r12g.validate_case_receipts_doc_read_and_numbers(
            "cwd-receipt-0001",
            "discovery.search",
            [
                {"role": "user", "content": "Run helper check."},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "t1", "name": "python.run", "arguments": {"code": cwd_code}}]},
                {
                    "role": "tool",
                    "tool_call_id": "t1",
                    "content": cwd_out,
                    "execution_receipt": {
                        "tool_name": "python.run",
                        "code_sha256": _sha_s(cwd_code),
                        "python_version": "3.12.0",
                        "stdout": cwd_out,
                        "exit_code": 0,
                        "result_sha256": _sha_s(cwd_out),
                    },
                },
                {"role": "assistant", "content": "Computed value 42 [e1]."},
            ],
            {"e1": "Target metric reference: 42."},
            "42",
            "Computed value 42 [e1].",
            execute_python=True,
            prog_files={"helper_mod.py": b"VALUE = 42\n"},
        )

        self.assertTrue(r12._is_tool_result_failure('{"feasible": false, "gap": 1}'))
        self.assertTrue(r12._is_tool_result_failure('{"ok": false}'))

        err_code = "assert False, 'boom_trace'"
        with tempfile.TemporaryDirectory() as td_z:
            # Verify stamp_case_grounding_and_receipts captures stderr on non-zero exit & avoids duplicate hardcoded conflict strings
            err_case = {
                "case_id": "err-0001",
                "task": "tools.chain",
                "language": "en",
                "difficulty": 3,
                "messages": [
                    {"role": "user", "content": "Check failure mode."},
                    {"role": "assistant", "content": "", "tool_calls": [{"id": "te", "name": "python.run", "arguments": {"code": err_code}}]},
                    {"role": "tool", "tool_call_id": "te", "content": "failed"},
                    {"role": "assistant", "content": "AssertionError captured cleanly."},
                ],
                "noise": [{"exhibit_id": "e1", "quote": "deprecated figure", "relevant": True, "note": "tariff_erratum_v2"}],
                "citations": [],
                "passages": [],
            }
            ns["stamp_case_grounding_and_receipts"](err_case, {"e1": "deprecated figure in annex"})
            self.assertEqual(err_case["messages"][2]["execution_receipt"]["exit_code"], 1)
            self.assertIn("AssertionError", err_case["messages"][2]["execution_receipt"]["stdout"])
            self.assertEqual(err_case["conflicts"][0]["topic"], "tariff_erratum_v2")

        # Verify discovery.search runs final attempt3.py instead of failing baseline attempt1.py
        r12._run_case_programs(
            "disc-ep-0001",
            {
                "programs/disc-ep-0001/attempt1.py": b"import sys; sys.exit(1)\n",
                "programs/disc-ep-0001/attempt2.py": b"print('final-ok')\n",
                "programs/disc-ep-0001/checker.py": b"def ok(): return True\n",
            },
            "final-ok",
            {"type": "program_tests"},
            task="discovery.search",
        )

        # Verify >2 skills with split='evaluation' cannot bypass validate_batch_course_mix
        eval_fake_cases = [{"task": "code.write"} for _ in range(10)]
        eval_fake_meta = [
            {"family_id": f"f-{i}", "split": "evaluation", "skill": sk}
            for i, sk in enumerate(["coding_assist", "coding_assist", "coding_assist", "research", "math_python", "report", "presentation", "explanation", "abstain", "discovery"])
        ]
        with self.assertRaises(ValueError):
            _r12g.validate_batch_course_mix(eval_fake_cases, eval_fake_meta, {"noise_cases": 8, "multi_exhibit_2plus": 8, "assistant_chars": 5000, "tool_chars": 2000})

        # Verify choose_r12_focus never yields compiler/parser/scheduler/tokenizer keywords & pre_zip_hard_gate rejects them
        _sw_re = _re.compile(r"\b(?:compiler|lexer|tokenizer|parser\s+combinator|bytecode\s+vm|virtual\s+machine|task\s+scheduler|schema\s+migrator|kv\s+store|raft\s+consensus|mini[-\s]+interpreter)\b", _re.I)
        for _ in range(100):
            foc = ns["choose_r12_focus"]()
            self.assertIsNone(_sw_re.search(foc["code_debug_focus"]))
            self.assertIsNone(_sw_re.search(foc["code_write_focus"]))
            self.assertIsNone(_sw_re.search(" ".join(foc["assigned_domains"])))
        sw_case = json.loads(json.dumps(syn_case))
        sw_case["task"] = "code.write"
        sw_case["skill"] = "coding_assist"
        sw_case["messages"][0]["content"] = "Build an ssa dead code compiler pass for bytecode."
        with self.assertRaises(AssertionError):
            ns["pre_zip_hard_gate"](sw_case, {"e1": "দৈনিক উৎপাদন ২৫০ একক অনুমোদিত।"})

        # Verify n=30 half-up rounding matches JS Math.round (need 5, not Python round(4.5)=4)
        thirty_cases = [{"task": "discovery.search" if i < 4 else ("reasoning.math" if i < 9 else "documents.read")} for i in range(30)]
        thirty_meta = [{"family_id": f"fm-{i}", "split": "train", "skill": "discovery" if i < 4 else ("math_python" if i < 9 else ("presentation" if i == 9 else ("explanation" if i == 10 else "research")))} for i in range(30)]
        with self.assertRaises(ValueError):
            _r12g.validate_batch_course_mix(thirty_cases, thirty_meta, {"noise_cases": 25, "multi_exhibit_2plus": 25, "assistant_chars": 8000, "tool_chars": 4000})

        # Verify prompt stamp_case_grounding_and_receipts auto-trims oversized doc.read dumps, snaps wrapped whitespace quotes, promotes inline [e1], & pre_zip_hard_gate catches untraced mental math
        long_ex_body = "[Page 1]\n" + ("Approved schedule metric row 100.\n" * 200) + "[Page 2]\nFinal audited rate\n   is 750 BDT.\n" + ("Trailing note.\n" * 120) + "[Page 3]\n" + ("Appendix row.\n" * 150)
        heal_doc_case = {
            "case_id": "heal-doc-0001",
            "task": "documents.read",
            "language": "en",
            "difficulty": 3,
            "approach": "fetch_and_cite",
            "messages": [
                {"role": "user", "content": "What is the audited rate?"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "d1", "name": "doc.read", "arguments": {"exhibit_id": "e1"}}]},
                {"role": "tool", "tool_call_id": "d1", "content": long_ex_body},
                {"role": "assistant", "content": "Audited rate is 750 BDT [e1]."},
            ],
            "exhibits": [{"exhibit_id": "e1"}],
            "answer": "750 BDT",
            "check": {"type": "citations", "required": ["e1"]},
            "passages": [{"passage_id": "p1", "exhibit_id": "e1", "quote": "Final audited rate is 750 BDT."}],
            "facts": ["Final audited rate is 750 BDT."],
            "claims": [{"claim_id": "cl1", "statement": "Rate 750 BDT.", "fact_ids": ["f1"]}],
            "conflicts": [],
            "hypotheses": [],
            "obligations": ["audited_rate_bdt"],
            "citations": [],
            "noise": [],
        }
        ns["stamp_case_grounding_and_receipts"](heal_doc_case, {"e1": long_ex_body})
        self.assertEqual(heal_doc_case["messages"][1]["tool_calls"][0]["arguments"], {"exhibit_id": "e1", "pages": "2"})
        self.assertEqual(heal_doc_case["messages"][2]["content"], ns["slice_doc_pages"](long_ex_body, 2))
        self.assertEqual(ns["calc_exact"]("400 * 1.15"), ("460", 460))
        self.assertEqual(ns["calc_exact"]("round(2.675, 2)"), ("2.68", 2.68))
        self.assertEqual(ns["calc_exact"]("১২,৫০০ + 8350"), ("20850", 20850))
        self.assertEqual(ns["calc_exact"]("10 / 3")[0], "3.333333")
        with self.assertRaises(ValueError):
            ns["calc_exact"]("sqrt(16)")
        with self.assertRaises(ValueError):
            ns["calc_exact"]("2 ** 8")
        self.assertEqual(len(heal_doc_case["citations"]), 1)
        self.assertEqual(heal_doc_case["obligations"][0]["slot"], "audited_rate_bdt")
        ns["pre_zip_hard_gate"](heal_doc_case, {"e1": long_ex_body})

        untraced_case = json.loads(json.dumps(heal_doc_case))
        untraced_case["answer"] = "750 plus 24 = 774"
        with self.assertRaises(AssertionError):
            ns["pre_zip_hard_gate"](untraced_case, {"e1": long_ex_body})

        # Verify _bengalify_prose converts bare mixed ASCII prose numbers in bn cases cleanly while protecting technical IDs & failing raw mixed pre_zip_hard_gate directly
        bn_mix_heal = json.loads(json.dumps(syn_case))
        bn_mix_heal["messages"][1]["content"] = "মোট ০২টি ধাপে 141 টাকা ও ১৫টি ইউনিট RFC 9457 অনুসারে অনুমোদিত [e1]।"
        bn_mix_heal["answer"] = "141 টাকা"
        ex_bn_heal = {"e1": "মোট ১৪১ টাকা ও ১৫টি ইউনিট অনুমোদিত। দৈনিক উৎপাদন ২৫০ একক অনুমোদিত।"}
        ns["stamp_case_grounding_and_receipts"](bn_mix_heal, ex_bn_heal)
        ns["pre_zip_hard_gate"](bn_mix_heal, ex_bn_heal)
        self.assertIn("১৪১", bn_mix_heal["messages"][1]["content"])
        self.assertIn("RFC 9457", bn_mix_heal["messages"][1]["content"])

        # Verify missing user-requested table fails pre_zip_hard_gate unless abstaining
        tbl_fail = json.loads(json.dumps(syn_case))
        tbl_fail["language"] = "en"
        tbl_fail["messages"] = [
            {"role": "user", "content": "Compare the two rates in a table."},
            {"role": "assistant", "content": "Rate A is 250 units [e1]."},
        ]
        tbl_fail["answer"] = "250 units"
        tbl_fail["citations"] = [{"claim": "rate", "exhibit_id": "e1", "quote": "rate 250 units"}]
        with self.assertRaises(AssertionError):
            ns["pre_zip_hard_gate"](tbl_fail, {"e1": "Official rate 250 units approved."})

        # Verify Dec-14 quality gates: missing target_mix_tag, first_visible_turn out of range, duplicate (task, answer), short median answer
        res_no_mix = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(batch_id="nomix", target_mix_tag=None))
        self.assertFalse(res_no_mix["ok"])
        self.assertTrue(any("target_mix_tag" in d for d in res_no_mix["defects"]))

        cases_dup, ex_dup, prog_dup = _make_base_10_cases()
        cases_dup[7]["answer"] = cases_dup[6]["answer"]
        res_dup = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(batch_id="dup1", cases=cases_dup, exhibits=ex_dup, programs=prog_dup))
        self.assertFalse(res_dup["ok"])
        self.assertTrue(any("Duplicate (task, answer)" in d for d in res_dup["defects"]))

        cases_fvt, ex_fvt, prog_fvt = _make_base_10_cases()
        cases_fvt[6]["exhibits"][0]["first_visible_turn"] = 3
        res_fvt = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(batch_id="fvt1", cases=cases_fvt, exhibits=ex_fvt, programs=prog_fvt))
        self.assertFalse(res_fvt["ok"])
        self.assertTrue(any("first_visible_turn" in d for d in res_fvt["defects"]))

        cases_var, ex_var, prog_var = _make_base_10_cases()
        cases_var[7]["variant_of"] = cases_var[6]["case_id"]
        res_var = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(batch_id="var1", cases=cases_var, exhibits=ex_var, programs=prog_var))
        self.assertFalse(res_var["ok"])
        self.assertTrue(any("variant_of" in d for d in res_var["defects"]))

        # Verify calc allows realistic compound-interest exponents (>20 up to 1000)
        import r12_grounding as _r12g_exp
        self.assertAlmostEqual(_r12g_exp.safe_eval_calc("round((1 + 0.005) ** 360, 4)"), 6.0226, places=4)

        # Verify Wave 2 Human Bangla Supply (wave2_bangla_3turn & wave2_unfamiliar_tools) validation
        import r12_semantics as _r12s_w2
        w2_cases = []
        w2_metas = []
        w2_sigs = []
        for wi in range(10):
            cid = f"w2-{wi:04d}"
            is_clr = wi in (0, 1)
            is_dec = wi in (2, 3)
            w2_cases.append({
                "case_id": cid,
                "task": "abstain" if is_dec else "conversation.multiturn",
                "language": "bn",
                "approach": "clarify_first" if is_clr else ("abstain" if is_dec else "fetch_and_cite"),
                "difficulty": 3,
                "answer": f"বিস্তারিত বাংলা উত্তর ও ব্যাখ্যা নম্বর {wi} যা নথি থেকে যাচাইকৃত।",
                "messages": [
                    {"role": "user", "content": "প্রথম প্রশ্ন"},
                    {"role": "assistant", "content": "প্রথম উত্তর" if not is_clr else "কোনটি চাচ্ছেন স্পষ্ট করুন?"},
                    {"role": "user", "content": "দ্বিতীয় প্রশ্ন"},
                    {"role": "assistant", "content": "দ্বিতীয় উত্তর"},
                    {"role": "user", "content": "তৃতীয় প্রশ্ন"},
                    {"role": "assistant", "content": "বিস্তারিত প্রমাণভিত্তিক বাংলা চূড়ান্ত উত্তর [e1] যেখানে পূর্ণ যুক্তি ও ফলাফল ব্যাখ্যা করা হয়েছে।"},
                ],
                "family_id": f"fam-w2-{wi // 3}",
            })
            w2_metas.append({"split": "train", "skill": "abstain" if is_dec else "multiturn", "family_id": f"fam-w2-{wi // 3}"})
            w2_sigs.append({
                "approach": "clarify_first" if is_clr else ("abstain" if is_dec else "fetch_and_cite"),
                "has_honoured_correction": False,
                "has_text_exhibits": False,
                "is_bn_grounded": True,
            })
        _r12g_exp.validate_batch_course_mix(
            w2_cases,
            w2_metas,
            {"assistant_chars": 1500, "tool_chars": 500, "target_mix_tag": "wave2_bangla_3turn"},
        )
        _r12s_w2.validate_batch_semantic_quality(w2_cases, w2_metas, w2_sigs, "wave2_bangla_3turn")
        w2_bad_lang = json.loads(json.dumps(w2_cases))
        for k in range(5):
            w2_bad_lang[k]["language"] = "en"
        with self.assertRaises(ValueError):
            _r12g_exp.validate_batch_course_mix(
                w2_bad_lang,
                w2_metas,
                {"assistant_chars": 1500, "tool_chars": 500, "target_mix_tag": "wave2_bangla_3turn"},
            )
        with self.assertRaises(ValueError):
            _r12g_exp.validate_batch_course_mix(
                w2_cases,
                w2_metas,
                {"assistant_chars": 1500, "tool_chars": 500, "target_mix_tag": "wave2_unfamiliar_tools", "declared_tools": set()},
            )

    def test_explanation_bold_steps_and_lazy_rejection(self) -> None:
        cases, exhibits, programs = _make_base_10_cases()
        bold_cases = json.loads(json.dumps(cases))
        expl = next(c for c in bold_cases if c.get("skill") == "explanation")
        req_ids = (expl.get("check") or {}).get("required") or []
        cite_str = "".join(f"[{eid}]" for eid in req_ids)
        expl["messages"][-1] = {
            "role": "assistant",
            "content": f"- **Step 1:** Check rule {cite_str}.\n- **ধাপ ২:** Summarize result.\nDone.",
        }
        expl["answer"] = f"Stepwise explanation ready {cite_str}".strip()
        expl["check"] = {"type": "citations", "required": req_ids}
        res_ok = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bold_cases, exhibits=exhibits, programs=programs))
        self.assertTrue(res_ok["ok"], res_ok["defects"])

        lazy_cases = json.loads(json.dumps(cases))
        lazy = next(c for c in lazy_cases if c.get("skill") == "explanation")
        lazy_req_ids = (lazy.get("check") or {}).get("required") or []
        lazy_cite_str = "".join(f"[{eid}]" for eid in lazy_req_ids)
        lazy["messages"] = [
            {"role": "user", "content": "Explain briefly."},
            {"role": "assistant", "content": f"Brief note without steps {lazy_cite_str}."},
        ]
        for ex in lazy.get("exhibits") or []:
            ex["first_visible_turn"] = 1
        lazy["answer"] = f"Brief note {lazy_cite_str}".strip()
        lazy["check"] = {"type": "citations", "required": lazy_req_ids}
        res_bad = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=lazy_cases, exhibits=exhibits, programs=programs))
        self.assertFalse(res_bad["ok"])
        self.assertIn("step-by-step teaching structure", res_bad["defects"][0])

    def test_assistant_ratio_counts_reasoning_content_and_rejects_thin_batches(self) -> None:
        base_cases, base_ex, base_progs = _make_base_10_cases()

        def _build_ratio_cases(rc_len: int):
            c_copy = json.loads(json.dumps(base_cases))
            e_copy = dict(base_ex)
            for ci, c in enumerate(c_copy):
                tc_by_id = {}
                for m in c.get("messages") or []:
                    if m.get("role") == "assistant" and m.get("tool_calls"):
                        m["content"] = ""
                        m["reasoning_content"] = ("Inspect exhibit clause carefully. " * 30)[:rc_len] if rc_len > 0 else ""
                        for tc in m.get("tool_calls") or []:
                            tc_by_id[tc.get("id")] = tc
                    elif m.get("role") == "tool":
                        tc = tc_by_id.get(m.get("tool_call_id"))
                        if tc and tc.get("name") == "doc.read":
                            ex_id = str((tc.get("arguments") or {}).get("exhibit_id") or "").strip()
                            ex_obj = next((e for e in (c.get("exhibits") or []) if e.get("exhibit_id") == ex_id), None)
                            if ex_obj and ex_obj.get("path") in e_copy:
                                pad = "\n".join(f"Ref clause {ci}-{ex_id}-{k}: log record." for k in range(42))
                                orig_txt = e_copy[ex_obj["path"]].decode("utf-8")
                                nxt = (orig_txt + "\n" + pad)[:2380]
                                e_copy[ex_obj["path"]] = nxt.encode("utf-8")
                                m["content"] = nxt
            return _make_r12_zip_bytes(cases=c_copy, exhibits=e_copy, programs=base_progs)

        res_ok = r12.validate_r12_zip_bytes(_build_ratio_cases(700))
        self.assertTrue(res_ok["ok"], res_ok["defects"])
        res_thin = r12.validate_r12_zip_bytes(_build_ratio_cases(32))
        self.assertFalse(res_thin["ok"])
        self.assertIn("Assistant turn ratio too thin", res_thin["defects"][0])

    def test_dec15_hardening_compression_deliverable_tools_url_needs_fix_precision(self) -> None:
        base_cases, base_ex, base_progs = _make_base_10_cases()

        # 1) >=5x compression on >=30KB exhibit rejected
        comp_ex = dict(base_ex)
        comp_ex["exhibits/b001-0001/e1.txt"] = (
            base_ex["exhibits/b001-0001/e1.txt"]
            + ("\nTelemetry verification sentence line alpha without pipe delimiter.\n" * 600).encode("utf-8")
        )
        res_comp = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=base_cases, exhibits=comp_ex, programs=base_progs))
        self.assertFalse(res_comp["ok"])
        self.assertIn("compresses", res_comp["defects"][0])

        # 2) Placeholder Craftly name in tools_used rejected (an upload repairs it first, r12_attribution.py)
        ph_cases = json.loads(json.dumps(base_cases))
        ph_cases[0]["tools_used"] = [{"name": "Developed by Craftly's Development Team", "purpose": "drafting"}]
        res_ph = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=ph_cases, exhibits=base_ex, programs=base_progs))
        self.assertFalse(res_ph["ok"])
        self.assertIn("real drafting tool", res_ph["defects"][0])

        # 3) documents.create citing a deliverable exhibit rejected
        deliv_cases = json.loads(json.dumps(base_cases))
        dc = next(c for c in deliv_cases if c.get("task") == "documents.create")
        dc["exhibits"][0]["role"] = "deliverable"
        res_dc = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=deliv_cases, exhibits=base_ex, programs=base_progs))
        self.assertFalse(res_dc["ok"])
        self.assertIn("deliverable", res_dc["defects"][0])

        # 4) discovery.search 2-sig-fig rounding ("5.1E+2" vs 512) rejected
        sci_cases = json.loads(json.dumps(base_cases))
        dsc = next(c for c in sci_cases if c.get("task") == "discovery.search")
        dsc["answer"] = "5.1E+2"
        dsc["check"] = {"type": "number", "value": 512, "tolerance": 5}
        res_sci = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=sci_cases, exhibits=base_ex, programs=base_progs))
        self.assertFalse(res_sci["ok"])

        # 5) non-invented document missing source_url rejected
        url_cases = json.loads(json.dumps(base_cases))
        url_cases[0]["exhibits"][0]["invented"] = False
        url_cases[0]["exhibits"][0]["source_url"] = None
        res_url = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=url_cases, exhibits=base_ex, programs=base_progs))
        self.assertFalse(res_url["ok"])
        self.assertIn("source_url", res_url["defects"][0])

        # 6) review.verdict == 'needs_fix' is held back (CORPUS-NOTE-16DEC: never upload needs_fix)
        nf_cases = json.loads(json.dumps(base_cases))
        nf_cases[0]["review"] = {"reviewer": "craftly-qa-01", "date": "2026-12-15", "verdict": "needs_fix", "reason": "Manual QA note"}
        res_nf = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=nf_cases, exhibits=base_ex, programs=base_progs))
        self.assertFalse(res_nf["ok"])
        self.assertIn("only approved cases", res_nf["defects"][0])

    def test_dec16_gate_exact_bytes_self_citation_and_approved_only(self) -> None:
        base_cases, base_ex, base_progs = _make_base_10_cases()

        def run(cases, exhibits=None):
            return r12.validate_r12_zip_bytes(
                _make_r12_zip_bytes(cases=cases, exhibits=exhibits or base_ex, programs=base_progs)
            )

        # Baseline passes.
        self.assertTrue(run(base_cases)["ok"])

        # needs_revision / rejected are held back too.
        for verdict in ("needs_revision", "rejected"):
            vc = json.loads(json.dumps(base_cases))
            vc[0]["review"]["verdict"] = verdict
            res = run(vc)
            self.assertFalse(res["ok"])
            self.assertIn("only approved cases", res["defects"][0])

        # Correct byte offsets pass; offsets one byte off are rejected.
        ex_txt = base_ex["exhibits/b001-0001/e1.txt"].decode("utf-8")
        cit = base_cases[0]["citations"][0]
        good_bs = len(ex_txt[: cit["char_start"]].encode("utf-8"))
        good_be = good_bs + len(cit["quote"].encode("utf-8"))
        ok_cases = json.loads(json.dumps(base_cases))
        ok_cases[0]["citations"][0].update({"byte_start": good_bs, "byte_end": good_be})
        self.assertTrue(run(ok_cases)["ok"], run(ok_cases)["defects"])
        bad_cases = json.loads(json.dumps(base_cases))
        bad_cases[0]["citations"][0].update({"byte_start": good_bs + 1, "byte_end": good_be + 1})
        res_bad = run(bad_cases)
        self.assertFalse(res_bad["ok"])
        self.assertIn("byte slice", res_bad["defects"][0])
        half_cases = json.loads(json.dumps(base_cases))
        half_cases[0]["passages"][0]["byte_start"] = good_bs
        res_half = run(half_cases)
        self.assertFalse(res_half["ok"])
        self.assertIn("byte_start/byte_end", res_half["defects"][0])

        # Any task: citing an exhibit marked as the deliverable is rejected.
        dl_cases = json.loads(json.dumps(base_cases))
        dl_cases[0]["exhibits"][1]["role"] = "deliverable"
        res_dl = run(dl_cases)
        self.assertFalse(res_dl["ok"])
        self.assertIn("deliverable", res_dl["defects"][0])

        # documents.create citing its own slide heading is rejected.
        sc_cases = json.loads(json.dumps(base_cases))
        dc = next(c for c in sc_cases if c.get("task") == "documents.create")
        doc_path = next(e["path"] for e in dc["exhibits"] if e["exhibit_id"] == "d1")
        doc_txt = base_ex[doc_path].decode("utf-8")
        heading = dc["answer"].strip()
        sc_ex = dict(base_ex)
        sc_ex[doc_path] = (doc_txt + heading + "\n").encode("utf-8")
        start = len(doc_txt)
        dc["citations"].append({
            "claim": "deck headline",
            "exhibit_id": "d1",
            "quote": heading,
            "char_start": start,
            "char_end": start + len(heading),
        })
        res_sc = run(sc_cases, sc_ex)
        self.assertFalse(res_sc["ok"])
        self.assertIn("own slide heading", res_sc["defects"][0])

        # An exhibit with a UTF-8 BOM is rejected (offsets would not match stored bytes).
        bom_ex = dict(base_ex)
        bom_ex["exhibits/b001-0001/e1.txt"] = b"\xef\xbb\xbf" + base_ex["exhibits/b001-0001/e1.txt"]
        res_bom = run(base_cases, bom_ex)
        self.assertFalse(res_bom["ok"])
        self.assertIn("BOM", res_bom["defects"][0])

    def test_phase2_shared_library_astra_abc_and_witness_sandbox(self) -> None:
        base_cases, base_ex, base_progs = _make_base_10_cases()
        lib_txt = "নদী বন্দর শুল্ক বিধি (ঢাকা): ২০২৫ সাল থেকে কার্যকর ফি ৪৫০ টাকা।"
        lib_bytes = lib_txt.encode("utf-8")
        checker_src = b'import json, sys\np = json.load(sys.stdin)\nprint(json.dumps({"feasible": True, "score": sum(p["items"])}))\n'
        checker_sha = hashlib.sha256(checker_src).hexdigest()
        lib_index = json.dumps({
            "documents": [{
                "doc_id": "lib_dhaka_2025",
                "version": "2025.1",
                "path": "library/dhaka_2025.txt",
                "sha256": hashlib.sha256(lib_bytes).hexdigest(),
                "issued_at": "2025-01-10",
                "first_public_at": "2025-01-15",
                "effective_from": "2025-01-15",
                "effective_to": None,
                "supersedes": "lib_dhaka_2021",
                "scope": "Dhaka",
                "author": "Bangladesh Inland Water Authority",
                "source_url": "https://biwta.gov.bd/tariffs/dhaka-2025",
                "licence": "gov-open-data",
            }]
        }, ensure_ascii=False, indent=2).encode("utf-8")

        extra_ex = dict(base_ex)
        extra_ex["library/index.json"] = lib_index
        extra_ex["library/dhaka_2025.txt"] = lib_bytes

        p2_cases = json.loads(json.dumps(base_cases))
        p2_cases[0]["capture_date"] = "2025-12-01"
        p2_cases[0]["question_published_at"] = "2026-02-15"
        p2_cases[0]["seen_anywhere"] = False
        p2_cases[0]["effective_scope"] = "Dhaka"
        p2_cases[0]["library_refs"] = ["lib_dhaka_2025"]
        p2_cases[0]["exhibits"].append({"exhibit_id": "lib1", "doc_id": "lib_dhaka_2025", "kind": "document", "first_visible_turn": 1, "invented": False})
        p2_cases[0]["passages"].append({"passage_id": "p_lib", "exhibit_id": "lib1", "quote": lib_txt, "char_start": 0, "char_end": len(lib_txt), "byte_start": 0, "byte_end": len(lib_bytes)})
        p2_cases[0]["citations"].append({"claim": "Dhaka tariff is 450", "exhibit_id": "lib1", "quote": lib_txt, "char_start": 0, "char_end": len(lib_txt), "byte_start": 0, "byte_end": len(lib_bytes)})
        p2_cases[0]["messages"] = [
            *p2_cases[0]["messages"][:-1],
            {"role": "assistant", "content": "Searching shared library index first.", "tool_calls": [{"id": "ls1", "name": "search", "arguments": {"query": "Dhaka tariff"}}]},
            {"role": "tool", "tool_call_id": "ls1", "content": json.dumps([{"doc_id": "lib_dhaka_2025", "scope": "Dhaka"}])},
            {"role": "assistant", "content": "Reading Dhaka library doc verbatim.", "tool_calls": [{"id": "lr1", "name": "read", "arguments": {"doc_id": "lib_dhaka_2025", "span": "0-80"}}]},
            {"role": "tool", "tool_call_id": "lr1", "content": lib_txt},
            {"role": "assistant", "content": "March stipends total 16,250 [e1] (superseding February draft [e2]); Dhaka library tariff is 450 [lib1]."},
        ]

        disc = next(c for c in p2_cases if c.get("task") == "discovery.search")
        cid_d = disc["case_id"]
        extra_progs = dict(base_progs)
        extra_progs[f"programs/{cid_d}/checker.py"] = checker_src
        disc["checker_hash"] = checker_sha
        disc["witness"] = {"items": [2, 3]}
        disc["problem"] = {"statement": "Minimize partition cost at n=2", "score_direction": "min", "n": 2}
        disc["attempts"] = [
            {"proposal": "invalid cardinality", "score": None, "feasible": False, "invalid": True, "verdict": "invalid", "proposal_mode": "direct", "drop_reason": "cardinality != 2"}
            if ai == 0 else
            {"program": f"programs/{cid_d}/attempt1.py", "score": 5 + (9 - ai), "verdict": "optimal" if ai == 9 else "suboptimal", "proposal_mode": "neutral_expansion" if ai % 2 == 0 else "direct"}
            for ai in range(10)
        ]
        extra_ex["scorer_only.jsonl"] = (json.dumps({"case_id": cid_d, "best_known": 5, "source_of_best_known": "OEIS benchmark"}) + "\n").encode("utf-8")

        res_ok = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=p2_cases, exhibits=extra_ex, programs=extra_progs))
        self.assertTrue(res_ok["ok"], res_ok["defects"])

        bad_mem = json.loads(json.dumps(p2_cases))
        bad_mem[0]["question_published_at"] = "2025-11-01"
        res_bad_mem = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_mem, exhibits=extra_ex, programs=extra_progs))
        self.assertFalse(res_bad_mem["ok"])
        self.assertIn("strictly after capture_date", res_bad_mem["defects"][0])

        bad_wit = json.loads(json.dumps(p2_cases))
        next(c for c in bad_wit if c.get("task") == "discovery.search")["witness"] = {"items": [10, 20]}
        res_bad_wit = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=bad_wit, exhibits=extra_ex, programs=extra_progs))
        self.assertFalse(res_bad_wit["ok"])
        self.assertIn("witness checker score", res_bad_wit["defects"][0])



if __name__ == "__main__":
    unittest.main()
