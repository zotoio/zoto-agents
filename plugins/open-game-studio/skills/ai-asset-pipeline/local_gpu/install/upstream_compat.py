"""Reproducible source/metadata patches so tools run on D20 OSV-clean stacks (fix forward)."""

from __future__ import annotations

import re
from pathlib import Path

_D20_TRANSFORMERS_PIN = "5.27.1"

_SKINTOKENS_FLASH_IMPORT = """try:
    from flash_attn_interface import flash_attn_func # type: ignore
except Exception as e:
    from flash_attn.flash_attn_interface import flash_attn_func as _flash_attn_func
    def flash_attn_func(*args, **kwargs):
        res = _flash_attn_func(*args, **kwargs)
        return res, None
"""

_SKINTOKENS_FLASH_SDPA = """try:
    from flash_attn_interface import flash_attn_func # type: ignore
except Exception:
    try:
        from flash_attn.flash_attn_interface import flash_attn_func as _flash_attn_func
        def flash_attn_func(*args, **kwargs):
            res = _flash_attn_func(*args, **kwargs)
            return res, None
    except Exception:
        # D20: no OSV-clean flash-attn wheel for torch 2.14; use PyTorch SDPA.
        import torch.nn.functional as F
        def flash_attn_func(q, k, v, *args, **kwargs):
            out = F.scaled_dot_product_attention(
                q.transpose(1, 2), k.transpose(1, 2), v.transpose(1, 2),
                dropout_p=float(kwargs.get("dropout_p") or 0.0),
                is_causal=bool(kwargs.get("causal") or kwargs.get("is_causal") or False),
            )
            return out.transpose(1, 2), None
"""

_MICHE_FLASH3_IMPORT = """try:
    from flash_attn_interface import flash_attn_func
    print("use flash attention 3.")
    _use_flash3 = True
except:
    print("use flash attention 2.")
    _use_flash3 = False
"""

_MICHE_FLASH3_SDPA = """try:
    from flash_attn_interface import flash_attn_func
    print("use flash attention 3.")
    _use_flash3 = True
except Exception:
    # D20: flash-attn skipped (no OSV-clean torch 2.14 wheel); SDPA path below.
    print("use flash attention 2.")
    _use_flash3 = False
"""

_SPARSE_SDPA_HELPER = '''
def _ogs_sparse_sdpa_varlen(q, k, v, q_seqlen, kv_seqlen):
    """Packed varlen SDPA (block-diagonal) — avoids flash-attn / broken xformers.fmha."""
    import torch.nn.functional as F
    outs = []
    q_start = kv_start = 0
    for qs, kvs in zip(q_seqlen, kv_seqlen):
        qs_i, kvs_i = int(qs), int(kvs)
        qi = q[q_start:q_start + qs_i].transpose(0, 1).unsqueeze(0)
        ki = k[kv_start:kv_start + kvs_i].transpose(0, 1).unsqueeze(0)
        vi = v[kv_start:kv_start + kvs_i].transpose(0, 1).unsqueeze(0)
        oi = F.scaled_dot_product_attention(qi, ki, vi)
        outs.append(oi.squeeze(0).transpose(0, 1))
        q_start += qs_i
        kv_start += kvs_i
    return torch.cat(outs, dim=0) if outs else q
'''

_FLASH_ATTN_INTERFACE_SHIM = '''\
"""D20 SDPA stand-in for flash_attn_interface (no vulnerable flash-attn wheel)."""
from __future__ import annotations

_OGS_SDPA_SHIM = True

def flash_attn_func(q, k, v, *args, **kwargs):
    import torch.nn.functional as F
    out = F.scaled_dot_product_attention(
        q.transpose(1, 2),
        k.transpose(1, 2),
        v.transpose(1, 2),
        dropout_p=float(kwargs.get("dropout_p") or 0.0),
        is_causal=bool(kwargs.get("causal") or kwargs.get("is_causal") or False),
    )
    return out.transpose(1, 2), None
'''

