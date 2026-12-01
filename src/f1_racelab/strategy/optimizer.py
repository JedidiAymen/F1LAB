"""Enumerate and time simulated strategies with a separate sporting assessment."""
from __future__ import annotations

from itertools import combinations, pairwise, product

from pydantic import BaseModel, ConfigDict

from f1_racelab.strategy.models import (
    CIRCUIT_COMPOUNDS,
    CIRCUIT_FUEL,
    CIRCUIT_PIT,
    RACE_SPECS,
    Compound,
    DriverModel,
)
from f1_racelab.strategy.regulations import (
    SearchMode,
    TyreAssessment,
    Weather,
    assess_strategy,
)
from f1_racelab.strategy.simulator import (
    LapState,
    PitStop,
    Strategy,
    race_time,
    simulate_race,
)

SIMULATION_LIMITS = (
    'Race time is deterministic; no noise or MC uncertainty is included.',
    'Traffic penalty is heuristic (fixed-second proximity loss).',
    'Tyre coefficients are per-circuit fits from one representative driver.',
    'Safety car timing is drawn from the replay pack or omitted.',
    'Timing estimates exclude sporting penalties and assume a completed race.',
    'Simulated outcomes must not be presented as measured results.',
)


class StrategyEvaluation(BaseModel):
    model_config = ConfigDict(frozen=True)

    assessment: TyreAssessment
    driver_number: int
    label: str
    stops: int
    total_race_time_s: float
    delta_vs_reference_s: float | None = None
    pit_laps: tuple[int, ...] = ()
    compounds: tuple[str, ...] = ()
    lap_states: tuple[LapState, ...] = ()
    simulation_limits: tuple[str, ...] = SIMULATION_LIMITS

    @property
    def is_faster_than_reference(self) -> bool | None:
        if self.delta_vs_reference_s is None:
            return None
        return self.delta_vs_reference_s < 0.0


def evaluate_strategy(
    session_slug: str,
    strategy: Strategy,
    *,
    driver: DriverModel | None = None,
    traffic: bool = False,
    weather: Weather = "dry",
) -> StrategyEvaluation:
    """Evaluate a single strategy for a session."""
    spec = RACE_SPECS[session_slug]
    compounds = CIRCUIT_COMPOUNDS[session_slug]
    fuel = CIRCUIT_FUEL[session_slug]
    pit = CIRCUIT_PIT[session_slug]

    validate_simulation_plan(session_slug, strategy)
    assessment = assess_strategy(session_slug, strategy, race_laps=spec.scheduled_laps, weather=weather)
    results = simulate_race(
        spec=spec,
        strategies=[strategy],
        compounds=compounds,
        fuel=fuel,
        pit=pit,
        drivers=[driver] if driver else None,
        traffic=traffic,
    )
    laps = results[strategy.driver_number]
    pit_laps = tuple(s.lap for s in sorted(strategy.pit_stops, key=lambda s: s.lap))
    stints = (strategy.start_compound,) + tuple(s.compound for s in sorted(strategy.pit_stops, key=lambda s: s.lap))
    return StrategyEvaluation(
        assessment=assessment,
        driver_number=strategy.driver_number,
        label=strategy.label,
        stops=len(strategy.pit_stops),
        total_race_time_s=race_time(laps),
        pit_laps=pit_laps,
        compounds=stints,
        lap_states=tuple(laps),
    )


def validate_simulation_plan(session_slug: str, strategy: Strategy) -> None:
    """Reject inputs that the lap simulator cannot represent."""
    spec = RACE_SPECS[session_slug]
    laps = {stop.lap for stop in strategy.pit_stops}
    if len(laps) != len(strategy.pit_stops) or any(lap >= spec.scheduled_laps for lap in laps):
        raise ValueError("Each pit stop must have a distinct lap before the finish.")
    compounds = {strategy.start_compound, *(stop.compound for stop in strategy.pit_stops)}
    if compounds - CIRCUIT_COMPOUNDS[session_slug].keys():
        raise ValueError("The race simulator has no pace model for one or more requested compounds.")


def compare_strategies(
    session_slug: str,
    strategies: list[Strategy],
    *,
    driver: DriverModel | None = None,
    traffic: bool = False,
    weather: Weather = "dry",
) -> list[StrategyEvaluation]:
    """Evaluate multiple strategies and rank by race time.

    The fastest strategy has delta_vs_reference_s = 0; all others show
    their deficit.
    """
    evaluations = [
        evaluate_strategy(session_slug, s, driver=driver, traffic=traffic, weather=weather)
        for s in strategies
    ]
    if not evaluations:
        return []
    evaluations.sort(key=lambda e: e.total_race_time_s)
    best_time = evaluations[0].total_race_time_s
    return [
        e.model_copy(update={'delta_vs_reference_s': round(e.total_race_time_s - best_time, 3)})
        for e in evaluations
    ]


def enumerate_strategies(
    session_slug: str,
    driver_number: int,
    available_compounds: list[Compound],
    *,
    max_stops: int = 2,
    pit_window_start: int = 10,
    pit_window_end: int | None = None,
    pit_step: int = 1,
) -> list[Strategy]:
    """Generate hypotheses, including zero stops, on one pit-lap grid."""
    if not 0 <= max_stops <= 2 or pit_window_start < 1 or pit_step < 1:
        raise ValueError("Search supports zero to two stops and positive stint lengths and lap steps.")
    spec = RACE_SPECS[session_slug]
    end = spec.scheduled_laps - pit_window_start
    if pit_window_end is not None:
        end = min(end, pit_window_end)
    pit_laps = range(pit_window_start, end + 1, pit_step)
    compounds = tuple(dict.fromkeys(available_compounds))
    return [
        Strategy(
            driver_number=driver_number,
            start_compound=sequence[0],
            pit_stops=tuple(PitStop(lap=lap, compound=compound)
                            for lap, compound in zip(laps, sequence[1:], strict=True)),
        )
        for stop_count in range(max_stops + 1)
        for laps in combinations(pit_laps, stop_count)
        if all(b - a >= pit_window_start for a, b in pairwise(laps))
        for sequence in product(compounds, repeat=stop_count + 1)
    ]


def best_strategies(
    session_slug: str,
    driver_number: int,
    available_compounds: list[Compound],
    *,
    max_stops: int = 2,
    top_n: int = 10,
    pit_step: int = 3,
    traffic: bool = False,
    driver: DriverModel | None = None,
    mode: SearchMode = "regulated",
    weather: Weather = "dry",
) -> list[StrategyEvaluation]:
    """Rank verified tyre plans, or run an explicitly hypothetical search."""
    candidates = enumerate_strategies(
        session_slug, driver_number, available_compounds,
        max_stops=max_stops, pit_step=pit_step)
    if mode == "regulated":
        race_laps = RACE_SPECS[session_slug].scheduled_laps
        candidates = [
            candidate for candidate in candidates
            if assess_strategy(session_slug, candidate, race_laps=race_laps, weather=weather).status
            == "compliant"
        ]
    evaluated = compare_strategies(session_slug, candidates, driver=driver, traffic=traffic, weather=weather)
    return evaluated[:top_n]
