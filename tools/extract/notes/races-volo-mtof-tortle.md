# races-volo-mtof-tortle notes

- Tiefling variants Feral, Devil's Tongue, Hellfire, Winged: searched all pages of Volo and MToF text (find_pages); no matches. Not extracted. Only the nine archdevil subraces (MToF p.22-24) are present. Hellfire engine hits (MToF p.165) are monsters, not races.
- Tiefling archdevil subraces have no speed/size statement in their section; speed/size/languages are taken from the PHB Tiefling base (Medium, 30, Common+Infernal), per the MToF "traits in the Player's Handbook" reference (Asmodeus p.22). ASI is the section's own Cha+2 plus its second ability, which replaces the PHB Int+1 when named.
- Githyanki/Githzerai share the MToF gith base section (p.97); proficiencies checked word-wise because the text reads "light and medium armor".
- Tortle (p.4): Bookmania-encoded text decoded as +8 Caesar with 0x18 spaces; decoder asserts probe phrases. Ligature glyphs mapped; cipher-vs-plain line heads chosen by English-word heuristic.
- Volo p.119 "RACIAL TRAITS", MToF p.97 "G ITH TRAITS" and p.115 "GNOME PERSONALITY TRAITS" are shared sections, not entries; excluded in NON_ENTRY_TRAITS.

## 2026-12 audit pass (fix brief)
Every entry's numbers re-checked (racenum/racecheck scripts + page text).
- Sea Elf ASI {"dex":2,"con":1} (MToF p63): split-word ASI text fixed in parse_asi.
- Tabaxi languages add "One extra language" (Volo p116).
- Githyanki languages add "One extra language" (Decadent Mastery, MToF p97).
- Hobgoblin proficiencies: light armor + two martial weapons of your choice
  (Martial Training, Volo p120).
Parser asserts guard all four.
