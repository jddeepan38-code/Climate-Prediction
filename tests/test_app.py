import os
import tempfile
import unittest
from unittest.mock import patch

_test_cache = tempfile.TemporaryDirectory(prefix="climatrix-tests-")
os.environ["CLIMATRIX_CACHE_DB"] = os.path.join(_test_cache.name, "cache.sqlite3")

import app as web
from services.weather import WeatherAPIError


class ClimateRouteTests(unittest.TestCase):
    def setUp(self):
        web.app.testing = True
        self.client = web.app.test_client()

    def test_home_renders_climate_dashboard_and_real_data_disclaimer(self):
        response = self.client.get("/")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"CLIMATRIX", response.data)
        self.assertIn(b"Search a city, district, state or country", response.data)
        self.assertIn(b"not a daily forecast", response.data)
        self.assertIn(b"/static/app.js?v=", response.data)
        self.assertIn(b"/static/style.css?v=", response.data)
        self.assertIn(b"JetBrains+Mono", response.data)
        self.assertIn(b'data-requires-place="Weather"', response.data)
        self.assertNotIn(b"NumCheck", response.data)

    def test_location_page_renders_selected_place_and_report_navigation(self):
        response = self.client.get("/location", query_string={
            "lat": "9.919",
            "lon": "78.11953",
            "name": "Madurai",
            "admin1": "Tamil Nadu",
            "country": "India",
        })

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Weather & climate report", response.data)
        self.assertIn(b"Back to place search", response.data)
        self.assertIn(b'href="#forecast"', response.data)
        self.assertIn(b'id="initial-place-data"', response.data)
        self.assertIn(b'"name": "Madurai"', response.data)
        self.assertIn(
            b'id="weather-dashboard" class="weather-dashboard" aria-busy="true"',
            response.data,
        )
        self.assertIn(b'id="forecast" class="forecast-section"', response.data)
        self.assertIn(b'class="weather-board"', response.data)
        self.assertIn(b'id="daypart-forecast"', response.data)
        self.assertIn(b'id="daily-forecast"', response.data)
        self.assertNotIn(b'id="empty-state"', response.data)

    def test_location_page_rejects_invalid_coordinates_with_search_prompt(self):
        response = self.client.get("/location?lat=91&lon=0")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Choose a search result with valid coordinates.", response.data)
        self.assertIn(b'id="search-form"', response.data)
        self.assertNotIn(b'id="initial-place-data"', response.data)

    @patch.object(web.weather, "search_places")
    def test_search_returns_disambiguated_place_details(self, search_places):
        search_places.return_value = {
            "places": [{
                "name": "Madurai",
                "admin1": "Tamil Nadu",
                "admin2": "Madurai",
                "country": "India",
                "country_code": "IN",
                "latitude": 9.919,
                "longitude": 78.11953,
                "timezone": "Asia/Kolkata",
            }],
            "cached": False,
            "fetched_at": "2026-12-29T00:00:00+00:00",
            "source": "Open-Meteo Geocoding API",
        }

        response = self.client.get("/api/search?q=Madurai")

        self.assertEqual(response.status_code, 200)
        place = response.json["places"][0]
        self.assertEqual(place["admin1"], "Tamil Nadu")
        self.assertEqual(place["admin2"], "Madurai")
        self.assertEqual(place["country_code"], "IN")

    def test_search_rejects_too_short_query(self):
        response = self.client.get("/api/search?q=x")

        self.assertEqual(response.status_code, 400)
        self.assertIn("2 and 80 characters", response.json["error"])

    def test_location_endpoints_reject_invalid_coordinates(self):
        with patch.object(web.weather, "get_forecast") as get_forecast:
            response = self.client.get("/api/forecast?lat=91&lon=0")

        self.assertEqual(response.status_code, 400)
        self.assertIn("valid coordinates", response.json["error"])
        get_forecast.assert_not_called()

    @patch.object(web.weather, "get_forecast")
    def test_provider_failures_are_returned_as_gateway_errors(self, get_forecast):
        get_forecast.side_effect = WeatherAPIError(
            "The weather provider took too long to respond. Please try again."
        )

        response = self.client.get("/api/forecast?lat=9.919&lon=78.119")

        self.assertEqual(response.status_code, 502)
        self.assertIn("too long to respond", response.json["error"])

    @patch.object(web.weather, "get_forecast")
    def test_forecast_endpoint_returns_provider_metadata(self, get_forecast):
        get_forecast.return_value = {
            "data": {"current": {"temperature_2m": 28.3}},
            "cached": True,
            "fetched_at": "2026-12-29T00:00:00+00:00",
            "source": "Open-Meteo Forecast API",
        }

        response = self.client.get("/api/forecast?lat=9.919&lon=78.119")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["data"]["current"]["temperature_2m"], 28.3)
        self.assertTrue(response.json["cached"])
        self.assertEqual(response.json["source"], "Open-Meteo Forecast API")


if __name__ == "__main__":
    unittest.main()
