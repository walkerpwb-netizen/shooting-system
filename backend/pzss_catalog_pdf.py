"""Read complete sets of Safari PDF exports of the PZSS club table."""
from collections import defaultdict
from io import BytesIO
import re

import pdfplumber

from pzss_catalog_import import ImportedClub


def _join_words(words, *, compact=False):
    lines = defaultdict(list)
    for word in words:
        lines[round(word["top"], 1)].append(word)
    output = ""
    for top in sorted(lines):
        line = ""
        previous = None
        for word in sorted(lines[top], key=lambda item: item["x0"]):
            if previous is not None and word["x0"] - previous["x1"] > 1.3:
                line += " "
            line += word["text"]
            previous = word
        if output and not compact and not output.endswith("-"):
            output += " "
        output += line
    return output.strip()


def _read_page(filename, contents):
    try:
        with pdfplumber.open(BytesIO(contents)) as pdf:
            if len(pdf.pages) != 1:
                raise ValueError(f"{filename}: oczekiwano jednej strony wydruku tabeli")
            page = pdf.pages[0]
            if page.width > 3000 or page.height > 30000:
                raise ValueError(f"{filename}: nieprawidłowy rozmiar strony")
            words = page.extract_words(extra_attrs=["fontname", "size"])
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"{filename}: nie można odczytać tekstu PDF") from exc

    if len(words) > 100000:
        raise ValueError(f"{filename}: zbyt wiele elementów w pliku")
    headers = []
    for name in ("Nazwa", "Licencja", "Adres", "WZSS", "Tel.", "Email", "www"):
        candidates = [word for word in words if word["text"] == name and word["top"] < 200 and "Bold" in word["fontname"]]
        if len(candidates) != 1:
            raise ValueError(f"{filename}: nie rozpoznano nagłówka {name}")
        headers.append(candidates[0])
    columns = [word["x0"] - 16.5 for word in headers]
    if any(left >= right for left, right in zip(columns, columns[1:])):
        raise ValueError(f"{filename}: nieprawidłowy układ kolumn")
    footer_words = [w for w in words if w["top"] > page.height - 200 and w["x0"] > page.width / 2]
    footer_text = _join_words(footer_words)
    ranges = re.findall(r"\b(\d+)\s*[-–]\s*(\d+)\s*/\s*(\d+)\b", footer_text)
    if len(ranges) != 1:
        raise ValueError(f"{filename}: nie rozpoznano zakresu stron i liczby klubów")
    first, last, total = map(int, ranges[0])
    if first < 1 or last < first or last > total:
        raise ValueError(f"{filename}: nieprawidłowy zakres klubów")
    range_words = [w for w in footer_words if re.search(r"\d+[-–]\d+", w["text"])]
    if not range_words:
        raise ValueError(f"{filename}: nie rozpoznano położenia licznika klubów")
    footer_top = min(w["top"] for w in range_words)
    body_top = max(w["top"] for w in headers) + 30
    first_column = sorted((w for w in words if columns[0] - 2 <= w["x0"] < columns[1] - 2 and body_top < w["top"] < footer_top), key=lambda w: (w["top"], w["x0"]))
    rows = []
    previous_kind = None
    for word in first_column:
        kind = "short" if "Bold" in word["fontname"] else "full"
        if kind == "short" and previous_kind != "short":
            rows.append({"top": word["top"], "short": [], "full": []})
        if rows:
            rows[-1][kind].append(word)
            previous_kind = kind
    if len(rows) != last - first + 1:
        raise ValueError(f"{filename}: wykryto {len(rows)} klubów, a licznik wskazuje {last - first + 1}")

    clubs = []
    for index, row in enumerate(rows):
        end = rows[index + 1]["top"] if index + 1 < len(rows) else footer_top
        cells = defaultdict(list)
        for word in words:
            if not row["top"] - 1 <= word["top"] < end - 1:
                continue
            x = word["x0"]
            column = sum(x >= start - 2 for start in columns) - 1
            if column == 2:
                field = "voivodeship" if word["size"] > 13 else "address"
            else:
                field = {1: "license_number", 3: "wzss", 4: "phone", 5: "email", 6: "website"}.get(column)
            if field:
                cells[field].append(word)
        short_name = _join_words(row["short"])
        full_name = _join_words(row["full"])
        if not short_name or not full_name:
            raise ValueError(f"{filename}: pozycja {first + index} nie ma pełnej nazwy")
        fields = {field: _join_words(cells[field], compact=field in ("email", "website")) for field in ("license_number", "voivodeship", "address", "wzss", "phone", "email", "website")}
        clubs.append(ImportedClub(short_name=short_name, full_name=full_name, row=first + index, **fields))
    return first, last, total, clubs


def parse_club_pdfs(files):
    if not files:
        raise ValueError("Wybierz wszystkie pliki PDF")
    pages = sorted((_read_page(name, contents) for name, contents in files), key=lambda page: page[0])
    expected, total = 1, pages[0][2]
    clubs = []
    for first, last, page_total, page_clubs in pages:
        if page_total != total or first != expected:
            raise ValueError("Pliki PDF są niepełne, powtarzają zakres lub mają różne liczby klubów")
        clubs.extend(page_clubs)
        expected = last + 1
    if expected != total + 1:
        raise ValueError(f"Pliki PDF są niepełne: odczytano {expected - 1} z {total} klubów")
    omitted = [club.short_name for club in clubs if not club.license_number.strip()]
    licensed = [club for club in clubs if club.license_number.strip()]
    seen = set()
    for club in licensed:
        if not re.fullmatch(r"LK-\d+/\d{4}", club.license_number, re.IGNORECASE):
            raise ValueError(f"Pozycja {club.row}: nie rozpoznano numeru licencji {club.license_number}")
        key = club.license_number.casefold().split("/", 1)[0]
        if key in seen:
            raise ValueError(f"Pozycja {club.row}: powtórzona licencja")
        seen.add(key)
    if not licensed:
        raise ValueError("Pliki nie zawierają klubów z numerem licencji")
    return licensed, omitted
