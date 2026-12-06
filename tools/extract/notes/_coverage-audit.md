# Coverage audit (2026-12-06)

Scope: the 19 books in sources/. Page numbers are 1-based PDF pages unless marked "book p".
The audit did not cover these in-progress units: monsters-mm-1/2/3/4, monsters-mtof, monsters-volo, monsters-ravnica,
monsters-other-books, monsters-lmop, monsters-wdh-wsc, monsters-toa-tyranny, spells-phb-m-r, spell-lists
(class-lists/subclass-spells), races-ravnica-eberron-tasha, rules-xgte-tasha, rules-setting-books, campaigns-dragon-heist.
They are marked "(in progress)" below.
The machine mapping (outline section -> units with entries on those pages) is in the Appendix at the end.

## status.py TODO units that are not in progress

| unit | verdict |
|---|---|
| campaigns-lmop-wsc, campaigns-toa, campaigns-tyranny | False flag. validate_unit reports 0 missing; status.py ignores campaign chapter titles. |
| items-dmg-magic-d-k, items-dmg-magic-l-r, items-setting-books | False flag. validate_unit reports 0 missing; status.py ignores aliases. |
| monsters-adventures | Stale empty placeholder (0 entries, 0 expected). Superseded by monsters-lmop, monsters-wdh-wsc and monsters-toa-tyranny. Delete or mark it done. |

## Per-book section -> unit map

### Player's Handbook
- Intro (p6-9): lore only. No unit, no need.
- Ch1 Step-by-step (p11-15): **GAP** for the point-buy cost table, standard array, ability modifier table and HP/level rules beyond the classes unit.
- Ch2 Races (p17-43): races-phb-eepc-scag. Racial traits are covered. **GAP** for the Ch4 height and weight table (book p121).
- Ch3 Classes (p45-121): classes-a, classes-b and subclasses-phb. **GAP**: individual Eldritch Invocations (book p110-111; only names are in the warlock feature) and Metamagic options with their costs (book p101-102).
- Ch4 Personality and Background (p122-143): backgrounds. **GAP**: alignment and languages tables; Inspiration is in rules-phb-play.
- Ch5 Equipment (p143-161): items-phb-equipment. **GAP**:
  - weapon property definitions (p147-148, including improvised and silvered weapons, lance and net)
  - don/doff table and the heavy-armor Str speed rule (p146)
  - mechanical effects of gear: Acid, Alchemist's fire, Holy water, Caltrops, Ball bearings, Hunting trap, Net, Healer's kit, Antitoxin, Oil
  - pack contents and container capacity
  - starting wealth by class
  - Trinkets table (p160-163)
- Ch6 Customization (p163-171): multiclassing and feats are in rules-phb-core and feats. **GAP**: multiclass prerequisites, proficiencies and spell-slot table (book p163-165). rules-phb-core page offsets are off by one; see Mismatches.
- Ch7-10 (p172-207): rules-phb-play and rules-phb-core. Covered.
- Ch11 Spells (p208-290): spells-phb-a-d, spells-phb-e-l, spells-phb-m-r (in progress) and spells-phb-s-z. Class lists are in spell-lists (in progress).
- App A Conditions: covered. App B Gods: names only, **GAP** for the deity tables (domain, alignment, symbol). App C Planes: covered. App D Creature Statistics: in the MM units.

### Dungeon Master's Guide
- Ch1-2 World and Multiverse (p9-68): rules-dmg-world. **GAP**:
  - planar mechanics (p46-66): Astral psychic wind, Shadowfell despair, Feywild memory loss, Abyssal corruption, Hades despair, Limbo control, pervasive evil
  - Dawn War and D&D pantheon tables
  - settlement tables (p112-113)
- Ch3 Creating Adventures (p71-88): rules-dmg-world. Covered at table level. **GAP**: villain tables (p94-97) are partial.
- Ch4 NPCs (p89-98): rules-dmg-world. Covered.
- Ch5 Adventure Environments (p99-124): rules-dmg-world. **GAP**:
  - dungeon hazards (brown mold, green slime, webs, yellow mold, book p105)
  - wilderness survival and weather (book p109-111): extreme cold and heat, strong wind, precipitation, high altitude, frigid water, quicksand, razorvine, slippery and thin ice, getting lost, foraging. Current entries are one-liners.
  - sample traps and trap tables (book p120-123)
- Ch6 Between Adventures (p125-132): rules-dmg-world. **GAP**: carousing, running a business, selling magic items, sowing rumors and maintenance-cost tables are partial or missing.
- Ch7 Treasure (p133-232): items-dmg-magic-a-c, items-dmg-magic-d-k, items-dmg-magic-l-r and items-dmg-magic-s-z, plus treasure tables in rules-dmg-world. Magic Item Tables A-I all resolve to item entries; the generic "Armor, +1/+2/+3" covers plate and splint. **GAP**:
  - Blackrazor (book p216)
  - artifacts Axe of the Dwarvish Lords, Book of Exalted Deeds and Book of Vile Darkness (book p221-223)
  - sentient item rules (book p214-216)
  - special-features tables (book p141-143)
  - Other Rewards: blessings, charms, epic boons, marks of prestige (book p227-232)
- Ch8 Running the Game (p235-262): rules-dmg-run. **GAP**:
  - Object AC/HP table (book p246)
  - chase complication tables (book p253-254)
  - madness long-term and indefinite tables (only 6 and 4 rows are present)
- Ch9 Workshop (p263-289): rules-dmg-run. **GAP**:
  - Combat Options (book p270-273): action options, hitting cover, cleaving, injuries, massive damage, morale. Currently there is one 360-character entry.
  - Monster Statistics by CR table and quick-build steps (book p274-275)
  - Monster Features table (book p280-281)
  - Creating a Spell damage table. It is misfiled under "Creating a Magic Item" (p284).
- App A Random Dungeons (p290-301): rules-dmg-world plus a duplicate in rules-dmg-run. **GAP**: Stocking a Dungeon (p292-301). Most chamber-purpose tables, monsters/motivation, chamber state/contents, hazards, obstacles, traps and tricks are missing. Only 4 dungeon types are present.
- App B Monster Lists (p302-309): heading only. **GAP**. This matters for encounter generation.
- App C Maps and App D Inspiration: no need. Note that rules-dmg-run's App C text claims content that is not there.

### Monster Manual
- Introduction (p5-12): **GAP**. Stat-block rules: size, type, alignment, AC, HP and Hit Dice, speed, CR and the XP table, skills, senses, languages, telepathy, special traits, innate spellcasting, actions, limited usage, recharge, legendary and lair actions.
- Bestiary (p13-317): monsters-mm-1 to monsters-mm-4 (in progress). The outline flags Dracolich (p84), Sphinxes (p281-283) and Unicorn (p294-295) as having no entries yet; check them when mm-1/3/4 finish.
- App A Misc Creatures and App B NPCs (p318-351): monsters-mm-4. All 21 NPCs are present.

### Xanathar's Guide to Everything
- Ch1 Character Options (p8-63): subclasses-xgte (31). **GAP**: XGtE Eldritch Invocations (book p56-57) and "This Is Your Life" (book p61-73).
- Ch2 DM Tools (p118-160): rules-xgte-tasha (in progress). Common magic items are in items-xgte-tasha-scag-eepc.
- Ch3 Spells (p149-173): spells-xgte (95). Covered.
- Feats: feats. Covered.
- App A Shared Campaigns (p173-175): **GAP** (low priority). App B Character Names (p176-193): **GAP** (useful for NPC name generation).

### Tasha's Cauldron of Everything
- Ch1 Character Options (p8-83): subclasses-tasha (30) and feats. Optional class features, infusions and the Customizing Your Origin rule are in rules-xgte-tasha (in progress).
- Ch2 Group Patrons (p84-105): rules-xgte-tasha (in progress). No entries yet.
- Ch3 Magical Miscellany (p106-139): spells-tasha-eepc-scag-others (21 spells) and items-xgte-tasha-scag-eepc (47 items). Covered.
- Ch4 DM Tools (p140-193): rules-xgte-tasha (in progress). Includes supernatural regions, hazards, puzzles and parleys. No entries yet.

