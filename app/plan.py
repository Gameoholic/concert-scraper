"""The trip map on the Trip page: every day of the trip against the cities shows are in. Pure, no database.

Each city gets a column ("lane"). The trip's own cities come first, in the order you visit them, then the other cities
shows are in, busiest first; past MAX_LANES the rest share one "Elsewhere" column. A show sits in the column of the
stay city it counts as (a Yokohama show sits under Tokyo, as in fit.py), so a show in your column that night fits.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta

from app import fit

MAX_LANES = 8          # columns, Elsewhere included
ELSEWHERE = "elsewhere"


@dataclass
class Lane:
    key: str           # fit.norm_place of the city: what fit.area_of returns for shows there
    label: str
    stay: bool         # a city of the saved trip


@dataclass
class Chip:
    show: object       # store.ShowView
    areas: list[str]   # stay cities the show counts for: it fits a night spent in any of them


@dataclass
class Day:
    day: date
    night: str | None  # lane key of where you sleep; None on the last day (you fly home)
    cells: dict[str, list[Chip]] = field(default_factory=dict)

    @property
    def weekend(self) -> bool:
        return self.day.weekday() >= 5


@dataclass
class TripMap:
    lanes: list[Lane]
    days: list[Day]
    shows: int         # shows on the map
    tba: int           # shows without a date (not on the map)


def _lane_of(show, stay_keys: list[str]) -> tuple[str, str]:
    """(lane key, label) for a show: the stay city it counts as, else its own city."""
    areas = fit.area_of(show.city, show.prefecture)
    for k in stay_keys:
        if k in areas:
            return k, ""
    for k in fit.AREAS:
        if k in areas:
            return k, k.title()
    for place in (show.city, show.prefecture):
        k = fit.norm_place(place)
        if k:
            return k, " ".join(place.split())
    return ELSEWHERE, "Elsewhere"


def build(segments: list[fit.Segment], shows: list) -> TripMap | None:
    bounds = fit.trip_bounds(segments)
    if not bounds:
        return None
    start, end = bounds
    stays: dict[str, str] = {}
    for s in segments:
        stays.setdefault(fit.norm_place(s.city), s.city)
    stay_keys = list(stays)

    placed: list[tuple[str, object]] = []
    others: dict[str, str] = {}                  # cities only shows are in: key -> label
    counts: dict[str, int] = {}
    tba = 0
    for s in shows:
        if s.hidden:
            continue
        if not s.date:
            tba += 1
            continue
        if not start <= s.date <= end:
            continue
        key, label = _lane_of(s, stay_keys)
        placed.append((key, s))
        if key not in stays:
            others.setdefault(key, label)
            counts[key] = counts.get(key, 0) + 1

    room = max(MAX_LANES - len(stays), 0)
    busiest = sorted((k for k in others if k != ELSEWHERE), key=lambda k: (-counts[k], others[k]))
    keep = busiest if len(busiest) + (ELSEWHERE in others) <= room else busiest[:max(room - 1, 0)]
    lanes = [Lane(k, label, True) for k, label in stays.items()] + [Lane(k, others[k], False) for k in keep]
    shown = {lane.key for lane in lanes}
    if any(k not in shown for k, _ in placed):
        lanes.append(Lane(ELSEWHERE, "Elsewhere", False))

    days: list[Day] = []
    by_day: dict[date, Day] = {}
    d = start
    while d <= end:
        night = fit.night_city(segments, d)
        day = Day(d, fit.norm_place(night) if night is not None else None)
        days.append(day)
        by_day[d] = day
        d += timedelta(days=1)
    for key, s in sorted(placed, key=lambda p: (p[1].tier, p[1].artist)):
        lane = key if key in shown else ELSEWHERE
        by_day[s.date].cells.setdefault(lane, []).append(Chip(s, sorted(fit.area_of(s.city, s.prefecture))))
    return TripMap(lanes, days, len(placed), tba)
