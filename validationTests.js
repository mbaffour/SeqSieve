import { parseFasta } from "./fastaParser.js";
import { parseFastq } from "./fastqParser.js";
import { dedupeRecords } from "./dedupeEngine.js";
import { detectSequenceType, reverseComplement, hashString } from "./sequenceUtils.js";
import { generateMethodsParagraph, generateSummaryReport } from "./reportGenerator.js";

export const demoFasta = `>phage_tail_fiber_A source=M13
MKKLLFAIPLVVPFYSHS
>phage_tail_fiber_A_duplicate source=M13 replicate=2
MKKLLFAIPLVVPFYSHS
>capsid_protein source=M13
MKTAYIAKQRQISFVKSHFSRQDILDLW
>capsid_protein_lower source=curated_db
mktayiakqrqisfvkshfsrqdildlw
>hypothetical_protein
GGGAAAVVVTTT
`;

export const testFixtures = {
  simple_duplicates: `>seq1
MKTLLV
>seq2
MKTLLV
>seq3
MKAILV
`,
  duplicate_ids_different_sequences: `>seq1
AAAA
>seq1
TTTT
`,
  dna_reverse_complement_test: `>seqA
ATGC
>seqB
GCAT
`,
  case_sensitivity_test: `>lower
atgc
>upper
ATGC
`,
  protein_with_special_chars: `>prot1
MKTXXLV*
>prot2
MKTXXLV*
`,
  malformed_records: `Text before first header
>empty_record
>weird_chars
ATG??NN
>ok
ATGC
`,
  simple_fastq: `@read1
ACGT
+
!!!!
@read2
ACGT
+
IIII
@read3
TGCA
+
####
`,
  unknown_char_rc_test: `>a
TTTX
>b
TTTZ
>c
TTTA
`,
  id_mode_divergent_sequence_test: `>seq1 versionA
AAAACCCC
>seq1 versionB
GGGGTTTT
`,
  normalized_length_whitespace_test: `>a
AC GT
>b
ACGTAA
`
};

function makeSyntheticFasta(n) {
  const lines = [];
  for (let i = 0; i < n; i += 1) {
    // Length cycles 1..200 so min/max are analytically known (1 and 200)
    // regardless of n, as long as n >= 200.
    const len = (i % 200) + 1;
    lines.push(`>rec${i}`);
    lines.push("A".repeat(len));
  }
  return lines.join("\n") + "\n";
}

