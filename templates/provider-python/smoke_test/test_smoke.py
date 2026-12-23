"""Smoke test runner for Python provider template."""

from pathlib import Path
import json
import subprocess
import sys


def test_smoke():
    provider_dir = Path(__file__).resolve().parent.parent
    input_file = provider_dir / "smoke_test" / "input.json"
    artifact_dir = provider_dir / "smoke_test" / "temp_artifacts"
    output_file = artifact_dir / "output.json"

    assert input_file.exists(), f"Input file not found at {input_file}"
    artifact_dir.mkdir(parents=True, exist_ok=True)

    cmd = [
        sys.executable,
        str(provider_dir / "run.py"),
        "--input",
        str(input_file),
        "--output",
        str(output_file),
        "--artifact-dir",
        str(artifact_dir),
    ]

    result = subprocess.run(cmd, capture_output=True, text=True)
    assert result.returncode == 0, f"Provider execution failed: {result.stderr}"
    assert output_file.exists(), "Output file was not created"

    data = json.loads(output_file.read_text(encoding="utf-8"))
    assert "provider_meta" in data, "Output missing provider_meta"
    print("Smoke test passed successfully!")


if __name__ == "__main__":
    test_smoke()
