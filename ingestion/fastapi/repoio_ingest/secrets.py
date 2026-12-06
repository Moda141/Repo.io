"""Connection credentials from the secret store (ADR-0030): OpenBao KV v2 on Local Docker and the trial VM. The pull
reads them at run time with a read-only token kept in a file; they are never written to a database or a log."""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request

_REF = re.compile(r"^[a-z0-9][a-z0-9/_-]{0,120}$")


class SecretStoreError(RuntimeError):
    pass


def read(ref: str, url: str | None = None, token_file: str | None = None, mount: str | None = None) -> dict:
    """The values under `ref` ({} when there are none). Raises SecretStoreError when the store is not set up or fails."""
    url = (url if url is not None else os.environ.get("REPOIO_SECRETS_URL", "")).strip().rstrip("/")
    token_file = (token_file if token_file is not None else os.environ.get("REPOIO_SECRETS_TOKEN_FILE", "")).strip()
    mount = (mount or os.environ.get("REPOIO_SECRETS_MOUNT", "") or "repoio").strip()
    if not _REF.match(ref or ""):
        raise SecretStoreError("Bad secret reference.")
    if not url or not token_file or not os.path.isfile(token_file):
        raise SecretStoreError("The secret store is not configured (REPOIO_SECRETS_URL, REPOIO_SECRETS_TOKEN_FILE).")
    with open(token_file, encoding="utf-8") as f:
        token = f.read().strip()
    req = urllib.request.Request(f"{url}/v1/{mount}/data/{ref}", headers={"X-Vault-Token": token, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            body = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {}
        raise SecretStoreError(f"The secret store refused the read ({e.code}).") from None
    except (urllib.error.URLError, OSError) as e:
        raise SecretStoreError(f"The secret store did not answer at {url}: {e}") from None
    data = (body.get("data") or {}).get("data") or {}
    return {k: str(v) for k, v in data.items()}