_FLASH_ATTN_PKG_INIT = '''\
"""D20 minimal flash_attn package stub — SDPA only, no CUDA extension."""
_OGS_SDPA_SHIM = True

from .flash_attn_interface import flash_attn_func

__all__ = ["flash_attn_func", "_OGS_SDPA_SHIM"]
'''

_FLASH_ATTN_PKG_INTERFACE = '''\
"""D20 SDPA stand-in under flash_attn.flash_attn_interface."""
_OGS_SDPA_SHIM = True

from flash_attn_interface import flash_attn_func

__all__ = ["flash_attn_func", "_OGS_SDPA_SHIM"]
'''

_OGS_FLASH_ATTN_SHIM_MARKER = "_OGS_SDPA_SHIM"

# Exact bodies written by 1336eb1 (no _OGS_SDPA_SHIM marker). Match these to migrate.
_LEGACY_FLASH_ATTN_INTERFACE_SHIM = '''\
"""D20 SDPA stand-in for flash_attn_interface (no vulnerable flash-attn wheel)."""
from __future__ import annotations

def flash_attn_func(q, k, v, *args, **kwargs):
    import torch.nn.functional as F
    out = F.scaled_dot_product_attention(
        q.transpose(1, 2),
        k.transpose(1, 2),
        v.transpose(1, 2),
        dropout_p=float(kwargs.get("dropout_p") or 0.0),
        is_causal=bool(kwargs.get("causal") or kwargs.get("is_causal") or False),
    )
    return out.transpose(1, 2), None
'''

_LEGACY_FLASH_ATTN_PKG_INIT = '''\
"""D20 minimal flash_attn package stub — SDPA only, no CUDA extension."""
from .flash_attn_interface import flash_attn_func

__all__ = ["flash_attn_func"]
'''

_LEGACY_FLASH_ATTN_PKG_INTERFACE = '''\
"""D20 SDPA stand-in under flash_attn.flash_attn_interface."""
from flash_attn_interface import flash_attn_func

__all__ = ["flash_attn_func"]
'''


def _normalize_shim_text(text: str) -> str:
    return text.replace("\r\n", "\n").strip()


def _file_is_d20_flash_attn_shim(path: Path, *, legacy_bodies: tuple[str, ...]) -> bool:
    """True when ``path`` is a marked or exact-legacy D20 SDPA flash_attn shim file."""
    if not path.is_file():
        return False
    text = path.read_text(encoding="utf-8", errors="ignore")
    if _OGS_FLASH_ATTN_SHIM_MARKER in text:
        return True
    normalized = _normalize_shim_text(text)
    return any(normalized == _normalize_shim_text(body) for body in legacy_bodies)


def iter_d20_flash_attn_shim_files(site_packages: Path) -> list[Path]:
    """Return shim files under site-packages that are positively identified as D20's."""
    found: list[Path] = []
    top = site_packages / "flash_attn_interface.py"
    if _file_is_d20_flash_attn_shim(top, legacy_bodies=(_LEGACY_FLASH_ATTN_INTERFACE_SHIM,)):
        found.append(top)
    pkg = site_packages / "flash_attn"
    init_py = pkg / "__init__.py"
    if _file_is_d20_flash_attn_shim(init_py, legacy_bodies=(_LEGACY_FLASH_ATTN_PKG_INIT,)):
        found.append(init_py)
    iface = pkg / "flash_attn_interface.py"
    if _file_is_d20_flash_attn_shim(
        iface, legacy_bodies=(_LEGACY_FLASH_ATTN_PKG_INTERFACE, _LEGACY_FLASH_ATTN_INTERFACE_SHIM)
    ):
        found.append(iface)
    return found


def is_d20_flash_attn_sdpa_shim(site_packages: Path) -> bool:
    """True when site-packages holds D20's SDPA-only flash_attn stub (marked or legacy)."""
    return bool(iter_d20_flash_attn_shim_files(site_packages))


def site_has_real_flash_attn(site_packages: Path) -> bool:
    """True when a non-shim flash-attn install is present (do not overwrite)."""
    pkg = site_packages / "flash_attn"
    if not pkg.is_dir():
        return False
    if is_d20_flash_attn_sdpa_shim(site_packages):
        return False
    for candidate in (pkg / "__init__.py", pkg / "flash_attn_interface.py"):
        if candidate.is_file() and "flash_attn_qkvpacked_func" in candidate.read_text(
            encoding="utf-8", errors="ignore"
        ):
            return True
    return any(pkg.rglob("*.so"))