export function runValidationTests() {
  const tests = [
    {
      name: "simple FASTA duplicate collapse",
      run: () => {
        const parsed = parseFasta(testFixtures.simple_duplicates);
        const result = dedupeRecords(parsed.records, baseOptions({ sequenceType: "Protein" }));
        return expectSummary(result, { inputRecords: 3, uniqueRecords: 2, duplicateRecordsCollapsed: 1 });
      }
    },
    {
      name: "duplicate IDs differ by sequence mode",
      run: () => {
        const parsed = parseFasta(testFixtures.duplicate_ids_different_sequences);
        const sequenceResult = dedupeRecords(parsed.records, baseOptions({ mode: "sequence", sequenceType: "DNA" }));
        const idResult = dedupeRecords(parsed.records, baseOptions({ mode: "id", sequenceType: "DNA" }));
        return {
          pass: sequenceResult.summary.uniqueRecords === 2 && idResult.summary.uniqueRecords === 1 && parsed.warnings.some((w) => w.includes("Duplicate ID")),
          expected: "sequence mode 2 unique, ID mode 1 group, duplicate ID warning",
          observed: `sequence=${sequenceResult.summary.uniqueRecords}, id=${idResult.summary.uniqueRecords}, warnings=${parsed.warnings.length}`
        };
      }
    },
    {
      name: "DNA reverse complement",
      run: () => {
        const parsed = parseFasta(testFixtures.dna_reverse_complement_test);
        const off = dedupeRecords(parsed.records, baseOptions({ sequenceType: "DNA", reverseComplement: false }));
        const on = dedupeRecords(parsed.records, baseOptions({ sequenceType: "DNA", reverseComplement: true }));
        return {
          pass: off.summary.uniqueRecords === 2 && on.summary.uniqueRecords === 1,
          expected: "off=2 unique, on=1 unique",
          observed: `off=${off.summary.uniqueRecords}, on=${on.summary.uniqueRecords}`
        };
      }
    },
    {
      name: "case sensitivity",
      run: () => {
        const parsed = parseFasta(testFixtures.case_sensitivity_test);
        const insensitive = dedupeRecords(parsed.records, baseOptions({ sequenceType: "DNA", caseSensitive: false }));
        const sensitive = dedupeRecords(parsed.records, baseOptions({ sequenceType: "DNA", caseSensitive: true }));
        return {
          pass: insensitive.summary.uniqueRecords === 1 && sensitive.summary.uniqueRecords === 2,
          expected: "case-insensitive=1, case-sensitive=2",
          observed: `insensitive=${insensitive.summary.uniqueRecords}, sensitive=${sensitive.summary.uniqueRecords}`
        };
      }
    },
    {
      name: "protein special characters",
      run: () => {
        const parsed = parseFasta(testFixtures.protein_with_special_chars);
        const result = dedupeRecords(parsed.records, baseOptions({ sequenceType: "Protein" }));
        return {
          pass: result.summary.uniqueRecords === 1 && !result.warnings.some((w) => w.includes("Unexpected")),
          expected: "1 unique; X and * accepted as protein symbols",
          observed: `${result.summary.uniqueRecords} unique; warnings=${result.warnings.length}`
        };
      }
    },
    {
      name: "malformed FASTA warnings",
      run: () => {
        const parsed = parseFasta(testFixtures.malformed_records);
        const result = dedupeRecords(parsed.records, baseOptions({ sequenceType: "DNA" }));
        return {
          pass: parsed.records.length >= 2 && parsed.warnings.length > 0 && result.summary.inputRecords >= 2,
          expected: "warnings shown and no crash",
          observed: `${parsed.records.length} records, parser warnings=${parsed.warnings.length}, engine warnings=${result.warnings.length}`
        };
      }
    },
    {
      name: "FASTQ highest quality representative",
      run: () => {
        const parsed = parseFastq(testFixtures.simple_fastq);
        const type = detectSequenceType(parsed.records);
        const result = dedupeRecords(parsed.records, baseOptions({
          format: "FASTQ",
          sequenceType: type === "Mixed/Unknown" ? "DNA" : type,
          representativeRule: "highest_mean_quality"
        }));
        const firstGroup = result.groups.find((group) => group.count === 2);
        return {
          pass: result.summary.uniqueRecords === 2 && firstGroup?.representativeRecord.id === "read2",
          expected: "2 unique; read2 selected for duplicated ACGT",
          observed: `${result.summary.uniqueRecords} unique; representative=${firstGroup?.representativeRecord.id || "none"}`
        };
      }
    },
    {
      // SS-1: reverseComplement must not map unknown characters to "N" --
      // that made it non-involutive and let canonicalizeForReverseComplement
      // silently merge genuinely different sequences ("TTTX" and "TTTZ").
      name: "unknown characters are preserved (not merged) in RC canonicalization",
      run: () => {
        const involution = reverseComplement(reverseComplement("ATGCU*X1", "DNA"), "DNA") === "ATGCU*X1";
        const parsed = parseFasta(testFixtures.unknown_char_rc_test);
        const result = dedupeRecords(parsed.records, baseOptions({ sequenceType: "DNA", reverseComplement: true }));
        const pass = involution && result.summary.uniqueRecords === 3;
        return {
          pass,
          expected: "reverseComplement is an involution even with unknown chars; TTTX/TTTZ/TTTA all stay distinct (3 unique)",
          observed: `involution=${involution}; uniqueRecords=${result.summary.uniqueRecords}`
        };
      }
    },
    {
      // SS-2: Math.min(...array)/Math.max(...array) crashes with
      // "RangeError: Maximum call stack size exceeded" at roughly 125-130k
      // elements (an engine argument-count limit). 200,000 records is
      // comfortably past that threshold and inside the amplicon-dereplication
      // use case the README advertises.
      name: "200,000-record input does not crash (spread-operator min/max)",
      run: () => {
        const N = 200000;
        const parsed = parseFasta(makeSyntheticFasta(N));
        const parserMinMaxOk = parsed.stats.minLength === 1 && parsed.stats.maxLength === 200;
        const result = dedupeRecords(parsed.records, baseOptions({ sequenceType: "DNA" }));
        // Every 200-length block of records has one sequence per length
        // (1..200), so the largest group size is N/200 (all records with the
        // same length collapse into one group in "sequence" mode).
        const expectedLargestGroup = N / 200;
        return {
          pass: parsed.records.length === N && parserMinMaxOk && result.summary.largestGroupSize === expectedLargestGroup,
          expected: `no crash; minLength=1, maxLength=200, largestGroupSize=${expectedLargestGroup}`,
          observed: `records=${parsed.records.length}, minLength=${parsed.stats.minLength}, maxLength=${parsed.stats.maxLength}, largestGroupSize=${result.summary.largestGroupSize}`
        };
      }
    },
    {
      // SS-3: "id" mode groups by identifier alone, so members can hold
      // divergent sequences. That must now produce an explicit engine
      // warning and members_share_sequence: "no" on the duplicate row.
      name: "id mode flags groups whose members' sequences diverge",
      run: () => {
        const parsed = parseFasta(testFixtures.id_mode_divergent_sequence_test);
        const result = dedupeRecords(parsed.records, baseOptions({ mode: "id", sequenceType: "DNA" }));
        const row = result.duplicateRows[0];
        const pass = result.summary.uniqueRecords === 1
          && row?.members_share_sequence === "no"
          && result.warnings.some((w) => w.includes("sequences differ"));
        return {
          pass,
          expected: '1 group; members_share_sequence="no"; a divergence warning',
          observed: `uniqueRecords=${result.summary.uniqueRecords}; members_share_sequence=${row?.members_share_sequence}; warnings=${JSON.stringify(result.warnings)}`
        };
      }
    },
    {
      // SS-5: the mapping table's sequence_length must reflect the
      // NORMALIZED length actually used for comparison, not the raw input
      // length (which can include whitespace stripped before comparing).
      name: "mapping row sequence_length is normalized, not raw",
      run: () => {
        const parsed = parseFasta(testFixtures.normalized_length_whitespace_test);
        const result = dedupeRecords(parsed.records, baseOptions({ sequenceType: "DNA", removeWhitespace: true }));
        const rowA = result.mappingRows.find((r) => r.original_id === "a");
        return {
          pass: rowA?.sequence_length === 4,
          expected: '"AC GT" (raw length 5) normalizes to "ACGT" (length 4)',
          observed: `sequence_length=${rowA?.sequence_length}`
        };
      }
    },
    {
      // SS-4: dedupe_key_hash is now a wider (64-bit-ish, 16 hex char) digest
      // instead of 32-bit FNV-1a, cutting the collision probability at
      // 100,000 groups from ~70% to negligible.
      name: "dedupe_key_hash is a widened (16 hex char) digest",
      run: () => {
        const digest = hashString("sequence:ACGT");
        return {
          pass: /^[0-9a-f]{16}$/.test(digest),
          expected: "16 lowercase hex characters",
          observed: digest
        };
      }
    }
  ];

  tests.push(
    {
      name: "FASTQ: blank lines between records lose and invent nothing",
      run: () => {
        const p = parseFastq("\n@r1\nACGT\n+\nIIII\n\n@r2\nTTTT\n+\n@III\n@r3\nGGGG\n+\n@@@@\n\n");
        const z = parseFastq("@e\n\n+\n\n@r\nAC\n+\nII\n");
        const seen = p.records.map((r) => `${r.id}:${r.sequence}`).join(",");
        return {
          pass: !p.errors.length && seen === "r1:ACGT,r2:TTTT,r3:GGGG" && z.records.length === 2,
          expected: "r1:ACGT,r2:TTTT,r3:GGGG; zero-length read kept",
          observed: `${seen}; ${z.records.length}`
        };
      }
    },
    {
      name: "FASTQ: spaces inside sequence and quality lines are not bases or scores",
      run: () => {
        const p = parseFastq("@q\nAC GT\n+\nII II\n");
        const r = p.records[0];
        const seen = r ? `${r.sequence}/${r.quality}/${r.rawSequenceLength}/Q${r.meanQuality}` : "none";
        return { pass: seen === "ACGT/IIII/4/Q40", expected: "ACGT/IIII/4/Q40", observed: seen };
      }
    },
    {
      name: "FASTQ: wrapped or mismatched records are refused, a truncated tail is dropped with a warning",
      run: () => {
        const wrapped = parseFastq("@r1\nACGT\nACGT\n+\nIIII\nIIII\n");
        const short = parseFastq("@r1\nACGTAC\n+\nIII\n");
        const cut = parseFastq("@r1\nACGT\n+\nIIII\n@r2\nTT\n");
        return {
          pass: wrapped.errors[0]?.includes("Line 3") && short.errors[0]?.includes('"r1"')
            && !cut.errors.length && cut.records.length === 1 && cut.warnings[0]?.includes("dropped"),
          expected: "two errors naming line/record; one warning",
          observed: JSON.stringify([wrapped.errors, short.errors, cut.warnings])
        };
      }
    },
    {
      name: "CR-only line endings are read as lines",
      run: () => {
        const fa = parseFasta(">a\rACGT\r>b\rGG\r");
        const fq = parseFastq("@a\rAC\r+\rII\r");
        const seen = fa.records.map((r) => r.sequence).join(",");
        return { pass: seen === "ACGT,GG" && fq.records[0]?.sequence === "AC", expected: "ACGT,GG and AC", observed: seen };
      }
    }
  );

  tests.push(
    {
      name: "match_orientation is relative to the exported representative",
      run: () => {
        const parsed = parseFasta(">rep\nGCATT\n>same\nGCATT\n>rc\nAATGC\n>single\nTTTTG\n>pal\nACGT\n>pal2\nacgt\n");
        const result = dedupeRecords(parsed.records, baseOptions({ reverseComplement: true }));
        const seen = result.mappingRows.map((r) => `${r.original_id}=${r.match_orientation === "forward" ? "F" : "R"}`).join(" ");

        let state = 12345;
        const next = (n) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); };
        const bases = Array.from({ length: 40 }, () => Array.from({ length: 3 + next(6) }, () => "ACGT"[next(4)]).join(""));
        const text = Array.from({ length: 300 }, (_, i) => {
          const s = bases[next(bases.length)];
          return `>r${i}\n${next(2) ? reverseComplement(s, "DNA") : s}\n`;
        }).join("");
        const random = parseFasta(text);
        const consistent = dedupeRecords(random.records, baseOptions({ reverseComplement: true })).groups.every((g) => g.members.every((m) => {
          const s = random.records[m.originalIndex].sequence;
          return (m.matchOrientation === "forward" ? s : reverseComplement(s, "DNA")) === g.representativeSequence;
        }));
        return {
          pass: seen === "rep=F same=F rc=R single=F pal=F pal2=F" && consistent,
          expected: "rep=F same=F rc=R single=F pal=F pal2=F; flipping by the column reproduces the representative",
          observed: `${seen}; consistent=${consistent}`
        };
      }
    },
    {
      name: "whitespace removed for comparison is not exported",
      run: () => {
        const parsed = parseFasta(">a\nACGTA\n>b\nA C G T A\n");
        const g = dedupeRecords(parsed.records, baseOptions({ representativeRule: "longest_sequence" })).groups[0];
        const kept = dedupeRecords(parsed.records, baseOptions({ representativeRule: "longest_sequence", removeWhitespace: false }));
        const row = dedupeRecords(parsed.records, baseOptions()).countRows[0];
        return {
          pass: g.representativeRecord.id === "a" && g.representativeSequence === "ACGTA" && row.representative_length === 5
            && row.group_id === "group_000001" && kept.groups.length === 2,
          expected: "first of equal lengths, ACGTA, length 5, group_id; unchanged when the option is off",
          observed: `${g.representativeRecord.id} ${g.representativeSequence} ${row.representative_length} ${row.group_id} ${kept.groups.length}`
        };
      }
    },
    {
      name: "methods text states only what ran",
      run: () => {
        const parsed = parseFasta(">a x\nAC-GT\n>a y\nACGT\n");
        const text = (o) => {
          const options = baseOptions(o);
          return generateMethodsParagraph(options, dedupeRecords(parsed.records, options).summary);
        };
        const q = text({ representativeRule: "highest_mean_quality" });
        const id = text({ mode: "id", reverseComplement: true });
        const gaps = text({ removeGaps: true });
        const renamed = text({ representativeRule: "rename" });
        const pass = !q.includes("Phred") && q.includes("first occurrence of each unique sequence")
          && !id.includes("Reverse") && id.includes("first occurrence of each unique identifier")
          && gaps.includes("(- and .) were removed") && renamed.includes("representative and renamed")
          && ![q, id, gaps, renamed].some((t) => t.includes("as the representative rule"));
        return { pass, expected: "no Phred claim on FASTA, no RC claim in ID mode, gaps stated", observed: `${q} | ${id}` };
      }
    }
  );

  tests.push(
    {
      name: "FASTQ reports say whitespace was removed, whatever the setting",
      run: () => {
        const parsed = parseFastq("@q\nAC GT\n+\nII II\n@r\nACGT\n+\nIIII\n");
        const settings = baseOptions({ format: "FASTQ", removeWhitespace: false });
        const result = dedupeRecords(parsed.records, settings);
        const methods = generateMethodsParagraph(settings, result.summary);
        const report = generateSummaryReport({ settings, summary: result.summary });
        const line = report.split("\n").find((l) => l.startsWith("Whitespace handling"));
        return {
          pass: result.summary.uniqueRecords === 1 && result.summary.removeWhitespace === true
            && methods.includes("internal whitespace was removed") && !methods.includes("whitespace was kept")
            && line === "Whitespace handling: remove internal whitespace (always, for FASTQ)",
          expected: "1 unique; summary, methods and report say whitespace was removed",
          observed: `${result.summary.uniqueRecords} unique; ${result.summary.removeWhitespace}; ${line}; ${methods}`
        };
      }
    }
  );

  tests.push(
    {
      name: "FASTQ: trailing blank lines do not turn a truncated last record into an error",
      run: () => {
        const head = "@r1\nACGT\n+\nIIII\n";
        const read = (tail) => {
          const p = parseFastq(head + tail);
          return p.errors.length ? "refused" : `${p.records.map((r) => `${r.id}:${r.sequence}`).join(",")}${p.warnings.some((w) => w.includes("dropped")) ? " dropped" : ""}`;
        };
        const tails = [
          "@r2\nTT\n\n\n", "@r2\nTT\n\n\n\n", "@r2\nTT\n+\n\n\n",
          "@e\n\n+\n\n", "@e\n\n+\n\n\n\n",
          "@r2\nTTTT\n+\nII\n\n\n"
        ];
        const seen = tails.map(read).join(" | ");
        const expected = "r1:ACGT dropped | r1:ACGT dropped | r1:ACGT dropped | r1:ACGT,e: | r1:ACGT,e: | refused";
        return { pass: seen === expected, expected, observed: seen };
      }
    }
  );

  return tests.map((test) => {
    try {
      const outcome = test.run();
      return { name: test.name, ...outcome };
    } catch (error) {
      return { name: test.name, pass: false, expected: "no exception", observed: error.message };
    }
  });
}

function baseOptions(overrides = {}) {
  return {
    format: "FASTA",
    mode: "sequence",
    caseSensitive: false,
    removeWhitespace: true,
    removeGaps: false,
    sequenceType: "DNA",
    reverseComplement: false,
    representativeRule: "first",
    renamePrefix: "rep_",
    preserveOriginalHeader: true,
    fastaLineWrap: 60,
    ...overrides
  };
}

function expectSummary(result, expected) {
  const observed = result.summary;
  const pass = Object.entries(expected).every(([key, value]) => observed[key] === value);
  return {
    pass,
    expected: JSON.stringify(expected),
    observed: JSON.stringify({
      inputRecords: observed.inputRecords,
      uniqueRecords: observed.uniqueRecords,
      duplicateRecordsCollapsed: observed.duplicateRecordsCollapsed
    })
  };
}
