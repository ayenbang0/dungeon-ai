# monsters-mm-1 notes

Monster Manual, PDF pages 13-90 (Aarakocra through the Black Dragon lair page). monsters-mm-2 starts at PDF 91.
Parser: `tools/extract/monsters-mm-1.py` (method in its docstring). Own-words text: `summaries/monsters-mm-1.json`.

## Counts
- Entries: 76 = 75 stat blocks + Acererak (variant of the demilich, from the p50 sidebar).
- Expected: 76 names = the book's "Index of Stat Blocks" (PDF 352-353) entries with printed page <= 89; the two
  index lines that are templates (Dracolich, Shadow Dragon) are not stat blocks. All 76 matched.
- Independent count: 75 "Armor Class" lines in the stat stream = 75 names in NAMES (the run stops if they differ);
  + 1 variant = 76.
- Every entry has a summary and own-words text for every trait/action/legendary/lair item (CHECK reports a missing
  summaries entry as a problem; the final CHECK run reports 0 problems).

## Checks (every run)
Header: ability score vs printed modifier, HP dice average and CON bonus, hit die vs size, CR -> XP, saves and skills
vs ability mod + PB (or 2 x PB), passive Perception = 10 + Perception (or WIS mod).
Items: every number in authored text occurs in the raw slice; parsed save DC occurs in the text; to-hit = PB + STR/DEX
(or casting mod for spell attacks); save DC = 8 + PB + some ability mod; damage averages match their dice; melee
attacks have a reach and ranged attacks a range; a trait whose printed name carries a usage states it in its text
(traits have no recharge field); spell save DC = 8 + PB + casting mod and spell attack = PB + casting mod.
Anything that fails must be fixed or listed as a printed oddity (checked on the page image).

## Values read from page images (text layer missing or garbled)
- TYPE_LINES (size/type/alignment): Flying Sword p21, Rug of Smothering p21, Azer p23, Behir p26, Bullywug p36,
  Cambion p37, Carrion Crawler p38, Chimera p40, Cloaker p42, Goristro p60, Manes p61, Quasit p64, Imp p77,
  Spined Devil p79 (5x zoom), Doppelganger p83, Young Black Dragon p89.
- VERIFIED_ABILITY_FIXES: Azer STR 17 (p23); Chimera INT 3, WIS 14 (p40); Lemure STR 10 (p77);
  Adult Black Dragon INT 14, WIS 13, CHA 17 (p89).
- Variant boxes kept out of the stat blocks (SIDEBARS): bone devil polearm p72, erinyes rope p74, ice devil spear p76.

## Printed oddities (kept as printed; each checked on the page image)
Carrion Crawler Tentacles +8 (p38); Couatl Bite +8, Constrict +6 (p44); Quasit claws +4 (p64); Chain Devil Chain +8 and
Unnerving Mask DC 14 (p73); Lemure Fist +3 (p77); Ankylosaurus Tail +7 (p80); Demilich HP 80 (20d4) and DC 15 on
Howl, Cloud of Dust, Energy Drain, Vile Curse (p49); Acererak uses the demilich numbers with CR 21 (PB 7) (p50);
Solar Slaying Longbow and Blinding Gaze DC 15 (p19); Ankheg Bite "9 (2d6 + 3)" (p22); Spectator eye rays DC 13 (p31);
Deva Insight +7 (p17); Banshee Cha save +4 (p24); Horned Devil HP 178 (17d10 + 55) (p75); Adult Blue Dracolich (p85)
and Young Red Shadow Dragon (p86): saves, skills and to-hit are the base dragon's, printed with the template's
higher CR.

## Changes against the committed data (HEAD), with pages
Whole-unit change: the committed file had raw PDF text cut to 300 characters in every free-text field; every entry now
carries an own-words summary and own-words item text, plus structured attack/save/recharge mechanics.
Added entry: Acererak (p49 block + p50 sidebar: CR 21 / 33,000 XP, Trap Soul DC 19, 7d6 necrotic). expected 75 -> 76.

