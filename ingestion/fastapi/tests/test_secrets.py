"""The pull reads connection credentials from the secret store (ADR-0030). Reading a real OpenBao is checked by the
trial e2e on the Docker stack; here, the refusals that need no store."""
import pytest
from repoio_ingest.secrets import SecretStoreError, read


def test_without_a_store_or_with_a_bad_reference_nothing_is_read(tmp_path):
    with pytest.raises(SecretStoreError, match="not configured"):
        read("connections/abc", "", "", "repoio")
    tok = tmp_path / "token"
    tok.write_text("x")
    with pytest.raises(SecretStoreError, match="Bad secret reference"):
        read("../etc/passwd", "http://127.0.0.1:1", str(tok), "repoio")
