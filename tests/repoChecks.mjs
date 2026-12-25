// Checks that need the files on disk (the browser test list in validationTests.js
// cannot read them). Run by `npm test`.
import { readFileSync } from "node:fs";
import { APP_VERSION } from "../sequenceUtils.js";
import { parseFasta } from "../fastaParser.js";
import { dedupeRecords } from "../dedupeEngine.js";
import { generateMethodsParagraph } from "../reportGenerator.js";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const [readme, css, html, blog, pkg, cff, app] = ["README.md", "styles.css", "index.html", "blog.html", "package.json", "CITATION.cff", "app.js"].map(read);
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      ${detail}`}`);
  if (!ok) failed += 1;
};

check("every version string agrees with APP_VERSION",
  JSON.parse(pkg).version === APP_VERSION
  && cff.includes(`version: "${APP_VERSION}"`)
  && html.includes(`SeqSieve v${APP_VERSION}<`)
  && blog.includes(`<span>SeqSieve v${APP_VERSION}</span>`)
  && [...readme.matchAll(/SeqSieve v(\d+\.\d+\.\d+)/g)].every((m) => m[1] === APP_VERSION),
  APP_VERSION);

const example = (sequences, options) => {
  const settings = { format: "FASTA", mode: "sequence", removeWhitespace: true, representativeRule: "first", ...options };
  return generateMethodsParagraph(settings, dedupeRecords(parseFasta(sequences).records, settings).summary);
};
check("README methods examples are what the generator writes",
  readme.includes(`> ${example(">a\nMKTLLV\n", { sequenceType: "Protein" })}\n`)
  && readme.includes(`> ${example(">a\nACGT\n", { sequenceType: "DNA", reverseComplement: true })}\n`),
  example(">a\nACGT\n", { sequenceType: "DNA", reverseComplement: true }));

check("result bars are block elements (an inline span ignores its width)",
  /\.viz-track,\s*\.viz-fill\s*\{\s*display:\s*block;/.test(css));

check("every element id app.js looks up exists in index.html",
  [...app.matchAll(/\$\("#([A-Za-z]+)"\)/g)].every((m) => html.includes(`id="${m[1]}"`)),
  [...app.matchAll(/\$\("#([A-Za-z]+)"\)/g)].map((m) => m[1]).filter((id) => !html.includes(`id="${id}"`)).join(", "));

// SEQ-R1-02: everything that names or describes a result must read the snapshot
// taken when it was run, never the live input fields.
const body = (name) => {
  const start = app.indexOf(`function ${name}(`);
  if (start < 0) return "";
  const end = app.indexOf("\n}\n", start);
  return app.slice(start, end);
};
check("results are named and described by the input they came from",
  ["renderPreview", "completeAnalysis", "handleExport", "handleCopy"].every((name) => body(name) && !body(name).includes("state.inputMeta"))
  && ["setFile", "handlePasteInput"].every((name) => body(name).includes("invalidateResults()"))
  && body("runAnalysis").includes("state.result = null"));

// SEQ-R1-16: the error message is an alert next to the button.
const alertAt = html.indexOf('id="runError"');
check("errors are written to an alert beside the Deduplicate button",
  /id="runError"[^>]*role="alert"/.test(html) && alertAt > html.indexOf('id="dedupeButton"') && alertAt < html.indexOf('id="previewContent"')
  && body("showMessage").includes("elements.runError.textContent = message") && body("showError").includes("showMessage(message)"));

process.exit(failed ? 1 : 0);
