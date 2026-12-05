export const MAX_BYTES = 5 * 1024 * 1024;

export function parseCsv(source) {
  const text = source.replace(/^\uFEFF/, "");
  const records = [];
  let row = [], field = "", state = "start";
  function endField() {
    row.push(field.trim());
    if (row.length > 100) throw new Error("Choose a CSV with 100 columns or fewer.");
    field = "";
    state = "start";
  }
  function endRow() {
    const hasRecord = row.length || field.length || state !== "start";
    endField();
    if (hasRecord) records.push(row);
    if (records.length > 50001) throw new Error("Choose a CSV with 50,000 data rows or fewer.");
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
    throw new Error("Give each CSV column a unique, non-empty name.");
  }
  if (!rows.length) throw new Error("The CSV has no data rows.");
  const mismatch = rows.findIndex(r => r.length !== headers.length);
  if (mismatch !== -1) throw new Error("Data row " + (mismatch + 1) + " has a different number of fields from the header.");
  const missing = headers.map(() => 0);
  rows.forEach(r => r.forEach((cell, i) => { if (!cell) missing[i]++; }));
  return { headers, rows, missing };
}

export const MIN_SEGMENT = 10;
const STATUS_COLUMNS = ["status", "orderstatus", "cancellationstatus"];
const FLAG_COLUMNS = ["iscancelled", "iscanceled", "cancelled", "canceled", "cancellationflag"];
const DATE_COLUMNS = ["orderpurchasetimestamp", "purchasetimestamp", "orderdatetime", "purchasedatetime", "orderdate", "purchasedate"];
const ORDER_IDS = ["orderid", "ordernumber", "orderno"];
const normalizeHeader = header => header.toLowerCase().replace(/[\s_-]+/g, "");
const readField = (row, columns) => columns.map(key => row[key]).find(Boolean);

const binaryLabels = new Map([["0", 0], ["1", 1], ["false", 0], ["true", 1],
  ["canceled", 1], ["cancelled", 1], ["not canceled", 0], ["not cancelled", 0]]);
const orderLabels = new Map([["delivered", 0], ["canceled", 1], ["cancelled", 1]]);
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function numberIn(value, min, max) {
  return /^\d{1,4}$/.test(value ?? "") && Number(value) >= min && Number(value) <= max ? Number(value) : null;
}

function calendar(year, month, day) {
  if (year === null || month === null || day === null) return null;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCMonth() + 1 === month && utc.getUTCDate() === day ? utc : null;
}

function readDate(value) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/i.exec(value ?? "");
  if (!parts) return null;
  const date = calendar(numberIn(parts[1], 1000, 9999), numberIn(parts[2], 1, 12), numberIn(parts[3], 1, 31));
  return date && { date, hour: numberIn(parts[4], 0, 23) };
}

function dateParts(row) {
  const timestamp = DATE_COLUMNS.map(key => readDate(row[key])).find(Boolean);
  const date = timestamp?.date ?? calendar(numberIn(row.purchaseyear, 1000, 9999),
    numberIn(row.purchasemonth, 1, 12), numberIn(row.purchaseday, 1, 31));
  return {
    date,
    hour: timestamp?.hour ?? numberIn(row.purchasehour, 0, 23),
    weekday: date ? (date.getUTCDay() + 6) % 7 : numberIn(row.purchasedayofweek, 0, 6),
  };
}

function cellType(value) {
  if (/^(true|false)$/i.test(value)) return "Boolean";
  if (/^[+-]?\d+$/.test(value)) return "Integer";
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return "Number";
  if (readDate(value)) return "Date/time";
  return "Text";
}

function classify(row) {
  const values = new Set();
  let invalid = false;
  for (const [columns, labels] of [[STATUS_COLUMNS, orderLabels], [FLAG_COLUMNS, binaryLabels]]) {
    for (const key of columns) {
      const raw = row[key]?.toLowerCase();
      if (!raw) continue;
      const label = labels.get(raw);
      if (label === undefined) invalid = true;
      else values.add(label);
    }
  }
  if (values.size === 1 && !invalid) return values.values().next().value;
  return invalid || values.size > 1 ? "unknown" : "missing";
}

function segmentKeys(row) {
  const state = readField(row, ["customerstate", "shippingstate", "state", "province", "region"])?.toUpperCase();
  const city = readField(row, ["customercity", "shippingcity", "city"])?.toLowerCase();
  const category = readField(row, ["category", "productcategory", "productcategoryname", "productcategorynameenglish", "itemcategory"]);
  const { date, hour, weekday } = dateParts(row);
  const keys = [];
  if (state) keys.push(["State / region", state]);
  if (city) keys.push(["City", state ? city + " / " + state : city]);
  if (category) keys.push(["Category", category]);
  if (date) keys.push(["Month", date.toISOString().slice(0, 7)]);
  if (weekday !== null) keys.push(["Weekday", weekdays[weekday]]);
  if (hour !== null) keys.push(["Hour", String(hour).padStart(2, "0") + ":00"]);
  return keys;
}

