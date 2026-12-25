import { parseHeader } from "./sequenceUtils.js";

export function parseFastq(text) {
  const warnings = [];
  const errors = [];
  const records = [];
  const lines = String(text ?? "").replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop(); // final newline
  const idCounts = new Map();
  const fail = (message) => errors.push(`${message} Wrapped or damaged FASTQ is not read; provide one line each for header, sequence, +, and quality.`);

  // Records are four lines. Blank lines are skipped only where a header is
  // expected (a zero-length read has blank sequence and quality lines). A record
  // that fails any check rejects the whole input: guessing where the next one
  // starts invents reads. SeqDedupe's parse_fastq applies the same rules.
  let last = lines.length - 1; // last line that is not blank
  while (last >= 0 && lines[last].trim() === "") last -= 1;
  let i = 0;
  while (i < lines.length) {
    const headerLine = lines[i];
    if (headerLine.trim() === "") { i += 1; continue; }
    // A tail with fewer than four lines before the trailing blank lines is an
    // incomplete record. The exception is a zero-length read, whose own
    // sequence and quality lines are blank.
    const emptyRead = i + 3 < lines.length && lines[i + 1].trim() === ""
      && lines[i + 2].startsWith("+") && lines[i + 3].trim() === "";
    if (i + 3 >= lines.length || (i + 3 > last && !emptyRead)) {
      warnings.push(`Line ${i + 1}: the last ${last - i + 1} line(s) do not form a complete FASTQ record (the file ends before its four lines are filled) and were dropped.`);
      break;
    }
    const startLine = i + 1;
    const [sequenceLine, plusLine, qualityLine] = [lines[i + 1], lines[i + 2], lines[i + 3]];
    if (!headerLine.startsWith("@")) {
      fail(`Line ${startLine}: expected a FASTQ header starting with "@" (record ${records.length + 1}).`);
      break;
    }
    const parsed = parseHeader(headerLine, "@");
    const id = parsed.id || `read_${records.length + 1}`;
    if (!plusLine.startsWith("+")) {
      fail(`Line ${startLine + 2}: expected the "+" line of record ${records.length + 1} ("${id}").`);
      break;
    }
    const sequence = sequenceLine.replace(/\s+/g, "");
    const quality = qualityLine.replace(/\s+/g, "");
    if (sequence.length !== quality.length) {
      fail(`Line ${startLine + 3}: record ${records.length + 1} ("${id}") has ${sequence.length} bases but ${quality.length} quality characters.`);
      break;
    }
    const recordWarnings = parsed.id ? [] : ["Header has no parsed ID"];
    const record = {
      index: records.length,
      id,
      header: parsed.header || id,
      description: parsed.description,
      sequence,
      rawSequenceLength: sequence.length,
      plusLine,
      quality,
      meanQuality: meanPhred33(quality),
      startLine,
      endLine: startLine + 3,
      warnings: recordWarnings
    };

    recordWarnings.forEach((warning) => warnings.push(`Line ${startLine}: ${warning} for "${record.id}".`));
    records.push(record);
    idCounts.set(record.id, (idCounts.get(record.id) || 0) + 1);
    i += 4;
  }

  const duplicateIds = [...idCounts.entries()].filter(([, count]) => count > 1);
  duplicateIds.forEach(([id, count]) => warnings.push(`Duplicate ID "${id}" appears ${count} times.`));

  if (!records.length && !errors.length) errors.push("No valid FASTQ records were found.");
  const lengths = records.map((record) => record.rawSequenceLength);

  return {
    format: "FASTQ",
    records,
    warnings,
    errors,
    stats: {
      totalRecords: records.length,
      emptyRecords: records.filter((record) => record.rawSequenceLength === 0).length,
      duplicateIds: duplicateIds.length,
      minLength: lengths.length ? lengths.reduce((m, v) => (v < m ? v : m), Infinity) : 0,
      maxLength: lengths.length ? lengths.reduce((m, v) => (v > m ? v : m), -Infinity) : 0,
      meanLength: lengths.length ? lengths.reduce((sum, value) => sum + value, 0) / lengths.length : 0
    }
  };
}

function meanPhred33(quality) {
  if (!quality.length) return 0;
  let total = 0;
  for (const char of quality) total += Math.max(0, char.charCodeAt(0) - 33);
  return total / quality.length;
}
