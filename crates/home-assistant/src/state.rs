use action_engine::{HomeTask, Switch};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    #[default]
    Off,
    /// Nothing answers at the address, for example because the network is not ready yet.
    Waiting,
    Connected,
    NeedsToken,
    WrongToken,
    /// Something else answers, or Home Assistant is older than 2022.4.
    Unsupported,
    /// The certificate of an `https` address is not trusted.
    Certificate,
}

/// Something that the user can choose.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Entity { pub id: String, pub name: String }

/// A followed entity.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Device {
    pub state: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    /// What a sensor measures or guards, for example `door`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub class: Option<String>,
    /// Brightness, volume, position or speed in percent.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<u8>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Snapshot {
    pub phase: Phase,
    /// Keyed by the entity id. Followed entities that Home Assistant does not have are missing.
    pub devices: BTreeMap<String, Device>,
}

/// `light` from `light.desk`.
pub fn domain(entity: &str) -> &str { entity.split_once('.').map_or("", |(domain, _)| domain) }

/// State and attributes of the followed entities, as Home Assistant describes them.
#[derive(Default)]
pub struct Followed(BTreeMap<String, (String, Map<String, Value>)>);

impl Followed {
    /// An event of `subscribe_entities`: `a` adds, `c` changes and `r` removes. `s` is a state and `a` its attributes.
    pub fn event(&mut self, event: &Value) {
        for (id, added) in event["a"].as_object().into_iter().flatten() {
            self.0.insert(id.clone(), (added["s"].as_str().unwrap_or_default().into(), added["a"].as_object().cloned().unwrap_or_default()));
        }
        for (id, change) in event["c"].as_object().into_iter().flatten() {
            let Some((state, attributes)) = self.0.get_mut(id) else { continue };
            if let Some(new) = change["+"]["s"].as_str() { *state = new.into(); }
            for (name, value) in change["+"]["a"].as_object().into_iter().flatten() { attributes.insert(name.clone(), value.clone()); }
            for name in change["-"]["a"].as_array().into_iter().flatten().filter_map(Value::as_str) { attributes.remove(name); }
        }
        for id in event["r"].as_array().into_iter().flatten().filter_map(Value::as_str) { self.0.remove(id); }
    }

    pub fn clear(&mut self) { self.0.clear(); }

    pub fn devices(&self) -> BTreeMap<String, Device> { self.0.iter().map(|(id, (state, attributes))| (id.clone(), device(id, state, attributes))).collect() }
}

fn device(id: &str, state: &str, attributes: &Map<String, Value>) -> Device {
    let text = |name: &str| attributes.get(name).and_then(Value::as_str).map(String::from);
    let number = |name: &str, whole: f64| attributes.get(name).and_then(Value::as_f64).map(|value| (value / whole * 100.0).round().clamp(0.0, 100.0) as u8);
    let level = match domain(id) {
        "light" if state == "off" => Some(0),
        "light" => number("brightness", 255.0),
        "media_player" => number("volume_level", 1.0),
        "cover" | "valve" => number("current_position", 100.0),
        "fan" if state == "off" => Some(0),
        "fan" => number("percentage", 100.0),
        _ => None,
    };
    Device { state: state.into(), name: text("friendly_name").unwrap_or_else(|| id.into()), unit: text("unit_of_measurement"), class: text("device_class"), level }
}

/// From the answer to `get_states`, by name.
pub fn entities(states: &Value) -> Vec<Entity> {
    let mut all: Vec<Entity> = states.as_array().into_iter().flatten().filter_map(|state| {
        let id = state["entity_id"].as_str()?;
        Some(Entity { id: id.into(), name: state["attributes"]["friendly_name"].as_str().unwrap_or(id).into() })
    }).collect();
    all.sort_by_key(|entity| (entity.name.to_lowercase(), entity.id.clone()));
    all
}

/// An action of Home Assistant: `domain`, `service` and its data.
pub type Call = (String, String, Value);

pub fn switch_call(entity: &str, on: Switch) -> Call {
    let own = domain(entity);
    let service = match (own, on) {
        (_, Switch::Toggle) => "toggle",
        ("cover", Switch::On) => "open_cover",
        ("cover", Switch::Off) => "close_cover",
        ("valve", Switch::On) => "open_valve",
        ("valve", Switch::Off) => "close_valve",
        (_, Switch::On) => "turn_on",
        (_, Switch::Off) => "turn_off",
    };
    // A group has no actions of its own.
    let own = if own == "group" { "homeassistant" } else { own };
    (own.into(), service.into(), json!({ "entity_id": entity }))
}

pub fn run_call(entity: &str) -> Call {
    let own = domain(entity);
    let service = match own { "automation" => "trigger", "button" | "input_button" => "press", _ => "turn_on" };
    (own.into(), service.into(), json!({ "entity_id": entity }))
}

