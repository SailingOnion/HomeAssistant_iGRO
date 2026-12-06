"""Select platform for changing plant grow stages directly in Home Assistant."""

from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import (
    CLIMATE_CONTROL_MODES,
    DOMAIN,
    EVENT_STAGE_CHANGED,
    FERTIGATION_MODES,
    GROW_STAGES,
    SIGNAL_ENTITIES_CHANGED,
)
from .coordinator import IGroCoordinator
from .entity import IGroEnvironmentEntity, IGroPlantEntity


class IGroPlantStageSelect(IGroPlantEntity, SelectEntity):
    """Select entity to view and change a plant's grow stage."""

    _attr_name = "Stage"
    _attr_icon = "mdi:sprout"
    _attr_options = list(GROW_STAGES)

    def __init__(self, coordinator: IGroCoordinator, plant_id: str) -> None:
        super().__init__(coordinator, plant_id)
        self._attr_unique_id = f"{DOMAIN}_plant_{plant_id}_stage_select"

    @property
    def current_option(self) -> str | None:
        plant = self._plant
        if plant is None:
            return None
        return plant.get("stage")

    async def async_select_option(self, option: str) -> None:
        """Change the plant's grow stage."""
        await self.coordinator.db.async_set_plant_stage(self._plant_id, option)
        self.hass.bus.async_fire(
            EVENT_STAGE_CHANGED,
            {"plant_id": self._plant_id, "stage": option},
        )
        await self.coordinator.async_request_refresh()


class IGroPlantFertigationModeSelect(IGroPlantEntity, SelectEntity):
    """Select entity to switch a plant's fertigation mode (off / scheduled / moisture_triggered)."""

    _attr_name = "Fertigation Mode"
    _attr_icon = "mdi:water-sync"
    _attr_options = list(FERTIGATION_MODES)

    def __init__(self, coordinator: IGroCoordinator, plant_id: str) -> None:
        super().__init__(coordinator, plant_id)
        self._attr_unique_id = f"{DOMAIN}_plant_{plant_id}_fertigation_mode"

    @property
    def current_option(self) -> str | None:
        plant = self._plant
        if plant is None:
            return None
        sched = plant.get("fertigation") or {}
        return sched.get("mode") or "off"

    async def async_select_option(self, option: str) -> None:
        """Update the plant's fertigation mode."""
        await self.coordinator.db.async_upsert_fertigation_schedule(
            self._plant_id, {"mode": option}
        )
        await self.coordinator.async_request_refresh()


class IGroEnvironmentClimateModeSelect(IGroEnvironmentEntity, SelectEntity):
    """Select entity for an environment's closed-loop climate control mode."""

    _attr_name = "Climate Control Mode"
    _attr_icon = "mdi:thermostat-auto"
    _attr_options = list(CLIMATE_CONTROL_MODES)

    def __init__(self, coordinator: IGroCoordinator, env_id: str) -> None:
        super().__init__(coordinator, env_id)
        self._attr_unique_id = f"{DOMAIN}_env_{env_id}_climate_control_mode"

    @property
    def current_option(self) -> str | None:
        env = self._env
        if env is None:
            return None
        return env.get("climate_control_mode") or "off"

    async def async_select_option(self, option: str) -> None:
        """Change the environment's climate control mode."""
        await self.coordinator.db.async_update_environment(
            self._env_id, {"climate_control_mode": option}
        )
        self.coordinator.climate.clear_state(self._env_id)
        await self.coordinator.async_request_refresh()


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up iGro select entities dynamically."""
    coordinator: IGroCoordinator = hass.data[DOMAIN]["coordinator"]
    tracked_plants: set[str] = set()
    tracked_envs: set[str] = set()

    @callback
    def _sync_entities() -> None:
        data = coordinator.data or {}
        current_plants = set(data.get("plants", {}).keys())
        current_envs = set(data.get("environments", {}).keys())

        new_entities: list[SelectEntity] = []
        for pid in current_plants - tracked_plants:
            new_entities.append(IGroPlantStageSelect(coordinator, pid))
            new_entities.append(IGroPlantFertigationModeSelect(coordinator, pid))
            tracked_plants.add(pid)
        for eid in current_envs - tracked_envs:
            new_entities.append(IGroEnvironmentClimateModeSelect(coordinator, eid))
            tracked_envs.add(eid)
        if new_entities:
            async_add_entities(new_entities)

        removed_plants = tracked_plants - current_plants
        removed_envs = tracked_envs - current_envs
        if removed_plants or removed_envs:
            ent_reg = er.async_get(hass)
            for pid in removed_plants:
                tracked_plants.discard(pid)
                for suffix in ("stage_select", "fertigation_mode"):
                    uid = f"{DOMAIN}_plant_{pid}_{suffix}"
                    if ent_id := ent_reg.async_get_entity_id("select", DOMAIN, uid):
                        ent_reg.async_remove(ent_id)
            for eid in removed_envs:
                tracked_envs.discard(eid)
                uid = f"{DOMAIN}_env_{eid}_climate_control_mode"
                if ent_id := ent_reg.async_get_entity_id("select", DOMAIN, uid):
                    ent_reg.async_remove(ent_id)

    _sync_entities()
    entry.async_on_unload(
        async_dispatcher_connect(hass, SIGNAL_ENTITIES_CHANGED, _sync_entities)
    )
