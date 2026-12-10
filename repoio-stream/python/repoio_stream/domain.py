"""A master-data domain described by configuration (config/<domain>.yaml): its fields, how each is standardised,
its DQ gate, its Splink model and its survivorship rules. The pipeline code is the same for every domain."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .standardise import digits, email, normalise_name, phone_e164

DOMAINS = ["customer", "vendor", "product", "employee"]  # ADR-0029


def name_block(name_norm: str | None, block) -> str | None:
    """The name blocking key (openspec/changes/match-block-limits): first four letters of the first word | of the last
    word | the block field. The first word alone made blocks of tens of thousands (محمد, احمد)."""
    words = (name_norm or "").split(" ")
    if not words[0]:
        return None
    last = words[-1][:4] if len(words) > 1 else ""
    return f"{words[0][:4]}|{last}|{block or ''}"


@dataclass
class Domain:
    name: str
    cfg: dict
    prefix: str = ""
    scalars: list[dict] = field(default_factory=list)   # {column, json, kind, parent?}
    lists: list[dict] = field(default_factory=list)     # {column, json}
    structs: list[dict] = field(default_factory=list)   # {column, json, keys, unique}

    @classmethod
    def load(cls, name: str, config_dir: str | Path) -> "Domain":
        cfg = yaml.safe_load((Path(config_dir) / f"{name}.yaml").read_text(encoding="utf-8"))
        d = cls(name=name, cfg=cfg, prefix=cfg["master_prefix"])
        for col, spec in cfg["fields"].items():
            spec = dict(spec, column=col)
            kind = spec.get("kind", "text")
            (d.lists if kind == "list" else d.structs if kind == "struct_list" else d.scalars).append(spec)
        return d

    @property
    def scalar_cols(self) -> list[str]:
        return [f["column"] for f in self.scalars]

    @property
    def phone_cols(self) -> list[str]:
        return [f["column"] for f in self.scalars if f.get("kind") == "phone"]

    @property
    def union_cols(self) -> list[str]:
        return [f["column"] for f in self.lists + self.structs]

    def struct_keys(self, column: str) -> list[str]:
        return next(f["keys"] for f in self.structs if f["column"] == column)

    def struct_unique(self, column: str) -> list[str]:
        f = next(f for f in self.structs if f["column"] == column)
        return f.get("unique", f["keys"])

    def standardise(self, record: dict) -> dict:
        out: dict = {}
        for f in self.scalars:
            src = record.get(f["parent"], {}) or {} if f.get("parent") else record
            v = src.get(f["json"]) if isinstance(src, dict) else None
            v = None if v in (None, "") else str(v).strip()
            kind = f.get("kind", "text")
            if v is not None:
                if kind == "phone":
                    v = phone_e164(v)
                elif kind == "email":
                    v = email(v)
                elif kind == "digits":
                    v = digits(v).replace(" ", "").replace("-", "") or None
            out[f["column"]] = v
        for f in self.lists:
            vals = record.get(f["json"]) or []
            if isinstance(vals, str):
                vals = [x for x in vals.replace(";", ",").split(",")]
            out[f["column"]] = sorted({str(x).strip() for x in vals if str(x).strip()})
        for f in self.structs:
            rows = []
            for a in record.get(f["json"]) or []:
                row = {k: (str(a.get(k)).strip() if isinstance(a, dict) and a.get(k) not in (None, "") else None) for k in f["keys"]}
                if row not in rows and any(row.values()):
                    rows.append(row)
            out[f["column"]] = rows
            out[f["column"] + "_count"] = len(rows)
        name = out.get(self.cfg["name_field"])
        out["name_norm"] = normalise_name(name)
        phones = [out[c] for c in self.phone_cols if out.get(c) and out[c].startswith("+")]
        out["phone_key"] = phones[0] if phones else None
        mail = next((out[f["column"]] for f in self.scalars if f.get("kind") == "email" and out.get(f["column"])), None)
        out["has_contact"] = bool(phones or mail)
        out["name_block"] = name_block(out["name_norm"], out.get(self.cfg.get("block_field") or "", None))
        return out

    def match_keys(self, values: dict) -> dict:
        """The match keys of a golden record, computed from its surviving values (stored with it for matching)."""
        name_norm = normalise_name(values.get(self.cfg["name_field"]))
        phones = [values.get(c) for c in self.phone_cols if isinstance(values.get(c), str) and values[c].startswith("+")]
        return {"name_norm": name_norm, "phone_key": phones[0] if phones else None,
                "name_block": name_block(name_norm, values.get(self.cfg.get("block_field") or ""))}

    @property
    def derived_cols(self) -> list[str]:
        return ["name_norm", "phone_key", "has_contact", "name_block"] + [f["column"] + "_count" for f in self.structs]
