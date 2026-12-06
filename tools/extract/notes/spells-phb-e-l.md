# spells-phb-e-l — notes

Slice: PHB chapter 11 spells E–L. Parser: `tools/extract/spells-phb-e-l.py`.

## Completeness self-check
- Method A (heading blocks size 8.2–8.6 + tolerance, E–L): 97 headings.
- Method B (independent: raw page-text scan for `Casting Time:`): 80 — undercounts
  because many spell bodies live wholly inside one page block without a repeated
  `Casting Time:` line; the WARN line `reverse gravity 273` is an out-of-slice
  (R) heading picked up by the scan, excluded correctly.
- `expected` built from the PHB class spell lists (pp. 207–211) filtered E–L,
  unioned across classes: 97 names, all matched. `list-scan missing: []`.

## Deliberate mechanics omissions (schema cannot express them)
- Healing Word: (superseded 2026-12-06) healing is now "1d4"; the engine adds the modifier itself.
- Hunter's Mark: extra `1d6` of the weapon's own type — no fixed type; omitted.
- Flame Blade: `+1d6` per *two* slot levels — perSlotLevelDice implies per-level; omitted.
- Lesser Restoration / Freedom of Movement (conditions actually removed 2026-12-06): end conditions rather than impose them;
  `conditions` means "can impose", so dropped to avoid lying.
- Earthquake: `save: dex` + `half damage` reflect the collapse-rubble save; the Con
  save (vs losing concentration) is described in the summary instead.

## Approximations
- Areas for wall/terrain spells condensed to short strings (e.g. Entangle
  "20-foot square starting on ground"); full geometry is in the summary.
- Greater Restoration: heading OCR reads "Restoratlon"; normalized in parser.
- All summaries/higherLevels are condensed paraphrases (≤60 words), never verbatim.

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

Parser (generic) fixes: per-slot scaling regex accepts lowercase OCR 'id6'/'sIot' (added scaling to Fireball, Flame Strike, Flaming Sphere, Guiding Bolt, Healing Word, Heat Metal, Insect Plague, Lightning Arrow, Lightning Bolt; verified). Lead's manual Hail of Thorns fix is now in summaries (damage) + parser (scaling). Leomund's Secret Chest components.m OCR typos fixed (p255).

