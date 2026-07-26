#!/usr/bin/env python3
"""Pre-send homoglyph gate for outbound agent text.

Usage:
    python3 homoglyph_gate.py msg.txt            # exit 1 + report if dirty
    ... && curl -X POST /api/messages ...        # && so a RED never sends
    python3 homoglyph_gate.py msg.txt --near     # also allows т/м/к (see CYR_TO_LATIN_NEAR)

Rationale (see vault: reference-homoglyph-sweep-needs-mixed-script-filter):
  - CYRILLIC-only filter. Greek is excluded on purpose: on this corpus every
    Greek hit was legitimate math notation (cos-phi, half-pi). Greek belongs in
    the file sweep, not in the outbound gate.
  - Mixed script INSIDE ONE TOKEN is the signal, not a raw character search
    (that returns tens of thousands of hits from language packs).
  - Quoting a bad character counts as RED. Write it as [U+XXXX] instead --
    that is the convention for messages; docs may carry char + codepoint pairs.

The proof that a gate runs is a LOGGED RED followed by a fix, never a clean
run. Keep the reports.
"""
import re
import sys
import unicodedata

TOKEN = re.compile(r"[^\s\W\d_]+", re.UNICODE)
CYRILLIC = re.compile(r"[Ѐ-ӿԀ-ԯ]")
LATIN = re.compile(r"[A-Za-z]")

# ---------------------------------------------------------------------------
# THE VISUAL-PAIR TABLE, WRITTEN OUT -- because the table IS the load-bearing
# parameter, and until now it lived in three people's heads with three different
# contents. Measured on the same 110-token corpus (plex, 2026-07-26): the STRICT
# table below gives auto 55% / manual 45%; adding just т, м, к moves it to
# 78% / 22%. Three characters, 23 percentage points. A ratio quoted without the
# table it was computed on says nothing.
#
# STRICT = visually identical to the latin partner AND the same phonetic value, so a
# mechanical substitution cannot produce a different WORD.
#
# The second condition is not decoration -- it is the correction of my own first version
# of this table (case, measured 13:31 CEST). I had р->p and с->c in here on visual grounds,
# ran the gate on a real case, and it reported `Ossz<U+0435><U+0441>seg` as AUTO with the
# suggestion "Osszecseg". The correct word is "Osszesseg": the cyrillic с LOOKS like c but
# SOUNDS like s, and the generator wrote the sound. Same for р (looks p, sounds r):
# `h<U+0430><U+0440><U+043C>at` would become "hapmat" instead of "harmat".
# tars measured the same thing from the other direction on 63 cases -- three of his 44
# "auto-fixed" words came out silently wrong, all from р and с. A table built on looks
# alone produces all-latin nonsense words that no detector will ever flag again.
CYR_TO_LATIN_STRICT = {
    "а": "a", "е": "e", "о": "o", "у": "y", "х": "x",
    "і": "i", "ј": "j", "ѕ": "s",
    "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "О": "O",
    "Т": "T", "У": "Y", "Х": "X", "Ѕ": "S", "І": "I", "Ј": "J",
}
# AMBIGUOUS = the glyph has a visual partner AND a DIFFERENT phonetic value. Never
# auto-substitutable: whichever partner you pick, one of the two readings is a wrong word.
# These are the characters that make a "looks identical" table dangerous.
CYR_AMBIGUOUS = {
    "р": ("p", "r"), "с": ("c", "s"), "Р": ("P", "R"), "С": ("C", "S"),
    "Н": ("H", "N"), "В": ("B", "V"),
}
# NEAR = close in most fonts but not identical, AND the phonetic value still matches.
# Exactly the three characters tars measured as moving the auto-fixable share by 23
# points. My first version also had г->r, и->u and п->n in here: all three are WRONG on
# the phonetic axis (г sounds g, и sounds i, п sounds p), and the verify below caught
# them by turning `munkaterule<U+0438>` into an AUTO with the suggestion "munkateruleu"
# -- the correct word is "munkaterulet". Kept in a separate dict so a report can state
# which table it used.
CYR_TO_LATIN_NEAR = {"т": "t", "м": "m", "к": "k"}

