# monsters-mm-1 (INCOMPLETE)

- Output: data/monsters/monsters-mm-1.json, 75 entries, 75 expected, validate exits 0.
- BLOCKER: tools/extract/summaries/monsters-mm-1.json was never authored. Every free-text
  field is raw PDF text truncated to 300 chars, not the own-words condensed text the paraphrase rule requires.
  Parser run reports 333 missing-prose keys (MM1_FULL=1 writes them to stdout as NOPROSE-FULL).
- Known parser gaps: Ice Devil, Bone Devil and Displacer Beast show empty traits; several
  entries have actions missing (e.g. Multiattack duplicated in Ice Devil).
- Patched size lines (absent from text layer): Azer, Flying Sword, Cambion, Carrion Crawler,
  Rug of Smothering, Manes, Glabrezu (PATCH_SIZE).
- Lair/regional text attached by owner heading; Demilich Trap Soul rescued from sidebar.
- Not verified: spot-check of three entries against raw text only partially done; the
  expected-vs-"Armor Class" line-count reconciliation was not explained in notes.
