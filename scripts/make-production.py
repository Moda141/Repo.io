"""Builds the production compose (docker/compose/production.yml) for one VM — the Oracle Cloud trial VM today — from
the dev stack, so the two never drift (openspec/changes/p1-trial). Same services and versions as dev.yml, with:

- prebuilt images from GHCR at ${REPOIO_VERSION} (deploy.yml tags each main push sha-<commit>);
- no default password or key: every secret is required from the env file, and the compose stops if one is missing;
- REPOIO_ENV=production: no admin/admin, strong first admin password, Secure session cookie (ADR-0026);
- one public entry, an HTTPS edge (Caddy) in front of the console; every other port stays on 127.0.0.1;
- restart policies, sizes for the 8-CPU / 48 GB VM, a nightly Postgres backup kept for 14 days;
- C4C credentials only from Connections and OpenBao (ADR-0030): no C4C_* fallbacks.

Usage: python3 scripts/make-production.py   (writes docker/compose/production.yml; commit it with dev.yml changes)
"""
import re
from pathlib import Path

import yaml

root = Path(__file__).resolve().parents[1]
text = (root / "docker/compose/dev.yml").read_text(encoding="utf-8")

# Secrets: a dev default becomes a required value
SECRETS = ["REPOIO_DB_PASSWORD", "REPOIO_S3_ACCESS_KEY", "REPOIO_S3_SECRET_KEY", "REPOIO_CATALOG_ENCRYPTION_KEY"]
for name in SECRETS:
    text = re.sub(r"\$\{" + name + r":-[^}]*\}", "${" + name + ":?set " + name + " in the env file}", text)

doc = yaml.safe_load(text)
S = doc["services"]

# Sizes for VM.Standard.E5.Flex (8 OCPU, 48 GB); still overridable from the env file
SIZES = {"REPOIO_TRINO_MEMORY": "6g", "REPOIO_SPARK_MEMORY": "6g", "REPOIO_SPARK_CORES": "3",
         "REPOIO_RUNS_SPARK_MEMORY": "5g", "REPOIO_RUNS_SPARK_CORES": "3",
         "REPOIO_SERVICE_JAVA_OPTS": "-Xmx2g", "REPOIO_KAFKA_HEAP": "-Xms512m -Xmx1g"}


def resize(v):
    if isinstance(v, str):
        for k, d in SIZES.items():
            v = re.sub(r"\$\{" + k + r":-[^}]*\}", "${" + k + ":-" + d + "}", v)
    return v


def walk(n):
    if isinstance(n, dict):
        return {k: walk(v) for k, v in n.items()}
    if isinstance(n, list):
        return [walk(v) for v in n]
    return resize(n)


S = walk(S)
for name, svc in S.items():
    svc.pop("build", None)
    img = svc.get("image", "")
    if img.startswith("ghcr.io/moda141/repoio-"):
        svc["image"] = img.rsplit(":", 1)[0] + ":${REPOIO_VERSION:?set REPOIO_VERSION, e.g. sha-<commit>}"
    if svc.get("restart") != "no":
        svc["restart"] = "unless-stopped"
    env = svc.get("environment")
    if isinstance(env, dict):
        for k in ("C4C_BASE_URL", "C4C_USERNAME", "C4C_PASSWORD"):
            env.pop(k, None)  # ADR-0030: the connection and its secret come from Connections
        if "REPOIO_ENV" in env:
            env["REPOIO_ENV"] = "production"
        if "REPOIO_BOOTSTRAP_ADMIN_PASSWORD" in env:
            env["REPOIO_BOOTSTRAP_ADMIN_PASSWORD"] = "${REPOIO_ADMIN_PASSWORD:?set REPOIO_ADMIN_PASSWORD (12+ characters)}"

