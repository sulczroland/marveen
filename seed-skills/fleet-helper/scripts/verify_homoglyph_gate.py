#!/usr/bin/env python3
"""Verify homoglyph_gate.classify() -- the table IS the load-bearing parameter.

    python3 verify_homoglyph_gate.py

Every AUTO case here was measured wrong at least once today, by me or by tars, and each
one produced an ALL-LATIN nonsense word that no detector would ever flag again. That is
why this file exists: a substitution table built on looks alone is not a fixer, and the
only way to keep it honest is to pin the known-wrong words.
"""
import importlib.util
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("g", os.path.join(HERE, "homoglyph_gate.py"))
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)

FAILS = 0


def t(label, got, want):
    global FAILS
    if got == want:
        print(f"  ok    {label:56} {got}")
    else:
        FAILS += 1
        print(f"  FAIL  {label:56} got {got!r} want {want!r}")


print("== words a looks-only table turned into SILENTLY WRONG latin (tars, 63 cases) ==")
t("Ossz(e)(c)seg   -> would read 'Osszecseg', correct 'Osszesseg'", g.classify("Osszесseg")[0], "MANUAL")
t("e(p)(o)(c)ebb   -> would read 'epocebb', correct 'erosebb'",     g.classify("eросebb")[0], "MANUAL")
t("h(a)(p)(m)at    -> would read 'hapmat', correct 'harmat'",        g.classify("hармat")[0], "MANUAL")

print("\n== genuinely safe: identical glyph AND identical sound ==")
t("atcimkezhet(o)", g.classify("atcimkezhetо"), ("AUTO", "atcimkezheto"))
t("torn(e)",        g.classify("tornе"),        ("AUTO", "torne"))
t("vedett(e)",      g.classify("vedettе"),      ("AUTO", "vedette"))
t("feltetelezt(e)", g.classify("felteteleztе"), ("AUTO", "feltetelezte"))

print("\n== phonetic-only must stay MANUAL on BOTH tables -- the --near trap ==")
for w, label in [("munkateruleи", "munkaterule(i) [sounds i, stands for t]"),
                 ("nyeresег", "nyeres(e)(g)"),
                 ("kereseд", "kerese(d)"),
                 ("foле", "fo(l)e")]:
    t(f"{label} strict", g.classify(w, "strict")[0], "MANUAL")
    t(f"{label} NEAR", g.classify(w, "near")[0], "MANUAL")

print("\n== the NEAR table widens only where sound matches too ==")
t("szuro(t) with т  strict -> MANUAL", g.classify("szuroт", "strict")[0], "MANUAL")
t("szuro(t) with т  NEAR   -> AUTO",   g.classify("szuroт", "near"),     ("AUTO", "szurot"))

print("\n== PHONETIC_ONLY is a VETO, not a comment (this is how the bug got in) ==")
t("'и' is in PHONETIC_ONLY", "и" in g.PHONETIC_ONLY, True)
t("and NEAR no longer maps it", "и" in g.CYR_TO_LATIN_NEAR, False)
t("'р' is ambiguous, not strict", "р" in g.CYR_AMBIGUOUS and "р" not in g.CYR_TO_LATIN_STRICT, True)

print("\n== SELF-CHECK: the harness must be able to fail ==")
_b = FAILS
t("deliberate wrong expectation", g.classify("tornе")[0], "MANUAL")
if FAILS == _b + 1:
    FAILS = _b
    print("  ok    harness detects a wrong expectation")
else:
    print("  FAIL  self-check did not register")
    FAILS += 1

print(f"\nRESULT: {'ALL PASS' if FAILS == 0 else str(FAILS) + ' FAILED'}")
sys.exit(1 if FAILS else 0)
