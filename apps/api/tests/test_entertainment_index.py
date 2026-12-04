"""The Entertainment Commission permit records of SF Conditions Search: build_entertainment_index.py turns the
repository's copy of the Commission's sheet (tools/conditions-search/data/entertainment-source.csv) into
data/entertainment.json, and build_public_conditions_site.py publishes that file only when it is up to date and
asks for it in every C build. No network. (How a search finds a record is tested with the page's own code:
tools/conditions-search/tests/entertainment.test.mjs.)"""

from __future__ import annotations

import csv
import hashlib
import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

import pytest

REPO = Path(__file__).resolve().parents[3]
VALIDATION = REPO / "scripts" / "validation"
BASE = "https://example.public.blob.vercel-storage.com/motions/"


def load(name: str) -> ModuleType:
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, VALIDATION / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


E = load("build_entertainment_index")
B = load("build_public_conditions_site")


def write_sheet(path: Path, rows: list[list[str]]) -> Path:
    with path.open("w", newline="", encoding="utf-8") as f:
        csv.writer(f, lineterminator="\n").writerows([E.HEADER, *rows])
    return path


GOOD = ["Active", "POE,EHP", "BP", " The  Venue ", "435 Brannan St. #110", "2024-01-11", "2025-10-01"]


# ---- the file in the repository -------------------------------------------------------------------------------------


def test_the_data_file_is_what_the_builder_makes_of_the_sheet() -> None:
    data = E.index(E.read_source())
    assert E.OUT.read_text(encoding="utf-8") == E.text(data)
    assert json.loads(E.OUT.read_text(encoding="utf-8")) == data
    assert B.entertainment_out_of_date() == ""


def test_every_row_of_the_sheet_is_a_record_with_its_cells_unchanged() -> None:
    with E.SOURCE.open(newline="", encoding="utf-8") as f:
        sheet = list(csv.reader(f))[1:]
    records = E.read_source()
    assert len(records) == len(sheet) == 442
    for cells, record in zip(sheet, records, strict=True):
        status, active, inactive, name, address, submitted, issued = cells
        assert record["status"] == status
        assert ",".join(record["active"]) == ",".join(
            c.strip().upper() for c in active.split(",") if c.strip()
        )
        assert ",".join(record["inactive"]) == ",".join(
            c.strip().upper() for c in inactive.split(",") if c.strip()
        )
        assert record["name"] == " ".join(name.split())
        assert record["address"] == " ".join(address.split())
        assert record["submitted"] == submitted
        assert record["issued"] == (issued or None)
    assert [r["row"] for r in records] == list(range(2, 444))


def test_the_head_of_the_file_counts_what_the_records_hold() -> None:
    data = json.loads(E.OUT.read_text(encoding="utf-8"))
    records = data["records"]
    assert data["count"] == len(records) == 442
    assert data["statuses"] == {"Active": 345, "Closed": 50, "Withdrawn": 44, "Denied": 2, "Pending": 1}
    assert data["addresses"] == len({r["key"] for r in records}) == 409
    assert data["with_issue_date"] == sum(1 for r in records if r["issued"]) == 266
    assert (data["submitted_from"], data["submitted_to"]) == ("2019-01-16", "2026-07-20")
    assert (data["issued_from"], data["issued_to"]) == ("2023-03-01", "2026-10-29")
    assert data["source"]["sha256"] == E.SOURCE_SHA256 and len(E.SOURCE_SHA256) == 64
    assert list(data["codes"]) == ["POE", "LLP", "EHP", "FPAS", "BP", "MAD", "DHK"]
    assert len(data["standard_conditions"]) == 5


def test_the_file_is_one_record_to_a_line() -> None:
    lines = E.OUT.read_text(encoding="utf-8").splitlines()
    records = [line for line in lines if line.startswith('  {"row":')]
    assert len(records) == 442
    assert all(json.loads(line.rstrip(","))["row"] == n for n, line in enumerate(records, start=2))


# ---- the address a typed one is matched against ---------------------------------------------------------------------