def remove_flash_attn_sdpa_shims(site_packages: Path) -> list[Path]:
    """
    Remove D20 SDPA flash_attn shim files only.

    Never deletes a real flash-attn install, and never removes the whole
    ``flash_attn/`` tree just because a top-level ``flash_attn_interface.py``
    shim exists — only positively identified shim files are unlinked, then
    empty shim directories are pruned.
    """
    removed: list[Path] = []
    for path in iter_d20_flash_attn_shim_files(site_packages):
        path.unlink()
        removed.append(path)
    pkg = site_packages / "flash_attn"
    if pkg.is_dir():
        # Drop empty dirs left behind (deepest first); stop if non-shim files remain.
        for path in sorted(pkg.rglob("*"), reverse=True):
            if path.is_dir():
                try:
                    path.rmdir()
                    removed.append(path)
                except OSError:
                    pass
        try:
            pkg.rmdir()
            removed.append(pkg)
        except OSError:
            pass
    return removed


def write_flash_attn_sdpa_shims(site_packages: Path) -> list[Path]:
    """
    Install importable SDPA stand-ins so SkinTokens (and similar) import paths succeed
    when flash-attn wheels are skipped for security / torch pin reasons.

    Never overwrites a real flash-attn installation. Legacy unmarked D20 shims
    are upgraded in place to the marked bodies.
    """
    if site_has_real_flash_attn(site_packages):
        return []
    written: list[Path] = []
    site_packages.mkdir(parents=True, exist_ok=True)
    top = site_packages / "flash_attn_interface.py"
    top.write_text(_FLASH_ATTN_INTERFACE_SHIM, encoding="utf-8")
    written.append(top)
    pkg = site_packages / "flash_attn"
    pkg.mkdir(parents=True, exist_ok=True)
    init_py = pkg / "__init__.py"
    init_py.write_text(_FLASH_ATTN_PKG_INIT, encoding="utf-8")
    written.append(init_py)
    iface = pkg / "flash_attn_interface.py"
    iface.write_text(_FLASH_ATTN_PKG_INTERFACE, encoding="utf-8")
    written.append(iface)
    return written


def _patch_skintokens_flash_import(path: Path) -> None:
    if not path.is_file():
        return
    text = path.read_text(encoding="utf-8")
    if "D20: no OSV-clean flash-attn" in text:
        return
    if _SKINTOKENS_FLASH_IMPORT in text:
        path.write_text(text.replace(_SKINTOKENS_FLASH_IMPORT, _SKINTOKENS_FLASH_SDPA), encoding="utf-8")
        return
    if "flash_attn.flash_attn_interface" in text or "from flash_attn_interface import flash_attn_func" in text:
        patched = re.sub(
            r"try:\n    from flash_attn_interface import flash_attn_func.*?(?=\n\nclass |\nclass )",
            _SKINTOKENS_FLASH_SDPA + "\n",
            text,
            count=1,
            flags=re.S,
        )
        if patched != text:
            path.write_text(patched, encoding="utf-8")


def _force_skintokens_sdpa_attn(path: Path) -> None:
    if not path.is_file():
        return
    text = path.read_text(encoding="utf-8")
    patched = text
    patched = patched.replace(
        'attn_implementation="flash_attention_2"',
        'attn_implementation="sdpa"',
    )
    patched = patched.replace(
        '_attn_implementation="flash_attention_2"',
        '_attn_implementation="sdpa"',
    )
    if patched != text:
        path.write_text(patched, encoding="utf-8")


