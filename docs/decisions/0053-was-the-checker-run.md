# 0053: Uploads show whether the checker was run

Date: 24 December 2026

- `corpus_check.py` lists every problem of a ZIP at once, but nobody could see whether it had been run. It now leaves its result in the
  ZIP: `manifest.json` has `checker` with `result` (`pass` or `fail`), the date and `files_sha256`, a hash over all other files.
- The state is `passed`, `partial`, `failed`, `changed` (edited after the check) or `missing`. `src/features/r12/r12.checkerStamp.ts` reads it; the edge
  copy is written by `scripts/lib/r12-replay-copies.mjs`. It is read before our own repairs, which change files.
- **Website:** when files are chosen and before the upload starts, a notice says how many ZIPs the checker did not pass, with a message
  for the AI and the checker to download.
- **API and CLI:** a refusal carries `checker` and `checker_advice`; an accepted ZIP that was not passed gets a line from the CLI.
- Upload diagnostics and `corpus_uploads.r12_summary.checker` keep the state. An archive refused for its size is not opened, so it has none.
- **It never blocks.** The upload rules decide whether a ZIP is accepted. Anybody could write the mark by hand, and a good ZIP without
  one is still a good ZIP; ZIPs made with an older copy of the checker have no mark either.
- `corpus_check.py` accepted ZIPs from 200,000 bytes while the upload asks for 204,800 (200 KB). Both now ask for 204,800.
- **`partial`** (since 1 January 2027): passed, but by the short checker inside the prompt (`gate: short`) or by a copy from before `gate`
  was written. Those know fewer rules than the upload. They used to count as `passed`, so a member whose ZIP was refused was told that
  the checker had passed it and did not learn that the file to use is the current `corpus_check.py`. The website says so once such a ZIP
  was refused, not before.
