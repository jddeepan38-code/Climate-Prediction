# ClimaMatrix — Climate Intelligence Dashboard

ClimaMatrix is a local Flask dashboard for exploring weather and climate information by place. Search worldwide, choose the correct geographic match, and view current conditions, a seven-day forecast, historical climate normals, climate-model projections, air-quality estimates, and a map.

[View the GitHub repository](https://github.com/jddeepan38-code/Climate-Prediction)

## How ClimaMatrix works

Search for a place, select the correct location, and ClimaMatrix loads its report. Forecast, historical climate, future projection, and air-quality requests run independently so one provider error does not hide the other sections.

![ClimaMatrix application workflow](docs/images/climatrix-workflow.svg)

1. Search a city or region. Flask validates the query and asks the Open-Meteo Geocoding API for matching places.
2. Choose a result to open a shareable `/location` URL containing the selected place and coordinates.
3. The browser requests forecast, historical climate, climate projection, and air-quality data from separate Flask API routes.
4. The weather service checks the SQLite cache before calling Open-Meteo, then normalizes data where needed.
5. The dashboard displays the results in forecast cards, climate charts, air-quality metrics, and an OpenStreetMap view. Each section reports its own loading or error state.

## Technology and project structure

- **Backend:** Python, Flask, Requests, and Pandas for API access and climate-data aggregation.
- **Frontend:** HTML templates, vanilla JavaScript, CSS, SVG charts, and Leaflet maps.
- **Storage:** SQLite response cache; searches are not stored as a history.
- **Data providers:** Open-Meteo APIs for geocoding, forecast, historical weather, climate projections, and air quality; OpenStreetMap for map tiles.

```text
.
├── app.py                  # Flask pages and JSON API routes
├── services/
│   ├── cache.py            # SQLite response cache
│   └── weather.py          # Provider requests and data processing
├── static/
│   ├── app.js              # Search, dashboard rendering, charts, and map
│   └── style.css           # Responsive layout and themes
├── templates/
│   ├── base.html           # Shared page layout
│   └── index.html          # Search and location report dashboard
├── tests/                  # Unit tests
└── docs/images/            # README diagrams and project images
```

### API routes

| Route | Purpose |
| --- | --- |
| `/api/search?q=<place>` | Find matching places and coordinates |
| `/location?lat=<lat>&lon=<lon>` | Open a shareable report for a selected location |
| `/api/forecast?lat=<lat>&lon=<lon>` | Current conditions and seven-day forecast |
| `/api/climate/history?lat=<lat>&lon=<lon>` | Historical climate normals for 1991–2020 |
| `/api/climate/projection?lat=<lat>&lon=<lon>` | Climate model outlook for 2031–2050 |
| `/api/air-quality?lat=<lat>&lon=<lon>` | Current modeled air-quality values |

## Run locally

Requires Python 3.10 or newer.

```bash
python -m venv .venv
```

Activate the environment:

- Windows PowerShell: `.venv\Scripts\Activate.ps1`
- macOS/Linux: `source .venv/bin/activate`

Install the dependencies and start the local server:

```bash
python -m pip install -r requirements.txt
python app.py
```

Open **http://127.0.0.1:5000** and search for a place. Choose a result to open its dedicated climate report page; use **Back to place search** to choose another location. Use **Try Madurai, Tamil Nadu** to find the recommended first milestone. An internet connection is required for live API requests and map tiles.

The app defaults to loopback HTTP so it works in VS Code's embedded browser without certificate warnings. The server listens on `127.0.0.1:5000` by default; set `HOST` or `PORT` to override the bind address or port. For trusted local HTTPS, create a browser-trusted certificate with `mkcert` and set both `NUMCHECK_TLS_CERT` and `NUMCHECK_TLS_KEY` to its certificate and key paths. Do not expose Flask's built-in development server publicly.

Set `CLIMATRIX_CACHE_DB` to choose where the local SQLite response cache is stored. The default is `climatrix-cache.sqlite3` in this folder. Search terms and coordinates are sent to Open-Meteo services to retrieve data; the application does not store a search history.

Run tests with:

```bash
python -m unittest discover -s tests -v
```

## Current features

- Global place search with district, state, country, timezone, and coordinates; ambiguous matches are presented for user selection.
- Selecting a search result navigates to a shareable location report URL and automatically loads its weather and climate sections.
- The location report opens with a compact forecast board showing current weather, hourly conditions, today/tomorrow, time-of-day outlooks, and the seven-day forecast together.
- Current conditions and a seven-day forecast, including temperature, apparent temperature, humidity, pressure, wind, cloud cover, dew point, visibility, UV maximum, sunrise/sunset, and precipitation chance.
- Interactive OpenStreetMap view centered on the selected location.
- Historical monthly climate normals for 1991–2020 from Open-Meteo reanalysis data, with monthly temperature and precipitation summaries.
- 2031–2050 climate outlook aggregated from three CMIP6 regional climate models. The chart shows the annual mean and model range.
- Current modeled air-quality values, including AQI, PM2.5, PM10, ozone, nitrogen dioxide, and sulphur dioxide, where returned.
- SQLite response caching, clear per-section error states, and persistent light/dark themes.
- Responsive layout and reduced-motion support.

## Scientific and data limitations

- A forecast is a short-range model estimate, not a guarantee. Missing API values are displayed as unavailable, not converted to zero.
- Historical values are reanalysis estimates, not necessarily measurements from a nearby weather station.
- Future values are model projections, not day-specific forecasts. The provider's high-resolution models approximate an RCP 8.5 pathway as closely as possible. The range is a spread across the selected models; it is not a formal confidence interval and does not cover every source of uncertainty.
- Air-quality values are provider model estimates, not necessarily local monitoring-station readings.
- No official severe-weather alert feed is integrated. Use the relevant national meteorological agency for official warnings; for India, see [IMD](https://mausam.imd.gov.in/).
- The project does **not** currently train or claim an AI/ML forecast model. A later ML stage should use time-ordered train/test splits, compare with persistence and archived professional forecasts, and publish MAE/RMSE/Brier metrics before presenting predictions.
- Open-Meteo's free API is intended for non-commercial use. Review its current [terms, licence, and attribution requirements](https://open-meteo.com/en/terms) before deployment or commercial use. Attribution is included in the dashboard.
- OpenStreetMap map data is attributed in the interface. Follow the [OpenStreetMap copyright and tile-use requirements](https://www.openstreetmap.org/copyright) if the map is published or receives significant traffic.

## Next development stages

1. Add a selected-state/district aggregation using documented representative points and show both averages and ranges.
2. Add drought and heat indicators with explicit definitions and validation.
3. Build an independently evaluated local prediction model from historical data and archived forecasts.
4. Add CSV/PDF exports and compare two locations.
5. Connect official warning feeds only where access, licensing, and update schedules are verified.
