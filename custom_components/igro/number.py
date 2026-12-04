"""Number platform for per-plant fertigation feeds/day and shot duration."""

from __future__ import annotations

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, UnitOfTemperature, UnitOfTime
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN, SIGNAL_ENTITIES_CHANGED
from .coordinator import IGroCoordinator
from .entity import IGroEnvironmentEntity, IGroPlantEntity


class IGroPlantFeedsPerDayNumber(IGroPlantEntity, NumberEntity):
    """Number entity controlling automated fertigation feeds per day."""

    _attr_name = "Feeds Per Day"
    _attr_icon = "mdi:counter"
    _attr_native_min_value = 1
    _attr_native_max_value = 24
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: IGroCoordinator, plant_id: str) -> None:
        super().__init__(coordinator, plant_id)
        self._attr_unique_id = f"{DOMAIN}_plant_{plant_id}_feeds_per_day"

    @property
    def native_value(self) -> float | None:
        plant = self._plant
        if plant is None:
            return None
        sched = plant.get("fertigation") or {}
        return float(sched.get("feeds_per_day") or 4)

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.db.async_upsert_fertigation_schedule(
            self._plant_id, {"feeds_per_day": int(round(value))}
        )
        await self.coordinator.async_request_refresh()


class IGroPlantShotDurationNumber(IGroPlantEntity, NumberEntity):
    """Number entity controlling automated fertigation shot duration in seconds."""

    _attr_name = "Feed Shot Duration"
    _attr_icon = "mdi:timer-outline"
    _attr_native_unit_of_measurement = UnitOfTime.SECONDS
    _attr_native_min_value = 1
    _attr_native_max_value = 300
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: IGroCoordinator, plant_id: str) -> None:
        super().__init__(coordinator, plant_id)
        self._attr_unique_id = f"{DOMAIN}_plant_{plant_id}_shot_duration_s"

    @property
    def native_value(self) -> float | None:
        plant = self._plant
        if plant is None:
            return None
        sched = plant.get("fertigation") or {}
        return float(sched.get("shot_duration_s") or 15.0)

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.db.async_upsert_fertigation_schedule(
            self._plant_id, {"shot_duration_s": float(value)}
        )
        await self.coordinator.async_request_refresh()


class IGroEnvironmentTargetVpdNumber(IGroEnvironmentEntity, NumberEntity):
    """Number entity for an environment's active target Leaf VPD (kPa)."""

    _attr_name = "Target VPD"
    _attr_icon = "mdi:water-thermometer"
    _attr_native_unit_of_measurement = "kPa"
    _attr_native_min_value = 0.2
    _attr_native_max_value = 2.5
    _attr_native_step = 0.05
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: IGroCoordinator, env_id: str) -> None:
        super().__init__(coordinator, env_id)
        self._attr_unique_id = f"{DOMAIN}_env_{env_id}_target_vpd"

    @property
    def native_value(self) -> float | None:
        env = self._env
        if env is None:
            return None
        cs = env.get("climate_state") or {}
        val = cs.get("target_vpd")
        return float(val) if val is not None else None

    async def async_set_native_value(self, value: float) -> None:
        env = self._env or {}
        phase = (env.get("climate_state") or {}).get("phase", "day")
        col = "night_vpd_target" if phase == "night" else "day_vpd_target"
        await self.coordinator.db.async_update_environment(
            self._env_id, {col: round(float(value), 2)}
        )
        self.coordinator.climate.clear_state(self._env_id)
        await self.coordinator.async_request_refresh()


