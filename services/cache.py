import json
import os
import sqlite3
import time
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path


def _database_path():
    return Path(os.environ.get(
        "CLIMATRIX_CACHE_DB",
        Path(__file__).resolve().parent.parent / "climatrix-cache.sqlite3",
    ))


def _connect():
    path = _database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=10)
    connection.execute(
        "CREATE TABLE IF NOT EXISTS api_cache "
        "(cache_key TEXT PRIMARY KEY, expires_at REAL NOT NULL, "
        "fetched_at REAL NOT NULL, payload TEXT NOT NULL)"
    )
    return connection


def fetch_json(cache_key, ttl_seconds, loader):
    now = time.time()
    with closing(_connect()) as connection:
        with connection:
            row = connection.execute(
                "SELECT expires_at, fetched_at, payload FROM api_cache "
                "WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
            if row and row[0] > now:
                try:
                    payload = json.loads(row[2])
                except json.JSONDecodeError:
                    connection.execute(
                        "DELETE FROM api_cache WHERE cache_key = ?", (cache_key,)
                    )
                else:
                    fetched_at = datetime.fromtimestamp(
                        row[1], timezone.utc
                    ).isoformat()
                    return payload, True, fetched_at
            elif row:
                connection.execute(
                    "DELETE FROM api_cache WHERE cache_key = ?", (cache_key,)
                )

    payload = loader()
    fetched_at_epoch = time.time()
    encoded_payload = json.dumps(payload, allow_nan=False, separators=(",", ":"))
    with closing(_connect()) as connection:
        with connection:
            connection.execute(
                "INSERT OR REPLACE INTO api_cache "
                "(cache_key, expires_at, fetched_at, payload) VALUES (?, ?, ?, ?)",
                (cache_key, fetched_at_epoch + ttl_seconds, fetched_at_epoch,
                 encoded_payload),
            )
    fetched_at = datetime.fromtimestamp(
        fetched_at_epoch, timezone.utc
    ).isoformat()
    return payload, False, fetched_at
