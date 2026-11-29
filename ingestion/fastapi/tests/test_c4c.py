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
