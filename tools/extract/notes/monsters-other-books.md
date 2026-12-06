# monsters-other-books

Status: DONE except 1 block (Avatar of Death) that cannot be stored without inventing a number (listed in `expected`, so the
validator reports them as missing — see "Not stored").

Unit file: `data/monsters/monsters-other-books.json`, 33 entries, 34 expected names (see "Fix pass").
Extractor: `tools/extract/monsters-other-books.py` (re-runnable, deterministic; run with `python3 -I`).
Own-words text: `tools/extract/summaries/monsters-other-books.json`.
The earlier anchor-grep parser of this unit (it also covered Ravnica) is gone; Guildmasters' Guide to Ravnica
belongs to `monsters-ravnica`.

## Method
All text layers involved are unreliable: OCR noise in the PHB and DMG, scrambled ability rows in Tasha's, a
font cipher in the Tortle Package, and missing labels in Wayfinder's. So I transcribed every stat block from
rendered page images (`raw/_img/`) into the RAW strings of the extractor, one line per stat line, trait or
action. The parser is the monsters-lmop parser, extended for Tasha's formats. Every number goes through the
monster-manual formula checks:
- CR/XP
- hit-dice average and CON bonus
- hit die vs size
- saves and skills (mod + PB or mod + 2·PB)
- passive Perception
- to-hit = PB + STR/DEX (or any mod for spell attacks)
- save DC = 8 + PB + a mod
- spell DC and attack bonus

Checks that need a printed PB are skipped where the block has none (see below). Printed values that fail a check
are listed in `ACCEPT` after I re-read them on the page image; all of them are in PHB blocks that the MM prints
the same way. Condensed texts may only contain numbers that occur in the printed item.

## Per-book counts
For each book, `expected` comes from the book's own list, and the census is an independent text-layer count.

| book | stat blocks (images) | book's own list | census: AC lines / size-type lines | stored |
|---|---|---|---|---|
| Dungeon Master's Guide | 3 (Larva p63, Avatar of Death p164, Giant Fly p169) | 3 titles | 3 / 3 | 2 |
| Xanathar's Guide | 1 (Tiny Servant p170) | 1 title | 1 / 1 | 1 |
| Tasha's Cauldron | 18 | 18 (17 titles + Celestial Spirit, whose title the text layer merged into the footer; cross-checked with 13 "X stat block" references) | 18 / 18 | 16 |
| The Tortle Package | 5 (Decapus, Geonid, Topi, Tortle, Tortle Druid) | 5 titles | 5 / 5 | 5 |
| Player's Handbook app. D | 31 (pp 305-312) | 31 (26 appendix titles + 30 index headwords "See creature statistics", minus "centipede, giant") | 29 / 27 (OCR lost lines; image count 31) | 8 |
| Wayfinder's Guide | 1 (Clawfoot Raptor p81) | 1 title | 0 / 1 (text layer drops the "Armor Class" label) | 1 |

Notes on the book lists:
- **Tasha's references.** The extractor drops "the Zombie stat block in the Monster Manual" (p38), because it
  points to another book. The book has no Beast of the Land/Sea/Sky reference phrased "X stat block", but all
  three have titles on p62.
- **PHB index.** The index lists "centipede, giant. See creature statistics", but appendix D has no such block.
  This is an index error, and the name is left out.
- **Missing PHB index lines.** The index has no line for Giant Eagle (checked on the image of index p315).
  Crocodile is in the index, but its line is garbled in the text layer (seen on the image of p314); its
  appendix title is readable.
- **PHB titles.** OCR forms fixed via `TITLE_FIX` / `PHB_INDEX_FIX`: "BLACKBEAR", "GIANTEAGLE", "~UASIT", "bfack",
  "eat", "Morse", "Iion", "ral".

## Books with no stat blocks
I checked each of these on full-page contact sheets and with a keyword census ("Armor Class", "Hit Points",
"Challenge", size/type lines).
- Sword Coast Adventurer's Guide: none.
- Elemental Evil Player's Companion: none.
- Ancestral Weapons (ancestral-weapons-final-v1-2): none.
- Wayfinder's Guide to Eberron: exactly one block, the Clawfoot Raptor. The Raptor prints "Medium Beast,
  Unaligned" and "Armor Class:"; I normalised it to the usual case and labels.

The DMG's Apparatus of Kwalish (p151) and siege equipment (pp 255-256) are object statistics, not creature stat
blocks, so I did not include them.

## PHB appendix D vs the Monster Manual
I compared all 31 PHB blocks with the MM blocks. I used the MM page images for Frog, Giant Eagle, Owl, Tiger,
Crocodile, Giant Spider, Constrictor Snake, Boar, Riding Horse, Warhorse and Mule. For the others I compared the
MM text layer trait by trait, using a fuzzy match plus a read of every trait it flagged.

