# part 1: pp.78-88 (ch2 opening rules, tools, spellcasting extras, grid areas)
D = {}
def E(id, title, page, text, tags=(), tables=()):
    D[id] = {"title": title, "page": page, "text": text, "tags": list(tags), "tables": list(tables)}
def DC(name, rows):
    return {"name": name, "columns": ["Activity", "DC"], "rows": [[a, d] for a, d in rows]}

E("dungeon-masters-tools", "Dungeon Master's Tools", 78,
  "Chapter intro: optional rules and refined tools for running adventures. Covers optional rules for falling, sleep, rest, tools and skills, plus encounter building, random encounters, traps, magic items and downtime. Ignore what does not help the table.",
  ["dm-tools"])
E("simultaneous-effects", "Simultaneous Effects", 78,
  "When two or more effects happen at the same time on one creature's turn, the player or DM controlling that creature chooses the order in which they resolve.",
  ["combat", "shared"])
E("falling", "Falling", 78,
  "Standard falling rule: 1d6 bludgeoning damage per 10 feet fallen, maximum 20d6, and the faller lands prone unless damage is avoided. The two optional rules below expand on it.",
  ["falling"])
E("rate-of-falling", "Rate of Falling", 78,
  "Optional: a creature falling from great height descends up to 500 feet immediately, then up to 500 feet at the end of each later turn while still falling, until it hits the ground or the fall is halted.",
  ["falling", "optional"])
E("flying-creatures-and-falling", "Flying Creatures and Falling", 78,
  "A flier falls if knocked prone, reduced to 0 feet of speed, or otherwise unable to move, unless it can hover or magic holds it aloft. Optional: subtract its current flying speed from the fall distance before damage. Under the rate rule, a prone flier still falling on a later turn may halt the fall by spending half its flying speed.",
  ["falling", "optional"])
E("sleep", "Sleep", 78,
  "A naturally sleeping creature is unconscious. The following rules expand on waking, noise and sleeping in armor.",
  ["sleep"])
E("waking-someone", "Waking Someone", 78,
  "A naturally sleeping creature wakes if it takes damage or another creature uses an action to shake or slap it. Sudden loud noise also wakes it. Whispers do not wake a sleeper unless its passive Wisdom (Perception) is 20+ and the whispers are within 10 feet. Normal speech wakes a sleeper in an otherwise silent area if its passive Wisdom (Perception) is 15+.",
  ["sleep", "shared"])
E("sleeping-in-armor", "Sleeping in Armor", 78,
  "Sleeping in light armor has no effect. Sleeping in medium or heavy armor means a long rest regains only one quarter of spent Hit Dice (minimum one die), and that rest does not reduce exhaustion.",
  ["sleep", "shared"])
E("going-without-a-long-rest", "Going Without a Long Rest", 79,
  "Optional sleep deprivation: each 24-hour period ending without a long rest requires a DC 10 Constitution saving throw or one level of exhaustion. After the first 24 hours the DC rises by 5 for each further consecutive period. A long rest resets the DC to 10.",
  ["rest", "exhaustion", "optional"])
E("adamantine-weapons", "Adamantine Weapons", 79,
  "Melee weapons and ammunition made of or coated with adamantine score a critical hit whenever they hit an object. The adamantine version costs 500 gp more than the normal item.",
  ["item-rule"])
E("tying-knots", "Tying Knots", 79,
  "Optional: when a creature ties a knot it makes an Intelligence (Sleight of Hand) check, and that total becomes the DC to untie it with Intelligence (Sleight of Hand) or to slip out of it with Dexterity (Acrobatics).",
  ["ability-check", "optional"])
E("tool-proficiencies", "Tool Proficiencies", 79,
  "Overview of ways tool proficiencies can be used in play, since tools often overlap with skills. The following subsections offer ways to make tool proficiencies more useful.",
  ["tools"])
E("tools-and-skills-together", "Tools and Skills Together", 79,
  "Two ways to make tool proficiency attractive: a character proficient in both a tool and a relevant skill may make the check with advantage, and may get an added benefit such as more detailed information or an automatic success on a related check.",
  ["tools"])
E("tool-descriptions", "Tool Descriptions", 79,
  "Each tool description lists its components, the skills it can add advantage to (only for owners with proficiency), added benefits, special uses, and a sample DC table of activities. Use these as DM guidance for tool checks.",
  ["tools"])

