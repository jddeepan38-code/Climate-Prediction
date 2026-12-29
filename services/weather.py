import hashlib
import math

import pandas as pd
import requests

from services.cache import fetch_json


class WeatherAPIError(RuntimeError):
    """A weather-data provider could not return a usable response."""


GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
CLIMATE_URL = "https://climate-api.open-meteo.com/v1/climate"
AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

CLIMATE_MODELS = (
    "FGOALS_f3_H",
    "HiRAM_SIT_HR",
    "MRI_AGCM3_2_S",
)


def _request_json(url, params):
    try:
        response = requests.get(url, params=params, timeout=(4, 45))
    except requests.Timeout as error:
        raise WeatherAPIError(
            "The weather provider took too long to respond. Please try again."
        ) from error
    except requests.RequestException as error:
        raise WeatherAPIError(
            "The weather provider could not be reached. Please try again later."
        ) from error

    try:
        payload = response.json()
    except ValueError as error:
        raise WeatherAPIError(
            "The weather provider returned an unreadable response."
        ) from error

    if not isinstance(payload, dict):
        raise WeatherAPIError("The weather provider returned an invalid response.")
    if response.status_code >= 400 or payload.get("error"):
        reason = payload.get("reason")
        raise WeatherAPIError(
            reason if isinstance(reason, str) and reason
            else f"The weather provider returned HTTP {response.status_code}."
        )
    return payload


def _coordinate_key(latitude, longitude):
    return f"{latitude:.3f},{longitude:.3f}"


def _cache_key(namespace, value):
    digest = hashlib.sha256(value.encode("utf-8")).hexdigest()
    return f"{namespace}:{digest}"


def search_places(name):
    name = name.strip()
    if len(name) < 2 or len(name) > 80:
        raise ValueError("Enter a place name between 2 and 80 characters.")
    params = {
        "name": name,
        "count": 8,
        "language": "en",
        "format": "json",
    }
    key = _cache_key("geocoding", name.casefold())
    payload, cached, fetched_at = fetch_json(
        key, 30 * 24 * 60 * 60,
        lambda: _request_json(GEOCODING_URL, params),
    )
    places = []
    for item in payload.get("results", []):
        latitude = item.get("latitude")
        longitude = item.get("longitude")
        if (not isinstance(latitude, (int, float))
                or not isinstance(longitude, (int, float))
                or not math.isfinite(latitude)
                or not math.isfinite(longitude)):
            continue
        places.append({
            "id": item.get("id"),
            "name": item.get("name", ""),
            "admin1": item.get("admin1", ""),
            "admin2": item.get("admin2", ""),
            "admin3": item.get("admin3", ""),
            "country": item.get("country", ""),
            "country_code": item.get("country_code", ""),
            "latitude": latitude,
            "longitude": longitude,
            "elevation": item.get("elevation"),
            "timezone": item.get("timezone", "auto"),
            "population": item.get("population"),
        })
    return {
        "places": places,
        "cached": cached,
        "fetched_at": fetched_at,
        "source": "Open-Meteo Geocoding API",
    }


def get_forecast(latitude, longitude):
    point = _coordinate_key(latitude, longitude)
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": (
            "temperature_2m,relative_humidity_2m,apparent_temperature,"
            "precipitation,rain,weather_code,cloud_cover,pressure_msl,"
            "surface_pressure,wind_speed_10m,wind_direction_10m,"
            "wind_gusts_10m"
        ),
        "hourly": (
            "temperature_2m,relative_humidity_2m,dew_point_2m,"
            "apparent_temperature,precipitation_probability,precipitation,"
            "weather_code,cloud_cover,visibility,uv_index,wind_speed_10m,"
            "wind_direction_10m"
        ),
        "daily": (
            "weather_code,temperature_2m_max,temperature_2m_min,"
            "apparent_temperature_max,apparent_temperature_min,sunrise,sunset,"
            "uv_index_max,precipitation_sum,rain_sum,"
            "precipitation_probability_max,wind_speed_10m_max,"
            "wind_direction_10m_dominant"
        ),
        "forecast_days": 7,
        "timezone": "auto",
        "temperature_unit": "celsius",
        "wind_speed_unit": "kmh",
        "precipitation_unit": "mm",
    }
    payload, cached, fetched_at = fetch_json(
        _cache_key("forecast", point), 15 * 60,
        lambda: _request_json(FORECAST_URL, params),
    )
    return {
        "data": payload,
        "cached": cached,
        "fetched_at": fetched_at,
        "source": "Open-Meteo Forecast API",
    }


