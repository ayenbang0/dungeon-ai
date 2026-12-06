# lore-scag notes

## Coverage method
- `expected` in the parser is a hand-transcribed list from the book's Contents
  (PDF pp. 4) and the setting-chapter headings (ch. 1 pp. 8-42, ch. 2 pp. 44-102),
  independent of the entry parser (which assembles entries from
  `summaries/lore-scag.json`). An extra check compared every bold/size>=10
  heading in pp. 8-102 against entry + detail names; remaining misses were only
  ligature/OCR splits of covered names (e.g. "CANDLE KEEP").
- Two sidebars are folded into parent entries as `details` rather than entries:
  "Keeping Time from Day to Day" (p. 16, under Time in the Realms) and
  "Escape" / "Capture" (pp. 100/102, under The Underdark).

## Deliberate scope folds (not missing entries)
- Class-chapter lore (ch. 4) is now covered by five grouped organization
  entries (see "2026-12 audit pass" below); the Emerald Enclave and Harpers
  keep their own entries.
- "The Wards of Waterdeep" (p. 55), "Darkhold Vale" (p. 79), "Darkhold Castle"
  (p. 80), "The Companion"/"Creed Resolute"/"Elturel's Guard" (pp. 81-82),
  "Court of the Serpent King" (p. 90), "Uthgardt Tribes and Territories" (p. 94),
  "A Little Piece of Heaven" (p. 73), "My Only Visit"/"Threats and Defenses"
  (p. 96), "The Islands" (p. 98), and Upper/Lower/Outer City wards are `details`
  of their parent entries.
- Nonhuman pantheon tables: dwarven, elven, drow, and halfling pantheons have
  grouped entries. No gnomish pantheon table exists in the book (only scattered
  mentions, e.g. p. 25), so none was created.

## Ambiguities
- p. 51 "Everbright" is a one-line Contents/heading mention of a Greycloak Hills
  gem-village; summarized from its single context line.
- Deity entries without a full section (Akadi, Grumbar, Istishia, Kossuth,
  Valkur) are sourced from the Faerunian Pantheon table (p. 22) only.
- "Hartsvale" material (pp. 84-86) sits unnamed mid-chapter between sections;
  treated as one region entry with ogre/giant details split to creature-lore.

## 2026-12 audit pass (fix brief)
All pages are PDF pages; all text re-read from the page, own words.
- Laeral Silverhand (p8; also 55, 56, 58, 125): removed "Chosen of Mystra"
  (not in SCAG). Summary/details rewritten from those pages.
- Rewritten after a 30-entry spot check found unsupported claims: Candlekeep
  (p75), Coin of the Realms details (p14), Evereska (p83), Kossuth (p22,
  also 126), Mintarn (p67), The Serpent Hills (p90), Tyr (p41).
- Removed `also` p160 from The Moonstars and Szass Tam: p160 is the index.
  (The Moonstars sidebar itself is on p125, its source page.)
- Added five ch. 4 organization entries, each checked line by line:
  Bardic Colleges (pp124-125), Druid Circles (pp127-128; includes moonwell
  numbers 1d8 + Wis / 1d8 poison, once per day per drinker), Monastic Orders
  (pp130-131), Paladin Orders (p133; the "PALADIN ORDERS" heading and all three
  orders are on PDF p133, printed p132), Wizardly Groups (pp141-142).
  Fochlucan master bard's first name is garbled in the text layer, so only
  "Flamebeard" Luekuan is used.
