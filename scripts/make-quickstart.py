"""Builds the one-file quickstart (docker/quickstart/docker-compose.yml) from the dev stack: same services, prebuilt
images from GHCR instead of local builds. Usage: python3 scripts/make-quickstart.py <version>"""
import sys
from pathlib import Path

import yaml

version = sys.argv[1] if len(sys.argv) > 1 else "edge"
root = Path(__file__).resolve().parents[1]
text = (root / "docker/compose/dev.yml").read_text(encoding="utf-8")
doc = yaml.safe_load(text)
for name, svc in doc["services"].items():
    svc.pop("build", None)
    img = svc.get("image", "")
    if img.startswith("ghcr.io/moda141/repoio-"):
        svc["image"] = img.rsplit(":", 1)[0] + ":${REPOIO_VERSION:-" + version + "}"
header = f"""# Repo.io quickstart {version} — one file, one command:
#   1. Download this file:  curl -sSLO https://github.com/Moda141/Repo.io/releases/download/{version}/docker-compose.yml
#   2. Start everything:    docker compose up -d        (first start pulls the images; give it a few minutes)
#   3. Open the console:    http://localhost:8585 and sign in with admin / admin — you are asked for a new password.
# Needs Docker with about 12 GB of memory. Ports are bound to 127.0.0.1 only. For a laptop trial, not production.
# Live SAP C4C pull: create the SAP C4C connection in Connections (its password is kept in OpenBao, never in the
# database), then use Run now in Data jobs. On a company network that inspects HTTPS, set C4C_CA_CERTIFICATE to the
# network's root certificate before step 2.
"""
out = root / "docker/quickstart/docker-compose.yml"
out.write_text(header + yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, width=120), encoding="utf-8")
print(out)
