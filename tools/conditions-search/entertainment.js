// Entertainment Commission permit records, shown beside the conditions when a search names an address or a street.
//
// A separate dataset from the conditions: data/entertainment.json, built by
// scripts/validation/build_entertainment_index.py from the Commission's response to a public-records request (one
// record per row of its spreadsheet: business, street address, permit status, licence types, the date submitted and,
// for most applications submitted from 2023 on, the date issued). The records are never counted among the
// conditions, never filtered by the page's filters, and carry no conditions of their own.
//
// A record is found by where it is, never by words in it:
// - an address: its house number followed by its street, "1225 Folsom", "1225 Folsom St", "1225 Folsom Street noise".
//   A street type, when typed, must be the record's own when the record has one ("1225 Folsom Ave" finds nothing).
// - a street: its name with its type ("Valencia St", "Valencia Street noise"), or its name as the whole search
//   ("Valencia", "Van Ness"). A street name among other words ("front door", "main entrance", "Mission noise") is
//   not a street search here, so an ordinary word that is also a street never brings records up. A house number in
//   front of the street that no record has ("1300 Folsom St") finds nothing: the visitor asked about one address.
// - a place written without a house number ("Pier 48", "Campton Place"): its words, side by side.
// Street names are compared word for word as written (streetOf in search.js), with its directions and ordinals:
// "W Portal" is West Portal, "09Th" is 9th, "ninth" is 9th, and "24 St" is 24th St.

import { streetOf } from "./search.js";

