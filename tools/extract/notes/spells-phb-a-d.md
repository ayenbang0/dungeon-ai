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

## 2026-12-06 audit fix pass (PHB class lists + full mechanics check)
Every spell in this unit was re-read against its page (text layer via the parser's body dump; page images for
uncertain words: PHB PDF pp.222, 226, 230, 238, 240, 241, 243, 245, 246, 252, 256, and the class-list pages
208-212, all rendered to raw/_img/). Checked per spell: level, school, ritual, casting time, range, V/S/M,
material text, duration, concentration, and mechanics (attack/save/saveEffect/damage/healing/area/conditions/scaling).

- `classes` now comes from `phb_class_lists.phb_classes(name)` = the image-verified PHB class lists (PDF pp.208-212),
  PHB only. Tasha/XGtE/EEPC list additions are NOT folded in here; they live in data/spells/class-lists.json, which the
  engine reads first (src/engine/loadout.ts classList). Destructive Wave keeps Paladin (list prints "Destructive Smite").
- Stat-line corrections live in summaries "stats" (castingTime/range/duration/m) and are applied by the parser;
  `concentration` is now derived from the corrected duration.
- Mechanics corrections live in summaries ("mech" with null = delete, or "mechanics"/"drop"); each was read off the page.
- Choose-one damage types are ONE damage entry with a slash type (e.g. "acid/cold/fire/lightning/thunder"), not one
  entry per option: the engine sums every damage entry (src/engine/spellcast.ts scaledDamage/castSpell).
- Known schema limits (left as is): damage that applies regardless of the save (Feeblemind 4d6, Heat Metal 2d8,
  Hunger of Hadar 2d6 cold) is zeroed by the engine on a successful save; riders that deal damage only later
  (Bestow Curse 1d8, Geas 5d10, Dream 3d6) are stored as damage+save. Flame Blade per-two-levels scaling, Hunter's Mark
  (weapon type) and Heal's +10/slot are not encoded. Engine note: Aura of Vitality healing 2d6 has no modifier in the
  book, but castSpell adds the caster's ability modifier to any leveled spell's dice healing.

### Per-spell overrides now in summaries (page = PDF page of the spell)

Parser (generic) fixes: cantripTiers are now the 3 totals at caster levels 5/11/17 (was 4 incl. base; Acid Splash, Chill Touch); 'At Higher Leve/s.' OCR is normalized so the higher-level split works; the per-slot scaling regex accepts OCR dice (Id6). This added scaling to Arms of Hadar, Burning Hands, Call Lightning, Circle of Death, Delayed Blast Fireball (verified). Bigby's Hand scaling pinned to 2d8 (clenched fist; the regex would pick the grasping hand's 2d6). Lead's manual Branding Smite fix is now produced by the parser (stats+mech in summaries). Conjure Fey summary now states CR 6 or lower (p227).

- Aid (PDF p212): components.m (OCR cleaned)
- Alter Self (PDF p212): duration='Concentration, up to 1 hour'
- Animal Shapes (PDF p213): mech={"conditions": null}
- Antilife Shell (PDF p214): range='Self (10-foot radius)'
- Antimagic Field (PDF p214): range='Self (10-foot-radius sphere)'; mech={"area": "10-foot-radius sphere"}
- Antipathy/Sympathy (PDF p215): components.m (OCR cleaned)
- Armor of Agathys (PDF p216): mech={"damage": [{"dice": "5", "type": "cold"}], "scaling": {"perSlotLevelDice": "5"}}
- Astral Projection (PDF p216): components.m (OCR cleaned)
- Aura of Purity (PDF p217): mech={"conditions": null}
- Banishment (PDF p218): components.m (OCR cleaned); mech={"conditions": ["incapacitated"]}
- Barkskin (PDF p218): components.m (OCR cleaned)
- Beacon of Hope (PDF p218): mech={"save": null}
- Bigby's Hand (PDF p219): mech={"scaling": {"perSlotLevelDice": "2d8"}}
- Branding Smite (PDF p220): duration='Concentration, up to 1 minute'; mech={"area": null, "damage": [{"dice": "2d6", "type": "radiant"}], "scaling": {"perSlotLevelDice": "1d6"}}
- Call Lightning (PDF p221): duration='Concentration, up to 10 minutes'; mech={"area": "5-foot radius"}
- Calm Emotions (PDF p222): duration='Concentration, up to 1 minute'; mech={"conditions": null}
- Chain Lightning (PDF p222): components.m (OCR cleaned)
- Chromatic Orb (PDF p222): mech={"damage": [{"dice": "3d8", "type": "acid/cold/fire/lightning/poison/thunder"}], "scaling": {"perSlotLevelDice": "1d8"}}
- Circle of Power (PDF p222): duration='Concentration, up to 10 minutes'
- Color Spray (PDF p223): duration='1 round'; mech={"conditions": ["blinded"]}
- Commune (PDF p224): range='Self'
- Compulsion (PDF p225): mech={"conditions": null}
- Conjure Animals (PDF p226): duration='Concentration, up to 1 hour'
- Conjure Barrage (PDF p226): mech={"damage": [{"dice": "3d8", "type": "same type as the weapon or ammunition"}]}
- Conjure Elemental (PDF p226): components.m (OCR cleaned); mech={"area": null}
- Conjure Volley (PDF p227): mech={"damage": [{"dice": "8d8", "type": "same type as the weapon or ammunition"}]}
- Contagion (PDF p228): mech={"attack": "melee"}
- Control Water (PDF p228): components.m (OCR cleaned)
- Create Undead (PDF p230): components.m (OCR cleaned)
- Creation (PDF p230): mech={"area": null}
- Dancing Lights (PDF p231): mech={"area": null}
- Delayed Blast Fireball (PDF p231): components.m (OCR cleaned); mech={"damage": [{"dice": "12d6", "type": "fire"}]}
- Destructive Wave (PDF p232): mech={"area": "30-foot radius", "damage": [{"dice": "5d6", "type": "thunder"}, {"dice": "5d6", "type": "radiant/necrotic"}]}
- Detect Poison and Disease (PDF p232): duration='Concentration, up to 10 minutes'
- Disintegrate (PDF p234): mech={"area": null}
- Dispel Evil and Good (PDF p234): mech={"conditions": null}
- Dissonant Whispers (PDF p235): mech={"conditions": null}
