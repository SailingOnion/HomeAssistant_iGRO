"""Regression tests for immediate UI refresh (#36) and dropdown label casing (#39)."""

from __future__ import annotations

from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1] / "custom_components" / "igro"


def test_no_debounced_refresh_in_mutation_handlers() -> None:
    """Mutation endpoints, services, and entities must use immediate async_refresh (Issue #36)."""
    for filename in (
        "websocket_api.py",
        "http_api.py",
        "services.py",
        "fertigation.py",
        "button.py",
        "number.py",
        "select.py",
        "switch.py",
        "todo.py",
    ):
        text = (ROOT / filename).read_text(encoding="utf-8")
        assert "async_request_refresh" not in text, (
            f"{filename} still calls debounced async_request_refresh()"
        )

    ws_text = (ROOT / "websocket_api.py").read_text(encoding="utf-8")
    assert "ws_subscribe_updates" in ws_text
    assert 'f"{DOMAIN}/subscribe"' in ws_text

    # Reservoir create/delete must notify structure changed for dynamic HA entities
    for fn_name in ("ws_create_reservoir", "ws_delete_reservoir"):
        match = re.search(
            rf"async def {fn_name}\(.*?(?=\n@websocket_api|\Z)",
            ws_text,
            flags=re.DOTALL,
        )
        assert match is not None
        assert "async_notify_structure_changed" in match.group(0)


def test_frontend_dropdown_labels_and_live_refresh() -> None:
    """Dropdown options use sentence-case formatOptionLabel (#39) and live poll re-renders (#36)."""
    api_js = (ROOT / "frontend" / "api.js").read_text(encoding="utf-8")
    modals_js = (ROOT / "frontend" / "modals.js").read_text(encoding="utf-8")
    panel_js = (ROOT / "frontend" / "igro-panel.js").read_text(encoding="utf-8")

    assert "export function formatOptionLabel" in api_js
    assert "subscribeUpdates(" in api_js
    assert "formatOptionLabel" in modals_js
    assert 'replace("_", " ")</option>' not in modals_js
    assert "v.toUpperCase()</option>" not in modals_js
    assert ">${s}</option>" not in modals_js

    # Background poll must render updates and subscribe to live coordinator pushes
    assert "_startLiveSubscription" in panel_js
    assert "this._refreshState(false)" not in panel_js.split("connectedCallback()")[1].split(
        "disconnectedCallback()"
    )[0]
