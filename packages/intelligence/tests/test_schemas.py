from ori_intelligence import intelligence_json_schemas


def test_m0_schemas_are_versioned_and_closed() -> None:
    schemas = intelligence_json_schemas()

    assert set(schemas) == {
        "engine-event.schema.json",
        "engine-result.schema.json",
        "turn-request.schema.json",
        "retrieval-query.schema.json",
        "context-bundle.schema.json",
    }
    turn_request = schemas["turn-request.schema.json"]
    assert turn_request["additionalProperties"] is False
    assert turn_request["properties"]["schema_version"]["const"] == 1
