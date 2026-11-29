#!/usr/bin/env bash
# Trust extra root certificates before Airflow starts: every .crt, .pem or .cer file in /opt/repoio/certs (the certs
# folder next to docker-compose.yml) is added to the public CA bundle. Needed on company networks that inspect HTTPS;
# certificate checks stay on.
set -e
bundle=$(python - <<'PY'
import glob, ssl, certifi
files = sorted(f for ext in ("crt", "pem", "cer") for f in glob.glob(f"/opt/repoio/certs/*.{ext}"))
if files:
    out = "/tmp/repoio-ca-bundle.pem"
    with open(out, "w") as w:
        w.write(open(certifi.where()).read())
        for f in files:
            raw = open(f, "rb").read()
            pem = raw.decode("ascii", "ignore").replace("\r", "") if b"BEGIN CERTIFICATE" in raw else ssl.DER_cert_to_PEM_cert(raw)
            w.write("\n" + pem.strip() + "\n")
    print(out)
PY
)
if [ -n "$bundle" ]; then
  export REQUESTS_CA_BUNDLE="$bundle" SSL_CERT_FILE="$bundle"
  echo "repoio: trusting the certificates in /opt/repoio/certs"
fi
exec /usr/bin/dumb-init -- /entrypoint "$@"
