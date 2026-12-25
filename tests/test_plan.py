"""The trip map on the Trip page (app/plan.py)."""

from datetime import date
from types import SimpleNamespace

from app import plan
from app.fit import Segment

TRIP = [Segment(date(2027, 1, 29), date(2027, 2, 8), "Tokyo"),
        Segment(date(2027, 2, 8), date(2027, 2, 12), "Nagoya"),
        Segment(date(2027, 2, 12), date(2027, 2, 18), "Osaka"),
        Segment(date(2027, 2, 18), date(2027, 2, 28), "Tokyo")]


def show(artist, d, city, prefecture="", tier="A", hidden=False, n=[0]):
    n[0] += 1
    return SimpleNamespace(id=n[0], artist=artist, tier=tier, date=date.fromisoformat(d) if d else None, city=city,
                           prefecture=prefecture, hidden=hidden, cancelled=False)


def cell(m, d, lane):
    return [c.show.artist for c in next(x for x in m.days if x.day == date.fromisoformat(d)).cells.get(lane, [])]


def test_every_day_of_the_trip_is_a_row_with_where_you_sleep():
    m = plan.build(TRIP, [])
    assert m.days[0].day == date(2027, 1, 29) and m.days[-1].day == date(2027, 2, 28)
    assert len(m.days) == 31
    assert m.days[0].night == "tokyo" and m.days[10].night == "nagoya"     # Feb 8: the night in Nagoya
    assert m.days[-1].night is None                                        # the day you fly home
    assert [(l.key, l.stay) for l in m.lanes] == [("tokyo", True), ("nagoya", True), ("osaka", True)]


def test_a_show_sits_under_the_stay_city_it_counts_as():
    m = plan.build(TRIP, [show("UVERworld", "2027-02-04", "Yokohama", "Kanagawa"),
                          show("LiSA", "2027-02-10", "Kobe", "Hyogo")])
    assert cell(m, "2027-02-04", "tokyo") == ["UVERworld"]
    assert cell(m, "2027-02-10", "osaka") == ["LiSA"]                      # a detour: you're in Nagoya that night
    chip = next(x for x in m.days if x.day == date(2027, 2, 10)).cells["osaka"][0]
    assert "osaka" in chip.areas and "nagoya" not in chip.areas


def test_cities_only_shows_are_in_get_a_column_busiest_first():
    m = plan.build(TRIP, [show("Ado", "2027-02-01", "Sapporo"), show("Eve", "2027-02-03", "Fukuoka"),
                          show("Reol", "2027-02-05", "Fukuoka")])
    assert [l.key for l in m.lanes] == ["tokyo", "nagoya", "osaka", "fukuoka", "sapporo"]
    assert not m.lanes[3].stay and m.lanes[3].label == "Fukuoka"


def test_past_the_column_limit_the_rest_share_elsewhere():
    cities = ["Sapporo", "Sendai", "Hiroshima", "Kanazawa", "Niigata", "Okayama", "Kumamoto"]
    m = plan.build(TRIP, [show(f"A{i}", "2027-02-02", c) for i, c in enumerate(cities)])
    assert len(m.lanes) == plan.MAX_LANES and m.lanes[-1].key == plan.ELSEWHERE
    on_map = sum(len(v) for d in m.days for v in d.cells.values())
    assert on_map == len(cities) == m.shows


def test_hidden_undated_and_outside_shows_stay_off_the_map():
    m = plan.build(TRIP, [show("Ado", None, "Tokyo"), show("Eve", "2027-02-02", "Tokyo", hidden=True),
                          show("Rosu", "2027-03-05", "Tokyo"), show("Raon", "2027-02-28", "Tokyo")])
    assert m.tba == 1 and m.shows == 1
    assert cell(m, "2027-02-28", "tokyo") == ["Raon"]                      # departure day is still on the map


def test_no_trip_no_map():
    assert plan.build([], []) is None
