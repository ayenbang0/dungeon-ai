# monsters-volo: Volo's Guide to Monsters, stat blocks on PDF pages 123-221

## Status
Done. `python3 tools/extract/monsters-volo.py` regenerates the unit through `common.write_unit`. It refuses to write
while any problem is printed. `CHECK=1` writes nothing; it dumps the entries to /tmp/volo_check.json and prints
the checks. `RAWFILE=<path>` reads the curated RAW from a file instead of the copy embedded at the end of the script.

- File: `data/monsters/monsters-volo.json`
- **129 entries.**
  - 123 entries are the printed stat blocks.
  - 1 entry is the Mind Flayer Lich, composed as described below.
  - 5 entries are sidebar variants: Ox, Rothe, Deep Rothe, Stench Kow and Xvart Speaker.
- **`expected`: 124 names**, from appendix C "Stat Blocks by Creature Type" (PDF p. 222). None are missing.
  - Three index labels map to entry names: "Cow (ox, rothe, stench kow)" maps to Cow, "Firenewt" maps to Firenewt
    Warrior, and "Mind flayer lich (alhoon variant)" maps to Mind Flayer Lich.
  - The text layer garbles one index line. Reading the page image shows it is the storm giant quintessent.
- **Independent count: 123 "Armor Class" lines** in the text layer, PDF pp. 123-221. That matches the 123 printed
  blocks; the index's 124th name is the lich variant, which has no full block of its own.
- **Validator:** `npx tsx tools/validate_unit.ts data/monsters/monsters-volo.json` gives
  `129 entries, 124 expected, 0 missing` with exit 0.
- **Content:**
  - 5 legendary creatures: Elder Brain, Ki-rin, Mind Flayer Lich, Storm Giant Quintessent and Warlord.
  - Lair or regional data on 4 entries:
    - Elder Brain: lair actions and regional effects.
    - Morkoth: lair actions and regional effects.
    - Storm Giant Quintessent: lair actions and regional effects.
    - Ki-rin: regional effects only, since the book gives it no lair actions.
- **Fuzz test:** `npx vitest run tests/battle.test.ts` passes, 4 of 4.
  - 26 Volo entries share a name with an earlier-loaded reprint (25 from Tomb of Annihilation, plus the Guard Drake
    from Hoard of the Dragon Queen). The catalog keeps the first one loaded, so the test never fights the Volo copy
    of those 26.
  - A scratch harness covered all 129 Volo entries with the test's own simulate loop: 3 seeds each, party level 8.
    No entry crashed.

## Method
- The RAW is a curated transcription with one block per monster, embedded at the end of the script.
  - It began as text-layer extraction.
  - Scrambled or missing parts were rebuilt from the text layer's blocks and from page images, as in
    monsters-lmop.py.
- The text layer's column order is badly scrambled in places. Blocks rebuilt this way:
  - Morkoth, Ki-rin, Elder Brain and Storm Giant Quintessent: their actions, legendary actions, lair and regional parts.
  - The Warlord's legendary actions.
  - Kobold Scale Sorcerer and Master Thief.
  - Kraken Priest. Part of the Master Thief's text had been merged into this block and was removed.
  - Martial Arts Adept, Trapper, Mindwitness eye rays and Kobold Inventor's weapon table.
  - Spell lists: Evoker, Transmuter, Conjurer cantrips, Enchanter cantrips, Warlock of the Fiend cantrips and
    Nightmare Speaker cantrips.
- **Number guard.** Every number in a RAW line must also appear in the text layer of that block's pages. A number
  read only on the page image is listed in `_imageNumbers` in the summaries file.
- **Formula checks**, copied from monsters-mm-2.py. Each failure is either fixed from the image or recorded in
  `_accept` after an image check. The checks are:
  - CR against XP.
  - HP average against the dice, the CON bonus, and the hit die for the size.
  - Printed ability modifiers.
  - Saves and skills against the ability modifier plus proficiency or double proficiency.
  - Passive Perception.
  - To-hit against STR or DEX plus proficiency. Spell attacks may use any ability.
  - Every "DC n" saving throw against 8 + proficiency + some ability modifier.
  - Spell DC and spell attack bonus against the casting ability.
  - Damage averages against the dice.
