# 0084 — Uploads from before the server's check are checked too

Status: accepted, January 2027.

Since 19 December 2026 the server reads every upload itself (`docs/decisions/0023`). The 10,204 archives from before that
were let through as they were: only the page of the uploader had looked at them, and a page can be told to say anything.

**Why not the same check.** Most rules of today are younger than these archives. About nine out of ten would break one, and
an archive that kept every rule of its day is not a bad archive. Measured on all 4,302 of them in the present format: the
stored hash is right for every one, 3,922 pass with the rules of their own days, and the other 380, from 11 and 12
December, break only rules about quality that came on about 13 December. Nothing in them
points to somebody who went around the page.

**What is asked instead** (`corpus-upload/old_upload_check.ts`) is what was true of an honest upload at any time:

- the file is the one that was recorded (SHA-256);
- the ZIP opens safely: no path out of its folder, no member larger than it says, every checksum right;
- manifest and cases are there and can be read, and there is at least one case;
- no member is a program of an operating system, whatever its name.

**How it runs.** The job `old-upload-check` asks for up to 20 archives or 3 MB a minute, those of the present format first,
never while a new upload waits, and takes itself away when none is left: about ten hours. An old archive that comes back
later, out of the trash for example, is found by the run that `upload-server-screen` makes every ten minutes.

**A refused one** is held like any other and an admin can bring it back. The admins get the report; the member gets no
notice, because it is not about anything they did now. After 30 refusals in a day nothing more is held.

Before this was switched on, all 4,302 of the present format and 455 of the 5,902 older ones, among them all 170 without
recorded cases, went through this check on a computer of ours: one is refused, an archive without any case.

Which cases are good enough to train on is another question. That stays with the training policy and the review.

Checks: `scripts/lib/old-uploads.checks.mjs`, `scripts/local-staging/old-uploads.sql`.
