import { MAX_BYTES, parseCsv, analyze, rate, reportPayload, chartConfig } from "./research-data.mjs";

const API = "https://sdc-research-api.onrender.com/research-report";
const get = id => document.getElementById("lab-" + id);
const $ = Object.fromEntries([
  "file", "file-status", "inspection", "preview", "missing", "form", "fields", "unit",
  "id-field", "id", "status-column", "date", "category", "mapping", "analysis-status",
  "results", "metrics", "denominator", "groups", "charts", "chart-privacy", "returns",
  "report-help", "report", "report-status", "report-output",
].map(id => [id, get(id)]));

let dataset, stats, activeRequest, loadId = 0;
let mappings = new Map(), chartSlots = [];

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function status(node, message, error = false) {
  node.textContent = message;
  node.toggleAttribute("data-error", error);
}

function table(container, labels, rows) {
  const result = element("table");
  const head = result.createTHead().insertRow();
  labels.forEach(label => {
    const cell = element("th", label);
    cell.scope = "col";
    head.append(cell);
  });
  const body = result.createTBody();
  rows.forEach(row => {
    const line = body.insertRow();
    row.forEach(value => line.insertCell().textContent = value);
  });
  container.replaceChildren(result);
}

function fillColumns(select, prompt) {
  select.setCustomValidity("");
  select.replaceChildren(new Option(prompt, ""));
  dataset?.headers.forEach((header, i) => select.add(new Option(header, i)));
}

const selected = select => select.value === "" ? null : Number(select.value);
const displayCell = value => value.length > 180 ? value.slice(0, 180) + "…" : value || "—";

function clearReport(message = "No report generated.") {
  activeRequest?.abort();
  activeRequest = null;
  $["report-output"].replaceChildren();
  status($["report-status"], message);
  updateReportButton();
}

function updateReportButton() {
  try {
    reportPayload(stats, $.returns.value);
    $.report.disabled = Boolean(activeRequest);
  } catch {
    $.report.disabled = true;
  }
}

function clearAnalysis() {
  stats = null;
  chartSlots = [];
  $.results.hidden = true;
  $.groups.replaceChildren();
  $.returns.value = "";
  $.returns.disabled = true;
  $["report-help"].textContent = "Calculate statistics to check report eligibility.";
  status($["analysis-status"], "");
  clearReport();
}

function showMappings() {
  $.mapping.replaceChildren();
  mappings = new Map();
  $["status-column"].setCustomValidity("");
  const col = selected($["status-column"]);
  if (col === null) return;
  const values = new Map();
  for (const row of dataset.rows) {
    const value = row[col];
    if (value) values.set(value, (values.get(value) || 0) + 1);
    if (values.size > 100) {
      $["status-column"].setCustomValidity("Choose a status column with at most 100 distinct values.");
      status($["analysis-status"], "This column has more than 100 distinct nonblank values. Choose a status column.", true);
      return;
    }
  }
  $.mapping.append(element("p", "Unmapped and blank values are excluded. ‘Unknown’ explicitly excludes a value."));
  for (const [value, count] of values) {
    const label = element("label", undefined, "lab-map-row");
    const select = element("select");
    [["Unmapped", ""], ["Cancelled", "yes"], ["Not cancelled", "no"], ["Unknown", "unknown"]]
      .forEach(([name, key]) => select.add(new Option(name, key)));
    select.addEventListener("change", () => {
      mappings.set(value, select.value);
      clearAnalysis();
    });
    label.append(element("span", displayCell(value) + " (" + count + ")"), select);
    $.mapping.append(label);
  }
}

$.file.addEventListener("change", async () => {
  const id = ++loadId;
  clearAnalysis();
  dataset = null;
  $.fields.disabled = true;
  $.inspection.hidden = true;
  $.mapping.replaceChildren();
  $.unit.value = "row";
  $["id-field"].hidden = true;
  const file = $.file.files[0];
  if (!file) return status($["file-status"], "Choose a CSV to get started.");
  if (file.size > MAX_BYTES) return status($["file-status"], "File exceeds 5 MiB.", true);
  status($["file-status"], "Reading CSV…");
  try {
    const source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    if (id !== loadId) return;
    dataset = parseCsv(source);
    table($.preview, dataset.headers, dataset.rows.slice(0, 5).map(row => row.map(displayCell)));
    table($.missing, ["Column", "Missing cells"], dataset.headers.map((h, i) => [h, dataset.missing[i]]));
    fillColumns($["status-column"], "Select column");
    fillColumns($.id, "Select order ID");
    fillColumns($.date, "No monthly grouping");
    fillColumns($.category, "No category grouping");
    $.fields.disabled = false;
    $.inspection.hidden = false;
    status($["file-status"], dataset.rows.length.toLocaleString() + " rows · " +
      dataset.headers.length + " columns · Preview shows up to 5 rows");
  } catch (error) {
    if (id === loadId) status($["file-status"], error.message, true);
  }
});

$["status-column"].addEventListener("change", () => { clearAnalysis(); showMappings(); });
for (const control of [$.unit, $.id, $.date, $.category]) {
  control.addEventListener("change", () => {
    $["id-field"].hidden = $.unit.value !== "order";
    clearAnalysis();
  });
}

