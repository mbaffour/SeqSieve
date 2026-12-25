# Changelog

## 0.3.1 — December 2026 loop, round 3

- The methods paragraph, summary report and reproducibility JSON say whitespace was removed for FASTQ input; with "Remove internal whitespace" off they said it was kept.
- Blank lines at the end of a FASTQ whose last record is cut off no longer get the whole file refused (0.3.0); the incomplete record is dropped with a warning, as in 0.2.0.

## 0.3.0 — December 2026 loop

- Numbers change: `match_orientation` (mapping TSV) and `matchOrientation` (JSON) are now relative to the exported representative. Before, they were relative to a hidden canonical strand: for records GCATT, GCATT, AATGC with representative GCATT the column read reverse_complement, reverse_complement, forward; it now reads forward, forward, reverse_complement. Grouping is unchanged.
- Numbers change: with "Remove internal whitespace" on, whitespace is no longer written to the exported sequence or counted by "Longest sequence" and `representative_length`. For `ACGT` / `A C G T` the representative was the spaced copy with length 7; it is now the first record, `ACGT`, length 4.
- Results belong to the input and settings they came from: they are cleared when either changes or a run fails, and exports are named after that input.
- Numbers change: a blank line between FASTQ records no longer invents a read or loses real ones. For three four-line reads (`r1` `ACGT`/`IIII`; `r2` `TTTT`/`@III`; `r3` `GGGG`/`@@@@`) with one blank line after `r1`, 0.2.0 gave 2 records, `r1` and an invented `III` with sequence `@r3`; all 3 reads are now read.
- FASTQ is read strictly (same rules as SeqDedupe): blank lines between records no longer create fake reads; damaged or wrapped files are refused; an incomplete last record is dropped with a warning.
- Numbers change: FASTQ sequence and quality lines have all whitespace removed on reading, also with "Remove internal whitespace" off, because a space is neither a base nor a Phred+33 score. Before, inner spaces were kept: `AC GT` with quality `II II` was 5 long with mean quality 32; it is now `ACGT` / `IIII`, 4 long, mean quality 40. Such a read also merges with `ACGT` (with the option off, 2 unique records become 1), and this can change which duplicate "highest mean quality" picks. The methods paragraph and summary report say whitespace was removed for FASTQ.
- CR-only line endings are read.
- The methods paragraph states only what ran (no quality selection on FASTA, no reverse-complement claim in ID mode, gap/case/whitespace handling stated).
- Counts TSV gains a last column, `group_id`.
- Result bars are drawn (they were empty); errors appear by the Deduplicate button; results scroll into view; FASTQ export is disabled for FASTA input.
- The workbench is directly under the headline, the duplicate "Analyze only" button is gone, the header no longer sticks on phones, the filter box shows only where it filters, table columns sort by keyboard and reverse on a second press, and a notice explains why nothing works when opened from disk.
- Multi-member gzip files get a clear message.
- One version number everywhere; `npm test` checks it.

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
