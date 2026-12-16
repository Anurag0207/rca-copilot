"""RCA Copilot endpoints."""

from __future__ import annotations

from datetime import datetime, timezone

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.api.deps import get_analysis_store, get_current_user, get_rca_engine
from app.config import Settings, get_settings
from app.connectors.base import ConnectorHealth
from app.models.db import User
from app.rca.engine import RCAEngine
from app.rca.models import Incident, RCAResult
from app.rca.store import AnalysisStore, AnalysisSummary, IncompatibleAnalysisError

logger = structlog.get_logger(__name__)
router = APIRouter()


@router.post("/analyze", response_model=RCAResult, summary="Run a root cause analysis for an incident")
async def analyze_incident(
    incident: Incident,
    engine: RCAEngine = Depends(get_rca_engine),
    user: User = Depends(get_current_user),
    store: AnalysisStore = Depends(get_analysis_store),
    settings: Settings = Depends(get_settings),
) -> RCAResult:
    logger.info("RCA requested", user_id=str(user.id), service=incident.service)
    try:
        result = await engine.analyze(incident)
    except KeyError as exc:  # unknown connector name in incident.connectors
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc.args[0])) from exc

    result.completed_at = datetime.now(timezone.utc)
    if settings.RCA_PERSIST_ANALYSES:
        try:
            saved = await store.save(user.id, result)
            result.analysis_id, result.completed_at = saved.id, saved.completed_at
        except Exception:  # noqa: BLE001 - a storage problem must never lose a finished analysis
            logger.exception("Could not save RCA analysis; returning it unsaved", user_id=str(user.id))
    return result


@router.get("/analyses", response_model=list[AnalysisSummary], summary="Your recent saved analyses, newest first")
async def list_analyses(
    limit: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    store: AnalysisStore = Depends(get_analysis_store),
) -> list[AnalysisSummary]:
    return await store.list(user.id, limit)


@router.get("/analyses/{analysis_id}", response_model=RCAResult, summary="A saved analysis, exactly as it was returned")
async def get_analysis(
    analysis_id: str,
    user: User = Depends(get_current_user),
    store: AnalysisStore = Depends(get_analysis_store),
) -> RCAResult:
    try:
        result = await store.get(user.id, analysis_id)
    except IncompatibleAnalysisError as exc:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail=f"This analysis can no longer be opened: {exc}") from exc
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis not found")
    return result


@router.delete("/analyses/{analysis_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete one saved analysis")
async def delete_analysis(
    analysis_id: str,
    user: User = Depends(get_current_user),
    store: AnalysisStore = Depends(get_analysis_store),
) -> Response:
    if not await store.delete(user.id, analysis_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/analyses", summary="Delete all of your saved analyses")
async def clear_analyses(
    user: User = Depends(get_current_user),
    store: AnalysisStore = Depends(get_analysis_store),
) -> dict[str, int]:
    return {"deleted": await store.clear(user.id)}


@router.get(
    "/connectors/health",
    response_model=list[ConnectorHealth],
    summary="Health of every enabled evidence source",
)
async def connectors_health(
    engine: RCAEngine = Depends(get_rca_engine),
    user: User = Depends(get_current_user),
) -> list[ConnectorHealth]:
    return await engine.connector_health()
