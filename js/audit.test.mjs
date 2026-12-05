import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "./research-data.mjs";
import { describeDataset, projectDataset, REQUIRED, sampleCsv } from "./audit-data.mjs";

test("CSV parser handles escaped quotes and newlines and rejects malformed data", () => {
  const csv = parseCsv('\uFEFFa,b\r\n1,"a,\r\n""b"""\r\n2,\r\n');
  assert.deepEqual(csv.rows, [["1", 'a,\r\n"b"'], ["2", ""]]);
  assert.deepEqual(csv.missing, [0, 1]);
  for (const bad of ['a,b\n1,"2', "a,b\n1", "a,a\n1,2", "a,b\n", 'a,b\n1,"2"x']) {
    assert.throws(() => parseCsv(bad));
  }
});

test("dataset health counts duplicates, missing cells and infers types", () => {
  const data = describeDataset(parseCsv("n,d,b,blank\n1,2018-08-15,true,\n1,2018-08-15,true,\n2.5,,false,"));
  assert.equal(data.rows, 3);
  assert.equal(data.duplicates, 1);
  assert.equal(data.missing, 4);
  assert.deepEqual(data.columns.map(c => c.type), ["Number", "Date/time", "Boolean", "Empty"]);
});

test("audit sends only model features and known label columns", () => {
  const data = parseCsv(sampleCsv("labelled").replace(/^/, "CUSTOMER_ID,").replace(/\n/g, "\nsecret-id,"));
  const { missing, payload } = projectDataset(data, true);
  assert.deepEqual(missing, []);
  assert.deepEqual(payload.columns, [...REQUIRED, "order_status"]);
  assert.equal(payload.demo, true);
  assert.doesNotMatch(JSON.stringify(payload), /secret-id/);
  assert.throws(() => projectDataset(parseCsv("customer_city,CUSTOMER_CITY\nA,B")), /unique/i);
});

test("sample cards have labelled, unlabelled and intentionally incomplete datasets", () => {
  const labelled = projectDataset(parseCsv(sampleCsv("labelled")), true);
  assert.ok(labelled.payload.columns.includes("order_status"));
  assert.deepEqual(projectDataset(parseCsv(sampleCsv("unlabelled"))).payload.columns, REQUIRED);
  assert.deepEqual(projectDataset(parseCsv(sampleCsv("incomplete"))).missing, ["customer_city"]);
});
