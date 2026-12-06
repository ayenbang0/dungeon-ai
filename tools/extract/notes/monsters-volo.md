# monsters-volo: incomplete

Status: NOT finished. No data/monsters/monsters-volo.json written; validate not run.

- Segmentation: 122 stat-block segments found from 119 "Armor Class" blocks (anchors 122). 111 of 122 segments have a canonical name; 11 unresolved (pages 133, 138, 141, 156, 168, 177, 193, 199, 210, 217, 220), mostly headers OCR-garbled or sharing a block with lore text.
- Summaries: tools/extract/summaries/monsters-volo.json NOT authored. Every trait/action/summary field is currently MISSING (about 900 lines of "MISSING" output).
- OCR garbles in raw stat text (e.g. "Armor Class 15{natural armor)", "Innate Spe/1'asting", "Creatsword", "Hit Points (3dl0 + 3)") are not fully repaired; dice and numbers need re-checking per entry.
- Expected list: built from index refs; 'Mind flayer lich' skipped as sidebar variant with no stat block (see SKIP_EXPECTED).
