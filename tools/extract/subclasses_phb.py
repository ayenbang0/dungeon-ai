"""Extractor for unit subclasses-phb (category subclasses).

Slice: every subclass printed in the Player's Handbook (all 12 classes,
40 subclasses) plus any subclasses printed in the Elemental Evil Player's
Companion (there are none: EEPC contains only races and spells).

Method: SUBCLASSES below holds the mechanical facts (subclass -> class,
PDF pages, feature names/levels, granted spell lists) transcribed from the
raw text. The script then:
  1. derives `expected` INDEPENDENTLY by scanning raw heading blocks for
     subclass title headings (exact title match, not feature blocks);
  2. verifies every feature name and granted spell appears in the raw text
     of the subclass's pages (normalised, accent/OCR tolerant);
  3. builds entries using own-words prose from summaries/subclasses-phb.json.
Any mismatch raises loudly.
"""
import os
import re
import sys
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_summaries, pages, text, write_unit

UNIT = "subclasses-phb"
CATEGORY = "subclasses"
BOOKS = ["player-s-handbook", "elemental-evil-player-s-companion"]
PHB = "player-s-handbook"


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9]", "", s.upper())


# name -> (className, [pdf pages], [(level, feature)], {classLevel: [spells]})
SUBCLASSES = {
    "Path of the Berserker": ("Barbarian", [50, 51], [
        (3, "Frenzy"), (6, "Mindless Rage"),
        (10, "Intimidating Presence"), (14, "Retaliation")], {}),
    "Path of the Totem Warrior": ("Barbarian", [51], [
        (3, "Spirit Seeker"), (3, "Totem Spirit"), (6, "Aspect of the Beast"),
        (10, "Spirit Walker"), (14, "Totemic Attunement")], {}),
    "College of Lore": ("Bard", [55, 56], [
        (3, "Bonus Proficiencies"), (3, "Cutting Words"),
        (6, "Additional Magical Secrets"), (14, "Peerless Skill")], {}),
    "College of Valor": ("Bard", [56], [
        (3, "Bonus Proficiencies"), (3, "Combat Inspiration"),
        (6, "Extra Attack"), (14, "Battle Magic")], {}),
    "Knowledge Domain": ("Cleric", [60, 61], [
        (1, "Blessings of Knowledge"),
        (2, "Channel Divinity: Knowledge of the Ages"),
        (6, "Channel Divinity: Read Thoughts"),
        (8, "Potent Spellcasting"), (17, "Visions of the Past")],
        {1: ["command", "identify"], 3: ["augury", "suggestion"],
         5: ["nondetection", "speak with dead"],
         7: ["arcane eye", "confusion"], 9: ["legend lore", "scrying"]}),
    "Life Domain": ("Cleric", [61], [
        (1, "Bonus Proficiency"), (1, "Disciple of Life"),
        (2, "Channel Divinity: Preserve Life"),
        (6, "Blessed Healer"), (8, "Divine Strike"),
        (17, "Supreme Healing")],
        {1: ["bless", "cure wounds"],
         3: ["lesser restoration", "spiritual weapon"],
         5: ["beacon of hope", "revivify"],
         7: ["death ward", "guardian of faith"],
         9: ["mass cure wounds", "raise dead"]}),
    "Light Domain": ("Cleric", [61, 62], [
        (1, "Bonus Cantrip"), (1, "Warding Flare"),
        (2, "Channel Divinity: Radiance of the Dawn"),
        (6, "Improved Flare"), (8, "Potent Spellcasting"),
        (17, "Corona of Light")],
        {1: ["burning hands", "faerie fire"],
         3: ["flaming sphere", "scorching ray"],
         5: ["daylight", "fireball"],
         7: ["guardian of faith", "wall of fire"],
         9: ["flame strike", "scrying"]}),
    "Nature Domain": ("Cleric", [62, 63], [
        (1, "Acolyte of Nature"), (1, "Bonus Proficiency"),
        (2, "Channel Divinity: Charm Animals and Plants"),
        (6, "Dampen Elements"), (8, "Divine Strike"),
        (17, "Master of Nature")],
        {1: ["animal friendship", "speak with animals"],
         3: ["barkskin", "spike growth"],
         5: ["plant growth", "wind wall"],
         7: ["dominate beast", "grasping vine"],
         9: ["insect plague", "tree stride"]}),
    "Tempest Domain": ("Cleric", [63], [
        (1, "Bonus Proficiencies"), (1, "Wrath of the Storm"),
        (2, "Channel Divinity: Destructive Wrath"),
        (6, "Thunderbolt Strike"), (8, "Divine Strike"),
        (17, "Stormborn")],
        {1: ["fog cloud", "thunderwave"],
         3: ["gust of wind", "shatter"],
         5: ["call lightning", "sleet storm"],
         7: ["control water", "ice storm"],
         9: ["destructive wave", "insect plague"]}),
    "Trickery Domain": ("Cleric", [63, 64], [
        (1, "Blessing of the Trickster"),
        (2, "Channel Divinity: Invoke Duplicity"),
        (6, "Channel Divinity: Cloak of Shadows"),
        (8, "Divine Strike"), (17, "Improved Duplicity")],
        {1: ["charm person", "disguise self"],
         3: ["mirror image", "pass without trace"],
         5: ["blink", "dispel magic"],
         7: ["dimension door", "polymorph"],
         9: ["dominate person", "modify memory"]}),
    "War Domain": ("Cleric", [64], [
        (1, "Bonus Proficiencies"), (1, "War Priest"),
        (2, "Channel Divinity: Guided Strike"),
        (6, "Channel Divinity: War God's Blessing"),
        (8, "Divine Strike"), (17, "Avatar of Battle")],
        {1: ["divine favor", "shield of faith"],
         3: ["magic weapon", "spiritual weapon"],
         5: ["crusader's mantle", "spirit guardians"],
         7: ["freedom of movement", "stoneskin"],
         9: ["flame strike", "hold monster"]}),
    "Circle of the Land": ("Druid", [69, 70], [
        (2, "Bonus Cantrip"), (2, "Natural Recovery"),
        (3, "Circle Spells"), (6, "Land's Stride"),
        (10, "Nature's Ward"), (14, "Nature's Sanctuary")],
        # Circle spells depend on the chosen land, so none is granted to every Land druid: grantedSpells is
        # empty and the eight land tables (LAND_SPELLS, PHB PDF p.69, image-checked) go into the Circle Spells
        # text. The schema's grantedSpells has no field for an option/land; see notes/subclasses-phb.md.
        {}),
    "Circle of the Moon": ("Druid", [70], [
        (2, "Combat Wild Shape"), (2, "Circle Forms"),
        (6, "Primal Strike"), (10, "Elemental Wild Shape"),
        (14, "Thousand Forms")], {}),
    "Champion": ("Fighter", [73, 74], [
        (3, "Improved Critical"), (7, "Remarkable Athlete"),
        (10, "Additional Fighting Style"), (15, "Superior Critical"),
        (18, "Survivor")], {}),
    "Battle Master": ("Fighter", [74, 75], [
        (3, "Combat Superiority"), (3, "Student of War"),
        (3, "Commander's Strike"), (3, "Disarming Attack"),
        (3, "Distracting Strike"), (3, "Evasive Footwork"),
        (3, "Feinting Attack"), (3, "Goading Attack"),
        (3, "Lunging Attack"), (3, "Maneuvering Attack"),
        (3, "Menacing Attack"), (3, "Parry"), (3, "Precision Attack"),
        (3, "Pushing Attack"), (3, "Rally"), (3, "Riposte"),
        (3, "Sweeping Attack"), (3, "Trip Attack"),
        (7, "Know Your Enemy"), (10, "Improved Combat Superiority"),
        (15, "Relentless")], {}),
    "Eldritch Knight": ("Fighter", [75, 76], [
        (3, "Spellcasting"), (3, "Weapon Bond"), (7, "War Magic"),
        (10, "Eldritch Strike"), (15, "Arcane Charge"),
        (18, "Improved War Magic")], {}),
    "Way of the Open Hand": ("Monk", [80, 81], [
        (3, "Open Hand Technique"), (6, "Wholeness of Body"),
        (11, "Tranquility"), (17, "Quivering Palm")], {}),
    "Way of Shadow": ("Monk", [81], [
        (3, "Shadow Arts"), (6, "Shadow Step"),
        (11, "Cloak of Shadows"), (17, "Opportunist")],
        {3: ["minor illusion", "darkness", "darkvision",
              "pass without trace", "silence"]}),
    "Way of the Four Elements": ("Monk", [81, 82], [
        (3, "Disciple of the Elements"), (3, "Elemental Attunement"),
        (3, "Fangs of the Fire Snake"), (3, "Fist of Four Thunders"),
        (3, "Fist of Unbroken Air"), (3, "Rush of the Gale Spirits"),
        (3, "Shape the Flowing River"), (3, "Sweeping Cinder Strike"),
        (3, "Water Whip"), (6, "Clench of the North Wind"),
        (6, "Gong of the Summit"), (11, "Eternal Mountain Defense"),
        (11, "Flames of the Phoenix"), (11, "Mist Stance"),
        (11, "Ride the Wind"), (17, "Breath of Winter"),
        (17, "River of Hungry Flame"), (17, "Wave of Rolling Earth")], {}),
    "Oath of Devotion": ("Paladin", [86, 87], [
        (3, "Channel Divinity: Sacred Weapon"),
        (3, "Channel Divinity: Turn the Unholy"),
        (7, "Aura of Devotion"), (15, "Purity of Spirit"),
        (20, "Holy Nimbus")],
        {3: ["protection from evil and good", "sanctuary"],
         5: ["lesser restoration", "zone of truth"],
         9: ["beacon of hope", "dispel magic"],
         13: ["freedom of movement", "guardian of faith"],
         17: ["commune", "flame strike"]}),
    "Oath of the Ancients": ("Paladin", [87, 88], [
        (3, "Channel Divinity: Nature's Wrath"),
        (3, "Channel Divinity: Turn the Faithless"),
        (7, "Aura of Warding"), (15, "Undying Sentinel"),
        (20, "Elder Champion")],
        {3: ["ensnaring strike", "speak with animals"],
         5: ["misty step", "moonbeam"],
         9: ["plant growth", "protection from energy"],
         13: ["ice storm", "stoneskin"],
         17: ["commune with nature", "tree stride"]}),
    "Oath of Vengeance": ("Paladin", [88, 89], [
        (3, "Channel Divinity: Abjure Enemy"),
        (3, "Channel Divinity: Vow of Enmity"),
        (7, "Relentless Avenger"), (15, "Soul of Vengeance"),
        (20, "Avenging Angel")],
        {3: ["bane", "hunter's mark"],
         5: ["hold person", "misty step"],
         9: ["haste", "protection from energy"],
         13: ["banishment", "dimension door"],
         17: ["hold monster", "scrying"]}),
    "Hunter": ("Ranger", [94], [
        (3, "Hunter's Prey"), (7, "Defensive Tactics"),
        (11, "Multiattack"), (15, "Superior Hunter's Defense")], {}),
    "Beast Master": ("Ranger", [94], [
        (3, "Ranger's Companion"), (7, "Exceptional Training"),
        (11, "Bestial Fury"), (15, "Share Spells")], {}),
    "Thief": ("Rogue", [98], [
        (3, "Fast Hands"), (3, "Second-Story Work"),
        (9, "Supreme Sneak"), (13, "Use Magic Device"),
        (17, "Thief's Reflexes")], {}),
    "Assassin": ("Rogue", [98], [
        (3, "Bonus Proficiencies"), (3, "Assassinate"),
        (9, "Infiltration Expertise"), (13, "Impostor"),
        (17, "Death Strike")], {}),
    "Arcane Trickster": ("Rogue", [98, 99], [
        (3, "Spellcasting"), (3, "Mage Hand Legerdemain"),
        (9, "Magical Ambush"), (13, "Versatile Trickster"),
        (17, "Spell Thief")], {}),
    "Draconic Bloodline": ("Sorcerer", [103, 104], [
        (1, "Dragon Ancestor"), (1, "Draconic Resilience"),
        (6, "Elemental Affinity"), (14, "Dragon Wings"),
        (18, "Draconic Presence")], {}),
    "Wild Magic": ("Sorcerer", [104], [
        (1, "Wild Magic Surge"), (1, "Tides of Chaos"),
        (6, "Bend Luck"), (14, "Controlled Chaos"),
        (18, "Spell Bombardment")], {}),
    "The Archfey": ("Warlock", [109, 110], [
        (1, "Fey Presence"), (6, "Misty Escape"),
        (10, "Beguiling Defenses"), (14, "Dark Delirium")],
        {1: ["faerie fire", "sleep"],
         2: ["calm emotions", "phantasmal force"],
         3: ["blink", "plant growth"],
         4: ["dominate beast", "greater invisibility"],
         5: ["dominate person", "seeming"]}),
    "The Fiend": ("Warlock", [110], [
        (1, "Dark One's Blessing"), (6, "Dark One's Own Luck"),
        (10, "Fiendish Resilience"), (14, "Hurl Through Hell")],
        {1: ["burning hands", "command"],
         2: ["blindness/deafness", "scorching ray"],
         3: ["fireball", "stinking cloud"],
         4: ["fire shield", "wall of fire"],
         5: ["flame strike", "hallow"]}),
    "The Great Old One": ("Warlock", [110, 111], [
        (1, "Awakened Mind"), (6, "Entropic Ward"),
        (10, "Thought Shield"), (14, "Create Thrall")],
        {1: ["dissonant whispers", "Tasha's hideous laughter"],
         2: ["detect thoughts", "phantasmal force"],
         3: ["clairvoyance", "sending"],
         4: ["dominate beast", "Evard's black tentacles"],
         5: ["dominate person", "telekinesis"]}),
    "School of Abjuration": ("Wizard", [116, 117], [
        (2, "Abjuration Savant"), (2, "Arcane Ward"),
        (6, "Projected Ward"), (10, "Improved Abjuration"),
        (14, "Spell Resistance")], {}),
    "School of Conjuration": ("Wizard", [117], [
        (2, "Conjuration Savant"), (2, "Minor Conjuration"),
        (6, "Benign Transposition"), (10, "Focused Conjuration"),
        (14, "Durable Summons")], {}),
    "School of Divination": ("Wizard", [117, 118], [
        (2, "Divination Savant"), (2, "Portent"),
        (6, "Expert Divination"), (10, "The Third Eye"),
        (14, "Greater Portent")], {}),
    "School of Enchantment": ("Wizard", [118], [
        (2, "Enchantment Savant"), (2, "Hypnotic Gaze"),
        (6, "Instinctive Charm"), (10, "Split Enchantment"),
        (14, "Alter Memories")], {}),
    "School of Evocation": ("Wizard", [118, 119], [
        (2, "Evocation Savant"), (2, "Sculpt Spells"),
        (6, "Potent Cantrip"), (10, "Empowered Evocation"),
        (14, "Overchannel")], {}),
    "School of Illusion": ("Wizard", [119], [
        (2, "Illusion Savant"), (2, "Improved Minor Illusion"),
        (6, "Malleable Illusions"), (10, "Illusory Self"),
        (14, "Illusory Reality")], {}),
    "School of Necromancy": ("Wizard", [119, 120], [
        (2, "Necromancy Savant"), (2, "Grim Harvest"),
        (6, "Undead Thralls"), (10, "Inured to Undeath"),
        (14, "Command Undead")], {}),
    "School of Transmutation": ("Wizard", [120], [
        (2, "Transmutation Savant"), (2, "Minor Alchemy"),
        (6, "Transmuter's Stone"), (10, "Shapechanger"),
        (14, "Master Transmuter")], {}),
}

