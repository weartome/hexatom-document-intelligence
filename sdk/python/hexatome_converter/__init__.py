"""Thin zero-dependency Python client for Hexatom Universal Document Intelligence.

Calls the single authoritative local Hexatom conversion engine over loopback HTTP
so Python pipelines, Jupyter notebooks, and coding agents receive identical output,
warnings, and SHA-256 provenance without duplicating mapping tables.
"""

from __future__ import annotations

import json
import urllib.request
from dataclasses import dataclass
from typing import Any, Dict, List, Optional


@dataclass
class ConversionResponse:
    id: str
    status: str
    evidence_label: str
    text: str
    extracted_text: str
    warnings: List[Dict[str, Any]]
    metadata: Dict[str, Any]
    raw_payload: Dict[str, Any]


def convert_text(
    source: str,
    source_format: str = "auto",
    legacy_font: str = "auto",
    mode: str = "strict",
    normalize_unicode: bool = True,
    base_url: str = "http://127.0.0.1:3000",
    timeout_seconds: float = 30.0,
) -> ConversionResponse:
    """Convert raw text or RTF deterministically via the local Hexatom server."""
    payload = json.dumps(
        {
            "source": source,
            "sourceFormat": source_format,
            "legacyFont": legacy_font,
            "mode": mode,
            "normalizeUnicode": normalize_unicode,
            "saveHistory": False,
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        f"{base_url.rstrip('/')}/api/convert/text",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout_seconds) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    return ConversionResponse(
        id=data["id"],
        status=data["status"],
        evidence_label=data["evidenceLabel"],
        text=data["convertedText"],
        extracted_text=data["extractedText"],
        warnings=data.get("warnings", []),
        metadata=data.get("metadata", {}),
        raw_payload=data,
    )


def list_profiles(base_url: str = "http://127.0.0.1:3000", timeout_seconds: float = 10.0) -> List[Dict[str, Any]]:
    """Fetch versioned global mapping profiles from the local Hexatom server."""
    with urllib.request.urlopen(f"{base_url.rstrip('/')}/api/mappings", timeout=timeout_seconds) as resp:
        return json.loads(resp.read().decode("utf-8")).get("profiles", [])
