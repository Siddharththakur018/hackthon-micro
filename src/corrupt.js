import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, positiveInteger } from "./cli.js";
import { readCsv, writeCsv } from "./csv.js";
import { COLUMNS, writeCleanDataset } from "./makeClean.js";

export const ERROR_TYPES = [
  "date_format", "quantity_text", "unit_price_currency", "country_case",
  "incorrect_total", "weight_in_pounds", "missing_sentinel", "duplicate_row",
];

function mulberry32(seed) {
  return function random() {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function corruptValue(row, type) {
  switch (type) {
    case "date_format": {
      const [year, month, day] = row.order_date.split("-");
      return { column: "order_date", corrupted: `${month}/${day}/${year}`, expected: row.order_date };
    }
    case "quantity_text":
      return { column: "quantity", corrupted: `${row.quantity} units`, expected: row.quantity };
    case "unit_price_currency":
      return { column: "unit_price_usd", corrupted: `$${row.unit_price_usd}`, expected: row.unit_price_usd };
    case "country_case":
      return { column: "country", corrupted: row.country.toLowerCase(), expected: row.country };
    case "incorrect_total":
      return { column: "total_usd", corrupted: (Number(row.total_usd) + 7.13).toFixed(2), expected: row.total_usd };
    case "weight_in_pounds":
      return { column: "weight_kg", corrupted: (Number(row.weight_kg) * 2.2046226218).toFixed(2), expected: row.weight_kg };
    case "missing_sentinel": {
      const column = Number(row.txn_id.slice(-1)) % 2 === 0 ? "country" : "payment_method";
      return { column, corrupted: "N/A", expected: "" };
    }
    default:
      return null;
  }
}

export function corruptRows(cleanRows, { caseNumber = 1, errorCount = 48 } = {}) {
  if (errorCount > cleanRows.length) throw new Error("errorCount cannot exceed clean row count");
  const random = mulberry32(0x51f15e + caseNumber * 7919);
  const rows = cleanRows.map((row) => ({ ...row }));
  const rowIndexes = shuffle(rows.map((_, index) => index), random).slice(0, errorCount);
  const schedule = [];

  for (let index = 0; index < errorCount; index += 1) {
    const hardCase = caseNumber === 2 || caseNumber === 7;
    schedule.push(hardCase && index < Math.ceil(errorCount / 3)
      ? "weight_in_pounds"
      : ERROR_TYPES[index % ERROR_TYPES.length]);
  }

  const errors = [];
  for (let index = 0; index < rowIndexes.length; index += 1) {
    const row = rows[rowIndexes[index]];
    const type = schedule[index];
    if (type === "duplicate_row") {
      rows.push({ ...row });
      errors.push({ type, txn_id: row.txn_id, column: null, corrupted: "duplicate", expected: "single row" });
    } else {
      const change = corruptValue(row, type);
      row[change.column] = change.corrupted;
      errors.push({ type, txn_id: row.txn_id, ...change });
    }
  }
  return { rows, errors };
}

export function writeCase({ cleanPath = "data/clean.csv", outputDir = "data", caseNumber = 1, errorCount = 48 } = {}) {
  if (!fs.existsSync(cleanPath)) writeCleanDataset(cleanPath);
  const { rows, errors } = corruptRows(readCsv(cleanPath), { caseNumber, errorCount });
  const messyPath = path.join(outputDir, `messy_case${caseNumber}.csv`);
  const truthPath = path.join(outputDir, `truth_case${caseNumber}.json`);
  writeCsv(messyPath, rows, COLUMNS);
  fs.writeFileSync(truthPath, `${JSON.stringify({ caseNumber, cleanPath, errors }, null, 2)}\n`);
  return { messyPath, truthPath, errors: errors.length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  const selectedCase = args.case ? positiveInteger(args.case, 1, "--case") : null;
  const cases = selectedCase ? [selectedCase] : Array.from({ length: 10 }, (_, index) => index + 1);
  const errorCount = positiveInteger(args.errors, 48, "--errors");
  for (const caseNumber of cases) {
    const result = writeCase({ caseNumber, errorCount });
    console.log(`Case ${caseNumber}: wrote ${result.errors} known errors`);
  }
}