Header values (size/type/alignment/AC/passive Perception/tags):
- p24 Banshee, type: "monstrosity" -> "undead"
- p24 Banshee, alignment: "unaligned" -> "chaotic evil"
- p71 Bearded Devil, size: "large" -> "medium"
- p26 Behir, size: "large" -> "huge"
- p26 Behir, type: "aberration" -> "monstrosity"
- p26 Behir, alignment: "lawful evil" -> "neutral evil"
- p34 Bugbear Chief, passivePerception: 10 -> 11
- p36 Bullywug, alignment: "neutral" -> "neutral evil"
- p37 Cambion, alignment: "lawful evil" -> "any evil alignment"
- p38 Carrion Crawler, ac: {"value": 13} -> {"value": 13, "note": "natural armor"}
- p40 Chimera, type: "aberration" -> "monstrosity"
- p42 Cloaker, size: "small" -> "large"
- p42 Cloaker, type: "monstrosity" -> "aberration"
- p42 Cloaker, alignment: "unaligned" -> "chaotic neutral"
- p45 Crawling Claw, alignment: "neutral" -> "neutral evil"
- p49 Demilich, alignment: "neutral" -> "neutral evil"
- p83 Doppelganger, size: "huge" -> "medium"
- p83 Doppelganger, type: "undead" -> "monstrosity"
- p83 Doppelganger, tags: [] -> ["shapechanger"]
- p83 Doppelganger, alignment: "lawful evil" -> "neutral"
- p59 Glabrezu, size: "huge" -> "large"
- p60 Goristro, size: "large" -> "huge"
- p77 Imp, size: "medium" -> "tiny"
- p77 Imp, tags: ["devil"] -> ["devil", "shapechanger"]
- p33 Needle Blight, size: "small" -> "medium"
- p33 Needle Blight, alignment: "neutral" -> "neutral evil"
- p64 Quasit, size: "medium" -> "tiny"
- p64 Quasit, tags: ["demon"] -> ["demon", "shapechanger"]
- p65 Shadow Demon, passivePerception: 10 -> 11
- p79 Spined Devil, size: "large" -> "small"
- p79 Spined Devil, type: "beast" -> "fiend"
- p79 Spined Devil, tags: [] -> ["devil"]
- p79 Spined Devil, alignment: "unaligned" -> "lawful evil"
- p33 Twig Blight, alignment: "neutral" -> "neutral evil"
- p33 Vine Blight, alignment: "neutral" -> "neutral evil"
- p65 Vrock, passivePerception: 10 -> 11
- p89 Young Black Dragon, size: "medium" -> "large"

Format-only header changes (no value changed): senses on 64 entries ("60ft" -> "60 ft.", stray newline items and a
misplaced "passive Perception ll" removed); languages on 19 ("telepathy 120ft" -> "telepathy 120 ft"); resistances on 26
and immunities on 3 (the "bludgeoning, piercing, and slashing ..." clause kept whole instead of split into three, OCR
"fi re", "bl udgeon ing", "non magical" repaired).