def get_air_quality(latitude, longitude):
    point = _coordinate_key(latitude, longitude)
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": (
            "us_aqi,european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,"
            "sulphur_dioxide,carbon_monoxide"
        ),
        "timezone": "auto",
    }
    payload, cached, fetched_at = fetch_json(
        _cache_key("air-quality", point), 60 * 60,
        lambda: _request_json(AIR_QUALITY_URL, params),
    )
    return {
        "data": payload,
        "cached": cached,
        "fetched_at": fetched_at,
        "source": "Open-Meteo Air Quality API",
    }


def _number_or_none(value):
    if pd.isna(value):
        return None
    number = float(value)
    return round(number, 2) if math.isfinite(number) else None


def get_historical_normals(latitude, longitude):
    point = _coordinate_key(latitude, longitude)
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "start_date": "1991-01-01",
        "end_date": "2020-12-31",
        "daily": (
            "temperature_2m_mean,temperature_2m_min,temperature_2m_max,"
            "precipitation_sum"
        ),
        "timezone": "auto",
        "temperature_unit": "celsius",
        "precipitation_unit": "mm",
    }

    def load_normals():
        payload = _request_json(ARCHIVE_URL, params)
        daily = payload.get("daily", {})
        required = (
            "time", "temperature_2m_mean", "temperature_2m_min",
            "temperature_2m_max", "precipitation_sum",
        )
        if any(not isinstance(daily.get(key), list) for key in required):
            raise WeatherAPIError(
                "Historical climate data was missing required daily values."
            )
        if any(len(daily[key]) != len(daily["time"]) for key in required[1:]):
            raise WeatherAPIError(
                "Historical climate data contained mismatched daily values."
            )
        frame = pd.DataFrame({key: daily[key] for key in required})
        if frame.empty:
            raise WeatherAPIError("No historical climate data was returned.")
        frame["date"] = pd.to_datetime(frame["time"], errors="coerce")
        frame = frame.dropna(subset=[
            "date", "temperature_2m_mean", "temperature_2m_min",
            "temperature_2m_max", "precipitation_sum",
        ]).copy()
        if frame.empty:
            raise WeatherAPIError("No usable historical climate data was returned.")
        frame["year"] = frame["date"].dt.year
        frame["month"] = frame["date"].dt.month
        monthly_by_year = frame.groupby(
            ["year", "month"], as_index=False
        ).agg(
            temperature_mean=("temperature_2m_mean", "mean"),
            temperature_min=("temperature_2m_min", "mean"),
            temperature_max=("temperature_2m_max", "mean"),
            precipitation=("precipitation_sum", "sum"),
        )
        monthly = monthly_by_year.groupby("month").agg(
            temperature_mean=("temperature_mean", "mean"),
            temperature_min=("temperature_min", "mean"),
            temperature_max=("temperature_max", "mean"),
            precipitation=("precipitation", "mean"),
        )
        annual = frame.groupby("year").agg(
            temperature=("temperature_2m_mean", "mean"),
            precipitation=("precipitation_sum", "sum"),
        )
        months = []
        for month in range(1, 13):
            row = monthly.loc[month] if month in monthly.index else None
            months.append({
                "month": month,
                "label": pd.Timestamp(2000, month, 1).strftime("%b"),
                "temperature_mean": (
                    _number_or_none(row["temperature_mean"])
                    if row is not None else None
                ),
                "temperature_min": (
                    _number_or_none(row["temperature_min"])
                    if row is not None else None
                ),
                "temperature_max": (
                    _number_or_none(row["temperature_max"])
                    if row is not None else None
                ),
                "precipitation": (
                    _number_or_none(row["precipitation"])
                    if row is not None else None
                ),
            })
        return {
            "period": "1991–2020",
            "months": months,
            "annual_mean_temperature": _number_or_none(
                annual["temperature"].mean()
            ),
            "annual_mean_precipitation": _number_or_none(
                annual["precipitation"].mean()
            ),
            "years_covered": int(annual.index.nunique()),
            "timezone": payload.get("timezone", "auto"),
            "temperature_unit": "°C",
            "precipitation_unit": "mm",
        }

    result, cached, fetched_at = fetch_json(
        _cache_key("historical-normals", point), 30 * 24 * 60 * 60,
        load_normals,
    )
    return {
        "data": result,
        "cached": cached,
        "fetched_at": fetched_at,
        "source": "Open-Meteo Historical Weather API · reanalysis",
    }


