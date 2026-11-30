export const MAX_BYTES = 5 * 1024 * 1024;

export function parseCsv(source) {
  const text = source.replace(/^\uFEFF/, "");
  const records = [];
  let row = [], field = "", state = "start";
  function endField() {
    row.push(field.trim());
    if (row.length > 100) throw new Error("CSV exceeds 100 columns.");
    field = "";
    state = "start";
  }
  function endRow() {
    const hasRecord = row.length || field.length || state !== "start";
    endField();
    if (hasRecord) records.push(row);
    if (records.length > 50001) throw new Error("CSV exceeds 50,000 data rows.");
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (state === "quoted") {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') state = "closed";
      else field += ch;
      continue;
    }
    if (ch === ",") endField();
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else if (state === "closed") throw new Error("Unexpected character after a quoted field.");
    else if (ch === '"') {
      if (state !== "start") throw new Error("Unexpected quote in an unquoted field.");
      state = "quoted";
    } else {
      field += ch;
      state = "plain";
    }
  }
  if (state === "quoted") throw new Error("CSV contains an unclosed quoted field.");
  if (row.length || field || state !== "start") endRow();
  const [headers, ...rows] = records;
  if (!headers?.length || headers.some(h => !h) || new Set(headers).size !== headers.length) {
    throw new Error("CSV requires non-empty, unique column names.");
  }
  if (!rows.length) throw new Error("The CSV has headers but no data rows.");
  const mismatch = rows.findIndex(r => r.length !== headers.length);
  if (mismatch !== -1) throw new Error("Data record " + (mismatch + 1) + " has the wrong number of fields.");
  const missing = headers.map(() => 0);
  rows.forEach(r => r.forEach((cell, i) => { if (!cell) missing[i]++; }));
  return { headers, rows, missing };
}

function monthOf(value) {
  const iso = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
  if (!iso.test(value)) return null;
  const date = new Date(value.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value.slice(0, 10) ||
      !Number.isFinite(Date.parse(value))) return null;
  return value.slice(0, 7);
}

export function analyze(dataset, { unit, column, mapping, id, date, category }) {
  const { rows, headers } = dataset;
  const isColumn = value => Number.isInteger(value) && value >= 0 && value < headers.length;
  if (!isColumn(column)) throw new Error("Select a cancellation-status column.");
  if (unit === "order") {
    if (!isColumn(id)) throw new Error("Select a unique order ID column for order-level analysis.");
    const ids = rows.map(r => r[id]);
    if (ids.includes("") || new Set(ids).size !== rows.length) {
      throw new Error("Order-level analysis requires a nonblank, unique ID on every row. Choose CSV row or order item to continue.");
    }
  }
  const months = new Map(), categories = new Map();
  let known = 0, cancelled = 0, invalidDates = 0, blankCategories = 0;
  function add(groups, label, status) {
    const group = groups.get(label) || { label, total: 0, known: 0, cancelled: 0 };
    group.total++;
    if (status === "yes" || status === "no") group.known++;
    if (status === "yes") group.cancelled++;
    groups.set(label, group);
  }
  for (const row of rows) {
    const status = row[column] ? mapping.get(row[column]) : "unknown";
    if (status === "yes" || status === "no") known++;
    if (status === "yes") cancelled++;
    if (isColumn(date)) {
      const month = monthOf(row[date]);
      if (month) add(months, month, status);
      else invalidDates++;
    }
    if (isColumn(category)) {
      if (row[category]) add(categories, row[category], status);
      else blankCategories++;
    }
  }
  return {
    unit, total: rows.length, known, cancelled, invalidDates, blankCategories,
    monthly: [...months.values()].sort((a, b) => a.label.localeCompare(b.label)),
    categories: [...categories.values()].sort((a, b) => b.known - a.known || a.label.localeCompare(b.label)),
  };
}

export function rate(cancelled, known) {
  return known ? (100 * cancelled / known).toFixed(1) + "%" : "Unavailable";
}

export function reportPayload(stats, returnText) {
  if (!stats || stats.unit !== "order" || stats.known < 10) {
    throw new Error("Reports require at least 10 verified orders with known cancellation status.");
  }
  const returns = Number(returnText);
  if (!/^\d+$/.test(returnText) || !Number.isSafeInteger(returns) || returns > stats.known) {
    throw new Error("Enter a verified whole return count between zero and the known order count.");
  }
  return { orders: stats.known, returns, cancellations: stats.cancelled };
}

export function chartConfig(groups, type) {
  const eligible = groups.map((group, i) => ({ group, index: i + 1 }))
    .filter(({ group }) => group.known >= 10).slice(0, 18);
  return {
    type: "bar",
    data: {
      labels: eligible.map(({ index }) => (type === "month" ? "Period " : "Group ") + index),
      datasets: [{
        label: "Cancellation rate (%)",
        data: eligible.map(({ group }) => Number((100 * group.cancelled / group.known).toFixed(1))),
        backgroundColor: "#477C78",
      }],
    },
    options: { scales: { y: { min: 0, max: 100 } } },
  };
}
