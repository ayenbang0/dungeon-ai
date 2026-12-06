# campaigns-dragon-heist: status NOT COMPLETE

No parser and no `data/campaigns/campaigns-dragon-heist.json` yet. The unit is not validated.

## Problems found
- Earlier summaries (chapters 1-9, appendices) were drafted from memory, not from raw text. Raw text contradicts them (e.g. Encounter 1 is a season-dependent alley encounter; the vault is entered beneath the Pink Flumph theater, not a generic tower). All of that was discarded.
- Contents page is garbled in the two-column dump. Expected titles must be transcribed by hand (printed page numbers; PDF page = printed + 1) and checked against headings in pages.jsonl.
- Encounter monsters vary by season (Encounter 1-10 each have spring/summer/autumn/winter variants). The schema has one monster list per encounter, so each season variant needs its own encounter id.

## Verified so far
- Raw pages read: PDF 4-8 (contents, pronunciation, story overview, villains, seasons), PDF 62-75 (Encounters 1-6 in all seasons, partially).
- Encounter 1 counts (spring 8 kobolds + bugbear + intellect devourer; summer bearded devil + 3 imps; winter 5 bugbears) are verified from PDF 63-65.

## Not extracted
- Chapters 1-3 (PDF 22-58) beyond headings.
- Encounters 4-10 seasonal variants (PDF 69-98 mostly unread, except 4 and 6 partially).
- Chapters 5-9, Appendices A-C, NPC gallery, faction missions, random encounters.
- Unresolved: autumn Encounter 1 duergar count (not stated in text); Mistshore bandit counts use "4d6" (a dice roll, not a fixed count, so count is ambiguous).
