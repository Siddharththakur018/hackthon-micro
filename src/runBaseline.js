import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, positiveInteger } from "./cli.js";
import { generateText, sleep, stripMarkdownFences, tokenSummary } from "./gemini.js";

const BASELINE_PROMPT = `Clean this CSV. Fix formatting, standardise values, remove duplicates, and correct any values that are clearly wrong. Return ONLY the cleaned CSV — no commentary, no markdown fences. Keep every column and keep txn_id unchanged.`;

export async function runBaselineCase(caseNumber) {
  const inputPath = `data/messy_case${caseNumber}.csv`;
  if (!fs.existsSync(inputPath)) throw new Error(`${inputPath} does not exist. Run npm run generate first.`);
  fs.mkdirSync("results", { recursive: true });
  const started = performance.now();
  const rawCsv = fs.readFileSync(inputPath, "utf8");
  const response = await generateText({
    prompt: `${BASELINE_PROMPT}\n\n${rawCsv}`,
    thinkingBudget: 0,
  });
  const outputPath = `results/baseline_case${caseNumber}.csv`;
  const text = stripMarkdownFences(response.text);
  fs.writeFileSync(outputPath, `${text.replace(/\r\n/g, "\n").replace(/\n?$/, "\n")}`, "utf8");
  const meta = {
    case: caseNumber,
    model: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
    elapsed_seconds: Number(((performance.now() - started) / 1000).toFixed(3)),
    ...tokenSummary(response.usage),
  };
  fs.writeFileSync(`results/baseline_case${caseNumber}.meta`, `${JSON.stringify(meta, null, 2)}\n`);
  return { outputPath, meta };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  const selected = args.case ? positiveInteger(args.case, 1, "--case") : null;
  const cases = selected ? [selected] : Array.from({ length: 10 }, (_, index) => index + 1);
  for (let index = 0; index < cases.length; index += 1) {
    const caseNumber = cases[index];
    try {
      const result = await runBaselineCase(caseNumber);
      console.log(`Baseline case ${caseNumber}: ${result.outputPath} (${result.meta.elapsed_seconds}s)`);
    } catch (error) {
      console.error(`Baseline case ${caseNumber} failed after retries: ${error.message}`);
    }
    if (index < cases.length - 1) await sleep(5000);
  }
}
