"use strict";

// The browser stores only an opaque credential. All records live on the server.
let historySessionInMemory;
function getPredictionSession() {
  try {
    const saved = localStorage.getItem("olist.prediction-session.v1");
    if (/^[0-9a-f]{64}$/.test(saved)) return saved;
  } catch { /* Some browsers block persistent storage. */ }
  if (!historySessionInMemory) {
    historySessionInMemory = Array.from(crypto.getRandomValues(new Uint8Array(32)),
      byte => byte.toString(16).padStart(2, "0")).join("");
  }
  try { localStorage.setItem("olist.prediction-session.v1", historySessionInMemory); } catch { /* Session stays in memory. */ }
  return historySessionInMemory;
}

document.addEventListener("DOMContentLoaded", () => {
  const byId = id => document.getElementById(id);
  const dialog = byId("prediction-history-dialog");
  if (!dialog) return;
  const open = byId("open-prediction-history");
  const list = byId("history-list");
  const details = byId("history-details");
  const filters = byId("history-filters");
  const table = byId("history-table");
  const body = table.tBodies[0];
  const pagination = dialog.querySelector(".history-pagination");
  const status = byId("history-status");
  const back = byId("history-back");
  const previous = byId("history-previous");
  const next = byId("history-next");
  let page = 1;
  let selectedFilters = new URLSearchParams();
  let active;
  let detailTrigger;
  let listStatus = "";

  const formatDate = value => {
    const date = new Date(value);
    return Number.isFinite(+date)
      ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" }).format(date)
      : "Unavailable";
  };
  const percent = value => Number.isFinite(value) ? (value * 100).toFixed(2).replace(/\.?0+$/, "") + "%" : "Unavailable";
  const risk = value => ({ low: "Low", moderate: "Moderate", high: "High" }[value] ?? "Unavailable");

  async function request(path, render) {
    active?.abort();
    const controller = new AbortController();
    active = controller;
    const timeout = setTimeout(() => controller.abort("timeout"), PREDICTION_CONFIG.timeoutMs);
    status.textContent = "Loading Prediction History…";
    try {
      const response = await fetch(API_BASE_URL + path, {
        headers: { "X-Prediction-Session": getPredictionSession(), Accept: "application/json" },
        signal: controller.signal, cache: "no-store",
      });
      if (!response.ok) {
        const message = response.status === 422 ? "Check your search and filters."
          : response.status === 404 ? "Could not find the requested Prediction History data."
          : "Prediction History is temporarily unavailable. Try again.";
        throw new Error(message);
      }
      const data = await response.json();
      if (active !== controller || !dialog.open) return;
      render(data);
    } catch (error) {
      if (active === controller && dialog.open) {
        status.textContent = controller.signal.reason === "timeout" ? "Prediction History took too long to load. Try again."
          : error instanceof TypeError ? "Could not reach Prediction History. Check your connection and try again." : error.message;
      }
    } finally {
      clearTimeout(timeout);
      if (active === controller) active = null;
    }
  }

  function load() {
    details.hidden = true;
    list.hidden = false;
    table.hidden = pagination.hidden = true;
    body.replaceChildren();
    const params = new URLSearchParams(selectedFilters);
    params.set("page", String(page));
    request("/prediction-history?" + params, data => {
      if (!Array.isArray(data?.items) || !Number.isInteger(data.total)) throw new Error("Prediction History returned an unreadable result.");
      for (const item of data.items) {
        const input = item.input_features;
        const row = body.insertRow();
        for (const value of [item.id, formatDate(item.created_at), input.purchase_date,
          input.customer_city + " / " + input.customer_state, item.status,
          percent(item.cancellation_probability), risk(item.risk_level)]) {
          row.insertCell().textContent = value;
        }
        const button = document.createElement("button");
        button.type = "button";
        button.className = "button prediction-outline";
        button.textContent = "View details";
        button.setAttribute("aria-label", "View details for prediction " + item.id);
        button.addEventListener("click", () => {
          detailTrigger = button;
          view(item.id);
        });
        row.insertCell().append(button);
      }
      const lastPage = Math.max(1, Math.ceil(data.total / data.page_size));
      table.hidden = data.items.length === 0;
      pagination.hidden = lastPage <= 1;
      previous.disabled = page <= 1;
      next.disabled = page >= lastPage;
      byId("history-page").textContent = "Page " + page + " of " + lastPage;
      listStatus = data.total ? "Showing " + data.total + " of " + data.total_all + " in Prediction History."
        : data.total_all ? "No predictions in Prediction History match these filters." : "Prediction History is empty.";
      status.textContent = listStatus;
    });
  }

  function view(id) {
    list.hidden = true;
    details.hidden = false;
    back.focus();
    const values = byId("history-record");
    values.replaceChildren();
    request("/prediction-history/" + encodeURIComponent(id), record => {
      const input = record.input_features;
      for (const [name, value] of Object.entries({
        "Prediction ID": record.id, "Purchase date": input.purchase_date, "Purchase hour": input.purchase_hour,
        "Customer state": input.customer_state, "Customer city": input.customer_city,
        "Outcome": record.status, "Cancellation probability": percent(record.cancellation_probability),
        "Risk level": risk(record.risk_level), "Model version": record.model_version,
        "Predicted at (UTC)": formatDate(record.created_at),
      })) {
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = name;
        description.textContent = value ?? "Unavailable";
        values.append(term, description);
      }
      status.textContent = "";
    });
  }

  open.addEventListener("click", () => { dialog.showModal(); page = 1; load(); });
  dialog.addEventListener("close", () => { active?.abort(); active = null; open.focus(); });
  back.addEventListener("click", () => {
    active?.abort();
    active = null;
    details.hidden = true;
    list.hidden = false;
    status.textContent = listStatus;
    (detailTrigger || filters.querySelector("input")).focus();
  });
  filters.addEventListener("submit", event => {
    event.preventDefault();
    selectedFilters = new URLSearchParams();
    for (const [key, value] of new FormData(filters)) {
      if (value.trim()) selectedFilters.set(key, value.trim());
    }
    page = 1;
    load();
  });
  previous.addEventListener("click", () => { page--; load(); });
  next.addEventListener("click", () => { page++; load(); });
  document.addEventListener("prediction-saved", () => {
    if (dialog.open && details.hidden) { page = 1; load(); }
  });
});
