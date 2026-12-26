"""Who may upload: the session is repoio-service's to judge, and a temporary password is changed first."""
import httpx
import pytest
from fastapi.testclient import TestClient

from repoio_ingest import app as ingest

REAL = httpx.AsyncClient


@pytest.fixture
def signed_in(monkeypatch):
    """A client whose session repoio-service answers with these values."""
    def as_user(**me):
        def client(**kw):
            return REAL(transport=httpx.MockTransport(lambda _: httpx.Response(200, json=me)), **kw)

        monkeypatch.setattr(ingest.httpx, "AsyncClient", client)
        return TestClient(ingest.app)
    return as_user


def upload(client):
    # an unknown domain: the answer after the access check, without a bus or a database
    return client.post("/ingest/v1/nowhere/files?source=excel", files={"file": ("a.csv", b"id\n1\n", "text/csv")})


def test_a_temporary_password_is_changed_before_an_upload(signed_in):
    r = upload(signed_in(roles=["STEWARD"], mustChangePassword=True, changeLaterAllowed=False))
    assert (r.status_code, r.json()["code"]) == (403, "password_change_required")


def test_a_steward_passes_and_a_requester_does_not(signed_in):
    assert upload(signed_in(roles=["STEWARD"], mustChangePassword=False)).json()["code"] == "unknown_domain"
    assert upload(signed_in(roles=["STEWARD"], mustChangePassword=True, changeLaterAllowed=True)).json()["code"] == "unknown_domain"
    assert upload(signed_in(roles=["REQUESTER"], mustChangePassword=False)).status_code == 403