TOOLS = [
 ("alchemists-supplies", "Alchemist's Supplies", 80,
  "Two beakers, a frame, stirring rod, mortar and pestle, and common reagents. Helps with Arcana and Investigation for potions and substances. Over a long rest, make one dose of acid, alchemist's fire, antitoxin, oil, perfume or soap; subtract half its value from raw materials carried (raw materials weigh 1 lb per 50 gp).",
  [("Create a puff of thick smoke", "10"), ("Identify a poison", "10"), ("Identify a substance", "15"), ("Start a fire", "15"), ("Neutralize acid", "20")]),
 ("brewers-supplies", "Brewer's Supplies", 80,
  "Glass jug, hops, siphon and tubing. Adds insight to History checks about alcohol, Medicine for alcohol poisoning or numbing pain, and Persuasion for plying someone with drink. Over a long rest purify up to 6 gallons of water, or 1 gallon over a short rest.",
  [("Detect poison or impurities in a drink", "10"), ("Identify alcohol", "15"), ("Ignore effects of alcohol", "20")]),
 ("calligraphers-supplies", "Calligrapher's Supplies", 80,
  "Ink, parchment and quills. Adds insight to Arcana when identifying a magic script's writer, History for ancient texts, and treasure-map checks to date a map or find hidden messages.",
  [("Identify writer of nonmagical script", "10"), ("Determine writer's state of mind", "15"), ("Spot forged text", "15"), ("Forge a signature", "20")]),
 ("carpenters-tools", "Carpenter's Tools", 81,
  "Saw, hammer, nails, hatchet, square, ruler, adze, plane and chisel. Adds insight to History and Investigation for wooden structures, Perception for trap doors, and Stealth on creaking floors. With 1 minute of work, fortify a door or window to raise its open DC by 5. Over a long rest, build a lean-to that collapses 1d3 days later.",
  [("Build a simple wooden structure", "10"), ("Design a complex wooden structure", "15"), ("Find a weak point in a wooden wall", "15"), ("Pry apart a door", "20")]),
 ("cartographers-tools", "Cartographer's Tools", 81,
  "Quill, ink, parchment, compasses, calipers and ruler. Adds insight to Arcana, History, Nature, Religion and Survival through map knowledge. While traveling you can draw a map as you go.",
  [("Determine a map's age and origin", "10"), ("Estimate direction and distance to a landmark", "15"), ("Discern that a map is fake", "15"), ("Fill in a missing part of a map", "20")]),
 ("cobblers-tools", "Cobbler's Tools", 81,
  "Hammer, awl, knife, shoe stand, cutter, spare leather and thread. Adds insight to Arcana, History and Investigation for footwear. Over a long rest, maintain shoes so up to six wearers travel 10 hours a day without exhaustion saves for 24 hours. With 8 hours of work, add a hidden compartment (3 in long, 1 in wide and deep) to a shoe.",
  [("Determine a shoe's age and origin", "10"), ("Find a hidden compartment in a boot heel", "15")]),
 ("cooks-utensils", "Cook's Utensils", 81,
  "Metal pot, knives, forks, stirring spoon and ladle. Adds insight to History, Medicine and Survival. As part of a short rest, you and up to five creatures regain 1 extra hit point per Hit Die spent, given utensils and sufficient food.",
  [("Create a typical meal", "10"), ("Duplicate a meal", "10"), ("Spot poison or impurities in food", "15"), ("Create a gourmet meal", "15")]),
 ("disguise-kit", "Disguise Kit", 82,
  "Cosmetics, hair dye, small props and clothing. Adds insight to Deception, Intimidation, Performance and Persuasion (authority disguises). Over a long rest create a disguise weighing 1 lb; it takes 1 minute to don. Moderate changes take 10 minutes to craft and extensive changes 30 minutes. Carry only one disguise without drawing attention unless hidden.",
  [("Cover injuries or distinguishing marks", "10"), ("Spot a disguise being used by someone else", "15"), ("Copy a humanoid's appearance", "20")]),
 ("forgery-kit", "Forgery Kit", 82,
  "Inks, parchments, quills, seals, sealing wax, gold and silver leaf, and sculpting tools. Adds insight to Arcana, Deception, History and Investigation. Over a short rest forge a document up to one page; over a long rest up to four pages. The forger's Intelligence check sets the DC for others to spot the fake.",
  [("Mimic handwriting", "15"), ("Duplicate a wax seal", "20")]),
 ("gaming-set", "Gaming Set", 82,
  "A complete set for one game or game type. Adds insight to History and Insight. Sleight of Hand can cheat at the game or distract a pickpocket target.",
  [("Catch a player cheating", "15"), ("Gain insight into an opponent's personality", "15")]),
 ("glassblowers-tools", "Glassblower's Tools", 83,
  "Blowpipe, small marver, blocks and tweezers, plus a heat source. Adds insight to Arcana and History for glass objects and Investigation for broken glass. With 1 minute of study identify a glass object's weak points; damage dealt by striking a weak spot is doubled.",
  [("Identify source of glass", "10"), ("Determine what a glass object once held", "20")]),
 ("herbalism-kit", "Herbalism Kit", 83,
  "Pouches, clippers, gloves, mortar and pestle, and glass jars. Adds insight to Arcana, Investigation, Medicine, Nature and Survival. Identify most plants with a quick inspection.",
  [("Find plants", "15"), ("Identify poison", "20")]),
 ("jewelers-tools", "Jeweler's Tools", 83,
  "Small saw and hammer, files, pliers and tweezers. Adds insight to Arcana for gems and Investigation for jeweled objects. Identify gems and their value at a glance.",
  [("Modify a gem's appearance", "15"), ("Determine a gem's history", "20")]),
 ("vehicles-land-and-water", "Vehicles (Land and Water)", 83,
  "Proficiency covers land vehicles such as chariots, wagons and carts, or water vehicles that navigate waterways, including repair and maintenance. Water proficiency adds sailor knowledge such as tying knots and reading weather. Adds insight to Arcana, Investigation and Perception. When piloting, apply your proficiency bonus to the vehicle's AC and saving throws.",
  [("Navigate rough terrain or waters", "10"), ("Assess a vehicle's condition", "15"), ("Take a tight corner at high speed", "20")]),
 ("leatherworkers-tools", "Leatherworker's Tools", 83,
  "Knife, small mallet, edger, hole punch, thread and leather scraps. Adds insight to Arcana when inspecting leather magic items and to Investigation for leather items. Identify the source and treatment technique of a hide or leather item.",
  [("Modify a leather item's appearance", "10"), ("Determine a leather item's history", "20")]),
 ("masons-tools", "Mason's Tools", 84,
  "Trowel, hammer, chisel, brushes and square. Adds insight to History for stone buildings, Investigation for stone structures and Perception for hidden doors in stone walls. Double damage to brick or stone structures from your weapon attacks.",
  [("Chisel a small hole in a stone wall", "10"), ("Find a weak point in a stone wall", "15")]),
 ("musical-instruments", "Musical Instruments", 84,
  "Proficiency with one instrument, its technique and common songs. Adds insight to History and Performance. Over a long rest compose a new tune and lyrics.",
  [("Identify a tune", "10"), ("Improvise a tune", "20")]),
 ("navigators-tools", "Navigator's Tools", 84,
  "Sextant, compass, calipers, ruler, parchment, ink and quill. Adds insight to Survival, avoiding being lost and finding likely roads and settlements. By careful measurement determine your position on a nautical chart and the time of day.",
  [("Plot a course", "10"), ("Discover your position on a nautical chart", "15")]),
 ("painters-supplies", "Painter's Supplies", 84,
  "Easel, canvas, paints, brushes, charcoal and palette. Adds insight to Arcana, History and Religion when examining art, and to Investigation and Perception for paintings. Over a short or long rest produce a simple work of art.",
  [("Paint an accurate portrait", "10"), ("Create a painting with a hidden message", "20")]),
 ("poisoners-kit", "Poisoner's Kit", 84,
  "Glass vials, mortar and pestle, chemicals and a stirring rod. Lets you apply and create poisons and adds insight to History, Investigation, Medicine, Nature and Survival. Handle and apply poison without exposing yourself to it.",
  [("Spot a poisoned object", "10"), ("Determine the effects of a poison", "20")]),
 ("potters-tools", "Potter's Tools", 85,
  "Needles, ribs, scrapers, a knife and calipers. Adds insight to History, Investigation and Perception for ceramics. By examining shards you can reconstruct an object's intact form and likely purpose.",
  [("Determine what a vessel once held", "10"), ("Create a serviceable pot", "15"), ("Find a weak point in a ceramic object", "20")]),
 ("smiths-tools", "Smith's Tools", 85,
  "Hammers, tongs, charcoal, rags and a whetstone. Adds insight to Arcana, History and Investigation for metal objects. With tools and an open flame, repair 10 hit points to a damaged metal object per hour of work.",
  [("Sharpen a dull blade", "10"), ("Repair a suit of armor", "15"), ("Sunder a nonmagical metal object", "15")]),
 ("thieves-tools", "Thieves' Tools", 85,
  "Small file, lock picks, mirror on a handle, narrow scissors and pliers. Adds insight to History of trapped places and to Investigation and Perception for traps. As part of a short rest set a trap from items at hand; its DC is your check total and it deals damage appropriate to materials or half the check total.",
  [("Pick a lock", "Varies"), ("Disable a trap", "Varies")]),
 ("tinkers-tools", "Tinker's Tools", 85,
  "Hand tools, thread, needles, whetstone, scraps of cloth and leather, and glue. Adds insight to History, Investigation and Medicine-like repair checks on mundane objects. Restore 10 hit points per hour of work to a damaged object, given raw materials.",
  [("Temporarily repair a disabled device", "10"), ("Repair an item in half the time", "15"), ("Improvise a temporary item using scraps", "20")]),
 ("weavers-tools", "Weaver's Tools", 86,
  "Thread, needles and scraps of cloth. Adds insight to Arcana and History for cloth objects and Investigation for woven items. Over a short rest repair one damaged cloth object; over a long rest craft an outfit given enough cloth and thread.",
  [("Repurpose cloth", "10"), ("Mend a hole in a piece of cloth", "10"), ("Tailor an outfit", "15")]),
 ("woodcarvers-tools", "Woodcarver's Tools", 86,
  "Knife, gouge and small saw. Adds insight to Arcana and History for wooden objects and Nature for trees. Over a short rest repair one damaged wooden object; over a short rest craft up to five arrows, or up to twenty over a long rest, given enough wood.",
  [("Craft a small wooden figurine", "10"), ("Carve an intricate pattern in wood", "15")]),
]
for id, title, page, text, rows in TOOLS:
    E(id, title, page, text, ["tools", "sample-dc"], [DC("Sample DCs", rows)])
