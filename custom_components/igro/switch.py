"""Switch platform for iGro automated light schedule control."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN, SIGNAL_ENTITIES_CHANGED
from .coordinator import IGroCoordinator
from .entity import IGroEnvironmentEntity


class IGroEnvironmentLightScheduleSwitch(IGroEnvironmentEntity, SwitchEntity):
    """Switch entity to enable/disable an environment's automated light schedule."""

    _attr_name = "Light Schedule"
    _attr_icon = "mdi:lightbulb-auto"

    def __init__(self, coordinator: IGroCoordinator, env_id: str) -> None:
        super().__init__(coordinator, env_id)
        self._attr_unique_id = f"{DOMAIN}_env_{env_id}_light_schedule"

    @property
    def is_on(self) -> bool | None:
        env = self._environment
        if env is None:
            return None
        return bool(env.get("light_schedule_enabled"))

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        env = self._environment
        if env is None:
            return None
        ls = env.get("light_schedule_state") or {}
        return {
            "light_entity_id": env.get("light_entity_id"),
            "light_state": env.get("light_state"),
            "photoperiod": ls.get("photoperiod") or env.get("light_schedule"),
            "on_time": ls.get("on_time") or env.get("light_on_time"),
            "off_time": ls.get("off_time") or env.get("light_off_time"),
            "phase": ls.get("phase"),
            "target_state": ls.get("target_state"),
            "override_active": ls.get("override_active", False),
            "override_mode": ls.get("override_mode"),
            "override_until": ls.get("override_until"),
            "thermal_cutoff_active": ls.get("thermal_cutoff_active", False),
            "auto_stage_flip": bool(env.get("light_auto_stage_flip")),
            "next_transition_at": ls.get("next_transition_at"),
            "next_transition_action": ls.get("next_transition_action"),
        }

    async def async_turn_on(self, **kwargs: Any) -> None:
        """Enable automated light schedule control."""
        await self.coordinator.db.async_set_light_schedule(
            self._env_id, {"light_schedule_enabled": True}
        )
        self.coordinator.clear_light_dispatch_throttle(self._env_id)
        await self.coordinator.async_request_refresh()

    async def async_turn_off(self, **kwargs: Any) -> None:
        """Disable automated light schedule control."""
        await self.coordinator.db.async_set_light_schedule(
            self._env_id, {"light_schedule_enabled": False}
        )
        self.coordinator.clear_light_dispatch_throttle(self._env_id)
        await self.coordinator.async_request_refresh()


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up iGro switch entities dynamically."""
    coordinator: IGroCoordinator = hass.data[DOMAIN]["coordinator"]
    tracked_envs: set[str] = set()

    @callback
    def _sync_entities() -> None:
        data = coordinator.data or {}
        current_envs = set(data.get("environments", {}).keys())

        new_entities: list[SwitchEntity] = []
        for eid in current_envs - tracked_envs:
            new_entities.append(IGroEnvironmentLightScheduleSwitch(coordinator, eid))
            tracked_envs.add(eid)
        if new_entities:
            async_add_entities(new_entities)

        removed = tracked_envs - current_envs
        if removed:
            ent_reg = er.async_get(hass)
            for eid in removed:
                tracked_envs.discard(eid)
                uid = f"{DOMAIN}_env_{eid}_light_schedule"
                if ent_id := ent_reg.async_get_entity_id("switch", DOMAIN, uid):
                    ent_reg.async_remove(ent_id)

    _sync_entities()
    entry.async_on_unload(
        async_dispatcher_connect(hass, SIGNAL_ENTITIES_CHANGED, _sync_entities)
    )
