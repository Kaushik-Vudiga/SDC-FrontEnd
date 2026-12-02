import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { randomUUID } from "node:crypto";

const script = readFileSync(new URL("./prediction.js", import.meta.url), "utf8");
const ids = ["prediction-form", "purchase-date", "purchase-hour", "customer-state", "customer-city",
  "predict-button", "try-again-button", "form-message", "history-save-warning",
  "result-empty", "result-loading", "result-success", "result-error", "result-status",
  "result-summary", "result-pill", "result-symbol", "probability-value", "probability-track",
  "probability-bar", "result-error-message"];

function fixture() {
  const listeners = new Map();
  const node = () => ({
    value: "", textContent: "", style: {}, validity: { valid: true },
    addEventListener(name, callback) { listeners.set(this, { ...listeners.get(this), [name]: callback }); },
    classList: { toggle() {}, remove() {}, add() {} },
    querySelector() { return { textContent: "" }; },
    closest() { return this; },
    setAttribute() {}, removeAttribute() {},
  });
  const nodes = Object.fromEntries(ids.map(id => [id, node()]));
  const document = node();
  document.getElementById = id => nodes[id];
  document.querySelector = () => ({ lastChild: {} });
  let savedEvents = 0;
  document.dispatchEvent = () => { savedEvents++; };
  const requests = [];
  let finish;
  vm.runInNewContext(script, {
    document, window: { setTimeout, clearTimeout }, AbortController, Event, console, crypto: { randomUUID },
    getPredictionSession: () => "a".repeat(64),
    fetch: (url, options) => {
      requests.push({ url, options });
      return new Promise(resolve => { finish = resolve; });
    },
  });
  listeners.get(document).DOMContentLoaded();
  for (const [name, value] of Object.entries({
    "purchase-date": "2018-08-15", "purchase-hour": "14", "customer-state": "SP", "customer-city": "Sao Paulo",
  })) nodes[name].value = value;
  const handle = listeners.get(nodes["prediction-form"]);
  return { nodes, requests, submit: () => handle.submit({ preventDefault() {} }), reset: handle.reset,
    finish: (saved = true) => finish({ ok: true, json: async () => ({
      cancellation_prediction: 1, cancellation_probability: .5095, status: "Canceled", history: { saved },
    }) }),
    events: () => savedEvents,
  };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test("reset makes no request and ignores a late response", async () => {
  const f = fixture();
  f.submit();
  f.submit();
  assert.equal(f.requests.length, 1);
  const payload = JSON.parse(f.requests[0].options.body);
  assert.equal(payload.original_inputs.customer_city, "Sao Paulo");
  assert.equal(payload.customer_city, "sao paulo");
  f.reset();
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].options.signal.aborted, true);
  f.finish();
  await settle();
  assert.equal(f.nodes["result-empty"].hidden, false);
  assert.equal(f.nodes["result-success"].hidden, true);
  assert.equal(f.events(), 0);
});

test("a save warning preserves prediction and the retry UUID", async () => {
  const f = fixture();
  f.submit();
  f.finish(false);
  await settle();
  assert.equal(f.nodes["result-success"].hidden, false);
  assert.equal(f.nodes["history-save-warning"].hidden, false);
  f.submit();
  assert.equal(f.requests[0].options.headers["X-Prediction-Request"], f.requests[1].options.headers["X-Prediction-Request"]);
  f.finish();
  await settle();
  assert.equal(f.nodes["history-save-warning"].hidden, true);
  assert.equal(f.events(), 1);
  f.reset();
  assert.equal(f.requests.length, 2);
  assert.equal(f.events(), 1);
});
