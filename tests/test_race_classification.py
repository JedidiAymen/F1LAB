from fastapi.testclient import TestClient

from f1_racelab.api import create_app
from f1_racelab.session.catalog import DEFAULT_SESSION as SPEC
from f1_racelab.session.classification import RaceClassification, RaceResult


def test_api_classification_uses_local_identity_checked_artifact(tmp_path):
    client = TestClient(create_app(classification_root=tmp_path))
    url = f"/api/v1/replay/{SPEC.slug}/classification"
    assert client.get(url).status_code == 503
    result = RaceClassification(
        slug=SPEC.slug, session_key=SPEC.session_key, meeting_key=SPEC.meeting_key,
        source_sha256="a" * 64,
        results=[
            RaceResult(driver_number=4, position=1, points=25, number_of_laps=53, dnf=False, dns=False, dsq=False),
            RaceResult(driver_number=1, position=None, points=0, number_of_laps=None, dnf=False, dns=False, dsq=True),
        ],
    )
    path = tmp_path / f"{SPEC.slug}.json"
    path.write_text(result.model_dump_json())
    assert client.get(url).json() == result.model_dump(mode="json")
    path.write_text(result.model_copy(update={"meeting_key": 0}).model_dump_json())
    assert client.get(url).status_code == 503
