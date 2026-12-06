"""Extractor for unit `subclasses-tasha` (category `subclasses`).

Covers every subclass printed in Tasha's Cauldron of Everything (30 total).
Free-text prose is authored in summaries/subclasses-tasha.json (own words); this parser holds
only mechanical facts verified against raw/ text and calls write_unit(...).
Re-running reproduces data/subclasses/subclasses-tasha.json.

Verification performed before writing:
- expected is built from the book's own Table of Contents (PDF page 4),
  independent of the entry parser.
- every canonical feature name is probed in the raw text of its page range.
- every granted spell is probed in the raw text of its page range.
- every "Nth-level <subclass> feature" heading discovered in the scan ranges
  must match a canonical feature (catches parser misses).
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import pages, page_blocks_reading_order, write_unit, load_summaries

BOOK = "tasha-s-cauldron-of-everything"
UNIT = "subclasses-tasha"

# (name, className, source PDF page, scan range, keyword for level-lines,
#  features, spells). features: [(level, name)]; spells: {class level: [spells]}
SUBS = [
    ("Alchemist", "Artificer", 15, (15, 16), "alchemist",
     [(3, "Tool Proficiency"), (3, "Alchemist Spells"), (3, "Experimental Elixir"),
      (5, "Alchemical Savant"), (9, "Restorative Reagents"), (15, "Chemical Mastery")],
     {3: ["healing word", "ray of sickness"], 5: ["flaming sphere", "melf's acid arrow"],
      9: ["gaseous form", "mass healing word"], 13: ["blight", "death ward"],
      17: ["cloudkill", "raise dead"]}),
    ("Armorer", "Artificer", 16, (16, 18), "armorer",
     [(3, "Tools of the Trade"), (3, "Armorer Spells"), (3, "Arcane Armor"),
      (3, "Armor Model"), (5, "Extra Attack"), (9, "Armor Modifications"),
      (15, "Perfected Armor")],
     {3: ["magic missile", "thunderwave"], 5: ["mirror image", "shatter"],
      9: ["hypnotic pattern", "lightning bolt"], 13: ["fire shield", "greater invisibility"],
      17: ["passwall", "wall of force"]}),
    ("Artillerist", "Artificer", 18, (18, 19), "artillerist",
     [(3, "Tool Proficiency"), (3, "Artillerist Spells"), (3, "Eldritch Cannon"),
      (5, "Arcane Firearm"), (9, "Explosive Cannon"), (15, "Fortified Position")],
     {3: ["shield", "thunderwave"], 5: ["scorching ray", "shatter"],
      9: ["fireball", "wind wall"], 13: ["ice storm", "wall of fire"],
      17: ["cone of cold", "wall of force"]}),
    ("Battle Smith", "Artificer", 19, (20, 21), "battle smith",
     [(3, "Tool Proficiency"), (3, "Battle Smith Spells"), (3, "Battle Ready"),
      (3, "Steel Defender"), (5, "Extra Attack"), (9, "Arcane Jolt"),
      (15, "Improved Defender")],
     {3: ["heroism", "shield"], 5: ["branding smite", "warding bond"],
      9: ["aura of vitality", "conjure barrage"], 13: ["aura of purity", "fire shield"],
      17: ["banishing smite", "mass cure wounds"]}),
    ("Path of the Beast", "Barbarian", 25, (25, 26), "beast",
     [(3, "Form of the Beast"), (6, "Bestial Soul"), (10, "Infectious Fury"),
      (14, "Call the Hunt")], {}),
    ("Path of Wild Magic", "Barbarian", 26, (26, 27), "wild magic",
     [(3, "Magic Awareness"), (3, "Wild Surge"), (6, "Bolstering Magic"),
      (10, "Unstable Backlash"), (14, "Controlled Surge")], {}),
    ("College of Creation", "Bard", 29, (29, 30), "creation",
     [(3, "Mote of Potential"), (3, "Performance of Creation"),
      (6, "Animating Performance"), (14, "Creative Crescendo")], {}),
    ("College of Eloquence", "Bard", 30, (30, 31), "eloquence",
     [(3, "Silver Tongue"), (3, "Unsettling Words"), (6, "Unfailing Inspiration"),
      (6, "Universal Speech"), (14, "Infectious Inspiration")], {}),
    ("Order Domain", "Cleric", 32, (32, 33), "order domain",
     [(1, "Domain Spells"), (1, "Bonus Proficiencies"), (1, "Voice of Authority"),
      (2, "Channel Divinity: Order's Demand"), (6, "Embodiment of the Law"),
      (8, "Divine Strike"), (17, "Order's Wrath")],
     {1: ["command", "heroism"], 3: ["hold person", "zone of truth"],
      5: ["mass healing word", "slow"], 7: ["compulsion", "locate creature"],
      9: ["commune", "dominate person"]}),
    ("Peace Domain", "Cleric", 33, (33, 34), "peace domain",
     [(1, "Domain Spells"), (1, "Implement of Peace"), (1, "Emboldening Bond"),
      (2, "Channel Divinity: Balm of Peace"), (6, "Protective Bond"),
      (8, "Potent Spellcasting"), (17, "Expansive Bond")],
     {1: ["heroism", "sanctuary"], 3: ["aid", "warding bond"],
      5: ["beacon of hope", "sending"], 7: ["aura of purity", "otiluke's resilient sphere"],
      9: ["greater restoration", "rary's telepathic bond"]}),
    ("Twilight Domain", "Cleric", 35, (35, 36), "twilight",
     [(1, "Domain Spells"), (1, "Bonus Proficiencies"), (1, "Eyes of Night"),
      (1, "Vigilant Blessing"), (2, "Channel Divinity: Twilight Sanctuary"),
      (6, "Steps of Night"), (8, "Divine Strike"), (17, "Twilight Shroud")],
     {1: ["faerie fire", "sleep"], 3: ["moonbeam", "see invisibility"],
      5: ["aura of vitality", "leomund's tiny hut"], 7: ["aura of life", "greater invisibility"],
      9: ["circle of power", "mislead"]}),
    ("Circle of Spores", "Druid", 37, (37, 39), "spores",
     [(2, "Circle Spells"), (2, "Halo of Spores"), (2, "Symbiotic Entity"),
      (6, "Fungal Infestation"), (10, "Spreading Spores"), (14, "Fungal Body")],
     {2: ["chill touch"], 3: ["blindness/deafness", "gentle repose"],
      5: ["animate dead", "gaseous form"], 7: ["blight", "confusion"],
      9: ["cloudkill", "contagion"]}),
    ("Circle of Stars", "Druid", 39, (39, 40), "stars",
     [(2, "Star Map"), (2, "Starry Form"), (6, "Cosmic Omen"),
      (10, "Twinkling Constellations"), (14, "Full of Stars")],
     {2: ["guidance", "guiding bolt"]}),
    ("Circle of Wildfire", "Druid", 40, (40, 41), "wildfire",
     [(2, "Circle Spells"), (2, "Summon Wildfire Spirit"), (6, "Enhanced Bond"),
      (10, "Cauterizing Flames"), (14, "Blazing Revival")],
     {2: ["burning hands", "cure wounds"], 3: ["flaming sphere", "scorching ray"],
      5: ["plant growth", "revivify"], 7: ["aura of life", "fire shield"],
      9: ["flame strike", "mass cure wounds"]}),
    ("Psi Warrior", "Fighter", 43, (43, 45), "psi warrior",
     [(3, "Psionic Power"), (7, "Telekinetic Adept"), (10, "Guarded Mind"),
      (15, "Bulwark of Force"), (18, "Telekinetic Master")], {}),
    ("Rune Knight", "Fighter", 45, (45, 47), "rune kni",
     [(3, "Bonus Proficiencies"), (3, "Rune Carver"), (3, "Giant's Might"),
      (3, "Cloud Rune"), (3, "Fire Rune"), (3, "Frost Rune"), (3, "Stone Rune"),
      (7, "Runic Shield"), (7, "Hill Rune"), (7, "Storm Rune"),
      (10, "Great Stature"), (15, "Master of Runes"), (18, "Runic Juggernaut")], {}),
    ("Way of Mercy", "Monk", 50, (50, 51), "mercy",
     [(3, "Implements of Mercy"), (3, "Hand of Healing"), (3, "Hand of Harm"),
      (6, "Physician's Touch"), (11, "Flurry of Healing and Harm"),
      (17, "Hand of Ultimate Mercy")], {}),
    ("Way of the Astral Self", "Monk", 51, (51, 52), "astral self",
     [(3, "Arms of the Astral Self"), (6, "Visage of the Astral Self"),
      (11, "Body of the Astral Self"), (17, "Awakened Astral Self")], {}),
    ("Oath of Glory", "Paladin", 54, (54, 55), "glory",
     [(3, "Tenets of Glory"), (3, "Oath Spells"), (3, "Channel Divinity"),
      (7, "Aura of Alacrity"), (15, "Glorious Defense"), (20, "Living Legend")],
     {3: ["guiding bolt", "heroism"], 5: ["enhance ability", "magic weapon"],
      9: ["haste", "protection from energy"], 13: ["compulsion", "freedom of movement"],
      17: ["commune", "flame strike"]}),
    ("Oath of the Watchers", "Paladin", 55, (55, 56), "watchers",
     [(3, "Tenets of the Watchers"), (3, "Oath Spells"), (3, "Channel Divinity"),
      (7, "Aura of the Sentinel"), (15, "Vigilant Rebuke"), (20, "Mortal Bulwark")],
     {3: ["alarm", "detect magic"], 5: ["moonbeam", "see invisibility"],
      9: ["counterspell", "nondetection"], 13: ["aura of purity", "banishment"],
      17: ["hold monster", "scrying"]}),
    ("Fey Wanderer", "Ranger", 59, (59, 60), "fey wanderer",
     [(3, "Dreadful Strikes"), (3, "Fey Wanderer Magic"), (3, "Otherworldly Glamour"),
      (7, "Beguiling Twist"), (11, "Fey Reinforcements"), (15, "Misty Wanderer")],
     {3: ["charm person"], 5: ["misty step"], 9: ["dispel magic"],
      13: ["dimension door"], 17: ["mislead"], 11: ["summon fey"]}),
    ("Swarmkeeper", "Ranger", 60, (60, 62), "swarmkeeper",
     [(3, "Gathered Swarm"), (3, "Swarmkeeper Magic"), (7, "Writhing Tide"),
      (11, "Mighty Swarm"), (15, "Swarming Dispersal")],
     {3: ["faerie fire", "mage hand"], 5: ["web"], 9: ["gaseous form"],
      13: ["arcane eye"], 17: ["insect plague"]}),
    ("Phantom", "Rogue", 63, (63, 64), "phantom",
     [(3, "Whispers of the Dead"), (3, "Wails from the Grave"),
      (9, "Tokens of the Departed"), (13, "Ghost Walk"), (17, "Death's Friend")], {}),
    ("Soulknife", "Rogue", 64, (64, 66), "soulknife",
     [(3, "Psionic Power"), (3, "Psychic Blades"), (9, "Soul Blades"),
      (13, "Psychic Veil"), (17, "Rend Mind")], {}),
    ("Aberrant Mind", "Sorcerer", 67, (67, 69), "aberrant mind",
     [(1, "Psionic Spells"), (1, "Telepathic Speech"), (6, "Psionic Sorcery"),
      (6, "Psychic Defenses"), (14, "Revelation in Flesh"), (18, "Warping Implosion")],
     {1: ["arms of hadar", "dissonant whispers", "mind sliver"],
      3: ["calm emotions", "detect thoughts"], 5: ["hunger of hadar", "sending"],
      7: ["evard's black tentacles", "summon aberration"],
      9: ["rary's telepathic bond", "telekinesis"]}),
    ("Clockwork Soul", "Sorcerer", 69, (69, 70), "clockwork soul",
     [(1, "Clockwork Magic"), (1, "Restore Balance"), (6, "Bastion of Law"),
      (14, "Trance of Order"), (18, "Clockwork Cavalcade")],
     {1: ["alarm", "protection from evil and good"], 3: ["aid", "lesser restoration"],
      5: ["dispel magic", "protection from energy"], 7: ["freedom of movement", "summon construct"],
      9: ["greater restoration", "wall of force"]}),
    ("The Fathomless", "Warlock", 72, (73, 74), "fathomless",
     [(1, "Expanded Spell List"), (1, "Tentacle of the Deeps"), (1, "Gift of the Sea"),
      (6, "Oceanic Soul"), (6, "Guardian Coil"), (10, "Grasping Tentacles"),
      (14, "Fathomless Plunge")],
     {1: ["create or destroy water", "thunderwave"], 3: ["gust of wind", "silence"],
      5: ["lightning bolt", "sleet storm"], 7: ["control water", "summon elemental"],
      9: ["bigby's hand", "cone of cold"], 10: ["evard's black tentacles"]}),
    ("The Genie", "Warlock", 73, (74, 76), "genie",
     [(1, "Expanded Spell List"), (1, "Genie's Vessel"), (6, "Elemental Gift"),
      (10, "Sanctuary Vessel"), (14, "Limited Wish")],
     # Only the "Genie Spells" column applies to every genie warlock (PDF p.74 table, image-checked).
     # The per-kind columns (dao/djinni/efreeti/marid) cannot be stored in grantedSpells (no kind field);
     # they are listed in the Expanded Spell List feature text and checked against GENIE_KIND_SPELLS below.
     {1: ["detect evil and good"], 3: ["phantasmal force"], 5: ["create food and water"],
      7: ["phantasmal killer"], 9: ["creation"], 17: ["wish"]}),
    ("Bladesinging", "Wizard", 76, (77, 78), "bladesing",
     [(2, "Training in War and Song"), (2, "Bladesong"), (6, "Extra Attack"),
      (10, "Song of Defense"), (14, "Song of Victory")], {}),
    ("Order of Scribes", "Wizard", 77, (78, 79), "scribes",
     [(2, "Wizardly Quill"), (2, "Awakened Spellbook"), (6, "Manifest Mind"),
      (10, "Master Scrivener"), (14, "One with the Word")], {}),
]

# Genie Expanded Spells table (Tasha PDF p.74, image-checked), per genie kind, keyed by warlock level
# (spell level 1st-5th = warlock level 1/3/5/7/9). Each kind also gets the common column (grantedSpells).
GENIE_KIND_SPELLS = {
    "Dao": ["sanctuary", "spike growth", "meld into stone", "stone shape", "wall of stone"],
    "Djinni": ["thunderwave", "gust of wind", "wind wall", "greater invisibility", "seeming"],
    "Efreeti": ["burning hands", "scorching ray", "fireball", "fire shield", "flame strike"],
    "Marid": ["fog cloud", "blur", "sleet storm", "control water", "cone of cold"],
}

# Spell probes: compact(raw) must contain the probe; aliases for PDF artifacts.
SPELL_PROBES = {
    "melf's acid arrow": "acid arrow",
    "passwall": "passwa",
    "cloudkill": "cloudki",
    "create food and water": "createfoodand",
}

# Feature probes: aliases where the PDF heading has glyph damage/truncation.
FEATURE_PROBES = {
    "Psionic Spells": "ps10n1c",
}

HEAD_RX = re.compile(r"(?m)^(.+?)\s*\n\s*[A-Z]?(\d+)(?:st|nd|rd|th)-le[\w.]*\s+([\s\S]{0,80}?feature)")  # [A-Z]? tolerates 'J8th' for 18th


def compact(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


def main():
    summaries = load_summaries(UNIT)
    if not summaries:
        raise SystemExit("no summaries found for " + UNIT)

    raw_pages = {p["page"]: p for p in pages(BOOK)}

    def range_text(a, b):
        out = []
        for pg in range(a, b + 1):
            out.extend(bl["text"] for bl in page_blocks_reading_order(raw_pages[pg]))
        return "\n".join(out)

    # --- expected: built from the book's own Table of Contents (PDF page 4) ---
    toc_text = "\n".join(bl["text"] for bl in page_blocks_reading_order(raw_pages[4]))
    toc_names = []
    for line in toc_text.splitlines():
        m = re.match(r"^(.*?)\s*\.{2,}\s*\d+\s*$", line.strip())
        if m:
            toc_names.append(m.group(1).strip())
    toc_compact = {compact(n) for n in toc_names}
    canonical = [s[0] for s in SUBS]
    missing_toc = [n for n in canonical if compact(n) not in toc_compact]
    if missing_toc:
        raise SystemExit("canonical subclasses missing from TOC: " + " | ".join(missing_toc))
    # Print TOC lines that look subclass-ish but are not in our list (for notes).
    extra = [n for n in toc_names
             if re.search(r"domain|college|circle|oath|path|way |warrior|knight|wanderer|swarm|phantom|soulknife|mind|soul|fathomless|genie|bladesing|scribes|alchemist|armorer|artillerist|smith", n, re.I)
             and compact(n) not in {compact(n) for n in canonical}]
    print("TOC subclass-ish lines not in scope: " + " | ".join(extra))

    entries = []
    total_discovered = 0
    for (name, class_name, page, (ra, rb), keyword, feats, spells) in SUBS:
        text = range_text(ra, rb)
        ctext = compact(text)
        summ = summaries.get(name)
        if not isinstance(summ, dict):
            raise SystemExit("missing summary for " + name)
        fsum = summ.get("features", {})
        feat_entries = []
        for lvl, fname in feats:
            probe = compact(FEATURE_PROBES.get(fname, fname))
            if probe not in ctext:
                raise SystemExit("feature heading not in raw %d-%d: %s / %s" % (ra, rb, name, fname))
            ftext = fsum.get(fname)
            if not isinstance(ftext, str) or not ftext.strip():
                raise SystemExit("missing feature prose: %s / %s" % (name, fname))
            feat_entries.append({"level": lvl, "name": fname, "text": ftext.strip()})
        # Every discovered "Nth-level <keyword> feature" heading must be canonical.
        canon_compact = {compact(f) for _, f in feats}
        canon_compact |= {compact(v) for v in ("Ps10N1c SPELLS",)}
        for m in HEAD_RX.finditer(text):
            heading, lvl, level_line = m.group(1).strip(), int(m.group(2)), m.group(3)
            if keyword not in level_line.lower().replace("\n", " "):
                continue
            total_discovered += 1
            if compact(heading) not in canon_compact:
                raise SystemExit("discovered heading not canonical: %s / %s (lvl %d)" % (name, heading, lvl))
        granted = []
        for lvl in sorted(spells):
            for sp in spells[lvl]:
                probe = compact(SPELL_PROBES.get(sp, sp))
                if probe not in ctext:
                    raise SystemExit("spell not in raw %d-%d: %s / %s" % (ra, rb, name, sp))
            granted.append({"level": lvl, "spells": spells[lvl]})
        if name == "The Genie":
            esl = [f for f in feat_entries if f["name"] == "Expanded Spell List"][0]["text"]
            for kind, sps in GENIE_KIND_SPELLS.items():
                for sp in sps:
                    if compact(SPELL_PROBES.get(sp, sp)) not in ctext:
                        raise SystemExit("genie kind spell not in raw: %s / %s" % (kind, sp))
                    if sp.lower() not in esl.lower():
                        raise SystemExit("genie kind spell missing from Expanded Spell List text: %s / %s" % (kind, sp))
        entries.append({
            "name": name,
            "className": class_name,
            "summary": summ["summary"].strip(),
            "source": {"book": BOOK, "page": page},
            "features": feat_entries,
            "grantedSpells": granted,
            "also": [],
        })
    print("feature headings discovered via level-lines: %d" % total_discovered)
    write_unit("subclasses", UNIT, [BOOK], canonical, entries)


if __name__ == "__main__":
    main()
