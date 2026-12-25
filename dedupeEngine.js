import {
  canonicalizeForReverseComplement,
  hashString,
  normalizeSequence,
  normalizeType,
  reverseComplement,
  validateAlphabet
} from "./sequenceUtils.js";

export function dedupeRecords(records = [], options = {}) {
  const start = performance.now();
  const warnings = [];
  const groupsByKey = new Map();
  const mode = options.mode || "sequence";
  const format = options.format || "FASTA";
  const sequenceType = options.sequenceType || "Mixed/Unknown";
  const rcApplies = options.reverseComplement && (sequenceType === "DNA" || sequenceType === "RNA");
  const rcAllowed = Boolean(rcApplies && mode !== "id");
  const requestedRule = options.representativeRule || "first";
  const effectiveRule = requestedRule === "highest_mean_quality" && format !== "FASTQ" ? "first" : requestedRule;
  const stripSpaces = options.removeWhitespace !== false;

  if (rcApplies && mode === "id") {
    warnings.push("Reverse-complement matching is not used in sequence ID mode: records are grouped by identifier alone.");
  }
  if (options.reverseComplement && !rcApplies) {
    warnings.push("Reverse-complement matching was requested but only applies to DNA/RNA records; it was not used.");
  }
  if (format !== "FASTQ" && options.representativeRule === "highest_mean_quality") {
    warnings.push("Highest mean quality representative selection applies only to FASTQ; first occurrence was used.");
  }

  records.forEach((record) => {
    const alphabetWarnings = normalizeType(sequenceType) ? validateAlphabet(record.sequence, sequenceType) : [];
    alphabetWarnings.forEach((warning) => warnings.push(`Record ${record.index + 1} (${record.id}): ${warning}`));

    const normalized = normalizeSequence(record.sequence, options);
    let comparisonSequence = normalized;
    if (rcAllowed) {
      comparisonSequence = canonicalizeForReverseComplement(normalized, sequenceType).canonicalSequence;
    }

    const key = makeKey(record, comparisonSequence, mode);
    if (!groupsByKey.has(key)) {
      groupsByKey.set(key, {
        key,
        keyHash: hashString(key),
        records: [],
        // Normalized (comparison) sequence per member, keyed by original
        // index. In "sequence"/"record" mode every member's comparisonSequence
        // is the key itself; in "id" mode members can genuinely differ (SS-3),
        // so this is tracked per-member rather than assumed uniform.
        memberNormalizedSequences: new Map(),
        normalizedLength: comparisonSequence.length
      });
    }
    const group = groupsByKey.get(key);
    group.records.push(record);
    group.memberNormalizedSequences.set(record.index, normalized);
  });

  const groups = [...groupsByKey.values()].map((group, index) => {
    const representativeRecord = selectRepresentative(group.records, options, format);
    // Whitespace removed for comparison must not come back in the output.
    const representativeSequence = stripSpaces
      ? representativeRecord.sequence.replace(/\s+/g, "")
      : representativeRecord.sequence;
    const representativeNormalized = group.memberNormalizedSequences.get(representativeRecord.index);
    // Orientation is relative to the exported representative: a member is
    // "reverse_complement" when it must be flipped to read like it.
    const orientationOf = (record) => (rcAllowed && group.memberNormalizedSequences.get(record.index) !== representativeNormalized
      ? "reverse_complement"
      : "forward");
    const rename = options.representativeRule === "rename";
    const representativeId = rename ? `${options.renamePrefix || "rep_"}${String(index + 1).padStart(6, "0")}` : representativeRecord.id;
    const representativeHeader = rename
      ? `${representativeId} count=${group.records.length} original_representative=${representativeRecord.id}`
      : representativeRecord.header;

    // In "id" mode, members are grouped by identifier alone, so their
    // sequences may genuinely diverge (SS-3) -- e.g. two records that share an
    // id but were edited independently. Flag it explicitly rather than
    // silently keeping only the representative's sequence.
    const normalizedSequences = group.records.map((record) => group.memberNormalizedSequences.get(record.index));
    const membersShareSequence = normalizedSequences.every((seq) => seq === normalizedSequences[0]);
    if (mode === "id" && !membersShareSequence) {
      warnings.push(`Group ${group.key.replace(/^id:/, "")} (mode "id"): ${group.records.length} records share identifier "${representativeRecord.id}" but their sequences differ; only "${representativeRecord.id}" (index ${representativeRecord.index + 1}) was kept.`);
    }

    const members = group.records.map((record) => ({
      originalIndex: record.index,
      originalId: record.id,
      originalHeader: record.header,
      sequenceLength: record.sequence.length,
      normalizedLength: (group.memberNormalizedSequences.get(record.index) || "").length,
      matchOrientation: orientationOf(record),
      isRepresentative: record.index === representativeRecord.index,
      meanQuality: record.meanQuality ?? ""
    }));

    return {
      groupId: `group_${String(index + 1).padStart(6, "0")}`,
      key: group.key,
      keyHash: group.keyHash,
      representativeRecord,
      representativeId,
      representativeHeader,
      representativeSequence,
      representativeQuality: representativeRecord.quality || "",
      count: group.records.length,
      normalizedLength: group.normalizedLength,
      membersShareSequence,
      members
    };
  });

  const mappingRows = groups.flatMap((group) => group.members.map((member) => ({
    original_index: member.originalIndex + 1,
    original_id: member.originalId,
    original_header: member.originalHeader,
    representative_id: group.representativeId,
    representative_header: group.representativeHeader,
    group_id: group.groupId,
    // The normalized length actually used for comparison (SS-5), not the raw
    // input length -- these can differ once whitespace/gap/case options strip
    // characters before comparison.
    sequence_length: member.normalizedLength,
    match_orientation: member.matchOrientation,
    is_representative: member.isRepresentative ? "yes" : "no",
    dedupe_key_hash: group.keyHash,
    count_for_representative: group.count,
    mean_quality: member.meanQuality
  })));

  const duplicateRows = groups.map((group) => ({
    group_id: group.groupId,
    representative_id: group.representativeId,
    count: group.count,
    member_ids: group.members.map((member) => member.originalId).join(";"),
    member_headers: group.members.map((member) => member.originalHeader).join(" || "),
    normalized_length: group.normalizedLength,
    members_share_sequence: group.membersShareSequence ? "yes" : "no"
  }));

  const countRows = groups.map((group) => ({
    representative_id: group.representativeId,
    count: group.count,
    representative_length: group.representativeSequence.length,
    representative_header: group.representativeHeader,
    group_id: group.groupId
  }));

  const runtimeMs = performance.now() - start;
  const duplicateRecordsCollapsed = records.length - groups.length;

  return {
    groups,
    representatives: groups.map((group) => group.representativeRecord),
    mappingRows,
    duplicateRows,
    countRows,
    warnings,
    summary: {
      inputRecords: records.length,
      uniqueRecords: groups.length,
      duplicateRecordsCollapsed,
      percentRedundancy: records.length ? (duplicateRecordsCollapsed / records.length) * 100 : 0,
      largestGroupSize: groups.length ? groups.reduce((m, group) => (group.count > m ? group.count : m), 0) : 0,
      dedupeMode: mode,
      representativeRule: options.representativeRule,
      reverseComplementUsed: rcAllowed,
      effectiveRepresentativeRule: effectiveRule,
      caseSensitive: Boolean(options.caseSensitive),
      // What ran: the FASTQ reader strips whitespace whatever the setting says.
      removeWhitespace: stripSpaces || format === "FASTQ",
      removeGaps: Boolean(options.removeGaps),
      sequenceType,
      format,
      runtimeMs
    }
  };
}

function makeKey(record, comparisonSequence, mode) {
  if (mode === "id") return `id:${record.id}`;
  if (mode === "record") return `record:${record.id}\u001f${comparisonSequence}`;
  return `sequence:${comparisonSequence}`;
}

function selectRepresentative(records, options, format) {
  const rule = options.representativeRule || "first";
  if (rule === "longest_sequence") {
    const length = options.removeWhitespace !== false
      ? (record) => record.sequence.replace(/\s+/g, "").length
      : (record) => record.sequence.length;
    return [...records].sort((a, b) => length(b) - length(a) || a.index - b.index)[0];
  }
  if (rule === "longest_header") {
    return [...records].sort((a, b) => b.header.length - a.header.length || a.index - b.index)[0];
  }
  if (rule === "highest_mean_quality" && format === "FASTQ") {
    return [...records].sort((a, b) => (b.meanQuality || 0) - (a.meanQuality || 0) || a.index - b.index)[0];
  }
  return records[0];
}
