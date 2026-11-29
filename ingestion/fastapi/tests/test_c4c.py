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
