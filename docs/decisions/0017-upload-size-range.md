# 0017 — One corpus ZIP is 200–800 KB

- **Status:** Accepted
- **Date:** 2026-12-21
- **Builds on:** [0007](0007-durable-upload-intake.md), [0016](0016-prompt-output-spec.md)

## Context

The maintainer asked for an audit of every uploaded corpus, the size range the good ones fall in,
and that range as an upload rule, to keep poor and augmented archives out.

All 11,875 archives (192,220 cases, 29 November to 21 December) were downloaded from R2, checked
against their SHA-256 and measured. No human review existed, so quality is measured, with samples
read by hand. A case is **clean** when it is not one of a family of near-copies (Jaccard 0.7 or
more on its words without numbers), cites no templated document (more than 45% of its word trigrams
repeated three or more times; none of 4,087 real pages reach 40%), is not thin and has no open gate
flag. An archive is **good** when 90% of its cases are clean.

| Period and format | Archives | Clean cases | Good archives |
|---|---|---|---|
| 30 Nov–6 Dec, V21 | 2,642 | 83.9% | 55.2% |
| 7–13 Dec, V21 | 3,269 | 65.8% | 41.9% |
| 7–13 Dec, r12.1 | 1,828 | 79.9% | 80.0% |
| 14–19 Dec, r12.1 | 3,156 | 82.6% | 80.8% |
| 20–21 Dec, r12.1 | 608 | 65.8% | 56.9% |
| 20–21 Dec, r12.5-intake | 371 | 67.8% | 62.8% |
| *21 Dec alone, r12.5-intake (part of the row above)* | 247 | – | 94% |

Current formats by minimum size (5,963 archives, 1,371 of them not good):

| Minimum | Good inside | Good below | Bad archives refused |
|---|---|---|---|
| 50 KB | 81.1% | 45.2% | 27% |
| **200 KB** | **95.5%** | 76.0% | **99%** |
| 250 KB | 94.1% | – | – |
| 300 KB | 93.6% | – | – |

## Decision

- One corpus ZIP is **204,800 to 819,200 bytes (200–800 KB)**. The largest archive ever accepted is
  750 KB, and quality does not fall up to there. Of the 247 archives of 21 December, 227 are inside.
- The rule is applied by the browser queue (`uploadSize.model.ts`), the direct API and the signed CLI
  upload (`corpus-upload/upload_size.ts`), the website's database commit
  (`private.corpus_size_refusal`, migration `corpus_size_range`) and the batch gate
  (`archives_outside_200_800_kb`). All give the same text, which names the size and the fix.
- An admin key may still send more than 800 KB through the signed CLI upload (`--signed`). The
  minimum has no exception.
- Archives already accepted are not touched, and re-screening does not apply the rule to them.
- 100–300 KB, the maintainer's example, would have refused about 217 of the 247 archives of 21 December,
  most of the best ones.

## Limits

- **Size stands in for quality; it does not measure it.** In r12.1 it barely separates good from bad
  by itself (AUC 0.55). One uploader sent most of the recent small bad archives; without that
  account, archives under 200 KB are 88.7% good.
- **Good small archives are refused too.** About 4,300 earlier good archives are under 200 KB, and
  20 of 21 December. Their authors combine them into ZIPs of about 60 cases.
- **A size can be reached by padding**, or by storing files uncompressed. The existing filler check
  catches part of that. Refusing templated documents and near-copies directly, with the two measures
  above, is the stronger check and is not built yet.
