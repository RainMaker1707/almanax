"""Position of the sun, with the NOAA solar equations (about 0.05 degrees for years 1800 to 2200).

Directions are in degrees clockwise from true north. Times are local to the place: `offset` is
how far its clocks are ahead of universal time, and zones/ finds it from the place.
"""
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from math import asin, atan2, cos, degrees, radians, sin, tan

_J2000 = datetime(2000, 1, 1, 12)
_RISE = -0.833      # height of the centre of the sun when its edge touches the horizon
_POINTS = ("N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW")


@dataclass(frozen=True)
class Sun:
    direction: float
    geometric_height: float     # without the bending of light by the air
    solar_minute: float         # solar time, in minutes: 720 when the sun crosses the north-south line

    @property
    def height(self) -> float:
        """Degrees above the horizon, as seen from the ground."""
        return self.geometric_height + _refraction(self.geometric_height)

    @property
    def is_up(self) -> bool:
        return self.geometric_height > _RISE and self.height > 0

    @property
    def solar_time(self) -> str:
        """Like "13:07": what a sundial shows."""
        return "{:02d}:{:02d}".format(*divmod(int(self.solar_minute), 60))

    @property
    def shadow_direction(self) -> float:
        return (self.direction + 180) % 360

    @property
    def shadow_ratio(self) -> float:
        """Length of a shadow on flat ground, for an object of height 1."""
        return 1 / tan(radians(self.height))


def _refraction(height: float) -> float:
    if height > 85:
        return 0.0
    slope = tan(radians(height))
    if height > 5:
        seconds = 58.1 / slope - 0.07 / slope ** 3 + 0.000086 / slope ** 5
    elif height > -0.575:
        seconds = 1735 + height * (-518.2 + height * (103.4 + height * (-12.79 + height * 0.711)))
    else:
        seconds = -20.772 / slope
    return seconds / 3600


def position(latitude: float, longitude: float, moment: datetime, offset: timedelta) -> Sun:
    days = (moment - _J2000) / timedelta(days=1) - offset / timedelta(days=1)
    t = days / 36525
    mean_longitude = radians((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360)
    anomaly = radians(357.52911 + t * (35999.05029 - 0.0001537 * t))
    eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
    centre = (sin(anomaly) * (1.914602 - t * (0.004817 + 0.000014 * t))
              + sin(2 * anomaly) * (0.019993 - 0.000101 * t) + sin(3 * anomaly) * 0.000289)
    node = radians(125.04 - 1934.136 * t)
    sun_longitude = mean_longitude + radians(centre - 0.00569 - 0.00478 * sin(node))
    tilt = radians(23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60
                   + 0.00256 * cos(node))
    declination = asin(sin(tilt) * sin(sun_longitude))
    y = tan(tilt / 2) ** 2
    equation_of_time = 4 * degrees(
        y * sin(2 * mean_longitude) - 2 * eccentricity * sin(anomaly)
        + 4 * eccentricity * y * sin(anomaly) * cos(2 * mean_longitude)
        - 0.5 * y * y * sin(4 * mean_longitude) - 1.25 * eccentricity ** 2 * sin(2 * anomaly)
    )
    minutes_utc = ((days + 0.5) % 1) * 1440
    solar_minute = (minutes_utc + equation_of_time + 4 * longitude) % 1440
    hour_angle = radians(solar_minute / 4 - 180)
    phi = radians(latitude)
    height = asin(max(-1.0, min(1.0, sin(phi) * sin(declination) + cos(phi) * cos(declination) * cos(hour_angle))))
    direction = atan2(sin(hour_angle), cos(hour_angle) * sin(phi) - tan(declination) * cos(phi))
    return Sun((degrees(direction) + 180) % 360, degrees(height), solar_minute)


@dataclass(frozen=True)
class Day:
    sunrise: datetime | None
    noon: datetime              # when the sun is highest
    sunset: datetime | None
    always_up: bool             # only meaningful without sunrise or sunset


def day(latitude: float, longitude: float, on: date, offset: timedelta) -> Day:
    """Sunrise, highest point and sunset between 00:00 and 24:00 at the place."""
    start, step = datetime.combine(on, time()), timedelta(minutes=5)

    def height(moment: datetime) -> float:
        return position(latitude, longitude, moment, offset).geometric_height - _RISE

    moments = [start + index * step for index in range(289)]
    heights = [height(moment) for moment in moments]

    def crossing(rising: bool) -> datetime | None:
        for index in range(288):
            if (heights[index] <= 0 < heights[index + 1]) if rising else (heights[index] > 0 >= heights[index + 1]):
                low, high = moments[index], moments[index + 1]
                while high - low > timedelta(seconds=1):
                    middle = low + (high - low) / 2
                    if (height(middle) > 0) == rising:
                        high = middle
                    else:
                        low = middle
                return high.replace(microsecond=0)
        return None

    best = heights.index(max(heights))
    low, high = moments[max(0, best - 1)], moments[min(288, best + 1)]
    while high - low > timedelta(seconds=1):
        third = (high - low) / 3
        if height(low + third) < height(high - third):
            low += third
        else:
            high -= third
    return Day(crossing(True), low.replace(microsecond=0), crossing(False), heights[0] > 0)


def compass(direction: float) -> str:
    return f"{direction:.1f}\N{DEGREE SIGN} ({_POINTS[round(direction / 22.5) % 16]})"