**Stored (8 blocks), each with alias "<name> (Player's Handbook)".** Their printed rules differ from the MM:
- Boar: Relentless saves it from damage under 7 that isn't a critical hit. The MM's version works against 7
  damage or less.
- Constrictor Snake: Constrict's grapple prints no escape DC (MM: DC 14).
- Crocodile: Bite's grapple prints no escape DC (MM: DC 12), and the bite targets "one target", not "one
  creature".
- Giant Eagle: understands Common only (MM: Common and Auran).
- Mule: Sure-Footed is a DC 10 Dexterity save to stay standing. The MM gives advantage on Str/Dex saves against
  being knocked prone.
- Owl: Keen Sight. The MM's owl has Keen Hearing and Sight.
- Pseudodragon: Sting knocks the target unconscious on a save result of 6 or lower (MM: on failing by 5 or more).
- Tiger: no darkvision (MM: darkvision 60 ft.).

The catalog keeps the first entry for a duplicate name, so `require("Boar")` still returns the MM boar. The PHB
version is reachable through its alias.

**Not stored, because they print the same rules as the MM (23 blocks):** Bat, Black Bear, Brown Bear, Cat, Dire
Wolf, Frog, Giant Spider, Hawk (Falcon) (= MM "Hawk"), Imp, Lion, Mastiff, Panther, Poisonous Snake, Quasit, Rat,
Raven, Reef Shark, Riding Horse, Skeleton, Sprite, Warhorse, Wolf, Zombie.
- Their wording differs in places: the Imp and Quasit fold their form speeds into the Speed line, and the
  Invisibility and Standing Leap texts are worded differently. The numbers and effects are the same.
- They are still transcribed in RAW_PHB and run through all the formula checks (`PHB_SAME_AS_MM`), and they are
  left out of `expected`.
- The MM itself prints +2 to hit for the Riding Horse and +4 for the Warhorse (checked on the image), the same as
  the PHB.

**Defects found in the MM units' data during this comparison** (for whoever owns monsters-mm-*; I did not edit
them):
- Skills missing: Black Bear, Brown Bear, Crocodile, Frog, Giant Eagle, Giant Spider, Hawk, Mastiff, Owl, Raven,
  Reef Shark, Tiger.
- Pseudodragon skills are lowercased.
- Zombie is missing Saving Throws Wis +0.
- Skeleton and Zombie are missing the "poisoned" condition immunity, and Skeleton has vulnerabilities null.
- Bat: its Bite is stored as a trait. Skeleton: its Shortsword and Shortbow are stored as traits.
- Multiattack is missing for Black Bear, Brown Bear and Giant Eagle.
- Traits are missing: Boar's Relentless, and Constrictor Snake's Constrict (an action). Giant Spider is missing
  its Web action.
- Frog has xp 10, but the MM prints "0 (0 XP)", and it has a stray trait "A frog has no effective attacks".
- Tiger has senses "anguages-" and passivePerception 131.
- The Imp and Quasit Sting/Claws damage lists include the save-for-half poison dice.
- Several entries have vulnerabilities null.

