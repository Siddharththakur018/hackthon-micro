import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./cli.js";
import { readCsv, writeCsv } from "./csv.js";
import { COLUMNS } from "./makeClean.js";

export function oracleRepair(messyPath, truthPath, outputPath) {
  const truth = JSON.parse(fs.readFileSync(truthPath, "utf8"));
  const duplicateIds = new Set(truth.errors
    .filter((error) => error.type === "duplicate_row")
    .map((error) => error.txn_id));
  const seen = new Set();
  const rows = readCsv(messyPath).filter((row) => {
    if (!duplicateIds.has(row.txn_id)) return true;
    if (seen.has(row.txn_id)) return false;
    seen.add(row.txn_id);
    return true;
  });
  const byTxn = new Map(rows.map((row) => [row.txn_id, row]));
  for (const error of truth.errors) {
    if (error.type !== "duplicate_row") byTxn.get(error.txn_id)[error.column] = error.expected;
  }
  writeCsv(outputPath, rows, COLUMNS);
  return outputPath;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  if (!args.messy || !args.truth || !args.output) {
    throw new Error("Usage: node src/oracle.js --messy FILE --truth FILE --output FILE");
  }
  oracleRepair(args.messy, args.truth, args.output);
  console.log(`Wrote perfect repair to ${args.output}`);
}

