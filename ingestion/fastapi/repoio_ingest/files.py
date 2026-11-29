"""Reading uploaded files: Excel (.xlsx, first sheet) or CSV (UTF-8, with or without BOM)."""
from __future__ import annotations

import csv
import io

from openpyxl import load_workbook


class UnreadableFile(ValueError):
    pass


def read_table(content: bytes, file_name: str) -> list[list[str]]:
    """Rows as lists of trimmed strings; the first row is the header."""
    name = (file_name or "").lower()
    is_xlsx = name.endswith(".xlsx") or content[:2] == b"PK"
    try:
        if is_xlsx:
            wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            ws = wb.worksheets[0]
            rows = [[_cell(v) for v in row] for row in ws.iter_rows(values_only=True)]
            wb.close()
        else:
            text = content.decode("utf-8-sig")
            rows = [[c.strip() for c in r] for r in csv.reader(io.StringIO(text))]
    except Exception as e:  # noqa: BLE001 — any parse error is the same answer for the user
        raise UnreadableFile("The file could not be read. Save it as Excel (.xlsx) or CSV (UTF-8) and try again.") from e
    while rows and not any(rows[-1]):
        rows.pop()
    return rows


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()
