"""The path of the sun in Belgium, month by month, for site/sun.json. To write it again: python -m almanax.sky"""
import json
from datetime import date, datetime, time, timedelta
from pathlib import Path

from .solarmap import sun, zones

BELGIUM = (50.64, 4.67)     # its middle. From one end of the country to the other, the sun is a degree higher or lower
STEP = 10                   # minutes between two positions of the sun
YEAR = 2027                 # one stands for all: from a year to the next, the sun is where it was within half a degree
MIDDLE = 15                 # the day that stands for its month


def year(number: int) -> list[dict]:
    """For the middle of each month: when the sun rises and sets, and [minute, direction, height] while it is up.

    Minutes are those of the clocks, with summer time.
    """
    months = []
    for month in range(1, 13):
        start = datetime.combine(date(number, month, MIDDLE), time())
        path = []
        for minute in range(0, 1440, STEP):
            moment = start + timedelta(minutes=minute)
            now = sun.position(*BELGIUM, moment, zones.offset(*BELGIUM, moment))
            if now.is_up:
                path.append([minute, round(now.direction, 2), round(now.height, 2)])
        day = sun.day(*BELGIUM, start.date(), zones.offset(*BELGIUM, start + timedelta(hours=12)))
        months.append({"month": month, "path": path, **{
            name: getattr(day, name) and (getattr(day, name) - start).total_seconds() // 60 for name in ("sunrise", "noon", "sunset")}})
    return months


def text() -> str:
    return json.dumps(year(YEAR), separators=(",", ":")) + "\n"


if __name__ == "__main__":
    (Path(__file__).parent.parent / "site/sun.json").write_text(text(), encoding="utf-8", newline="\n")