pub fn level_call(entity: &str, level: u8) -> Result<Call, String> {
    let (service, name, value) = match domain(entity) {
        "light" if level == 0 => return Ok(switch_call(entity, Switch::Off)),
        "light" => ("turn_on", "brightness_pct", json!(level)),
        "media_player" => ("volume_set", "volume_level", json!(f64::from(level) / 100.0)),
        "cover" => ("set_cover_position", "position", json!(level)),
        "valve" => ("set_valve_position", "position", json!(level)),
        "fan" => ("set_percentage", "percentage", json!(level)),
        _ => return Err(format!("To urządzenie Home Assistant nie ma poziomu do ustawienia: {entity}")),
    };
    Ok((domain(entity).into(), service.into(), json!({ "entity_id": entity, name: value })))
}

/// `None` for a level, which depends on what was sent before.
pub fn call(task: &HomeTask) -> Result<Option<Call>, String> {
    Ok(Some(match task {
        HomeTask::Switch { entity, on } => switch_call(entity, *on),
        HomeTask::Run(entity) => run_call(entity),
        HomeTask::Service { domain, service, data } => {
            let data = if data.trim().is_empty() { json!({}) } else { serde_json::from_str::<Value>(data).ok().filter(Value::is_object).ok_or("Dane akcji Home Assistant nie są poprawnym obiektem JSON.")? };
            (domain.clone(), service.clone(), data)
        }
        HomeTask::Level { .. } => return Ok(None),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_change_only_what_they_name() {
        let mut followed = Followed::default();
        followed.event(&json!({ "a": {
            "light.desk": { "s": "on", "a": { "friendly_name": "Biurko", "brightness": 128 }, "c": "x", "lc": 1.0 },
            "sensor.temp": { "s": "21.4", "a": { "friendly_name": "Salon", "unit_of_measurement": "°C", "device_class": "temperature" } },
            "media_player.tv": { "s": "playing", "a": { "volume_level": 0.35 } },
        } }));
        let devices = followed.devices();
        assert_eq!(devices["light.desk"], Device { state: "on".into(), name: "Biurko".into(), level: Some(50), ..Device::default() });
        assert_eq!((devices["sensor.temp"].unit.as_deref(), devices["sensor.temp"].class.as_deref()), (Some("°C"), Some("temperature")));
        assert_eq!((devices["media_player.tv"].name.as_str(), devices["media_player.tv"].level), ("media_player.tv", Some(35)));
        followed.event(&json!({ "c": { "light.desk": { "+": { "s": "off", "lc": 2.0 }, "-": { "a": ["brightness"] } }, "sensor.temp": { "+": { "s": "21.5" } }, "light.unknown": { "+": { "s": "on" } } }, "r": ["media_player.tv"] }));
        let devices = followed.devices();
        assert_eq!((devices["light.desk"].state.as_str(), devices["light.desk"].level, devices["sensor.temp"].state.as_str(), devices.len()), ("off", Some(0), "21.5", 2));
        assert_eq!(devices["sensor.temp"].name, "Salon");
    }

    #[test]
    fn tasks_become_actions_of_home_assistant() {
        let named = |task: HomeTask| call(&task).map(|call| call.map(|(domain, service, data)| (format!("{domain}.{service}"), data)));
        let switch = |entity: &str, on| named(HomeTask::Switch { entity: entity.into(), on }).unwrap().unwrap().0;
        assert_eq!(switch("light.a", Switch::Toggle), "light.toggle");
        assert_eq!(switch("switch.a", Switch::Off), "switch.turn_off");
        assert_eq!(switch("cover.a", Switch::On), "cover.open_cover");
        assert_eq!(switch("group.a", Switch::On), "homeassistant.turn_on");
        let run = |entity: &str| named(HomeTask::Run(entity.into())).unwrap().unwrap();
        assert_eq!(run("scene.film"), ("scene.turn_on".into(), json!({ "entity_id": "scene.film" })));
        assert_eq!((run("automation.a").0.as_str(), run("input_button.a").0.as_str()), ("automation.trigger", "input_button.press"));
        let service = |data: &str| named(HomeTask::Service { domain: "climate".into(), service: "set_temperature".into(), data: data.into() });
        assert_eq!(service(r#"{"temperature": 21}"#).unwrap().unwrap(), ("climate.set_temperature".into(), json!({ "temperature": 21 })));
        assert_eq!(service(" ").unwrap().unwrap().1, json!({}));
        assert!(service("[1]").is_err() && service("{").is_err());
        assert_eq!(level_call("light.a", 0).unwrap().1, "turn_off");
        assert_eq!(level_call("media_player.a", 35).unwrap().2["volume_level"], 0.35);
        assert!(level_call("switch.a", 5).is_err());
    }

    #[test]
    fn the_list_is_sorted_by_name() {
        let list = entities(&json!([{ "entity_id": "light.b", "attributes": { "friendly_name": "żyrandol" } }, { "entity_id": "switch.a", "attributes": {} }, { "entity_id": "light.a", "attributes": { "friendly_name": "Biurko" } }]));
        assert_eq!(list.iter().map(|entity| entity.name.as_str()).collect::<Vec<_>>(), ["Biurko", "switch.a", "żyrandol"]);
    }
}
