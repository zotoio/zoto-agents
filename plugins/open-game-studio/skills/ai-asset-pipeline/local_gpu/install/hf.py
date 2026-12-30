from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from .hf_auth import augment_hf_env, strip_secret_env

# Pin hub client; modern releases expose the `hf` console script (not huggingface-cli).
HF_HUB_PIN = "huggingface_hub==2.8.0"


def bootstrap_hf_venv(venv_python: Path, hub_pin: str | None = None, *, setuptools_pin: str = "84.1.0") -> None:
    pin = hub_pin or HF_HUB_PIN
    clean_env = strip_secret_env(os.environ.copy(), keep_hf_auth=False)
    subprocess.run(
        [str(venv_python), "-m", "pip", "install", "-U", "pip", "wheel", f"setuptools=={setuptools_pin}"],
        check=True,
        env=clean_env,
    )
    subprocess.run(
        [str(venv_python), "-m", "pip", "install", f"huggingface_hub=={pin.split('==')[-1]}"],
        check=True,
        env=clean_env,
    )


def hf_cli(py: Path) -> list[str]:
    cli = py.parent / "hf"
    if cli.is_file():
        return [str(cli)]
    raise RuntimeError("hf CLI missing from bootstrap venv (re-run installer bootstrap step)")


def snapshot_download(py: Path, repo_id: str, dest: Path, *, revision: str) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    code = f"""
from huggingface_hub import snapshot_download
snapshot_download(
    repo_id={repo_id!r},
    revision={revision!r},
    local_dir={str(dest)!r},
    local_dir_use_symlinks=False,
)
"""
    subprocess.run([str(py), "-c", code], check=True, env=_hf_env())


def hub_path_with_local_dir(local_dir: Path, repo_filename: str) -> Path:
    """Path huggingface_hub returns when using hf_hub_download(..., local_dir=local_dir)."""
    return local_dir / repo_filename


def install_hub_file(returned: Path, target: Path) -> Path:
    """Move a hub download (may include nested repo paths) to the flat Comfy/runtime target."""
    target = target.resolve()
    returned = returned.resolve()
    if returned == target:
        return target
    if not returned.is_file():
        raise FileNotFoundError(f"hub download missing: {returned}")
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.is_file():
        target.unlink()
    shutil.move(str(returned), str(target))
    parent = returned.parent
    while parent != target.parent and parent.is_dir():
        try:
            parent.rmdir()
        except OSError:
            break
        parent = parent.parent
    return target


def download_file(py: Path, repo_id: str, filename: str, dest_dir: Path, *, revision: str) -> Path:
    dest_dir.mkdir(parents=True, exist_ok=True)
    code = f"""
from huggingface_hub import hf_hub_download
path = hf_hub_download(
    repo_id={repo_id!r},
    filename={filename!r},
    revision={revision!r},
    local_dir={str(dest_dir)!r},
    local_dir_use_symlinks=False,
)
print(path)
"""
    out = subprocess.check_output([str(py), "-c", code], env=_hf_env(), text=True).strip()
    return Path(out)


def _hf_env() -> dict[str, str]:
    return augment_hf_env()


def model_access_report(py: Path, specs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Probe download access for a real file (not public metadata only)."""
    code = f"""
import json
from huggingface_hub import hf_hub_download
from huggingface_hub.utils import GatedRepoError, RepositoryNotFoundError, EntryNotFoundError

specs = json.loads({json.dumps(specs)!r})
out = []
for s in specs:
    repo = s["hf_repo"]
    rev = s.get("revision") or "main"
    probe = s.get("probe_file") or "config.json"
    row = {{
        "hf_repo": repo,
        "revision": rev,
        "probe_file": probe,
        "ok": False,
        "gated": None,
        "action": None,
        "error": None,
    }}
    try:
        hf_hub_download(repo_id=repo, filename=probe, revision=rev)
        row["ok"] = True
    except GatedRepoError:
        row["gated"] = True
        row["action"] = (
            f"Gated: accept license at https://huggingface.co/{{repo}} then export HF_TOKEN and re-run."
        )
        row["error"] = "GatedRepoError"
    except EntryNotFoundError as e:
        row["error"] = f"probe missing: {{probe}} — {{e}}"
    except RepositoryNotFoundError as e:
        row["error"] = str(e)
    except Exception as e:
        row["error"] = f"{{type(e).__name__}}: {{e}}"
    out.append(row)
print(json.dumps(out))
"""
    raw = subprocess.check_output([str(py), "-c", code], env=_hf_env(), text=True)
    return json.loads(raw)