export const REQUIRED = [
  "purchase_year", "purchase_month", "purchase_day", "purchase_hour",
  "purchase_dayofweek", "customer_state", "customer_city",
];
const LABELS = ["is_cancelled", "is_canceled", "order_status"];
export const MAX_ROWS = 2000;

export function describeDataset({ headers, rows, missing }) {
  const unique = new Set(rows.map(row => JSON.stringify(row)));
  const columns = headers.map((name, index) => {
    const types = new Set();
    for (const row of rows) {
      const cell = row[index];
      if (!cell) continue;
      if (/^(true|false)$/i.test(cell)) types.add("Boolean");
      else if (/^[+-]?\d+$/.test(cell)) types.add("Integer");
      else if (/^[+-]?(?:\d*\.?\d+)(?:e[+-]?\d+)?$/i.test(cell)) types.add("Number");
      else if (/^\d{4}-\d{2}-\d{2}(?:[ T].*)?$/.test(cell) && Number.isFinite(Date.parse(cell))) types.add("Date/time");
      else types.add("Text");
    }
    const numeric = types.size === 2 && types.has("Integer") && types.has("Number");
    return { name, missing: missing[index], type: numeric ? "Number" : types.size === 1 ? [...types][0] :
      types.size ? "Mixed" : "Empty" };
  });
  return { rows: rows.length, columns, duplicates: rows.length - unique.size,
    missing: missing.reduce((total, count) => total + count, 0) };
}

export function projectDataset({ headers, rows }, demo = false) {
  const normalized = headers.map(header => header.toLowerCase());
  if (new Set(normalized).size !== headers.length) throw new Error("Column names must also be unique ignoring case.");
  const missing = REQUIRED.filter(name => !normalized.includes(name));
  const columns = [...REQUIRED, ...LABELS].filter(name => normalized.includes(name));
  const positions = columns.map(name => normalized.indexOf(name));
  return { missing, payload: { columns, rows: rows.map(row => positions.map(i => row[i])), demo } };
}

const demoRows = [
  "2018,8,15,14,2,SP,sao paulo,canceled",
  "2018,8,16,9,3,RJ,rio de janeiro,delivered",
  "2018,8,17,16,4,MG,belo horizonte,delivered",
  "2018,8,18,10,5,PR,curitiba,canceled",
];

export function sampleCsv(name) {
  if (name === "labelled") return [REQUIRED.join(",") + ",order_status", ...demoRows].join("\n");
  if (name === "unlabelled" || name === "incomplete") {
    const count = name === "incomplete" ? 6 : 7;
    return [REQUIRED.slice(0, count).join(","),
      ...demoRows.map(row => row.split(",").slice(0, count).join(","))].join("\n");
  }
  throw new Error("Unknown sample.");
}
