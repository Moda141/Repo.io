"""An approved request reaches standardise the way an ingested record does (openspec/changes/request-templates)."""
import pytest

pytest.importorskip("pyspark")

from repoio_stream.requests_stage import request_record  # noqa: E402


class D:
    scalars = [{"column": "mobile_1", "json": "mobile1"}, {"column": "city", "json": "city", "parent": "address"},
               {"column": "own_field", "json": "own_field"}]


def test_a_templates_payload_is_in_the_models_names():
    got = request_record(D, {"mobile_1": "0100", "city": "Giza", "own_field": "x", "state": ""}, "model")
    assert got == {"mobile1": "0100", "address": {"city": "Giza"}, "own_field": "x"}


def test_a_payload_without_a_template_is_the_contracts():
    p = {"mobile1": "0100", "address": {"city": "Giza"}}
    assert request_record(D, p, "entity") is p