# The stream's CPU share (openspec/changes/stream-restart): a reprocess no longer takes the cores Trino, the service and
# the console need; the Spark threads and the Python driver together stay within it
S["repoio-stream"]["cpus"] = "${REPOIO_STREAM_CPUS:-3}"
# ... and its memory (openspec/changes/stream-memory-limit): the Spark driver (REPOIO_SPARK_MEMORY) and the Python work
# beside it (matching and survivorship on each batch) stay within a ceiling, without swap. A stream that reaches it is
# stopped and started again by Docker and goes on from its checkpoint; the VM, the console, Trino and Postgres keep running.
# Mastering, re-match previews and training give way to the console, the service and Trino when they need the CPU
# (openspec/changes/scale-to-millions): a relative weight, so an idle VM still gives the stream all its cores; the
# others keep Docker's default 1024, background loads in Airflow sit between
S["repoio-stream"]["cpu_shares"] = "${REPOIO_STREAM_CPU_SHARES:-256}"
S["airflow"]["cpu_shares"] = "${REPOIO_AIRFLOW_CPU_SHARES:-512}"
S["repoio-stream"]["mem_limit"] = "${REPOIO_STREAM_MEMORY:-14g}"
S["repoio-stream"]["memswap_limit"] = "${REPOIO_STREAM_MEMORY:-14g}"
# Within it, Splink's DuckDB scores each batch in a bounded share and spills the rest to the stream's volume
S["repoio-stream"]["environment"]["REPOIO_MATCH_MEMORY"] = "${REPOIO_MATCH_MEMORY:-3GB}"
# ... and pairs records only on values that tell something (openspec/changes/match-block-limits)
S["repoio-stream"]["environment"]["REPOIO_MATCH_MAX_BLOCK"] = "${REPOIO_MATCH_MAX_BLOCK:-500}"
S["repoio-stream"]["environment"]["REPOIO_MATCH_MAX_PAIRS"] = "${REPOIO_MATCH_MAX_PAIRS:-2000000}"

# The heavy runs (training, re-match previews) on their own budget (openspec/changes/solid-refactor, phase 1): 3 CPUs at
# the stream's low weight and a 12 GB ceiling (Spark driver 5 GB, DuckDB 3 GB, the preview's records in pandas), so
# they never take the stream's, the console's or Trino's share. 48 GB VM: stream 14 + runs 12 + Trino 6 + the rest.
S["repoio-runs"]["cpus"] = "${REPOIO_RUNS_CPUS:-3}"
S["repoio-runs"]["cpu_shares"] = "${REPOIO_RUNS_CPU_SHARES:-256}"
S["repoio-runs"]["mem_limit"] = "${REPOIO_RUNS_MEMORY:-12g}"
S["repoio-runs"]["memswap_limit"] = "${REPOIO_RUNS_MEMORY:-12g}"
for k, v in (("REPOIO_MATCH_MEMORY", "${REPOIO_MATCH_MEMORY:-3GB}"), ("REPOIO_MATCH_MAX_BLOCK", "${REPOIO_MATCH_MAX_BLOCK:-500}"),
             ("REPOIO_MATCH_MAX_PAIRS", "${REPOIO_MATCH_MAX_PAIRS:-2000000}")):
    S["repoio-runs"]["environment"][k] = v

# Container logs are rotated (50 MB × 5 per container): a talkative service never fills the VM's disk
for name, svc in S.items():
    svc["logging"] = {"driver": "json-file", "options": {"max-size": "50m", "max-file": "5"}}

# The console is reached only through the HTTPS edge
S["repoio-console"].pop("ports", None)
S["edge"] = {
    "image": "caddy:2.8.4-alpine",
    "restart": "unless-stopped",
    "depends_on": ["repoio-console"],
    "ports": ["80:80", "443:443"],
    "environment": {"REPOIO_SITE": "${REPOIO_SITE:?set REPOIO_SITE: a DNS name for a Let's Encrypt certificate, or :443}",
                    "REPOIO_TLS": "${REPOIO_TLS:-}",
                    # the certificate for a browser that sends no server name (a site opened by its IP address)
                    "REPOIO_DEFAULT_SNI": "${REPOIO_DEFAULT_SNI:-localhost}"},
    "command": ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"],
    "configs": [{"source": "caddyfile", "target": "/etc/caddy/Caddyfile"}],
    "volumes": ["caddydata:/data", "caddyconfig:/config"],
}
# Nightly dump of the control plane (users, models, flows, connections — never a secret) kept 14 days
S["backup"] = {
    "image": S["postgres"]["image"],
    "restart": "unless-stopped",
    "depends_on": {"postgres": {"condition": "service_healthy"}},
    "environment": {"PGHOST": "postgres", "PGUSER": "${REPOIO_DB_USER:-repoio}",
                    "PGPASSWORD": "${REPOIO_DB_PASSWORD:?set REPOIO_DB_PASSWORD in the env file}"},
    "entrypoint": ["/bin/sh", "-c"],
    "command": ["while true; do f=/backups/repoio-$$(date +%Y%m%d-%H%M).sql.gz; pg_dumpall | gzip > $$f.tmp && mv $$f.tmp $$f "
                "&& echo backup $$f; find /backups -name 'repoio-*.sql.gz' -mtime +14 -delete; sleep 86400; done"],
    "volumes": ["backups:/backups"],
}