Item mechanics that changed value (old -> new):
- p13 Aarakocra Talon: was 1d6+2 piercing with a range -> melee 1d4+2 slashing, reach 5 ft. Javelin added.
- p14 Aboleth Tentacle: 1d12 acid dropped from hit damage (it is the disease's out-of-water damage, kept in the rider).
- p34 Bugbear / Bugbear Chief Morningstar: javelin numbers had bled in -> 2d8+2 / 2d8+3 piercing; Javelin added.
- p36 Bullywug Spear: range 20/60 ft. added; two-handed 1d8+1 moved to the rider.
- p37 Cambion Spear, p48 Death Knight Longsword, p60 Goristro Fist, p74 Erinyes Longsword: alternate (two-handed or
  versatile) dice moved from the damage list to the rider. p74 Erinyes Longbow range 150/600 ft. added.
- p78 Pit Fiend Bite: 6d6 poison moved to the save effect (on a failed DC 21 Con save, each turn).
- p65 Shadow Demon Claws: 4d6+3 (with advantage) moved to the rider.
- p66 Yochlol Slam: 1d6+2 bludgeoning added (was only the 6d6 poison).
- p86 Young Red Shadow Dragon Claw: 16d6 necrotic and a save had bled in from Shadow Breath; removed.
- p26 Behir Swallow, p49 Demilich Flight, p60 Goristro Fist: spurious saves removed.
- p42 Cloaker Phantasms recharge wording normalised ("Recharge after a Short or Long Rest").
- Structured attacks added where the old file had none: Adult/Young/Ancient Black Dragon (p88-89), Adult Blue Dracolich
  Claw (p85), Azer Warhammer (p23), Basilisk Bite (p25), Centaur (p39), Chain Devil Chain (p73), Crawling Claw (p45),
  Flying Sword (p21), Plesiosaurus (p81), Solar Greatsword and Slaying Longbow + its DC 15 save (p19), Spectator Bite
  (p31), Spined Devil (p79).
- p21 Rug of Smothering Smother: structured attack removed (it deals no damage on a hit; +5 and the 2d6+3 per turn stay
  in its text).
Items added/removed: OCR-garbled item names replaced by the printed names (e.g. "Heart ofHruggek", "Innate Spel/casting",
"Devi/'s Sight", "Wall of ice"); variant-box actions no longer attached (Bearded Devil "Hooked Polearm", Ice Devil
"Ice Spear" and variant Multiattack, Nalfeshnee "Familiar"); missing items added (Banshee Incorporeal Movement p24,
Chain Devil Multiattack p73, Cloaker and Rug of Smothering Damage Transfer p42/p21, Demilich Cloud of Dust p49,
Goristro Hoof p60, Planetar Divine Awareness p18, Young Red Shadow Dragon Shadow Breath p86, Death Tyrant Eye Ray p30);
Demilich Trap Soul moved to Acererak (the book gives it only to Acererak and demiliches like him).

## Spot checks (field by field against the page images, this pass)
Bugbear Chief p34, Chuul p41, Cockatrice p43, Vrock p65 (and Shadow Demon's passive Perception 11 on the same page),
Ice Devil p76: size/type/alignment, AC, HP, speed, all six scores, saves, skills, defences, senses, passive Perception,
languages, CR/XP, item names, to-hit, reach/range, damage dice/types, save DCs and recharges all match.

## Known limits
- Rug of Smothering Smother has no structured attack (see above).
- Acererak's source page is 49 (the demilich block he reuses); his extra numbers are on p50.
- Item names with a parenthetical form note are kept as printed: "Sting (Bite in Beast Form)" (Imp),
  "Claws (Bite in Beast Form)" (Quasit), "Slam (Bite in Spider Form)" (Yochlol).

## Fix pass (2026-12-06)
Parser rules added in `monsters-mm-1.py`. The same rules are in mm-2, mm-3 and mm-4, and every unit was re-run.
- **Text after the AC parenthesis.** Printed text after the closing parenthesis now joins the AC note after "; ".
  Ankheg (p22): note "natural armor; 11 while prone". Stray OCR marks are filtered out (Rug of Smothering).
- **Split saving-throw abbreviations.** The text layer splits some abbreviations ("I nt"), so they are rejoined
  before parsing. Demilich (p49) gains Int +11, read on the image. Acererak, the variant in the Demilich sidebar,
  gains it too. The book gives Acererak PB 7 with the demilich's numbers, so "save int +11 vs mod +5 pb 7" is in
  the accept list.
- **Save-only damage.** A hit's damage clause now stops at the save clause ("the target must make ...", "saving
  throw"). Dice that apply only on a failed save stay in `extra` and are no longer applied on every hit.
  - Imp Sting (p77): 3d6 poison removed from `damage`.
  - Quasit Claws (p64): 2d4 poison removed from `damage`.
- **Spot checks against the page image:** Couatl p44, Demilich p49, Twig Blight p33, Ankheg p22. Each field
  matches after the fixes.
