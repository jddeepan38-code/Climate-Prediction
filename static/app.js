(() => {
  const root = document.documentElement;
  const themeButton = document.getElementById("theme-toggle");
  const themeLabel = document.getElementById("theme-toggle-label");
  const themeIcon = document.querySelector(".theme-toggle-icon");
  const searchForm = document.getElementById("search-form");
  const searchInput = document.getElementById("place-query");
  const searchButton = document.getElementById("search-button");
  const searchStatus = document.getElementById("search-status");
  const searchResults = document.getElementById("search-results");
  const emptyState = document.getElementById("empty-state");
  const dashboard = document.getElementById("weather-dashboard");
  const mapElement = document.getElementById("location-map");
  let activeRequest = 0;
  let map;
  let mapMarker;

  const monthNames = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const weatherDescriptions = new Map([
    [0, ["Clear sky", "☀"]],
    [1, ["Mainly clear", "🌤"]],
    [2, ["Partly cloudy", "⛅"]],
    [3, ["Overcast", "☁"]],
    [45, ["Fog", "≋"]],
    [48, ["Depositing rime fog", "≋"]],
    [51, ["Light drizzle", "☂"]],
    [53, ["Drizzle", "☂"]],
    [55, ["Dense drizzle", "☂"]],
    [56, ["Freezing drizzle", "❄"]],
    [57, ["Dense freezing drizzle", "❄"]],
    [61, ["Light rain", "☂"]],
    [63, ["Rain", "☂"]],
    [65, ["Heavy rain", "☂"]],
    [66, ["Freezing rain", "❄"]],
    [67, ["Heavy freezing rain", "❄"]],
    [71, ["Light snowfall", "❄"]],
    [73, ["Snowfall", "❄"]],
    [75, ["Heavy snowfall", "❄"]],
    [77, ["Snow grains", "❄"]],
    [80, ["Rain showers", "🌦"]],
    [81, ["Rain showers", "🌦"]],
    [82, ["Heavy rain showers", "🌧"]],
    [85, ["Snow showers", "🌨"]],
    [86, ["Heavy snow showers", "🌨"]],
    [95, ["Thunderstorm", "⛈"]],
    [96, ["Thunderstorm with hail", "⛈"]],
    [99, ["Severe thunderstorm with hail", "⛈"]],
  ]);

  function setTheme(theme, persist = true) {
    root.dataset.theme = theme;
    themeButton.setAttribute("aria-pressed", String(theme === "dark"));
    themeButton.setAttribute(
      "aria-label",
      `Switch to ${theme === "dark" ? "light" : "dark"} theme`,
    );
    themeLabel.textContent = theme === "dark" ? "Light" : "Dark";
    themeIcon.textContent = theme === "dark" ? "☀" : "◐";
    if (!persist) return;
    try {
      localStorage.setItem("climatrix-theme", theme);
    } catch (error) {
      console.error("Could not save the theme preference.", error);
    }
  }

  let startingTheme = window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
  try {
    const savedTheme = localStorage.getItem("climatrix-theme");
    if (savedTheme === "light" || savedTheme === "dark") startingTheme = savedTheme;
  } catch (error) {
    console.error("Could not load the saved theme preference.", error);
  }
  setTheme(startingTheme, false);
  themeButton.addEventListener("click", () => {
    setTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });

  function numberOrNull(value) {
    const number = Number(value);
    return value !== null && value !== "" && Number.isFinite(number)
      ? number
      : null;
  }

  function formatNumber(value, digits = 0) {
    const number = numberOrNull(value);
    return number === null
      ? "—"
      : new Intl.NumberFormat(undefined, {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      }).format(number);
  }

  function formatTime(value) {
    if (typeof value !== "string") return "—";
    const time = value.split("T")[1];
    return time ? time.slice(0, 5) : "—";
  }

  function formatDay(value) {
    if (typeof value !== "string") return "—";
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }).format(date);
  }

  function formatLongDay(value) {
    if (typeof value !== "string") return "LOCAL WEATHER";
    const date = new Date(`${value}T12:00:00Z`);
    if (Number.isNaN(date.getTime())) return "LOCAL WEATHER";
    return new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(date).toUpperCase();
  }

  function weatherInfo(code) {
    const numericCode = numberOrNull(code);
    return numericCode === null
      ? ["Conditions unavailable", "◌"]
      : weatherDescriptions.get(numericCode) || ["Weather conditions", "◌"];
  }

  function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  }

  async function requestJson(url) {
    let response;
    try {
      response = await fetch(url, { headers: { Accept: "application/json" } });
    } catch (error) {
      throw new Error("Could not connect to ClimaMatrix. Check your connection and retry.");
    }
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new Error("The server returned an unreadable response. Please retry.");
    }
    if (!response.ok) {
      throw new Error(payload.error || "The request could not be completed.");
    }
    return payload;
  }

  function locationQuery(place) {
    const params = new URLSearchParams();
    for (const key of [
      "latitude", "longitude", "name", "admin1", "admin2", "country",
      "country_code", "timezone",
    ]) {
      if (place[key] != null) params.set(
        key === "latitude" ? "lat" : key === "longitude" ? "lon" : key,
        String(place[key]),
      );
    }
    return params.toString();
  }

  function placeDetail(place) {
    return [place.admin2, place.admin1, place.country]
      .filter((part, index, all) => part && all.indexOf(part) === index)
      .join(" · ");
  }

  function renderPlaceOptions(places) {
    searchResults.replaceChildren();
    for (const place of places) {
      const link = document.createElement("a");
      link.href = `/location?${locationQuery(place)}`;
      link.className = "place-option";
      link.setAttribute("role", "listitem");

      const copy = document.createElement("span");
      copy.className = "place-option-copy";
      const name = document.createElement("strong");
      name.textContent = place.name || "Unnamed place";
      const detail = document.createElement("span");
      detail.textContent = placeDetail(place) || "Administrative details unavailable";
      copy.append(name, detail);

      const meta = document.createElement("span");
      meta.className = "place-option-meta";
      const code = document.createElement("strong");
      code.textContent = place.country_code || "—";
      const population = document.createElement("span");
      population.textContent = place.population
        ? `${formatNumber(place.population)} residents`
        : `${formatNumber(place.latitude, 3)}, ${formatNumber(place.longitude, 3)}`;
      const action = document.createElement("span");
      action.className = "place-option-action";
      action.textContent = "OPEN REPORT ↗";
      meta.append(code, population, action);
      link.append(copy, meta);
      searchResults.append(link);
    }
  }

  async function searchPlaces(query) {
    searchStatus.textContent = "Searching global place records…";
    searchResults.replaceChildren();
    searchButton.disabled = true;
    try {
      const payload = await requestJson(
        `/api/search?q=${encodeURIComponent(query.trim())}`,
      );
      if (payload.places.length === 0) {
        searchStatus.textContent = "No matching places. Try adding a state or country.";
        return;
      }
      renderPlaceOptions(payload.places);
      searchStatus.textContent = `Choose a result (${payload.places.length} found).`;
    } catch (error) {
      searchStatus.textContent = error.message;
    } finally {
      searchButton.disabled = false;
    }
  }

  function mapCoordinates(place) {
    const latitude = Number(place.latitude);
    const longitude = Number(place.longitude);
    return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
  }

  function updateMap(place) {
    const latitude = Number(place.latitude);
    const longitude = Number(place.longitude);
    setText("map-place-name", place.name || "Selected location");
    setText("map-place-coordinates", mapCoordinates(place));
    const mapLink = document.getElementById("map-link");
    mapLink.href = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(latitude)}&mlon=${encodeURIComponent(longitude)}#map=11/${encodeURIComponent(latitude)}/${encodeURIComponent(longitude)}`;

    if (typeof window.L === "undefined") {
      mapElement.replaceChildren();
      const fallback = document.createElement("p");
      fallback.className = "map-fallback";
      fallback.textContent = "Map tiles are unavailable. Coordinates and the OpenStreetMap link are still available below.";
      mapElement.append(fallback);
      return;
    }
    if (!map) {
      map = window.L.map(mapElement, {
        scrollWheelZoom: false,
        zoomControl: true,
      });
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors",
      }).addTo(map);
      mapMarker = window.L.marker([latitude, longitude]).addTo(map);
    } else {
      mapMarker.setLatLng([latitude, longitude]);
    }
    map.setView([latitude, longitude], 10, { animate: true });
    window.setTimeout(() => map.invalidateSize(), 100);
  }

  function setFetchedAt(id, response) {
    const fetchedAt = response.fetched_at
      ? new Date(response.fetched_at).toLocaleString()
      : "Update time unavailable";
    setText(id, `${response.cached ? "Cached" : "Updated"} ${fetchedAt}`);
  }

  function setSectionError(id, message) {
    const element = document.getElementById(id);
    element.textContent = message;
    element.hidden = false;
  }

  function clearSectionError(id) {
    const element = document.getElementById(id);
    element.textContent = "";
    element.hidden = true;
  }

  function compassDirection(degrees) {
    const direction = numberOrNull(degrees);
    if (direction === null) return "—";
    const points = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    return `${points[Math.round(direction / 45) % points.length]} · ${formatNumber(direction)}°`;
  }

  function renderCurrentWeather(response) {
    const payload = response.data;
    const current = payload.current || {};
    const hourly = payload.hourly || {};
    const daily = payload.daily || {};
    const dayIndex = 0;
    const currentTime = current.time || "";
    let hourIndex = Array.isArray(hourly.time)
      ? hourly.time.findIndex((time) => time >= currentTime)
      : -1;
    if (hourIndex < 0) hourIndex = 0;

    const [description, symbol] = weatherInfo(current.weather_code);
    document.getElementById("weather-symbol").textContent = symbol;
    document.getElementById("weather-symbol").setAttribute("aria-label", description);
    setText("board-date", formatLongDay(currentTime.split("T")[0] || daily.time?.[0]));
    setText("current-temperature", formatNumber(current.temperature_2m, 1));
    setText("current-condition", description);
    setText("current-local-time", `${formatDay(currentTime.split("T")[0])} · ${formatTime(currentTime)} local`);
    setText("detail-local-time", `${formatTime(currentTime)} local`);
    setText("feels-like", `${formatNumber(current.apparent_temperature, 1)}°C`);
    setText(
      "today-high-low",
      `${formatNumber(daily.temperature_2m_max?.[dayIndex], 1)}° / ${formatNumber(daily.temperature_2m_min?.[dayIndex], 1)}°`,
    );
    setText("current-humidity", `${formatNumber(current.relative_humidity_2m)}%`);
    setText(
      "current-wind",
      `${formatNumber(current.wind_speed_10m, 1)} km/h ${compassDirection(current.wind_direction_10m)}`,
    );
    setText("current-pressure", `${formatNumber(current.pressure_msl)} hPa`);
    setText("current-clouds", `${formatNumber(current.cloud_cover)}%`);
    setText(
      "current-dew-point",
      `${formatNumber(hourly.dew_point_2m?.[hourIndex], 1)}°C`,
    );
    setText("current-uv", formatNumber(daily.uv_index_max?.[dayIndex], 1));
    setText("sunrise", formatTime(daily.sunrise?.[dayIndex]));
    setText("sunset", formatTime(daily.sunset?.[dayIndex]));
    const visibilityKm = numberOrNull(hourly.visibility?.[hourIndex]);
    setText(
      "current-visibility",
      visibilityKm === null ? "—" : `${formatNumber(visibilityKm / 1000, 1)} km`,
    );
    renderHourlyForecast(hourly, currentTime);
    renderDailyForecast(daily);
    renderDaypartForecast(hourly, daily.time?.[0]);
    setFetchedAt("forecast-updated", response);
  }

  function renderHourlyForecast(hourly, currentTime) {
    const container = document.getElementById("hourly-forecast");
    container.replaceChildren();
    if (!Array.isArray(hourly.time) || hourly.time.length === 0) {
      const empty = document.createElement("p");
      empty.className = "loading-line";
      empty.textContent = "Hourly values are unavailable for this location.";
      container.append(empty);
      return;
    }
    let start = hourly.time.findIndex((time) => time >= currentTime);
    if (start < 0) start = 0;
    const end = Math.min(start + 24, hourly.time.length);
    for (let index = start; index < end; index += 1) {
      const item = document.createElement("article");
      item.className = "hourly-item";
      const time = document.createElement("span");
      time.className = "hourly-time";
      time.textContent = index === start ? "Now" : formatTime(hourly.time[index]);
      const [, icon] = weatherInfo(hourly.weather_code?.[index]);
      const symbol = document.createElement("span");
      symbol.className = "hourly-symbol";
      symbol.textContent = icon;
      symbol.setAttribute("aria-hidden", "true");
      const temperature = document.createElement("strong");
      temperature.className = "hourly-temp";
      temperature.textContent = `${formatNumber(hourly.temperature_2m?.[index], 0)}°`;
      const rain = document.createElement("span");
      rain.className = "hourly-rain";
      rain.textContent = `Rain ${formatNumber(hourly.precipitation_probability?.[index])}%`;
      item.append(time, symbol, temperature, rain);
      container.append(item);
    }
  }

  function renderDailyForecast(daily) {
    const container = document.getElementById("daily-forecast");
    container.replaceChildren();
    if (!Array.isArray(daily.time) || daily.time.length === 0) {
      const empty = document.createElement("p");
      empty.className = "loading-line";
      empty.textContent = "Daily forecast values are unavailable for this location.";
      container.append(empty);
      return;
    }
    renderDaySummary(daily, 0, "today");
    renderDaySummary(daily, 1, "tomorrow");
    daily.time.forEach((date, index) => {
      const item = document.createElement("article");
      item.className = "daily-item";
      const day = document.createElement("span");
      day.className = "daily-day";
      day.textContent = index === 0 ? "Today" : formatDay(date);
      const [, icon] = weatherInfo(daily.weather_code?.[index]);
      const symbol = document.createElement("span");
      symbol.className = "daily-symbol";
      symbol.textContent = icon;
      symbol.setAttribute("aria-hidden", "true");
      const temperature = document.createElement("strong");
      temperature.className = "daily-temp";
      const high = document.createElement("span");
      high.textContent = `${formatNumber(daily.temperature_2m_max?.[index], 0)}°`;
      const low = document.createElement("small");
      low.textContent = `${formatNumber(daily.temperature_2m_min?.[index], 0)}°`;
      temperature.append(high, document.createTextNode(" "), low);
      const rain = document.createElement("span");
      rain.className = "daily-rain";
      rain.textContent = `Rain ${formatNumber(daily.precipitation_probability_max?.[index])}%`;
      const sun = document.createElement("span");
      sun.className = "daily-sun";
      sun.textContent = `${formatTime(daily.sunrise?.[index])} / ${formatTime(daily.sunset?.[index])}`;
      item.append(day, symbol, temperature, rain, sun);
      container.append(item);
    });
  }

  function renderDaySummary(daily, index, prefix) {
    const [description, symbol] = weatherInfo(daily.weather_code?.[index]);
    const icon = document.getElementById(`${prefix}-icon`);
    icon.textContent = symbol;
    icon.setAttribute("aria-label", description);
    setText(
      `${prefix}-temperature`,
      `${formatNumber(daily.temperature_2m_max?.[index], 0)}° / ${formatNumber(daily.temperature_2m_min?.[index], 0)}°`,
    );
    setText(`${prefix}-rain`, `Rain ${formatNumber(daily.precipitation_probability_max?.[index])}%`);
  }

  function renderDaypartForecast(hourly, forecastDate) {
    const container = document.getElementById("daypart-forecast");
    container.replaceChildren();
    if (!Array.isArray(hourly.time) || hourly.time.length === 0) {
      const empty = document.createElement("p");
      empty.className = "loading-line";
      empty.textContent = "Parts of the day are unavailable for this location.";
      container.append(empty);
      return;
    }

    const periods = [
      ["Morning", 9],
      ["Afternoon", 15],
      ["Evening", 20],
    ];
    const sameDay = hourly.time
      .map((time, index) => ({ time, index }))
      .filter(({ time }) => !forecastDate || time.startsWith(forecastDate));

    for (const [label, targetHour] of periods) {
      const candidates = sameDay.length ? sameDay : hourly.time.map((time, index) => ({ time, index }));
      const selected = candidates.reduce((closest, candidate) => {
        const hour = Number(candidate.time.split("T")[1]?.slice(0, 2));
        const closestHour = Number(closest.time.split("T")[1]?.slice(0, 2));
        return Math.abs(hour - targetHour) < Math.abs(closestHour - targetHour)
          ? candidate
          : closest;
      });
      const index = selected.index;
      const [, icon] = weatherInfo(hourly.weather_code?.[index]);
      const item = document.createElement("article");
      item.className = "board-daypart-card";
      const title = document.createElement("span");
      title.className = "board-daypart-name";
      title.textContent = label;
      const symbol = document.createElement("span");
      symbol.className = "board-daypart-icon";
      symbol.textContent = icon;
      symbol.setAttribute("aria-hidden", "true");
      const temperature = document.createElement("strong");
      temperature.textContent = `${formatNumber(hourly.temperature_2m?.[index], 0)}°`;
      const rain = document.createElement("span");
      rain.textContent = `Rain ${formatNumber(hourly.precipitation_probability?.[index])}%`;
      item.append(title, symbol, temperature, rain);
      container.append(item);
    }
  }

  const svgNamespace = "http://www.w3.org/2000/svg";
  function svgElement(name, attributes = {}, text = null) {
    const element = document.createElementNS(svgNamespace, name);
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(key, String(value));
    }
    if (text !== null) element.textContent = text;
    return element;
  }

  function chartValue(value) {
    const number = numberOrNull(value);
    return number === null ? null : number;
  }

  function drawHistoryChart(months) {
    const svg = document.getElementById("history-chart");
    svg.replaceChildren();
    const data = months.filter((month) =>
      chartValue(month.temperature_mean) !== null
      && chartValue(month.precipitation) !== null);
    if (data.length < 2) {
      svg.append(svgElement("text", { x: 390, y: 140, class: "chart-label", "text-anchor": "middle" }, "Historical monthly values unavailable"));
      return;
    }
    const width = 780;
    const height = 275;
    const left = 42;
    const right = 42;
    const top = 17;
    const bottom = 34;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const temps = data.map((item) => item.temperature_mean);
    const minTemp = Math.floor(Math.min(...temps) - 2);
    const maxTemp = Math.ceil(Math.max(...temps) + 2);
    const maxRain = Math.max(1, ...data.map((item) => item.precipitation)) * 1.12;
    const x = (index) => left + (plotWidth * index) / (data.length - 1);
    const yTemp = (value) => top + ((maxTemp - value) / (maxTemp - minTemp)) * plotHeight;
    const yRain = (value) => top + plotHeight - (value / maxRain) * plotHeight;

    for (let line = 0; line <= 4; line += 1) {
      const y = top + (plotHeight * line) / 4;
      const temperature = maxTemp - ((maxTemp - minTemp) * line) / 4;
      const rain = maxRain - (maxRain * line) / 4;
      svg.append(
        svgElement("line", { x1: left, y1: y, x2: width - right, y2: y, class: "chart-gridline" }),
        svgElement("text", { x: left - 7, y: y + 3, class: "chart-label", "text-anchor": "end" }, `${temperature.toFixed(0)}°`),
        svgElement("text", { x: width - right + 7, y: y + 3, class: "chart-label" }, `${rain.toFixed(0)}`),
      );
    }
    const barWidth = Math.min(24, plotWidth / data.length * 0.42);
    data.forEach((item, index) => {
      const barY = yRain(item.precipitation);
      svg.append(svgElement("rect", {
        x: x(index) - barWidth / 2,
        y: barY,
        width: barWidth,
        height: top + plotHeight - barY,
        rx: 3,
        class: "chart-rain-bar",
      }));
      svg.append(svgElement("text", {
        x: x(index),
        y: height - 11,
        class: "chart-label",
        "text-anchor": "middle",
      }, item.label || monthNames[index]));
    });
    const points = data.map((item, index) => `${x(index)},${yTemp(item.temperature_mean)}`).join(" ");
    svg.append(svgElement("polyline", { points, class: "chart-temp-line" }));
    data.forEach((item, index) => {
      const point = svgElement("circle", {
        cx: x(index),
        cy: yTemp(item.temperature_mean),
        r: 3.5,
        class: "chart-temp-point",
      });
      point.append(svgElement("title", {}, `${item.label}: ${formatNumber(item.temperature_mean, 1)}°C mean; ${formatNumber(item.precipitation, 0)} mm rain`));
      svg.append(point);
    });
  }

  function drawProjectionChart(years) {
    const svg = document.getElementById("projection-chart");
    svg.replaceChildren();
    const data = years.filter((item) =>
      chartValue(item.temperature_mean) !== null
      && chartValue(item.temperature_min) !== null
      && chartValue(item.temperature_max) !== null);
    if (data.length < 2) {
      svg.append(svgElement("text", { x: 390, y: 140, class: "chart-label", "text-anchor": "middle" }, "Projection values unavailable"));
      return;
    }
    const width = 780;
    const height = 275;
    const left = 42;
    const right = 15;
    const top = 17;
    const bottom = 34;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const values = data.flatMap((item) => [item.temperature_min, item.temperature_max]);
    const minValue = Math.floor(Math.min(...values) - 1);
    const maxValue = Math.ceil(Math.max(...values) + 1);
    const x = (index) => left + (plotWidth * index) / (data.length - 1);
    const y = (value) => top + ((maxValue - value) / (maxValue - minValue)) * plotHeight;
    for (let line = 0; line <= 4; line += 1) {
      const value = maxValue - ((maxValue - minValue) * line) / 4;
      const position = top + (plotHeight * line) / 4;
      svg.append(
        svgElement("line", { x1: left, y1: position, x2: width - right, y2: position, class: "chart-gridline" }),
        svgElement("text", { x: left - 7, y: position + 3, class: "chart-label", "text-anchor": "end" }, `${value.toFixed(0)}°`),
      );
    }
    const upper = data.map((item, index) => `${x(index)},${y(item.temperature_max)}`);
    const lower = data.slice().reverse().map((item, reversedIndex) => {
      const index = data.length - reversedIndex - 1;
      return `${x(index)},${y(item.temperature_min)}`;
    });
    svg.append(svgElement("polygon", { points: upper.concat(lower).join(" "), class: "projection-band" }));
    svg.append(svgElement("polyline", {
      points: data.map((item, index) => `${x(index)},${y(item.temperature_mean)}`).join(" "),
      class: "projection-line",
    }));
    data.forEach((item, index) => {
      if (index % 3 === 0 || index === data.length - 1) {
        svg.append(svgElement("text", {
          x: x(index),
          y: height - 11,
          class: "chart-label",
          "text-anchor": "middle",
        }, String(item.year)));
      }
      const point = svgElement("circle", {
        cx: x(index),
        cy: y(item.temperature_mean),
        r: 2.8,
        class: "projection-point",
      });
      point.append(svgElement("title", {}, `${item.year}: ${formatNumber(item.temperature_mean, 1)}°C mean; ${formatNumber(item.temperature_min, 1)}–${formatNumber(item.temperature_max, 1)}°C model range`));
      svg.append(point);
    });
  }

  function renderHistory(response) {
    const data = response.data;
    drawHistoryChart(data.months || []);
    setText("history-period", data.period || "—");
    setText(
      "history-annual-temp",
      data.annual_mean_temperature === null
        ? "—"
        : `${formatNumber(data.annual_mean_temperature, 1)}°C`,
    );
    setText(
      "history-annual-rain",
      data.annual_mean_precipitation === null
        ? "—"
        : `${formatNumber(data.annual_mean_precipitation, 0)} mm`,
    );
    setText("history-years", formatNumber(data.years_covered));
    setFetchedAt("history-updated", response);
  }

  function renderProjection(response, historyData) {
    const data = response.data;
    drawProjectionChart(data.years || []);
    setText("projection-model-count", `${data.model_count} MODELS`);
    setText("projection-models", `${data.model_count} models: ${(data.models || []).join(", ")}`);
    const years = data.years || [];
    const temperatures = years.map((year) => chartValue(year.temperature_mean)).filter((value) => value !== null);
    const rainfallMin = years.map((year) => chartValue(year.precipitation_min)).filter((value) => value !== null);
    const rainfallMax = years.map((year) => chartValue(year.precipitation_max)).filter((value) => value !== null);
    const baseline = chartValue(historyData?.annual_mean_temperature);
    if (temperatures.length && baseline !== null) {
      const average = temperatures.reduce((sum, value) => sum + value, 0) / temperatures.length;
      const anomaly = average - baseline;
      setText("warming-anomaly", `${anomaly >= 0 ? "+" : ""}${formatNumber(anomaly, 1)}°C`);
    } else {
      setText("warming-anomaly", "Baseline unavailable");
    }
    if (rainfallMin.length && rainfallMax.length) {
      const meanMin = rainfallMin.reduce((sum, value) => sum + value, 0) / rainfallMin.length;
      const meanMax = rainfallMax.reduce((sum, value) => sum + value, 0) / rainfallMax.length;
      setText("projection-rain", `Annual rain model range: ${formatNumber(meanMin, 0)}–${formatNumber(meanMax, 0)} mm`);
    } else {
      setText("projection-rain", "Annual rain model range unavailable");
    }
    setFetchedAt("projection-updated", response);
  }

  function renderAirQuality(response) {
    const current = response.data.current || {};
    const units = response.data.current_units || {};
    setText("us-aqi", formatNumber(current.us_aqi));
    setText("aqi-label", current.us_aqi == null ? "Index unavailable" : "Provider AQI estimate");
    setText("eu-aqi", formatNumber(current.european_aqi));
    setText("pm25", `${formatNumber(current.pm2_5, 1)} ${units.pm2_5 || "µg/m³"}`);
    setText("pm10", `${formatNumber(current.pm10, 1)} ${units.pm10 || "µg/m³"}`);
    setText("ozone", `${formatNumber(current.ozone, 1)} ${units.ozone || "µg/m³"}`);
    setText("no2", `${formatNumber(current.nitrogen_dioxide, 1)} ${units.nitrogen_dioxide || "µg/m³"}`);
    setText("so2", `${formatNumber(current.sulphur_dioxide, 1)} ${units.sulphur_dioxide || "µg/m³"}`);
    setFetchedAt("air-updated", response);
  }

  async function loadSection(path, render, errorId, requestNumber) {
    clearSectionError(errorId);
    try {
      const response = await requestJson(path);
      if (requestNumber !== activeRequest) return null;
      render(response);
      return response;
    } catch (error) {
      if (requestNumber === activeRequest) setSectionError(errorId, error.message);
      return null;
    }
  }

  async function loadLocation(place) {
    const requestNumber = ++activeRequest;
    if (searchResults) searchResults.replaceChildren();
    if (searchStatus) searchStatus.textContent = "";
    if (emptyState) emptyState.hidden = true;
    dashboard.hidden = false;
    dashboard.setAttribute("aria-busy", "true");

    setText("selected-place-name", place.name || "Selected place");
    setText("board-place-name", place.name || "Selected location");
    setText("selected-place-detail", placeDetail(place) || "Place details not provided");
    setText("selected-country-code", place.country_code || "GLOBAL");
    setText("selected-coordinates", mapCoordinates(place));
    setText("selected-timezone", place.timezone || "Timezone unavailable");
    updateMap(place);

    for (const id of ["forecast-error", "history-error", "projection-error", "air-error"]) {
      clearSectionError(id);
    }
    document.getElementById("hourly-forecast").innerHTML = '<p class="loading-line">Loading hourly forecast…</p>';
    document.getElementById("daily-forecast").innerHTML = '<p class="loading-line">Loading seven-day forecast…</p>';
    document.getElementById("daypart-forecast").innerHTML = '<p class="loading-line">Loading time-of-day outlook…</p>';
    setText("current-condition", "Loading conditions…");
    setText("history-updated", "Loading historical climate…");
    setText("projection-updated", "Loading climate models…");
    setText("air-updated", "Loading air quality…");
    const query = locationQuery(place);
    let historyData = null;
    let projectionResponse = null;
    const historyPromise = loadSection(
      `/api/climate/history?${query}`,
      (response) => {
        renderHistory(response);
        historyData = response.data;
      },
      "history-error",
      requestNumber,
    );
    const forecastPromise = loadSection(
      `/api/forecast?${query}`,
      renderCurrentWeather,
      "forecast-error",
      requestNumber,
    );
    const projectionPromise = loadSection(
      `/api/climate/projection?${query}`,
      (response) => {
        projectionResponse = response;
      },
      "projection-error",
      requestNumber,
    );
    const airPromise = loadSection(
      `/api/air-quality?${query}`,
      renderAirQuality,
      "air-error",
      requestNumber,
    );
    await Promise.all([historyPromise, forecastPromise, projectionPromise, airPromise]);
    if (requestNumber === activeRequest) {
      if (projectionResponse) renderProjection(projectionResponse, historyData);
      dashboard.setAttribute("aria-busy", "false");
    }
  }

  if (searchForm) {
    searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const query = searchInput.value.trim();
      if (query.length < 2) {
        searchStatus.textContent = "Enter at least two characters to search.";
        searchInput.focus();
        return;
      }
      searchPlaces(query);
    });
  }

  const maduraiButton = document.getElementById("try-madurai");
  if (maduraiButton) {
    maduraiButton.addEventListener("click", () => {
      searchInput.value = "Madurai, Tamil Nadu, India";
      searchPlaces(searchInput.value);
    });
  }

  const initialPlaceData = document.getElementById("initial-place-data");
  if (initialPlaceData) {
    try {
      loadLocation(JSON.parse(initialPlaceData.textContent));
    } catch (error) {
      const status = document.getElementById("initial-place-error");
      if (status) status.textContent = "This location could not be loaded. Return to search and choose a place.";
      console.error("Could not load the selected location.", error);
    }
  }

  if (searchForm && searchInput && searchStatus) {
    for (const link of document.querySelectorAll("[data-requires-place]")) {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        searchStatus.textContent =
          `Search for a place and select a result to open ${link.dataset.requiresPlace}.`;
        searchForm.scrollIntoView({ behavior: "smooth", block: "center" });
        searchInput.focus({ preventScroll: true });
      });
    }
  }
})();
