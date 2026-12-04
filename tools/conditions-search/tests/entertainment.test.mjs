// Entertainment Commission permit records (entertainment.js, data/entertainment.json): which searches bring records
// up and which never do, on made-up records and on the real data; and the data file itself (every record whole, the
// counts its head gives, nothing the public site refuses). Run: node --test tools/conditions-search/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  daysToIssue,
  entertainmentAt,
  entertainmentDay,
  entertainmentNotes,
  licenceLine,
  prepareEntertainment,
  titleCase,
} from "../entertainment.js";
import { parseQuery, search } from "../search.js";

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(here, "..", "data", "entertainment.json"), "utf8"));
const conditions = JSON.parse(readFileSync(join(here, "..", "data", "conditions.json"), "utf8")).conditions;
const source = readFileSync(join(here, "..", "data", "entertainment-source.csv"), "utf8");

const rec = (row, key, extra = {}) => ({
  row, name: `Venue ${row}`, address: key, key, status: "Active", active: ["LLP"], inactive: [], submitted: `2024-01-${String(row).padStart(2, "0")}`, issued: null, ...extra,
});
const made = {
  records: [
    rec(2, "100 FRONT ST"),
    rec(3, "100 FRONT ST", { status: "Withdrawn", submitted: "2021-05-05" }),
    rec(4, "240 FRONT ST"),
    rec(5, "300 19TH AVE"),
    rec(6, "301 19TH ST"),
    rec(7, "9 WEST PORTAL AVE"),
    rec(8, "324 SOUTH VAN NESS AVE"),
    rec(9, "412 BROADWAY"),
    rec(10, "PIER 48"),
    rec(11, "201 9TH ST"),
    rec(12, "65 POST ST"),
    rec(13, "3040 22ND ST"),
    rec(14, "1 MAIN ST"),
  ],
};
const rows = q => entertainmentAt(made, q).records.map(r => r.row);
const kind = q => entertainmentAt(made, q).kind;

test("an address is its house number followed by its street, with or without the street type, among other words", () => {
  for (const q of ["100 Front", "100 front st", "100 Front Street", "100 FRONT ST.", "100 Front St noise", "noise 100 Front St", "100 Front St, San Francisco"]) {
    assert.deepEqual(rows(q), [2, 3], q);
    assert.equal(kind(q), "address", q);
  }
  // newest submission first
  assert.equal(entertainmentAt(made, "100 Front").records[0].submitted, "2024-01-02");
  assert.equal(entertainmentAt(made, "100 Front").where, "100 Front St");
});

test("a street type that is not the record's finds nothing, and another house number is not a street search", () => {
  assert.deepEqual(rows("100 Front Ave"), []);
  assert.deepEqual(rows("300 19th St"), []);
  assert.deepEqual(rows("300 19th Ave"), [5]);
  assert.deepEqual(rows("301 19th St"), [6]);
  // nobody is at 150 Front St: the visitor asked about one address, so the street's other records stay away
  assert.deepEqual(rows("150 Front St"), []);
  assert.deepEqual(rows("150 Front"), []);
});

test("a street is its name with its type, or its name as the whole search", () => {
  assert.deepEqual(rows("Front St"), [2, 3, 4]);
  assert.deepEqual(rows("Front Street noise"), [2, 3, 4]);
  assert.deepEqual(rows("front"), [2, 3, 4]);
  assert.equal(kind("Front St"), "street");
  assert.equal(entertainmentAt(made, "Front St").where, "Front St");
  // by house number, then newest first
  assert.deepEqual(rows("Front St").slice(0, 2), [2, 3]);
  // the name alone finds the street whatever its type; with a type it is that street only
  assert.deepEqual(rows("19th"), [5, 6]);
  assert.equal(entertainmentAt(made, "19th").where, "19th Ave and 19th St");
  assert.deepEqual(rows("19th St"), [6]);
  assert.deepEqual(rows("19th Avenue"), [5]);
  assert.deepEqual(rows("broadway"), [9]);
});

test("an ordinary word that is also a street never brings records up", () => {
  for (const q of ["front door", "main entrance", "post a notice", "posted", "the front", "Front noise", "noise", "10 p.m.", "500 feet", "st", "street", "24", "2022", "94110", "", "   "]) {
    assert.deepEqual(rows(q), [], JSON.stringify(q));
    assert.equal(kind(q), "", JSON.stringify(q));
  }
});

