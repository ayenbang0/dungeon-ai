# spells-phb-s-z notes

- Entries: 78 (expected 78 from PHB class spell lists S-Z). Casting Time blocks pp.273-290 = 83, minus 5 R-letter spells = 78.
- Validation: validate_unit.ts exits 0.
- Parser fixes: OCR artefacts in casting time, range, duration and dice (I/l for 1, 10 for lO, "Concenlration" variants, "Instantaneous" OCR) are normalised in tools/extract/spells-phb-s-z.py.
- Tsunami: dice read as 6d10 / 5d10 bludgeoning, from OCR "6dlO" / "5dlO" on p285.
- Duration "Concentration, up to 10 minutes" (Scrying, Wall of Stone, Wall of Thorns) was OCR-corrupted in the raw text; corrected in the parser and re-checked against the page text.

## Data-fix pass (all made in the parser or summaries, so a re-run keeps them)

Pages are 1-based PDF pages of raw/player-s-handbook/pages.jsonl.

### Classes (8 fixed)
`classes` now comes from `phb_class_lists.classes_of()` (the shared PHB pp.208-212
class lists, checked line by line against the rendered page images
raw/_img/sf-phb-208..212-L/R.png). The old hand-typed classes column in SPELLS is no
longer used. main() also asserts that each spell sits in the level run of every
class list that names it. Changes:
- See Invisibility p275: Warlock removed (not on the Warlock list).
- Seeming p275: Sorcerer added.
- Shatter p276: Warlock added.
- Stoneskin p279: Paladin removed.
- Tongues p284: Warlock added.
- True Polymorph p284: Sorcerer removed, Warlock added.
- Vampiric Touch p286: Sorcerer removed, Warlock added.
- Water Breathing p288: Ranger added.
All other S-Z spells already matched the lists.

### School (3 fixed, from each spell's heading line)
- Speak with Plants p278: "3rd-level transmutation" (was divination).
- Wall of Stone p288: "5th-level evocation" (was conjuration).
- Wrathful Smite p290: "1st-level evocation" (was enchantment).

Level, casting time, range, V/S/M, duration, concentration and ritual were compared
for all 78 spells with the heading and stat block text; no other mismatch.

### Components (48) and duration (1)
- Material text no longer carries an "M (...)" wrapper, matching every other spell unit.
- OCR fixed in materials: Scrying p274 "1,000 gp, such as"; Stone Shape p279 "soft clay, which";
  True Resurrection p285 "spell consumes"; Warding Bond p288 "at least 50 gp"; Wind Walk p289 "fire and holy water".
- True Seeing p285 duration "1 hou r" -> "1 hour".
- Teleportation Circle p283: "precious gems with 50 gp" is how the page prints it (no OCR error); kept.
- Weird p289: the stat block reads "up to one minute"; stored as "up to 1 minute" (same fact).

### Mechanics (14 fixed; summaries/spells-phb-s-z.json "mechanics")
Convention (all four spell units of this pass): `damage` lists only the parts dealt
together by the cast's own attack or listed save; damage on a later trigger or a
different save is in the summary; `conditions` lists only real conditions the spell
imposes.
- Shapechange p275, Speak with Plants p278: the heuristic had picked up "unconscious" / "restrained" from the text; neither is imposed. Mechanics now empty.
- Shocking Grasp p276, Slow p278, Staggering Smite p279, Vicious Mockery p286: removed non-condition strings ("no reactions...", "slowed", "disadvantage...") from `conditions`; the effects stay in saveEffect/summary.
- Silent Image p277: removed `area` (the image size is not an area of effect).
- Spiritual Weapon p279: removed perSlotLevelDice 1d8; the page scales 1d8 per TWO slot levels, which the schema can't express (see higherLevels).
- Storm of Vengeance p280: damage now only the cast-time 2d6 thunder (Con save) and conditions ["deafened"]; the round 2-10 effects (1d6 acid, 10d6 lightning Dex half, 2d6 bludgeoning, 1d6 cold) moved to the summary.
- Telekinesis p281: removed save/saveEffect; it is a contested ability check, not a save. Restrained kept.
- Tsunami p285: damage only 6d10 (wall appears); the 5d10 later-turn damage moved to the summary.
- Wall of Ice p286: damage only 10d6 cold; the 5d6 frigid-air damage moved to the summary.
- Wall of Thorns p288: damage only 7d8 piercing; the 7d8 slashing pass-through damage moved to the summary.
- Web p288: removed the 2d4 fire damage (it only happens if the webs burn).
- Wish p289: removed an empty damage array.

### Summaries re-read against the page (all 78)
Every summary was compared with the raw page text. Corrected: Spirit Guardians p279
(speed is halved for affected creatures; radiant or necrotic), Telepathy p282 and
Tongues p284 (the material is not consumed), Warding Bond p288 (the rings are worn,
not consumed), and Storm of Vengeance, Tsunami, Wall of Ice, Wall of Thorns (moved
damage numbers stated). The earlier caveat that these summaries were written from
memory no longer applies.

## Left as is (engine/schema limits)
- Symbol p280: 1-minute cast, not castable in combat; mechanics describe the Death glyph only.
- Spirit Guardians p279: damage type stays radiant (good/neutral caster); necrotic for evil casters is in the summary.
- Spiritual Weapon p279: the + spellcasting modifier is in the summary; the dice field can't hold it.
