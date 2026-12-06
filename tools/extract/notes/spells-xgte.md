# spells-xgte notes

Unit: `data/spells/spells-xgte.json` (95 entries, 95 expected). Parser:
`tools/extract/spells-xgte.py`. Own-words text and corrections:
`tools/extract/summaries/spells-xgte.json` (keys in the lists' sentence case;
`summary`, `higher`, `mech` = mechanics override, key -> value, null drops the key;
`fix` = stat override). Pages are 1-based PDF pages of raw/xanathar-s-guide-to-everything.

## Names: title case
The class lists print names in sentence case ("Melf's minute meteors"). The output
uses title case ("Melf's Minute Meteors", "Bones of the Earth", "Abi-Dalzim's Horrid
Wilting"): `title_name()` in the parser capitalizes each word and each hyphen part,
keeps of/the/a/... lower inside a name, and leaves the letter after an apostrophe
alone. It reproduces the lead's retitled names exactly (checked: same 95 names), so a
re-run keeps them. `expected` uses the same function.

## Duplicates with EEPC (and Volo/WGtE/GGR sidebars)
All 43 EEPC spells are reprinted here. The catalog keys spells by name, so only one
copy can exist; the XGtE entry is the one kept, and the EEPC copies were removed from
spells-tasha-eepc-scag-others (see its notes). Each reprint lists its earlier
printing in `also` (schema field `also: Source[]`):
- 43 spells: EEPC description page (pp15-24), from the EEPC description parse.
- Gust: also WGtE p107 (sidebar). Wall of Water: also Volo p117 (sidebar).
- Chaos Bolt: also GGR p68 ("Spell: Chaos Bolt").
`books` now lists those four books after XGtE.

## Classes (1 fixed)
Class lists pp148-150 were rendered and compared line by line with every entry.
- Warding Wind p171: Wizard added. The text layer reads "Warding wind {evocation)" in
  the Wizard 2nd-level run (p150), so the list parser missed it; it now reads "{" as "(".
All other 94 entries match the lists.

## Stats
Level, school, casting time, range, components, duration, concentration and ritual of
all 95 compared with the description pages (pp151-172) and the list tags: no mismatch.
Checked by hand where the text layer was unclear: Catapult range 60 feet (p151), Earth
Tremor 10 feet (p156), Thunderclap 5 feet (p169), Transmute Rock "Until dispelled"
(p170), Skywrite ritual (p166).

## Mechanics fixes (29 entries), all in summaries "mech"
Convention (all spell units of this pass): `damage` = parts dealt together by the
cast's own attack or listed save; alternatives collapse to one part with a descriptive
type; damage from a later trigger or a different save goes in the summary; `conditions`
only real conditions the spell imposes. The engine adds both attack and save handling,
so `attack` is set only when the cast itself is a spell attack.
- Magic Stone p161: damage 1d6 bludgeoning (ranged spell attack); "+ spellcasting modifier" is in the summary (dice can't hold it).
- Maximilian's Earthen Grasp p162: saveEffect "on success, no damage and not restrained" (the initial save is all-or-nothing; only the later crush is half on success, in the summary). Summary corrected: the crush is an action, not a bonus action.
- Chaos Bolt p152: damage 2d8 + 1d6 of the rolled type (was missing).
- Dragon's Breath p155: damage 3d6 "acid, cold, fire, lightning, or poison (chosen)", area 15-foot cone.
- Enervation p156: damage 4d8 necrotic; saveEffect "half damage (2d8) and the spell ends".
- Holy Weapon p158: damage 4d8 radiant (the burst, Con save half); the 2d8 weapon rider is in the summary.
- Illusory Dragon p158: saveEffect for the Wis fear save (negates); the 7d6 breath is an Int save, in the summary.
- Immolation p159: damage 8d6 fire only; the 4d6 per-turn burn is in the summary.
- Ice Knife p158: damage order [2d6 cold, 1d10 piercing] so per-slot scaling (+1d6 cold) lands on the cold part.
- Investiture of Flame p160: damage 4d8 fire (the line), area "15-foot line, 5 feet wide"; the 1d10 aura is in the summary.
- Investiture of Ice/Stone/Wind pp160-161: areas 15-foot cone / 15-foot radius / 15-foot cube.
- Mental Prison p162: saveEffect "still takes the 5d10 psychic and the spell ends"; the 10d10 is in the summary. Summary corrected (no repeat save).
- Toll the Dead p170: damage 1d8 necrotic; 1d12 against a creature missing hit points is in the summary.
- Transmute Rock p170: removed the 4d8 (only when cast on a ceiling, a Dex save) and its saveEffect.
- Vitriolic Sphere p171: damage 10d4 acid only, saveEffect half (initial only); the 5d4 later damage is in the summary.
- Storm Sphere p167, Wall of Light p171, Wrath of Nature p172: removed `attack` (their spell attacks are later bonus actions/actions); Storm Sphere damage 2d6 bludgeoning, Wrath of Nature 4d6 slashing (Dex), its other effects in the summary and conditions dropped.
- Guardian of Nature p158: removed `save` (no save in the spell).
- Mind Spike p163: dropped an empty conditions list. Beast Bond p151: removed "charmed" (a target requirement, not imposed). Wall of Water p171: removed a wrong area.
- Areas added: Abi-Dalzim's Horrid Wilting p151 30-foot cube, Create Bonfire p153 5-foot cube, Dawn p154 30-foot-radius 40-foot-high cylinder, Erupting Earth p156 20-foot cube, Maelstrom p161 30-foot radius.

## Summaries corrected against the page
Cause Fear p152 (repeat save at end of each turn), Immolation p159, Ice Knife p158 (no
damage on a successful save), Dragon's Breath p155, Negative Energy Flood p164 (any
creature killed rises; zombie is not under your control), Maximilian's Earthen Grasp
p162, Mental Prison p162.

## Left as is (engine/schema limits)
- Ice Knife: the engine rolls both parts only on a hit; on a miss the page still bursts for 2d6 cold (Dex save).
- Chaos Bolt / Dragon's Breath / Illusory Dragon: the damage type is chosen or rolled; the type string is descriptive, so resistances can't key on it.
- Magic Stone: the spellcasting modifier is not in the dice.
