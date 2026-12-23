"""SAP C4C connection helpers shared by the pull DAG.

`odata_root` accepts what people paste for C4C_BASE_URL — the tenant address, the OData service root, or a collection
URL copied from a browser with its query — and returns the service root the DAG appends collections to.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import html
import json
import re
from urllib.parse import urlsplit, urlunsplit

DEFAULT_SERVICE = "/sap/c4c/odata/v1/c4codataapi"


def odata_root(url: str) -> str:
    url = (url or "").strip().strip("'\"")
    if not url:
        return ""
    if "://" not in url:
        url = "https://" + url
    parts = urlsplit(url)
    segments = [s for s in parts.path.split("/") if s]
    # A collection, entity or $metadata at the end is not part of the service root.
    while segments and (segments[-1].startswith("$") or "(" in segments[-1] or segments[-1].endswith("Collection")):
        segments.pop()
    path = "/" + "/".join(segments) if segments else ""
    if not path:
        path = DEFAULT_SERVICE
    return urlunsplit((parts.scheme or "https", parts.netloc, path, "", ""))


def ca_bundle(value: str, out_dir: str | None = None) -> str | None:
    """C4C_CA_CERTIFICATE: the root certificate of a company network that inspects HTTPS, as PEM text (multi-line, or
    one line with \\n) or a file path inside the container. Returns a CA bundle (public roots plus this certificate) for
    requests' `verify`; certificate checks stay on. None when the setting is empty."""
    import os
    import ssl
    import tempfile

    import certifi

    value = (value or "").strip().strip("'\"")
    if not value:
        return None
    if "BEGIN CERTIFICATE" in value:
        pem = value.replace("\\n", "\n").replace("\r", "")
    elif os.path.isfile(value):
        raw = open(value, "rb").read()
        pem = raw.decode("ascii", "ignore").replace("\r", "") if b"BEGIN CERTIFICATE" in raw else ssl.DER_cert_to_PEM_cert(raw)
    else:
        raise ValueError("C4C_CA_CERTIFICATE must be the certificate text (-----BEGIN CERTIFICATE----- …) or a file path.")
    try:
        ssl.create_default_context(cadata=pem)
    except (ssl.SSLError, ValueError) as e:
        raise ValueError("C4C_CA_CERTIFICATE is not a valid certificate.") from e
    fd, path = tempfile.mkstemp(prefix="c4c-ca-", suffix=".pem", dir=out_dir)
    with os.fdopen(fd, "w") as w:
        w.write(open(certifi.where()).read() + "\n" + pem.strip() + "\n")
    return path


def collection_pages(get, base: str, collection: str, odata_filter: str, page_size: int = 1000, skip: int = 0,
                     order_by: str = "ObjectID"):
    """Reads a whole OData v2 collection page by page and yields (next_skip, items).

    `$top` alone caps the result: C4C returns that many rows and no `__next` link, so the pull asked for 1000 rows and
    stopped. Pages are requested with `$top` and `$skip` in a stable order until a short page; a server-driven `__next`
    link is followed when C4C sends one. `get(url)` returns the decoded JSON body. `skip` resumes an interrupted pull.
    """
    from urllib.parse import quote

    while True:
        url = (f"{base}/{collection}?$format=json&$orderby={order_by}&$top={page_size}&$skip={skip}"
               f"&$filter={quote(odata_filter, safe=chr(39) + ':')}")
        window = 0  # rows received for this $top window, across any server-driven __next pages
        while url:
            d = get(url)["d"]
            items = d.get("results", [])
            skip += len(items)
            window += len(items)
            yield skip, items
            url = d.get("__next")
        if window < page_size:
            return


def record_limit(value) -> int | None:
    """An optional cap on how many records one run reads (a test, a first look). Empty or 0 means no cap."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    try:
        n = int(str(value).strip())
    except ValueError as e:
        raise ValueError(f"The number of records must be a whole number, not {value!r}.") from e
    if n < 0:
        raise ValueError("The number of records cannot be negative.")
    return n or None


EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
# C4C's change time and this machine's clock are not the same clock: each window starts a little earlier. Reading an
# account twice is harmless (same source key, golden stays one record); missing one is not.
OVERLAP = timedelta(minutes=2)


def pull_window(last_full_start: datetime | None, open_run: tuple | None) -> dict:
    """Where a pull starts, from the control plane (V14, ingest_batch), never from Airflow Variables.

    last_full_start: when the last complete, uncapped pull started (its batch's submitted_at), or None.
    open_run: (batch id, pull_since, pull_skip) of the newest uncapped pull that started after it and did not finish
    (failed or stopped), or None. Such a run is continued with its own window and batch, from the page it reached.
    """
    if open_run and open_run[1] is not None:
        batch, since, skip = open_run
        return {"resume": True, "batch": str(batch), "since": since, "skip": int(skip or 0)}
    since = (last_full_start - OVERLAP) if last_full_start else EPOCH
    return {"resume": False, "batch": None, "since": since, "skip": 0}


def odata_time(t: datetime) -> str:
    """A datetimeoffset literal in UTC, as C4C's $filter expects."""
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def refusal(status: int, reason: str, body: str) -> str:
    """Why C4C refused a call, in its own words: the message of its OData error (JSON or XML), else the start of its answer."""
    text = body or ""
    try:
        msg = json.loads(text)["error"]["message"]
        text = msg["value"] if isinstance(msg, dict) else msg
    except (ValueError, KeyError, TypeError):
        found = re.search(r"<message[^>]*>(.*?)</message>", text, re.S)
        text = html.unescape(found.group(1)) if found else re.sub(r"<[^>]+>", " ", text)
    text = " ".join(str(text).split())[:500]
    return f"C4C answered {status} {reason or ''}".strip() + (f": {text}" if text else "")