export function discoverPatterns(dataset) {
  const { headers, rows, missing } = dataset;
  const columns = headers.map(normalizeHeader);
  if (new Set(columns).size !== columns.length) throw new Error("Column names must be unique ignoring case, spaces, hyphens and underscores.");
  const types = headers.map((name, i) => {
    const kinds = new Set(rows.flatMap(row => row[i] ? [cellType(row[i])] : []));
    const numeric = kinds.size === 2 && kinds.has("Integer") && kinds.has("Number");
    return [name, numeric ? "Number" : kinds.size === 1 ? [...kinds][0] : kinds.size ? "Mixed" : "Empty", missing[i]];
  });
  const uniqueRows = [...new Map(rows.map(row => [JSON.stringify(row), row])).values()];
  const records = uniqueRows.map(row => Object.fromEntries(columns.map((key, i) => [key, row[i]])));
  const idColumn = ORDER_IDS.find(key => columns.includes(key));
  const idCounts = new Map();
  if (idColumn) {
    for (const row of records) {
      const id = row[idColumn];
      if (id) idCounts.set(id, (idCounts.get(id) || 0) + 1);
    }
  }
  const eligible = idColumn ? records.filter(row => idCounts.get(row[idColumn]) === 1) : records;

  let known = 0, cancelled = 0, missingLabels = 0, unknown = 0;
  const groups = new Map();
  for (const row of eligible) {
    const label = classify(row);
    if (label === "missing") { missingLabels++; continue; }
    if (label === "unknown") { unknown++; continue; }
    known++;
    cancelled += label;
    for (const [feature, value] of segmentKeys(row)) {
      const key = JSON.stringify([feature, value.toLowerCase()]);
      if (!groups.has(key)) groups.set(key, { feature, value, total: 0, cancelled: 0 });
      const group = groups.get(key);
      group.total++;
      group.cancelled += label;
    }
  }
  const rate = known ? cancelled / known : null;
  const patterns = [...groups.values()].map(group => ({
    ...group, rate: group.cancelled / group.total,
    multiplier: rate ? (group.cancelled / group.total) / rate : null,
  }));
  const hotspots = patterns.filter(group => group.total >= MIN_SEGMENT && group.multiplier > 1)
    .sort((a, b) => b.multiplier - a.multiplier || b.total - a.total ||
      a.feature.localeCompare(b.feature) || a.value.localeCompare(b.value)).slice(0, 5);
  return { types, duplicates: rows.length - uniqueRows.length, missing: missing.reduce((a, b) => a + b, 0),
    byOrder: Boolean(idColumn), excludedIds: records.length - eligible.length,
    known, cancelled, missingLabels, unknown, rate, patterns, hotspots };
}

export function observations(result) {
  const findings = [], suggestions = [];
  if (result.known) findings.push(result.cancelled + " of " + result.known + " labelled records were cancelled.");
  else findings.push("There are no known cancellation outcomes to calculate a rate.");
  if (result.unknown || result.missingLabels) findings.push(
    (result.unknown + result.missingLabels) + " records were excluded from rates because their outcomes were missing, unsupported or conflicting.");
  if (!result.cancelled && result.known) findings.push("No cancellations were recorded among the known outcomes.");
  if (result.hotspots.length) {
    const top = result.hotspots[0];
    findings.push(top.feature + " " + top.value + "had the highest rate ratio (" +
      top.multiplier.toFixed(2) + "× the overall cancellation rate).");
  } else if (result.cancelled) findings.push("No group with at least 10 known outcomes had a rate above the overall rate.");
  if (result.duplicates || result.excludedIds) suggestions.push("Check for one row per order before preparing model inputs.");
  if (result.missing) suggestions.push("Check whether missing values are more common in certain periods.");
  if (result.patterns.some(x => ["Hour", "Month", "Weekday"].includes(x.feature))) {
    suggestions.push("Check whether calendar or time-of-day patterns persist in a later period.");
  }
  if (result.patterns.some(x => ["City", "State / region"].includes(x.feature))) {
    suggestions.push("Compare state and city as potential model inputs on separate data. Consider grouping cities with few records.");
  }
  if (result.patterns.some(x => x.feature === "Category")) {
    suggestions.push("Check category patterns in a separate dataset before using category as a model input.");
  }
  if (!result.known) suggestions.push("Add confirmed order outcomes before comparing cancellation rates.");
  if (!suggestions.length) suggestions.push("Record what each field means and how many outcomes are known before choosing model inputs.");
  return { findings, suggestions };
}

export function sampleCsv(kind) {
  if (!["labelled", "unlabelled", "incomplete"].includes(kind)) throw new Error("This sample is unavailable.");
  const rows = Array.from({ length: 40 }, (_, index) => {
    const date = new Date(Date.UTC(2018, index < 20 ? 6 : 7, index % 20 + 1));
    const first = index < 20;
    const row = {
      order_id: "DEMO-" + (index + 1), purchase_year: 2018, purchase_month: date.getUTCMonth() + 1,
      purchase_day: date.getUTCDate(), purchase_hour: first ? 14 : 9,
      purchase_dayofweek: (date.getUTCDay() + 6) % 7,
      customer_state: kind === "incomplete" && index % 6 === 0 ? "" : first ? "SP" : "RJ",
      category: index % 2 === 0 ? "Home" : "Electronics",
      ...(kind !== "incomplete" && { customer_city: first ? "sao paulo" : "rio de janeiro" }),
      ...(kind !== "unlabelled" && { order_status: kind === "incomplete" && index % 5 === 0 ? "" :
        (first ? index < 10 : index < 22) ? "canceled" : "delivered" }),
    };
    return row;
  });
  if (kind === "incomplete") rows.push(rows[0]);
  return [Object.keys(rows[0]).join(","), ...rows.map(row => Object.values(row).join(","))].join("\n");
}