- **Strict header parsing.** The parser stops when a header line has unread text: speed, saves, skills, alignment,
  or an AC, HP, ability, senses or challenge value it cannot read. This caught speed lines with OCR tails such as
  "30 ft. INT S (-3)".
- Trait names keep their usage limits, for example "Mind Fangs (2/Day)" and "Legendary Resistance (3/Day)",
  because a trait has no recharge field. Actions move the limit into `recharge` or `cost`.
- Damage that applies only on a condition is left out of `attack.damage` and described in `attack.extra`:
  - Champion: the extra 2d6 while above half its hit points.
  - Yeth Hound: the extra 4d6 psychic against a frightened target.
  - Grung, Grung Elite Warrior and Grung Wildling: 2d4 poison on a failed save, which goes in `save`.
- Summaries and trait, action, lair and regional texts are condensed in my own words. A plain attack's text is
  generated from its parsed numbers.

## Mind Flayer Lich (composed entry)
- Volo's (PDF p. 173) says the lich uses the Monster Manual lich stat block with listed changes. The RAW block
  `=== Mind Flayer Lich | 173,monster-manual:203` holds the MM lich block (MM PDF p. 203), with those changes applied:
  - CR 22 (41,000 XP).
  - Languages: Deep Speech, Undercommon, telepathy 120 ft.
  - Adds Magic Resistance and Innate Spellcasting (Psionics), DC 20.
  - Adds the Tentacles, Extract Brain and Mind Blast actions.
  - Its legendary actions replace the lich's: Tentacles, Extract Brain (2), Mind Blast (3), Cast Spell (1-3).
- Both pages were checked on the page images. The entry carries `also: monster-manual p. 203`. The script's number
  guard reads both pages for this one block.
- The MM lich keeps Legendary Resistance, Rejuvenation, Turn Resistance, its wizard spells and Paralyzing Touch.
  The MM lich's lair actions are in the lich's lore section, not its stat block, so they are not included.
- **Not my file, reported only:** the "Lich" entry in data/monsters/monsters-mm-3.json is malformed:
  - Paralyzing Touch is filed as a trait.
  - The legendary actions are broken.
  - Spell names are OCR-garbled, for example "c/oudki/1" and "Me/f's acid arrow".

## Book values kept as printed (checked on page images or the text layer; listed in `_accept`)
- Banderhobb Tongue: DC 15 Strength. Barghest Fire Banishment: DC 15, a save the barghest makes itself.
  Gauth Bite: +6.
- Froghemoth: DC 20 Constitution, a save the froghemoth makes itself to regurgitate. Bheur Hag Maddening
  Feast: DC 15.
- Neogi Enslave: DC 14, where 8 + 2 + CHA gives 12. Neogi Master: hit dice 13d6 although it is Medium.
  Neogi Master Claws: deal piercing damage, while the Neogi's claws deal slashing.
- Ulitharid Tentacles and Extract Brain: +9, which is INT + proficiency, as for other illithids. Mind Flayer Lich:
  +12 with INT, and Arcana +18, the MM's value.
- Elder Brain Psychic Link: DC 18.
- Sea Spawn Piscine Anatomy attacks: +5, while its Unarmed Strike is +4. Trapper Smother: DC 14.
- Tlincalli: passive Perception 13 with Perception +4. Its AC 15 was read on the image.
- Xvart Warlock of Raxivort: Stealth +3, with AC 12 (15 with mage armor).
- Yuan-ti Mind Whisperer: prints WIS 12 (+2); the stored score is 12 as printed. Its Wis save +4 and passive
  Perception 12 follow the +2.
- Yuan-ti Pit Master: saves, skills, spell DC 13 and spell attack +5 all use proficiency +2 although it is CR 5.
- Warlock of the Archfey: innate DC 15 against Spellcasting DC 14. Warlock of the Fiend: resistance to "slashing
  damage from nonmagical attacks not made with silvered weapons".