# spaceless-normalised title heading -> canonical subclass name
TITLE_MAP = {
    "PATHOFTHEBERSERKER": "Path of the Berserker",
    "PATHOFTHETOTEMWARRIOR": "Path of the Totem Warrior",
    "COLLEGEOFLORE": "College of Lore",
    "COLLEGEOFVALOR": "College of Valor",
    "KNOWLEDGEDOMAIN": "Knowledge Domain",
    "LIFEDOMAIN": "Life Domain",
    "LIGHTDOMAIN": "Light Domain",
    "NATUREDOMAIN": "Nature Domain",
    "TEMPESTDOMAIN": "Tempest Domain",
    "TRICKERYDOMAIN": "Trickery Domain",
    "WARDOMAIN": "War Domain",
    "CIRCLEOFTHELAND": "Circle of the Land",
    "CIRCLEOFTHEMOON": "Circle of the Moon",
    "CHAMPION": "Champion",
    "BATTLEMASTER": "Battle Master",
    "ELDRITCHKNIGHT": "Eldritch Knight",
    "WAYOFTHEOPENHAND": "Way of the Open Hand",
    "WAYOFSHADOW": "Way of Shadow",
    "WAYOFTHEFOURELEMENTS": "Way of the Four Elements",
    "OATHOFDEVOTION": "Oath of Devotion",
    "OATHOFTHEANCIENTS": "Oath of the Ancients",
    "OATHOFVENGEANCE": "Oath of Vengeance",
    "HUNTER": "Hunter",
    "BEASTMASTER": "Beast Master",
    "THIEF": "Thief",
    "ASSASSIN": "Assassin",
    "ARCANETRICKSTER": "Arcane Trickster",
    "DRACONICBLOODLINE": "Draconic Bloodline",
    "WILDMAGIC": "Wild Magic",
    "THEARCHFEY": "The Archfey",
    "THEFIEND": "The Fiend",
    "THEGREATOLDONE": "The Great Old One",
    "SCHOOLOFABJURATION": "School of Abjuration",
    "SCHOOLOFCONJURATION": "School of Conjuration",
    "SCHOOLOFDIVINATION": "School of Divination",
    "SCHOOLOFENCHANTMENT": "School of Enchantment",
    "SCHOOLOFEVOCATION": "School of Evocation",
    "SCHOOLOFILLUSION": "School of Illusion",
    "SCHOOLOFNECROMANCY": "School of Necromancy",
    "SCHOOLOFTRANSMUTATION": "School of Transmutation",
}

