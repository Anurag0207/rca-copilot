"""Saved analyses: API behaviour with an in-memory store, plus the real SQL store against Postgres.

The Postgres test runs only when RCA_TEST_DATABASE_URL is set (for example the docker-compose database):
    RCA_TEST_DATABASE_URL=postgresql+asyncpg://postgres:<password>@localhost:5432/nl_insight pytest tests/test_rca_analyses.py
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.rca.models import Hypothesis, Incident, RCAResult
from app.rca.store import ANALYSIS_SCHEMA_VERSION, AnalysisSummary, IncompatibleAnalysisError, SavedRef, parse_analysis_id
from tests.rca_helpers import make_incident


def make_result(service: str = "checkout-api", title: str = "Pool size reduction") -> RCAResult:
    incident: Incident = make_incident()
    incident.service = service
    return RCAResult(
        incident=incident,
        hypotheses=[Hypothesis(rank=1, title=title, description="d", confidence=0.8, supporting_evidence_ids=["deploys#0"])],
        timings_ms={"collect": 1, "correlate": 1, "rank": 1},
    )


class InMemoryStore:
    """Same contract as SqlAnalysisStore, for route tests."""

    def __init__(self) -> None:
        self.rows: dict[str, tuple[str, datetime, RCAResult]] = {}
        self.fail_save = False
        self.incompatible: set[str] = set()

    async def save(self, user_id, result):
        if self.fail_save:
            raise RuntimeError("database unavailable")
        analysis_id, now = str(uuid.uuid4()), datetime.now(timezone.utc)
        self.rows[analysis_id] = (str(user_id), now, result.model_copy(deep=True))
        return SavedRef(id=analysis_id, completed_at=now)

    async def list(self, user_id, limit):
        mine = sorted((r for r in self.rows.items() if r[1][0] == str(user_id)), key=lambda r: r[1][1], reverse=True)[:limit]
        return [
            AnalysisSummary(id=i, completed_at=at, service=res.incident.service, start=res.incident.start, end=res.incident.end, symptom=res.incident.symptom,
                            hypothesis_count=len(res.hypotheses), evidence_count=sum(e.record_count for e in res.evidence), top_hypothesis=res.hypotheses[0].title if res.hypotheses else None,
                            top_confidence=res.hypotheses[0].confidence if res.hypotheses else None)
            for i, (_, at, res) in mine
        ]

    async def get(self, user_id, analysis_id):
        row = self.rows.get(analysis_id)
        if row is None or row[0] != str(user_id):
            return None
        if analysis_id in self.incompatible:
            raise IncompatibleAnalysisError("saved with result schema v0")
        result = row[2].model_copy(deep=True)
        result.analysis_id, result.completed_at = analysis_id, row[1]
        return result

    async def delete(self, user_id, analysis_id):
        row = self.rows.get(analysis_id)
        if row is None or row[0] != str(user_id):
            return False
        del self.rows[analysis_id]
        return True

    async def clear(self, user_id):
        mine = [i for i, r in self.rows.items() if r[0] == str(user_id)]
        for i in mine:
            del self.rows[i]
        return len(mine)


def api(store: InMemoryStore, user_id: str = "u1", result: RCAResult | None = None) -> TestClient:
    os.environ.setdefault("SECRET_KEY", "test")
    os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://u:p@localhost/db")
    os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")
    from unittest.mock import AsyncMock

    from app.api.deps import get_analysis_store, get_current_user, get_rca_engine
    from app.main import create_app

    app = create_app()
    engine = SimpleNamespace(analyze=AsyncMock(return_value=result or make_result()))
    app.dependency_overrides[get_rca_engine] = lambda: engine
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=user_id)
    app.dependency_overrides[get_analysis_store] = lambda: store
    return TestClient(app)


BODY = {"service": "checkout-api", "start": "2026-03-12T14:32:00Z", "end": "2026-03-12T14:52:00Z", "symptom": "errors"}


def test_analyze_saves_and_returns_id_and_completion_time():
    store = InMemoryStore()
    data = api(store).post("/rca/analyze", json=BODY).json()
    assert data["analysis_id"] in store.rows
    assert data["completed_at"]
    assert data["hypotheses"][0]["title"] == "Pool size reduction"


def test_saved_analysis_round_trips_with_its_original_completion_time():
    store = InMemoryStore()
    client = api(store)
    fresh = client.post("/rca/analyze", json=BODY).json()
    saved = client.get(f"/rca/analyses/{fresh['analysis_id']}").json()
    assert saved["analysis_id"] == fresh["analysis_id"]
    assert saved["completed_at"] == fresh["completed_at"]
    assert saved["hypotheses"] == fresh["hypotheses"]


def test_a_storage_failure_never_loses_a_finished_analysis():
    store = InMemoryStore()
    store.fail_save = True
    response = api(store).post("/rca/analyze", json=BODY)
    assert response.status_code == 200
    assert response.json()["analysis_id"] is None
    assert response.json()["completed_at"]


def test_list_is_newest_first_limited_and_summarised():
    store, client = InMemoryStore(), None
    client = api(store)
    for title in ("first", "second", "third"):
        api_result = make_result(title=title)
        c = api(store, result=api_result)
        c.post("/rca/analyze", json=BODY)
    summaries = client.get("/rca/analyses?limit=2").json()
    assert [s["top_hypothesis"] for s in summaries] == ["third", "second"]
    assert summaries[0]["hypothesis_count"] == 1 and summaries[0]["top_confidence"] == 0.8


def test_users_cannot_read_or_delete_each_others_analyses():
    store = InMemoryStore()
    analysis_id = api(store, "alice").post("/rca/analyze", json=BODY).json()["analysis_id"]
    bob = api(store, "bob")
    assert bob.get(f"/rca/analyses/{analysis_id}").status_code == 404
    assert bob.delete(f"/rca/analyses/{analysis_id}").status_code == 404
    assert bob.get("/rca/analyses").json() == []
    assert analysis_id in store.rows


def test_delete_one_and_clear_all():
    store = InMemoryStore()
    client = api(store)
    ids = [client.post("/rca/analyze", json=BODY).json()["analysis_id"] for _ in range(3)]
    assert client.delete(f"/rca/analyses/{ids[0]}").status_code == 204
    assert client.get(f"/rca/analyses/{ids[0]}").status_code == 404
    assert client.delete("/rca/analyses").json() == {"deleted": 2}
    assert client.get("/rca/analyses").json() == []


def test_unknown_malformed_and_incompatible_ids():
    store = InMemoryStore()
    client = api(store)
    assert client.get(f"/rca/analyses/{uuid.uuid4()}").status_code == 404
    analysis_id = client.post("/rca/analyze", json=BODY).json()["analysis_id"]
    store.incompatible.add(analysis_id)
    gone = client.get(f"/rca/analyses/{analysis_id}")
    assert gone.status_code == 410 and "can no longer be opened" in gone.json()["detail"]


def test_saving_can_be_disabled(monkeypatch):
    from app.config import get_settings

    monkeypatch.setenv("RCA_PERSIST_ANALYSES", "false")
    get_settings.cache_clear()
    try:
        store = InMemoryStore()
        data = api(store).post("/rca/analyze", json=BODY).json()
        assert data["analysis_id"] is None and store.rows == {}
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


def test_analysis_endpoints_require_auth():
    os.environ.setdefault("SECRET_KEY", "test")
    os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://u:p@localhost/db")
    os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")
    from app.main import create_app

    client = TestClient(create_app())
    assert client.get("/rca/analyses").status_code == 401
    assert client.get(f"/rca/analyses/{uuid.uuid4()}").status_code == 401


def test_parse_analysis_id():
    assert parse_analysis_id(str(uuid.uuid4())) is not None
    assert parse_analysis_id("not-a-uuid") is None


# ── real SQL store (opt in) ──────────────────────────────────────────────────

DATABASE_URL = os.environ.get("RCA_TEST_DATABASE_URL")


@pytest.mark.skipif(not DATABASE_URL, reason="set RCA_TEST_DATABASE_URL to run against Postgres")
@pytest.mark.asyncio
async def test_sql_store_saves_lists_isolates_prunes_and_deletes():
    from sqlalchemy import select, text
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from app.models.db import RcaAnalysis, User
    from app.rca.store import SqlAnalysisStore

    engine = create_async_engine(DATABASE_URL)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    owner, other = uuid.uuid4(), uuid.uuid4()
    try:
        async with engine.begin() as conn:
            await conn.run_sync(lambda c: RcaAnalysis.__table__.create(c, checkfirst=True))
            await conn.run_sync(lambda c: User.__table__.create(c, checkfirst=True))
            for uid in (owner, other):
                await conn.execute(text("INSERT INTO users (id, username, email, hashed_password, is_active, roles) VALUES (:i, :u, :e, 'x', true, '{}')"),
                                   {"i": uid, "u": f"t-{uid}", "e": f"{uid}@example.test"})

        async with factory() as session:
            store = SqlAnalysisStore(session, retention_days=30, max_per_user=3)
            refs = [await store.save(owner, make_result(title=f"h{i}")) for i in range(5)]
            await store.save(other, make_result(title="other"))

            summaries = await store.list(owner, 10)
            assert [s.top_hypothesis for s in summaries] == ["h4", "h3", "h2"]  # capped at 3, newest first
            assert summaries[0].hypothesis_count == 1 and summaries[0].top_confidence == pytest.approx(0.8)
            assert summaries[0].evidence_count == 0  # this test result carries no evidence summaries

            fetched = await store.get(owner, refs[4].id)
            assert fetched is not None and fetched.analysis_id == refs[4].id and fetched.completed_at == refs[4].completed_at
            assert fetched.hypotheses[0].title == "h4"
            assert await store.get(other, refs[4].id) is None          # isolation
            assert await store.get(owner, refs[0].id) is None          # pruned by the cap
            assert await store.get(owner, "not-a-uuid") is None

            row = (await session.execute(select(RcaAnalysis).where(RcaAnalysis.id == uuid.UUID(refs[4].id)))).scalar_one()
            row.completed_at = datetime.now(timezone.utc) - timedelta(days=45)
            await session.commit()
            await store.save(owner, make_result(title="fresh"))          # retention prunes the 45-day-old row
            assert await store.get(owner, refs[4].id) is None

            row = (await session.execute(select(RcaAnalysis).where(RcaAnalysis.user_id == owner).limit(1))).scalar_one()
            row.schema_version = ANALYSIS_SCHEMA_VERSION + 1
            await session.commit()
            with pytest.raises(IncompatibleAnalysisError):
                await store.get(owner, str(row.id))

            assert await store.delete(owner, str(row.id)) is True
            assert await store.delete(owner, str(row.id)) is False
            assert await store.clear(owner) >= 1
            assert await store.list(owner, 10) == []
            assert len(await store.list(other, 10)) == 1               # other user untouched
    finally:
        async with engine.begin() as conn:
            await conn.execute(text("DELETE FROM users WHERE id IN (:a, :b)"), {"a": owner, "b": other})
        await engine.dispose()