- Earthquake (PDF p237): mechanics={"save": "dex"}
- Eldritch Blast (PDF p238): mechanics={"scaling": {"cantripTiers": ["1d10", "1d10", "1d10"]}}
- Enhance Ability (PDF p238): components.m (OCR cleaned); mechanics={}; drop=['conditions']
- Entangle (PDF p239): mechanics={"area": "20-foot square starting on ground"}
- Enthrall (PDF p239): mechanics={}; drop=['conditions']
- Evard's Black Tentacles (PDF p239): mechanics={"area": "20-foot square"}
- Faerie Fire (PDF p240): mechanics={"area": "20-foot cube"}; drop=['conditions']
- Fear (PDF p240): mechanics={"area": "30-foot cone", "saveEffect": "negates"}
- Feather Fall (PDF p240): castingTime='1 reaction, which you take when you or a creature within 60 feet of you falls'; components.m (OCR cleaned)
- Feeblemind (PDF p240): components.m (OCR cleaned)
- Feign Death (PDF p241): mechanics={"conditions": ["blinded", "incapacitated"]}
- Find Familiar (PDF p241): components.m (OCR cleaned)
- Find the Path (PDF p241): components.m (OCR cleaned)
- Fireball (PDF p242): mechanics={"area": "20-foot-radius sphere"}
- Fire Bolt (PDF p243): mechanics={"damage": [{"dice": "1d10", "type": "fire"}], "scaling": {"cantripTiers": ["2d10", "3d10", "4d10"]}}
- Fire Shield (PDF p243): components.m (OCR cleaned); mechanics={"damage": [{"dice": "2d8", "type": "fire/cold"}]}; drop=['area']
- Fire Storm (PDF p243): mechanics={"area": "up to ten 10-foot cubes"}
- Flame Blade (PDF p243): components.m (OCR cleaned)
- Flame Strike (PDF p243): components.m (OCR cleaned); mechanics={"area": "10-foot-radius 40-foot-high cylinder"}
- Flaming Sphere (PDF p243): components.m (OCR cleaned); mechanics={"area": "5-foot-diameter sphere"}
- Flesh To Stone (PDF p244): mechanics={"saveEffect": "negates"}
- Fly (PDF p244): components.m (OCR cleaned)
- Fog Cloud (PDF p244): mechanics={"area": "20-foot-radius sphere"}
- Forbiddance (PDF p244): mechanics={"damage": [{"dice": "5d10", "type": "radiant/necrotic"}]}
- Forcecage (PDF p244): components.m (OCR cleaned); mechanics={}; drop=['conditions']
- Freedom of Movement (PDF p245): mechanics={}; drop=['conditions']
- Friends (PDF p245): mechanics={}; drop=['conditions']
- Gaseous Form (PDF p245): mechanics={}; drop=['conditions', 'save']
- Gate (PDF p245): components.m (OCR cleaned)
- Globe of Invulnerability (PDF p246): mechanics={"area": "10-foot-radius sphere"}
- Glyph of Warding (PDF p246): components.m (OCR cleaned); mechanics={"damage": [{"dice": "5d8", "type": "acid/cold/fire/lightning/thunder"}], "area": "20-foot-radius sphere", "scaling": {"perSlotLevelDice": "1d8"}}; drop=['conditions']
- Goodberry (PDF p247): components.m (OCR cleaned)
- Grease (PDF p247): components.m (OCR cleaned); mechanics={"area": "10-foot square"}
- Greater Restoration (PDF p247): components.m (OCR cleaned); drop=['conditions']
- Guardian of Faith (PDF p247): mechanics={"damage": [{"dice": "20", "type": "radiant"}]}
- Guards and Wards (PDF p249): components.m (OCR cleaned)
- Gust of Wind (PDF p249): mechanics={"saveEffect": "negates"}
- Hail of Thorns (PDF p250): mechanics={"damage": [{"dice": "1d10", "type": "piercing"}]}
- Hallow (PDF p250): mechanics={"conditions": ["frightened"]}
- Hallucinatory Terrain (PDF p250): mechanics={"area": "150-foot cube"}
- Haste (PDF p251): mechanics={}; drop=['save']
- Healing Word (PDF p251): mechanics={"healing": "1d4"}
- Heroes' Feast (PDF p251): mechanics={}; drop=['conditions', 'save']
- Heroism (PDF p251): mechanics={}; drop=['conditions']
- Hex (PDF p252): duration='Concentration, up to 1 hour'
- Hold Monster (PDF p252): duration='Concentration, up to 1 minute'; components.m (OCR cleaned)
- Hold Person (PDF p252): duration='Concentration, up to 1 minute'; mechanics={"saveEffect": "negates"}
- Holy Aura (PDF p252): duration='Concentration, up to 1 minute'; mechanics={"area": "30-foot radius"}
- Hunger of Hadar (PDF p252): mechanics={"area": "20-foot-radius sphere"}
- Hypnotic Pattern (PDF p253): components.m (OCR cleaned); mechanics={"area": "30-foot cube", "saveEffect": "negates"}
- Ice Storm (PDF p253): mechanics={"area": "20-foot-radius 40-foot-high cylinder"}
- Illusory Script (PDF p253): components.m (OCR cleaned)
- Imprisonment (PDF p253): components.m (OCR cleaned); mechanics={"saveEffect": "negates"}
- Incendiary Cloud (PDF p254): mechanics={"area": "20-foot-radius sphere", "damage": [{"dice": "10d8", "type": "fire"}]}
- Insect Plague (PDF p255): mechanics={"area": "20-foot-radius sphere"}
- Leomund's Secret Chest (PDF p255): components.m (OCR cleaned)
- Leomund's Tiny Hut (PDF p256): mechanics={"area": "10-foot-radius hemisphere"}
- Lesser Restoration (PDF p256): mechanics={}; drop=['conditions']
- Levitate (PDF p256): components.m (OCR cleaned)
- Light (PDF p256): components.m (OCR cleaned); mechanics={"saveEffect": "negates"}; drop=['area']
- Lightning Bolt (PDF p256): components.m (OCR cleaned)
- Locate Animals or Plants (PDF p257): components.m (OCR cleaned)
- Locate Creature (PDF p257): components.m (OCR cleaned)
- Locate Object (PDF p257): duration='Concentration, up to 10 minutes'; components.m (OCR cleaned)