- Champion: Multiattack says "greatsword or its shortbow", but its ranged attack is a light crossbow.
- Blackguard Shortbow: +3 to hit and 1d6+2 damage. Archer Longbow: range 150/600.

## Header values read on page images (the text layer was garbled)
- Abilities:
  - Froghemoth: INT 2, CHA 5.
  - Flind: WIS 13. Its skill is printed "Intimidate" and stored as Intimidation.
  - Gnoll Hunter: CHA 8. Spawn of Kyuss: INT 5. Bard: CHA 14.
  - Swarm of Rot Grubs: STR 2, DEX 7. Storm Giant Quintessent: CON 20.
- AC:
  - Yeth Hound: 14 (natural armor). Tlincalli: 15. Cow and Apprentice Wizard: 10.
  - Warlock of the Fiend, Xvart Warlock and Enchanter: 12 (15 with mage armor).
- HP: Dolphin 2d8+2. Abjurer 13d8+26. Ulitharid 17d10+34. Tlincalli 10d10+30.
- Skills: Master Thief Acrobatics +7. Kobold Inventor Perception +0.
- Challenge: Hobgoblin Devastator and Neogi Master are CR 4.
- Text and type lines:
  - Chitine alignment: chaotic evil.
  - Orc Blade of Ilneval: Ilneval's Command is Recharge 4-6.
  - Redcap: Ironbound Pursuit is a separate action.

## Representation limits
- One `spellcasting` object per monster. Innate and class spells are merged into `atWill`, `perDay` and
  `bySlotLevel`, and the class Spellcasting trait's ability, DC and bonus are kept. Examples of what this loses:
  - Ki-rin: the innate casting uses CHA and the cleric casting uses WIS, both DC 17.
  - Warlock of the Archfey: innate DC 15 and Spellcasting DC 14.
  - Each trait's text keeps the exact lists with their own ability and DC.
- Warlock pact slots, for example "1st-3rd level (2 3rd-level slots)", are stored as `bySlotLevel[3]` with all
  the known spells.
- Sea Spawn's Bite, Poison Quills and Tentacle are separate actions. "Piscine Anatomy" is kept as a descriptive
  action; in the book it holds those attacks as sub-options.
- Some actions have no attack and no save, so their effect is only in the text:
  - Swarm of Rot Grubs Bites: `noAttack`, because the hit deals no fixed damage and instead infests the target.
  - Martial Arts Adept Unarmed Strike: no `save` field, because each optional rider has its own save.
  - Mindwitness Eye Rays and Elder Brain Psychic Link: `noSave`.
  - Storm Giant Quintessent Wind Javelin: it auto-hits, so it has no attack or save field and its 3d6+9 damage is
    in the text only.

## Not included as entries
- Shadow Mastiff Alpha (p. 191): its hit points are printed as a range, "above average (42-54)". There is no
  single value to store, so it is left out.
- The Gazer familiar variant, the Grung poison variant and the chromatic guard drakes: these are sidebar rules
  changes, not stat blocks.

## Fix pass (2026-12-06)
- **Quetzalcoatlus AC.** Changed to 13 (natural armor) as printed on Volo p141, read on the image; the ToA
  reprint on p231 agrees. It was stored wrong before.
- **Catalog collisions.** Volo is the primary unit for Apprentice Wizard, Bard, Gazer, Martial Arts Adept and
  Swashbuckler. The identical WDH reprints are no longer stored (see monsters-wdh-wsc notes). The same goes for
  the 24 ToA/Tyranny reprints listed in that unit's SAME_AS_VOLO.
- **Spot checks against the page image:** Gnoll Witherling p156, Flail Snail p145, Chitine p132, Martial Arts
  Adept p217, Dolphin p209, Stone Giant Dreamwalker p151. Each field matches after the AC fix.
- **Gazer eye rays:** the data stores one Wis save, though the rays use several abilities. This is a
  representation limit.
- **Open concern:** the parser embeds a book-text transcription; see the ravnica notes.
