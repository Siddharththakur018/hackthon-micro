import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";

export function readCsv(filePath) {
  const csvText = fs.readFileSync(filePath, "utf8");

  const parsedCsv = Papa.parse(csvText, {
    header: true,
    dynamicTyping: false,
    skipEmptyLines: true,
  });

  if (parsedCsv.errors.length > 0) {
    const details = parsedCsv.errors
      .map((error) => `row ${error.row ?? "?"}: ${error.message}`)
      .join("; ");
    throw new Error(`Could not parse ${filePath}: ${details}`);
  }

  return parsedCsv.data;
}

export function writeCsv(filePath, rows, columns) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const csvText = Papa.unparse(rows, {
    columns: columns ?? (rows[0] ? Object.keys(rows[0]) : []),
    header: true,
    newline: "\n",
  });

  fs.writeFileSync(filePath, `${csvText}\n`, "utf8");
}
