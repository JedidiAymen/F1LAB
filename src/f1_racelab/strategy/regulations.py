"""Versioned FIA race tyre-plan rules and scoped inventory evidence."""
from collections import Counter
from collections.abc import Mapping
from typing import Literal

from pydantic import BaseModel, ConfigDict

from f1_racelab.strategy.models import Compound
from f1_racelab.strategy.simulator import Strategy

Status = Literal["compliant", "invalid", "uncertain"]
Weather = Literal["dry", "wet", "unknown"]
SearchMode = Literal["regulated", "hypothetical"]
SLICKS = frozenset({"SOFT", "MEDIUM", "HARD"})
FIA_2025 = (
    "https://www.fia.com/system/files/documents/"
    "fia_2025_formula_1_sporting_regulations_-_issue_5_-_2025-04-30.pdf"
)
MONZA_INVENTORY = "https://press.pirelli.com/verstappen-ready-to-chase-the-chimera-from-pole/"


class TyreRules(BaseModel):
    model_config = ConfigDict(frozen=True)

    version: str
    season: int
    article: str
    regulations_url: str
    event_notes_url: str
    mandatory_dry: frozenset[Compound]
    minimum_sets: int = 1


class TyreAssessment(BaseModel):
    model_config = ConfigDict(frozen=True)

    status: Status
    rules_version: str | None = None
    reasons: tuple[str, ...] = ()
    inventory_source: str | None = None


RULES = {
    "monza-2025": TyreRules(
        version="2025.5-monza.1", season=2025, article="30.5(m–n)",
        regulations_url=FIA_2025,
        event_notes_url="https://www.fia.com/system/files/decision-document/"
        "2025_italian_grand_prix_-_event_notes_-_pirelli_preview_0.pdf",
        mandatory_dry=frozenset({"HARD", "MEDIUM"}),
    ),
    "monaco-2025": TyreRules(
        version="2025.5-monaco.1", season=2025, article="30.5(m–n)",
        regulations_url=FIA_2025,
        event_notes_url="https://www.fia.com/system/files/decision-document/"
        "2025_monaco_grand_prix_-_event_notes_-_pirelli_preview.pdf",
        mandatory_dry=frozenset({"HARD", "MEDIUM"}), minimum_sets=3,
    ),
    "monaco-2023": TyreRules(
        version="2023.5-monaco.1", season=2023, article="30.5(n–o)",
        regulations_url="https://www.fia.com/sites/default/files/"
        "fia_2023_formula_1_sporting_regulations_-_issue_5_-_2023-04-25_0.pdf",
        event_notes_url="https://www.fia.com/sites/default/files/decision-document/"
        "2023%20Monaco%20Grand%20Prix%20-%20Event%20Notes%20-%20Pirelli%20Preview%20V2.pdf",
        mandatory_dry=frozenset({"HARD", "MEDIUM"}),
    ),
    "brazil-2024": TyreRules(
        version="2024.7-brazil.1", season=2024, article="30.5(m–n)",
        regulations_url="https://api.fia.com/sites/default/files/"
        "fia_2024_formula_1_sporting_regulations_-_issue_7_-_2024-07-31.pdf",
        event_notes_url="https://www.fia.com/sites/default/files/decision-document/"
        "2024%20S%C3%A3o%20Paulo%20Grand%20Prix%20-%20Event%20Notes%20-%20Pirelli%20Preview.pdf",
        mandatory_dry=frozenset({"HARD", "MEDIUM"}),
    ),
}

# Race-start evidence. A missing compound count is unknown.
MONZA_DRIVER_1_MINIMUM_SETS: Mapping[Compound, int] = {"HARD": 2, "MEDIUM": 1}


def assess_strategy(
    slug: str,
    strategy: Strategy,
    *,
    race_laps: int,
    weather: Weather = "dry",
    available_sets: Mapping[Compound, int] | None = None,
    full_wet_through_lap: int | None = None,
) -> TyreAssessment:
    """Assess a completed-race plan, fitting a different set at each stop.

    Supply wet-use context explicitly. Unknown counts stay unknown.
    A full-wet requirement, when supplied, includes the indicated lap.
    """
    rules = RULES.get(slug)
    version = rules.version if rules else None
    stops = sorted(strategy.pit_stops, key=lambda stop: stop.lap)
    pit_laps = {stop.lap for stop in stops}
    if len(pit_laps) != len(stops) or any(lap >= race_laps for lap in pit_laps):
        return TyreAssessment(status="invalid", rules_version=version,
                              reasons=("Each pit stop must have a distinct lap before the finish.",))

    compounds = (strategy.start_compound, *(stop.compound for stop in stops))
    slicks = set(compounds) & SLICKS
    uses_wet = len(set(compounds)) > len(slicks)
    invalid = []
    uncertain = []
    if uses_wet and weather == "dry":
        invalid.append("Intermediate and wet tyres are excluded from this dry scenario.")
    elif uses_wet and weather == "unknown":
        uncertain.append("Conditions for using intermediate or wet tyres are unknown.")
    if full_wet_through_lap is not None:
        required = (strategy.start_compound, *(s.compound for s in stops if s.lap < full_wet_through_lap))
        if any(compound != "WET" for compound in required):
            invalid.append("Full wets are required through the specified safety-car lap.")
    if rules is None:
        uncertain.append("No verified tyre rules are registered for this session.")
    else:
        if len(compounds) < rules.minimum_sets:
            invalid.append(f"At least {rules.minimum_sets} tyre sets must be used.")
        if not uses_wet and (len(slicks) < 2 or not slicks.intersection(rules.mandatory_dry)):
            invalid.append("Use two distinct slick specifications, including a nominated race slick.")

    source = None
    if available_sets is None and slug == "monza-2025" and strategy.driver_number == 1:
        available_sets = MONZA_DRIVER_1_MINIMUM_SETS
        source = MONZA_INVENTORY
    inventory = available_sets if available_sets is not None else {}
    for compound, required_sets in Counter(compounds).items():
        count = inventory.get(compound)
        if count is None:
            uncertain.append(f"Race-start {compound.lower()} set availability is unverified.")
        elif count < required_sets and source and compound != "HARD":
            uncertain.append(f"Only {count} {compound.lower()} set is confirmed. The plan needs {required_sets}.")
        elif count < required_sets:
            invalid.append(f"The plan requires {required_sets} {compound.lower()} sets. Only {count} are available.")
    status: Status = "invalid" if invalid else "uncertain" if uncertain else "compliant"
    return TyreAssessment(status=status, rules_version=version, reasons=tuple(invalid + uncertain),
                          inventory_source=source)
