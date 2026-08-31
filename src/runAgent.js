import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs, positiveInteger } from "./cli.js";
import { readCsv } from "./csv.js";
import { generateText, sleep, stripMarkdownFences, tokenSummary } from "./gemini.js";

const SYSTEM = `You repair messy tabular data by writing JavaScript, never by rewriting the
data yourself.

- Output ONLY a complete Node script. No prose, no markdown fences.
- Use ESM syntax and import Papa as the default export: import Papa from "papaparse".
  require() and named papaparse imports are unavailable.
- Read process.argv[2], write process.argv[3].
- Parse with papaparse: header true, dynamicTyping false, skipEmptyLines true,
  and keep blank cells as empty strings.
- Write with newline "\\n".
- Never alter a cell you have no positive evidence is wrong.
- If a value is destroyed and unrecoverable, leave it EMPTY. Never invent a
  plausible replacement.
- Never hard-code txn_id values or row-specific repairs. Derive general rules.
- Preserve every column and every txn_id.`;

function valueKey(row) {
  return JSON.stringify(Object.values(row));
}

export function profile(csvPath) {
  const rows = readCsv(csvPath);
  const columns = rows[0] ? Object.keys(rows[0]) : [];
  const exactCounts = new Map();
  const txnCounts = new Map();
  for (const row of rows) {
    exactCounts.set(valueKey(row), (exactCounts.get(valueKey(row)) ?? 0) + 1);
    txnCounts.set(row.txn_id, (txnCounts.get(row.txn_id) ?? 0) + 1);
  }
  const exactDuplicates = [...exactCounts.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0);
  const duplicateTxnIds = [...txnCounts.values()].filter((count) => count > 1).length;
  const lines = [
    `Row count: ${rows.length}`,
    `Columns: ${columns.join(", ")}`,
    `Exact duplicate rows: ${exactDuplicates}`,
    `Duplicate txn_id values: ${duplicateTxnIds}`,
  ];
  for (const column of columns) {
    const values = rows.map((row) => row[column] ?? "");
    const unique = [...new Set(values)];
    const numeric = values.filter((value) => value !== "" && Number.isFinite(Number(value))).length;
    lines.push(`\nColumn ${column}:`);
    lines.push(`  unique=${unique.length}; numeric=${numeric}/${values.length}`);
    lines.push(`  samples=${JSON.stringify(unique.slice(0, 6))}`);
    if (unique.length < 25) lines.push(`  all_values=${JSON.stringify(unique)}`);
  }
  return lines.join("\n");
}

function numeric(value) {
  return value !== "" && Number.isFinite(Number(value));
}

