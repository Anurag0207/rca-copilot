#!/usr/bin/env python3
"""
Seed one realistic, fully synthetic production incident across Elasticsearch and MongoDB
(and optionally Hive).

Scenario (T = incident start, all times UTC, deterministic given --seed):
  T-60 .. T     normal traffic across four endpoints, benign noise (slow queries, 404s, cache
                misses), healthy DB pool (6-10 active connections)
  T-52 / T-47   unrelated deploys of payment-gateway-adapter and inventory-api       [MongoDB]
  T-35          checkout-api feature flag new_cart_ui enabled for 10% of users       [MongoDB]
  T-18          checkout-api log sampling reduced 1.0 -> 0.5 (an unrelated config)   [MongoDB]
  T+1           checkout-api v2.4.1 deployed; the release sets DB pool size 20 -> 5   [MongoDB]
  T+2           db_pool_active drops to the new ceiling of 5                         [metrics]
  T+3           HikariPool "Pool stats ... waiting=N" warnings, pool wait explodes     [ES, metrics]
  T+4           "Connection is not available ... timed out" errors, p99 climbs        [ES, metrics]
  T+5           CannotGetJdbcConnectionException and DB retry warnings                [ES]
  T+6           HTTP 500/503 on checkout and payment authorisation, throughput falls  [ES, metrics]
  throughout    heap and CPU stay flat: healthy controls that should NOT be blamed    [metrics]

The root cause the RCA should surface is the deploy shrinking the pool. Two earlier changes sit in
the window as plausible distractors.

All names, hosts, commits and IDs are made up. Connection settings come from the same env vars as
the backend (ES_URL, ES_USERNAME, ES_PASSWORD, ES_API_KEY, MONGODB_URI, HIVE_HOST, HIVE_PORT, ...).
Re-running replaces the demo data. Metrics go to MongoDB (rca_demo.service_metrics); Hive is
optional and skipped with --skip-hive.

Requires: elasticsearch==8.13.2, pymongo, and optionally pyhive.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import sys
from datetime import datetime, timedelta, timezone

SERVICE = "checkout-api"
ES_INDEX = "app-logs-demo"
MONGO_DB = "rca_demo"
MONGO_COLLECTION = "deploy_events"
METRICS_COLLECTION = "service_metrics"
HIVE_DB = "rca_demo"
HIVE_TABLE = "service_metrics"

BASELINE_MINUTES = 60
INCIDENT_MINUTES = 20

PODS = ["checkout-api-7d9f8c6b5-x2kq9", "checkout-api-7d9f8c6b5-m8tp4", "checkout-api-7d9f8c6b5-zq6vd"]
ACCESS_LOGGER = "com.example.checkout.web.AccessLog"
HIKARI_LOGGER = "com.zaxxer.hikari.pool.HikariPool"
REPO_LOGGER = "com.example.checkout.repo.OrderRepository"
# (method, path template, weight, healthy latency range in ms)
ENDPOINTS = [
    ("POST", "/api/v1/checkout", 0.30, (60, 140)),
    ("GET", "/api/v1/cart", 0.35, (6, 25)),
    ("POST", "/api/v1/payments/authorize", 0.20, (150, 320)),
    ("GET", "/api/v1/orders/{id}", 0.15, (5, 18)),
]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--anchor", help="Incident start (ISO 8601 UTC). Default: now minus 30 minutes.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--skip-es", action="store_true")
    parser.add_argument("--skip-mongo", action="store_true")
    parser.add_argument("--skip-hive", action="store_true")
    return parser.parse_args()


def resolve_anchor(raw: str | None) -> datetime:
    if raw:
        return datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(timezone.utc).replace(second=0, microsecond=0)
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    return now - timedelta(minutes=INCIDENT_MINUTES + 10)


# ── data generation ─────────────────────────────────────────────────────────


def _hex(rng: random.Random, length: int) -> str:
    return "".join(rng.choice("0123456789abcdef") for _ in range(length))


def _order_id(rng: random.Random) -> str:
    return f"ord_{_hex(rng, 6)}"


def build_logs(t0: datetime, rng: random.Random) -> list[dict]:
    docs: list[dict] = []

    def log(ts: datetime, level: str, message: str, logger: str = ACCESS_LOGGER, **extra) -> None:
        docs.append({
            "@timestamp": ts.isoformat(), "service": SERVICE, "level": level, "message": message,
            "logger": logger, "host": rng.choice(PODS), "trace_id": _hex(rng, 16), **extra,
        })

    def request_path(path: str) -> str:
        return path.replace("{id}", _order_id(rng))

    for minute in range(-BASELINE_MINUTES, INCIDENT_MINUTES + 1):
        base = t0 + timedelta(minutes=minute)
        at = lambda: base + timedelta(seconds=rng.randint(0, 59), milliseconds=rng.randint(0, 999))  # noqa: E731

        # Successful traffic; throughput collapses once checkout requests start timing out.
        volume = rng.randint(28, 40)
        if minute >= 6:
            volume = int(volume * 0.4)
        for _ in range(volume):
            method, path, _, (low, high) = rng.choices(ENDPOINTS, weights=[e[2] for e in ENDPOINTS])[0]
            latency = rng.randint(low, high)
            log(at(), "info", f"{method} {request_path(path)} 200 in {latency}ms", http_status=200, endpoint=path, latency_ms=latency)

        # Benign noise that exists before the incident too (keeps the baseline realistic).
        if minute % 7 == 0:
            log(base + timedelta(seconds=20), "warn", f"Slow query detected: SELECT * FROM orders WHERE customer_id = ? took {rng.randint(380, 640)}ms", logger=REPO_LOGGER)
        if minute % 4 == 0:
            log(base + timedelta(seconds=41), "warn", f"GET {request_path('/api/v1/orders/{id}')} 404 in {rng.randint(4, 9)}ms", http_status=404, endpoint="/api/v1/orders/{id}")
        if minute % 15 == 0:
            log(base + timedelta(seconds=30), "error", f"cache miss for session {rng.randint(1000, 9999)}", http_status=200)

        if minute >= 3:
            for _ in range(rng.randint(3, 6)):
                waiting = rng.randint(12, 61)
                log(at(), "warn", f"HikariPool-1 - Pool stats (total=5, active=5, idle=0, waiting={waiting})", logger=HIKARI_LOGGER)
        if minute >= 4:
            for _ in range(rng.randint(14, 24)):
                log(at(), "error", f"HikariPool-1 - Connection is not available, request timed out after {rng.randint(29000, 30500)}ms",
                    logger=HIKARI_LOGGER, exception="java.sql.SQLTransientConnectionException")
        if minute >= 5:
            for _ in range(rng.randint(4, 8)):
                log(at(), "error", "Failed to persist order: CannotGetJdbcConnectionException: Failed to obtain JDBC Connection",
                    logger="com.example.checkout.service.OrderService", exception="org.springframework.jdbc.CannotGetJdbcConnectionException")
            for _ in range(rng.randint(5, 9)):
                log(at(), "warn", f"Retrying DB operation (attempt {rng.randint(1, 3)}/3) after SQLTransientConnectionException", logger=REPO_LOGGER)
        if minute >= 6:
            for _ in range(rng.randint(10, 18)):
                status = rng.choice([500, 503, 503])
                latency = rng.randint(30000, 31000)
                log(at(), "error", f"POST /api/v1/checkout {status} in {latency}ms", http_status=status, endpoint="/api/v1/checkout", latency_ms=latency)
            for _ in range(rng.randint(3, 6)):
                latency = rng.randint(30000, 31000)
                log(at(), "error", f"POST /api/v1/payments/authorize 503 in {latency}ms", http_status=503, endpoint="/api/v1/payments/authorize", latency_ms=latency)
    return docs


def build_deploys(t0: datetime) -> list[dict]:
    return [
        {"timestamp": t0 - timedelta(minutes=52), "service": "payment-gateway-adapter", "kind": "deploy", "version": "v3.1.0",
         "author": "release-bot", "environment": "prod", "message": "payment-gateway-adapter v3.1.0 rolled out (unrelated)"},
        {"timestamp": t0 - timedelta(minutes=47), "service": "inventory-api", "kind": "deploy", "version": "v1.9.3",
         "author": "release-bot", "environment": "prod", "message": "inventory-api v1.9.3 rolled out (unrelated)"},
        {"timestamp": t0 - timedelta(minutes=35), "service": SERVICE, "kind": "config_change", "version": "rev-117",
         "author": "ops-oncall", "environment": "prod", "message": "checkout-api feature flag new_cart_ui enabled for 10% of users"},
        {"timestamp": t0 - timedelta(minutes=18), "service": SERVICE, "kind": "config_change", "version": "rev-118",
         "author": "ops-oncall", "environment": "prod", "message": "checkout-api log sampling rate changed 1.0 -> 0.5"},
        {"timestamp": t0 + timedelta(minutes=1), "service": SERVICE, "kind": "deploy", "version": "v2.4.1",
         "author": "release-bot", "environment": "prod", "commit": "a3f9c21", "pull_request": "#2187",
         "message": "checkout-api v2.4.1 rolled out (commit a3f9c21, PR #2187); changes: spring.datasource.hikari.maximum-pool-size 20 -> 5"},
    ]


def build_metrics(t0: datetime, rng: random.Random) -> list[dict]:
    rows: list[dict] = []
    for minute in range(-BASELINE_MINUTES, INCIDENT_MINUTES + 1):
        ts = t0 + timedelta(minutes=minute)
        degraded = minute >= 4
        saturated = minute >= 6
        values = {
            "http_requests_per_min": rng.randint(130, 170) if saturated else rng.randint(300, 345),
            "http_error_rate_pct": round({4: 6.0, 5: 14.0}.get(minute, rng.uniform(33, 38) if saturated else rng.uniform(0.05, 0.2)), 2),
            "http_p99_ms": rng.randint(29000, 31000) if minute >= 5 else 9000 if minute == 4 else 800 if minute == 3 else rng.randint(105, 145),
            "db_pool_active": 5 if minute >= 2 else rng.randint(6, 10),
            "db_pool_wait_ms": rng.randint(24000, 30000) if degraded else 4000 if minute == 3 else rng.randint(2, 9),
            # Healthy controls: flat through the incident, so they should not be blamed.
            "jvm_heap_used_pct": round(rng.uniform(55, 62), 1),
            "cpu_usage_pct": round(rng.uniform(30, 41), 1),
        }
        for metric, value in values.items():
            rows.append({"ts": ts, "service": SERVICE, "metric": metric, "value": float(value), "message": f"{metric}={value}", "level": ""})
    return rows


# ── loaders ─────────────────────────────────────────────────────────────────


def seed_elasticsearch(docs: list[dict]) -> None:
    from elasticsearch import Elasticsearch, helpers

    kwargs: dict = {"hosts": [os.environ.get("ES_URL", "http://localhost:9200")]}
    if os.environ.get("ES_API_KEY"):
        kwargs["api_key"] = os.environ["ES_API_KEY"]
    elif os.environ.get("ES_USERNAME"):
        kwargs["basic_auth"] = (os.environ["ES_USERNAME"], os.environ.get("ES_PASSWORD", ""))
    client = Elasticsearch(**kwargs)

    client.indices.delete(index=ES_INDEX, ignore_unavailable=True)
    client.indices.create(
        index=ES_INDEX,
        mappings={"properties": {
            "@timestamp": {"type": "date"},
            "service": {"type": "keyword"},
            "level": {"type": "keyword"},
            "message": {"type": "text"},
            "http_status": {"type": "integer"},
            "latency_ms": {"type": "integer"},
            "logger": {"type": "keyword"},
            "host": {"type": "keyword"},
            "trace_id": {"type": "keyword"},
            "endpoint": {"type": "keyword"},
            "exception": {"type": "keyword"},
        }},
    )
    helpers.bulk(client, ({"_index": ES_INDEX, "_source": d} for d in docs), refresh="wait_for")
    print(f"[elasticsearch] indexed {len(docs)} log documents into '{ES_INDEX}'")


def seed_mongo(deploys: list[dict], metrics: list[dict]) -> None:
    from pymongo import ASCENDING, MongoClient

    client = MongoClient(os.environ.get("MONGODB_URI", "mongodb://localhost:27017"), serverSelectionTimeoutMS=5000)
    database = client[MONGO_DB]

    collection = database[MONGO_COLLECTION]
    collection.delete_many({})
    collection.insert_many(deploys)
    collection.create_index([("timestamp", ASCENDING), ("service", ASCENDING)])
    print(f"[mongodb] inserted {len(deploys)} change events into {MONGO_DB}.{MONGO_COLLECTION}")

    collection = database[METRICS_COLLECTION]
    collection.delete_many({})
    collection.insert_many([
        {"timestamp": r["ts"], "service": r["service"], "metric": r["metric"], "value": r["value"], "message": r["message"]} for r in metrics
    ])
    collection.create_index([("timestamp", ASCENDING), ("service", ASCENDING)])
    print(f"[mongodb] inserted {len(metrics)} metric rows into {MONGO_DB}.{METRICS_COLLECTION}")


def seed_hive(rows: list[dict]) -> None:
    from pyhive import hive

    auth = {"PLAIN": "NONE"}.get(os.environ.get("HIVE_AUTH_MECHANISM", "PLAIN"), os.environ.get("HIVE_AUTH_MECHANISM"))
    connection = hive.Connection(
        host=os.environ.get("HIVE_HOST", "localhost"),
        port=int(os.environ.get("HIVE_PORT", "10000")),
        username=os.environ.get("HIVE_USERNAME") or None,
        password=os.environ.get("HIVE_PASSWORD") or None,
        auth=auth,
    )
    cursor = connection.cursor()
    cursor.execute(f"CREATE DATABASE IF NOT EXISTS {HIVE_DB}")
    cursor.execute(f"DROP TABLE IF EXISTS {HIVE_DB}.{HIVE_TABLE}")
    cursor.execute(
        f"CREATE TABLE {HIVE_DB}.{HIVE_TABLE} "
        "(ts TIMESTAMP, service STRING, metric STRING, value DOUBLE, message STRING, level STRING)"
    )
    values = ", ".join(
        f"(TIMESTAMP '{r['ts'].strftime('%Y-%m-%d %H:%M:%S')}', '{r['service']}', '{r['metric']}', "
        f"{r['value']}, '{r['message']}', '{r['level']}')"
        for r in rows
    )
    cursor.execute(f"INSERT INTO {HIVE_DB}.{HIVE_TABLE} VALUES {values}")
    connection.close()
    print(f"[hive] inserted {len(rows)} metric rows into {HIVE_DB}.{HIVE_TABLE}")


def main() -> int:
    args = parse_args()
    t0 = resolve_anchor(args.anchor)
    rng = random.Random(args.seed)
    failures = 0

    logs = build_logs(t0, rng)
    deploys = build_deploys(t0)
    metrics = build_metrics(t0, rng)
    steps = [
        ("elasticsearch", args.skip_es, lambda: seed_elasticsearch(logs)),
        ("mongodb", args.skip_mongo, lambda: seed_mongo(deploys, metrics)),
        ("hive", args.skip_hive, lambda: seed_hive(metrics)),
    ]
    for name, skipped, run in steps:
        if skipped:
            print(f"[{name}] skipped by flag")
            continue
        try:
            run()
        except Exception as exc:  # one unreachable store must not block seeding the others
            failures += 1
            print(f"[{name}] FAILED: {type(exc).__name__}: {exc}", file=sys.stderr)

    incident = {
        "service": SERVICE,
        "start": t0.isoformat(),
        "end": (t0 + timedelta(minutes=INCIDENT_MINUTES)).isoformat(),
        "symptom": "Customers see failed checkouts: POST /api/v1/checkout is returning HTTP 500/503 with p99 latency above 30s",
    }
    print("\nIncident to analyse (paste into the RCA page, or POST to /rca/analyze):")
    print(json.dumps(incident, indent=2))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
