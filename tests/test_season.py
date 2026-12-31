"""Lap chart, pace, ratings and API checks on hand-made laps."""
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from f1_racelab.api import create_app
from f1_racelab.session import season

ORIGIN = datetime(2025, 1, 1, 13, tzinfo=UTC)


def lap_rows(times: dict[int, list[float]], first_missing: bool = False) -> list[dict]:
    rows = []
    for driver, laps in times.items():
        clock = 0.0
        for number, seconds in enumerate(laps, 1):
            rows.append({"driver_number": driver, "lap_number": number, "date_start": (ORIGIN + timedelta(seconds=clock)).isoformat(),
                         "lap_duration": None if first_missing and number == 1 else seconds})
            clock += seconds
    return rows


def test_lap_chart_orders_cars_at_the_line_and_stops_at_retirement() -> None:
    ends = season.line_times(lap_rows({1: [90, 90, 95], 2: [91, 88, 90], 3: [92]}, first_missing=True), ORIGIN)
    assert ends[1][1] == 90  # Lap 1 has no time, so lap 2's start is used.
    assert 3 not in ends or 1 not in ends[3]  # A car that never starts lap 2 has no known end to lap 1.
    order, gap = season.lap_chart(ends, 3)
    assert order[1] == [1, 2, 2]
    assert order[2] == [2, 1, 1]
    assert gap[1] == [0.0, 1.0, 6.0]


def test_pace_ignores_stops_and_neutralised_laps() -> None:
    times = {d: [100.0] + [90 + d * .09] * 20 for d in range(1, 7)}
    for laps in times.values():
        laps[10] = 140.0  # A safety car lap for everyone.
    times[1][5] = 112.0  # Car 1's in-lap.
    pace = season.pace_table(lap_rows(times), {1: {6}})
    assert pace[1]["pace_pct"] < pace[6]["pace_pct"]
    assert pace[1]["spread_pct"] == 0
    assert pace[2]["laps"] == 19


def test_rating_rewards_beating_the_teammate_and_skips_cars_without_pace() -> None:
    def row(number: int, position: int, grid: int, pace: float | None, team: str, status: str = "finished") -> dict:
        return {"number": number, "position": position, "grid": grid, "pace_pct": pace, "spread_pct": .2, "team": team, "status": status}
    rows = [row(1, 1, 3, -.5, "A"), row(2, 2, 1, -.2, "A"), row(3, 3, 2, .1, "B"), row(4, 4, 4, None, "B", "dnf")]
    season.rate(rows)
    assert rows[0]["rating"] == 7.5 and rows[1]["rating"] < rows[2]["rating"]  # Losing to a teammate costs more than a slow car.
    assert rows[0]["parts"]["teammate"] == .6 and rows[1]["parts"]["teammate"] == -.6
    assert rows[3]["rating"] is None


def test_missing_points_are_filled_from_the_finishing_place() -> None:
    def row(position: int, points: float, best: float, status: str = "finished") -> dict:
        return {"position": position, "points": points, "best_lap": best, "status": status}
    rows = [row(1, 25, 91), row(2, 0, 90), row(3, 0, 92, "dsq"), row(11, 0, 95)]
    assert season.fill_points(rows, 2023)
    assert [r["points"] for r in rows] == [25, 19, 0, 0]
    assert not season.fill_points(rows, 2023)


def test_season_routes_report_missing_data(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(season, "ROOT", tmp_path)
    client = TestClient(create_app())
    assert client.get("/api/v1/seasons").status_code == 503
    (tmp_path / "index.json").write_text("[]")
    assert client.get("/api/v1/seasons").json() == []
    assert client.get("/api/v1/seasons/1950").status_code == 404
