# 0078 — Programs out of an archive run locked in, or not at all

Status: accepted, January 2027.

A case can carry Python: tests of a coding case, a `python.run` call, a checker. The validator runs them, because a
program that fails is a wrong case. Whoever makes the archive writes that program, and it ran with every right of the
person who ran the check: an admin who ran the batch gate over a member's archive would have run anything that member put
in it. The server never runs them.

Now one file starts all of them, `static-suite/r12_program_lock.py`, and nothing else in `static-suite/r12_*.py` may start
a program out of an archive (a test looks). On Linux the program runs in namespaces of its own:

- it sees the Python installation, read only, its own work folder and an empty `/tmp`; no home folder, no `/etc`, nothing
  else of the disk;
- it has no network, sees no other process, and our environment variables (keys) are not handed on;
- it holds no rights, can make no namespaces of its own, and processor time, memory, file size and output are limited.
  When its time is over, everything it started is killed.

**The lock has to prove itself.** Before the first program runs, a probe tries to read and write outside, to use the
network, to see who started it and to act as root. Only when all of it fails do programs count as locked in. Otherwise
(macOS, Windows, Ubuntu with its restriction on user namespaces, most containers) no program runs, one line says so, and
the result carries `programs_run: false`. The rest of the check is the same.

- `--trust-programs` (validator and batch gate) runs them without the lock, for archives the person made themselves.
  `CRAFTLY_REQUIRE_SANDBOX=1`, which CI sets, refuses it.
- `public/corpus_check.py`, which a member runs over their own ZIP, uses the lock where there is one and runs the programs
  as before where there is none.
- Ubuntu 24.04 and later: `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` allows the lock until the next
  start of the computer.

Left open: a program may still keep the processor busy until its time is over, and the lock is as strong as the Linux
kernel under it. For an archive one has a reason to fear, `--no-programs` runs nothing.

Checks: `static-suite/test_r12_program_lock.py`, `static-suite/test_r12_validator.py`.