function renderGroup(title, groups, kind, excluded) {
  const section = element("section", undefined, "lab-group");
  const chart = element("div");
  const grid = element("div", undefined, "lab-table");
  grid.tabIndex = 0;
  grid.setAttribute("aria-label", title);
  section.append(element("h4", title), element("p", excluded + " records excluded for missing or invalid grouping values."), chart, grid);
  table(grid, ["Chart ID", "Local label", "Total", "Known", "Cancelled", "Rate"],
    groups.slice(0, 250).map((g, i) => [
      (kind === "month" ? "Period " : "Group ") + (i + 1), g.label,
      g.total, g.known, g.cancelled, rate(g.cancelled, g.known),
    ]));
  if (groups.length > 250) section.append(element("p", "Showing the first 250 of " + groups.length + " groups."));
  if (!groups.length) section.append(element("p", "No usable grouping values."));
  const config = chartConfig(groups, kind);
  if (config.data.labels.length) chartSlots.push({ title, config, chart });
  else if (groups.length) section.append(element("p", "No groups have at least 10 known statuses for external charting."));
  $.groups.append(section);
}

$.form.addEventListener("submit", event => {
  event.preventDefault();
  clearAnalysis();
  try {
    stats = analyze(dataset, {
      unit: $.unit.value, column: selected($["status-column"]), mapping: mappings,
      id: selected($.id), date: selected($.date), category: selected($.category),
    });
    const unit = { row: "rows", item: "order items", order: "orders" }[stats.unit];
    $.metrics.replaceChildren(...[
      ["Total " + unit, stats.total], ["Known status", stats.known],
      ["Unknown or unmapped", stats.total - stats.known], ["Cancelled", stats.cancelled],
      ["Cancellation rate", rate(stats.cancelled, stats.known)],
    ].map(([name, value]) => {
      const card = element("div", undefined, "lab-metric");
      card.append(element("strong", value.toLocaleString()), element("span", name));
      return card;
    }));
    $.denominator.textContent = stats.known
      ? stats.cancelled + " cancelled ÷ " + stats.known + " " + unit + " with known status."
      : "No known cancellation statuses. The cancellation rate has no denominator.";
    if ($.date.value !== "") renderGroup("Monthly rates", stats.monthly, "month", stats.invalidDates);
    if ($.category.value !== "") renderGroup("Category rates", stats.categories, "category", stats.blankCategories);
    $.charts.hidden = $["chart-privacy"].hidden = !chartSlots.length;
    $.results.hidden = false;
    status($["analysis-status"], "Statistics calculated.");
    const eligible = stats.unit === "order" && stats.known >= 10;
    $.returns.disabled = !eligible;
    $.returns.max = stats.known;
    $["report-help"].textContent = eligible
      ? "The report will cover " + stats.known + " verified orders with known cancellation status."
      : "The API requires at least 10 known-status orders verified by unique IDs. Local statistics are still available.";
  } catch (error) {
    status($["analysis-status"], error.message, true);
  }
});

$.charts.addEventListener("click", () => {
  for (const { title, config, chart } of chartSlots) {
    const url = new URL("https://quickchart.io/chart");
    url.search = new URLSearchParams({ chart: JSON.stringify(config), version: "4", width: "700", height: "320" });
    const image = element("img");
    image.alt = title + " for up to 18 eligible groups. See the table for exact values.";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => {
      chart.replaceChildren(element("p", "QuickChart could not render this chart. Use the table below."));
    }, { once: true });
    chart.replaceChildren(image);
    image.src = url.href;
  }
});

$.returns.addEventListener("input", () => clearReport());
$.report.addEventListener("click", async () => {
  if (activeRequest) return;
  const request = new AbortController();
  activeRequest = request;
  $.report.disabled = true;
  $["report-output"].replaceChildren();
  status($["report-status"], "Generating report from verified aggregates…");
  const timer = setTimeout(() => request.abort(), 90000);
  try {
    const payload = reportPayload(stats, $.returns.value);
    const response = await fetch(API, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: request.signal,
    });
    if (!response.ok) {
      const messages = { 403: "This frontend origin is not allowed.", 422: "The API rejected the aggregate counts.",
        429: "Report limit reached. Try again in a minute.", 503: "The report provider is not configured.",
        504: "The report provider timed out." };
      throw new Error(messages[response.status] || "Research API returned HTTP " + response.status + ".");
    }
    const report = await response.json();
    const lists = ["findings", "recommended_charts", "limitations"];
    if (!report || typeof report.summary !== "string" || !lists.every(key =>
      Array.isArray(report[key]) && report[key].every(item => typeof item === "string"))) {
      throw new Error("The API returned an invalid report.");
    }
    if (activeRequest !== request) return;
    $["report-output"].append(element("h4", "Summary"), element("p", report.summary));
    lists.forEach((key, i) => {
      const list = element("ul");
      report[key].forEach(item => list.append(element("li", item)));
      $["report-output"].append(element("h4", ["Findings", "Recommended charts", "Limitations"][i]), list);
    });
    status($["report-status"], "Live report received.");
  } catch (error) {
    if (activeRequest === request) status($["report-status"], request.signal.aborted ? "Research report timed out." :
      error instanceof TypeError ? "Could not reach the Research API. Check your connection and the frontend’s CORS configuration." :
      error.message, true);
  } finally {
    clearTimeout(timer);
    if (activeRequest === request) {
      activeRequest = null;
      updateReportButton();
    }
  }
});