def patch_skintokens_repo(dest: Path) -> None:
    """diffusers 0.43 LayerNorm + flash-attn SDPA fallback (no vulnerable flash-attn pin)."""
    trip2 = dest / "src" / "model" / "skin_vae" / "transformers" / "tripo2_transformer.py"
    if trip2.is_file():
        text = trip2.read_text(encoding="utf-8")
        old = (
            "from diffusers.models.normalization import (\n"
            "    AdaLayerNormContinuous,\n"
            "    FP32LayerNorm,\n"
            "    LayerNorm,\n"
            ")"
        )
        new = (
            "from diffusers.models.normalization import (\n"
            "    AdaLayerNormContinuous,\n"
            "    FP32LayerNorm,\n"
            ")\n"
            "LayerNorm = FP32LayerNorm"
        )
        if old in text:
            trip2.write_text(text.replace(old, new), encoding="utf-8")
    kl = dest / "src" / "model" / "skin_vae" / "autoencoders" / "autoencoder_kl_tripo2.py"
    if kl.is_file():
        text = kl.read_text(encoding="utf-8")
        patched = text.replace(
            "from diffusers.models.normalization import LayerNorm",
            "from diffusers.models.normalization import FP32LayerNorm as LayerNorm",
        )
        if patched != text:
            kl.write_text(patched, encoding="utf-8")

    for rel in (
        "src/model/skin_vae_model.py",
        "src/model/tokenrig.py",
    ):
        _patch_skintokens_flash_import(dest / rel)

    for rel in (
        "src/model/tokenrig.py",
        "src/server/spec.py",
    ):
        _force_skintokens_sdpa_attn(dest / rel)

    miche = dest / "src" / "model" / "skin_vae" / "autoencoders" / "miche_transformer_blocks.py"
    if miche.is_file():
        text = miche.read_text(encoding="utf-8")
        if _MICHE_FLASH3_IMPORT in text and "D20: flash-attn skipped" not in text:
            miche.write_text(text.replace(_MICHE_FLASH3_IMPORT, _MICHE_FLASH3_SDPA), encoding="utf-8")

    # Michelangelo only imports flash_attn_interface when use_flash3.is_use; keep a
    # guarded import so an H100+USE_FLASH3 host still falls back without the wheel.
    michelangelo = dest / "src" / "model" / "michelangelo" / "models" / "modules" / "transformer_blocks.py"
    if michelangelo.is_file():
        text = michelangelo.read_text(encoding="utf-8")
        old = (
            "if use_flash3.is_use:\n"
            "    from flash_attn_interface import flash_attn_func\n"
            '    print("use flash attention 3.")\n'
            "else:\n"
            '    print("use flash attention 2.")\n'
        )
        new = (
            "if use_flash3.is_use:\n"
            "    try:\n"
            "        from flash_attn_interface import flash_attn_func\n"
            '        print("use flash attention 3.")\n'
            "    except Exception:\n"
            "        # D20: no flash-attn wheel — force SDPA branch in flash_attention().\n"
            "        use_flash3.set_use(False)\n"
            '        print("use flash attention 2.")\n'
            "else:\n"
            '    print("use flash attention 2.")\n'
        )
        if old in text and "D20: no flash-attn wheel" not in text:
            michelangelo.write_text(text.replace(old, new), encoding="utf-8")


