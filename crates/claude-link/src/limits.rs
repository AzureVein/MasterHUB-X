//! How much of the limits of a Claude subscription is used. Only what Claude Code itself tells: in the input of its status line and in the
//! stream of the assistant. Nothing is asked with the account of the user.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Limit {
    /// In percent.
    pub used: f64,
    /// When it starts anew, in milliseconds.
    pub resets: u64,
}

impl Limit {
    pub(crate) fn new(used: f64, resets: f64) -> Self { Self { used: used.clamp(0.0, 100.0), resets: milliseconds(resets) } }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Limits { pub hours: Option<Limit>, pub week: Option<Limit> }

/// Some programs count in seconds and some in milliseconds.
fn milliseconds(time: f64) -> u64 { if time < 100_000_000_000.0 { (time * 1000.0) as u64 } else { time as u64 } }

impl Limits {
    /// From the input of the status line: `rate_limits.five_hour.used_percentage` and `resets_at`.
    pub fn of_status(input: &Value) -> Self {
        let read = |name: &str| {
            let limit = &input["rate_limits"][name];
            Some(Limit { used: limit["used_percentage"].as_f64()?.clamp(0.0, 100.0), resets: milliseconds(limit["resets_at"].as_f64()?) })
        };
        Self { hours: read("five_hour"), week: read("seven_day") }
    }

    /// From `rate_limit_event` in the stream (`SDKRateLimitInfo`). The use is a part of one, and it is there only when Claude tells it.
    pub fn of_event(line: &Value) -> Self {
        if line["type"] != "rate_limit_event" { return Self::default(); }
        let info = &line["rate_limit_info"];
        let used = if info["status"] == "rejected" { Some(100.0) } else { info["utilization"].as_f64().map(|used| if used <= 1.0 { used * 100.0 } else { used }) };
        let limit = used.zip(info["resetsAt"].as_f64()).map(|(used, resets)| Limit { used: used.clamp(0.0, 100.0), resets: milliseconds(resets) });
        match info["rateLimitType"].as_str() {
            Some("five_hour") => Self { hours: limit, week: None },
            Some("seven_day") => Self { hours: None, week: limit },
            _ => Self::default(),
        }
    }

    /// Takes what is known now, and drops what has started anew. True when something has changed.
    pub fn learn(&mut self, new: Self, now: u64) -> bool {
        let before = *self;
        let fresh = |new: Option<Limit>, old: Option<Limit>| new.or(old).filter(|limit| limit.resets > now);
        *self = Self { hours: fresh(new.hours, self.hours), week: fresh(new.week, self.week) };
        *self != before
    }

    /// The status line itself. It has only ASCII, because it goes through the shell of the user.
    pub fn line(&self) -> String {
        [("5h", self.hours), ("7d", self.week)].into_iter().filter_map(|(name, limit)| limit.map(|limit| format!("{name} {:.0}%", limit.used))).collect::<Vec<_>>().join(" | ")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn limits_come_from_the_status_line() {
        let read = Limits::of_status(&json!({ "rate_limits": { "five_hour": { "used_percentage": 23.5, "resets_at": 1_738_425_600 }, "seven_day": { "used_percentage": 41.2, "resets_at": 1_738_857_600 } } }));
        assert_eq!(read.hours, Some(Limit { used: 23.5, resets: 1_738_425_600_000 }));
        assert_eq!(read.line(), "5h 24% | 7d 41%");
        assert_eq!(Limits::of_status(&json!({ "model": {} })), Limits::default());
        assert_eq!(Limits::default().line(), "");
    }

    #[test]
    fn limits_come_from_the_stream() {
        let event = |info: Value| Limits::of_event(&json!({ "type": "rate_limit_event", "rate_limit_info": info }));
        assert_eq!(event(json!({ "status": "allowed_warning", "rateLimitType": "seven_day", "utilization": 0.8, "resetsAt": 1_738_425_600 })).week, Some(Limit { used: 80.0, resets: 1_738_425_600_000 }));
        assert_eq!(event(json!({ "status": "rejected", "rateLimitType": "five_hour", "resetsAt": 1_738_425_600_000_u64 })).hours, Some(Limit { used: 100.0, resets: 1_738_425_600_000 }));
        assert_eq!(event(json!({ "status": "allowed", "rateLimitType": "five_hour", "resetsAt": 1 })), Limits::default(), "without the use there is nothing to show");
        assert_eq!(event(json!({ "status": "rejected", "rateLimitType": "overage", "resetsAt": 1 })), Limits::default());
    }

    #[test]
    fn a_limit_ends_with_its_time() {
        let limit = |used, resets| Some(Limit { used, resets });
        let mut known = Limits::default();
        assert!(known.learn(Limits { hours: limit(10.0, 100), week: limit(5.0, 900) }, 1));
        assert!(!known.learn(Limits::default(), 2));
        assert!(known.learn(Limits { hours: limit(20.0, 100), week: None }, 3) && known.week == limit(5.0, 900));
        assert!(known.learn(Limits::default(), 100) && known.hours.is_none() && known.week.is_some());
    }
}
