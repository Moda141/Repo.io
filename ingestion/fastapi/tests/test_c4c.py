import pytest
from repoio_ingest.c4c import odata_root

ROOT = "https://my355841.crm.ondemand.com/sap/c4c/odata/v1/c4codataapi"


@pytest.mark.parametrize("pasted", [
    "https://my355841.crm.ondemand.com",
    "https://my355841.crm.ondemand.com/",
    "my355841.crm.ondemand.com",
    ROOT,
    ROOT + "/",
    ROOT + "/CorporateAccountCollection",
    ROOT + "/CorporateAccountCollection?=json",
    ROOT + "/CorporateAccountCollection?$format=json&$top=10",
    ROOT + "/CorporateAccountCollection('00163E')",
    ROOT + "/$metadata",
    "  '" + ROOT + "'  ",
])
def test_whatever_is_pasted_becomes_the_service_root(pasted):
    assert odata_root(pasted) == ROOT


def test_a_custom_service_root_is_kept():
    custom = "https://my355841.crm.ondemand.com/sap/c4c/odata/cust/v1/nm_accounts"
    assert odata_root(custom + "/CorporateAccountCollection") == custom


def test_empty_stays_empty():
    assert odata_root("") == ""


def _root_pem(tmp_path):
    import subprocess
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(tmp_path / "k"),
                    "-out", str(tmp_path / "root.pem"), "-days", "1", "-subj", "/CN=Test Inspection Root"],
                   check=True, capture_output=True)
    return (tmp_path / "root.pem").read_text()


def _trusted(bundle):
    import ssl
    return any("Test Inspection Root" in str(c["subject"]) for c in ssl.create_default_context(cafile=bundle).get_ca_certs())


def test_certificate_text_multi_line_or_escaped_is_trusted(tmp_path):
    from repoio_ingest.c4c import ca_bundle
    pem = _root_pem(tmp_path)
    assert _trusted(ca_bundle(pem, str(tmp_path)))
    assert _trusted(ca_bundle(pem.replace("\n", "\\n"), str(tmp_path)))


def test_certificate_file_pem_or_der_is_trusted(tmp_path):
    import ssl

    from repoio_ingest.c4c import ca_bundle
    pem = _root_pem(tmp_path)
    (tmp_path / "root.cer").write_bytes(ssl.PEM_cert_to_DER_cert(pem))
    assert _trusted(ca_bundle(str(tmp_path / "root.pem"), str(tmp_path)))
    assert _trusted(ca_bundle(str(tmp_path / "root.cer"), str(tmp_path)))


def test_no_certificate_keeps_the_public_roots_and_garbage_is_refused(tmp_path):
    from repoio_ingest.c4c import ca_bundle
    assert ca_bundle("") is None
    with pytest.raises(ValueError):
        ca_bundle("not a certificate")
    with pytest.raises(ValueError):
        ca_bundle("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----")


class _OData:
    """An OData v2 collection served in memory: $top caps the window, $skip offsets it; `server_page` makes the server
    split a window into __next pages, as C4C may."""

    def __init__(self, n, server_page=None):
        self.ids = [f"{i:06d}" for i in range(n)]
        self.server_page, self.urls = server_page, []

    def get(self, url):
        from urllib.parse import parse_qs, urlsplit
        self.urls.append(url)
        q = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
        top, skip = int(q["$top"]), int(q["$skip"])
        window = self.ids[skip:skip + top]
        inner = int(q.get("$skiptoken", 0))
        page = window[inner:inner + (self.server_page or top)]
        d = {"results": [{"ObjectID": i} for i in page]}
        if self.server_page and inner + len(page) < len(window):
            d["__next"] = url.split("&$skiptoken")[0] + f"&$skiptoken={inner + len(page)}"
        return {"d": d}


@pytest.mark.parametrize("n,page,server_page", [(2500, 1000, None), (2000, 1000, None), (999, 1000, None),
                                                (0, 1000, None), (2500, 1000, 400)])
def test_the_whole_collection_is_read_not_only_the_first_1000(n, page, server_page):
    from repoio_ingest.c4c import collection_pages
    src = _OData(n, server_page)
    got = [i["ObjectID"] for _, items in collection_pages(src.get, ROOT, "CorporateAccountCollection",
                                                          "ChangedOn ge datetimeoffset'1970-01-01T00:00:00Z'", page)
           for i in items]
    assert got == src.ids
    assert all("$orderby=ObjectID" in u and "$filter=ChangedOn%20ge%20datetimeoffset'1970-01-01T00:00:00Z'" in u
               for u in src.urls)


def test_a_pull_resumes_where_it_stopped():
    from repoio_ingest.c4c import collection_pages
    src = _OData(2500)
    pages = collection_pages(src.get, ROOT, "CorporateAccountCollection", "x", 1000)
    resume, _ = next(pages)
    assert resume == 1000
    rest = [i["ObjectID"] for _, items in collection_pages(src.get, ROOT, "CorporateAccountCollection", "x", 1000,
                                                           skip=resume) for i in items]
    assert rest == src.ids[1000:]


# ---- delta window from the control plane (V14): no Airflow Variable decides where a pull starts
from datetime import datetime, timezone

from repoio_ingest.c4c import EPOCH, OVERLAP, odata_time, pull_window


def test_first_pull_reads_everything():
    w = pull_window(None, None)
    assert w == {"resume": False, "batch": None, "since": EPOCH, "skip": 0}


def test_next_pull_reads_changes_since_the_last_full_pull_with_an_overlap():
    started = datetime(2026, 12, 6, 20, 27, 12, tzinfo=timezone.utc)
    w = pull_window(started, None)
    assert not w["resume"] and w["since"] == started - OVERLAP and w["skip"] == 0
    assert odata_time(w["since"]) == "2026-12-06T20:25:12Z"


def test_an_interrupted_pull_continues_its_own_window_and_batch():
    since = datetime(2026, 12, 6, 20, 25, 12, tzinfo=timezone.utc)
    w = pull_window(datetime(2026, 12, 6, 20, 27, 12, tzinfo=timezone.utc), ("b-1", since, 256000))
    assert w == {"resume": True, "batch": "b-1", "since": since, "skip": 256000}


def test_a_run_from_before_v14_is_not_resumed():
    w = pull_window(None, ("old", None, None))
    assert not w["resume"] and w["since"] == EPOCH


def test_odata_time_is_utc():
    from datetime import timedelta
    cairo = timezone(timedelta(hours=2))
    assert odata_time(datetime(2026, 12, 6, 22, 42, 15, tzinfo=cairo)) == "2026-12-06T20:42:15Z"


def test_a_refusal_keeps_c4cs_own_words():
    from repoio_ingest.c4c import refusal
    assert refusal(400, "Bad Request", '{"error":{"code":"x","message":{"lang":"en","value":"Property ChangedOn is unknown"}}}') \
        == "C4C answered 400 Bad Request: Property ChangedOn is unknown"
    assert refusal(403, "Forbidden", '<error><message xml:lang="en">No &quot;read&quot; right</message></error>') == 'C4C answered 403 Forbidden: No "read" right'
    assert refusal(503, "Service Unavailable", "<html><body>Down for  maintenance</body></html>") == "C4C answered 503 Service Unavailable: Down for maintenance"
    assert refusal(500, "", "") == "C4C answered 500"
    assert len(refusal(500, "X", "a" * 9000)) < 600
