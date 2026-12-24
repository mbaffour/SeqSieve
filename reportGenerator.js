import { APP_VERSION } from "./sequenceUtils.js";

export function generateMethodsParagraph(settings, summary) {
  const format = summary?.format || settings.format || "FASTA";
  const type = summary?.sequenceType || settings.sequenceType;
  const mode = summary?.dedupeMode || settings.mode || "sequence";
  const rule = summary?.effectiveRepresentativeRule || settings.representativeRule || "first";
  const clauses = [];

  const subject = format === "FASTQ" ? "FASTQ records"
    : type === "Protein" ? "Protein sequences"
      : type === "DNA" || type === "RNA" ? `${type} sequences` : "Sequences";
  clauses.push(`${subject} were deduplicated by exact ${labelMode(mode)} using SeqSieve v${APP_VERSION}.`);

  if (mode !== "id") {
    const caseSensitive = summary?.caseSensitive ?? Boolean(settings.caseSensitive);
    const spaces = summary?.removeWhitespace ?? settings.removeWhitespace !== false;
    const gaps = summary?.removeGaps ?? Boolean(settings.removeGaps);
    clauses.push(`For comparison, letter case was ${caseSensitive ? "respected" : "ignored"}, internal whitespace was ${spaces ? "removed" : "kept"}, and gap characters (- and .) were ${gaps ? "removed" : "kept"}.`);
  }

  if (summary?.reverseComplementUsed) {
    clauses.push("Reverse-complement-aware matching was enabled, and selected representative sequences were retained in their original orientation.");
  }

  clauses.push(labelRepresentative(rule, mode));
  clauses.push("Original identifiers, full headers, duplicate group membership, and counts were preserved in mapping, duplicate-group, and count tables for downstream interpretation.");

  if (format === "FASTQ") {
    clauses.push("Because deduplication can alter apparent read abundance, count tables should be retained and interpreted alongside deduplicated outputs.");
  }

  return clauses.join(" ");
}

export function generateSummaryReport({ settings, summary, warnings = [], inputMeta = {}, methodsParagraph }) {
  const lines = [
    "SeqSieve Summary Report",
    `Version: ${APP_VERSION}`,
    `Generated: ${new Date().toISOString()}`,
    "",
    "Input",
    `File name: ${inputMeta.name || "demo_or_pasted_input"}`,
    `File size: ${inputMeta.sizeLabel || inputMeta.size || "unknown"}`,
    `Format: ${summary.format}`,
    `Sequence type: ${summary.sequenceType}`,
    "",
    "Settings",
    `Deduplication mode: ${summary.dedupeMode}`,
    `Case handling: ${settings.caseSensitive ? "case-sensitive" : "case-insensitive"}`,
    `Whitespace handling: ${summary.format === "FASTQ" ? "remove internal whitespace (always, for FASTQ)" : settings.removeWhitespace ? "remove internal whitespace" : "preserve whitespace"}`,
    `Gap handling: ${settings.removeGaps ? "remove gaps" : "preserve gaps"}`,
    `Reverse complement mode: ${summary.reverseComplementUsed ? "enabled" : "disabled"}`,
    `Representative rule: ${summary.effectiveRepresentativeRule}${summary.effectiveRepresentativeRule === settings.representativeRule ? "" : ` (requested ${settings.representativeRule}, which needs FASTQ)`}`,
    "",
    "Results",
    `Input records: ${summary.inputRecords}`,
    `Unique records: ${summary.uniqueRecords}`,
    `Duplicate records collapsed: ${summary.duplicateRecordsCollapsed}`,
    `Percent redundancy: ${summary.percentRedundancy.toFixed(2)}%`,
    `Largest duplicate group: ${summary.largestGroupSize}`,
    `Runtime: ${summary.runtimeMs.toFixed(1)} ms`,
    "",
    "Methods-ready paragraph",
    methodsParagraph || generateMethodsParagraph(settings, summary),
    "",
    "Warnings"
  ];

  if (warnings.length) warnings.forEach((warning) => lines.push(`- ${warning}`));
  else lines.push("- No warnings reported.");
  return `${lines.join("\n")}\n`;
}

function labelMode(mode) {
  if (mode === "id") return "sequence identifier (the first word of the header)";
  if (mode === "record") return "full record identity, defined as identifier plus sequence,";
  return "sequence identity";
}

function labelRepresentative(rule, mode) {
  const each = mode === "id" ? "identifier" : mode === "record" ? "record" : "sequence";
  const first = `The first occurrence of each unique ${each} was retained as the representative`;
  if (rule === "longest_sequence") return "The longest sequence in each duplicate group was retained as the representative (ties: first occurrence).";
  if (rule === "longest_header") return "The record with the longest header in each duplicate group was retained as the representative (ties: first occurrence).";
  if (rule === "highest_mean_quality") return "The read with the highest mean Phred+33 quality score in each duplicate group was retained as the representative (ties: first occurrence).";
  if (rule === "rename") return `${first} and renamed with a deterministic prefix.`;
  return `${first}.`;
}
