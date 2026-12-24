# 0052: One subject per member

Date: 24 December 2026

- Members used the same prompt with the same built-in topics, so batches of different people resembled each other. Now everyone takes
  one of 14 subjects on the Training page and pastes its line (`Subject: …`) into the AI chat. The prompt keeps the mix of skills and
  takes at least three quarters of the cases from that field.
- `public.corpus_subjects` holds the list; `public.corpus_subject_choices` who has which, with a start and an end (migration
  `corpus_subjects`). A member chooses for themselves; those who run the workspace also for others.
- The page lists the subjects that need somebody first: fewest people, then fewest archives.
- The number counts archives uploaded while the uploader had the subject: the leaderboard's count now, minus its count at the start. It does not say that every case is about it: nobody reads the
  subject of a case. If that is needed, the case gets a field of its own and the upload gate checks it.
- Two members may have the same subject.
