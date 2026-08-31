import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./cli.js";
import { readCsv } from "./csv.js";

function rowsByTxn(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const matches = grouped.get(row.txn_id) ?? [];
    matches.push(row);
    grouped.set(row.txn_id, matches);
  }
  return grouped;
}

export function scoreRepair(repairedPath, truthPath) {
  const truth = JSON.parse(fs.readFileSync(truthPath, "utf8"));
  let repairedRows;
  try {
    repairedRows = readCsv(repairedPath);
  } catch (error) {
    return {
      score: 0,
      fixed: 0,
      total: truth.errors.length,
      missed: truth.errors.length,
      fabricated_values: 0,
      collateral_changes: null,
      preservation_rate: 0,
      unexpected_rows: null,
      output_rows: null,
      parse_error: error.message,
      details: [],
    };
  }
  const repairedByTxn = rowsByTxn(repairedRows);
  const cleanRows = truth.cleanPath && fs.existsSync(truth.cleanPath) ? readCsv(truth.cleanPath) : [];
  let fixed = 0;
  let fabricatedValues = 0;
  const details = [];

  for (const error of truth.errors) {
    const matches = repairedByTxn.get(error.txn_id) ?? [];
    let actual = null;
    let isFixed = false;
    if (error.type === "duplicate_row") {
      actual = `${matches.length} rows`;
      isFixed = matches.length === 1;
    } else if (matches.length === 1) {
      actual = matches[0][error.column];
      isFixed = actual === error.expected;
      if (error.type === "missing_sentinel" && actual !== "") fabricatedValues += 1;
    }
    if (isFixed) fixed += 1;
    details.push({ ...error, actual, fixed: isFixed });
  }

  const total = truth.errors.length;
  const intendedCells = new Set(truth.errors
    .filter((error) => error.column)
    .map((error) => `${error.txn_id}\u0000${error.column}`));
  let protectedCells = 0;
  let collateralChanges = 0;
  for (const cleanRow of cleanRows) {
    const repairedRow = repairedByTxn.get(cleanRow.txn_id)?.[0];
    for (const column of Object.keys(cleanRow)) {
      if (intendedCells.has(`${cleanRow.txn_id}\u0000${column}`)) continue;
      protectedCells += 1;
      if (!repairedRow || repairedRow[column] !== cleanRow[column]) collateralChanges += 1;
    }
  }
  const cleanTxnIds = new Set(cleanRows.map((row) => row.txn_id));
  const unexpectedRows = repairedRows.filter((row) => !cleanTxnIds.has(row.txn_id)).length;
  return {
    score: total === 0 ? 1 : fixed / total,
    fixed,
    total,
    missed: total - fixed,
    fabricated_values: fabricatedValues,
    collateral_changes: collateralChanges,
    preservation_rate: protectedCells ? (protectedCells - collateralChanges) / protectedCells : null,
    unexpected_rows: unexpectedRows,
    output_rows: repairedRows.length,
    details,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  const repairedPath = args.repaired ?? process.argv[2];
  const truthPath = args.truth ?? process.argv[3];
  if (!repairedPath || !truthPath) throw new Error("Usage: node src/score.js --repaired FILE --truth FILE");
  console.log(JSON.stringify(scoreRepair(repairedPath, truthPath), null, 2));
}
