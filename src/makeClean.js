import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeCsv } from "./csv.js";

export const COLUMNS = [
  "txn_id", "order_date", "product", "quantity", "unit_price_usd",
  "weight_kg", "total_usd", "country", "payment_method",
];

const PRODUCTS = [
  { name: "Computer", price: 100, unitWeight: 1.5 },
  { name: "Wireless Mouse", price: 31.5, unitWeight: 0.19 },
  { name: "Water Bottle", price: 18.5, unitWeight: 0.32 },
  { name: "Desk Lamp", price: 42, unitWeight: 1.15 },
  { name: "Linen Notebook", price: 9.75, unitWeight: 0.28 },
  { name: "Yoga Mat", price: 36, unitWeight: 1.3 },
];

const COUNTRIES = ["India", "United States", "Germany", "Japan", "Brazil"];
const PAYMENT_METHODS = ["Card", "Bank Transfer", "Digital Wallet"];

function dateFromOffset(offset) {
  const date = new Date(Date.UTC(2025, 0, 1 + offset));
  return date.toISOString().slice(0, 10);
}

export function makeCleanRows(count = 300) {
  return Array.from({ length: count }, (_, index) => {
    const product = PRODUCTS[index % PRODUCTS.length];
    const quantity = ((index * 7) % 9) + 1;
    return {
      txn_id: `TXN-${String(index + 1).padStart(5, "0")}`,
      order_date: dateFromOffset((index * 11) % 365),
      product: product.name,
      quantity: String(quantity),
      unit_price_usd: product.price.toFixed(2),
      weight_kg: (product.unitWeight * quantity).toFixed(2),
      total_usd: (product.price * quantity).toFixed(2),
      country: COUNTRIES[(index * 3) % COUNTRIES.length],
      payment_method: PAYMENT_METHODS[(index * 5) % PAYMENT_METHODS.length],
    };
  });
}

export function writeCleanDataset(outputPath = "data/clean.csv", count = 300) {
  const rows = makeCleanRows(count);
  writeCsv(outputPath, rows, COLUMNS);
  return rows;
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const outputPath = process.argv[2] ?? "data/clean.csv";
  const rows = writeCleanDataset(outputPath);
  console.log(`Wrote ${rows.length} clean rows to ${outputPath}`);
}

