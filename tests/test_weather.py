import unittest
from unittest.mock import patch

from services import cache, weather


class ClimateProcessingTests(unittest.TestCase):
    @patch.object(weather, "_request_json")
    def test_historical_normals_average_monthly_values_by_year(self, request_json):
        request_json.return_value = {
            "timezone": "Asia/Kolkata",
            "daily": {
                "time": [
                    "1991-01-01", "1991-01-02",
                    "1992-01-01", "1992-02-01",
                ],
                "temperature_2m_mean": [10, 20, 30, 40],
                "temperature_2m_min": [5, 10, 20, 30],
                "temperature_2m_max": [15, 25, 35, 50],
                "precipitation_sum": [1, 3, 5, 8],
            },
        }

        result = weather.get_historical_normals(11.123, 22.456)["data"]

        january = result["months"][0]
        february = result["months"][1]
        self.assertEqual(result["years_covered"], 2)
        self.assertEqual(result["annual_mean_temperature"], 25)
        self.assertEqual(result["annual_mean_precipitation"], 8.5)
        self.assertEqual(january["temperature_mean"], 22.5)
        self.assertEqual(january["precipitation"], 4.5)
        self.assertEqual(february["temperature_mean"], 40)
        request_json.assert_called_once()

    @patch.object(weather, "_request_json")
    def test_projection_returns_multi_model_annual_range(self, request_json):
        request_json.return_value = {
            "timezone": "Asia/Kolkata",
            "daily": {
                "time": ["2031-01-01", "2032-01-01"],
                "temperature_2m_mean_FGOALS_f3_H": [20, 21],
                "precipitation_sum_FGOALS_f3_H": [100, 200],
                "temperature_2m_mean_HiRAM_SIT_HR": [22, 23],
                "precipitation_sum_HiRAM_SIT_HR": [80, 240],
                "temperature_2m_mean_MRI_AGCM3_2_S": [19, 20],
                "precipitation_sum_MRI_AGCM3_2_S": [120, 180],
            },
        }

        result = weather.get_climate_projection(12.234, 23.567)["data"]

        self.assertEqual(result["model_count"], 3)
        self.assertEqual(result["years"][0]["temperature_min"], 19)
        self.assertEqual(result["years"][0]["temperature_max"], 22)
        self.assertAlmostEqual(result["years"][0]["temperature_mean"], 20.33, places=2)
        self.assertEqual(result["years"][0]["precipitation_min"], 80)
        self.assertEqual(result["years"][0]["precipitation_max"], 120)

    def test_cache_returns_a_fresh_value_without_reloading(self):
        key = "unit-test-cache-entry"
        cache.fetch_json(key, 60, lambda: {"temperature": 21})

        payload, was_cached, fetched_at = cache.fetch_json(
            key, 60, lambda: self.fail("A fresh cache entry should be reused")
        )

        self.assertEqual(payload, {"temperature": 21})
        self.assertTrue(was_cached)
        self.assertTrue(fetched_at.endswith("+00:00"))


if __name__ == "__main__":
    unittest.main()
