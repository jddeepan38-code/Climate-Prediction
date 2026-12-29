import math
import os

from flask import Flask, jsonify, render_template, request

from services import weather


app = Flask(__name__)


def _static_version(filename):
    return os.stat(os.path.join(app.static_folder, filename)).st_mtime_ns


app.jinja_env.globals["static_version"] = _static_version
TLS_CERT = os.environ.get("NUMCHECK_TLS_CERT")
TLS_KEY = os.environ.get("NUMCHECK_TLS_KEY")
if bool(TLS_CERT) != bool(TLS_KEY):
    raise RuntimeError(
        "Set both NUMCHECK_TLS_CERT and NUMCHECK_TLS_KEY to enable HTTPS."
    )
TLS_CONTEXT = (TLS_CERT, TLS_KEY) if TLS_CERT else None


def _coordinates():
    try:
        latitude = float(request.args.get("lat", ""))
        longitude = float(request.args.get("lon", ""))
    except ValueError as error:
        raise ValueError("Choose a search result with valid coordinates.") from error

    if (not math.isfinite(latitude) or not math.isfinite(longitude)
            or not -90 <= latitude <= 90
            or not -180 <= longitude <= 180):
        raise ValueError("Choose a search result with valid coordinates.")
    return latitude, longitude


@app.get("/")
def home():
    return render_template("index.html", initial_place=None, initial_error=None)


@app.get("/location")
def location():
    try:
        latitude, longitude = _coordinates()
    except ValueError as error:
        return render_template(
            "index.html", initial_place=None, initial_error=str(error)
        )

    def query_value(name, limit=100):
        return request.args.get(name, "").strip()[:limit]

    place_name = query_value("name") or "Selected location"
    initial_place = {
        "name": place_name,
        "admin1": query_value("admin1"),
        "admin2": query_value("admin2"),
        "country": query_value("country"),
        "country_code": query_value("country_code", 8),
        "latitude": latitude,
        "longitude": longitude,
        "timezone": query_value("timezone", 80) or "auto",
    }
    return render_template(
        "index.html", initial_place=initial_place, initial_error=None
    )


@app.get("/api/search")
def search():
    query = request.args.get("q", "")
    try:
        result = weather.search_places(query)
    except ValueError as error:
        return jsonify(error=str(error)), 400
    except weather.WeatherAPIError as error:
        app.logger.warning("Place search failed: %s", error)
        return jsonify(error=str(error)), 502
    return jsonify(result)


def _location_data(provider):
    try:
        latitude, longitude = _coordinates()
    except ValueError as error:
        return jsonify(error=str(error)), 400
    try:
        result = provider(latitude, longitude)
    except weather.WeatherAPIError as error:
        app.logger.warning("Climate data request failed: %s", error)
        return jsonify(error=str(error)), 502
    return jsonify(result)


@app.get("/api/forecast")
def forecast():
    return _location_data(weather.get_forecast)


@app.get("/api/climate/history")
def climate_history():
    return _location_data(weather.get_historical_normals)


@app.get("/api/climate/projection")
def climate_projection():
    return _location_data(weather.get_climate_projection)


@app.get("/api/air-quality")
def air_quality():
    return _location_data(weather.get_air_quality)


if __name__ == "__main__":
    app.run(
        host=os.environ.get("HOST", "127.0.0.1"),
        port=int(os.environ.get("PORT", "5000")),
        ssl_context=TLS_CONTEXT,
    )
