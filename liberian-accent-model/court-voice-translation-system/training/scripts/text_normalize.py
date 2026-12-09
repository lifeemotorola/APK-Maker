"""Transcript normalization for fine-tuning.

The NeMo model's vocabulary is lowercase letters plus the apostrophe, with no
punctuation (the app's separate punctuation model adds that back). Training
transcripts must use exactly that alphabet, or the model learns to output
characters it can't represent.

Digits and symbols are rejected, not converted: "L$2,500" could be spoken as
"two thousand five hundred liberian dollars" or "twenty five hundred dollars",
and guessing wrong teaches the model the wrong words. Transcripts must spell
numbers exactly as they were said.

evaluate.js applies the same rules (keep the two in sync).
"""

import re

# Spelling variants that should train as one word
SPELLINGS = {
    "pekin": "pikin",
    "pickin": "pikin",
}

UNSPOKEN_SYMBOLS = re.compile(r"[0-9$%&@#+=*/\\<>^~_|]")


def problems(text: str) -> list:
    """Reasons a transcript can't be used as-is (empty list = fine)."""
    found = sorted(set(UNSPOKEN_SYMBOLS.findall(text)))
    if found:
        return [f"contains {' '.join(found)}: write numbers and symbols as words, exactly as spoken"]
    return []


def normalize(text: str) -> str:
    """Returns the training form of a transcript ('' if nothing is left)."""
    t = text.lower()
    t = t.replace("’", "'").replace("‘", "'")  # curly apostrophes
    t = re.sub(r"[-–—]", " ", t)                  # hyphens split words
    t = re.sub(r"[^a-z' ]", " ", t)                          # drop punctuation
    t = re.sub(r"(^|\s)'+|'+(?=\s|$)", " ", t)               # quote marks, not apostrophes
    return " ".join(SPELLINGS.get(w, w) for w in t.split())


if __name__ == "__main__":
    for s in [
        "Dear sir, I'm writing about the three bags of rice.",
        "The pekin went to Paynesville, Red-Light market!",
        "'Small small' is how we say it.",
        "Pay L$2,500 by Monday.",
    ]:
        issues = problems(s)
        print(f"{s}\n  -> {issues[0] if issues else normalize(s)}")
