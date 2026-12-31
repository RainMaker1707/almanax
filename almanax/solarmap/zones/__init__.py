"""The clocks of any place, at any date: which time zone it is in, and what its clocks show.

Nobody has to choose a time zone: the place tells it. zones.zip holds the borders of the zones, as a grid of about 600 m,
and the history of their clocks with summer time. Sources in SOURCES.md, and build.py writes this file.
"""
import sys
import zipfile
from array import array
from bisect import bisect_right
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from zoneinfo import ZoneInfo

FILE = Path(__file__).parent / "zones.zip"
COLUMNS, ROWS = 65536, 32768        # of the grid, from west to east and from north to south
BLOCK = 64                          # rows that are read together


def zone(latitude: float, longitude: float) -> str:
    """The name of the time zone of a place, like "Europe/Paris". At sea it is one for each 15 degrees, like "Etc/GMT-1"."""
    row = min(ROWS - 1, int((90 - latitude) / 180 * ROWS))
    column = min(COLUMNS - 1, int((longitude + 180) / 360 * COLUMNS))
    starts, zones = _block(row // BLOCK)[row % BLOCK]
    return _names()[zones[bisect_right(starts, column) - 1]]


def offset(latitude: float, longitude: float, moment: datetime) -> timedelta:
    """How far the clocks of a place are ahead of universal time, when they show this moment.

    In autumn an hour comes twice: the first one is taken, still in summer time. In spring an hour is skipped: it is read
    as if the clocks had not changed yet.
    """
    return _clock(zone(latitude, longitude)).utcoffset(moment.replace(fold=0))


def local(latitude: float, longitude: float, universal: datetime) -> datetime:
    """What the clocks of a place show at a moment of universal time."""
    clock = _clock(zone(latitude, longitude))
    return universal.replace(tzinfo=timezone.utc).astimezone(clock).replace(tzinfo=None, fold=0)


def city(latitude: float, longitude: float) -> str:
    """A city that has the same clocks, or "" at sea."""
    name = zone(latitude, longitude)
    return "" if name.startswith("Etc/") else name.rsplit("/", 1)[1].replace("_", " ")


def _read(name: str) -> bytes:
    with zipfile.ZipFile(FILE) as archive:
        return archive.read(name)


@lru_cache(1)
def _names() -> list[str]:
    return _read("names").decode().split("\n")


@lru_cache(16)
def _block(number: int) -> list[tuple[array, array]]:
    """For each row: the columns where a zone begins, and the number of this zone."""
    values = array("H", _read(f"rows/{number}"))
    if sys.byteorder == "big":
        values.byteswap()
    counts = values[:BLOCK]
    position, parts = BLOCK, []
    for count in (*counts, *counts):
        parts.append(values[position:position + count])
        position += count
    return list(zip(parts[:BLOCK], parts[BLOCK:]))


@lru_cache(64)
def _clock(name: str) -> ZoneInfo:
    return ZoneInfo.from_file(BytesIO(_read(f"history/{name}")), name)
