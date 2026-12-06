# monsters-mm-4 notes (Monster Manual p261-354)

Status: validate exit 0; 177 entries, 177 expected names (0 missing).

## Known gaps
- Summaries: `tools/extract/summaries/` has no `mm4-*.json`, so no entry has an authored `summary`. The paraphrase rule is NOT met; the `text` fields are raw cleaned text. Needs a summaries pass.
- Roc (p261): ability parse wrong. STR missing, DEX/CON/INT read as 1, so the abilities were defaulted to 10 and those values are wrong. Needs manual check.
- Roper (p262): Tendril attack not parsed (reach 50 ft, grapple rider). Druid (p319 area): Quarterstaff attack not parsed (shillelagh bonus).
- Silent defaults (contract violation): passive Perception defaults to 10 for Rhinoceros and Riding Horse; 8 abilities default to 10 where they did not parse (Awakened Tree, Deer, Giant Boar, Giant Rat, Giant Wasp, Jackal, Owl). Verify against the page.
- Legendary intro "count" missing for Androsphinx, Gynosphinx, Unicorn, Vampire; default of 3 used.
- Swarm variants (Beetles, Centipedes, Spiders, Wasps) are constructed clones of Swarm of Insects with one added trait each, from p339 sidebars. Their trait texts are hand-written.
- Index names split by OCR ("Arch mage", "Swa rm of Quippers", "Poisonou s Snakes") are mapped to entry names in `main`.
