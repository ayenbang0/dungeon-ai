# spells-phb-a-d — notes

## Completeness check
- `expected` (112 names) was hand-built from the PHB class spell lists on PDF pp. 208-211
  (Bard, Cleric, Druid, Paladin, Ranger, Sorcerer, Warlock, Wizard), taking every name
  starting A-D and unioning across classes — independent of the entry parser.
- "Casting Time" matches on pp. 212-238 total 120 = 112 spell headers in this slice
  + 6 headers of E+ spillover segments (Earthquake, Eldritch Blast, Elemental Weapon,
  Enhance Ability, Enlarge/Reduce, Ensnaring Strike — next slice's property) + 2
  lowercase prose mentions ("casting time of ...") inside Awaken (p217) and
  Contingency (p228) bodies. Case-sensitive header count on this slice's segments is
  exactly 112 = entry count. Validate: 112 entries, 112 expected, 0 missing.
- The E+ spillover heads were used only as the end boundary (first is Earthquake);
  none of their text is included in any entry.

## Deliberate mechanics calls (verified against raw text)
- Aura of Purity / Calm Emotions: conditions dropped — both grant advantage/suppression
  vs. conditions, they don't impose them. Same for Animal Shapes ("isn't knocked
  unconscious") and Dissonant Whispers ("deafened creature automatically succeeds").
- Beacon of Hope: save dropped — "Wisdom saving throw" appears only in advantage text.
- Branding Smite ("5-foot radius" gleam) and Dancing Lights ("10-foot radius" light):
  area dropped — illumination/visibility, not an effect area.
- Antimagic Field: area "10-foot-radius sphere" (header truncated in raw text).
- Conjure Volley: area "40-foot-radius, 20-foot-tall cylinder" (raw has period +
  "20-foot.high" OCR).
- Cloud of Daggers: area "5-foot cube" (raw: "cube 5 feet on each side").
- Contact Other Plane: save int (DC 15 Intelligence save; 6d6 psychic backlash).
- Control Water: save str + 2d8 bludgeoning (Whirlpool option).
- Bigby's Hand / Dispel Evil and Good: attack melee (melee spell attacks in text).
- Cloud of Daggers, Armor of Agathys, Banishing Smite, Crusader's Mantle,
  Dimension Door, Divine Favor: damage with no save/attack is correct per PHB
  (no-save damage, smite/buff riders, arrival mishap).

## OCR normalizations (parser, all in tools/extract/spells-phb-a-d.py)
LeveIs/Leveis→Levels, thraw/lhrow→throw, Dexlerily/Dexlerity→Dexterity,
conjumtion, lntelligence, conslitution/conslilution, stength, inlelligence,
charisrna, OI'/oI'→or, ar→or (standalone), d1O→d10, foot.high→foot-tall,
aviaI→a vial, I cubic inch→1 cubic inch, cube-N-feet reorder.
