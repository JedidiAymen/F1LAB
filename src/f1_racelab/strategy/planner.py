"""Tyre plans that minimise modelled free-air time from any point of a race."""
from __future__ import annotations

from itertools import product

import numpy as np

from f1_racelab.strategy.race_engine import COMPOUNDS, RaceModel, Stop

DRY = ("SOFT", "MEDIUM", "HARD")


def _stint_cost(model: RaceModel, compound: int, length: np.ndarray, age: float = 0.0) -> np.ndarray:
    return length * model.compound_s[compound] + model.wear_s[compound] * (length * age + length * (length - 1) / 2)


def best_stops(model: RaceModel, lap: int, tyre: int, age: float, used: set[int] | None = None, *,
               max_stops: int = 3, min_stint: int = 6) -> list[tuple[float, tuple[Stop, ...]]]:
    """Best plan for each stop count from the end of ``lap``, fastest first, as (seconds, stops).

    Dry races need two compounds over the whole race, counting those in ``used``.
    """
    remaining = model.laps - lap
    min_stint = max(1, min(min_stint, remaining // 4))
    raced = {tyre, *(used or ())}
    options = [COMPOUNDS.index(c) for c in model.available]
    dry = all(COMPOUNDS[c] in DRY for c in raced)
    needs_change = dry and len({c for c in options if COMPOUNDS[c] in DRY} | raced) > 1
    if dry:
        options = [c for c in options if COMPOUNDS[c] in DRY] or options
    else:
        options = [c for c in options if COMPOUNDS[c] not in DRY] or options
    found: list[tuple[float, tuple[Stop, ...]]] = []
    for count in range(max_stops + 1):
        if count == 0:
            if not needs_change or len(raced) > 1:
                found.append((float(_stint_cost(model, tyre, np.array(remaining), age)), ()))
            continue
        step = 1 if count < 3 else 3
        # The first stop may come at any time; later stints need a sensible minimum length.
        cuts = np.array(np.meshgrid(*[np.arange(1, remaining, step)] * count, indexing="ij")).reshape(count, -1)
        lengths = np.diff(np.vstack([np.zeros(cuts.shape[1]), cuts, np.full(cuts.shape[1], remaining)]), axis=0)
        lengths = lengths[:, (lengths[1:] >= min_stint).all(0) & (lengths[0] >= 1)]
        if not lengths.shape[1]:
            continue
        first = _stint_cost(model, tyre, lengths[0], age)
        tables = {c: [_stint_cost(model, c, lengths[i]) for i in range(1, count + 1)] for c in options}
        best: tuple[float, tuple[int, ...], int] | None = None
        for compounds in product(options, repeat=count):
            if needs_change and len(raced | set(compounds)) < 2:
                continue
            total = first + sum(tables[c][i] for i, c in enumerate(compounds)) + count * model.pit_loss_s
            at = int(total.argmin())
            if best is None or total[at] < best[0]:
                best = float(total[at]), compounds, at
        if best:
            laps = lap + np.cumsum(lengths[:, best[2]])[:-1].astype(int)
            found.append((best[0], tuple(Stop(lap=int(at), compound=COMPOUNDS[c]) for at, c in zip(laps, best[1], strict=True))))
    if not found:  # The race ends before a stop is possible.
        return [(float(_stint_cost(model, tyre, np.array(remaining), age)), ())]
    return sorted(found, key=lambda item: item[0])
