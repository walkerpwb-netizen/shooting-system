"""Read the latest independent public availability observation without running it."""
from datetime import datetime, timezone
import json
import threading
import time
from urllib.request import Request, urlopen

API = "https://api.github.com/repos/walkerpwb-netizen/shooting-system/actions"
CACHE_SECONDS = 300
STALE_SECONDS = 1800
_cache = None
_cached_at = 0.0
_lock = threading.Lock()


def github_json(url):
    request = Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": "shooting-system-monitor"})
    with urlopen(request, timeout=3) as response:
        return json.load(response)


def latest_observation(now=None):
    current = now or datetime.now(timezone.utc)
    try:
        data = github_json(f"{API}/workflows/availability.yml/runs?branch=main&per_page=1")
        runs = data.get("workflow_runs", [])
        if not runs:
            raise ValueError("No observations")
        run = runs[0]
        created = datetime.fromisoformat(run["created_at"].replace("Z", "+00:00"))
        age = max(0, int((current - created).total_seconds()))
        phase = "unknown"
        if run.get("status") == "completed" and run.get("conclusion") == "success":
            jobs = github_json(f"{API}/runs/{int(run['id'])}/jobs?per_page=100").get("jobs", [])
            result = next((j for j in jobs if j.get("name", "").startswith("Observation: ") and j.get("conclusion") == "success"), None)
            if result:
                value = result["name"].removeprefix("Observation: ").split(" ", 1)[0]
                if value in {"healthy", "maintenance", "outage", "transition"}:
                    phase = value
        return {"phase": phase, "observed_at": created.isoformat(), "age_seconds": age,
                "stale": age > STALE_SECONDS, "run_url": f"https://github.com/walkerpwb-netizen/shooting-system/actions/runs/{int(run['id'])}"}
    except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError):
        return {"phase": "unknown", "observed_at": "", "age_seconds": None, "stale": True, "run_url": ""}


def cached_observation():
    global _cache, _cached_at
    with _lock:
        if _cache is None or time.monotonic() - _cached_at >= CACHE_SECONDS:
            _cache = latest_observation()
            _cached_at = time.monotonic()
        result = dict(_cache)
        if result["observed_at"]:
            observed = datetime.fromisoformat(result["observed_at"])
            result["age_seconds"] = max(0, int((datetime.now(timezone.utc) - observed).total_seconds()))
            result["stale"] = result["age_seconds"] > STALE_SECONDS
        return result
