import Papa from "papaparse";
import { readFileSync, writeFileSync } from "fs";

function repairData(inputCsv) {
  const parseConfig = {
    header: true,
    dynamicTyping: false,
    skipEmptyLines: true,
    transform: (value) => (value === "" ? "" : value), // Keep blank cells as empty strings
  };

  const { data: rawData } = Papa.parse(inputCsv, parseConfig);

  // 1. Remove exact duplicate rows
  const uniqueRows = new Map();
  rawData.forEach((row) => {
    const rowString = JSON.stringify(row);
    uniqueRows.set(rowString, row);
  });
  let data = Array.from(uniqueRows.values());

  // Prepare a map for product-specific average weight_kg/quantity for outliers
  const productWeightRatios = {};
  const productRatioCounts = {};

  // First pass to calculate average weight_kg/quantity for each product type
  data.forEach(row => {
    const product = row.product;
    const quantity = parseFloat(row.quantity);
    const weight_kg = parseFloat(row.weight_kg);

    if (product && !isNaN(quantity) && quantity > 0 && !isNaN(weight_kg)) {
      const ratio = weight_kg / quantity;
      if (!productWeightRatios[product]) {
        productWeightRatios[product] = 0;
        productRatioCounts[product] = 0;
      }
      productWeightRatios[product] += ratio;
      productRatioCounts[product]++;
    }
  });

  for (const product in productWeightRatios) {
    if (productRatioCounts[product] > 0) {
      productWeightRatios[product] /= productRatioCounts[product];
    }
  }

  const repairedData = data.map((row) => {
    const newRow = { ...row };

    // Repair 'quantity'
    if (newRow.quantity && typeof newRow.quantity === "string") {
      newRow.quantity = newRow.quantity.replace(" units", "").trim();
      if (isNaN(parseFloat(newRow.quantity))) {
        newRow.quantity = "";
      }
    }

    // Repair 'unit_price_usd'
    if (newRow.unit_price_usd && typeof newRow.unit_price_usd === "string") {
      newRow.unit_price_usd = newRow.unit_price_usd.replace("$", "").trim();
      if (isNaN(parseFloat(newRow.unit_price_usd)) || newRow.unit_price_usd === "") {
        newRow.unit_price_usd = "";
      }
    } else if (newRow.unit_price_usd === null) {
      newRow.unit_price_usd = ""; // Ensure nulls are empty strings
    }

    // Repair 'country'
    if (newRow.country && typeof newRow.country === "string" && newRow.country.toLowerCase() !== "n/a") {
      newRow.country = newRow.country
        .split(" ")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(" ");
    }

    // Repair 'order_date'
    if (newRow.order_date && typeof newRow.order_date === "string") {
      const parts = newRow.order_date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); // MM/DD/YYYY
      if (parts) {
        const [, month, day, year] = parts;
        newRow.order_date = `${year}-${month}-${day}`; // YYYY-MM-DD
      }
    }

    // Handle weight_kg/quantity outliers.
    // If quantity is numeric and positive, and weight_kg is numeric and positive,
    // and product has an average ratio, we check for outliers.
    const product = newRow.product;
    const quantity = parseFloat(newRow.quantity);
    const weight_kg = parseFloat(newRow.weight_kg);

    if (
      product &&
      !isNaN(quantity) && quantity > 0 &&
      !isNaN(weight_kg) && weight_kg > 0 &&
      productWeightRatios[product] !== undefined
    ) {
      const currentRatio = weight_kg / quantity;
      const averageRatio = productWeightRatios[product];
      // Define an outlier threshold, e.g., 50% deviation.
      // This is a common heuristic for outlier detection without prior distribution knowledge.
      const outlierThreshold = 0.5; // 50% deviation

      if (Math.abs(currentRatio - averageRatio) / averageRatio > outlierThreshold) {
        // If it's an outlier, make both quantity and weight_kg unrecoverable.
        newRow.quantity = "";
        newRow.weight_kg = "";
      }
    } else if (isNaN(quantity) || quantity <= 0) {
      // If quantity is not a valid number or not positive, and weight_kg is a number,
      // then quantity is effectively unrecoverable for ratio calculation.
      // Also, an invalid quantity makes weight_kg unrecoverable as well if their relationship is key.
      if (!isNaN(weight_kg)) { // Only if weight_kg was valid, we'd nullify it. Otherwise, leave it as is.
          newRow.quantity = "";
          newRow.weight_kg = "";
      } else {
          newRow.quantity = ""; // Just nullify invalid quantity
      }
    } else if (isNaN(weight_kg) || weight_kg <= 0) {
        // If weight_kg is not a valid number or not positive, and quantity is a number,
        // then weight_kg is effectively unrecoverable. Also nullify quantity.
        if (!isNaN(quantity)) { // Only if quantity was valid, we'd nullify it.
            newRow.quantity = "";
            newRow.weight_kg = "";
        } else {
            newRow.weight_kg = ""; // Just nullify invalid weight_kg
        }
    }


    return newRow;
  });

  const outputCsv = Papa.unparse(repairedData, {
    newline: "\n",
  });

  return outputCsv;
}

// Read input and write output
const inputFile = process.argv[2];
const outputFile = process.argv[3];

if (!inputFile || !outputFile) {
  console.error("Usage: node script.js <inputFile> <outputFile>");
  process.exit(1);
}

try {
  const inputCsv = readFileSync(inputFile, "utf8");
  const outputCsv = repairData(inputCsv);
  writeFileSync(outputFile, outputCsv, "utf8");
} catch (error) {
  console.error("Error:", error.message);
  process.exit(1);
}
