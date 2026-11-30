import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv, analyze, rate, reportPayload, chartConfig } from "./research-data.mjs";

test("CSV handles BOM, CRLF, escaped quotes, commas and multiline fields", () => {
  const data = parseCsv('\uFEFFid,notes,status\r\n1,"a,\r\n""b""",yes\r\n2,,no\r\n');
  assert.deepEqual(data.rows, [["1", 'a,\r\n"b"', "yes"], ["2", "", "no"]]);
  assert.deepEqual(data.missing, [0, 1, 0]);
  assert.deepEqual(parseCsv('status\n""\nC').missing, [1]);
});

test("malformed and empty datasets are rejected", () => {
  for (const invalid of ['a,b\n1,"2', "a,b\n1", "a,a\n1,2", "a,b\n", 'a,b\n1,"2"x']) {
    assert.throws(() => parseCsv(invalid));
  }
});

test("known statuses determine denominators and grouped rates", () => {
  const csv = parseCsv("id,status,date,category\n1,C,2024-01-01,A\n2,N,2024-01-02,A\n3,U,2024-02-01,B\n4,,2024-02-30,");
  const opts = { unit: "order", column: 1, mapping: new Map([["C","yes"],["N","no"],["U","unknown"]]), id: 0, date: 2, category: 3 };
  const stats = analyze(csv, opts);
  assert.deepEqual([stats.total, stats.known, stats.cancelled, stats.invalidDates, stats.blankCategories], [4, 2, 1, 1, 1]);
  assert.equal(rate(stats.cancelled, stats.known), "50.0%");
  assert.equal(rate(stats.monthly[1].cancelled, stats.monthly[1].known), "Unavailable");
  assert.equal(stats.categories[0].known, 2);
  assert.throws(() => analyze(csv, { ...opts, id: 3 }), /unique/);
  assert.throws(() => analyze(csv, { ...opts, column: null }), /Select/);
});

test("only verified order aggregates and explicit returns can be sent", () => {
  const stats = { unit: "order", known: 10, cancelled: 2 };
  assert.deepEqual(reportPayload(stats, "0"), { orders: 10, returns: 0, cancellations: 2 });
  for (const value of ["", "11", "0.5", "-1"]) assert.throws(() => reportPayload(stats, value));
  assert.throws(() => reportPayload({ ...stats, unit: "item" }, "0"));
});

test("QuickChart config strips real labels and suppresses small groups", () => {
  const config = chartConfig([
    { label: "private label A", known: 9, cancelled: 4 },
    { label: "private label B", known: 20, cancelled: 5 },
  ], "category");
  assert.deepEqual(config.data.labels, ["Group 2"]);
  assert.deepEqual(config.data.datasets[0].data, [25]);
  assert.doesNotMatch(JSON.stringify(config), /private label/);
});
