"""Authenticated, owner-scoped evaluation dashboard and export endpoints."""

from importlib.resources import files
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from ori_api.database import get_session
from ori_api.errors import ApiError
from ori_api.evaluation.dataset import DatasetLoader
from ori_api.evaluation.models import (
    EvaluationDataset,
    EvaluationReport,
    StoredEvaluationRun,
)
from ori_api.evaluation.reports import report_csv, report_json
from ori_api.evaluation.runner import EvaluationRunner, RuleBasedSimulationAdapter
from ori_api.identity import Identity, get_identity
from ori_api.models import EvaluationRun
from ori_api.services.conversation import _user_for_subject

router = APIRouter(prefix="/v1/evaluations", tags=["evaluations"])
Authenticated = Annotated[Identity, Depends(get_identity)]
Db = Annotated[Session, Depends(get_session)]


class EvaluationRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["simulation"] = "simulation"


class DatasetSummary(BaseModel):
    version: str
    total_cases: int
    categories: dict[str, int]


def _dataset() -> EvaluationDataset:
    dataset_path = files("ori_api.evaluation").joinpath("agent-cases.json")
    return DatasetLoader().load(dataset_path)


def _owned_run(session: Session, user_id: UUID, run_id: UUID) -> EvaluationRun:
    run = session.scalar(
        select(EvaluationRun).where(EvaluationRun.id == run_id, EvaluationRun.user_id == user_id)
    )
    if run is None:
        raise ApiError(404, "evaluation_run_not_found", "Evaluation run was not found.")
    return run


@router.get("/dataset", response_model=DatasetSummary)
def dataset_summary(identity: Authenticated) -> DatasetSummary:
    dataset = _dataset()
    categories: dict[str, int] = {}
    for case in dataset.cases:
        categories[case.category] = categories.get(case.category, 0) + 1
    return DatasetSummary(
        version=dataset.version, total_cases=len(dataset.cases), categories=categories
    )


@router.post("/runs", response_model=StoredEvaluationRun, status_code=201)
def create_evaluation_run(
    data: EvaluationRunRequest, identity: Authenticated, session: Db
) -> StoredEvaluationRun:
    user = _user_for_subject(session, identity.subject)
    dataset = _dataset()
    previous_row = session.scalar(
        select(EvaluationRun)
        .where(
            EvaluationRun.user_id == user.id,
            EvaluationRun.mode == data.mode,
            EvaluationRun.dataset_version == dataset.version,
        )
        .order_by(EvaluationRun.created_at.desc())
        .limit(1)
    )
    baseline = (
        EvaluationReport.model_validate(previous_row.report) if previous_row is not None else None
    )
    report = EvaluationRunner().run(
        dataset,
        RuleBasedSimulationAdapter(),
        mode=data.mode,
        baseline=baseline,
    )
    row = EvaluationRun(
        id=report.run_id,
        user_id=user.id,
        dataset_version=report.dataset_version,
        model_id=report.model_id,
        mode=report.mode,
        report=report.model_dump(mode="json"),
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return StoredEvaluationRun(
        id=row.id,
        dataset_version=row.dataset_version,
        model_id=row.model_id,
        mode=report.mode,
        created_at=row.created_at,
        summary=report.summary,
    )


@router.get("/runs", response_model=list[StoredEvaluationRun])
def list_evaluation_runs(
    identity: Authenticated,
    session: Db,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> list[StoredEvaluationRun]:
    user = _user_for_subject(session, identity.subject)
    rows = session.scalars(
        select(EvaluationRun)
        .where(EvaluationRun.user_id == user.id)
        .order_by(EvaluationRun.created_at.desc())
        .limit(limit)
    )
    result = []
    for row in rows:
        report = EvaluationReport.model_validate(row.report)
        result.append(
            StoredEvaluationRun(
                id=row.id,
                dataset_version=row.dataset_version,
                model_id=row.model_id,
                mode=report.mode,
                created_at=row.created_at,
                summary=report.summary,
            )
        )
    return result


@router.get("/runs/{run_id}", response_model=EvaluationReport)
def get_evaluation_run(run_id: UUID, identity: Authenticated, session: Db) -> EvaluationReport:
    user = _user_for_subject(session, identity.subject)
    run = _owned_run(session, user.id, run_id)
    return EvaluationReport.model_validate(run.report)


@router.get("/runs/{run_id}/export")
def export_evaluation_run(
    run_id: UUID,
    identity: Authenticated,
    session: Db,
    format: Annotated[Literal["json", "csv"], Query()] = "json",
) -> Response:
    user = _user_for_subject(session, identity.subject)
    run = _owned_run(session, user.id, run_id)
    report = EvaluationReport.model_validate(run.report)
    if format == "csv":
        return Response(
            report_csv(report),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="evaluation-{run_id}.csv"'},
        )
    return Response(
        report_json(report),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="evaluation-{run_id}.json"'},
    )
