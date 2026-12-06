# items-dmg-magic-l-r — extraction notes

Slice: every DMG chapter 7 (Magic Items) entry whose name starts L–R,
plus the chapter's Moonblade (sentient sample, p217) and Orb of Dragonkind
(artifact sample, p225). 92 headings in scope, 92 entries, validator 0 missing.

## Expected (192 names)
Built independently from Magic Item Tables A–I (pp144–149, dice/name
columns re-paired) union the chapter's alphabetical headings (pp179–197,
217, 225). Excluded from expected: figurine sub-rows (Bronze griffon,
Ebony fly, Golden lions, Ivory goats, Marble elephant, Onyx dog,
Serpentine owl) and armor sub-rows (Magic armor roll d12, Plate armor of
resistance) — those belong to the Figurine of Wondrous Power / armor
slices. Table-only variant spellings are covered by aliases: Oath bow,
6 giant-strength potions, greater/superior/supreme healing,
4 elemental-command rings, pact keeper +1/+2/+3.

## Text-layer issues handled
- Split headings re-joined across blocks (Mace of Terror, Ioun→loun,
  0athbow, ~od rods); category lines split across blocks hardcoded for
  the three garbled rods (Pact Keeper, Resurrection, Rulership).
- "Potion of invu lnerabil ity", "Potion of fl ying", "Magic armor (roll
  dl2)" repaired to canonical names.
- All-caps art captions (e.g. "Foe LUCAN", "BANOORE") rejected from
  expected via a Title-Case row rule.
- "Potions of Healing" plural table title is NOT an entry; its table is
  transcribed into Potion of Healing's properties.

## Judgement calls
- Ring of Shooting Stars ball-lightning table is garbled in the text
  layer, so per-sphere damage is described qualitatively (no invented
  numbers); DCs and charge costs are exact.
- Luck Blade wish charges (1d4-1, no recharge stated) are described in
  properties rather than forced into magic.charges.
- Nine Lives Stealer: charges max 9 (1d8+1), no recharge.
- Moonblade: bonus +1 (first rune; table can raise it); kind "sentient",
  baseItem "longsword". Orb of Dragonkind: kind/rarity "artifact".