def _patch_qwen3_create_causal_mask_kwargs(text: str) -> str:
    """Rewrite transformers-4-style create_causal_mask kwargs for 5.27.1."""
    patched = text
    old_mask_kwargs = (
        "            mask_kwargs = {\n"
        '                "config": self.config,\n'
        '                "input_embeds": inputs_embeds,\n'
        '                "attention_mask": attention_mask,\n'
        '                "cache_position": cache_position,\n'
        '                "past_key_values": past_key_values,\n'
    )
    new_mask_kwargs = (
        "            mask_kwargs = {\n"
        '                "config": self.config,\n'
        '                "inputs_embeds": inputs_embeds,\n'
        '                "attention_mask": attention_mask,\n'
        '                "past_key_values": past_key_values,\n'
    )
    if old_mask_kwargs in patched:
        patched = patched.replace(old_mask_kwargs, new_mask_kwargs)
    else:
        patched = patched.replace('"input_embeds": inputs_embeds', '"inputs_embeds": inputs_embeds')
        patched = patched.replace(
            '                "cache_position": cache_position,\n'
            '                "past_key_values": past_key_values,\n',
            '                "past_key_values": past_key_values,\n',
        )

    old_direct = (
        "        causal_mask = mask_function(\n"
        "            config=self.config,\n"
        "            input_embeds=inputs_embeds,\n"
        "            attention_mask=attention_mask,\n"
        "            cache_position=cache_position,\n"
        "            past_key_values=past_key_values,\n"
        "            position_ids=text_position_ids,\n"
        "        )"
    )
    new_direct = (
        "        causal_mask = mask_function(\n"
        "            config=self.config,\n"
        "            inputs_embeds=inputs_embeds,\n"
        "            attention_mask=attention_mask,\n"
        "            past_key_values=past_key_values,\n"
        "            position_ids=text_position_ids,\n"
        "        )"
    )
    if old_direct in patched:
        patched = patched.replace(old_direct, new_direct)
    else:
        patched = patched.replace(
            "            input_embeds=inputs_embeds,\n"
            "            attention_mask=attention_mask,\n"
            "            cache_position=cache_position,\n"
            "            past_key_values=past_key_values,\n",
            "            inputs_embeds=inputs_embeds,\n"
            "            attention_mask=attention_mask,\n"
            "            past_key_values=past_key_values,\n",
        )
    return patched


def patch_qwen3_tts_repo(dest: Path) -> None:
    """Qwen3-TTS 0.1.1 targets transformers 4.x; D20 pins transformers 5.27.1."""
    model_py = dest / "qwen_tts" / "core" / "tokenizer_12hz" / "modeling_qwen3_tts_tokenizer_v2.py"
    if model_py.is_file():
        text = model_py.read_text(encoding="utf-8")
        patched = text.replace("@check_model_inputs()", "@check_model_inputs")
        # MimiModel.upsample / decoder_transformer are read-only properties on transformers 5.27.1,
        # but self.decoder is a normal attribute — null it so encoder-only loads ignore Mimi decoder
        # weights and do not leave encoder.decoder.* randomly initialized.
        _decoder_null = (
            "        # D20: upsample/decoder_transformer are read-only properties on transformers 5.x;\n"
            "        # keep decoder=None so TF5 Mimi decoder modules are not expected at load time.\n"
            "        self.decoder = None\n"
        )
        patched = patched.replace(
            "        self.upsample = None\n        self.decoder_transformer = None\n        self.decoder = None\n",
            _decoder_null,
        )
        # Migrate installs that previously dropped all three assignments.
        patched = patched.replace(
            "        # D20: MimiModel.upsample/decoder_* are read-only properties on transformers 5.x\n"
            "        # (encoder-only subclass does not need to null them).\n",
            _decoder_null,
        )
        patched = _patch_qwen3_create_causal_mask_kwargs(patched)
        if patched != text:
            model_py.write_text(patched, encoding="utf-8")

    modeling = dest / "qwen_tts" / "core" / "models" / "modeling_qwen3_tts.py"
    if modeling.is_file():
        text = modeling.read_text(encoding="utf-8")
        # Migrate stale installer edit that mapped default→linear (breaks without rope factor).
        patched = text.replace('self.rope_type = "linear"', 'self.rope_type = "default"')
        patched = _patch_qwen3_create_causal_mask_kwargs(patched)

        # AutoModel.from_pretrained injects _from_auto into kwargs; forwarding into the
        # speech tokenizer re-enters AutoConfig and double-binds the keyword.
        old_speech = (
            "        speech_tokenizer = Qwen3TTSTokenizer.from_pretrained(\n"
            "            speech_tokenizer_dir,\n"
            "            *model_args,\n"
            "            **kwargs,\n"
            "        )"
        )
        new_speech = (
            "        # D20: drop Auto* bookkeeping before nested from_pretrained (transformers 5.27).\n"
            '        kwargs.pop("_from_auto", None)\n'
            '        kwargs.pop("_from_pipeline", None)\n'
            "        speech_tokenizer = Qwen3TTSTokenizer.from_pretrained(\n"
            "            speech_tokenizer_dir,\n"
            "            *model_args,\n"
            "            **kwargs,\n"
            "        )"
        )
        if old_speech in patched and 'kwargs.pop("_from_auto"' not in patched:
            patched = patched.replace(old_speech, new_speech)

        if patched != text:
            modeling.write_text(patched, encoding="utf-8")

    cfg_py = dest / "qwen_tts" / "core" / "models" / "configuration_qwen3_tts.py"
    if cfg_py.is_file():
        text = cfg_py.read_text(encoding="utf-8")
        marker_cp = "        layer_type_validation(self.layer_types)\n        self.num_code_groups = num_code_groups\n"
        insert_cp = (
            marker_cp
            + "        if getattr(self, \"pad_token_id\", None) is None:\n"
            + "            self.pad_token_id = 0\n"
        )
        if marker_cp in text and insert_cp not in text:
            text = text.replace(marker_cp, insert_cp)
        marker_talker = "        self.spk_is_dialect = spk_is_dialect\n"
        insert_talker = (
            marker_talker
            + "        if getattr(self, \"pad_token_id\", None) is None:\n"
            + "            self.pad_token_id = self.codec_pad_id\n"
        )
        if marker_talker in text and insert_talker not in text:
            text = text.replace(marker_talker, insert_talker)
        cfg_py.write_text(text, encoding="utf-8")

    pyproject = dest / "pyproject.toml"
    if pyproject.is_file():
        text = pyproject.read_text(encoding="utf-8")
        text = re.sub(
            r"transformers==4\.57\.3",
            f"transformers>={_D20_TRANSFORMERS_PIN}",
            text,
        )
        text = re.sub(
            r"accelerate==1\.12\.0",
            "accelerate>=1.15.0",
            text,
        )
        pyproject.write_text(text, encoding="utf-8")


