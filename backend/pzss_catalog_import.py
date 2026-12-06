"""Read the PZSS club spreadsheet without changing application data."""
from dataclasses import dataclass
from io import BytesIO
from openpyxl import load_workbook


@dataclass(frozen=True)
class ImportedClub:
    short_name: str
    full_name: str
    license_number: str
    voivodeship: str
    address: str
    wzss: str
    phone: str
    email: str
    website: str
    row: int


def parse_club_workbook(contents: bytes) -> list[ImportedClub]:
    """Parse the two-row-per-club layout copied from the PZSS website."""
    try:
        workbook = load_workbook(BytesIO(contents), read_only=True, data_only=False)
    except Exception as exc:
        raise ValueError("Nie można odczytać pliku XLSX") from exc
    try:
        rows = workbook.active.iter_rows(values_only=True)
        clean = lambda value: str(value or "").strip()
        header = [clean(value).casefold() for value in next(rows, ())]
        if (len(header) < 7 or header[0] != "nazwa skrócona" or
            not header[1].startswith("licencj") or header[2:7] != ["adres", "wzss", "tel.", "email", "www"]):
            raise ValueError("Nieprawidłowy nagłówek tabeli klubów")
        clubs = []
        pending = None
        seen_names = set()
        seen_licenses = set()
        for row_number, values in enumerate(rows, start=2):
            values = list(values) + [None] * max(0, 7 - len(values))
            if any(isinstance(value, str) and value.startswith("=") for value in values):
                raise ValueError(f"Wiersz {row_number}: formuły nie są obsługiwane")
            name, license_number, region, wzss, phone, email, website = map(clean, values[:7])
            if not any(clean(value) for value in values):
                continue
            if license_number:
                if pending:
                    raise ValueError(f"Wiersz {pending[-1]}: brak pełnej nazwy klubu")
                if not name:
                    raise ValueError(f"Wiersz {row_number}: brak nazwy skróconej")
                name_key, license_key = name.casefold(), license_number.casefold().split("/", 1)[0]
                if name_key in seen_names or license_key in seen_licenses:
                    raise ValueError(f"Wiersz {row_number}: powtórzona nazwa lub licencja")
                seen_names.add(name_key)
                seen_licenses.add(license_key)
                pending = (name, license_number, region, wzss, phone, email, website, row_number)
            elif pending and name:
                clubs.append(ImportedClub(pending[0], name, pending[1], pending[2], region,
                                          pending[3], pending[4], pending[5], pending[6], pending[7]))
                pending = None
            else:
                raise ValueError(f"Wiersz {row_number}: nieoczekiwany wiersz tabeli")
        if pending:
            raise ValueError(f"Wiersz {pending[-1]}: brak pełnej nazwy klubu")
        if not clubs:
            raise ValueError("Plik nie zawiera klubów")
        return clubs
    finally:
        workbook.close()
