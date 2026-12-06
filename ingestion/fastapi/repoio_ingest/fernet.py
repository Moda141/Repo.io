"""Prints Airflow's Fernet key from the secret store (AIRFLOW__CORE__FERNET_KEY_CMD).

Without a fixed key Airflow makes a new one inside each new container, and the Variables and connections it encrypted
before can no longer be read. openbao-init creates the key once in OpenBao (repoio/airflow/fernet); Airflow reads it with
its read-only token at start. Fails closed: no key, no start.
"""
from __future__ import annotations

import sys

from repoio_ingest.secrets import SecretStoreError, read


def main() -> int:
    try:
        key = read("airflow/fernet").get("key", "")
    except SecretStoreError as e:
        print(f"Airflow Fernet key: {e}", file=sys.stderr)
        return 1
    if not key:
        print("Airflow Fernet key: none in the secret store (openbao-init creates it).", file=sys.stderr)
        return 1
    print(key)
    return 0


if __name__ == "__main__":
    sys.exit(main())