@pytest.mark.parametrize(
    ("address", "key"),
    [
        ("3040 22nd Street", "3040 22ND ST"),
        ("435 Brannan St. #110", "435 BRANNAN ST"),
        ("425 MISSION ST STE 111", "425 MISSION ST"),
        ("415 MISSION ST FL 5TH", "415 MISSION ST"),
        ("1355 MARKET ST UNIT 180", "1355 MARKET ST"),
        ("488 HAYES ST #A", "488 HAYES ST"),
        ("1123  Folsom Street", "1123 FOLSOM ST"),
        ("201 NINTH ST", "201 9TH ST"),
        ("855 Terry Francois Blvd ", "855 TERRY FRANCOIS BLVD"),
        ("4652 Geary Boulevard", "4652 GEARY BLVD"),
        ("1805 Geary", "1805 GEARY"),
        ("906 Broadway", "906 BROADWAY"),
        # directions stay as written: a street name and a direction cannot be told apart by position
        ("9 WEST PORTAL AVE", "9 WEST PORTAL AVE"),
        ("324 SOUTH VAN NESS AVE", "324 SOUTH VAN NESS AVE"),
        ("Pier 48", "PIER 48"),
        (" Campton Place", "CAMPTON PL"),
        ("27 PIER, THE EMBARCADERO", "27 PIER THE EMBARCADERO"),
    ],
)
def test_the_address_key(address: str, key: str) -> None:
    assert E.address_key(address) == key


# ---- what stops the builder -----------------------------------------------------------------------------------------


def test_a_good_row_is_read_whole(tmp_path: Path) -> None:
    (record,) = E.read_source(write_sheet(tmp_path / "s.csv", [GOOD]))
    assert record == {
        "row": 2,
        "name": "The Venue",
        "address": "435 Brannan St. #110",
        "key": "435 BRANNAN ST",
        "status": "Active",
        "active": ["POE", "EHP"],
        "inactive": ["BP"],
        "submitted": "2024-01-11",
        "issued": "2025-10-01",
    }


@pytest.mark.parametrize(
    ("at", "value", "why"),
    [
        (0, "Approved", "unknown status"),
        (1, "POE,XYZ", "unknown licence code"),
        (2, "QQ", "unknown licence code"),
        (3, "  ", "no name or no address"),
        (4, "", "no name or no address"),
        (5, "", "no submitted date"),
        (5, "1/11/2024", "is not a date"),
        (6, "2023-12-31", "issued before it was submitted"),
        (6, "soon", "is not a date"),
    ],
)
def test_a_row_the_page_could_not_show_truthfully_stops_the_builder(
    tmp_path: Path, at: int, value: str, why: str
) -> None:
    row = list(GOOD)
    row[at] = value
    with pytest.raises(SystemExit, match=why):
        E.read_source(write_sheet(tmp_path / "s.csv", [row]))


def test_a_changed_header_or_a_short_row_stops_the_builder(tmp_path: Path) -> None:
    path = tmp_path / "s.csv"
    path.write_text("Status,Name\nActive,X\n", encoding="utf-8")
    with pytest.raises(SystemExit, match="the header changed"):
        E.read_source(path)
    with pytest.raises(SystemExit, match="row 2 has 6 cells"):
        E.read_source(write_sheet(path, [GOOD[:6]]))


# ---- the public site ------------------------------------------------------------------------------------------------


def test_the_site_is_not_built_from_an_out_of_date_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    stale = tmp_path / "entertainment.json"
    stale.write_text(E.OUT.read_text(encoding="utf-8").replace('"Denied"', '"Active"'), encoding="utf-8")
    monkeypatch.setattr(B, "ENTERTAINMENT", stale)
    assert "out of date" in B.entertainment_out_of_date()
    with pytest.raises(SystemExit, match="out of date"):
        B.build(tmp_path / "site", BASE, tmp_path / "pdfs" / "manifest.json", "c")
    assert not (tmp_path / "site").exists()
    monkeypatch.setattr(B, "ENTERTAINMENT", tmp_path / "missing.json")
    assert "out of date" in B.entertainment_out_of_date()


def test_the_site_guards_ask_for_the_records_file_and_read_it() -> None:
    assert B.C_DATA["entertainment"] == "json"
    body = E.OUT.read_bytes()
    name = B.fingerprinted_name(B.ENTERTAINMENT_REL, body.decode())
    assert (
        B.C_ASSET.fullmatch(name)
        and name == f"assets/entertainment.{hashlib.sha256(body).hexdigest()[:12]}.json"
    )
    # nothing in the file is something the site's guards refuse (an internal name, a phone number, an e-mail)
    text = body.decode()
    assert not B.FORBIDDEN.search(text)
    assert not B.PHONE.search(text) and not B.EMAIL.search(text)
    assert "(ADM)" not in E.SOURCE.read_text(encoding="utf-8")