class IGroEnvironmentTargetTempNumber(IGroEnvironmentEntity, NumberEntity):
    """Number entity for an environment's active target temperature (°C)."""

    _attr_name = "Target Temperature"
    _attr_icon = "mdi:thermometer"
    _attr_native_unit_of_measurement = UnitOfTemperature.CELSIUS
    _attr_native_min_value = 10.0
    _attr_native_max_value = 38.0
    _attr_native_step = 0.5
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: IGroCoordinator, env_id: str) -> None:
        super().__init__(coordinator, env_id)
        self._attr_unique_id = f"{DOMAIN}_env_{env_id}_target_temp"

    @property
    def native_value(self) -> float | None:
        env = self._env
        if env is None:
            return None
        cs = env.get("climate_state") or {}
        val = cs.get("target_temp_c")
        return float(val) if val is not None else None

    async def async_set_native_value(self, value: float) -> None:
        env = self._env or {}
        phase = (env.get("climate_state") or {}).get("phase", "day")
        col = "night_temp_target_c" if phase == "night" else "day_temp_target_c"
        await self.coordinator.db.async_update_environment(
            self._env_id, {col: round(float(value), 1)}
        )
        self.coordinator.climate.clear_state(self._env_id)
        await self.coordinator.async_request_refresh()


class IGroEnvironmentTargetHumidityNumber(IGroEnvironmentEntity, NumberEntity):
    """Number entity for an environment's active target humidity (%)."""

    _attr_name = "Target Humidity"
    _attr_icon = "mdi:water-percent"
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_native_min_value = 20.0
    _attr_native_max_value = 90.0
    _attr_native_step = 1.0
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: IGroCoordinator, env_id: str) -> None:
        super().__init__(coordinator, env_id)
        self._attr_unique_id = f"{DOMAIN}_env_{env_id}_target_humidity"

    @property
    def native_value(self) -> float | None:
        env = self._env
        if env is None:
            return None
        cs = env.get("climate_state") or {}
        val = cs.get("target_rh")
        return float(val) if val is not None else None

    async def async_set_native_value(self, value: float) -> None:
        env = self._env or {}
        phase = (env.get("climate_state") or {}).get("phase", "day")
        col = "night_humidity_target" if phase == "night" else "day_humidity_target"
        await self.coordinator.db.async_update_environment(
            self._env_id, {col: round(float(value), 1)}
        )
        self.coordinator.climate.clear_state(self._env_id)
        await self.coordinator.async_request_refresh()


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up iGro number entities dynamically."""
    coordinator: IGroCoordinator = hass.data[DOMAIN]["coordinator"]
    tracked_plants: set[str] = set()
    tracked_envs: set[str] = set()

    @callback
    def _sync_entities() -> None:
        data = coordinator.data or {}
        current_plants = set(data.get("plants", {}).keys())
        current_envs = set(data.get("environments", {}).keys())

        new_entities: list[NumberEntity] = []
        for pid in current_plants - tracked_plants:
            new_entities.append(IGroPlantFeedsPerDayNumber(coordinator, pid))
            new_entities.append(IGroPlantShotDurationNumber(coordinator, pid))
            tracked_plants.add(pid)
        for eid in current_envs - tracked_envs:
            new_entities.append(IGroEnvironmentTargetVpdNumber(coordinator, eid))
            new_entities.append(IGroEnvironmentTargetTempNumber(coordinator, eid))
            new_entities.append(IGroEnvironmentTargetHumidityNumber(coordinator, eid))
            tracked_envs.add(eid)

        if new_entities:
            async_add_entities(new_entities)

        removed_plants = tracked_plants - current_plants
        removed_envs = tracked_envs - current_envs
        if removed_plants or removed_envs:
            ent_reg = er.async_get(hass)
            for pid in removed_plants:
                tracked_plants.discard(pid)
                for suffix in ("feeds_per_day", "shot_duration_s"):
                    uid = f"{DOMAIN}_plant_{pid}_{suffix}"
                    if ent_id := ent_reg.async_get_entity_id("number", DOMAIN, uid):
                        ent_reg.async_remove(ent_id)
            for eid in removed_envs:
                tracked_envs.discard(eid)
                for suffix in ("target_vpd", "target_temp", "target_humidity"):
                    uid = f"{DOMAIN}_env_{eid}_{suffix}"
                    if ent_id := ent_reg.async_get_entity_id("number", DOMAIN, uid):
                        ent_reg.async_remove(ent_id)

    _sync_entities()
    entry.async_on_unload(
        async_dispatcher_connect(hass, SIGNAL_ENTITIES_CHANGED, _sync_entities)
    )
