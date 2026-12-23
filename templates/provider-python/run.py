"""General-purpose Python provider entrypoint template.

Contract rule:
- Read JSON input from --input
- Write any generated binary/media artifacts inside --artifact-dir
- Write JSON output (matching the implemented capability contract) to --output
- Never hardcode creative presets or downstream pipeline logic inside this adapter
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path


def execute(payload: dict, artifact_dir: Path) -> dict:
    started = time.perf_counter()
    artifact_dir.mkdir(parents=True, exist_ok=True)

    # TODO: Replace with your real API call, local model inference, or tool execution.
    result = {
        "echo": payload,
        "provider_meta": {
            "provider_id": "namespace.provider_name",
            "model_or_engine": "replace-me",
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        },
    }
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--artifact-dir", required=True, type=Path)
    args = parser.parse_args()

    payload = json.loads(args.input.read_text(encoding="utf-8"))
    result = execute(payload, args.artifact_dir)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