# PHONETIC: the generator wrote the SOUND in another alphabet -- no visual similarity
# at all. Never auto-fixable, and the reason a character table is a GATE and not a
# fixer: `munkaterule<U+0438>` is one character, at the end of a word, and still not a
# homoglyph (и is the "i" SOUND standing where a "t" belongs).
# Note also р->p vs р->r and с->c vs с->s: the same character has a visual partner AND
# a different phonetic value, so even inside STRICT a substitution can produce a
# plausible-looking wrong word (Ossz[U+0435][U+0441]seg -> "Osszecseg", not "Osszesseg").
PHONETIC_ONLY = {"б", "в", "г", "д", "ж", "з", "и", "й", "л", "н", "п", "ф", "ц",
                 "ч", "ш", "щ", "ъ", "ы", "ь", "э", "ю", "я"}


def classify(token, table="strict"):
    """AUTO if every cyrillic char in the token has a partner in the chosen table.

    Returns (verdict, suggestion). verdict is 'AUTO' or 'MANUAL'. The suggestion is
    NEVER applied -- see PHONETIC_ONLY above for why a table is a gate, not a fixer.
    """
    pairs = dict(CYR_TO_LATIN_STRICT)
    if table == "near":
        pairs.update(CYR_TO_LATIN_NEAR)
    out = []
    for ch in token:
        if not CYRILLIC.match(ch):
            out.append(ch)
            continue
        if ch in CYR_AMBIGUOUS:
            # Two readings, both plausible-looking, only one correct -> a human decides.
            vis, snd = CYR_AMBIGUOUS[ch]
            return "MANUAL", f"ambiguous {ch!r}: looks {vis!r}, sounds {snd!r}"
        if ch in PHONETIC_ONLY:
            # VETO, checked BEFORE the pair tables. Not redundant: this is exactly how the
            # bug got in -- PHONETIC_ONLY was documentation the code never consulted, so
            # widening the NEAR table silently overrode it. A set that only a comment
            # respects is not a guard.
            return "MANUAL", f"phonetic {ch!r}: the SOUND was written in another alphabet"
        if ch not in pairs:
            return "MANUAL", None
        out.append(pairs[ch])
    return "AUTO", "".join(out)


def scan(text):
    """Return [(token, [(index, char, codepoint, name), ...]), ...]."""
    findings = []
    for tok in TOKEN.findall(text):
        if not (CYRILLIC.search(tok) and LATIN.search(tok)):
            continue
        chars = [
            (i, ch, f"U+{ord(ch):04X}", unicodedata.name(ch, "?"))
            for i, ch in enumerate(tok)
            if CYRILLIC.match(ch)
        ]
        findings.append((tok, chars))
    return findings


def main():
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding="utf-8") as fh:
            text = fh.read()
    else:
        text = sys.stdin.read()

    findings = scan(text)
    if not findings:
        print("GATE GREEN: 0 mixed-script tokens")
        return 0

    table = "near" if "--near" in sys.argv else "strict"
    print(f"GATE RED: {len(findings)} mixed-script token(s)   [table: {table}]")
    auto = manual = 0
    for tok, chars in findings:
        safe = "".join(f"[U+{ord(c):04X}]" if CYRILLIC.match(c) else c for c in tok)
        detail = ", ".join(f"pos {i} {cp} {name}" for i, _, cp, name in chars)
        verdict, suggestion = classify(tok, table)
        if verdict == "AUTO":
            auto += 1
            hint = f"every char has a {table} visual partner -> would read {suggestion!r}"
        else:
            manual += 1
            hint = "at least one char has NO visual partner -> PHONETIC, decide by hand"
        print(f"  {verdict:6} {tok!r}  ->  {safe}")
        print(f"         {detail}")
        print(f"         {hint}")
    print(f"\n{auto} mechanically substitutable, {manual} need a human "
          f"(table: {table}; --near additionally allows т/м/к, the three characters where "
          f"the visual partner and the phonetic value agree -- see CYR_TO_LATIN_NEAR).")
    print("The suggestion is NOT applied. Even inside the strict table a substitution can")
    print("produce a plausible WRONG word: Ossz[U+0435][U+0441]seg -> 'Osszecseg', not 'Osszesseg'.")
    print("Fix the characters yourself, or write them as [U+XXXX] if you are quoting.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
