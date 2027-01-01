# 0067: Copies of a case stay out of training

Date: 1 January 2027. Status: in force. Builds on [0005](0005-training-selection.md) and [0019](0019-templated-work-gate.md).

One case in twelve of the r12 archives is another one again with other names or numbers. 0019 refuses an archive
when a fifth of it is like that, but what is stored stayed in the training plan, and a model that sees one wording
four hundred times learns the wording.

- **One of every group trains.** `private.case_copies` says which case is a copy and of which original. The plan
  keeps the one a person approved, else the original, else the oldest copy, and lists the others with
  `include: false` and the reason `templated_copy`. If the original is broken, trashed or refused, a copy takes its
  place, so no subject is lost.
- **Nothing is deleted** and no member is told off. The archive and its other cases train as before. Frozen exports do not change.
- **New uploads** are compared by the database when they are stored, with the keys of 0019, only with r12 archives that
  came before them.
- **Archives from before** (005903 to 013390) were read once from their files. There the wording was compared as well: a
  shared key counted only when at least 30% of the word trigrams were the same. That left out 401 pairs of 19,896, half of
  them chance matches of a 32-bit key.

Measured on a copy of the list: about 229,970 cases trained before, 211,330 after; 18,645 copies are left out.

## Limits

- New uploads are compared by key alone. By chance about one case in a thousand is taken for a copy and left out.
- For a new copy only the archive of the original is known, not the case. If exactly that case is broken, no copy replaces it.
- The older v22 archives were not compared. They are not in the training set unless an admin selects them.

Checks: `scripts/local-staging/training-copies.sql` (CI job `schema`), `scripts/lib/training.checks.mjs`.
