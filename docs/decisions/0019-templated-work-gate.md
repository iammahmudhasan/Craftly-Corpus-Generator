# 0019 — Templated work is measured and refused at upload

- **Status:** Accepted
- **Date:** 2026-12-21
- **Builds on:** [0017](0017-upload-size-range.md)

## Context

The size rule stands in for quality and can be met by padding. Exact duplicate checks miss a case
whose names and numbers were changed. One account sent 696 archives on 19 and 20 December, none good:
89–97% of their cases repeated the same wording.

## Decision

- Each case gets a **shape**: the word trigrams of its first user message and last assistant message,
  numbers masked, hashed (MinHash) into five 32-bit keys of six rows each. Two cases sharing a key
  have nearly the same wording. A case with fewer than eight trigrams is not compared.
- An archive is refused when **20% or more** of its cases (and at least five cases in total) share a
  key with another case in it, with an earlier archive of the same website batch, or with any stored
  archive. The message gives the count, case ids and the closest earlier uploads.
- The website is checked inside the database commit, the API and the signed CLI upload before storing.
  The server screen computes the keys of website uploads again and reports an archive that should have
  been refused.
- Archives already stored are only compared against; none is refused afterwards.

## How the limit was chosen

All 11,875 archives (192,220 cases) were replayed in upload order.

| Archives | Refused at 20% |
|---|---|
| Good, since 14 December (3,129) | 0; the highest share is 19% |
| Good, all time | 0.6% |
| Bad (under half the cases clean) | 88% |
| The account above | 98.6% |
| 21 December | 1 of 247 (#11860, 53% clean) |

A lookup takes 10–30 ms against all stored keys.

## Limits

- It compares wording, not truth. A wrong or shallow case in new words passes.
- It does not look at exhibits: an invented document pasted under different questions passes.
- Only the first question and last answer count. A template reworded for every case passes.
- The keys take about 4 KB an archive (45 MB now), a sizeable part of the 500 MB of the free plan.
- Archives over 25 MB (admin only) are screened on the admin's computer and carry no keys.
- If the database check fails, an API upload is let through and the error is logged.
