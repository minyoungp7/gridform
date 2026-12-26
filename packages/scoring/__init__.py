"""Shared deterministic domain logic for the browser service and future MCP adapter."""

from .engine import BASELINE, COUNTS, NAMES, Scenario, optimize, score_layout

__all__ = ["BASELINE", "COUNTS", "NAMES", "Scenario", "optimize", "score_layout"]