export function verify(csvPath) {
  let rows;
  try {
    rows = readCsv(csvPath);
  } catch (error) {
    return [`output CSV could not be parsed: ${error.message}`];
  }
  const issues = [];
  const txnCounts = new Map();
  for (const row of rows) txnCounts.set(row.txn_id, (txnCounts.get(row.txn_id) ?? 0) + 1);
  const duplicateIds = [...txnCounts].filter(([, count]) => count > 1).map(([id]) => id);
  if (duplicateIds.length) issues.push(`duplicate txn_id remaining: ${duplicateIds.join(", ")}`);

  const numericColumns = ["quantity", "unit_price_usd", "weight_kg", "total_usd"];
  for (const row of rows) {
    for (const column of numericColumns) {
      if (!numeric(row[column])) issues.push(`non-numeric ${column} at txn_id ${row.txn_id}: ${JSON.stringify(row[column])}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.order_date)) {
      issues.push(`order_date format invalid at txn_id ${row.txn_id}: ${JSON.stringify(row.order_date)}`);
    }
    if (numeric(row.quantity) && Number(row.quantity) < 0) issues.push(`negative quantity at txn_id ${row.txn_id}`);
    if (numeric(row.quantity) && numeric(row.unit_price_usd) && numeric(row.total_usd)) {
      const expected = Number(row.quantity) * Number(row.unit_price_usd);
      if (Math.abs(Number(row.total_usd) - expected) > 0.05) {
        issues.push(`total_usd mismatch at txn_id ${row.txn_id}`);
      }
    }
  }

  const byProduct = new Map();
  for (const row of rows) {
    if (!numeric(row.weight_kg) || !numeric(row.quantity) || Number(row.quantity) === 0) continue;
    const ratio = Number(row.weight_kg) / Number(row.quantity);
    const list = byProduct.get(row.product) ?? [];
    list.push({ txn_id: row.txn_id, ratio });
    byProduct.set(row.product, list);
  }
  for (const [product, entries] of byProduct) {
    const counts = new Map();
    for (const entry of entries) {
      const bucket = entry.ratio.toFixed(2);
      counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    }
    const mode = Number([...counts].sort((a, b) => b[1] - a[1])[0]?.[0]);
    for (const entry of entries) {
      if (Math.abs(entry.ratio - mode) > 0.01) {
        issues.push(`weight_kg/quantity outlier for ${product} at txn_id ${entry.txn_id}`);
      }
    }
  }
  return [...new Set(issues)];
}

function runScript(scriptPath, inputPath, outputPath) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath, inputPath, outputPath], {
      cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 30000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
  });
}

function scriptPrompt(profileText, feedback) {
  return `Write a complete repair script for the CSV described below. Infer repairs only from strong evidence in the profile and deterministic feedback. The script must be general over all rows; do not embed or emit the dataset.\n\n${profileText || "Profiling is disabled for this experiment."}\n\n${feedback || "No earlier attempt exists."}`;
}

function scriptSafetyIssues(script) {
  const issues = [];
  if (/\brequire\s*\(/.test(script)) issues.push("require() is not available; use ESM imports");
  if (/import\s*\{[^}]+\}\s*from\s*["']papaparse["']/.test(script)) {
    issues.push("papaparse is CommonJS; import its default export as Papa");
  }
  if (/TXN-\d/i.test(script)) issues.push("script embeds txn_id values; derive a general repair rule instead");
  return issues;
}

export async function runAgentCase(caseNumber, { useProfile = true, useVerify = true, maxRounds = 3 } = {}) {
  const inputPath = path.resolve(`data/messy_case${caseNumber}.csv`);
  if (!fs.existsSync(inputPath)) throw new Error(`${inputPath} does not exist. Run npm run generate first.`);
  fs.mkdirSync("results", { recursive: true });
  const trajectory = [];
  const profileText = useProfile ? profile(inputPath) : "";
  if (useProfile) trajectory.push({ step: "profile", content: profileText });
  let feedback = "";
  let successfulOutput = null;
  let successfulScript = "";
  let finalScript = "";
  const usage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
  const started = performance.now();

  for (let round = 1; round <= maxRounds; round += 1) {
    const response = await generateText({ prompt: scriptPrompt(profileText, feedback), systemInstruction: SYSTEM });
    const tokens = tokenSummary(response.usage);
    for (const key of Object.keys(usage)) usage[key] += tokens[key];
    finalScript = stripMarkdownFences(response.text);
    trajectory.push({ step: `script_${round}`, content: finalScript });
    const safetyIssues = scriptSafetyIssues(finalScript);
    if (safetyIssues.length > 0) {
      const report = `Generated script was rejected before execution:\n${safetyIssues.join("\n")}`;
      trajectory.push({ step: `reject_${round}`, content: report });
      feedback = `${feedback}\n\n${report}\nRewrite the complete script without embedding row data.`;
      continue;
    }
    const roundScript = path.resolve(`results/repair_case${caseNumber}_round${round}.js`);
    const roundOutput = path.resolve(`results/agent_case${caseNumber}_round${round}.csv`);
    fs.writeFileSync(roundScript, `${finalScript}\n`);
    const execution = await runScript(roundScript, inputPath, roundOutput);
    if (execution.code !== 0 || !fs.existsSync(roundOutput)) {
      const report = `Script crashed (exit=${execution.code}, signal=${execution.signal ?? "none"}).\nSTDERR:\n${execution.stderr.slice(0, 6000)}`;
      trajectory.push({ step: `crash_${round}`, content: report });
      feedback = `${feedback}\n\n${report}`;
      continue;
    }
    successfulOutput = roundOutput;
    successfulScript = finalScript;
    if (!useVerify) break;
    const issues = verify(roundOutput);
    const report = issues.length ? issues.join("\n") : "No verification issues.";
    trajectory.push({ step: `verify_${round}`, content: report });
    if (issues.length === 0) break;
    feedback = `The previous script ran, but deterministic verification found these issues:\n${report}\nRewrite the complete script. Do not explain the fixes.`;
  }

  const finalOutput = path.resolve(`results/agent_case${caseNumber}.csv`);
  if (successfulOutput) fs.copyFileSync(successfulOutput, finalOutput);
  else fs.copyFileSync(inputPath, finalOutput);
  fs.writeFileSync(`results/repair_case${caseNumber}.js`, `${successfulScript || finalScript}\n`);
  fs.writeFileSync(`results/trajectory_case${caseNumber}.json`, `${JSON.stringify(trajectory, null, 2)}\n`);
  fs.writeFileSync(`results/agent_case${caseNumber}.meta`, `${JSON.stringify({
    case: caseNumber,
    model: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
    elapsed_seconds: Number(((performance.now() - started) / 1000).toFixed(3)),
    rounds: trajectory.filter((item) => item.step.startsWith("script_")).length,
    profile: useProfile,
    verify: useVerify,
    ...usage,
  }, null, 2)}\n`);
  return finalOutput;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  const selected = args.case ? positiveInteger(args.case, 1, "--case") : null;
  const cases = selected ? [selected] : Array.from({ length: 10 }, (_, index) => index + 1);
  const options = {
    useProfile: !args["no-profile"],
    useVerify: !args["no-verify"],
    maxRounds: positiveInteger(args["max-rounds"], 3, "--max-rounds"),
  };
  for (let index = 0; index < cases.length; index += 1) {
    try {
      const output = await runAgentCase(cases[index], options);
      console.log(`Agent case ${cases[index]}: ${output}`);
    } catch (error) {
      console.error(`Agent case ${cases[index]} failed after retries: ${error.message}`);
    }
    if (index < cases.length - 1) await sleep(5000);
  }
}
