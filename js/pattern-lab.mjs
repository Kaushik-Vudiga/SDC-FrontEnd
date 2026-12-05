import { MAX_BYTES, MIN_SEGMENT, parseCsv, discoverPatterns, observations, sampleCsv } from "./research-data.mjs";

const get = name => document.getElementById("audit-" + name);
let revision = 0;

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function table(target, headings, rows) {
  const node = element("table");
  const header = node.createTHead().insertRow();
  for (const heading of headings) {
    const cell = element("th", heading);
    cell.scope = "col";
    header.append(cell);
  }
  const body = node.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    for (const value of row) line.insertCell().textContent = value ?? "—";
  }
  target.replaceChildren(node);
}

function metrics(target, items) {
  target.replaceChildren(...items.map(([label, value]) => {
    const card = element("div");
    card.className = "lab-metric";
    card.append(element("strong", value), element("span", label));
    return card;
  }));
}

const percent = value => value === null ? "Unavailable" : (100 * value).toFixed(1) + "%";
const multiplier = value => value === null ? "Unavailable" : value.toFixed(2) + "×";
const groupLabel = group => group.feature + " · " + group.value;

function drawBars(canvas, groups) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  canvas.height = groups.length * 35;
  ctx.font = "13px system-ui";
  ctx.textBaseline = "middle";
  groups.forEach((group, index) => {
    const y = index * 35 + 7;
    const label = groupLabel(group);
    ctx.fillStyle = "#263b39";
    ctx.fillText(label.length > 26 ? label.slice(0, 25) + "…" : label, 4, y + 10, 170);
    ctx.fillStyle = "#efe6d8";
    ctx.fillRect(183, y, 245, 20);
    ctx.fillStyle = "#477c78";
    ctx.fillRect(183, y, group.rate * 245, 20);
    ctx.fillStyle = "#263b39";
    ctx.fillText(percent(group.rate), 436, y + 10);
  });
  return true;
}

function renderPattern(name, groups) {
  const candidates = groups.filter(group => group.total >= MIN_SEGMENT)
    .sort((a, b) => b.total - a.total || groupLabel(a).localeCompare(groupLabel(b))).slice(0, 6);
  const canvas = get(name);
  const visible = candidates.length > 0;
  canvas.parentElement.hidden = !visible;
  if (!visible) return false;
  canvas.hidden = !drawBars(canvas, candidates);
  table(get(name + "-table"), ["Group", "Known outcomes", "Cancelled", "Cancellation rate"],
    candidates.map(group => [groupLabel(group), group.total, group.cancelled, percent(group.rate)]));
  return true;
}

function render(dataset, result) {
  metrics(get("summary"), [["Rows", dataset.rows.length], ["Columns", dataset.headers.length],
    ["Missing cells", result.missing], ["Duplicate rows", result.duplicates]]);
  table(get("columns"), ["Column", "Inferred type", "Missing cells"], result.types);
  table(get("preview"), dataset.headers, dataset.rows.slice(0, 5).map(row => row.map(value =>
    value.length > 160 ? value.slice(0, 160) + "…" : value || "—")));
  get("health").hidden = false;
  const unit = result.byOrder ? "orders" : "rows";
  metrics(get("rate"), [[(result.byOrder ? "Orders" : "Rows") + " with known outcomes", result.known], ["Cancelled " + unit, result.cancelled],
    ["Overall cancellation rate", percent(result.rate)]]);
  get("coverage").textContent = (result.byOrder
    ? "Removed exact duplicate rows. Excluded records with missing or repeated order IDs (" + result.excludedIds + ")."
    : "Each distinct row counts as one record because the file has no order ID column.") +
    " Rates use known outcomes only. Missing outcomes: " + result.missingLabels +
    ". Unsupported or conflicting: " + result.unknown + ".";
  get("hotspot-status").textContent = result.hotspots.length ? "" : result.rate === null ? "Hotspots require known cancellation outcomes."
    : result.rate === 0 ? "Rate ratios require at least one cancellation overall."
      : "No group with at least 10 known outcomes exceeds the overall cancellation rate.";
  get("hotspots").hidden = !result.hotspots.length;
  table(get("hotspots"), ["Group", "Known outcomes", "Cancelled", "Group rate", "Rate ratio"],
    result.hotspots.map(group => [groupLabel(group), group.total, group.cancelled, percent(group.rate), multiplier(group.multiplier)]));
  const geo = renderPattern("geo", result.patterns.filter(group => ["City", "State / region"].includes(group.feature)));
  const time = renderPattern("time", result.patterns.filter(group => ["Month", "Weekday", "Hour"].includes(group.feature)));
  const category = renderPattern("category", result.patterns.filter(group => group.feature === "Category"));
  get("patterns").hidden = !(geo || time || category);
  const { findings, suggestions } = observations(result);
  get("findings").replaceChildren(...findings.map(line => element("li", line)));
  get("suggestions").replaceChildren(...suggestions.map(line => element("li", line)));
  for (const panel of ["results", "insights"]) get(panel).hidden = false;
}

async function loadDataset(read, name, demo = false) {
  const current = ++revision;
  const status = get("status");
  for (const panel of ["health", "results", "patterns", "insights"]) get(panel).hidden = true;
  status.textContent = "Opening " + name + "…";
  try {
    const source = await read();
    if (revision !== current) return;
    const data = parseCsv(source);
    render(data, discoverPatterns(data));
    status.textContent = demo ? name + " is ready." : "Analysed " + name + " in your browser.";
  } catch (error) {
    if (revision === current) status.textContent = error.message;
  }
}

get("file").addEventListener("change", event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  loadDataset(async () => {
    if (file.size > MAX_BYTES) throw new Error("Choose a CSV file of 5 MiB or less.");
    try { return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error("Save the file as UTF-8 CSV and try again."); }
  }, file.name);
});
for (const button of document.querySelectorAll("[data-audit-sample]")) {
  button.addEventListener("click", () =>
    loadDataset(() => sampleCsv(button.dataset.auditSample), button.querySelector("strong").textContent, true));
}
