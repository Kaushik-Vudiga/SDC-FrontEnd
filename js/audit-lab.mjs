import { MAX_BYTES, parseCsv } from "./research-data.mjs";
import { describeDataset, MAX_ROWS, projectDataset, sampleCsv } from "./audit-data.mjs";

const endpoint = "https://sdc-research-api.onrender.com/model-audit";
const get = id => document.getElementById("audit-" + id);
let active;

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

const percent = value => Number.isFinite(value) ? (100 * value).toFixed(2) + "%" : "—";
const score = value => Number.isFinite(value) ? value.toFixed(3) : "—";
const safelyDisplay = value => value.length > 160 ? value.slice(0, 160) + "…" : value || "—";

function drawCurve(canvas, points) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  const left = 38, top = 15, right = width - 15, bottom = height - 30;
  const px = x => left + x * (right - left);
  const py = y => bottom - y * (bottom - top);
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = "#d9cdc0";
  ctx.fillStyle = "#263b39";
  ctx.font = "13px system-ui";
  for (let i = 0; i <= 4; i++) {
    const ratio = i / 4;
    ctx.beginPath();
    ctx.moveTo(left, py(ratio));
    ctx.lineTo(right, py(ratio));
    ctx.stroke();
    ctx.fillText(String(ratio), 4, py(ratio) + 4);
    ctx.fillText(String(ratio), px(ratio) - 8, bottom + 21);
  }
  ctx.strokeStyle = "#315f5b";
  ctx.lineWidth = 3;
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(px(x), py(y)) : ctx.moveTo(px(x), py(y)));
  ctx.stroke();
}

function renderAudit(result) {
  get("results").hidden = false;
  get("compatibility").textContent = result.state === "scored"
    ? result.predictions.length + " of " + get("health").dataset.rowCount + " rows scored."
    : result.state === "model_unavailable" ? "Feature validation completed. Model scoring unavailable."
      : "No rows can be scored.";
  table(get("issues"), ["Feature", "Invalid rows", "Validation note"],
    Object.entries(result.invalid_features).map(([name, item]) => [name, item.count, item.reason]));
  get("issues").hidden = !Object.keys(result.invalid_features).length;
  get("examples").textContent = result.invalid_examples.length
    ? "First invalid data records (excluding the header): " + result.invalid_examples.map(x => x.record).join(", ") : "";
  get("unseen").textContent = result.unseen
    ? Object.entries(result.unseen).map(([name, count]) => name + ": " + count + " scored rows").join(" · ")
    : "Unavailable until the fitted model loads.";
  get("findings").replaceChildren(...result.findings.map(text => element("li", text)));
  get("predictions").hidden = !result.risk;
  get("evaluation").hidden = !result.evaluation;
  if (result.risk) {
    metrics(get("risk"), Object.entries(result.risk).map(([name, count]) => [name + " risk", count]));
    table(get("scores"), ["Data record", "Model prediction", "Cancellation probability", "Risk"],
      result.predictions.map(item => [item.record, item.prediction ? "Cancelled" : "Not cancelled",
        percent(item.probability), item.risk]));
  }
  if (result.evaluation) {
    const e = result.evaluation;
    get("coverage").textContent = e.labelled + " scored rows with recognized labels, including " +
      e.positives + " cancellations. Undefined metrics are shown as a dash.";
    metrics(get("performance"), [["Accuracy", score(e.accuracy)], ["Precision", score(e.precision)],
      ["Recall", score(e.recall)], ["F1", score(e.f1)], ["ROC-AUC", score(e.roc_auc)]]);
    table(get("matrix"), ["Actual class", "Predicted not cancelled", "Predicted cancelled"],
      [["Not cancelled", ...e.confusion_matrix[0]], ["Cancelled", ...e.confusion_matrix[1]]]);
    table(get("thresholds"), ["Score threshold", "Precision", "Recall", "F1"],
      e.thresholds.map(t => [t.threshold.toFixed(2), score(t.precision), score(t.recall), score(t.f1)]));
    get("curves").hidden = !e.roc;
    if (e.roc) {
      drawCurve(get("roc"), e.roc);
      drawCurve(get("pr"), e.precision_recall);
      table(get("roc-points"), ["False positive rate", "True positive rate"],
        e.roc.map(pair => pair.map(score)));
      table(get("pr-points"), ["Recall", "Precision"], e.precision_recall.map(pair => pair.map(score)));
    }
  }
}

async function loadDataset(read, name, demo = false) {
  active?.abort();
  const operation = new AbortController();
  active = operation;
  const status = get("status");
  status.textContent = "Reading " + name + "…";
  get("health").hidden = get("results").hidden = true;
  let timeout;
  try {
    const source = await read();
    if (active !== operation) return;
    const dataset = parseCsv(source);
    const health = describeDataset(dataset);
    metrics(get("summary"), [["Rows", health.rows], ["Columns", health.columns.length],
      ["Missing cells", health.missing], ["Duplicate rows", health.duplicates]]);
    get("health").dataset.rowCount = String(health.rows);
    table(get("columns"), ["Column", "Inferred type", "Missing cells"],
      health.columns.map(c => [c.name, c.type, c.missing]));
    table(get("preview"), dataset.headers, dataset.rows.slice(0, 5).map(row => row.map(safelyDisplay)));
    get("health").hidden = false;
    const { missing, payload } = projectDataset(dataset, demo);
    if (missing.length) {
      status.textContent = "Incompatible with the model. Missing columns: " + missing.join(", ") + ".";
      return;
    }
    if (dataset.rows.length > MAX_ROWS) {
      status.textContent = "Dataset health is shown above. Batch scoring is limited to 2,000 rows per upload.";
      return;
    }
    const body = JSON.stringify(payload);
    if (new TextEncoder().encode(body).length > 2 * 1024 * 1024) {
      status.textContent = "Dataset health is shown above. Projected scoring data exceeds 2 MiB.";
      return;
    }
    status.textContent = "Checking feature compatibility and requesting batch predictions…";
    timeout = setTimeout(() => operation.abort(), 90000);
    const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" }, body, signal: operation.signal,
    });
    if (!response.ok) throw new Error("Audit service returned HTTP " + response.status + ".");
    const result = await response.json();
    if (active !== operation) return;
    renderAudit(result);
    status.textContent = result.state === "scored" ? "Audit complete for " + name + "." :
      "Audit checks complete. No model scores were generated.";
  } catch (error) {
    if (active !== operation) return;
    status.textContent = operation.signal.aborted ? "Audit request timed out." :
      error instanceof TypeError ? "Could not read the file or reach the audit service. Any dataset health results remain available." : error.message;
  } finally {
    clearTimeout(timeout);
  }
}

get("file").addEventListener("change", event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  loadDataset(async () => {
    if (file.size > MAX_BYTES) throw new Error("CSV exceeds the 5 MiB upload limit.");
    try { return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error("The file could not be read as UTF-8 CSV."); }
  }, file.name);
});
for (const button of document.querySelectorAll("[data-audit-sample]")) {
  button.addEventListener("click", () =>
    loadDataset(() => sampleCsv(button.dataset.auditSample), button.querySelector("strong").textContent.trim(), true));
}
