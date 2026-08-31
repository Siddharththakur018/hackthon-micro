import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeCleanRows, COLUMNS } from "./makeClean.js";
import { writeCsv } from "./csv.js";
import { corruptRows } from "./corrupt.js";
import { oracleRepair } from "./oracle.js";
import { scoreRepair } from "./score.js";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "repair-harness-"));
const cleanPath = path.join(tempDir, "clean.csv");
const messyPath = path.join(tempDir, "messy.csv");
const truthPath = path.join(tempDir, "truth.json");
const oraclePath = path.join(tempDir, "oracle.csv");

try {
  const cleanRows = makeCleanRows(80);
  const corrupted = corruptRows(cleanRows, { caseNumber: 2, errorCount: 24 });
  writeCsv(cleanPath, cleanRows, COLUMNS);
  writeCsv(messyPath, corrupted.rows, COLUMNS);
  fs.writeFileSync(truthPath, JSON.stringify({ caseNumber: 2, cleanPath, errors: corrupted.errors }));
  const unrepaired = scoreRepair(messyPath, truthPath);
  if (unrepaired.score !== 0) throw new Error(`Unrepaired score was ${unrepaired.score.toFixed(3)}, expected 0.000`);
  oracleRepair(messyPath, truthPath, oraclePath);
  const oracle = scoreRepair(oraclePath, truthPath);
  if (oracle.score !== 1) throw new Error(`Oracle score was ${oracle.score.toFixed(3)}, expected 1.000`);
  console.log("HARNESS OK");
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
