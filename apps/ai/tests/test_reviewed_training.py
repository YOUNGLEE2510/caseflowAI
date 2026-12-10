import json
import pytest
from apps.ai.models.reviewed_training import parse_reviewed_training
from apps.ai.models import classifier as module


@pytest.mark.parametrize("value", ["[]", "{}", "not-json", '[{"text":"valid text","label":"unknown"}]',
                                      '[{"text":"valid text","label":"water","secret":"ignored?"}]',
                                      '[{"text":null,"label":"water"}]'])
def test_invalid_configuration_fails_without_echoing_input(value):
    with pytest.raises(ValueError) as error:
        parse_reviewed_training(value)
    assert value not in str(error.value)


def test_duplicate_text_cannot_change_training_weight_silently():
    with pytest.raises(ValueError, match="duplicate"):
        parse_reviewed_training(json.dumps([{"text": "Vòi nước yếu", "label": "water"},
                                           {"text": "  VÒI  NƯỚC YẾU ", "label": "water"}]))


def test_extra_training_changes_artifact_version_and_sample_count(tmp_path, monkeypatch):
    monkeypatch.setattr(module, "REVIEWED_TRAINING", [])
    _, base = module.load_or_train("hybrid", tmp_path)
    monkeypatch.setattr(module, "REVIEWED_TRAINING", [("Vòi nước căn thử nghiệm chảy rất yếu", "water")])
    _, extra = module.load_or_train("hybrid", tmp_path)
    _, cached = module.load_or_train("hybrid", tmp_path)
    assert extra["trainingSamples"] == base["trainingSamples"] + 1
    assert extra["extraTrainingSamples"] == 1
    assert extra["datasetKind"] == "reviewed-derived"
    assert extra["version"] != base["version"]
    assert cached["loadedFromCache"] is True
    assert cached["version"] == extra["version"]