## Decisions
- **No challenge rating** ("Challenge —" in Tasha's, no Challenge line for Giant Fly and Tiny Servant): stored
  as cr "0", xp 0. The schema has no "none" value. xp 0 also keeps these creatures out of random encounters,
  since `encounters.eligible` requires xp > 0. The extractor requires the summary to say that the block has no
  challenge rating. The Juvenile Mimic prints CR 0 (10 XP) and keeps it.
- **No alignment:** Tasha's summoned and companion blocks, the Mighty Servant and the Juvenile Mimic print none,
  so they are stored as "unspecified".
- **Dancing Item:** size is stored as printed: "large or smaller".
- **Summoned spirits** (Aberrant, Bestial, Celestial, Construct, Elemental, Fey, Fiendish, Shadow, Undead):
  - The fields hold values for the spell's lowest level: AC = printed constant + that level; HP = the printed
    base + per-level increment above the printed threshold.
    - Construct is the one block where the threshold (3rd) is below the spell's lowest level (4th), so it
      stores 40 + 15 = 55 HP.
    - Celestial's defender +2 AC is not added.
  - Where a form changes HP, `@base hp=` picks one printed value: Bestial 30 (land/water), Fiendish 50 (demon,
    the first printed), Undead 30 (ghostly/putrid). `hp.dice` holds the flat number (the schema allows that).
  - A trait "Scaling Statistics" keeps the printed AC/HP/PB formulas and names the level and form the stored
    values assume.
  - Form-only speeds use qualified keys ("fly (Beholderkin only)", "hover (Air only)"). Form-only
    resistances/immunities stay as qualified strings ("acid (Water only)").
  - Attacks whose bonus is "your spell attack modifier" get no `attack` object (the schema needs an integer
    to-hit, and the number depends on the caster), and saves against "your spell save DC" get no `save` object.
    Their printed formula ("1d10 + 3 + the spell's level ...") is kept in the action text.
- **Class companions** (Dancing Item, Wildfire Spirit, Beast of the Land/Sea/Sky): AC/HP are stored at the
  level where the feature is gained, and the extractor checks them against the printed formula.

  | companion | level | PB | AC | HP |
  |---|---|---|---|---|
  | Dancing Item | bard 6 | +3 | — | 40 |
  | Wildfire Spirit | druid 2 | +2 | — | 15 |
  | Beast of the Land | ranger 3 | +2 | 13 + PB = 15 | 20 |
  | Beast of the Sea | ranger 3 | +2 | 13 + PB = 15 | 20 |
  | Beast of the Sky | ranger 3 | +2 | 13 + PB = 15 | 16 |

  Their attacks use the character's spell attack modifier, so they have no structured attack either. The
  "Scaling Statistics" trait holds the formulas.
- **Battle engine:** without structured attacks, spirits and companions cannot attack in the battle engine. The
  battle fuzz still runs them without errors.
- **Mighty Servant of Leuk-o:** prints Proficiency Bonus +7 with no CR. The checks use PB 7, and to-hit +17 and
  DC 25 pass them.
- **Tiny Servant (XGtE):** prints no PB or CR, so the to-hit/DC checks are skipped. +5 = DEX +3 + 2 would match
  PB 2.

## Not stored (kept in `expected`, reported as missing by the validator)
- Avatar of Death (DMG p164): its hit points are "half the hit point maximum of its summoner", so there is no
  number to store.
- Steel Defender (Tasha's p20) and Homunculus Servant (Tasha's p23): their HP formula includes the artificer's
  Intelligence modifier, which the book leaves open, so a base number would be invented. Their saves, skills
  and passive Perception are formulas too ("+1 plus PB").

All three are fully transcribed in RAW (with `@skip`), so they can be stored if the schema gains a way to
express formula HP.

## Spot checks
**Field-by-field against page images, of the generated JSON (this session):**
- PHB blocks: Boar, Mule, Pseudodragon, Tiger, Giant Eagle, Owl, Constrictor Snake, Crocodile.
- Tasha's: Elemental Spirit, Juvenile Mimic.

**Against images during transcription, with the formula checks verified by hand:**
- DMG and XGtE: Larva, Giant Fly, Avatar of Death, Tiny Servant.
- Wayfinder's: Clawfoot Raptor.
- The Tortle Package: all 5 Tortle blocks.
- Tasha's: Mighty Servant, Juvenile Mimic, all nine spirits, the Dancing Item, the Wildfire Spirit and the
  three primal beasts.
- PHB: all 31 appendix D blocks.

## Uncertainties
- The choice of which form's HP to store for multi-form spirits (Bestial, Fiendish, Undead) is a convention. The
  other forms' values are in the Scaling Statistics text.
- Escape-DC-only differences (Constrictor Snake, Crocodile) were treated as stat differences and kept.
- MM comparison: some MM blocks were compared on the MM text layer rather than on images, after a fuzzy-match
  screen. A wording difference that changes a rule could in principle hide in a trait the screen scored as
  similar. Every trait scored below 0.8 was read.

## Fix pass (2026-12-06)
This updates the Status line and the "Not stored" section above.
- **Steel Defender (Tasha's p20) and Homunculus Servant (Tasha's p23) are now stored.**
  - Their HP formula leaves the artificer's Intelligence modifier open. They are stored at the lowest level
    that grants them, with the Int term left out (`@class` lines in RAW):
    - Steel Defender: artificer 3, PB 2, HP 17 (= 2 + 5 x 3);
    - Homunculus Servant: artificer 2, PB 2, HP 3 (= 1 + 2).
  - The "+N plus PB" saves, skills and passive Perception are computed with that PB.
  - This is a convention. The open Int term means the true HP is higher for any artificer with positive Int.
- **Avatar of Death (DMG p164)** is still not stored. Its HP is half its summoner's maximum, so there is no
  number to store. It stays in `expected`, and the validator reports it as the 1 missing name. Storing it needs
  a schema field for formula HP.
- **Catalog collisions.**
  - The 8 PHB blocks that differ from the MM now have the primary name "<name> (Player's Handbook)" (PHB
    pp 305-312), so the plain name stays the MM's.
  - Tortle and Tortle Druid (Tortle Package p23) are no longer stored (`SAME_AS_MTOF`). Mordenkainen's Tome of
    Foes p243 prints them with the same statistics, compared field by field including the spell lists.
- **Counts:** 33 entries, 34 expected.
- **Spot checks against the page image:** Topi (Tortle Package p22), Beast of the Land (Tasha's p62), Fey
  Spirit (p113), Dancing Item (p30). Each field matches.
