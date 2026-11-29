"""SAP C4C connection helpers shared by the pull DAG.

`odata_root` accepts what people paste for C4C_BASE_URL — the tenant address, the OData service root, or a collection
URL copied from a browser with its query — and returns the service root the DAG appends collections to.
"""
from __future__ import annotations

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