def get_climate_projection(latitude, longitude):
    point = _coordinate_key(latitude, longitude)
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "start_date": "2031-01-01",
        "end_date": "2050-12-31",
        "models": ",".join(CLIMATE_MODELS),
        "daily": "temperature_2m_mean,precipitation_sum",
        "timezone": "auto",
        "temperature_unit": "celsius",
        "precipitation_unit": "mm",
    }

    def load_projection():
        payload = _request_json(CLIMATE_URL, params)
        daily = payload.get("daily", {})
        dates = daily.get("time")
        if not isinstance(dates, list) or not dates:
            raise WeatherAPIError("No future climate projections were returned.")
        records = []
        available_models = []
        for model in CLIMATE_MODELS:
            temperatures = daily.get(f"temperature_2m_mean_{model}")
            precipitation = daily.get(f"precipitation_sum_{model}")
            if (not isinstance(temperatures, list)
                    or not isinstance(precipitation, list)
                    or len(temperatures) != len(dates)
                    or len(precipitation) != len(dates)):
                continue
            frame = pd.DataFrame({
                "date": pd.to_datetime(dates, errors="coerce"),
                "temperature": temperatures,
                "precipitation": precipitation,
            }).dropna()
            if frame.empty:
                continue
            frame["year"] = frame["date"].dt.year
            annual = frame.groupby("year").agg(
                temperature=("temperature", "mean"),
                precipitation=("precipitation", "sum"),
            ).reset_index()
            annual["model"] = model
            records.append(annual)
            available_models.append(model)
        if len(available_models) < 2:
            raise WeatherAPIError(
                "Fewer than two usable climate models were returned; "
                "the projection range cannot be calculated."
            )
        frame = pd.concat(records, ignore_index=True)
        combined = frame.groupby("year").agg(
            temperature_mean=("temperature", "mean"),
            temperature_min=("temperature", "min"),
            temperature_max=("temperature", "max"),
            precipitation_mean=("precipitation", "mean"),
            precipitation_min=("precipitation", "min"),
            precipitation_max=("precipitation", "max"),
        )
        years = [{
            "year": int(year),
            "temperature_mean": _number_or_none(row["temperature_mean"]),
            "temperature_min": _number_or_none(row["temperature_min"]),
            "temperature_max": _number_or_none(row["temperature_max"]),
            "precipitation_mean": _number_or_none(row["precipitation_mean"]),
            "precipitation_min": _number_or_none(row["precipitation_min"]),
            "precipitation_max": _number_or_none(row["precipitation_max"]),
        } for year, row in combined.iterrows()]
        return {
            "period": "2031–2050",
            "years": years,
            "models": available_models,
            "model_count": len(available_models),
            "timezone": payload.get("timezone", "auto"),
            "temperature_unit": "°C",
            "precipitation_unit": "mm/year",
            "interpretation": (
                "Multi-model climate projection, not a day-specific weather forecast."
            ),
        }

    result, cached, fetched_at = fetch_json(
        _cache_key("climate-projection", point), 30 * 24 * 60 * 60,
        load_projection,
    )
    return {
        "data": result,
        "cached": cached,
        "fetched_at": fetched_at,
        "source": "Open-Meteo Climate API · CMIP6 regional models",
    }
