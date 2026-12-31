"""Full-grid Monte Carlo race engine calibrated from a recorded race.

Pace model, in seconds, for driver d on lap l:

    lap = condition[l] + driver[d] + compound[c] + wear[c] * tyre_age + dirty_air * following

``condition`` is the field-wide pace of each lap, so fuel burn, track evolution
and rain enter as they were raced. Coefficients are a ridge fit to green-flag
laps, pulled towards the circuit priors in ``models.py`` where data is thin.

The race loop is vectorised over worlds. A faster car behind either passes, with
a probability set by its pace advantage and the circuit, or is held at a
following gap. Safety cars bunch the field and make stops cheaper. Everything
returned is simulated and must be labelled so.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import asdict, dataclass, field
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from f1_racelab.strategy.models import (
    CIRCUIT_COMPOUNDS,
    CIRCUIT_PIT,
    Compound,
    TyreCompoundModel,
)

COMPOUNDS: tuple[Compound, ...] = ("SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET")
FOLLOW_GAP_S = 0.7
DIRTY_AIR_GAP_S = 1.6
SC_LAPS = 4
VSC_LAPS = 2
SC_LAP_FACTOR = 1.38
SC_PIT_FACTOR = 0.55
MIN_COMPOUND_LAPS = 25
DRIVER_PRIOR_LAPS = 8.0
MAX_FORM_SD_S = 0.35


@dataclass(frozen=True)
class CircuitAssumptions:
    """Inputs not identifiable from one race. They are judgement, not measurement."""

    pass_advantage_s: float  # Pace advantage giving a 50% chance to pass in one lap.
    pass_scale_s: float
    safety_car_per_race: float  # Chance of at least one full safety car.
    retirement_per_race: float = 0.06  # Per car.
    virtual_safety_car_per_race: float = 0.3
    red_flag_per_race: float = 0.1
    penalty_per_car: float = 0.08
    source: Literal["assumed", "learned"] = "assumed"


GENERIC_COMPOUNDS: dict[Compound, TyreCompoundModel] = {
    name: TyreCompoundModel(compound=name, lap_time_offset_s=offset, linear_s_per_lap=wear)
    for name, offset, wear in zip(COMPOUNDS, (-0.5, 0.0, 0.4, 6.0, 11.0), (0.05, 0.03, 0.018, 0.03, 0.02), strict=True)}
ASSUMPTIONS = {
    "monza-2025": CircuitAssumptions(0.75, 0.22, 0.45),
    "monaco-2023": CircuitAssumptions(3.2, 0.45, 0.50),
    "brazil-2024": CircuitAssumptions(0.65, 0.22, 0.60),
}
GENERIC = CircuitAssumptions(0.9, 0.3, 0.5)
GENERIC_PIT_LOSS_S = 22.5
LIMITS = (
    "Pace is fitted to this race, so finishing odds are a replayed what-if and not a pre-race forecast.",
    "Fuel, track evolution and weather follow the recorded race lap by lap.",
        "Every car, including yours, takes its next stop early under a safety car if it is due within half a race distance.",
    "Opponents otherwise keep their recorded tyre plan.",
    "Red flags close the field up and give a free tyre change. Time penalties are added at the finish.",
    "Damage and team orders are not modelled.",
)


class Stop(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    lap: int = Field(ge=1)
    compound: Compound


class TyrePlan(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    start: Compound
    stops: tuple[Stop, ...] = Field(default=(), max_length=6)


class Scenario(BaseModel):
    """Changes to the recorded race. Defaults reproduce the race as run."""

    model_config = ConfigDict(frozen=True, extra="forbid")
    driver_id: str | None = None
    plan: TyrePlan | None = None
    grid: int | None = Field(default=None, ge=1, le=20)
    pace_delta_s: float = Field(default=0.0, ge=-2, le=2)
    safety_car: Literal["random", "none", "fixed"] = "random"
    safety_car_lap: int | None = Field(default=None, ge=1)
    retirements: bool = True
    red_flags: bool = True
    penalties: bool = True
    worlds: int = Field(default=400, ge=20, le=1000)
    seed: int = Field(default=7, ge=0, le=2**31 - 1)


@dataclass
class RaceModel:
    slug: str
    laps: int
    driver_ids: list[str]
    grid: np.ndarray
    condition: np.ndarray
    driver_s: np.ndarray
    sigma_s: np.ndarray
    compound_s: np.ndarray
    wear_s: np.ndarray
    dirty_air_s: float
    pit_loss_s: float
    pit_loss_source: str
    plans: list[TyrePlan]
    available: list[Compound]
    assumptions: CircuitAssumptions
    in_lap_share: float = 0.6  # Part of the pit loss paid before the timing line; set from pit-lane geometry.
    form_sd_s: np.ndarray | None = None  # Uncertainty in each driver's pace on the day.
    diagnostics: dict = field(default_factory=dict)


def _lap_table(pack: dict) -> list[dict]:
    """One row per timed lap, with tyre, age, pit flags and the gap ahead at its end."""
    stints: dict[str, list[dict]] = defaultdict(list)
    laps: list[dict] = []
    for event in pack["events"]:
        payload = event["payload"]
        if event["type"] == "stint":
            stints[payload["driver_id"]].append(payload)
        elif event["type"] == "lap" and payload["lap_duration_seconds"]:
            laps.append({"driver": payload["driver_id"], "lap": payload["lap_number"],
                         "time": float(payload["lap_duration_seconds"]), "end": event["session_time_seconds"]})
    for rows in stints.values():
        rows.sort(key=lambda row: row["lap_start"])
    gaps = {driver: (np.array([row[0] for row in rows]), [row[2] for row in rows])
            for driver, rows in pack["intervals"].items() if rows}
    for row in laps:
        own = stints.get(row["driver"], [])
        current = next((s for s in reversed(own) if s["lap_start"] <= row["lap"]), None)
        starts = {s["lap_start"] for s in own[1:]}
        row["compound"] = current["compound"] if current else None
        row["age"] = row["lap"] - current["lap_start"] + (current["tyre_age_at_start"] or 0) if current else 0
        row["in_lap"], row["out_lap"] = row["lap"] + 1 in starts, row["lap"] in starts
        row["ahead"] = None
        if row["driver"] in gaps:
            times, values = gaps[row["driver"]]
            index = int(np.searchsorted(times, row["end"], side="right")) - 1
            if index >= 0 and row["end"] - times[index] < 8:
                row["ahead"] = values[index]
    return laps


def _starting_grid(pack: dict) -> dict[str, int]:
    grid: dict[str, int] = {}
    for event in pack["events"]:
        if event["type"] == "position":
            grid.setdefault(event["payload"]["driver_id"], event["payload"]["position"])
    return grid


def _recorded_plan(pack: dict, driver: str, laps: int, fallback: Compound) -> TyrePlan:
    rows = sorted((e["payload"] for e in pack["events"] if e["type"] == "stint" and e["payload"]["driver_id"] == driver
                   and e["payload"]["compound"] in COMPOUNDS),
                  key=lambda row: row["lap_start"])
    rows = [row for row in rows if row["compound"] in COMPOUNDS]
    if not rows:
        return TyrePlan(start=fallback)
    stops = {row["lap_start"] - 1: row["compound"] for row in rows[1:] if 1 <= row["lap_start"] - 1 < laps}
    return TyrePlan(start=rows[0]["compound"], stops=tuple(Stop(lap=lap, compound=c) for lap, c in sorted(stops.items())))


def _ridge(matrix: np.ndarray, target: np.ndarray, prior: np.ndarray, strength: np.ndarray) -> np.ndarray:
    return np.linalg.solve(matrix.T @ matrix + np.diag(strength), matrix.T @ target + strength * prior)


def calibrate(pack: dict, *, fit_until: float = 1.0, assumptions: CircuitAssumptions | None = None,
              compound_priors: dict[Compound, TyreCompoundModel] | None = None,
              driver_prior_pct: dict[str, float] | None = None) -> RaceModel:
    """Fit the pace model. ``fit_until`` limits the fit to the first share of laps for evaluation."""
    slug = pack["slug"]
    rows = _lap_table(pack)
    laps = max(row["lap"] for row in rows)
    ids = [driver["driver_id"] for driver in pack["drivers"]]
    slots = _starting_grid(pack)
    order = sorted(ids, key=lambda d: (slots.get(d, 99), int(d)))
    index = {driver: i for i, driver in enumerate(order)}

    field_time = np.full(laps + 1, np.nan)
    for lap in range(1, laps + 1):
        times = [r["time"] for r in rows if r["lap"] == lap and not r["in_lap"] and not r["out_lap"]]
        if len(times) >= 3:
            field_time[lap] = np.median(times)
    # A lap is green when the field is close to its neighbours' best pace. This follows rain without a flag feed.
    green = np.zeros(laps + 1, bool)
    for lap in range(2, laps + 1):
        near = field_time[max(2, lap - 6):lap + 7]
        green[lap] = np.isfinite(field_time[lap]) and field_time[lap] < 1.045 * np.nanmin(near)
    clean = [r for r in rows if green[r["lap"]] and not r["in_lap"] and not r["out_lap"] and r["compound"] in COMPOUNDS
             and abs(r["time"] - field_time[r["lap"]]) < 0.045 * field_time[r["lap"]]]
    last_fit = max(2, round(laps * fit_until))
    fit = [r for r in clean if r["lap"] <= last_fit]
    if len(fit) < 60:
        raise ValueError("Too few green-flag laps to calibrate this race")

    n = len(order)
    size = n + 2 * len(COMPOUNDS) + 1
    priors = compound_priors or CIRCUIT_COMPOUNDS.get(slug) or GENERIC_COMPOUNDS
    prior = np.zeros(size)
    strength = np.full(size, 1.0)
    for k, compound in enumerate(COMPOUNDS):
        prior[n + k] = priors[compound].lap_time_offset_s
        prior[n + 5 + k] = priors[compound].linear_s_per_lap
        strength[n + k], strength[n + 5 + k] = 12.0, 6000.0
    prior[-1], strength[-1] = 0.35, 30.0
    if driver_prior_pct is not None:
        # Pace expected before the race counts like DRIVER_PRIOR_LAPS observed laps.
        for driver, position in index.items():
            prior[position] = driver_prior_pct.get(driver, 0.0) / 100 * float(np.nanmedian(field_time))
        strength[:n] = DRIVER_PRIOR_LAPS

    def design(selection: list[dict]) -> np.ndarray:
        matrix = np.zeros((len(selection), size))
        for i, row in enumerate(selection):
            k = COMPOUNDS.index(row["compound"])
            matrix[i, index[row["driver"]]] = 1
            matrix[i, n + k] = 1
            matrix[i, n + 5 + k] = row["age"]
            matrix[i, -1] = float(row["ahead"] is not None and 0 < row["ahead"] < DIRTY_AIR_GAP_S)
        return matrix

    matrix = design(fit)
    target, lap_of = np.array([r["time"] for r in fit]), np.array([r["lap"] for r in fit])
    condition = field_time.copy()
    coefficients = prior.copy()
    weights = np.ones(len(fit))
    for _ in range(25):
        coefficients = _ridge(matrix * weights[:, None], (target - condition[lap_of]) * weights, prior, strength)
        coefficients[n + 5:n + 10] = np.maximum(coefficients[n + 5:n + 10], 0)
        coefficients[:n] -= np.median(coefficients[:n])
        residual = target - matrix @ coefficients
        for lap in np.unique(lap_of):
            condition[lap] = np.median(residual[lap_of == lap])
        error = np.abs(residual - condition[lap_of])
        weights = np.minimum(1, 0.6 / np.maximum(error, 1e-6)) ** 0.5  # Huber weights limit unflagged mistakes.
    fitted = np.unique(lap_of)
    condition = np.interp(np.arange(laps + 1), fitted, condition[fitted])

    residual = target - matrix @ coefficients - condition[lap_of]
    which = np.array([index[r["driver"]] for r in fit])
    pooled = float(np.std(residual))
    sigma = np.array([np.sqrt((np.sum(residual[which == d] ** 2) + 12 * pooled ** 2) / ((which == d).sum() + 12))
                      for d in range(n)])

    seen = np.array([(which == d).sum() for d in range(n)])
    # Laps in a stint share conditions, so they carry far less information than their count suggests.
    # The cap is the usual spread of pace around its forecast, so a car without laps is unknown but not a wildcard.
    form_sd = np.minimum(MAX_FORM_SD_S, np.sqrt(0.12 ** 2 + (1.5 * pooled) ** 2 / (seen / 4 + 1)))
    by_key = {(r["driver"], r["lap"]): r for r in rows}
    losses = []
    for row in rows:
        after = by_key.get((row["driver"], row["lap"] + 1))
        if row["in_lap"] and after and green[row["lap"]] and row["lap"] + 1 <= laps and green[row["lap"] + 1]:
            if row["compound"] not in COMPOUNDS or after["compound"] not in COMPOUNDS:
                continue
            pair = design([row, after])
            expected = pair @ coefficients + condition[[row["lap"], row["lap"] + 1]]
            losses.append(row["time"] + after["time"] - expected.sum())
    measured = len(losses) >= 5
    pit_loss = float(np.median(losses)) if measured else CIRCUIT_PIT[slug].total_pit_loss_s if slug in CIRCUIT_PIT else GENERIC_PIT_LOSS_S

    diagnostics: dict = {}
    counts = {c: sum(r["compound"] == c for r in clean) for c in COMPOUNDS}
    plans = [_recorded_plan(pack, driver, laps, max(COMPOUNDS, key=lambda c: counts[c])) for driver in order]
    raced = {c for plan in plans for c in (plan.start, *(stop.compound for stop in plan.stops))}
    available = [c for c in COMPOUNDS if c in raced]
    diagnostics["compound_laps"] = {c: counts[c] for c in available}
    held = [r for r in clean if r["lap"] > last_fit]
    diagnostics |= {"green_laps": len(fit), "residual_s": round(pooled, 3), "pit_stops_measured": len(losses)}
    if held:
        diagnostics["held_out_laps"] = len(held)
        offsets = design(held) @ coefficients
        # Field pace of a future lap is unknown, so score only pace relative to the other cars on that lap.
        actual, held_lap = np.array([r["time"] for r in held]), np.array([r["lap"] for r in held])
        naive = np.array([coefficients[index[r["driver"]]] for r in held])
        def relative(prediction: np.ndarray) -> float:
            error = actual - prediction
            for value in np.unique(held_lap):
                error[held_lap == value] -= np.median(error[held_lap == value])
            return float(np.abs(error).mean())
        diagnostics |= {"held_out_mae_s": round(relative(offsets), 3), "field_only_mae_s": round(relative(np.zeros(len(held))), 3),
                        "driver_only_mae_s": round(relative(naive), 3)}
    return RaceModel(
        slug=slug, laps=laps, driver_ids=order, grid=np.arange(1, n + 1), condition=condition,
        driver_s=coefficients[:n], sigma_s=sigma, compound_s=coefficients[n:n + 5], wear_s=coefficients[n + 5:n + 10],
        dirty_air_s=float(np.clip(coefficients[-1], 0, 1.5)), pit_loss_s=pit_loss,
        pit_loss_source="measured" if measured else "assumed",
        plans=plans,
        available=available, form_sd_s=form_sd, assumptions=assumptions or ASSUMPTIONS.get(slug) or GENERIC, diagnostics=diagnostics)


@dataclass(frozen=True)
class RaceStart:
    """Race situation at the end of ``lap``, for simulations that begin mid-race."""

    lap: int
    clock: np.ndarray  # Seconds since the start, per driver.
    tyre: np.ndarray
    age: np.ndarray
    alive: np.ndarray


CAUTIONS = {1: "safety_car", 2: "virtual_safety_car", 3: "red_flag"}


@dataclass
class RaceWorlds:
    """Arrays indexed [world, driver, lap], where lap 0 is the start. Retired laps are NaN."""

    line_time: np.ndarray
    compound: np.ndarray
    pitted: np.ndarray
    caution: np.ndarray  # Codes in CAUTIONS, 0 when racing.
    retired_lap: np.ndarray
    finish: np.ndarray
    grid: np.ndarray  # Starting slot per driver, 1-based.
    penalty: np.ndarray

    @property
    def safety_car(self) -> np.ndarray:
        return self.caution == 1


def _resolve(model: RaceModel, scenario: Scenario) -> tuple[np.ndarray, np.ndarray, list[TyrePlan]]:
    grid, driver, plans = model.grid.astype(float).copy(), model.driver_s.copy(), list(model.plans)
    if scenario.driver_id is None:
        if scenario.plan or scenario.grid or scenario.pace_delta_s:
            raise ValueError("Choose a driver before changing their race")
        return grid, driver, plans
    if scenario.driver_id not in model.driver_ids:
        raise ValueError("Unknown driver")
    d = model.driver_ids.index(scenario.driver_id)
    driver[d] += scenario.pace_delta_s
    if scenario.plan:
        laps = [stop.lap for stop in scenario.plan.stops]
        if laps != sorted(set(laps)) or any(lap >= model.laps for lap in laps):
            raise ValueError("Stops need different laps, in order, before the final lap")
        used = {scenario.plan.start, *(stop.compound for stop in scenario.plan.stops)}
        if not used <= set(model.available):
            raise ValueError(f"Only tyres raced that day are supported: {', '.join(model.available)}")
        plans[d] = scenario.plan
    if scenario.grid:
        # Moving one car shifts those between its old and new slots.
        order = [i for i in np.argsort(grid) if i != d]
        order.insert(min(scenario.grid, len(grid)) - 1, d)
        grid[order] = np.arange(1, len(grid) + 1)
    return grid, driver, plans


def _caution_rates(rules: CircuitAssumptions, cars: int, laps: int) -> tuple[float, float]:
    """Per-lap trigger and per-retirement chance that together give the stated safety car frequency."""
    per_car = max(rules.retirement_per_race, 1e-6)
    after = min(.3, (1 - (1 - rules.safety_car_per_race) ** (1 / cars)) / per_car)
    without = (1 - rules.safety_car_per_race) / (1 - after * per_car) ** cars
    return 1 - min(1.0, without) ** (1 / laps), after


def run_worlds(model: RaceModel, scenario: Scenario, start: RaceStart | None = None) -> RaceWorlds:
    grid, driver_s, plans = _resolve(model, scenario)
    if scenario.safety_car == "fixed" and (not scenario.safety_car_lap or scenario.safety_car_lap >= model.laps):
        raise ValueError("Choose a safety car lap before the final lap")
    worlds, n, laps = scenario.worlds, len(model.driver_ids), model.laps
    rules = model.assumptions
    # Independent streams keep every other source of luck identical when one input changes.
    first_lap = start.lap + 1 if start else 1
    pace, passing, incidents, stops, starts = (np.random.default_rng([scenario.seed, k]) for k in range(5))
    events = np.random.default_rng([scenario.seed, 5])
    rows = np.arange(worlds)
    noise = pace.standard_normal((worlds, n, laps + 1)) * model.sigma_s[None, :, None]
    form = pace.standard_normal((worlds, n)) * (0.12 if model.form_sd_s is None else model.form_sd_s[None, :])
    chance = passing.random((laps + 1, n, worlds))
    failure = incidents.random((worlds, n, laps + 1))
    trigger = incidents.random((worlds, laps + 1))
    after_failure = incidents.random((worlds, laps + 1))
    pit_error = np.maximum(stops.gamma(1.6, 0.55, (worlds, n, laps + 1)) - 0.6, -0.5)
    race_event = events.random((worlds, laps + 1, 2))
    luck = events.random((worlds, n))
    launch = starts.standard_normal((worlds, n)) * 0.45

    schedule = np.full((n, laps + 2), -1)
    tyre = np.empty(n, int)
    for car, plan in enumerate(plans):
        tyre[car] = COMPOUNDS.index(plan.start)
        for stop in plan.stops:
            schedule[car, stop.lap] = COMPOUNDS.index(stop.compound)
    schedule = np.broadcast_to(schedule, (worlds, n, laps + 2)).copy()
    tyre = np.broadcast_to(tyre, (worlds, n)).copy()
    age = np.zeros((worlds, n))
    clock = np.zeros((worlds, n))
    owed = np.zeros((worlds, n))
    alive = np.ones((worlds, n), bool)
    retired = np.full((worlds, n), laps + 1)
    sc_left = np.zeros(worlds, int)
    vsc_left = np.zeros(worlds, int)
    if start:
        tyre[:], age[:], clock[:], alive[:] = start.tyre, start.age, start.clock, start.alive
        retired[:, ~start.alive] = 1
    line = np.full((worlds, n, laps + 1), np.nan)
    line[:, :, first_lap - 1] = np.where(alive, clock, np.nan)
    fitted = np.zeros((worlds, n, laps + 1), np.int8)
    fitted[:, :, 0] = tyre
    pitted = np.zeros((worlds, n, laps + 1), bool)
    caution = np.zeros((worlds, laps + 1), np.int8)
    fail_rate = 1 - (1 - rules.retirement_per_race) ** (1 / laps) if scenario.retirements else 0.0
    random_cautions = scenario.safety_car == "random"
    sc_rate, sc_after = _caution_rates(rules, n, laps) if random_cautions else (0.0, 0.0)
    vsc_rate = 1 - (1 - rules.virtual_safety_car_per_race) ** (1 / laps) if random_cautions else 0.0
    red_rate = 1 - (1 - rules.red_flag_per_race) ** (1 / laps) if random_cautions and scenario.red_flags else 0.0

    for lap in range(first_lap, laps + 1):
        failing = alive & (failure[:, :, lap] < fail_rate)
        retired[failing] = lap
        alive &= ~failing
        called = trigger[:, lap] < sc_rate
        if scenario.safety_car == "random":
            called |= failing.any(1) & (after_failure[:, lap] < sc_after)
        elif scenario.safety_car == "fixed":
            called = np.full(worlds, lap == scenario.safety_car_lap)
        called &= sc_left == 0
        sc_left[called & (lap < laps - 1)] = SC_LAPS
        red = (race_event[:, lap, 0] < red_rate) & (lap > 1) & (lap < laps - 2)
        sc_left[red] = 0
        sc = sc_left > 0
        virtual = (race_event[:, lap, 1] < vsc_rate) & ~sc & ~red & (vsc_left == 0) & (lap < laps)
        vsc_left[virtual] = VSC_LAPS
        vsc_left[sc | red] = 0
        vsc = vsc_left > 0
        caution[:, lap] = np.select([red, sc, vsc], [3, 1, 2], 0)
        called |= virtual | red

        # A cheap stop is worth taking early, so a safety car pulls forward one due within half a race.
        if called.any() and lap < laps:
            for car in range(n):
                ahead = schedule[:, car, lap + 1:lap + 1 + laps // 2]
                due = (ahead >= 0).any(1)
                move = called & alive[:, car] & due & (schedule[:, car, lap] < 0) & (age[:, car] > 5)
                first = (ahead >= 0).argmax(1)
                w = rows[move]
                schedule[w, car, lap] = ahead[w, first[w]]
                schedule[w, car, lap + 1 + first[w]] = -1
        stopping = alive & (schedule[:, :, lap] >= 0)

        # Repairs and tyre changes are free while the race is stopped.
        clean = (model.condition[lap] + driver_s + form + model.compound_s[tyre] + model.wear_s[tyre] * age)
        base = clean + noise[:, :, lap]
        if lap == 1:
            base = base + 3.2 + grid * 0.24 + launch
        order = np.argsort(np.where(alive, clock + (grid * 1e-4 if lap == 1 else 0), np.inf), axis=1, kind="stable")
        ranked = np.take_along_axis(clock, order, 1)
        gap = np.full((worlds, n), np.inf)
        gap[:, 1:] = np.diff(ranked, axis=1)
        gap_ahead = np.empty_like(gap)
        np.put_along_axis(gap_ahead, order, gap, 1)
        if lap > 1:
            base += model.dirty_air_s * (gap_ahead < DIRTY_AIR_GAP_S)
        full_loss = np.maximum(model.pit_loss_s + pit_error[:, :, lap], 0) * np.select([red, sc | vsc], [0, SC_PIT_FACTOR], 1)[:, None]
        loss = np.where(stopping, full_loss * model.in_lap_share, 0) + owed
        owed = np.where(stopping, full_loss * (1 - model.in_lap_share), 0)
        slowed = sc | vsc
        lap_time = np.where(slowed[:, None], np.maximum(base, model.condition[lap] * SC_LAP_FACTOR), base)
        arrival = np.where(alive, clock + lap_time + loss, np.inf)

        # Resolve traffic from the front. Cars in the pit lane neither hold others up nor are held up.
        in_lane = stopping | (loss > 0)
        frontier = np.full(worlds, -np.inf)
        frontier_pace = np.zeros(worlds)
        for rank in range(n):
            who = order[:, rank]
            mine = arrival[rows, who]
            running = np.isfinite(mine)
            free = running & ~in_lane[rows, who]
            blocked = free & (mine < frontier + FOLLOW_GAP_S)
            advantage = frontier_pace - clean[rows, who]
            odds = 1 / (1 + np.exp(-np.clip((advantage - rules.pass_advantage_s) / rules.pass_scale_s, -40, 40)))
            passes = blocked & ~slowed & (chance[lap, rank] < odds)
            held = blocked & ~passes
            arrival[rows[held], who[held]] = frontier[held] + FOLLOW_GAP_S
            mine = arrival[rows, who]
            leads = free & ~passes & (mine > frontier)
            frontier_pace = np.where(leads, clean[rows, who], frontier_pace)
            frontier = np.where(leads, mine, frontier)

        if sc.any():
            # The queue closes up behind the leader over successive laps.
            queue = np.argsort(arrival, axis=1, kind="stable")
            sorted_time = np.take_along_axis(arrival, queue, 1)
            for rank in range(1, n):
                closing = sc & np.isfinite(sorted_time[:, rank])
                ahead_time = np.where(closing, sorted_time[:, rank - 1], 0)
                own_time = np.where(closing, sorted_time[:, rank], 0)
                limit = ahead_time + np.maximum(1.1, (own_time - ahead_time) * .25)
                sorted_time[:, rank] = np.where(closing, np.minimum(sorted_time[:, rank], limit), sorted_time[:, rank])
            np.put_along_axis(arrival, queue, sorted_time, 1)
        if red.any():
            # Cars stop in order and restart together once the last one has arrived.
            place = np.argsort(np.argsort(arrival, axis=1, kind="stable"), axis=1, kind="stable")
            last = np.where(alive, arrival, -np.inf).max(1)
            arrival = np.where(red[:, None] & alive, last[:, None] + 60 + place * 0.8, arrival)
            owed[red] = 0
        clock = np.where(alive, arrival, clock)
        line[:, :, lap] = np.where(alive, clock, np.nan)
        pitted[:, :, lap] = stopping
        fitted[:, :, lap] = tyre
        tyre = np.where(stopping, schedule[:, :, lap], tyre)
        age = np.where(stopping, 0, age + np.where((slowed | red)[:, None], .3, 1))
        sc_left = np.maximum(sc_left - 1, 0)
        vsc_left = np.maximum(vsc_left - 1, 0)

    chance_of_penalty = rules.penalty_per_car if scenario.penalties else 0.0
    penalty = np.where(luck < chance_of_penalty * .25, 10.0, np.where(luck < chance_of_penalty, 5.0, 0.0))
    key = np.where(alive, clock + penalty, 1e7 - retired * 1e3 + grid)
    finish = np.empty((worlds, n), int)
    np.put_along_axis(finish, np.argsort(key, axis=1, kind="stable"), np.broadcast_to(np.arange(1, n + 1), (worlds, n)), 1)
    return RaceWorlds(line, fitted, pitted, caution, retired, finish, grid, penalty)


POINTS = np.array([25, 18, 15, 12, 10, 8, 6, 4, 2, 1] + [0] * 20)


def featured_world(result: RaceWorlds) -> int:
    """The single simulated race closest to the average finishing order."""
    typical = np.argsort(np.argsort(result.finish.mean(0))) + 1
    return int(np.argmin(np.abs(result.finish - typical).sum(1)))


def summarise(model: RaceModel, scenario: Scenario, result: RaceWorlds, baseline: RaceWorlds | None) -> dict:
    n = len(model.driver_ids)
    distribution = np.stack([(result.finish == place).mean(0) for place in range(1, n + 1)], axis=1)
    def odds(worlds: RaceWorlds, d: int) -> dict:
        places = worlds.finish[:, d]
        return {"win": float((places == 1).mean()), "podium": float((places <= 3).mean()),
                "points_finish": float((places <= 10).mean()), "expected_position": round(float(places.mean()), 2),
                "expected_points": round(float(POINTS[places - 1].mean()), 2)}
    world = featured_world(result)
    line = result.line_time[world]
    race = []
    for d, driver in enumerate(model.driver_ids):
        last = int(min(result.retired_lap[world, d] - 1, model.laps))
        race.append({"driver_id": driver, "grid": int(result.grid[d]), "finish": int(result.finish[world, d]),
                     "retired": bool(last < model.laps),
                     "penalty_s": float(result.penalty[world, d]) if last == model.laps else 0.0,
                     "laps_completed": last, "line_seconds": np.round(line[d, 1:last + 1], 3).tolist(),
                     "compounds": [COMPOUNDS[c] for c in result.compound[world, d, 1:last + 1]],
                     "pit_laps": np.flatnonzero(result.pitted[world, d, :last + 1]).tolist()})
    order = np.argsort(result.finish.mean(0))
    summary = {
        "slug": model.slug, "estimation": "simulated", "laps": model.laps, "scenario": scenario.model_dump(mode="json"),
        "drivers": [{"driver_id": model.driver_ids[d], **odds(result, d),
                     "position_odds": np.round(distribution[d], 4).tolist()} for d in order],
        "featured": {"world": world, "race": race,
                     "safety_car_laps": np.flatnonzero(result.caution[world] == 1).tolist(),
                     "virtual_safety_car_laps": np.flatnonzero(result.caution[world] == 2).tolist(),
                     "red_flag_laps": np.flatnonzero(result.caution[world] == 3).tolist()},
        "limits": LIMITS,
    }
    if baseline is not None and scenario.driver_id:
        d = model.driver_ids.index(scenario.driver_id)
        change = POINTS[result.finish[:, d] - 1] - POINTS[baseline.finish[:, d] - 1]
        error = 1.96 * float(change.std(ddof=1)) / np.sqrt(len(change))
        summary["comparison"] = {"driver_id": scenario.driver_id, "recorded_plan": odds(baseline, d), "scenario": odds(result, d),
                                 "points_change": round(float(change.mean()), 2), "points_change_ci95": round(error, 2)}
    return summary


def describe(model: RaceModel) -> dict:
    """Calibration shown to the user before a run."""
    return {
        "slug": model.slug, "laps": model.laps, "available_compounds": model.available,
        "pit_loss_s": round(model.pit_loss_s, 2), "pit_loss_source": model.pit_loss_source,
        "dirty_air_s": round(model.dirty_air_s, 3),
        "assumptions": asdict(model.assumptions),
        "compounds": [{"compound": c, "pace_s": round(float(model.compound_s[COMPOUNDS.index(c)]), 3),
                       "wear_s_per_lap": round(float(model.wear_s[COMPOUNDS.index(c)]), 4),
                       "source": "measured" if model.diagnostics["compound_laps"][c] >= MIN_COMPOUND_LAPS else "assumed"}
                      for c in model.available],
        "drivers": [{"driver_id": driver, "grid": int(model.grid[d]), "pace_s": round(float(model.driver_s[d]), 3),
                     "plan": model.plans[d].model_dump(mode="json")} for d, driver in enumerate(model.driver_ids)],
        "diagnostics": model.diagnostics, "limits": LIMITS,
    }


def run_scenario(model: RaceModel, scenario: Scenario) -> dict:
    result = run_worlds(model, scenario)
    changed = scenario.driver_id and (scenario.plan or scenario.grid or scenario.pace_delta_s)
    recorded = scenario.model_copy(update={"plan": None, "grid": None, "pace_delta_s": 0.0})
    return summarise(model, scenario, result, run_worlds(model, recorded) if changed else None)
