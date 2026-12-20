"""Deterministic Bangla-script prose for the compression check (mirrored in intake-tolerance.checks.mjs).

Random sentences over a 200-word vocabulary: as varied as real prose, never repeated text.
Raw UTF-8 measures about 6.6x, which the old byte ratio called filler; the compression sample
measures about 3.2x.
"""


def bangla_prose(min_bytes: int = 40000) -> str:
    syll = [chr(c) for c in range(0x0995, 0x09B9) if c not in (0x09A9, 0x09B1, 0x09B3, 0x09B4, 0x09B5)]
    vow = ["", "\u09be", "\u09bf", "\u09c0", "\u09c1", "\u09c7", "\u09cb"]
    state = 12345

    def rnd(n: int) -> int:
        nonlocal state
        state = (state * 1103515245 + 12345) % 2147483648
        return state % n

    def word() -> str:
        return "".join(syll[rnd(len(syll))] + vow[rnd(len(vow))] for _ in range(2 + rnd(3)))

    vocab = [word() for _ in range(200)]
    parts: list[str] = []
    size = 0
    while size < min_bytes:
        s = " ".join(vocab[rnd(200)] for _ in range(6 + rnd(9))) + "।"
        parts.append(s)
        size += len(s.encode("utf-8")) + 1
    return " ".join(parts)


if __name__ == "__main__":
    import hashlib
    import sys

    sys.path.insert(0, sys.argv[1])
    import r12_anti_repetition

    print(hashlib.sha256(r12_anti_repetition.compression_sample(bangla_prose())).hexdigest())