# feature name -> raw-text fragment that must appear (only where the
# normalised full name does not survive PDF extraction quirks)
FEATURE_ALIASES = {
    "Mage Hand Legerdemain": "LEGERDEMAIN",
    "Tranquility": "TRANQUIL",
    "Colossus Slayer": "BELOWITSHITPOINTMAXIMUM",
    "Giant Killer": "LARGEORLARGER",
    "Multiattack Defense": "SUBSEQUENT",
    "Steel Will": "AGAINSTBEINGFRIGHTENED",
    "Volley": "SEPARATEATTACKROLLFOREACHTARGET",
    "Whirlwind Attack": "WITHIN5FEETOFYOUWITHASEPARATE",
    "Minor Alchemy": "ALCHEMY",
    "Channel Divinity: Sacred Weapon": "SACREDWEAPON",
    "Channel Divinity: Turn the Unholy": "TURNTHEUNHOLY",
    "Channel Divinity: Nature's Wrath": "NATURESWRATH",
    "Channel Divinity: Turn the Faithless": "TURNTHEFAITHLESS",
    "Channel Divinity: Abjure Enemy": "ABJUREENEMY",
    "Channel Divinity: Vow of Enmity": "VOWOFENMITY",
}

# granted spell -> fragment that must appear in raw text (fallback only)
# PHB PDF p.69 (image-checked): land -> druid level -> circle spells.
LAND_SPELLS = {
    "Arctic": {3: ["hold person", "spike growth"], 5: ["sleet storm", "slow"],
               7: ["freedom of movement", "ice storm"], 9: ["commune with nature", "cone of cold"]},
    "Coast": {3: ["mirror image", "misty step"], 5: ["water breathing", "water walk"],
              7: ["control water", "freedom of movement"], 9: ["conjure elemental", "scrying"]},
    "Desert": {3: ["blur", "silence"], 5: ["create food and water", "protection from energy"],
               7: ["blight", "hallucinatory terrain"], 9: ["insect plague", "wall of stone"]},
    "Forest": {3: ["barkskin", "spider climb"], 5: ["call lightning", "plant growth"],
               7: ["divination", "freedom of movement"], 9: ["commune with nature", "tree stride"]},
    "Grassland": {3: ["invisibility", "pass without trace"], 5: ["daylight", "haste"],
                  7: ["divination", "freedom of movement"], 9: ["dream", "insect plague"]},
    "Mountain": {3: ["spider climb", "spike growth"], 5: ["lightning bolt", "meld into stone"],
                 7: ["stone shape", "stoneskin"], 9: ["passwall", "wall of stone"]},
    "Swamp": {3: ["darkness", "Melf's acid arrow"], 5: ["water walk", "stinking cloud"],
              7: ["freedom of movement", "locate creature"], 9: ["insect plague", "scrying"]},
    "Underdark": {3: ["spider climb", "web"], 5: ["gaseous form", "stinking cloud"],
                  7: ["greater invisibility", "stone shape"], 9: ["cloudkill", "insect plague"]},
}

