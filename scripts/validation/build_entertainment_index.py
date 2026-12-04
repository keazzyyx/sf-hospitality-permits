"""Build the Entertainment Commission permit records the conditions search shows beside an address search.

The source is the San Francisco Entertainment Commission's response to a public-records request made on
10 November 2026: a spreadsheet, EC_permit_database_2019_2026.xlsx (the workbook is dated 19 November 2026), with one
row per permit application record for Place of Entertainment (POE), Limited Live Performance (LLP), Extended Hours
Premises (EHP) and Fixed Place Outdoor Amplified Sound (FPAS) permits received from 1 January 2019. The repository
holds the sheet's cells as plain text, tools/conditions-search/data/entertainment-source.csv: every row and column
as the Commission wrote them (dates as YYYY-MM-DD), without the workbook's own properties (its author's name).
SOURCE_SHA256 is the workbook's.

What this script does to a row, and nothing else: spaces at the ends of a cell and runs of spaces inside it are
trimmed; the two licence lists are split at their commas; and the street address gets a second, normalised form
(`key`: upper case, the street type short, a suite or unit taken off, "NINTH" as "9TH") that the page matches a
typed address against. No value is added that is not in the sheet, and no row is dropped.

The Commission also sent its blank Place of Entertainment permit, and wrote that the Limited Live Performance,
Extended Hours Premises and Fixed Place Outdoor Amplified Sound permits carry the same standard conditions.
STANDARD_CONDITIONS says in plain words what the blank permit requires; it is a summary, not the permit's wording.

    python3 scripts/validation/build_entertainment_index.py            # writes data/entertainment.json
    python3 scripts/validation/build_entertainment_index.py --check    # exits 1 when the file is out of date

No network, no model, standard library only. Tests: apps/api/tests/test_entertainment_index.py and
tools/conditions-search/tests/entertainment.test.mjs.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "tools" / "conditions-search" / "data"
SOURCE = DATA / "entertainment-source.csv"
OUT = DATA / "entertainment.json"

SOURCE_FILE = "EC_permit_database_2019_2026.xlsx"
SOURCE_SHA256 = "f4b2b6860ab7e379ff64335e1f2609b8401c6743c07810e9ced568811252f4a6"
REQUESTED = "2026-11-10"
EXPORTED = "2026-11-19"  # the workbook's own date
HEADER = ["Permit status*", "Active Licenses*", "Inactive Licenses*", "DBA Name*", "Street Address*",
          "Submitted date", "Issuance Date*"]  # fmt: skip
STATUSES = ("Active", "Closed", "Withdrawn", "Denied", "Pending")
# The licence codes in the sheet. The first four are the permits the request named; BP and MAD are other permits the
# Commission issues that appear on the same records. The response does not say what DHK stands for.
CODES = {
    "POE": "Place of Entertainment",
    "LLP": "Limited Live Performance",
    "EHP": "Extended Hours Premises",
    "FPAS": "Fixed Place Outdoor Amplified Sound",
    "BP": "Billiard or Pool Tables",
    "MAD": "Mechanical Amusement Device",
    "DHK": "DHK (the response does not define this code)",
}
STANDARD_CONDITIONS = [
    "Comply with the San Francisco Police Code articles the Entertainment Commission administers, "
    "including Articles 15, 15.1, 15.2 and 29.",
    "Comply with the Security Plan the Commission approved.",
    "Follow the Commission's Good Neighbor Policy.",
    "Keep indoor sound within the limit written on the permit: a maximum in dBA and dBC, measured from a point "
    "the permit names. The blank permit leaves the numbers open; each permit sets its own.",
    "Where outdoor amplified sound is permitted: keep outdoor amplified sound and entertainment from exceeding "
    "ambient levels 50 feet from the property plane.",
]
STREET_TYPE = {"STREET": "ST", "AVENUE": "AVE", "BOULEVARD": "BLVD", "DRIVE": "DR", "PLACE": "PL", "ROAD": "RD",
               "COURT": "CT", "LANE": "LN", "TERRACE": "TER", "HIGHWAY": "HWY", "ALLEY": "ALY", "PLAZA": "PLZ",
               "SQUARE": "SQ"}  # fmt: skip
ORDINAL = {"FIRST": "1ST", "SECOND": "2ND", "THIRD": "3RD", "FOURTH": "4TH", "FIFTH": "5TH", "SIXTH": "6TH",
           "SEVENTH": "7TH", "EIGHTH": "8TH", "NINTH": "9TH", "TENTH": "10TH", "ELEVENTH": "11TH",
           "TWELFTH": "12TH"}  # fmt: skip
UNIT = re.compile(r"\s+(?:(?:STE|SUITE|UNIT|FL|FLOOR|RM|ROOM|APT|SPC)\s+[\w-]+|#\s*[\w-]+)$")


def squeeze(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def codes(cell: str) -> list[str]:
    return [c.strip().upper() for c in cell.split(",") if c.strip()]


def address_key(address: str) -> str:
    """The street address as the page matches it: "435 Brannan St. #110" -> "435 BRANNAN ST". Only the last word is
    read as a street type, and directions stay as written ("9 WEST PORTAL AVE" is a street name, "324 SOUTH VAN NESS
    AVE" a direction: they cannot be told apart by position)."""
    s = squeeze(re.sub(r"[.,]", " ", address.upper()))
    s = UNIT.sub("", " " + s).strip()
    words = [ORDINAL.get(w, w) for w in s.split(" ")]
    if len(words) > 1 and words[-1] in STREET_TYPE:
        words[-1] = STREET_TYPE[words[-1]]
    return " ".join(words)


def day(cell: str, what: str, row: int) -> str | None:
    if not cell:
        return None
    try:
        return dt.date.fromisoformat(cell).isoformat()
    except ValueError:
        sys.exit(f"build_entertainment_index: row {row}: {what} is not a date: {cell!r}")


def read_source(path: Path = SOURCE) -> list[dict]:
    """The records, in the sheet's order. Stops on anything the page could not show truthfully."""
    with path.open(newline="", encoding="utf-8") as f:
        rows = list(csv.reader(f))
    if rows[0] != HEADER:
        sys.exit(f"build_entertainment_index: the header changed: {rows[0]!r}")
    records = []
    for n, cells in enumerate(rows[1:], start=2):  # the sheet's own row numbers (row 1 is the header)
        if len(cells) != len(HEADER):
            sys.exit(f"build_entertainment_index: row {n} has {len(cells)} cells")
        status, active, inactive, name, address, submitted, issued = cells
        if status not in STATUSES:
            sys.exit(f"build_entertainment_index: row {n}: unknown status {status!r}")
        unknown = [c for c in (*codes(active), *codes(inactive)) if c not in CODES]
        if unknown:
            sys.exit(f"build_entertainment_index: row {n}: unknown licence code {unknown}")
        if not squeeze(name) or not squeeze(address):
            sys.exit(f"build_entertainment_index: row {n}: no name or no address")
        sub, iss = day(submitted, "the submitted date", n), day(issued, "the issuance date", n)
        if sub is None:
            sys.exit(f"build_entertainment_index: row {n}: no submitted date")
        if iss is not None and iss < sub:
            sys.exit(f"build_entertainment_index: row {n}: issued before it was submitted")
        records.append({
            "row": n,
            "name": squeeze(name),
            "address": squeeze(address),
            "key": address_key(address),
            "status": status,
            "active": codes(active),
            "inactive": codes(inactive),
            "submitted": sub,
            "issued": iss,
        })  # fmt: skip
    return records


def index(records: list[dict]) -> dict:
    issued = [r["issued"] for r in records if r["issued"]]
    statuses = Counter(r["status"] for r in records)
    return {
        "about": "San Francisco Entertainment Commission permit application records, from the Commission's "
                 "response to a public-records request.",  # fmt: skip
        "source": {
            "agency": "San Francisco Entertainment Commission",
            "requested": REQUESTED,
            "exported": EXPORTED,
            "file": SOURCE_FILE,
            "sha256": SOURCE_SHA256,
            "scope": "Applications for Place of Entertainment, Limited Live Performance, Extended Hours Premises "
                     "and Fixed Place Outdoor Amplified Sound permits received from 1 January 2019.",  # fmt: skip
        },
        "count": len(records),
        "addresses": len({r["key"] for r in records}),
        "submitted_from": min(r["submitted"] for r in records),
        "submitted_to": max(r["submitted"] for r in records),
        "issued_from": min(issued),
        "issued_to": max(issued),
        "with_issue_date": len(issued),
        "statuses": {s: statuses[s] for s in STATUSES if statuses[s]},
        "codes": CODES,
        "standard_conditions": STANDARD_CONDITIONS,
        "records": records,
    }


def text(data: dict) -> str:
    """The file: one record to a line, so a change to one record is a one-line diff."""
    head = {k: v for k, v in data.items() if k != "records"}
    lines = json.dumps(head, ensure_ascii=False, indent=1)[:-2]  # without the closing "\n}"
    records = ",\n".join("  " + json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in data["records"])
    return f'{lines},\n "records": [\n{records}\n ]\n}}\n'


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--check", action="store_true", help="write nothing; exit 1 when data/entertainment.json is out of date")
    args = p.parse_args()
    data = index(read_source())
    body = text(data)
    assert json.loads(body) == data
    if args.check:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != body:
            print(f"{OUT.relative_to(ROOT)} is out of date: run scripts/validation/build_entertainment_index.py")
            return 1
        print(f"{OUT.relative_to(ROOT)} is up to date")
        return 0
    OUT.write_text(body, encoding="utf-8")
    print(f"{data['count']} records at {data['addresses']} addresses, submitted {data['submitted_from']} to "
          f"{data['submitted_to']}; {data['with_issue_date']} with an issuance date -> {OUT.relative_to(ROOT)}")  # fmt: skip
    return 0


if __name__ == "__main__":
    sys.exit(main())
