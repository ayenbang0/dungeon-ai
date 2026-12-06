# items-adventure-books — extraction notes

## Coverage
49 entries / 49 expected, validate exits 0. Per-book: LMoP 15 (13 appendix A
headings pp 52-53 + Lightbringer/Dragonguard area-15 uniques p 48), ToA 8
(7 appendix C headings pp 207-209 + Soulmonger p 186), Hoard 4 (appendix C
p 95), Rise 3 (appendix B pp 94-95), Waterdeep 17 (12 appendix A headings
pp 190-193 + Detector/Stilts/Parachute/Box p 48 + Nullifier p 111), Sheep 2.

## Heuristic agreement (independent of anchor slicing)
- LMoP: 13 blocks on pp 52-53 opening with 2-4 all-caps tokens (no type lines
  in this appendix) = 13 parsed.
- Hoard p95: 4 line-start type phrases = 4 parsed.
- Rise pp 94-95: 2 line-start type phrases + Dragontooth Dagger's standalone
  type-line block = 3 parsed.
- ToA pp 207-209: 8 line-start matches minus 1 in-body mention ("ring,"
  line start inside Mask text, p 208) = 7 parsed.
- WD pp 190-193: 13 line-start matches minus 1 in-body mention ("staff,"
  line start inside Blackstaff text, p 191) = 12 parsed.

## Traps fixed in parser
- Ghost Lantern anchor first matched a p 206 running header; anchored on
  heading + "Wondrous item" line instead.
- Smokepowder section swallowed Stone text because the Stone heading's first
  block is a garbled drop-cap ("SToNe OF\" GoLORR"); anchored on the true
  heading + "Wondrous item" line.
- Charge/recharge OCR: `ld6`/`Id6`/`ldlO` digit confusion and "al" for "at"
  ("daily al dawn", "or al your feet") normalized in clean()/fix_ones().
- Hazirawn recharges "each night at midnight" (word order reversed);
  dedicated pattern, result "1d4 at midnight".
- "This +N <item>" fallback gives Bookmark +3, Lightbringer +1, Dragonguard +1.
- Stilts weight 16 (pair; text gives 8 lb per stilt).

## Judgement calls
- LMoP generic appendix items (+1 Armor/Weapon, potions, etc.) carry no
  rarity/type line in this appendix; rarity left unset.
- Draakhorn / Mask of the Dragon Queen are "unique", not a schema rarity;
  rarity unset, facts in summary.
- ToA appendix C flora/fauna and Hoard/Rise stat-block gear that only
  reference DMG items are out of slice (description not printed).

## Fixes 2026-12-06 (data worker)
- Soulmonger (ToA p.186) had weight 330: that number is a tentacle's grapple limit in a nearby stat block. The book gives no weight; WEIGHT_OVERRIDES sets None.
- Bonus regex accepts "+N bonus on attack rolls" (Hazirawn, HotDQ p.95: +1 for anyone, +2 while attuned; bonus 1 recorded, the attuned increase is in the summary).