### Volo's Guide to Monsters
- Ch1 Monster Lore (p6-103): lore-ravnica-mtof-volo (9 entries). **GAP**: the per-monster lore tables, such as beholder and giant tables. The mind flayer gear is partly done (4 items).
- Ch2 Races (p104-121): races-volo-mtof-tortle. Covered.
- Ch3 Bestiary and App A/B (p122-222): monsters-volo (in progress).
- App C Monster Lists (p223-226): **GAP**.

### Mordenkainen's Tome of Foes
- Ch1-5 lore (p6-111): lore-ravnica-mtof-volo is partial. **GAP**:
  - Diabolical Cults (p19-21), Princes of the Abyss (p25-27), Fiendish Cults (p35)
  - Elven Diaspora, Reverie and Outlook (p37-42), the Seldarine (p44-49)
  - race lore tables for duergar, gith and halflings (p84-85, 98-99, 106)
  - **GAP, mechanics**: Devil Customization (p24), Demonic Boons (p31-32) and Demon Customization tables (p34)
- Races (tieflings, eladrin, sea elf, shadar-kai, gith, duergar): races-volo-mtof-tortle. Covered.
- Ch6 Bestiary (p130-253): monsters-mtof (in progress).
- App Monster Lists (p254-257): **GAP**.

### Sword Coast Adventurer's Guide
- Ch1-2 lore: lore-scag (201). Covered.
- Ch3 Races: races-phb-eepc-scag. **GAP**: Half-Elf variants (book p116) and Tiefling variants (Feral, Devil's Tongue, Hellfire, Winged; book p118).
- Ch4 Classes: subclasses-setting-books (11). Covered. **GAP** (lore): druid circles, ranger notes, monastic orders, wizard groups (p127, 134, ...).
- Ch5 Backgrounds: backgrounds (13). Covered. Spells: covered.
- App Class Options in Other Worlds (p156-158): **GAP** (lore, low priority).

### Elemental Evil Player's Companion (no outline)
- Races (5), spells (43): covered. Mismatch on Maximilian's Earthen Grasp; see below.

### Guildmasters' Guide to Ravnica
- Ch1 Character Creation (p6-30): backgrounds (10), subclasses (2) and races (in progress). **GAP**: questionnaire and classes-by-guild tables.
- Ch2 Guilds (p31-115): lore-ravnica-mtof-volo (35) plus renown rules (7). Guild spell lists are in spell-lists (in progress).
- Ch3 Ravnica / Ch4 Creating Adventures (p116-160): **GAP** (lore and adventure tables).
- Krenko's Way (p161-173): 1 lore entry. **GAP**.
- Ch5 Treasures (p174-183): **GAP**. Guild charms and all guild magic items.
- Ch6 Friends and Foes (p184-257): monsters-ravnica (in progress).

### Wayfinder's Guide to Eberron (no outline; contents page read from image)
- Ch1-3 lore: lore-eberron (113). Covered.
- Ch4 Character options: races (in progress), dragonmark feats (2) and mark rules (3). **GAP**: House Agent background (book p94).
- Ch5 Magic Items (book p113-122): **GAP**. The text layer is font-garbled, so this needs page images.
- Ch6 Sharn: lore covered. **GAP**: Sharn backgrounds.

### The Tortle Package
- Tortle race: races-volo-mtof-tortle. Covered. Monsters (p21-23): monsters-other-books (in progress).
- Snout of Omgar, Ahoyhoy and Dangwaru (p7-20): **GAP** (adventure locations). Handouts: no need.

### Ancestral Weapons (no outline)
- p5-6: rules-setting-books (in progress).
- **GAP**: Ch2 Upgrades for all tiers (p8-18), Ch3 traits and personalities (p19-20), Ch4 quick-build and crafting (p21-22), Ch5 history tables (p23-24), App A crafting table (p30). These are mechanics for the weapon progression system.

### Lost Mine of Phandelver
- Parts 1-4: campaigns-lmop-wsc (4 chapters, 50 locations, 48 encounters). App A items: items-adventure-books. App B monsters: monsters-lmop (in progress).
- **GAP** (low): intro and "Running the Adventure" rules primer (p2-5).

### The Wild Sheep Chase (no outline)
- campaigns-lmop-wsc (7 chapters, shallow). Items: 2. Monsters: monsters-wdh-wsc (in progress).

### Tomb of Annihilation
- Ch1-5, tomb levels 1-6, App B and App C: campaigns-toa. Magic items: items-adventure-books.
- **GAP**:
  - Introduction / Chult rules (p6-15 and Ch2): navigation, foraging, weather, getting lost
  - the diseases Mad Monkey Fever, Shivering Sickness and Throat Leeches
  - the App B d100 encounter tables by terrain. The unit has 10 sample encounters, not the tables.
- App D Monsters: monsters-toa-tyranny (in progress). App E/F and maps: no need.

### Hoard of the Dragon Queen / The Rise of Tiamat
- campaigns-tyranny: 8 and 9 episodes. HotDQ has exactly 3 locations and 3 encounters per episode, which looks templated, and several spot checks failed (see below). **Needs redo.**
- **GAP**: HotDQ App A backgrounds (p88); RoT intro (p5-18): villains, allies, additional encounters; RoT Council scorecard (App C).
- App B/A Monsters: monsters-toa-tyranny (in progress). Items: items-adventure-books.

### Waterdeep: Dragon Heist
- campaigns-dragon-heist (in progress). Items: items-adventure-books (17). Monsters: monsters-wdh-wsc (in progress).

## Data mismatches (spot checks, 3+ random entries per finished unit)

### Spells
- **spells-phb-a-d / e-l / s-z, `classes`**: wrong against the PHB class lists (PHB PDF p208-212, image-verified):
  - Blink: +Warlock (extra)
  - Blur: +Bard (extra)
  - Call Lightning: +Ranger (extra)
  - Clairvoyance: +Warlock (extra)
  - Command: +Bard (extra)
  - Comprehend Languages: +Druid (extra)
  - Counterspell: +Bard (extra)
  - Create Undead: +Sorcerer (extra)
  - Disguise Self: +Warlock (extra)
  - Earthquake: +Wizard (extra), Cleric missing
  - Entangle: +Ranger (extra)
  - Etherealness: +Druid (extra)
  - Evard's Black Tentacles: +Warlock (extra)
  - Flame Strike: +Druid (extra)
  - Forcecage: Bard missing
  - Harm: +Druid (extra)
  - See Invisibility: +Warlock (extra)
  - Seeming: Sorcerer missing
  - Shatter: Warlock missing
  - Stoneskin: +Paladin (extra)
  - Tongues: Warlock missing
  - True Polymorph: +Sorcerer (extra), Warlock missing
  - Vampiric Touch: +Sorcerer (extra), Warlock missing
  - Water Breathing: Ranger missing

  Fix: regenerate `classes` from spell-lists/class-lists once it lands. Ignore the printed errata "Destructive Wave" and "Trap the Soul" on the list pages.
- spells-phb-s-z Wrathful Smite: school is "enchantment"; the book says **evocation** (PHB p290).
- spells-tasha-eepc-scag-others Maximilian's Earthen Grasp: saveEffect is "half damage". In the book, a successful initial Str save takes **no damage**; halving applies only to the later crush (EEPC p20).
- spells-xgte Magic Stone: mechanics has no damage. The book gives **1d6 + spellcasting modifier, bludgeoning**.
- spells-phb-e-l Leomund's Secret Chest: components.m has OCR typos "materiaIs" and "materiais" (minor).
- spells-phb-a-d Conjure Fey: the summary omits "challenge rating 6 or lower" (minor).

### Items
- items-xgte-tasha-scag-eepc Wand of Pyrotechnics: rarity is missing; the book says **common**. charges.recharge is "dawn"; the book says **1d6 + 1 daily at dawn** (XGtE p141).
- Same unit, systemic: 23 items have recharge "dawn" with the dice dropped. Confirmed examples: Astromancy Archive (1d3), Bell Branch (1d3), Demonomicon (1d8).
- The same unit also has 13 SCAG instruments and Spiked Armor with no rarity. They are mundane, which is acceptable.

### Classes and subclasses
- subclasses-xgte The Celestial: grantedSpells keys 1-5 are spell levels. Other units use warlock class levels (1, 3, 5, 7, 9), as in Genie; Devotion uses 3, 5, 9, 13, 17.
- subclasses-tasha The Genie: grantedSpells merges the dao, djinni, efreeti and marid spells into one list. They should be split per kind.
- classes-b Wizard: features omit "Arcane Tradition feature" at 6, 10 and 14, though the table has them (minor inconsistency).

### Rules
- rules-phb-core page offsets are off by one: Multiclassing 163 should be 164, Feats 165 should be 166, Wealth 143 should be 144, Expenses 157 should be 158.
- rules-dmg-run:
  - The "Spell Damage" table is attached to "Creating a Magic Item" (p284); it belongs to Creating a Spell.
  - The System Shock table and the morale text sit inside "Creating a Monster".
  - "Appendix C: Maps" text claims wilderness-survival content.
  - Appendix A is duplicated with rules-dmg-world.

### Lore
- lore-scag Laeral Silverhand: the summary says "Chosen of Mystra", which is not in SCAG's text (outside knowledge).

### Campaigns
- campaigns-lmop-wsc "Orc Camp at Wyvern Tor": 7 orcs. The book has 8 orcs (sentry, Brughor, six orcs) plus Gog the ogre (LMoP p35).
- campaigns-toa:
  - "Trial of the Hexagon": 4 wereboars. The book has **3**, and they appear only if the false lever is pulled. The "bone horns" text is invented (ToA p184).
  - "Bottled Genie": the summary describes breaking a salt circle. In the book, the dao Keshma is in a stoppered bottle and bargains (p143-144).
  - "Yuan-ti Patrol": 4. The book has **1d6+1** purebloods (p205).
- campaigns-tyranny:
  - RoT "Forest Ambush": 4 giant spiders, page 49. The book has **7**, on page 51.
  - RoT "Temple Devils": 3 bearded devils and 2 malisons. The book has **5 bearded devils**; the malisons are a separate group (p45, 47-48).
  - HotDQ "Mere Patrol" (Construction Ahead, p40): not in the book. That episode is the Carnath Roadhouse.

## Verified OK (spot checks)
- Spells: Animate Dead, Find Traps, Healing Word, Wish, Time Stop, Skywrite, Mental Prison, Summon Elemental, Whirlwind.
- Items: Chime of Opening, Boots of Elvenkind, Adamantine Armor, Helm of Comprehending Languages, Frost Brand, Folding Boat, Ring of Jumping, Potion of Mind Reading, Ring of Invisibility, Staff of Fire, Talisman of the Sphere, Wand of Polymorph, Spyglass, Dungeoneer's Pack, Spellbook, Adjustable Stilts, Draakhorn, Wand of Magic Missiles, Staff of the Homing Tree, Griffon's Rest, Infernal Tack, Clothes of Mending, Hat of Vermin.
- Classes: Druid, Fighter, Wizard.
- Subclasses: Wild Magic, Devotion, Conjuration, Celestial (other fields), Shadow Magic, Sun Soul (XGtE and SCAG), Genie (other fields), Soulknife, Phantom, Battlerager, Arcana.
- Feats: Eldritch Adept, Mage Slayer, Alert.
- Backgrounds: Dimir Operative, Spy, Knight of the Order.
- Races: Half-Elf, Fire Genasi, Water Genasi, Bugbear, Githzerai, Dispater Tiefling.
- Rules: passive checks, Strength, travel pace, AoE targets.
- Lore: Boros, Golgari, Mind Flayers.
- Campaign encounters: LMoP Slave Pens, Wizards' Quarters.

## Appendix: machine mapping (outline level <= 2; "NONE" means no unit entry cites those pages)
Adventure sections show NONE because campaign entries carry no page numbers. Their coverage is given per chapter above.

### Player
Cover [p1-3] -> NONE
Contents [p4-4] -> NONE
Preface [p5-5] -> NONE
Introduction [p6-9] -> NONE
  Worlds of Adventure [p6-6] -> NONE
  Using This Book [p7-7] -> NONE
  How to Play [p7-7] -> NONE
  Adventures [p8-9] -> NONE
Part 1 - Creating a Character [p10-171] -> items-phb-equipment:268, subclasses-phb:63, feats:42, classes-a:28, races-phb-eepc-scag:19, backgrounds:18, rules-phb-core:10, classes-b:6
  Chapter 1 - Step-by-Step Characters [p12-17] -> rules-phb-core:2
  Chapter 2 - Races [p18-45] -> races-phb-eepc-scag:19
  Chapter 3 - Classes [p46-121] -> subclasses-phb:63, classes-a:28, classes-b:6
  Chapter 4 - Personality and Background [p122-143] -> backgrounds:18, rules-phb-core:3
  Chapter 5 - Equipment [p144-163] -> items-phb-equipment:268, rules-phb-core:4
  Chapter 6 - Customization Options [p164-171] -> feats:42, rules-phb-core:1
Part 2 - Playing the Game [p172-199] -> rules-phb-play:105, rules-phb-core:17
  Chapter 7 - Using Ability Scores [p174-181] -> rules-phb-core:17
  Chapter 8 - Adventuring [p182-189] -> rules-phb-play:45
  Chapter 9 - Combat [p190-199] -> rules-phb-play:60
Part 3 - The Rules of Magic [p200-290] -> spells-phb-a-d:112, spells-phb-e-l:97, spells-phb-s-z:78, rules-phb-play:26
  Chapter 10 - Spellcasting [p202-207] -> rules-phb-play:26
  Chapter 11 - Spells [p208-290] -> spells-phb-a-d:112, spells-phb-e-l:97, spells-phb-s-z:78
Appendix A - Conditions [p291-293] -> rules-phb-play:16
Appendix B - Gods of the Multiverse [p294-300] -> rules-phb-play:13
Appendix C - The Planes of Existence [p301-304] -> rules-phb-play:13
  The Material Plane [p301-301] -> rules-phb-play:2
  Beyond the Material [p302-304] -> rules-phb-play:11
Appendix D - Creature Statistics [p305-312] -> rules-phb-play:1
Appendix E - Inspirational Reading [p313-313] -> NONE
Index [p314-317] -> NONE
What Comes Next? [p318-318] -> NONE
Character Sheet [p319-322] -> NONE
### Dungeon Master
Introduction [p4-6] -> NONE
Master of Worlds [p7-68] -> rules-dmg-world:72, lore-ravnica-mtof-volo:12
  A World of Your Own [p9-42] -> rules-dmg-world:40, lore-ravnica-mtof-volo:1
  Creating a Multiverse [p43-68] -> rules-dmg-world:32, lore-ravnica-mtof-volo:11
Master of Adventures [p69-232] -> rules-dmg-world:119, items-dmg-magic-l-r:92, items-dmg-magic-s-z:73, items-dmg-magic-d-k:60, items-dmg-magic-a-c:50, subclasses-setting-books:2, items-phb-equipment:1
  Creating Adventures [p71-88] -> rules-dmg-world:27
  Creating Nonplayer Characters [p89-98] -> rules-dmg-world:22, subclasses-setting-books:2
  Adventure Environments [p99-124] -> rules-dmg-world:30, items-phb-equipment:1
  Between Adventures [p125-132] -> rules-dmg-world:14
  Treasure [p133-232] -> items-dmg-magic-l-r:92, items-dmg-magic-s-z:73, items-dmg-magic-d-k:60, items-dmg-magic-a-c:50, rules-dmg-world:26
Master of Rules [p233-289] -> items-phb-equipment:41, rules-dmg-run:40, races-phb-eepc-scag:2
  Running the Game [p235-262] -> rules-dmg-run:26, items-phb-equipment:21
  Dungeon Master's Workshop [p263-289] -> items-phb-equipment:20, rules-dmg-run:14, races-phb-eepc-scag:2
Appendix A: Random Dungeons [p290-301] -> rules-dmg-world:17, rules-dmg-run:7
  Starting Area [p290-290] -> rules-dmg-world:3, rules-dmg-run:2
  Passages [p290-290] -> rules-dmg-world:3, rules-dmg-run:2
  Doors [p291-291] -> rules-dmg-run:3, rules-dmg-world:2
  Chambers [p291-291] -> rules-dmg-run:3, rules-dmg-world:2
  Stairs [p291-291] -> rules-dmg-run:3, rules-dmg-world:2
  Connecting Areas [p292-292] -> rules-dmg-world:3, rules-dmg-run:2
  Stocking a Dungeon [p292-301] -> rules-dmg-world:12, rules-dmg-run:2
Appendix B: Monster Lists [p302-309] -> rules-dmg-run:1
Appendix C: Maps [p310-315] -> rules-dmg-run:1
Appendix D: Dungeon Master Inspiration [p316-316] -> rules-dmg-run:1
Index [p317-320] -> NONE
### Monster Manual
Contents [p4-4] -> NONE
Introduction [p5-12] -> NONE
A [p13-23] -> monsters-mm-1:10
  Aarakocra [p13-13] -> monsters-mm-1:1
  Aboleth [p14-15] -> monsters-mm-1:1
  Angels [p16-19] -> monsters-mm-1:3
  Animated Object [p20-21] -> monsters-mm-1:3
  Ankheg [p22-22] -> monsters-mm-1:1
  Azer [p23-23] -> monsters-mm-1:1
B [p24-36] -> monsters-mm-1:13
  Banshee [p24-24] -> monsters-mm-1:1
  Basilisk [p25-25] -> monsters-mm-1:1
  Behir [p26-26] -> monsters-mm-1:1
  Beholders [p27-31] -> monsters-mm-1:3
  Blights [p32-33] -> monsters-mm-1:3
  Bugbears [p34-34] -> monsters-mm-1:2
  Bulette [p35-35] -> monsters-mm-1:1
  Bullywug [p36-36] -> monsters-mm-1:1
C [p37-46] -> monsters-mm-1:10
  Cambion [p37-37] -> monsters-mm-1:1
  Carrion Crawler [p38-38] -> monsters-mm-1:1
  Centaur [p39-39] -> monsters-mm-1:1
  Chimera [p40-40] -> monsters-mm-1:1
  Chuul [p41-41] -> monsters-mm-1:1
  Cloaker [p42-42] -> monsters-mm-1:1
  Cockatrice [p43-43] -> monsters-mm-1:1
  Couatl [p44-44] -> monsters-mm-1:1
  Crawling Claw [p45-45] -> monsters-mm-1:1
  Cyclops [p46-46] -> monsters-mm-1:1
D [p47-123] -> monsters-mm-1:42, monsters-mm-2:40
  Darkmantle [p47-47] -> monsters-mm-1:1
  Death Knight [p48-48] -> monsters-mm-1:1
  Demilich [p49-50] -> monsters-mm-1:1
  Demons [p51-66] -> monsters-mm-1:14
  Devils [p67-79] -> monsters-mm-1:11
  Dinosaurs [p80-81] -> monsters-mm-1:6
  Displacer Beast [p82-82] -> monsters-mm-1:1
  Doppelganger [p83-83] -> monsters-mm-1:1
  Dracolich [p84-84] -> NONE
  Dragon, Shadow [p85-86] -> monsters-mm-1:2
  Dragons [p87-119] -> monsters-mm-2:36, monsters-mm-1:4
  Dragon Turtle [p120-120] -> monsters-mm-2:1
  Drider [p121-121] -> monsters-mm-2:1
  Dryad [p122-122] -> monsters-mm-2:1
  Duergar [p123-123] -> monsters-mm-2:1
E [p124-133] -> monsters-mm-2:11
  Elementals [p124-126] -> monsters-mm-2:4
  Elves: Drow [p127-130] -> monsters-mm-2:4
  Empyrean [p131-131] -> monsters-mm-2:1
  Ettercap [p132-132] -> monsters-mm-2:1
  Ettin [p133-133] -> monsters-mm-2:1
F [p134-139] -> monsters-mm-2:8
  Faerie Dragon [p134-134] -> monsters-mm-2:2
  Flameskull [p135-135] -> monsters-mm-2:1
  Flumph [p136-136] -> monsters-mm-2:1
  Fomorian [p137-137] -> monsters-mm-2:1
  Fungi [p138-139] -> monsters-mm-2:3
G [p140-176] -> monsters-mm-2:35, monsters-mm-3:1
  Galeb Duhr [p140-140] -> monsters-mm-2:1
  Gargoyle [p141-141] -> monsters-mm-2:1
  Genies [p142-147] -> monsters-mm-2:4
  Ghost [p148-148] -> monsters-mm-2:1
  Ghouls [p149-149] -> monsters-mm-2:2
  Giants [p150-157] -> monsters-mm-2:6
  Gibbering Mouther [p158-158] -> monsters-mm-2:1
  Gith [p159-162] -> monsters-mm-2:4
  Gnolls [p163-164] -> monsters-mm-2:3
  Gnome, Deep (Svirfneblin) [p165-165] -> monsters-mm-2:1
  Goblins [p166-167] -> monsters-mm-2:2
  Golems [p168-171] -> monsters-mm-2:4
  Gorgon [p172-172] -> monsters-mm-2:1
  Grell [p173-173] -> monsters-mm-2:1
  Grick [p174-174] -> monsters-mm-2:2
  Griffon [p175-175] -> monsters-mm-2:1
  Grimlock [p176-176] -> monsters-mm-3:1
H [p177-191] -> monsters-mm-3:14
  Hags [p177-180] -> monsters-mm-3:3
  Half-Dragon [p181-181] -> monsters-mm-3:1
  Harpy [p182-182] -> monsters-mm-3:1
  Hell Hound [p183-183] -> monsters-mm-3:1
  Helmed Horror [p184-184] -> monsters-mm-3:1
  Hippogriff [p185-185] -> monsters-mm-3:1
  Hobgoblins [p186-188] -> monsters-mm-3:3
  Homunculus [p189-189] -> monsters-mm-3:1
  Hook Horror [p190-190] -> monsters-mm-3:1
  Hydra [p191-191] -> monsters-mm-3:1
I [p192-193] -> monsters-mm-3:2
  Intellect Devourer [p192-192] -> monsters-mm-3:1
  Invisible Stalker [p193-193] -> monsters-mm-3:1
J [p194-194] -> monsters-mm-3:1
  Jackalwere [p194-194] -> monsters-mm-3:1
K [p195-201] -> monsters-mm-3:7
  Kenku [p195-195] -> monsters-mm-3:1
  Kobolds [p196-196] -> monsters-mm-3:2
  Kraken [p197-198] -> monsters-mm-3:1
  Kuo-Toa [p199-201] -> monsters-mm-3:3
L [p202-212] -> monsters-mm-3:10
  Lamia [p202-202] -> monsters-mm-3:1
  Lich [p203-204] -> monsters-mm-3:1
  Lizardfolk [p205-206] -> monsters-mm-3:3
  Lycanthropes [p207-212] -> monsters-mm-3:5
M [p213-233] -> monsters-mm-3:26
  Magmin [p213-213] -> monsters-mm-3:1
  Manticore [p214-214] -> monsters-mm-3:1
  Medusa [p215-215] -> monsters-mm-3:1
  Mephits [p216-218] -> monsters-mm-3:6
  Merfolk [p219-219] -> monsters-mm-3:1
  Merrow [p220-220] -> monsters-mm-3:1
  Mimic [p221-221] -> monsters-mm-3:1
  Mind Flayer [p222-223] -> monsters-mm-3:2
  Minotaur [p224-224] -> monsters-mm-3:1
  Modrons [p225-227] -> monsters-mm-3:5
  Mummies [p228-230] -> monsters-mm-3:2
  Myconids [p231-233] -> monsters-mm-3:4
  Nagas [p234-235] -> monsters-mm-3:3
  Nightmare [p236-236] -> monsters-mm-3:1
  Nothic [p237-237] -> monsters-mm-3:1
N [p234-237] -> monsters-mm-3:5
O [p238-250] -> monsters-mm-3:14
  Ogres [p238-239] -> monsters-mm-3:2
  Oni [p240-240] -> monsters-mm-3:1
  Oozes [p241-244] -> monsters-mm-3:5
  Orcs [p245-248] -> monsters-mm-3:4
  Otyugh [p249-249] -> monsters-mm-3:1
  Owlbear [p250-250] -> monsters-mm-3:1
P [p251-256] -> monsters-mm-3:6
  Pegasus [p251-251] -> monsters-mm-3:1
  Peryton [p252-252] -> monsters-mm-3:1
  Piercer [p253-253] -> monsters-mm-3:1
  Pixie [p254-254] -> monsters-mm-3:1
  Psudodragon [p255-255] -> monsters-mm-3:1
  Purple Worm [p256-256] -> monsters-mm-3:1
Q [p257-257] -> monsters-mm-3:2
  Quaggoth [p257-257] -> monsters-mm-3:2
R [p258-263] -> monsters-mm-3:4, monsters-mm-4:3
  Rakshasa [p258-258] -> monsters-mm-3:1
  Remorhazes [p259-259] -> monsters-mm-3:2
  Revenant [p260-260] -> monsters-mm-3:1
  Roc [p261-261] -> monsters-mm-4:1
  Roper [p262-262] -> monsters-mm-4:1
  Rust Monster [p263-263] -> monsters-mm-4:1
S [p264-286] -> monsters-mm-4:24
  Sahuagin [p264-265] -> monsters-mm-4:3
  Salamanders [p266-267] -> monsters-mm-4:2
  Satyr [p268-268] -> monsters-mm-4:1
  Scarecrow [p269-269] -> monsters-mm-4:1
  Shadow [p270-270] -> monsters-mm-4:1
  Shambling Mound [p271-271] -> monsters-mm-4:1
  Shiled Guardian [p272-272] -> monsters-mm-4:1
  Skeleton [p273-274] -> monsters-mm-4:3
  Slaadi [p275-279] -> monsters-mm-4:6
  Specter [p280-280] -> monsters-mm-4:2
  Sphinxes [p281-283] -> NONE
  Sprite [p284-284] -> monsters-mm-4:1
  Stirge [p285-285] -> monsters-mm-4:1
  Succubus/Incubus [p286-286] -> monsters-mm-4:1
T [p287-292] -> monsters-mm-4:5
  Tarrasque [p287-288] -> monsters-mm-4:1
  Thri-Kreen [p289-289] -> monsters-mm-4:1
  Treant [p290-290] -> monsters-mm-4:1
  Troglodyte [p291-291] -> monsters-mm-4:1
  Troll [p292-292] -> monsters-mm-4:1
U [p293-295] -> monsters-mm-4:1
  Umber Hulk [p293-293] -> monsters-mm-4:1
  Unicorn [p294-295] -> NONE
V [p296-299] -> monsters-mm-4:1
  Vampire [p296-299] -> monsters-mm-4:1
W [p300-304] -> monsters-mm-4:5
  Water Weird [p300-300] -> monsters-mm-4:1
  Wight [p301-301] -> monsters-mm-4:1
  Will-o'-Wisp [p302-302] -> monsters-mm-4:1
  Wraith [p303-303] -> monsters-mm-4:1
  Wyvern [p304-304] -> monsters-mm-4:1
X [p305-305] -> monsters-mm-4:1
  Xorn [p305-305] -> monsters-mm-4:1
Y [p306-315] -> monsters-mm-4:9
  Yeti [p306-307] -> monsters-mm-4:2
  Yuan-Ti [p308-311] -> monsters-mm-4:3
  Yugoloths [p312-315] -> monsters-mm-4:4
Z [p316-317] -> monsters-mm-4:3
  Zombies [p316-317] -> monsters-mm-4:3
Appendix A: Miscellaneous Creatures [p318-342] -> monsters-mm-4:86
Appendix B: Nonplayer Characters [p343-351] -> monsters-mm-4:18
Index of Stat Blocks [p352-354] -> NONE
### Xanathar
Xanathar's Guide to Everything [p1-193] -> spells-xgte:95, items-xgte-tasha-scag-eepc:48, subclasses-xgte:31, spells-tasha-eepc-scag-others:29, feats:15
  Credits [p3-3] -> NONE
  Table of Contents [p4-4] -> NONE
  lntroduction [p5-7] -> NONE
  Ch. 1: Character Options [p8-77] -> subclasses-xgte:31, feats:15
  Ch. 2: Dungeon Master 's Tools [p78-147] -> items-xgte-tasha-scag-eepc:48
  Ch. 3: Spells [p148-172] -> spells-xgte:95, spells-tasha-eepc-scag-others:29
  App. A: Shared Campaigns [p173-175] -> NONE
  App. B: Character Names [p176-193] -> NONE
Back Cover [p194-195] -> NONE
### Tasha
Tasha’s Cauldron of Everything [p1-193] -> items-xgte-tasha-scag-eepc:47, subclasses-tasha:30, spells-tasha-eepc-scag-others:21, feats:15, classes-b:1
  Credits [p3-3] -> NONE
  Contents [p4-4] -> NONE
  Using This Book [p5-7] -> NONE
  Ch. 1: Character Options [p8-83] -> subclasses-tasha:30, feats:15, classes-b:1
  Ch. 2: Group Patrons [p84-105] -> NONE
  Ch. 3: Magical Miscellany [p106-139] -> items-xgte-tasha-scag-eepc:47, spells-tasha-eepc-scag-others:21
  Ch. 4: Dungeon Master's Tools [p140-193] -> NONE
Back Cover [p194-194] -> NONE
### Volo
Volo's Guide to Monsters [p1-2] -> NONE
Credits [p3-3] -> NONE
Contents [p4-4] -> NONE
  Index of Monster Stat Blocks [p4-4] -> NONE
Preface [p5-5] -> NONE
Chapter 1: Monster Lore [p6-103] -> lore-ravnica-mtof-volo:9, items-setting-books:4
  Beholders: Bad Dreams Come True [p6-18] -> lore-ravnica-mtof-volo:1
  Giants: World Shakers [p19-33] -> lore-ravnica-mtof-volo:2
  Gnolls: The Insatiable Hunger [p34-40] -> lore-ravnica-mtof-volo:1
  Goblinoids: The Conquering Host [p41-52] -> lore-ravnica-mtof-volo:1
  Hags: Dark Sisterhood [p53-63] -> lore-ravnica-mtof-volo:1
  Kobolds: Little Dragons [p64-71] -> lore-ravnica-mtof-volo:1
  Mind Flayers: Scourge of Worlds [p72-82] -> items-setting-books:4, lore-ravnica-mtof-volo:1
  Orcs: The Godsworn [p83-92] -> lore-ravnica-mtof-volo:1
  Yuan-ti: Snake People [p93-103] -> NONE
Chapter 2: Character Races [p104-121] -> races-volo-mtof-tortle:16, spells-tasha-eepc-scag-others:1
  Aasimar [p105-106] -> races-volo-mtof-tortle:4
  Firbolg [p107-108] -> races-volo-mtof-tortle:1
  Goliath [p109-109] -> NONE
  Kenku [p110-111] -> races-volo-mtof-tortle:1
  Lizardfolk [p112-113] -> races-volo-mtof-tortle:1
  Tabaxi [p114-115] -> races-volo-mtof-tortle:1
  Triton [p116-118] -> races-volo-mtof-tortle:2, spells-tasha-eepc-scag-others:1
  Monstrous Adventurers [p119-121] -> races-volo-mtof-tortle:6
Chapter 3: Bestiary [p122-207] -> NONE
  A-F [p123-146] -> NONE
  G-L [p147-170] -> NONE
  M-R [p171-189] -> NONE
  S-Z [p190-207] -> NONE
Appendix A: Assorted Beasts [p208-209] -> NONE
  Aurochs [p208-208] -> NONE
  Cow [p208-208] -> NONE
  Dolphin [p209-209] -> NONE
  Swarm of Rot Grubs [p209-209] -> NONE
Appendix B: Nonplayer Characters [p210-222] -> NONE
  Abjurer [p210-210] -> NONE
  Apprentice Wizard [p210-210] -> NONE
  Archdruid [p211-211] -> NONE
  Archer [p211-211] -> NONE
  Bard [p212-212] -> NONE
  Blackguard [p212-212] -> NONE
  Champion [p213-213] -> NONE
  Conjurer [p213-213] -> NONE
  Diviner [p214-214] -> NONE
  Enchanter [p214-214] -> NONE
  Evoker [p215-215] -> NONE
  Illusionist [p215-215] -> NONE
  Kraken Priest [p216-216] -> NONE
  Martial Arts Adept [p217-217] -> NONE
  Master Thief [p217-217] -> NONE
  Necromancer [p218-218] -> NONE
  Swashbuckler [p218-218] -> NONE
  Transmuter [p219-219] -> NONE
  War Priest [p219-220] -> NONE
  Warlock of the Archfey [p221-221] -> NONE
  Warlock of the Fiend [p221-221] -> NONE
  Warlock of the Great Old One [p222-222] -> NONE
  Warlord [p222-222] -> NONE
Appendix C: Monster Lists [p223-226] -> NONE
  Stat Blocks by Creature Type [p223-223] -> NONE
  Stat Blocks by Challenge Rating [p223-223] -> NONE
  Creatures by Environment [p224-226] -> NONE
### Mordenkainen
Mordenkainen's Tome of Foes [p1-2] -> NONE
Credits [p3-3] -> NONE
Table of Contents [p4-4] -> NONE
Index of Monster Stat Blocks [p4-4] -> NONE
Preface [p5-5] -> NONE
Ch. 1: The Blood War [p6-35] -> lore-ravnica-mtof-volo:19, races-volo-mtof-tortle:9
  The Great Dance [p6-9] -> lore-ravnica-mtof-volo:1
  Lords of the Nine [p10-18] -> lore-ravnica-mtof-volo:10
  Diabolical Cults [p19-21] -> NONE
  Infernal Cambions [p22-22] -> races-volo-mtof-tortle:4
  Tiefling Subraces [p22-23] -> races-volo-mtof-tortle:7
  Devil Customization Tables [p24-24] -> races-volo-mtof-tortle:2
  Princes of the Abyss [p25-27] -> NONE
  Lords and Their Thralls [p28-30] -> lore-ravnica-mtof-volo:8
  Demonic Boons [p31-32] -> NONE
  Demonic Cambions [p33-33] -> NONE
  Demon Customization Tables [p34-34] -> NONE
  Fiendish Cults [p35-35] -> NONE
Ch. 2: Elves [p36-65] -> lore-ravnica-mtof-volo:5, races-volo-mtof-tortle:3
  A Race Divided [p36-36] -> lore-ravnica-mtof-volo:2
  The Elven Diaspora [p37-37] -> NONE
  Living in Reverie [p37-39] -> NONE
  The Elven Outlook [p40-42] -> NONE
  Elves and Magic [p43-43] -> lore-ravnica-mtof-volo:1
  The Seldarine [p44-49] -> NONE
  Eladrin and the Feywild [p50-50] -> NONE
  Drow [p51-58] -> lore-ravnica-mtof-volo:1
  The Raven Queen andthe Shadar-kai [p59-61] -> lore-ravnica-mtof-volo:1
  Elf Subraces [p62-63] -> races-volo-mtof-tortle:2
  Elf Tables [p64-65] -> races-volo-mtof-tortle:1
Ch. 3: Dwarves and Duergar [p66-85] -> lore-ravnica-mtof-volo:3, races-volo-mtof-tortle:1
  The Deep Roots of War [p66-67] -> lore-ravnica-mtof-volo:1
  Dwarves [p68-77] -> lore-ravnica-mtof-volo:1
  Duergar [p78-81] -> lore-ravnica-mtof-volo:1
  Duergar Characters [p82-82] -> races-volo-mtof-tortle:1
  Dwarf Tables [p82-83] -> races-volo-mtof-tortle:1
  Duergar Tables [p84-85] -> NONE
Ch . 4: Gith and Their Endless War [p86-99] -> lore-ravnica-mtof-volo:3, items-setting-books:2, races-volo-mtof-tortle:2
  Githyanki [p86-93] -> lore-ravnica-mtof-volo:2, items-setting-books:2
  Githzerai [p94-96] -> lore-ravnica-mtof-volo:1
  Gith Characters [p97-97] -> races-volo-mtof-tortle:2
  Gith Tables [p98-99] -> NONE
Ch . 5: Halflings and Gnomes [p100-115] -> lore-ravnica-mtof-volo:4, races-volo-mtof-tortle:1, feats:1
  Halflings [p100-105] -> lore-ravnica-mtof-volo:2
  Halfling Tables [p106-106] -> NONE
  Gnomes [p107-113] -> lore-ravnica-mtof-volo:2
  Deep Gnome Characters [p114-114] -> races-volo-mtof-tortle:1
  Gnome Tables [p115-115] -> feats:1
Ch. 6: Bestiary [p116-253] -> monsters-mtof:137, items-setting-books:2
Appendix: Monster Lists [p254-257] -> NONE
  Stat Blocks by Creature Type [p254-254] -> NONE
  Stat Blocks by Challenge Rating [p255-255] -> NONE
  Creatures by Environment [p256-257] -> NONE
Back Cover [p258-258] -> NONE
### Sword Coast
Sword Coast Adventurer's Guide [p1-3] -> NONE
Table of Contents [p4-4] -> NONE
Preface [p5-7] -> NONE
Welcome to the Realms [p8-43] -> lore-scag:127
  The Sword Coast and the North [p8-9] -> lore-scag:8
  Toril and Its Lands [p10-14] -> lore-scag:29
  Time in the Realms [p15-15] -> lore-scag:7
  A Brief History [p16-18] -> lore-scag:14
  Magic in the Realms [p19-19] -> lore-scag:4
  Religion in the Realms [p20-23] -> lore-scag:13
  The Gods of Faerûn [p24-43] -> lore-scag:52
The Sword Coast and the North [p44-103] -> lore-scag:71
  The Lord's Alliance [p44-58] -> lore-scag:16
  Dwarfholds of the North [p59-66] -> lore-scag:8
  Island Kingdoms [p67-73] -> lore-scag:7
  Independent Realms [p74-99] -> lore-scag:34
  The Underdark [p100-103] -> lore-scag:6
Races of the Realms [p104-121] -> races-phb-eepc-scag:19, feats:1
  Dwarves [p104-105] -> races-phb-eepc-scag:3
  Elves [p106-108] -> races-phb-eepc-scag:4
  Halflings [p109-110] -> races-phb-eepc-scag:3
  Humans [p111-112] -> races-phb-eepc-scag:2
  Dragonborn [p113-114] -> races-phb-eepc-scag:1
  Gnomes [p115-116] -> races-phb-eepc-scag:3, feats:1
  Half-Elves [p117-117] -> races-phb-eepc-scag:1
  Half-Orcs [p118-118] -> races-phb-eepc-scag:1
  Tieflings [p119-121] -> races-phb-eepc-scag:1
Classes [p122-145] -> items-xgte-tasha-scag-eepc:13, subclasses-setting-books:11, lore-scag:4, spells-tasha-eepc-scag-others:4
  Barbarians [p122-122] -> items-xgte-tasha-scag-eepc:1, subclasses-setting-books:1
  Bards [p123-125] -> items-xgte-tasha-scag-eepc:12, lore-scag:3
  Clerics [p126-126] -> subclasses-setting-books:1
  Druids [p127-127] -> NONE
  Fighters [p128-129] -> lore-scag:1, subclasses-setting-books:1
  Monks [p130-131] -> subclasses-setting-books:1
  Paladins [p132-133] -> subclasses-setting-books:2
  Rangers [p134-134] -> NONE
  Rogues [p135-136] -> subclasses-setting-books:1
  Sorcerers [p137-138] -> subclasses-setting-books:2
  Warlocks [p139-140] -> subclasses-setting-books:1
  Wizards [p141-142] -> subclasses-setting-books:1
  Cantrips for Sorcerers, Warlocks, and Wizards [p143-145] -> spells-tasha-eepc-scag-others:4
Backgrounds [p146-155] -> backgrounds:13, lore-scag:5
  City Watch [p146-146] -> backgrounds:3
  Clan Crafter [p146-146] -> backgrounds:3
  Cloistered Scholar [p147-147] -> backgrounds:2
  Courtier [p147-147] -> backgrounds:2
  Faction Agent [p148-148] -> lore-scag:5, backgrounds:1
  Far Traveler [p149-150] -> backgrounds:1
  Inheritor [p151-151] -> backgrounds:1
  Knight of the Order [p152-152] -> backgrounds:1
  Mercenary Veteran [p153-153] -> backgrounds:1
  Urban Bounty Hunter [p154-154] -> backgrounds:2
  Uthgardt Tribe Member [p154-154] -> backgrounds:2
  Waterdhavian Noble [p155-155] -> backgrounds:1
Apendix: Class Options in Other Worlds [p156-158] -> NONE
  Dragonlance [p156-156] -> NONE
  Eberron [p156-156] -> NONE
  Greyhawk [p157-157] -> NONE
  Homemade Worlds [p158-158] -> NONE
Index [p159-161] -> lore-scag:2
### Ravnica
Front Cover [p1-257] -> lore-ravnica-mtof-volo:35, backgrounds:10, rules-setting-books:7, subclasses-setting-books:2, spells-tasha-eepc-scag-others:1
  Guildmaster's Guide to Ravnica [p2-2] -> NONE
  Credits [p3-3] -> NONE
  Table of Contents [p4-4] -> NONE
  Index of Stat Blocks [p5-6] -> lore-ravnica-mtof-volo:1
  Welcome to Ravnica [p7-11] -> lore-ravnica-mtof-volo:4
  Chapter 1: Character Creation [p12-29] -> subclasses-setting-books:2
  Chapter 2: Guilds of Ravnica [p30-99] -> lore-ravnica-mtof-volo:21, backgrounds:10, rules-setting-books:7, spells-tasha-eepc-scag-others:1
  Chapter 3: The Tenth District [p100-123] -> lore-ravnica-mtof-volo:8
  Chapter 4: Creating Adventures [p124-173] -> lore-ravnica-mtof-volo:1
  Chapter 5: Treasures [p174-183] -> NONE
  Chapter 6: Friends and Foes [p184-257] -> NONE
Back Cover [p258-258] -> NONE
### Tortle
Introduction [p2-2] -> lore-ravnica-mtof-volo:1
Tortle [p3-4] -> lore-ravnica-mtof-volo:2, races-volo-mtof-tortle:1
Exploring the Island [p5-20] -> rules-setting-books:1, lore-ravnica-mtof-volo:1
  Snout of Omgar [p7-7] -> NONE
  Island Locations [p8-8] -> lore-ravnica-mtof-volo:1
  Ahoyhoy [p9-11] -> NONE
  Dangwaru [p12-20] -> NONE
New Monsters [p21-22] -> NONE
  Decapus [p21-21] -> NONE
  Geonid [p22-22] -> NONE
  Topi [p22-22] -> NONE
  Tortle [p23-23] -> NONE
  Tortle Druid [p23-23] -> NONE
Credits [p23-23] -> NONE
Handout A: Eeyal [p24-24] -> NONE
Handout B: Kwilgok [p24-24] -> NONE
Handout C: Mudgraw [p25-25] -> NONE
Handout D: Holy Symbol of Umberlee [p25-25] -> NONE
Snout of Omgar Map [p26-26] -> NONE
Ahoyhoy Map [p27-27] -> NONE
Dangwaru Map [p28-28] -> NONE
### Lost Mine
Introduction [p2-2] -> NONE
Running the Adventure [p2-2] -> NONE
Background [p3-3] -> NONE
Overview [p3-3] -> NONE
Adventure Hook [p4-4] -> NONE
The Forgotten Realms [p4-5] -> NONE
Part 1: Goblin Arrows [p6-6] -> campaigns-lmop-wsc:1
Goblin Ambush [p6-6] -> campaigns-lmop-wsc:1
Cragmaw Hideout [p7-13] -> NONE
Part 2: Phandalin [p14-14] -> campaigns-lmop-wsc:1
Encounters in Phandalin [p14-14] -> campaigns-lmop-wsc:1
Important NPCs [p15-15] -> NONE
Town Description [p15-18] -> NONE
Redbrand Ruffians [p19-19] -> NONE
Redbrand Hideout [p20-26] -> NONE
Part 3: The Spider's Web [p27-27] -> campaigns-lmop-wsc:1
Triboar Trail [p27-27] -> campaigns-lmop-wsc:1
Conyberry and Agatha's Lair [p28-28] -> NONE
Old Owl Well [p29-29] -> NONE
Ruins of Thundertree [p30-34] -> NONE
Wyvern Tor [p35-35] -> NONE
Cragmaw Castle [p35-41] -> NONE
Part 4: Wave Echo Cave [p42-42] -> campaigns-lmop-wsc:1
Character Level [p42-42] -> campaigns-lmop-wsc:1
Experience Point Awards [p42-42] -> campaigns-lmop-wsc:1
Wandering Monsters [p42-42] -> campaigns-lmop-wsc:1
General Features [p42-42] -> campaigns-lmop-wsc:1
Keyed Encounters [p42-50] -> items-adventure-books:2, campaigns-lmop-wsc:1
Conclusion [p51-51] -> NONE
Appendix A: Magic Items [p52-52] -> items-adventure-books:5
Using a Magic Item [p52-52] -> items-adventure-books:5
Item Descriptions [p52-53] -> items-adventure-books:13
Appendix B: Monsters [p54-54] -> NONE
Statistics [p54-55] -> NONE
Monster Descriptions [p56-63] -> NONE
Rules Index [p64-64] -> NONE
### Tomb of
Tomb of Annihilation [p1-259] -> campaigns-toa:14, items-adventure-books:8, backgrounds:3
  Credits [p3-3] -> NONE
  Foreword [p3-3] -> NONE
  Contents [p4-4] -> NONE
  Dramatis Personae [p5-5] -> campaigns-toa:1
  Introduction [p6-15] -> NONE
  Ch. 1: Port Nyanzaru [p16-37] -> campaigns-toa:1
  Ch. 2: The Land of Chult [p38-91] -> campaigns-toa:1
  Ch. 3: Dwellers of the Forbidden City [p92-111] -> campaigns-toa:1
  Ch. 4: Fane of the Night Serpent [p112-125] -> campaigns-toa:1
  Ch 5: Tomb of the Nine Gods [p126-191] -> campaigns-toa:7, items-adventure-books:1
  App. A: Character Backgrounds [p192-193] -> backgrounds:3
  App. B: Random Encounters [p194-205] -> campaigns-toa:1
  App. C: Discoveries [p206-209] -> items-adventure-books:7, campaigns-toa:1
  App. D: Monsters and NPCs [p210-243] -> NONE
  App. E: Player Handouts [p244-256] -> NONE
  App. F: Trickster Gods of Omu [p257-257] -> NONE
  Foldout Map A [p258-258] -> NONE
  Foldout Map B [p259-259] -> NONE
Back Cover [p260-260] -> NONE
### Hoard
Table of Contents [p4-5] -> NONE
Introduction [p6-6] -> NONE
Map: The Sword Coast [p5-5] -> NONE
Background [p6-6] -> NONE
Overview [p6-6] -> NONE
Episode 1: Greenest in Flames [p7-13] -> campaigns-tyranny:1
  Character Hooks [p7-7] -> campaigns-tyranny:1
  The Approach [p7-7] -> campaigns-tyranny:1
  General Features [p8-8] -> NONE
  Wandering Encounters [p8-8] -> NONE
  Missions [p9-10] -> NONE
  Map: Greenest [p11-13] -> NONE
Episode 2: Raiders' Camp [p14-20] -> campaigns-tyranny:1
  Tracking the Raiders [p15-16] -> NONE
  The Camp [p17-17] -> NONE
  Map: Raider Camp [p17-19] -> NONE
  Rewards [p20-20] -> NONE
Episode 3: Dragon Hatchery [p21-28] -> campaigns-tyranny:1
  Map: Dragon Hatchery [p24-27] -> NONE
  Rewards [p28-28] -> NONE
Episode 4: On the Road [p29-39] -> campaigns-tyranny:1
  Elturel [p29-30] -> campaigns-tyranny:1
  Baldur's Gate [p31-31] -> NONE
  Fellow Travelers [p32-33] -> NONE
  Life on the Road [p34-34] -> NONE
  Random Road Events [p34-37] -> NONE
  Planned Road Events [p38-39] -> NONE
Episode 5: Construction Ahead [p40-43] -> campaigns-tyranny:1
  Waterdeep [p40-40] -> campaigns-tyranny:1
  Northbound, Again [p41-41] -> NONE
  Carnath Roadhouse [p41-41] -> NONE
  Map: Carnath Roadhouse [p42-42] -> NONE
  Tracking the Load [p43-43] -> NONE
  Grudge Match [p43-43] -> NONE
Episode 6: Castle Naerytar [p44-62] -> campaigns-tyranny:1
  Traveling to the Castle [p44-45] -> campaigns-tyranny:1
  Castle Naerytar [p46-48] -> NONE
  Squaring Off Against the Cult of the Dragon [p49-49] -> NONE
  Approaching Castle Naerytar [p50-50] -> NONE
  Outside Castle Naerytar [p50-50] -> NONE
  Inside Castle Naerytar [p51-51] -> NONE
  Ground Floor [p51-51] -> NONE
  Map: Castle Naerytar Ground Floor [p52-54] -> NONE
  Second Floor [p55-55] -> NONE
  Map: Castle Naerytar Level 2 [p56-57] -> NONE
  Third Floor [p58-58] -> NONE
  Map: Castle Naerytar Level 3 [p59-59] -> NONE
  Beneath the Castle [p60-60] -> NONE
  Map: Castle Naerytar Dungeon [p61-61] -> NONE
  Rewards [p62-62] -> NONE
Episode 7: Hunting Lodge [p63-72] -> campaigns-tyranny:1
  General Features [p63-63] -> campaigns-tyranny:1
  Important Nonplayer Characters [p64-64] -> NONE
  Through the Gate [p64-64] -> NONE
  Outside the Lodge [p64-65] -> NONE
  Lodge Ground Floor [p66-66] -> NONE
  Map: Hunting Lodge Ground Floor [p67-68] -> NONE
  Lodge Upper Floor [p69-70] -> NONE
  Map: Hunting Lodge Upper Floor [p71-71] -> NONE
  Traveling to Parnast [p72-72] -> NONE
Episode 8: Castle in the Clouds [p73-87] -> campaigns-tyranny:1
  Map: Parnast [p74-75] -> NONE
  Skyreach Castle [p76-76] -> NONE
  Map: Skyreach Castle [p77-86] -> NONE
  Concluding the Adventure [p87-87] -> NONE
Appendix A: Backgrounds [p88-88] -> NONE
Appendix B: Monsters [p89-94] -> NONE
Appendix C: Magic Items [p95-97] -> items-adventure-books:4
### Rise of
The Rise of Tiamat [p1-2] -> NONE
Credits [p3-3] -> NONE
Table of Contents [p4-4] -> NONE
Tyanny of Dragons [p5-18] -> NONE
  Introduction [p5-5] -> NONE
  Background [p5-5] -> NONE
  Overview [p6-6] -> NONE
  Outline of Episodes [p6-6] -> NONE
  Adventure Hooks [p7-7] -> NONE
  Additional Encounters [p7-7] -> NONE
  Running the Adventure [p8-8] -> NONE
  Villains [p9-11] -> NONE
  Allies [p12-18] -> NONE
Episode 1: Council of Waterdeep [p19-24] -> campaigns-tyranny:1
  Starting the Adventure [p19-19] -> campaigns-tyranny:1
  Back in Waterdeep [p20-20] -> NONE
  Gathering Allies [p20-20] -> NONE
  Sessions of the Council [p20-23] -> NONE
  Scoring the Sessions [p24-24] -> NONE
Episode 2: The Sea of Moving Ice [p25-38] -> campaigns-tyranny:1
  The Sea of Moving Ice [p26-27] -> NONE
  Oyaviggaton [p28-29] -> NONE
  Ice Caves [p30-31] -> NONE
  Map: Arauthator's Lair [p32-36] -> NONE
  Arauthator's Lair [p37-37] -> NONE
  Developments [p38-38] -> NONE
  Leaving Oyaviggaton [p38-38] -> NONE
  Arauthator's Treasure [p38-38] -> NONE
  Conclusion [p38-38] -> NONE
Episodes 3 and 4: Death to the Wyrmspeakers [p39-54] -> campaigns-tyranny:2
  Varram the White [p39-40] -> campaigns-tyranny:1
  Tomb of Diderius [p41-41] -> NONE
  Map: Tomb of Diderius [p41-46] -> NONE
  Ss'tck'al [p47-47] -> NONE
  Conclusion [p48-48] -> NONE
  Neronvain [p49-49] -> campaigns-tyranny:1
  The Misty Forest [p49-50] -> campaigns-tyranny:1
  Neronvain's Stronghold [p51-51] -> NONE
  Map: Neronvain's Stronghold [p52-53] -> NONE
  Conclusion [p54-54] -> NONE
Episode 5: The Cult Strikes Back [p55-58] -> campaigns-tyranny:1
  First Attack [p55-55] -> campaigns-tyranny:1
  Second Attack [p56-56] -> NONE
  Third Attack [p57-57] -> NONE
  Sequence of Events [p58-58] -> NONE
Episode 6: Metallic Dragons, Arise [p59-62] -> campaigns-tyranny:1
  Unlikely Ambassadors [p59-59] -> campaigns-tyranny:1
  Council of Dragons [p60-61] -> NONE
  Conclusion [p62-62] -> NONE
Episode 7: Xonthal's Tower [p63-75] -> campaigns-tyranny:1
  The Maze [p64-65] -> NONE
  Map: Xonthal's Tower [p66-69] -> NONE
  The Tower [p70-71] -> NONE
  Dungeon [p72-74] -> NONE
  Exiting Xonthal's Tower [p75-75] -> NONE
  Conclusion [p75-75] -> NONE
Episode 8: Mission to Thay [p76-78] -> campaigns-tyranny:1
  The Enemy of My Enemy [p76-77] -> campaigns-tyranny:1
  Conclusion [p78-78] -> NONE
Episode 9: Tiamat's Return [p79-89] -> campaigns-tyranny:1
  The Well of Dragons [p80-80] -> NONE
  Map: The Well of Dragons [p81-84] -> NONE
  Map: Tiamat's Temple [p85-85] -> NONE
  Tiamat's Temple [p86-86] -> NONE
  Enemies and Allies [p87-88] -> NONE
  Victory or Defeat [p89-89] -> NONE
Appendix A: Monsters [p90-93] -> NONE
Appendix B: Magic Items [p94-94] -> items-adventure-books:2
Appendix C: Council Scorecard [p95-98] -> items-adventure-books:1
### Dragon Heist
Front Cover [p1-227] -> items-adventure-books:17
  Waterdeep: Dragon Heist [p2-2] -> NONE
  Credits [p3-3] -> NONE
  Forward [p3-3] -> NONE
  Contents [p4-4] -> NONE
  Pronunciation Guide [p5-5] -> NONE
  Introduction [p6-21] -> NONE
  Ch . 1: A Friend In Need [p22-31] -> NONE
  Ch. 2: Trollskull Alley [p32-43] -> NONE
  Ch. 3: Fireball [p44-57] -> items-adventure-books:4
  Ch. 4: Dragon Season [p58-99] -> NONE
  Ch. 5: Spring Madness [p100-115] -> items-adventure-books:1
  Ch. 6: Hell of a Summer [p116-131] -> NONE
  Ch. 7: Maestro's Fall [p132-147] -> NONE
  Ch. 8: Winter Wizardry [p148-163] -> NONE
  Ch. 9: Volo's Waterdeep Enchiridion [p164-189] -> NONE
  App. A: Magic Items [p190-193] -> items-adventure-books:12
  App. 8: Monsters and NPCs [p194-221] -> NONE
  App. C: Handouts [p222-225] -> NONE
  DM's Map [p226-226] -> NONE
  Player's Map [p227-227] -> NONE
Back Cover [p228-228] -> NONE
