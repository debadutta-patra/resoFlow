"""A step stored in a results bundle must validate again as ``StepResult``.

The bundle is JSON, so NaN and infinity are stored as null. A float field that does not accept
null makes every reader of the stored step fail, such as the structure viewer's metric catalogue.
"""

import json
import types
import typing
from pathlib import Path

import pytest
from pydantic import BaseModel

from app.services.fitting.chemex_output import parse_output_tree
from app.services.fitting.chemex_output.models import (
    GridPointModel,
    GridResultModel,
    McmcDiagnostics,
    McmcResultModel,
    StatisticsCollectionModel,
    StepResult,
)
from app.services.reporting.model import to_json_serializable

FIXTURES = Path(__file__).parent / "fixtures"
TREES = sorted(
    p for d in ("chemex_trees", "chemex_trees_2026_9") for p in (FIXTURES / d).iterdir() if p.is_dir()
)


def _store_and_load(step: StepResult) -> dict:
    """The step as ``ingest_results`` writes it to summary.json and ``get_summary`` reads it."""
    return json.loads(json.dumps(to_json_serializable(step.model_dump(mode="json")), allow_nan=False))


def _has_required_float(tp: object) -> bool:
    """Whether a float occurs in the type without None being allowed in its place."""
    if tp is float:
        return True
    args = typing.get_args(tp)
    if typing.get_origin(tp) in (typing.Union, types.UnionType):
        if type(None) in args:
            return any(_has_required_float(a) for a in args if a is not float)
    return any(_has_required_float(a) for a in args)


def _models_in(tp: object) -> set[type[BaseModel]]:
    if isinstance(tp, type) and issubclass(tp, BaseModel):
        return {tp}
    return {m for a in typing.get_args(tp) for m in _models_in(a)}


def test_every_float_of_a_step_accepts_null():
    seen: set[type[BaseModel]] = set()
    todo: set[type[BaseModel]] = {StepResult}
    required = []
    while todo:
        model = todo.pop()
        seen.add(model)
        for name, field in model.model_fields.items():
            if _has_required_float(field.annotation):
                required.append(f"{model.__name__}.{name}")
            todo |= _models_in(field.annotation) - seen
    assert GridPointModel in seen and McmcDiagnostics in seen
    assert required == []


@pytest.mark.parametrize("tree", TREES, ids=lambda p: f"{p.parent.name}/{p.name}")
def test_stored_steps_of_every_fixture_validate(tree: Path):
    for step in parse_output_tree(tree).steps.values():
        stored = _store_and_load(step)
        assert _store_and_load(StepResult.model_validate(stored)) == stored


def test_values_that_are_not_finite_come_back_as_none():
    nan, inf = float("nan"), float("inf")
    step = StepResult(
        grid=GridResultModel(points=[GridPointModel(values={"PB": nan}, chisqr=inf)]),
        statistical_analyses=StatisticsCollectionModel(
            mcmc=McmcResultModel(
                correlations={"PB": {"PB": 1.0, "KEX_AB": nan}},
                diagnostics=McmcDiagnostics(timings={"total_seconds": nan}),
            )
        ),
    )
    loaded = StepResult.model_validate(_store_and_load(step))
    assert loaded.grid.points[0].values == {"PB": None}
    assert loaded.grid.points[0].chisqr is None
    assert loaded.statistical_analyses.mcmc.correlations == {"PB": {"PB": 1.0, "KEX_AB": None}}
    assert loaded.statistical_analyses.mcmc.diagnostics.timings == {"total_seconds": None}