test("directions, ordinals and written-out numbers are read as the conditions search reads them", () => {
  assert.deepEqual(rows("W Portal"), [7]);
  assert.deepEqual(rows("9 W Portal Ave"), [7]);
  assert.deepEqual(rows("West Portal Avenue"), [7]);
  // Van Ness Ave is another street than South Van Ness Ave
  assert.deepEqual(rows("Van Ness"), []);
  assert.deepEqual(rows("Van Ness Ave"), []);
  assert.deepEqual(rows("South Van Ness"), [8]);
  assert.deepEqual(rows("324 S Van Ness Ave"), [8]);
  assert.deepEqual(rows("201 ninth st"), [11]);
  assert.deepEqual(rows("201 09th St"), [11]);
  assert.deepEqual(rows("3040 22 St"), [13]);
  assert.deepEqual(rows("22 St"), [13]);
  assert.deepEqual(rows("22"), []);
});

test("a place written without a house number answers to its words side by side", () => {
  assert.deepEqual(rows("Pier 48"), [10]);
  assert.deepEqual(rows("pier 48 sound"), [10]);
  assert.deepEqual(rows("pier"), []);
  assert.deepEqual(rows("48 pier"), []);
});

test("the lines a record shows: its licences in words, its dates, the days to issue", () => {
  const codes = { POE: "Place of Entertainment", EHP: "Extended Hours Premises", BP: "Billiard or Pool Tables" };
  assert.equal(licenceLine({ active: ["POE", "EHP"], inactive: [] }, codes), "Place of Entertainment, Extended Hours Premises");
  assert.equal(licenceLine({ active: [], inactive: ["POE"] }, codes), "Place of Entertainment");
  assert.equal(licenceLine({ active: ["POE"], inactive: ["BP"] }, codes), "Place of Entertainment (active); Billiard or Pool Tables (inactive)");
  assert.equal(licenceLine({ active: ["XYZ"], inactive: [] }, codes), "XYZ");
  assert.equal(licenceLine({ active: [], inactive: [] }, codes), "No licence type on the record");
  assert.equal(daysToIssue({ submitted: "2024-01-11", issued: "2025-10-01" }), 629);
  assert.equal(daysToIssue({ submitted: "2024-03-09", issued: "2024-03-11" }), 2); // across the clock change
  assert.equal(daysToIssue({ submitted: "2024-01-11", issued: null }), null);
  assert.equal(entertainmentDay("2019-01-16"), "16 Jan 2019");
  assert.equal(entertainmentDay("2023-09-27"), "27 Sep 2023");
  assert.equal(entertainmentDay(null), "");
  assert.equal(entertainmentDay("not a date"), "");
  assert.equal(titleCase("3040 22ND ST"), "3040 22nd St");
  assert.equal(titleCase("9 WEST PORTAL AVE"), "9 West Portal Ave");
});

test("no data, or data of another shape, finds nothing and does not throw", () => {
  for (const bad of [null, undefined, {}, { records: "x" }, []]) {
    assert.deepEqual(entertainmentAt(bad, "100 Front St"), { kind: "", where: "", records: [] });
    assert.deepEqual(prepareEntertainment(bad), []);
    assert.deepEqual(entertainmentNotes(bad), []);
  }
});

// ---- the real data ------------------------------------------------------------------------------------------------

test("the data file holds every row of the Commission's sheet, whole and in its order", () => {
  const lines = source.trimEnd().split("\n");
  assert.equal(data.records.length, lines.length - 1);
  assert.equal(data.count, data.records.length);
  assert.deepEqual(data.records.map(r => r.row), data.records.map((_, i) => i + 2));
  const statuses = {};
  for (const r of data.records) {
    assert.ok(r.name && r.address && r.key, `row ${r.row}: a name, an address and its key`);
    assert.match(r.submitted, /^\d{4}-\d\d-\d\d$/, `row ${r.row}`);
    if (r.issued !== null) {
      assert.match(r.issued, /^\d{4}-\d\d-\d\d$/, `row ${r.row}`);
      assert.ok(r.issued >= r.submitted, `row ${r.row}: issued before it was submitted`);
    }
    for (const c of [...r.active, ...r.inactive]) assert.ok(data.codes[c], `row ${r.row}: licence code ${c} has no name`);
    assert.equal(r.key, r.key.toUpperCase());
    assert.equal(r.name, r.name.trim());
    statuses[r.status] = (statuses[r.status] || 0) + 1;
  }
  assert.deepEqual(statuses, data.statuses);
  assert.equal(data.addresses, new Set(data.records.map(r => r.key)).size);
  assert.equal(data.with_issue_date, data.records.filter(r => r.issued).length);
  assert.equal(data.submitted_from, data.records.map(r => r.submitted).sort()[0]);
  assert.equal(data.submitted_to, data.records.map(r => r.submitted).sort().at(-1));
  assert.equal(data.issued_from, data.records.filter(r => r.issued).map(r => r.issued).sort()[0]);
  assert.equal(data.issued_to, data.records.filter(r => r.issued).map(r => r.issued).sort().at(-1));
});

