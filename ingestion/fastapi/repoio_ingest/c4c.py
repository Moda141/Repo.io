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
