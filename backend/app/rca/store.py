"""Saved RCA analyses: a small, user-scoped store with retention.

The result of an analysis is a snapshot of what was cited, not of everything collected. Rows belong
to one user, expire after ``retention_days`` and are capped at ``max_per_user`` (newest kept).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol

from pydantic import BaseModel, ValidationError
from sqlalchemy import Float, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.db import RcaAnalysis
from app.rca.models import RCAResult

#: Bump when the stored RCAResult shape changes incompatibly.
ANALYSIS_SCHEMA_VERSION = 1

_NOT_STORED = {"analysis_id", "completed_at"}  # these live in columns, not in the JSON document


class IncompatibleAnalysisError(Exception):
    """A saved analysis exists but can no longer be read with the current result schema."""


class AnalysisSummary(BaseModel):
    id: str
    completed_at: datetime
    service: str
    start: datetime
    end: datetime
    symptom: str
    evidence_count: int = 0
    hypothesis_count: int
    top_hypothesis: str | None = None
    top_confidence: float | None = None


@dataclass(frozen=True)
class SavedRef:
    id: str
    completed_at: datetime


class AnalysisStore(Protocol):
    async def save(self, user_id: Any, result: RCAResult) -> SavedRef: ...
    async def list(self, user_id: Any, limit: int) -> list[AnalysisSummary]: ...
    async def get(self, user_id: Any, analysis_id: str) -> RCAResult | None: ...
    async def delete(self, user_id: Any, analysis_id: str) -> bool: ...
    async def clear(self, user_id: Any) -> int: ...


def parse_analysis_id(raw: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(raw)
    except (ValueError, AttributeError):
        return None


class SqlAnalysisStore:
    def __init__(self, session: AsyncSession, *, retention_days: int, max_per_user: int) -> None:
        self._session = session
        self._retention_days = retention_days
        self._max_per_user = max_per_user

    async def save(self, user_id: Any, result: RCAResult) -> SavedRef:
        now = datetime.now(timezone.utc)
        row = RcaAnalysis(
            user_id=user_id,
            completed_at=now,
            service=result.incident.service,
            window_start=result.incident.start,
            window_end=result.incident.end,
            symptom=result.incident.symptom,
            evidence_count=sum(e.record_count for e in result.evidence),
            schema_version=ANALYSIS_SCHEMA_VERSION,
            result=result.model_dump(mode="json", exclude=_NOT_STORED),
        )
        self._session.add(row)
        await self._session.flush()
        await self._prune(user_id, now)
        await self._session.commit()
        return SavedRef(id=str(row.id), completed_at=now)

    async def _prune(self, user_id: Any, now: datetime) -> None:
        cutoff = now - timedelta(days=self._retention_days)
        await self._session.execute(delete(RcaAnalysis).where(RcaAnalysis.user_id == user_id, RcaAnalysis.completed_at < cutoff))
        newest = select(RcaAnalysis.id).where(RcaAnalysis.user_id == user_id).order_by(RcaAnalysis.completed_at.desc()).limit(self._max_per_user)
        await self._session.execute(delete(RcaAnalysis).where(RcaAnalysis.user_id == user_id, RcaAnalysis.id.notin_(newest)))

    async def list(self, user_id: Any, limit: int) -> list[AnalysisSummary]:
        top = RcaAnalysis.result["hypotheses"][0]
        statement = (
            select(
                RcaAnalysis.id, RcaAnalysis.completed_at, RcaAnalysis.service, RcaAnalysis.window_start, RcaAnalysis.window_end, RcaAnalysis.symptom, RcaAnalysis.evidence_count,
                func.jsonb_array_length(RcaAnalysis.result["hypotheses"]).label("hypothesis_count"),
                top["title"].astext.label("top_hypothesis"),
                top["confidence"].astext.cast(Float).label("top_confidence"),
            )
            .where(RcaAnalysis.user_id == user_id)
            .order_by(RcaAnalysis.completed_at.desc())
            .limit(limit)
        )
        rows = (await self._session.execute(statement)).all()
        return [
            AnalysisSummary(
                id=str(r.id), completed_at=r.completed_at, service=r.service, start=r.window_start, end=r.window_end, symptom=r.symptom, evidence_count=r.evidence_count or 0,
                hypothesis_count=r.hypothesis_count or 0, top_hypothesis=r.top_hypothesis, top_confidence=r.top_confidence,
            )
            for r in rows
        ]

    async def get(self, user_id: Any, analysis_id: str) -> RCAResult | None:
        parsed = parse_analysis_id(analysis_id)
        if parsed is None:
            return None
        row = (await self._session.execute(select(RcaAnalysis).where(RcaAnalysis.id == parsed, RcaAnalysis.user_id == user_id))).scalar_one_or_none()
        if row is None:
            return None
        if row.schema_version != ANALYSIS_SCHEMA_VERSION:
            raise IncompatibleAnalysisError(f"saved with result schema v{row.schema_version}, current is v{ANALYSIS_SCHEMA_VERSION}")
        try:
            result = RCAResult.model_validate(row.result)
        except ValidationError as exc:
            raise IncompatibleAnalysisError("the saved result no longer matches the current schema") from exc
        result.analysis_id, result.completed_at = str(row.id), row.completed_at
        return result

    async def delete(self, user_id: Any, analysis_id: str) -> bool:
        parsed = parse_analysis_id(analysis_id)
        if parsed is None:
            return False
        outcome = await self._session.execute(delete(RcaAnalysis).where(RcaAnalysis.id == parsed, RcaAnalysis.user_id == user_id))
        await self._session.commit()
        return outcome.rowcount > 0

    async def clear(self, user_id: Any) -> int:
        outcome = await self._session.execute(delete(RcaAnalysis).where(RcaAnalysis.user_id == user_id))
        await self._session.commit()
        return outcome.rowcount
