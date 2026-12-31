"""Regression tests for paired-eval verdict gating (execution failures vs token savings)."""
from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path
from types import ModuleType

_SCRIPTS = Path(__file__).resolve().parent


def _load_paired_eval() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "paired_eval_mod", _SCRIPTS / "paired-eval.py"
    )
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules["paired_eval_mod"] = mod
    spec.loader.exec_module(mod)
    return mod


_paired_eval = _load_paired_eval()
aggregate_variant = _paired_eval.aggregate_variant
decide_verdict = _paired_eval.decide_verdict

THRESHOLDS = {
    "min_token_reduction": 0.30,
    "min_speed_improvement": 0.30,
    "quality_floor": 0.0,
    "min_samples": 3,
}


def _run(
    *,
    outcome: str,
    tokens: float,
    wall: float,
    quality: float = 1.0,
) -> dict:
    return {
        "outcome": outcome,
        "tokens_total": tokens,
        "wall_ms": wall,
        "quality": quality,
        "tokens_source": "estimate",
    }


class PairedEvalVerdictTests(unittest.TestCase):
    def test_all_failed_fewer_tokens_does_not_pass(self) -> None:
        live_runs = [_run(outcome="failed", tokens=100, wall=50, quality=0.0) for _ in range(3)]
        canary_runs = [_run(outcome="failed", tokens=40, wall=20, quality=0.0) for _ in range(3)]
        live = aggregate_variant(live_runs)
        canary = aggregate_variant(canary_runs)
        verdict, _reasons = decide_verdict(
            live=live,
            canary=canary,
            fixture_count=3,
            thresholds=THRESHOLDS,
        )
        self.assertEqual(verdict, "fail")
        self.assertEqual(live["worked"], 0)
        self.assertEqual(canary["worked"], 0)

    def test_all_timed_out_fewer_tokens_does_not_pass(self) -> None:
        live_runs = [_run(outcome="timeout", tokens=100, wall=50, quality=0.0) for _ in range(3)]
        canary_runs = [_run(outcome="timeout", tokens=40, wall=20, quality=0.0) for _ in range(3)]
        live = aggregate_variant(live_runs)
        canary = aggregate_variant(canary_runs)
        verdict, reasons = decide_verdict(
            live=live,
            canary=canary,
            fixture_count=3,
            thresholds=THRESHOLDS,
        )
        self.assertEqual(verdict, "fail")
        self.assertTrue(any("no successful evaluation runs" in r for r in reasons))

    def test_mixed_failures_lower_quality_and_block_pass(self) -> None:
        live_runs = [_run(outcome="ok", tokens=100, wall=100, quality=1.0) for _ in range(3)]
        canary_runs = [
            _run(outcome="ok", tokens=50, wall=50, quality=1.0),
            _run(outcome="failed", tokens=10, wall=10, quality=1.0),
            _run(outcome="timeout", tokens=10, wall=10, quality=1.0),
        ]
        live = aggregate_variant(live_runs)
        canary = aggregate_variant(canary_runs)
        self.assertAlmostEqual(canary["avg_quality"], 1.0 / 3.0)
        verdict, reasons = decide_verdict(
            live=live,
            canary=canary,
            fixture_count=3,
            thresholds=THRESHOLDS,
        )
        self.assertEqual(verdict, "fail")
        self.assertTrue(any("quality regression" in r for r in reasons))

    def test_genuine_improvement_still_passes(self) -> None:
        live_runs = [_run(outcome="ok", tokens=100, wall=100, quality=1.0) for _ in range(3)]
        canary_runs = [_run(outcome="ok", tokens=50, wall=50, quality=1.0) for _ in range(3)]
        live = aggregate_variant(live_runs)
        canary = aggregate_variant(canary_runs)
        verdict, reasons = decide_verdict(
            live=live,
            canary=canary,
            fixture_count=3,
            thresholds=THRESHOLDS,
        )
        self.assertEqual(verdict, "pass")
        self.assertTrue(any("quality floor held" in r for r in reasons))


if __name__ == "__main__":
    unittest.main()