SPELL_ALIASES = {
    "burning hands": "BURNINGHAND",
    "faerie fire": "AERIEFIRE",
    "flaming sphere": "LAMINGPHERE",
    "scorching ray": "EORCHINGRAY",
    "daylight": "DAYIGHT",
    "guardian of faith": "GUARDIANOF",
    "flame strike": ["MESTRIKE", "LAMETRIKE"],
    "nondetection": "NONDETEETION",
    "barkskin": "BARKKIN",
    "spike growth": "PIKEGROWTH",
    "grasping vine": "GRAPINGVINE",
    "legend lore": "LEGENDORE",
    "scrying": "CRYING",
    "insect plague": "INSEETPLAGUE",
    "raise dead": "OISEDEAD",
    "speak with animals": "SPEAKWITHANIMA",
    "animal friendship": "ANIMALFRIEND",
    "call lightning": "LIGHTNING",
    "fog cloud": "FOGC1OUD",
    "control water": "CONTROLWATE",
    "polymorph": "POYMORPH",
    "charm person": "CHARMPERS",
    "disguise self": "DISGUISESE",
    "mirror image": "MIRRORIM",
    "confusion": "JUSION",
    "phantasmal force": ["PHANTOSMAL", "PHANTASMAFORCE"],
    "plant growth": ["LANTGROWTH", "PLONTGROWTH"],
    "blindness/deafness": "INDNESSJDEA",
    "scorching ray": ["SCORCHINGROY", "EORCHINGRAY"],
    "fireball": "FIREBA",
    "stinking cloud": "STINKINGC",
    "wall of fire": "OJFIRE",
    "hallow": "HAOW",
    "clairvoyance": "LAIRVOYANCE",
    "Evard's black tentacles": "EVARDSBACK",
    "telekinesis": "TELEKINE",
    "hallucinatory terrain": "UCINATORYTERRAIN",
    "wall of stone": "WAFOFSTONE",
    "cloudkill": "OUDKIF",
    "minor illusion": "MINORIJLUSION",
    "Tasha's hideous laughter": "SHIDEOUSAUGHTER",
    "silence": "SIENCE",
}


