import fs from "node:fs";
import { scoreRepair } from "./score.js";

function readJson(filePath) {
  return fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {};
}

function scoreIfPresent(outputPath, truthPath) {
  if (!fs.existsSync(outputPath) || !fs.existsSync(truthPath)) return null;
  try {
    return scoreRepair(outputPath, truthPath);
  } catch (error) {
    return { score: 0, fixed: 0, total: 0, fabricated_values: 0, error: error.message };
  }
}

const rows = [];
for (let caseNumber = 1; caseNumber <= 10; caseNumber += 1) {
  const truthPath = `data/truth_case${caseNumber}.json`;
  const baseline = scoreIfPresent(`results/baseline_case${caseNumber}.csv`, truthPath);
  const agent = scoreIfPresent(`results/agent_case${caseNumber}.csv`, truthPath);
  if (!baseline && !agent) continue;
  const baselineMeta = readJson(`results/baseline_case${caseNumber}.meta`);
  const agentMeta = readJson(`results/agent_case${caseNumber}.meta`);
  rows.push({ caseNumber, baseline, agent, baselineMeta, agentMeta });
  if (baseline) fs.writeFileSync(`results/baseline_case${caseNumber}.score.json`, `${JSON.stringify(baseline, null, 2)}\n`);
  if (agent) fs.writeFileSync(`results/agent_case${caseNumber}.score.json`, `${JSON.stringify(agent, null, 2)}\n`);
}

function average(values) {
  const present = values.filter((value) => Number.isFinite(value));
  return present.length ? present.reduce((sum, value) => sum + value, 0) / present.length : null;
}

function format(value, digits = 3) {
  return Number.isFinite(value) ? value.toFixed(digits) : "—";
}

const baselineAverage = average(rows.map((row) => row.baseline?.score));
const agentAverage = average(rows.map((row) => row.agent?.score));
const baselineSeconds = average(rows.map((row) => row.baselineMeta.elapsed_seconds));
const agentSeconds = average(rows.map((row) => row.agentMeta.elapsed_seconds));
const baselineTokens = rows.reduce((sum, row) => sum + (row.baselineMeta.total_tokens ?? 0), 0);
const agentTokens = rows.reduce((sum, row) => sum + (row.agentMeta.total_tokens ?? 0), 0);
const lines = [
  "# Experiment Summary",
  "",
  "Primary metric: fraction of known corruptions repaired exactly.",
  "",
  "| Case | Baseline score | Agent score | Change | Baseline preservation | Agent preservation | Baseline fabricated | Agent fabricated | Agent rounds |",
  "|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
];
for (const row of rows) {
  const change = row.baseline && row.agent ? row.agent.score - row.baseline.score : null;
  lines.push(`| ${row.caseNumber} | ${format(row.baseline?.score)} | ${format(row.agent?.score)} | ${format(change)} | ${format(row.baseline?.preservation_rate)} | ${format(row.agent?.preservation_rate)} | ${row.baseline?.fabricated_values ?? "—"} | ${row.agent?.fabricated_values ?? "—"} | ${row.agentMeta.rounds ?? "—"} |`);
}
lines.push("");
lines.push(`**Baseline average:** ${format(baselineAverage)}`);
lines.push(`**Agent average:** ${format(agentAverage)}`);
lines.push(`**Absolute improvement:** ${format(agentAverage !== null && baselineAverage !== null ? agentAverage - baselineAverage : null)}`);
lines.push(`**Average baseline runtime:** ${format(baselineSeconds, 1)} seconds`);
lines.push(`**Average agent runtime:** ${format(agentSeconds, 1)} seconds`);
lines.push(`**Recorded baseline tokens:** ${baselineTokens || "—"}`);
lines.push(`**Recorded agent tokens:** ${agentTokens || "—"}`);
lines.push("");
lines.push("Cases 2 and 7 deliberately contain more cross-row unit errors.");
if (rows.length === 0) lines.push("No completed experiment outputs were found yet.");

fs.mkdirSync("results", { recursive: true });
fs.writeFileSync("results/summary.md", `${lines.join("\n")}\n`);
console.log(`Wrote results/summary.md from ${rows.length} completed case(s)`);