def patch_trellis2_repo(dest: Path) -> None:
    """Add sparse ``sdpa`` backend; dense already supports sdpa via ATTN_BACKEND."""
    sparse_cfg = dest / "trellis2" / "modules" / "sparse" / "config.py"
    if sparse_cfg.is_file():
        text = sparse_cfg.read_text(encoding="utf-8")
        old = "env_sparse_attn_backend in ['xformers', 'flash_attn', 'flash_attn_3']"
        new = "env_sparse_attn_backend in ['xformers', 'flash_attn', 'flash_attn_3', 'sdpa']"
        if old in text:
            text = text.replace(old, new)
            sparse_cfg.write_text(text, encoding="utf-8")

    full = dest / "trellis2" / "modules" / "sparse" / "attention" / "full_attn.py"
    if full.is_file():
        text = full.read_text(encoding="utf-8")
        if "_ogs_sparse_sdpa_varlen" not in text:
            # Insert helper after imports
            needle = "from .. import config\n"
            if needle in text:
                text = text.replace(needle, needle + _SPARSE_SDPA_HELPER + "\n", 1)
            old_else = "    else:\n        raise ValueError(f\"Unknown attention module: {config.ATTN}\")"
            sdpa_branch = (
                "    elif config.ATTN == 'sdpa':\n"
                "        if num_all_args == 1:\n"
                "            q, k, v = qkv.unbind(dim=1)\n"
                "            out = _ogs_sparse_sdpa_varlen(q, k, v, q_seqlen, kv_seqlen)\n"
                "        elif num_all_args == 2:\n"
                "            k, v = kv.unbind(dim=1)\n"
                "            out = _ogs_sparse_sdpa_varlen(q, k, v, q_seqlen, kv_seqlen)\n"
                "        else:\n"
                "            out = _ogs_sparse_sdpa_varlen(q, k, v, q_seqlen, kv_seqlen)\n"
                + old_else
            )
            if old_else in text and "config.ATTN == 'sdpa'" not in text:
                text = text.replace(old_else, sdpa_branch)
            full.write_text(text, encoding="utf-8")

    windowed = dest / "trellis2" / "modules" / "sparse" / "attention" / "windowed_attn.py"
    if windowed.is_file():
        text = windowed.read_text(encoding="utf-8")
        if "_ogs_sparse_sdpa_varlen" not in text:
            needle = "from .. import config\n"
            if needle in text:
                text = text.replace(needle, needle + _SPARSE_SDPA_HELPER + "\n", 1)
        if "elif config.ATTN == 'sdpa':\n        attn_func_args = {'seq_lens': seq_lens}" not in text:
            old_flash_args = (
                "    elif config.ATTN == 'flash_attn':\n"
                "        attn_func_args = {\n"
                "            'cu_seqlens': torch.cat([torch.tensor([0], device=tensor.device), torch.cumsum(seq_lens, dim=0)], dim=0).int(),\n"
                "            'max_seqlen': torch.max(seq_lens)\n"
                "        }"
            )
            if old_flash_args in text:
                text = text.replace(
                    old_flash_args,
                    old_flash_args
                    + "\n"
                    + "    elif config.ATTN == 'sdpa':\n"
                    + "        attn_func_args = {'seq_lens': seq_lens}",
                )
        if "out = _ogs_sparse_sdpa_varlen(q, k, v, attn_func_args['seq_lens']" not in text:
            old_self = (
                "    elif config.ATTN == 'flash_attn':\n"
                "        if 'flash_attn' not in globals():\n"
                "            import flash_attn\n"
                "        out = flash_attn.flash_attn_varlen_qkvpacked_func(qkv_feats, **attn_func_args)  # [M, H, C]"
            )
            if old_self in text:
                text = text.replace(
                    old_self,
                    old_self
                    + "\n"
                    + "    elif config.ATTN == 'sdpa':\n"
                    + "        q, k, v = qkv_feats.unbind(dim=1)\n"
                    + "        out = _ogs_sparse_sdpa_varlen(q, k, v, attn_func_args['seq_lens'], attn_func_args['seq_lens'])",
                    1,
                )
        if "out = _ogs_sparse_sdpa_varlen(q_feats, k, v, q_seq_lens, kv_seq_lens)" not in text:
            old_cross = (
                "    elif config.ATTN == 'flash_attn':\n"
                "        if 'flash_attn' not in globals():\n"
                "            import flash_attn\n"
                "        out = flash_attn.flash_attn_varlen_kvpacked_func(q_feats, kv_feats,\n"
                "            cu_seqlens_q=q_attn_func_args['cu_seqlens'], cu_seqlens_k=kv_attn_func_args['cu_seqlens'],\n"
                "            max_seqlen_q=q_attn_func_args['max_seqlen'], max_seqlen_k=kv_attn_func_args['max_seqlen'],\n"
                "        )  # [M, H, C]"
            )
            if old_cross in text:
                text = text.replace(
                    old_cross,
                    old_cross
                    + "\n"
                    + "    elif config.ATTN == 'sdpa':\n"
                    + "        k, v = kv_feats.unbind(dim=1)\n"
                    + "        out = _ogs_sparse_sdpa_varlen(q_feats, k, v, q_seq_lens, kv_seq_lens)",
                    1,
                )
        windowed.write_text(text, encoding="utf-8")


def patch_kimodo_repo(dest: Path) -> None:
    """Kimodo metadata pins transformers 5.1.0 (OSV); D20 finalize installs 5.27.1."""
    pyproject = dest / "pyproject.toml"
    if not pyproject.is_file():
        return
    text = pyproject.read_text(encoding="utf-8")
    text = re.sub(
        r"transformers==5\.1\.0",
        f"transformers>={_D20_TRANSFORMERS_PIN}",
        text,
    )
    pyproject.write_text(text, encoding="utf-8")


def patch_stable_audio3_repo(dest: Path) -> None:
    """Stable Audio 3 pyproject pins torch 2.7.1 (OSV); D20 installs torch 2.14.1+cu126 from stack."""
    pyproject = dest / "pyproject.toml"
    if not pyproject.is_file():
        return
    text = pyproject.read_text(encoding="utf-8")
    text = re.sub(r'"torch==2\.7\.1"', '"torch>=2.14.1"', text)
    text = re.sub(r'"torchaudio==2\.7\.1"', '"torchaudio>=2.11.0"', text)
    pyproject.write_text(text, encoding="utf-8")
