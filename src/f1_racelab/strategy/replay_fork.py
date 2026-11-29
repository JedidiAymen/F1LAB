"""Bounded retrospective comparison from one canonical replay lap boundary."""

from __future__ import annotations

from typing import Literal, cast

from pydantic import BaseModel, ConfigDict, Field

from f1_racelab.session.contracts import LapPayload, PitStopPayload, Quality
from f1_racelab.session.replay_source import ReplaySource
from f1_racelab.strategy.models import (
    CIRCUIT_COMPOUNDS,
    CIRCUIT_FUEL,
    CIRCUIT_PIT,
    RACE_SPECS,
)
from f1_racelab.strategy.simulator import green_flag_lap_time

FORK_SESSION = "monza-2025"
DryCompound = Literal["SOFT", "MEDIUM", "HARD"]
DRY_COMPOUNDS: tuple[DryCompound, ...] = ("SOFT", "MEDIUM", "HARD")


class ForkUnavailable(ValueError):
    """The request is valid but the replay cannot establish a starting state."""


class ForkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    driver_id: str = Field(min_length=1, max_length=16)
    seconds: float = Field(ge=0)
    pit_lap: int = Field(ge=1)
    compound: DryCompound


class ForkContext(BaseModel):
    driver_id: str
    lap: int
    seconds: float
    event_id: str
    event_quality: Quality
    tyre_event_id: str
    compound: DryCompound
    tyre_age_laps: int
    last_comparison_lap: int
    first_pit_lap: int
    last_pit_lap: int
    available_compounds: tuple[DryCompound, ...] = DRY_COMPOUNDS


class RecordedLap(BaseModel):
    lap_time_s: float | None
    lap_event_id: str | None
    lap_clock_quality: Quality | None
    pit_event_id: str | None


class ComparedLap(BaseModel):
    lap: int
    recorded: RecordedLap
    simulated_lap_time_s: float
    simulated_compound: DryCompound
    simulated_tyre_lap: int
    simulated_pit: bool
    cumulative_delta_s: float | None


class ForkComparison(BaseModel):
    fork: ForkContext
    laps: tuple[ComparedLap, ...]
    model: Literal["monza-green-flag-v1"] = "monza-green-flag-v1"
    source: str
    assumptions: tuple[str, ...]


def resolve_fork(replay: ReplaySource, driver_id: str, seconds: float) -> ForkContext:
    """Resolve the latest observed lap completion, then read its tyre state."""
    captured_driver = replay.state_at(seconds).drivers.get(driver_id)
    if captured_driver is None or captured_driver.retired:
        raise ForkUnavailable("Select a driver who is still running at this replay time.")
    for event in reversed(replay.events):
        lap = event.payload
        if (event.session_time_seconds <= seconds and event.quality != Quality.SIMULATED
                and isinstance(lap, LapPayload) and lap.driver_id == driver_id
                and lap.lap_duration_seconds is not None):
            break
    else:
        raise ForkUnavailable("Seek past a recorded lap completion for this driver.")

    driver = replay.state_at(event.session_time_seconds).drivers[driver_id]
    stint = driver.tyre_stints[-1] if driver.tyre_stints else None
    compound = driver.tyre_compound
    if (driver.lap != lap.lap_number or driver.in_pit or stint is None
            or stint.quality == Quality.SIMULATED or stint.lap_start > lap.lap_number
            or compound not in ("SOFT", "MEDIUM", "HARD") or driver.tyre_age_laps is None):
        raise ForkUnavailable("A supported tyre state is unavailable at this lap boundary.")

    scheduled = RACE_SPECS[FORK_SESSION].scheduled_laps
    last_lap = min(lap.lap_number + 5, scheduled)
    if last_lap - lap.lap_number < 2:
        raise ForkUnavailable("Seek earlier to see at least one lap after the stop.")
    return ForkContext(
        driver_id=driver_id, lap=lap.lap_number, seconds=event.session_time_seconds,
        event_id=event.event_id, event_quality=event.quality, tyre_event_id=stint.source_event_id,
        compound=cast(DryCompound, compound), tyre_age_laps=driver.tyre_age_laps, last_comparison_lap=last_lap,
        first_pit_lap=lap.lap_number + 1, last_pit_lap=last_lap - 1,
    )


def compare_fork(replay: ReplaySource, request: ForkRequest) -> ForkComparison:
    fork = resolve_fork(replay, request.driver_id, request.seconds)
    if not fork.first_pit_lap <= request.pit_lap <= fork.last_pit_lap:
        raise ValueError(f"Choose a pit lap from {fork.first_pit_lap} to {fork.last_pit_lap}.")

    spec = RACE_SPECS[FORK_SESSION]
    compounds = CIRCUIT_COMPOUNDS[FORK_SESSION]
    fuel = CIRCUIT_FUEL[FORK_SESSION]
    pit = CIRCUIT_PIT[FORK_SESSION]
    compound = fork.compound
    tyre_lap = fork.tyre_age_laps + 1
    delta: float | None = 0.0
    rows = []
    recorded_laps: dict[int, tuple[float, str, Quality]] = {}
    recorded_pits: dict[int, str] = {}
    for event in replay.events:
        reading = event.payload
        if event.session_time_seconds <= fork.seconds or event.quality == Quality.SIMULATED:
            continue
        if isinstance(reading, LapPayload) and reading.driver_id == fork.driver_id:
            if reading.lap_duration_seconds is not None:
                recorded_laps[reading.lap_number] = (
                    reading.lap_duration_seconds, event.event_id, event.quality,
                )
        elif isinstance(reading, PitStopPayload) and reading.driver_id == fork.driver_id:
            recorded_pits[reading.lap_number] = event.event_id

    for lap in range(fork.first_pit_lap, fork.last_comparison_lap + 1):
        is_pit = lap == request.pit_lap
        simulated = green_flag_lap_time(spec, compounds[compound], fuel, lap, tyre_lap)
        if is_pit:
            simulated += pit.total_pit_loss_s
        recorded, event_id, quality = recorded_laps.get(lap, (None, None, None))
        delta = None if recorded is None or delta is None else delta + simulated - recorded
        rows.append(ComparedLap(
            lap=lap,
            recorded=RecordedLap(lap_time_s=recorded, lap_event_id=event_id,
                                 lap_clock_quality=quality, pit_event_id=recorded_pits.get(lap)),
            simulated_lap_time_s=round(simulated, 3), simulated_compound=compound,
            simulated_tyre_lap=tyre_lap, simulated_pit=is_pit,
            cumulative_delta_s=None if delta is None else round(delta, 3),
        ))
        if is_pit:
            compound, tyre_lap = request.compound, 1
        else:
            tyre_lap += 1

    return ForkComparison(
        fork=fork, laps=tuple(rows), source=replay.pack["provider"],
        assumptions=(
            "Green flag and clean air throughout the simulated segment.",
            "Fuel burn and pit loss use fixed circuit coefficients.",
            "Tyre inventory and rival response are outside this single-driver model.",
            "Model coefficients were informed by this race.",
            "Recorded lap durations are provider data. Replay lap boundaries are estimated.",
        ),
    )