def scan_titles(book):
    """Independent pass: subclass title headings keyed by canonical name."""
    found = {}
    for p in pages(book):
        for b in p["blocks"]:
            t = " ".join(b["text"].split())
            if len(t) > 40 or not (9.5 <= b.get("size", 0) <= 12.0):
                continue
            name = TITLE_MAP.get(norm(t))
            if name and name not in found:
                found[name] = p["page"]
    return found


def main():
    phb_titles = scan_titles(PHB)
    eepc_titles = scan_titles(BOOKS[1])
    assert not eepc_titles, f"unexpected EEPC subclass titles: {eepc_titles}"
    assert set(phb_titles) == set(SUBCLASSES), (
        "title scan mismatch: missing=%s extra=%s"
        % (set(SUBCLASSES) - set(phb_titles),
           set(phb_titles) - set(SUBCLASSES)))
    print(f"title scan: {len(phb_titles)} subclasses, EEPC: 0")

    summaries = load_summaries(UNIT)
    assert set(summaries) == set(SUBCLASSES), (
        "summaries mismatch: missing=%s extra=%s"
        % (set(SUBCLASSES) - set(summaries),
           set(summaries) - set(SUBCLASSES)))

    entries = []
    for name, (class_name, page_list, feats, granted) in SUBCLASSES.items():
        raw = norm(text(PHB, min(page_list), max(page_list)))
        assert norm(name) in raw, f"title missing in raw: {name}"
        prose = summaries[name]
        assert set(prose["features"]) == {f for _, f in feats}, (
            f"feature prose mismatch for {name}: "
            f"missing={set(f for _, f in feats) - set(prose['features'])}")
        features = []
        for level, fname in feats:
            frag = FEATURE_ALIASES.get(fname, norm(fname))
            assert frag in raw, f"feature not in raw: {name} / {fname}"
            features.append({"level": level, "name": fname,
                             "text": prose["features"][fname]})
        gspells = []
        for level in sorted(granted):
            spells = granted[level]
            for s in spells:
                frags = SPELL_ALIASES.get(s, norm(s))
                if isinstance(frags, str):
                    frags = [frags]
                assert norm(s) in raw or any(f in raw for f in frags), (
                    f"spell not in raw: {name} / {s}")
            # Warlock expanded-spell tables are printed by spell level; store warlock class levels
            # (spell level n becomes available at warlock level 2n-1), like every other subclass unit.
            key = 2 * level - 1 if class_name == "Warlock" else level
            gspells.append({"level": key, "spells": spells})
        if name == "Circle of the Land":
            ctext = prose["features"]["Circle Spells"].lower()
            for land, by_lvl in LAND_SPELLS.items():
                assert land.lower() in ctext, f"land missing from Circle Spells text: {land}"
                for lvl, sps in by_lvl.items():
                    for sp in sps:
                        frags = SPELL_ALIASES.get(sp, norm(sp))
                        frags = [frags] if isinstance(frags, str) else frags
                        assert norm(sp) in raw or any(f in raw for f in frags), f"land spell not in raw: {land} / {sp}"
                        assert sp.lower() in ctext, f"land spell missing from Circle Spells text: {land} / {sp}"
        entries.append({
            "name": name,
            "className": class_name,
            "features": features,
            "grantedSpells": gspells,
            "summary": prose["summary"],
            "source": {"book": PHB, "page": page_list[0]},
            "also": [{"book": PHB, "page": p} for p in page_list[1:]],
        })
    write_unit(CATEGORY, UNIT, BOOKS, sorted(SUBCLASSES), entries)


if __name__ == "__main__":
    main()
