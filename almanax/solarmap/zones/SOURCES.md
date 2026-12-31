# Where the time zones come from

`zones.zip` is written by `python -m solarmap.zones.build`, from two files:

| What | Source | Licence | Changes |
|---|---|---|---|
| Borders of the zones, on land and at sea | [timezone-boundary-builder](https://github.com/evansiroky/timezone-boundary-builder/releases) 2026f, `timezones-with-oceans.shapefile.zip`, made from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | [ODbL](https://opendatacommons.org/licenses/odbl/) | Drawn on a grid of 65536 by 32768 squares, about 600 m wide. This grid is under the ODbL too. |
| Clocks and summer time of each zone, since they exist | [IANA time zone database](https://www.iana.org/time-zones) 2026f, from the Python package [tzdata](https://pypi.org/project/tzdata/) 2026.6 | Public domain, package under the Apache License 2.0 (in `zones.zip`) | Only the zones that are on the map |

Update both when a country changes its clocks, then run the tests.

In Xinjiang two times are in use: the official one of China is taken.