test("the response as it is: 442 records, two denials, no date on any withdrawal or denial, none issued before 2023", () => {
  assert.equal(data.count, 442);
  assert.deepEqual(data.statuses, { Active: 345, Closed: 50, Withdrawn: 44, Denied: 2, Pending: 1 });
  assert.ok(data.records.filter(r => ["Withdrawn", "Denied", "Pending"].includes(r.status)).every(r => r.issued === null));
  assert.ok(data.records.filter(r => r.submitted < "2023").every(r => r.issued === null));
  assert.equal(data.records.filter(r => r.submitted < "2023").length, 138);
  // the notes say what the data says
  const notes = entertainmentNotes(data).join(" ");
  assert.match(notes, /442 permit application records submitted 16 Jan 2019 to 20 Jul 2026/);
  assert.match(notes, /public-records request of 10 Nov 2026/);
  assert.match(notes, /from 2023 on, none for the 138 submitted earlier/);
});

test("every record with a house number is found by its own address as the Commission wrote it", () => {
  const missed = [];
  for (const r of data.records) {
    if (!/^\d+[a-z]?\s/i.test(r.key) || /&/.test(r.address)) continue;
    const found = entertainmentAt(data, r.address);
    if (found.kind !== "address" || !found.records.includes(r)) missed.push(`${r.row}: ${r.address}`);
  }
  assert.deepEqual(missed, []);
});

test("on the real data: an address finds its records, newest first, and a denied application is among them", () => {
  const folsom = entertainmentAt(data, "1225 Folsom");
  assert.equal(folsom.kind, "address");
  assert.equal(folsom.where, "1225 Folsom St");
  assert.deepEqual(folsom.records.map(r => [r.status, r.submitted, r.issued]), [
    ["Active", "2024-01-11", "2025-10-01"],
    ["Denied", "2022-05-16", null],
  ]);
  assert.deepEqual(entertainmentAt(data, "1225 Folsom Street noise").records, folsom.records);
  assert.deepEqual(entertainmentAt(data, "1225 Folsom Ave").records, []);
  assert.equal(entertainmentAt(data, "906 Broadway").records[0].status, "Denied");
  assert.equal(entertainmentAt(data, "201 Ninth St").records[0].status, "Pending");
  assert.equal(entertainmentAt(data, "Pier 48").records.length, 1);
  assert.equal(entertainmentAt(data, "435 Brannan").records[0].address, "435 Brannan St. #110");
  // a unit letter after the house number, typed or left out
  assert.equal(entertainmentAt(data, "1700 A Post St").records[0].address, "1700 A POST ST");
  assert.equal(entertainmentAt(data, "1700 Post").records[0].address, "1700 A POST ST");
  // a street: every record on it
  const valencia = entertainmentAt(data, "Valencia St");
  assert.equal(valencia.kind, "street");
  assert.equal(valencia.where, "Valencia St");
  assert.equal(valencia.records.length, data.records.filter(r => / VALENCIA ST$/.test(r.key)).length);
  assert.equal(entertainmentAt(data, "Broadway").where, "Broadway");
  assert.equal(entertainmentAt(data, "South Van Ness").where, "South Van Ness Ave");
});

test("the searches the page suggests, and plain condition words, bring no records up", () => {
  for (const q of ["odor", "amplified music", "10 p.m.", "outdoor seating", "patrons", "security guard", "noise", "live music", "front door", "main entrance", "2023-005418CUA", "005418", "500 feet", "2022"]) {
    assert.equal(entertainmentAt(data, q).kind, "", q);
  }
});

test("the records never change what the conditions search finds", () => {
  for (const q of ["1225 Folsom", "2351 Mission", "Valencia St", "noise"]) {
    const before = search(conditions, { q }).length;
    entertainmentAt(data, q);
    assert.equal(search(conditions, { q }).length, before, q);
    assert.ok(Array.isArray(parseQuery(q, conditions)));
  }
});

test("nothing in the data file is something the public site refuses: no e-mail, no phone number, no internal name", () => {
  const text = readFileSync(join(here, "..", "data", "entertainment.json"), "utf8");
  assert.doesNotMatch(text, /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  assert.doesNotMatch(text, /\(?\b\d{3}\)?\s*[-‐–.]?\s*\d{3}\s*[-‐–.]\s*\d{4}\b/);
  assert.doesNotMatch(text, /permit[\s_.-]*memo|localhost|127\.0\.0\.1|~\/|scripts\/|\.py\b|psql|apps\/api|anthropic|claude|haiku|README/i);
  // the workbook's own properties (its author) are not in the repository's copy of the sheet
  assert.doesNotMatch(source, /@|\(ADM\)/);
  assert.equal(data.standard_conditions.length, 5);
});
