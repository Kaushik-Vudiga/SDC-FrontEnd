import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv, discoverPatterns, observations, sampleCsv } from "./research-data.mjs";

const analyse = csv => discoverPatterns(parseCsv(csv));

test("CSV quoting, blank cells, bad row widths and duplicate headers", () => {
  const csv = parseCsv('\uFEFFa,b\r\n1,"a,\r\n""b"""\r\n2,\r\n');
  assert.deepEqual(csv.rows, [["1", 'a,\r\n"b"'], ["2", ""]]);
  assert.deepEqual(csv.missing, [0, 1]);
  for (const bad of ['a,b\n1,"2', "a,b\n1", "a,a\n1,2", "a,b\n", 'a,b\n1,"2"x']) {
    assert.throws(() => parseCsv(bad));
  }
});

test("built-in labelled demo calculates a known rate and ranked hotspots", () => {
  const result = analyse(sampleCsv("labelled"));
  assert.equal(result.known, 40);
  assert.equal(result.cancelled, 12);
  assert.equal(result.rate, .3);
  assert.equal(result.hotspots.length, 4);
  for (const segment of result.hotspots) {
    assert.equal(segment.total, 20);
    assert.equal(segment.cancelled, 10);
    assert.equal(segment.rate, .5);
    assert.equal(segment.multiplier, .5 / .3);
  }
  assert.ok(result.patterns.some(group => group.feature === "Month" && group.value === "2018-07"));
});

test("unlabelled and incomplete samples stay useful without inventing outcomes", () => {
  const absent = analyse(sampleCsv("unlabelled"));
  assert.equal(absent.rate, null);
  assert.equal(absent.missingLabels, 40);
  assert.deepEqual(absent.hotspots, []);
  const incomplete = analyse(sampleCsv("incomplete"));
  assert.equal(incomplete.duplicates, 1);
  assert.equal(incomplete.known, 32);
  assert.equal(incomplete.cancelled, 9);
  assert.equal(incomplete.missingLabels, 8);
  assert.ok(incomplete.missing > 0);
  assert.ok(observations(incomplete).suggestions.length);
});

test("missing, invalid and conflicting outcomes and repeated IDs are excluded", () => {
  const result = analyse("order_id,is_cancelled,order_status\n" +
    "1,1,canceled\n1,1,canceled\n2,0,delivered\n3,,shipped\n4,,\n5,1,delivered\n" +
    "6,1,canceled\n6,0,delivered\n,1,canceled");
  assert.equal(result.duplicates, 1);
  assert.equal(result.excludedIds, 3);
  assert.equal(result.known, 2);
  assert.equal(result.unknown, 2);
  assert.equal(result.missingLabels, 1);
  assert.equal(result.rate, .5);
  assert.deepEqual(result.hotspots, []);
});

test("zero cancellations and small segments are handled safely", () => {
  const zero = analyse("order_id,customer_state,is_canceled\n" +
    Array.from({ length: 12 }, (_, i) => i + ",RO,0").join("\n"));
  assert.equal(zero.rate, 0);
  assert.equal(zero.patterns[0].multiplier, null);
  assert.deepEqual(zero.hotspots, []);
  const tiny = analyse("customer_state,is_canceled\nRJ,0\nSP,1\nSP,0\nRS,0");
  assert.equal(tiny.rate, .25);
  assert.equal(tiny.byOrder, false);
  assert.deepEqual(tiny.hotspots, []);
});

test("raw Olist timestamps provide weekday and hour only when valid", () => {
  const result = analyse("order_id,order_purchase_timestamp,order_status\n" +
    "1,2018-08-15 14:00:00,delivered\n2,2018-02-30 14:00:00,canceled");
  assert.equal(result.rate, .5);
  assert.ok(result.patterns.some(group => group.feature === "Hour" && group.value === "14:00" && group.total === 1));
  assert.ok(result.patterns.some(group => group.feature === "Weekday" && group.value === "Wednesday"));
});

test("hotspot output stops at five even when eligible segments overlap", () => {
  const rows = Array.from({ length: 40 }, (_, i) =>
    i + "," + (i < 20 ? "SP,Sao Paulo,2018-08-15 14:00:00,1" : "RJ,Rio,2018-09-23 09:00:00,0"));
  const result = analyse(["order_id,customer_state,customer_city,order_purchase_timestamp,is_canceled", ...rows].join("\n"));
  assert.ok(result.patterns.filter(segment => segment.multiplier > 1).length >= 5);
  assert.equal(result.hotspots.length, 5);
});

test("common retail headers support date-only, category and case-insensitive historical status", () => {
  const result = analyse("Order Number,Order Date,Product Category,Status,Returned\n" +
    "1,2026-01-01,Fashion,DELIVERED,yes\n2,2026-01-02,fashion,cancelled,no\n" +
    "3,2026-02-02,Electronics,Canceled,yes\n4,2026-02-02,Electronics,returned,yes\n" +
    "5,2026-02-30,Fashion,delivered,no");
  assert.ok(result.byOrder);
  assert.equal(result.cancelled, 2);
  assert.equal(result.known, 4);
  assert.equal(result.unknown, 1);
  const counts = feature => result.patterns.filter(group => group.feature === feature)
    .map(({ value, total, cancelled }) => [value, total, cancelled]);
  assert.deepEqual(counts("Category"), [["Fashion", 3, 1], ["Electronics", 1, 1]]);
  assert.deepEqual(counts("Month"), [["2026-01", 2, 1], ["2026-02", 1, 1]]);
  assert.deepEqual(counts("Weekday"), [["Thursday", 1, 0], ["Friday", 1, 1], ["Monday", 1, 1]]);
  assert.deepEqual(counts("Hour"), []);
});

test("return flags alone cannot supply a cancellation label", () => {
  const result = analyse("order_id,returned\n1,yes\n2,no");
  assert.equal(result.known, 0);
  assert.equal(result.missingLabels, 2);
  assert.equal(result.rate, null);
});

test("category hotspots require ten known outcomes", () => {
  const rows = Array.from({ length: 30 }, (_, i) =>
    (i < 9 ? "Nine,cancelled" : i < 19 ? "Ten,CANCELED" : "Baseline,delivered") + "," + i);
  const result = analyse(["product-category,status,order-id", ...rows].join("\n"));
  assert.deepEqual(result.hotspots.map(group => [group.value, group.total]), [["Ten", 10]]);
});