# Nightly copy of the Lakehouse S3 bucket, with 14-day retention.
# Each completed backup is stored in its own UTC timestamp directory.
S["lakehouse-backup"] = {
    "image": "amazon/aws-cli:2.32.15",
    "restart": "unless-stopped",
    "depends_on": {
        "seaweedfs": {"condition": "service_healthy"}
    },
    "environment": {
        "REPOIO_S3_ENDPOINT": "http://seaweedfs:8333",
        "AWS_ACCESS_KEY_ID": "${REPOIO_S3_ACCESS_KEY:?set REPOIO_S3_ACCESS_KEY in the env file}",
        "AWS_SECRET_ACCESS_KEY": "${REPOIO_S3_SECRET_KEY:?set REPOIO_S3_SECRET_KEY in the env file}",
        "AWS_DEFAULT_REGION": "us-east-1",
        "AWS_EC2_METADATA_DISABLED": "true",
    },
    "entrypoint": ["/bin/sh", "-c"],
    "command": ["""set -eu
mkdir -p /backups/lakehouse
printf '[default]\\ns3 =\\n    addressing_style = path\\n' > /tmp/aws-config
export AWS_CONFIG_FILE=/tmp/aws-config

while true; do
  stamp=$$(date -u +%Y%m%d-%H%M%S)
  dest="/backups/lakehouse/$$stamp"
  mkdir "$$dest"

  if aws s3 sync s3://repoio "$$dest" \
      --endpoint-url "$$REPOIO_S3_ENDPOINT" \
      --no-progress --only-show-errors; then
    touch "$$dest/.complete"
    echo "Lakehouse backup completed: $$dest"

    find /backups/lakehouse -mindepth 2 -maxdepth 2 \
      -type f -name .complete -mtime +14 \
      -exec sh -c 'for marker do dir=$${marker%/.complete}; rm -rf -- "$$dir"; done' sh {} +
  else
    echo "Lakehouse backup failed: $$dest" >&2
    rm -rf -- "$$dest"
  fi

  sleep 86400
done
"""],
    "volumes": ["backups:/backups"],
}

doc["services"] = S
doc.setdefault("configs", {})["caddyfile"] = {"content": (
    # a browser opening the site by its IP sends no server name: Caddy answers with this one's certificate, instead of
    # failing the handshake (tlsv1 alert internal error) — set REPOIO_DEFAULT_SNI to the VM's public IP or name
    "{\n"
    "\tdefault_sni {$$REPOIO_DEFAULT_SNI}\n"
    "}\n"
    "{$$REPOIO_SITE} {\n"
    "\t{$$REPOIO_TLS}\n"
    "\tencode zstd gzip\n"
    "\theader Strict-Transport-Security \"max-age=31536000\"\n"
    "\treverse_proxy repoio-console:8080\n"
    "}\n")}
for v in ("caddydata", "caddyconfig", "backups"):
    doc["volumes"][v] = None

header = """# GENERATED by scripts/make-production.py from docker/compose/dev.yml: do not edit by hand.
# Repo.io on one VM, production settings (openspec/changes/p1-trial). Run by scripts/oci/repoio-deploy.sh:
#   docker compose -f docker/compose/production.yml --env-file ~/repoio.env up -d
# The env file holds REPOIO_VERSION, REPOIO_SITE, REPOIO_ADMIN_PASSWORD, REPOIO_DB_PASSWORD, REPOIO_S3_ACCESS_KEY,
# REPOIO_S3_SECRET_KEY and REPOIO_CATALOG_ENCRYPTION_KEY (see scripts/oci/repoio.env.example). Only ports 80 and 443
# are public. C4C credentials are entered in Connections and kept in OpenBao, never in this file or the database.
"""
body = yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, width=120)
leftover = [m for m in re.findall(r"\$\{(\w+):-[^}]*\}", body) if re.search("PASSWORD|SECRET|KEY|TOKEN", m)]
out = root / "docker/compose/production.yml"
out.write_text(header + body, encoding="utf-8")
print(out)
if leftover:
    raise SystemExit(f"secret-like variables still have defaults: {leftover}")
