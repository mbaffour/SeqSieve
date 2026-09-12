# Changelog

## 0.2.0 — 2026-09 audit fixes

Fixes from the September 2026 sequence-utilities audit (SS-1 through SS-6;
see `AUDIT-2026-09.md` for the full disposition of every finding):

- `reverseComplement` no longer maps unknown characters (e.g. `U` typed as
  DNA, `X`, `*`) to `"N"` — it now preserves them verbatim, case-correctly.
  This restores `reverseComplement` as an involution and stops
  `canonicalizeForReverseComplement` from silently merging genuinely
  different sequences (e.g. `TTTX` and `TTTZ`) under one canonical key. (SS-1)
- Replaced all five `Math.min(...array)`/`Math.max(...array)` spreads
  (`fastaParser.js`, `fastqParser.js`, `dedupeEngine.js`) with reduces —
  these crashed with `RangeError: Maximum call stack size exceeded` at
  roughly 125,000-130,000 records, well inside the amplicon-dereplication
  workflow this tool advertises. Added a 200,000-record regression test. (SS-2)
- `mode: "id"` now detects when grouped records' sequences actually diverge
  and pushes an explicit engine warning naming the group; duplicate-group
  exports gained a `members_share_sequence` column. (SS-3)
- `dedupe_key_hash` is now a wider, 16-hex-character digest (previously
  32-bit FNV-1a, with a ~70% collision probability by 100,000 groups). (SS-4)
- The mapping export's `sequence_length` now reports the normalized length
  actually used for comparison, not the raw input length. (SS-5)
- Added a "Related Tools" section to the README cross-referencing SeqDedupe
  (the R/Shiny sibling tool in this collection). (SS-6)

## 0.1.0

Initial release.

- Browser-only FASTA and FASTQ exact deduplication.
- Deduplication by sequence content, ID, or full record.
- Case, whitespace, gap, sequence type, and reverse-complement settings.
- Representative selection by first occurrence, longest sequence, longest header, FASTQ mean quality, or deterministic rename.
- Deduplicated FASTA/FASTQ export.
- Mapping, duplicate group, count, summary, reproducibility JSON, and methods exports.
- Built-in demo data and validation tests.
- Announcement blog page and tutorials.