const WORD = /[a-z0-9]+(?:['’][a-z]+)?/gi;
const ORDINAL_WORDS = new Map([["first", "1st"], ["second", "2nd"], ["third", "3rd"], ["fourth", "4th"],
  ["fifth", "5th"], ["sixth", "6th"], ["seventh", "7th"], ["eighth", "8th"], ["ninth", "9th"], ["tenth", "10th"],
  ["eleventh", "11th"], ["twelfth", "12th"]]);
const ordinal = n => {
  const v = Number(n), t = v % 100;
  return `${v}${t >= 11 && t <= 13 ? "th" : ["th", "st", "nd", "rd"][v % 10] || "th"}`;
};

// A word as search.js reads it in an address: the street type it stands for ("street" -> "st", "Av" -> "ave"), and
// the street-name word it is ("W" -> "west", "09Th" -> "9th"). Asked of streetOf itself, so the two never differ.
const TYPE = new Map(), NAME = new Map();
function typeOf(word) {
  // ("zz" stands for a street name: a single letter there would be read as a unit letter and dropped)
  if (!TYPE.has(word)) TYPE.set(word, /^\d/.test(word) ? "" : streetOf(`1 zz ${word}`)?.type || "");
  return TYPE.get(word);
}
function nameOf(word) {
  if (/^\d+$/.test(word)) return word;
  if (!NAME.has(word)) NAME.set(word, streetOf(`1 ${word}`)?.name || word);
  return NAME.get(word);
}
/** The words of a search, or of a place, as they are matched. */
function words(text) {
  return [...String(text ?? "").toLowerCase().matchAll(WORD)].map(m => {
    const raw = ORDINAL_WORDS.get(m[0]) || m[0];
    return { raw, name: nameOf(raw), type: typeOf(raw), number: /^\d+$/.test(raw) };
  });
}

const PREPARED = new WeakMap();
/** Each record with what a search is matched against: its house number, its street (name words and type), or, for
 * a place with no house number, its words. Cached per data object. */
export function prepareEntertainment(data) {
  if (!data || !Array.isArray(data.records)) return [];
  let out = PREPARED.get(data);
  if (!out) {
    out = data.records.map(record => {
      const house = /^(\d+)[a-z]?\s/i.exec(record.key)?.[1] || "";
      const street = house ? streetOf(record.key) : null;
      return street
        ? { record, house, name: street.name.split(" "), type: street.type, phrase: null }
        : { record, house: "", name: [], type: "", phrase: words(record.key) };
    });
    PREPARED.set(data, out);
  }
  return out;
}

/** How a prepared record answers a search's words: "address", "street" or "". */
function answers(p, q) {
  if (p.phrase) {
    const k = p.phrase.length;
    for (let i = 0; k && i + k <= q.length; i++) {
      if (p.phrase.every((w, j) => (w.type ? q[i + j].type === w.type : q[i + j].name === w.name))) return "address";
    }
    return "";
  }
  const k = p.name.length;
  let street = "";
  for (let i = 0; i + k <= q.length; i++) {
    const next = q[i + k];
    const same = p.name.every((n, j) => {
      const w = q[i + j];
      // "24 St" is 24th St: a bare number counts as the ordinal only as the last word before a street type
      return w.name === n || (w.number && j === k - 1 && Boolean(next?.type) && ordinal(w.raw) === n);
    });
    if (!same) continue;
    const typed = next?.type || "";
    if (typed && p.type && typed !== p.type) continue; // "19th St" is not 19th Ave
    // a unit letter between the house number and the street ("1000 A 3rd St") is not part of either
    const unit = q[i - 1] && /^[a-z]$/.test(q[i - 1].raw) && q[i - 2]?.number;
    const before = unit ? q[i - 2] : q[i - 1];
    if (before?.number) {
      if (before.raw === p.house) return "address";
      continue; // another house number on this street: not this record, and not a street search
    }
    const whole = i === 0 && i + k + (typed ? 1 : 0) === q.length;
    if ((typed && typed === p.type) || whole) street = "street";
  }
  return street;
}

const byHouse = (a, b) => Number(a.house || 0) - Number(b.house || 0);
const newestFirst = (a, b) => (a.record.submitted < b.record.submitted ? 1 : a.record.submitted > b.record.submitted ? -1 : a.record.row - b.record.row);

/** The streets a list of prepared records is on, each once, as most of its records write it: a record written
 * "655 Folsom" is on the Folsom St the others name, "Broadway" stays Broadway though one record adds "St", and
 * 19th St and 19th Ave are two streets. */
function streetNames(hits) {
  const counts = new Map();
  for (const p of hits) {
    const name = p.name.join(" ");
    if (!counts.has(name)) counts.set(name, new Map());
    counts.get(name).set(p.type, (counts.get(name).get(p.type) || 0) + 1);
  }
  return [...counts].flatMap(([name, by]) => {
    const typed = [...by].filter(([type]) => type);
    const untyped = by.get("") || 0;
    if (untyped > typed.reduce((sum, [, k]) => sum + k, 0)) return [titleCase(name)];
    return typed.map(([type]) => type).sort().map(type => titleCase(`${name} ${type}`));
  });
}

/** "1225 FOLSOM ST" -> "1225 Folsom St", "3040 22ND ST" -> "3040 22nd St". */
export function titleCase(text) {
  return String(text ?? "").toLowerCase().replace(/\b[a-z]/g, (ch, at, s) => (/\d/.test(s[at - 1] || "") ? ch : ch.toUpperCase()));
}

/**
 * The records a search finds: { kind: "address" | "street" | "", where, records }.
 * An address search gives the records at that address, newest first; a street search every record on the street,
 * by house number and then newest first. `where` names the place for the heading ("1225 Folsom St", "Valencia St").
 * A search that names no address or street of a record gives kind "" and no records.
 */
export function entertainmentAt(data, query) {
  const none = { kind: "", where: "", records: [] };
  const q = words(query);
  if (!q.length) return none;
  const found = { address: [], street: [] };
  for (const p of prepareEntertainment(data)) {
    const how = answers(p, q);
    if (how) found[how].push(p);
  }
  if (found.address.length) {
    const hits = found.address.sort(newestFirst);
    const places = [...new Set(hits.map(p => titleCase(p.record.key)))];
    return { kind: "address", where: places.join(" and "), records: hits.map(p => p.record) };
  }
  if (found.street.length) {
    const hits = found.street.sort((a, b) => byHouse(a, b) || newestFirst(a, b));
    return { kind: "street", where: streetNames(hits).join(" and "), records: hits.map(p => p.record) };
  }
  return none;
}

/** Whole days from the date submitted to the date issued, or null when the record has no issuance date. */
export function daysToIssue(record) {
  if (!record?.issued || !record?.submitted) return null;
  return Math.round((Date.parse(`${record.issued}T00:00:00Z`) - Date.parse(`${record.submitted}T00:00:00Z`)) / 86400000);
}

/** The record's licence types in words. A record that lists both active and inactive licences says which is which:
 * "Place of Entertainment, Extended Hours Premises (active); Billiard or Pool Tables (inactive)". */
export function licenceLine(record, codes = {}) {
  const say = list => list.map(c => codes[c] || c).join(", ");
  const active = record?.active || [], inactive = record?.inactive || [];
  if (active.length && inactive.length) return `${say(active)} (active); ${say(inactive)} (inactive)`;
  return say(active.length ? active : inactive) || "No licence type on the record";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2019-01-16" -> "16 Jan 2019" (as coverage.js writes dates; the same in every browser). */
export function entertainmentDay(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(iso ?? ""));
  return m && MONTHS[Number(m[2]) - 1] ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}

/** Said under the standard conditions (data.standard_conditions): what they are a summary of. */
export const STANDARD_CONDITIONS_NOTE =
  "A summary of the Commission's blank Place of Entertainment permit, not its wording. The Commission says the same " +
  "standard conditions hold for Limited Live Performance, Extended Hours Premises and Fixed Place Outdoor " +
  "Amplified Sound permits. Conditions added to one permit are not in these records.";

/** What the page says about where the records come from and what they leave out, from the data itself. */
export function entertainmentNotes(data) {
  if (!data || !Array.isArray(data.records)) return [];
  const before = data.records.filter(r => !r.issued && r.submitted < data.issued_from.slice(0, 4)).length;
  return [
    `From the San Francisco Entertainment Commission's response to a public-records request of ` +
      `${entertainmentDay(data.source?.requested)}: ${data.count.toLocaleString("en-US")} permit application records ` +
      `submitted ${entertainmentDay(data.submitted_from)} to ${entertainmentDay(data.submitted_to)}.`,
    "The status is the Commission's own, as of its list. The list gives an issuance date for most applications " +
      `submitted from ${data.issued_from.slice(0, 4)} on, none for the ${before.toLocaleString("en-US")} submitted earlier, ` +
      "and no date for a withdrawal or a denial.",
    "A record carries no conditions of its own here. An address with no record may still hold a permit applied for " +
      `before ${data.submitted_from.slice(0, 4)}.`,
  ];
}
