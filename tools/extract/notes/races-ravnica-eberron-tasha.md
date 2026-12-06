# races-ravnica-eberron-tasha: status (COMPLETE, validated)

30 entries, 29 expected names, 0 missing (`npx tsx tools/validate_unit.ts`).

## Coverage
- Guildmasters' Guide to Ravnica ch.1: Centaur (p16), Loxodon (p18), Minotaur (p19, traits p20),
  Simic Hybrid (p21-22), Vedalken (p22).
  - NOT added: Goblin (GGR p17-18). Its traits (Dex +2 / Con +1, Small, 30 ft, darkvision 60, Fury of the
    Small, Nimble Escape, Common + Goblin) are identical to Volo's goblin, which is already an entry in
    races-volo-mtof-tortle; per the "no duplicates" instruction it is left out. Suggest the lead adds
    `{book: guildmasters-guide-to-ravnica, page: 18}` to that entry's `also`.
  - Human and Elf: GGR gives lore only and says they use the PHB traits (p13, p15) -> no entries.
- Wayfinder's Guide to Eberron ch.3: Changeling (p60), Kalashtar (p62), Shifter (p64) + Beasthide,
  Longtooth, Swiftstride, Wildhunt (p66), Warforged (p67) + Envoy (p69), Juggernaut, Skirmisher (p70).
  Pages 71-88 (dwarves ... other races) contain only setting notes, no new traits (checked).
- WGtE ch.4: all 12 dragonmarks (p96-108). Mark of Finding exists for humans and half-orcs with
  different ASIs: "Mark of Finding" (human, parent Human) + extra entry "Mark of Finding (Half-Orc)".
- Tasha's Cauldron p9: Custom Lineage. (Customizing Your Origin rules belong to the rules unit.)
- Ancestral Weapons: no races (checked whole text for race/speed/score-increase wording).

## Expected (independent of entries)
GGR p13 race list; WGtE p59 bullet list of the 4 new races; subrace lists read from the Shifter (p65)
and Warforged (p69) Subrace traits; the 12 marks read from the WGtE contents page (p3); Tasha p9 heading.

## Verification
Each entry declares its mechanical fields plus phrases that must appear in the page text (squashed
alnum compare, robust to line wraps). WGtE's text layer is doubled and many runs are encoded as
private-use glyphs, so 30 phrases are missing from the text layer; those are listed in
`IMAGE_VERIFIED` with the page, and every one was read on the rendered page image
(raw/_img/eb_<page>.png, 110 dpi). All GGR and Tasha phrases match the text layer.
Spot-checked field by field against page images: Changeling (p61), Kalashtar (p63), Shifter + 4
subraces (p65-66), Warforged + subraces incl. Integrated Protection table (p68-70), all 12 marks
(p96-108); GGR races against text p16-22.

## Format decisions / open points for the lead
- Subrace entries carry the full speed (Swiftstride 35, Skirmisher 35, Mark of Passage 40, halfling and
  gnome marks 25) because `resolveRaceBonuses` uses the subrace's own speed. Their ASI holds only the
  subrace's own increase (engine sums parent + subrace).
- Dragonmarks for humans/half-elves/half-orcs REPLACE the parent's ASI (and, for half-elves/half-orcs,
  some traits/languages); entries still set `parent` like the existing Variant Human entry. The engine's
  `resolveRaceBonuses` would add the parent's ASI on top - same pre-existing issue as Variant Human.
  A "Replaces" trait on each such entry states what is replaced.
- Restricted free picks are encoded as `choice` with the restriction in trait text: Changeling
  (cha 2 + Dex or Int +1 -> choice 1), Mark of Making (int 1, dex 1 + one more to Int or Dex -> choice 1).
- Custom Lineage "+2 to one ability of your choice" cannot be expressed as `choice` (= N distinct +1s);
  encoded as `{"choice2": 1}` (the engine currently ignores it). Needs an engine/schema convention.
- Simic Hybrid climb/swim speeds depend on the chosen enhancement, so `speedOther` is empty and the
  options are traits.

## 2026-12 audit pass (fix brief)
Verified with no changes needed. WGtE (rendered images, PDF pages): 61, 63,
65, 66, 68, 69, 70, 96-106, 108. GGR text pp16-22. Tasha p9 (image).
Known engine limits (need code change): mark subraces that replace the parent
ASI (Mark of Storm, Mark of Detection for Half-Elf; Mark of Passage dex 2 vs
Human; Mark of Finding for Half-Orc) are added to the parent ASI, and parent
languages/traits are not removed. Changeling (Dex or Int) and Mark of Making
(Int or Dex) restricted choices can't be expressed; Custom Lineage "choice2"
is ignored by the engine. Duplicate names across units (Aasimar, Deep Gnome,
Duergar, Eladrin, Goliath) resolve to the first loaded entry.
