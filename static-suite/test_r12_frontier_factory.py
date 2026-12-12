import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

import r12_frontier_factory as ff
import r12_validator as r12
from test_r12_repo_sandbox import _pack_zip
from test_r12_validator import _make_base_10_cases


class R12FrontierFactoryTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("git"), "Requires git on PATH")
    def test_git_mutation_factory_open_dossier_and_eval_tuner(self) -> None:
        with tempfile.TemporaryDirectory(prefix="craftly_front_") as tmp:
            root = Path(tmp)
            repo = root / "sample_git_repo"
            repo.mkdir()
            (repo / "calc_mod.py").write_text(
                "def cap_rate(x: float) -> float:\n    if x <= 0:\n        return -1.0\n    return min(x, 100.0)\n",
                encoding="utf-8",
            )
            (repo / "test_calc_mod.py").write_text(
                "import unittest\nfrom calc_mod import cap_rate\nclass T(unittest.TestCase):\n"
                "    def test_zero(self): self.assertEqual(cap_rate(0), -1.0)\n"
                "    def test_ok(self): self.assertEqual(cap_rate(25), 25.0)\n",
                encoding="utf-8",
            )
            env = {
                "PATH": subprocess.os.environ.get("PATH", ""),
                "GIT_AUTHOR_NAME": "T",
                "GIT_AUTHOR_EMAIL": "t@example.com",
                "GIT_COMMITTER_NAME": "T",
                "GIT_COMMITTER_EMAIL": "t@example.com",
                "GIT_CONFIG_NOSYSTEM": "1",
            }
            subprocess.run(["git", "init", "-q"], cwd=str(repo), env=env, check=True)
            subprocess.run(["git", "config", "user.name", "T"], cwd=str(repo), env=env, check=True)
            subprocess.run(["git", "config", "user.email", "t@example.com"], cwd=str(repo), env=env, check=True)
            subprocess.run(["git", "add", "-A"], cwd=str(repo), env=env, check=True)
            subprocess.run(["git", "commit", "-q", "-m", "init"], cwd=str(repo), env=env, check=True)

            bundle = ff.run_git_mutation_case(
                case_id="b001-0001",
                git_repo=repo,
                target_rel="calc_mod.py",
                test_command="python3 -m unittest test_calc_mod.py",
                prompt="Fix cap_rate boundary bug when x == 0.",
            )
            cases, exhibits, _ = _make_base_10_cases()
            cases[0] = bundle["case"]
            exhibits.update(bundle["exhibits"])
            raw = _pack_zip("git_mut_ok", cases, exhibits, bundle["programs"])
            vres = r12.validate_r12_zip_bytes(raw)
            self.assertTrue(vres["ok"], vres["defects"])
            self.assertEqual(vres["summary"]["repo_grounded_cases"], 1)

            # Approach 2: Real open-data assembly produces >= 90K chars with low duplicate ratio
            dossier = ff.assemble_open_data_long_dossier(
                [Path(__file__).resolve().parent],
                title="Real Codebase Open Compendium",
                min_chars=91_000,
                erratum_note="Corrigendum: Keep <=400 line modules.",
            )
            self.assertGreaterEqual(dossier["char_count"], 90_000)
            self.assertLessEqual(dossier["duplicate_line_ratio"], 0.15)
            self.assertIsNotNone(dossier["erratum_page"])

            # Approach 3 & 4: Model balance + eval-driven weight tuner
            zdir = root / "zips"
            zdir.mkdir()
            (zdir / "b1.zip").write_bytes(raw)
            bal = ff.analyze_model_family_balance(zdir)
            self.assertIn("gemini", bal["shares"])

            tuned = ff.build_eval_targeted_batch_plan({
                "overall_accuracy": 0.72,
                "capability_scores": {
                    "abstain_precision": 0.50,
                    "bangla_nuance": 0.90,
                },
            })
            self.assertEqual(tuned["weak_capabilities"], [("abstain_precision", 0.5)])
            self.assertIn("abstain", tuned["recommended_task_multipliers"])


if __name__ == "__main__":
    unittest.main()
