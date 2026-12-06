# subclasses-xgte notes

Source: Xanathar's Guide to Everything, chapter 1 (PDF pp. 8-61).
Expected (31) taken from the chapter's own SUBCLASSES table on p. 8.

## Excluded (not subclasses)
- Eldritch Invocation options (pp. 57-58: Aspect of the Moon … Trickster's
  Escape) are warlock invocation choices, not subclasses; left for whoever
  owns invocations.
- Flavour tables (totems, tattoos, muses, etc.) are not subclass features.

## Text-layer defects (verified via the clean feature-table rows)
- "WARRIOR OF THE Goos" heading (p. 12); feature table reads "Warrior of
  the Gods".
- War Magic art-caption lines (pp. 60-61) are garbled; feature table and
  headings ("Arcane Deflection" etc.) are intact.
- Split words ("M ANTLE", "Horizon Wal ker") handled with spaceless matching.

## Representation choices
- Oath/Channel Divinity pairs stored as separate level-3 features under the
  option name (e.g. "Conquering Presence").
- Arcane Archer: 8 shot options stored as level-3 features; 18th-level
  improvement noted in "Arcane Shot" text.
- Divine Soul affinity spell (XGtE PDF p.51): it is ONE spell picked by affinity (good cure wounds, evil
  inflict wounds, law bless, chaos bane, neutrality protection from evil and good), so grantedSpells is
  [] and the mapping is written in the Divine Magic feature text (it used to list all five as granted).
- Circle of Dreams "Walker in Dreams" spells stored as level-14 grantedSpells.

## Fix pass
- Celestial and Hexblade expanded spells (XGtE PDF pp.55-56) are printed by spell level; grantedSpells
  now uses warlock class levels 1/3/5/7/9 (parser: 2n-1 for Warlock), like the other subclass units.
- Granted spells compared with page images: Gloom Stalker, Monster Slayer, Horizon Walker, Conquest,
  Redemption, Forge, Grave, Celestial, Hexblade; all match. Shadow Magic (darkness at 3rd, p.52) and
  Circle of Dreams (dream, scrying, teleportation circle at 14th) checked against the page text.
- Feature levels of all XGtE subclasses checked against the feature tables and headings; no mismatch.
- Mastermind, Storm Sorcery, Swashbuckler and Way of the Sun Soul are also entries of
  subclasses-setting-books (SCAG originals): reprints, pre-existing, not changed.
