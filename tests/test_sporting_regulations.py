from fastapi.testclient import TestClient

from f1_racelab.api import create_app
from f1_racelab.strategy.optimizer import best_strategies
from f1_racelab.strategy.regulations import assess_strategy
from f1_racelab.strategy.simulator import PitStop, Strategy


def test_monza_regulated_search_excludes_dry_zero_stop_same_compound_and_unknown_sets():
    assert best_strategies("monza-2025", 1, ["HARD", "MEDIUM"], max_stops=0) == []
    assert best_strategies("monza-2025", 1, ["HARD"], max_stops=2) == []
    assert best_strategies("monza-2025", 44, ["HARD", "MEDIUM"], max_stops=1) == []
    ranked = best_strategies("monza-2025", 1, ["HARD", "MEDIUM", "SOFT"], top_n=30)
    assert ranked
    assert all(row.assessment.status == "compliant" and set(row.compounds) == {"HARD", "MEDIUM"} for row in ranked)
    assert all(row.assessment.rules_version == "2025.5-monza.1" for row in ranked)


def test_monaco_three_sets_only_in_2025_and_still_applies_with_wet_use():
    plan = Strategy(driver_number=1, start_compound="MEDIUM",
                    pit_stops=(PitStop(lap=40, compound="HARD"),))
    inventory = {"MEDIUM": 1, "HARD": 1}
    assert assess_strategy("monaco-2023", plan, race_laps=78, available_sets=inventory).status == "compliant"
    assert assess_strategy("monaco-2025", plan, race_laps=78, available_sets=inventory).status == "invalid"
    wet = Strategy(driver_number=1, start_compound="WET",
                   pit_stops=(PitStop(lap=25, compound="INTERMEDIATE"), PitStop(lap=50, compound="WET")))
    wet_inventory = {"WET": 2, "INTERMEDIATE": 1}
    assert assess_strategy("monaco-2025", wet, race_laps=78, available_sets=wet_inventory,
                           weather="wet", full_wet_through_lap=25).status == "compliant"
    assert assess_strategy("monaco-2025", wet, race_laps=78, available_sets=wet_inventory,
                           weather="wet", full_wet_through_lap=26).status == "invalid"
    assert assess_strategy("monaco-2025", wet, race_laps=78, available_sets={"WET": 1},
                           weather="wet").status == "invalid"
    assert assess_strategy("monaco-2025", wet, race_laps=78, available_sets=wet_inventory,
                           weather="unknown").status == "uncertain"
    assert assess_strategy("unknown", wet, race_laps=78, available_sets=wet_inventory,
                           weather="wet").status == "uncertain"


def test_strategy_http_labels_explicit_hypotheses_and_rejects_impossible_timing():
    client = TestClient(create_app())
    url = "/api/v1/strategy/monza-2025"
    response = client.get(f"{url}/best", params={"max_stops": 0})
    assert response.status_code == 200
    assert response.json()["ranked"] == []
    response = client.get(f"{url}/best", params={"max_stops": 0, "mode": "hypothetical"})
    assert response.json()["mode"] == "hypothetical"
    assert all(row["assessment"]["status"] == "invalid" for row in response.json()["ranked"])
    payload = {"strategies": [{"start_compound": "HARD"}], "n_worlds": 2}
    for path in ("compare", "montecarlo"):
        response = client.post(f"{url}/{path}", json=payload)
        assert response.status_code == 200
        assert response.json()["ranked"][0]["assessment"]["status"] == "invalid"
    payload["strategies"][0]["pit_stops"] = [{"lap": 53, "compound": "MEDIUM"}]
    assert client.post(f"{url}/compare", json=payload).status_code == 422
