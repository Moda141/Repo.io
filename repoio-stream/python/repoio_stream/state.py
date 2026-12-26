"""The mastering job's shared state: the domains started, their published setup, and the two locks that keep
one writer per table (ADR-0020)."""
from __future__ import annotations

import threading

from .domain import Domain
from .dq import Gate
from .model import model_domain as typed_domain

GOLDEN_LOCK = threading.Lock()  # the match queries and the request timer never write golden tables at once
# A raw batch and a publish never interleave: either the batch is in raw before the re-merge reads raw, or it sees the
# published model and stages itself (otherwise records landing during a publish would wait in raw until the next one)
RAW_LOCK = threading.RLock()
SUMMARY_LOCK = threading.Lock()  # a summary is never rewritten while maintenance works on it; taken last, after the others
D: dict[str, Domain] = {}
# Per active domain, from the control plane (openspec/changes/model-driven-mastering): the published model's effective
# configuration, the deployed flows by source system, and a stamp that changes on every publish or deploy.
SETUP: dict[str, dict] = {}


# ---------------------------------------------------------------- query 1: raw + standardise + DQ
def setup(name: str) -> dict | None:
    """The domain's published model and deployed flows, or None: then records stay in raw."""
    st = SETUP.get(name)
    return st if st and st.get("cfg") else None


def _gate(st: dict) -> Gate:
    if st.get("gate") is None:
        st["gate"] = Gate(st["cfg"], st.get("gate_tests"))
    return st["gate"]


def model_domain(d: Domain, st: dict) -> Domain:
    """The domain with the model's configuration and attribute types (the tables keep every column ever added)."""
    return typed_domain(d, st["cfg"], st["cfg"]["attributes"])
