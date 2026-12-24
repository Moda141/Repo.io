"""Reading uploaded files: Excel (.xlsx, first sheet) or CSV (UTF-8, with or without BOM), the CSV gzipped or not."""
from __future__ import annotations

import csv
import gzip
import io
import shutil
import tempfile
from collections.abc import Iterator
from typing import BinaryIO

from openpyxl import load_workbook

GZIP = b"\x1f\x8b"
PIECE = 1024 * 1024


class UnreadableFile(ValueError):
    pass


class TooLarge(ValueError):
    pass


def unpacked(source: BinaryIO, most: int) -> BinaryIO:
    """The file on its own temporary file, unzipped when it is gzipped; never more than `most` bytes on disk."""
    source.seek(0)
    zipped = source.read(2) == GZIP
    source.seek(0)
    out = tempfile.TemporaryFile()  # noqa: SIM115 — the caller closes it, after the answer is sent
    try:
        if not zipped:
            shutil.copyfileobj(source, out, PIECE)
        else:
            with gzip.GzipFile(fileobj=source, mode="rb") as z:
                while piece := z.read(PIECE):
                    if out.tell() + len(piece) > most:
                        raise TooLarge
                    out.write(piece)
    except (OSError, EOFError) as e:
        out.close()
        raise UnreadableFile("The compressed file could not be read. Try the upload again.") from e
    except TooLarge:
        out.close()
        raise
    out.seek(0)
    return out


def rows_of(source: BinaryIO, file_name: str) -> Iterator[list[str]]:
    """Rows as lists of trimmed strings, one at a time; the first row is the header."""
    source.seek(0)
    is_xlsx = (file_name or "").lower().endswith(".xlsx") or source.read(2) == b"PK"
    source.seek(0)
    try:
        if is_xlsx:
            wb = load_workbook(source, read_only=True, data_only=True)
            for row in wb.worksheets[0].iter_rows(values_only=True):
                yield [_cell(v) for v in row]
            wb.close()
        else:
            text = io.TextIOWrapper(source, encoding="utf-8-sig", newline="")
            try:
                for r in csv.reader(text):
                    yield [c.strip() for c in r]
            finally:
                text.detach()  # the file stays open: it is read again
    except Exception as e:  # noqa: BLE001 — any parse error is the same answer for the user
        raise UnreadableFile("The file could not be read. Save it as Excel (.xlsx) or CSV (UTF-8) and try again.") from e


def read_table(content: bytes, file_name: str) -> list[list[str]]:
    """The whole table, without its empty last rows."""
    rows = list(rows_of(io.BytesIO(content), file_name))
    while rows and not any(rows[-1]):
        rows.pop()
    return rows


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()
