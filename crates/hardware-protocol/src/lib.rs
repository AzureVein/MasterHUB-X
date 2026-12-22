#![forbid(unsafe_code)]

use std::fmt;

pub mod output;

/// Known Cooler Master MasterHUB modules identified by VID/PID.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum DeviceKind {
    Base4x6,
    Keys15Ips,
    Faders5,
    Knobs3,
    DialIps,
    Roller2,
    Unknown { vendor_id: u16, product_id: u16 },
}

impl DeviceKind {
    pub fn from_vid_pid(vendor_id: u16, product_id: u16) -> Self {
        match (vendor_id, product_id) {
            (0x2516, 0x01F6) => Self::Base4x6,
            (0x2516, 0x01FE) => Self::Keys15Ips,
            (0x2516, 0x0200) => Self::Faders5,
            (0x2516, 0x0202) => Self::Knobs3,
            (0x2516, 0x0206) => Self::DialIps,
            (0x2516, 0x0204) => Self::Roller2,
            _ => Self::Unknown { vendor_id, product_id },
        }
    }

    pub fn expected_report_id(self) -> Option<u8> {
        match self {
            Self::Unknown { .. } => None,
            _ => Some(0x01),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ControlId {
    Button(u8),
    Fader(u8),
    /// Cooler Master protocol knob ID. The M003K reports IDs in order 1, 2, 0.
    Knob(u8),
    /// Push switch integrated into one of the three M003K encoders.
    KnobButton(u8),
    DialRotation,
    DialButton,
    /// 1 is the left roller, 2 the right one.
    Roller(u8),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RotationDirection {
    Clockwise,
    CounterClockwise,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EventKind {
    ButtonPressed,
    ButtonReleased,
    FaderValueChanged {
        previous: Option<u8>,
        value: u8,
    },
    /// One M003K encoder detent. A fresh event is emitted for every active
    /// input report; 0xFF means that the knob has no event in this report.
    KnobRotated {
        direction: RotationDirection,
        raw_direction: u8,
    },
    /// A dial rotation packet. The hardware's raw direction byte is preserved;
    /// its clockwise/counter-clockwise polarity remains to be verified.
    DialRotated {
        raw_direction: u8,
    },
    DialButtonPressed,
    DialButtonReleased,
    /// One detent of the Dual Roller.
    RollerRotated { up: bool },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HardwareEvent {
    pub device: DeviceKind,
    pub control: ControlId,
    pub kind: EventKind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecodeError {
    UnknownDevice,
    WrongReportId { expected: u8, actual: u8 },
    ReportTooShort { minimum: usize, actual: usize },
}

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownDevice => write!(f, "unknown device: no protocol decoder registered"),
            Self::WrongReportId { expected, actual } => {
                write!(f, "wrong HID report ID: expected 0x{expected:02X}, got 0x{actual:02X}")
            }
            Self::ReportTooShort { minimum, actual } => {
                write!(f, "HID report too short: need at least {minimum} bytes, got {actual}")
            }
        }
    }
}

impl std::error::Error for DecodeError {}

#[derive(Debug, Default)]
pub struct ProtocolDecoder {
    key_states: [Option<bool>; 15],
    fader_values: [Option<u8>; 5],
    dial_button: Option<bool>,
    knob_button_states: [Option<bool>; 3],
}

impl ProtocolDecoder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn decode(
        &mut self,
        device: DeviceKind,
        report: &[u8],
    ) -> Result<Vec<HardwareEvent>, DecodeError> {
        if matches!(device, DeviceKind::Unknown { .. } | DeviceKind::Base4x6) {
            return if matches!(device, DeviceKind::Base4x6) {
                Ok(Vec::new())
            } else {
                Err(DecodeError::UnknownDevice)
            };
        }

        let minimum = match device {
            DeviceKind::Keys15Ips => 21,
            DeviceKind::Faders5 => 11,
            DeviceKind::Knobs3 => 9,
            DeviceKind::DialIps => 7,
            DeviceKind::Roller2 => 8,
            DeviceKind::Base4x6 | DeviceKind::Unknown { .. } => unreachable!(),
        };

        if report.len() < minimum {
            return Err(DecodeError::ReportTooShort {
                minimum,
                actual: report.len(),
            });
        }

        let actual_id = report[0];
        if actual_id != 0x01 {
            return Err(DecodeError::WrongReportId {
                expected: 0x01,
                actual: actual_id,
            });
        }

        let mut events = Vec::new();

        match device {
            DeviceKind::Keys15Ips => {
                for index in 0..15 {
                    let raw = report[6 + index];
                    if raw > 1 {
                        continue;
                    }
                    let pressed = raw == 1;
                    let previous = self.key_states[index];
                    self.key_states[index] = Some(pressed);

                    match previous {
                        Some(old) if old != pressed => events.push(HardwareEvent {
                            device,
                            control: ControlId::Button((index + 1) as u8),
                            kind: if pressed {
                                EventKind::ButtonPressed
                            } else {
                                EventKind::ButtonReleased
                            },
                        }),
                        None if pressed => events.push(HardwareEvent {
                            device,
                            control: ControlId::Button((index + 1) as u8),
                            kind: EventKind::ButtonPressed,
                        }),
                        _ => {}
                    }
                }
            }
            DeviceKind::Faders5 => {
                for index in 0..5 {
                    let value = report[6 + index];
                    if value > 100 {
                        continue;
                    }
                    let previous = self.fader_values[index];
                    if previous != Some(value) {
                        self.fader_values[index] = Some(value);
                        events.push(HardwareEvent {
                            device,
                            control: ControlId::Fader((index + 1) as u8),
                            kind: EventKind::FaderValueChanged { previous, value },
                        });
                    }
                }
            }
            DeviceKind::Knobs3 => {
                // M003K frames use: 01 2A 05 00 00 03 [knob-1] [knob-2] [knob-0].
                // Each active byte is a per-detent direction: 01 = clockwise,
                // 00 = counter-clockwise, FF = no event for that knob.
                if report[1] != 0x2A {
                    return Ok(events);
                }

                let payload_len = u16::from_le_bytes([report[2], report[3]]) as usize;
                let payload_end = 4 + payload_len;
                if payload_end > report.len() {
                    return Err(DecodeError::ReportTooShort {
                        minimum: payload_end,
                        actual: report.len(),
                    });
                }

                let payload = &report[4..payload_end];
                if payload.len() != 5 {
                    return Ok(events);
                }

                // Wire order is protocol knob IDs 1, 2, 0 (not 1, 2, 3).
                const PROTOCOL_KNOB_IDS: [u8; 3] = [1, 2, 0];

                match (payload[0], payload[1]) {
                    // Rotation frame: 00 03 followed by one detent direction per knob.
                    (0x00, 0x03) => {
                        for (slot, raw_direction) in payload[2..5].iter().copied().enumerate() {
                            let direction = match raw_direction {
                                0x01 => RotationDirection::Clockwise,
                                0x00 => RotationDirection::CounterClockwise,
                                0xFF => continue,
                                _ => continue,
                            };

                            // This is an edge/event protocol, not an absolute state.
                            // Do not suppress consecutive identical reports: each is a detent.
                            events.push(HardwareEvent {
                                device,
                                control: ControlId::Knob(PROTOCOL_KNOB_IDS[slot]),
                                kind: EventKind::KnobRotated {
                                    direction,
                                    raw_direction,
                                },
                            });
                        }
                    }
                    // Push-button frame: 03 03 followed by three 0/1 button states.
                    (0x03, 0x03) => {
                        for (slot, raw_state) in payload[2..5].iter().copied().enumerate() {
                            if raw_state > 1 {
                                continue;
                            }
                            let pressed = raw_state == 1;
                            let previous = self.knob_button_states[slot];
                            self.knob_button_states[slot] = Some(pressed);
                            match previous {
                                Some(old) if old != pressed => events.push(HardwareEvent {
                                    device,
                                    control: ControlId::KnobButton(PROTOCOL_KNOB_IDS[slot]),
                                    kind: if pressed {
                                        EventKind::ButtonPressed
                                    } else {
                                        EventKind::ButtonReleased
                                    },
                                }),
                                None if pressed => events.push(HardwareEvent {
                                    device,
                                    control: ControlId::KnobButton(PROTOCOL_KNOB_IDS[slot]),
                                    kind: EventKind::ButtonPressed,
                                }),
                                _ => {}
                            }
                        }
                    }
                    _ => {}
                }
            }
            DeviceKind::DialIps => {
                // MasterHUB input reports use:
                // [Report ID, channel, payload length (LE u16), payload...]
                // The IPS dial uses channel 0x44.
                if report[1] != 0x44 {
                    return Ok(events);
                }

                let payload_len = u16::from_le_bytes([report[2], report[3]]) as usize;
                let payload_end = 4 + payload_len;
                if payload_end > report.len() {
                    return Err(DecodeError::ReportTooShort {
                        minimum: payload_end,
                        actual: report.len(),
                    });
                }

                let payload = &report[4..payload_end];
                if payload.len() != 3 || payload[1] != 0x01 || payload[2] > 1 {
                    return Ok(events);
                }

                match payload[0] {
                    // One dial-turn message per report. Keep direction raw until
                    // clockwise/counter-clockwise polarity has been verified.
                    0x03 => events.push(HardwareEvent {
                        device,
                        control: ControlId::DialRotation,
                        kind: EventKind::DialRotated {
                            raw_direction: payload[2],
                        },
                    }),
                    // Dial push: 04 01 01 = pressed, 04 01 00 = released.
                    0x04 => {
                        let pressed = payload[2] == 1;
                        let previous = self.dial_button;
                        self.dial_button = Some(pressed);
                        match previous {
                            Some(old) if old != pressed => events.push(HardwareEvent {
                                device,
                                control: ControlId::DialButton,
                                kind: if pressed {
                                    EventKind::DialButtonPressed
                                } else {
                                    EventKind::DialButtonReleased
                                },
                            }),
                            None if pressed => events.push(HardwareEvent {
                                device,
                                control: ControlId::DialButton,
                                kind: EventKind::DialButtonPressed,
                            }),
                            _ => {}
                        }
                    }
                    _ => {}
                }
            }
            DeviceKind::Roller2 => {
                // 01 2A 04 00 01 02 [right] [left]: 00 = up, 01 = down, FF = not moved.
                // Every report is one detent, so equal reports in a row all count.
                if report[1..6] == [0x2A, 0x04, 0x00, 0x01, 0x02] {
                    for (roller, raw) in [(1, report[7]), (2, report[6])] {
                        if raw <= 1 {
                            events.push(HardwareEvent {
                                device,
                                control: ControlId::Roller(roller),
                                kind: EventKind::RollerRotated { up: raw == 0 },
                            });
                        }
                    }
                }
            }
            DeviceKind::Base4x6 | DeviceKind::Unknown { .. } => unreachable!(),
        }

        Ok(events)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report() -> [u8; 64] {
        let mut data = [0u8; 64];
        data[0] = 0x01;
        data
    }

    /// Reports recorded from a real module (examples/roller_probe.rs).
    #[test]
    fn roller_reports_side_and_direction() {
        let decode = |right: u8, left: u8| {
            let mut report = [0; 64];
            report[..8].copy_from_slice(&[0x01, 0x2A, 0x04, 0x00, 0x01, 0x02, right, left]);
            let events = ProtocolDecoder::new().decode(DeviceKind::from_vid_pid(0x2516, 0x0204), &report).unwrap();
            events.into_iter().map(|event| (event.control, event.kind)).collect::<Vec<_>>()
        };
        let (up, down) = (EventKind::RollerRotated { up: true }, EventKind::RollerRotated { up: false });
        assert_eq!(decode(0xFF, 0x00), [(ControlId::Roller(1), up.clone())]);
        assert_eq!(decode(0xFF, 0x01), [(ControlId::Roller(1), down.clone())]);
        assert_eq!(decode(0x00, 0xFF), [(ControlId::Roller(2), up.clone())]);
        assert_eq!(decode(0x01, 0xFF), [(ControlId::Roller(2), down.clone())]);
        assert_eq!(decode(0x01, 0x00), [(ControlId::Roller(1), up), (ControlId::Roller(2), down)]);
        assert_eq!(decode(0xFF, 0xFF), []);
    }

    #[test]
    fn maps_vid_pid_to_device_kind() {
        assert_eq!(DeviceKind::from_vid_pid(0x2516, 0x01FE), DeviceKind::Keys15Ips);
        assert_eq!(DeviceKind::from_vid_pid(0x2516, 0x0200), DeviceKind::Faders5);
        assert_eq!(DeviceKind::from_vid_pid(0xFFFF, 0xFFFF),
            DeviceKind::Unknown { vendor_id: 0xFFFF, product_id: 0xFFFF });
    }

    #[test]
    fn decodes_button_press_and_release_without_repeating_held_state() {
        let mut decoder = ProtocolDecoder::new();
        let mut data = report();
        data[6] = 1;

        let pressed = decoder.decode(DeviceKind::Keys15Ips, &data).unwrap();
        assert_eq!(pressed.len(), 1);
        assert_eq!(pressed[0].control, ControlId::Button(1));
        assert_eq!(pressed[0].kind, EventKind::ButtonPressed);

        assert!(decoder.decode(DeviceKind::Keys15Ips, &data).unwrap().is_empty());

        data[6] = 0;
        let released = decoder.decode(DeviceKind::Keys15Ips, &data).unwrap();
        assert_eq!(released.len(), 1);
        assert_eq!(released[0].kind, EventKind::ButtonReleased);
    }

    #[test]
    fn decodes_all_fifteen_ips_buttons_from_report_slots_six_through_twenty() {
        let mut decoder = ProtocolDecoder::new();
        let mut data = report();
        for index in 0..15 {
            data[6 + index] = 1;
        }

        let pressed = decoder.decode(DeviceKind::Keys15Ips, &data).unwrap();
        assert_eq!(pressed.len(), 15);
        for (index, event) in pressed.iter().enumerate() {
            assert_eq!(event.control, ControlId::Button((index + 1) as u8));
            assert_eq!(event.kind, EventKind::ButtonPressed);
        }

        for index in 0..15 {
            data[6 + index] = 0;
        }
        let released = decoder.decode(DeviceKind::Keys15Ips, &data).unwrap();
        assert_eq!(released.len(), 15);
        for event in released {
            assert_eq!(event.kind, EventKind::ButtonReleased);
        }
    }

    #[test]
    fn decodes_all_five_faders_and_ignores_out_of_range_values() {
        let mut decoder = ProtocolDecoder::new();
        let mut data = report();
        data[6..11].copy_from_slice(&[0, 25, 50, 75, 100]);

        let events = decoder.decode(DeviceKind::Faders5, &data).unwrap();
        assert_eq!(events.len(), 5);
        assert_eq!(events[4].control, ControlId::Fader(5));
        assert_eq!(events[4].kind, EventKind::FaderValueChanged {
            previous: None, value: 100
        });

        data[6] = 255;
        assert!(decoder.decode(DeviceKind::Faders5, &data).unwrap().is_empty());
    }

    fn knob_frame(values: [u8; 3]) -> [u8; 64] {
        let mut data = report();
        data[1] = 0x2A;
        data[2] = 0x05;
        data[3] = 0x00;
        data[4] = 0x00;
        data[5] = 0x03;
        data[6..9].copy_from_slice(&values);
        data
    }

    fn knob_button_frame(values: [u8; 3]) -> [u8; 64] {
        let mut data = report();
        data[1] = 0x2A;
        data[2] = 0x05;
        data[3] = 0x00;
        data[4] = 0x03;
        data[5] = 0x03;
        data[6..9].copy_from_slice(&values);
        data
    }

    #[test]
    fn decodes_three_knob_push_buttons_as_press_and_release_edges() {
        let mut decoder = ProtocolDecoder::new();

        let pressed_top = decoder.decode(DeviceKind::Knobs3, &knob_button_frame([1, 0, 0])).unwrap();
        assert_eq!(pressed_top.len(), 1);
        assert_eq!(pressed_top[0].control, ControlId::KnobButton(1));
        assert_eq!(pressed_top[0].kind, EventKind::ButtonPressed);

        // Repeated held-state reports must not create duplicate press events.
        assert!(decoder.decode(DeviceKind::Knobs3, &knob_button_frame([1, 0, 0])).unwrap().is_empty());

        let released_top = decoder.decode(DeviceKind::Knobs3, &knob_button_frame([0, 0, 0])).unwrap();
        assert_eq!(released_top.len(), 1);
        assert_eq!(released_top[0].control, ControlId::KnobButton(1));
        assert_eq!(released_top[0].kind, EventKind::ButtonReleased);

        let pressed_lower_left = decoder.decode(DeviceKind::Knobs3, &knob_button_frame([0, 1, 0])).unwrap();
        assert_eq!(pressed_lower_left.len(), 1);
        assert_eq!(pressed_lower_left[0].control, ControlId::KnobButton(2));
        assert_eq!(pressed_lower_left[0].kind, EventKind::ButtonPressed);

        let pressed_lower_right = decoder.decode(DeviceKind::Knobs3, &knob_button_frame([0, 0, 1])).unwrap();
        assert_eq!(pressed_lower_right.len(), 2);
        assert!(pressed_lower_right.iter().any(|e| e.control == ControlId::KnobButton(0) && e.kind == EventKind::ButtonPressed));
        assert!(pressed_lower_right.iter().any(|e| e.control == ControlId::KnobButton(2) && e.kind == EventKind::ButtonReleased));
    }

    #[test]
    fn emits_one_clockwise_event_for_every_repeated_knob_report() {
        let mut decoder = ProtocolDecoder::new();
        let data = knob_frame([0x01, 0xFF, 0xFF]);

        for _ in 0..5 {
            let events = decoder.decode(DeviceKind::Knobs3, &data).unwrap();
            assert_eq!(events.len(), 1);
            assert_eq!(events[0].control, ControlId::Knob(1));
            assert_eq!(events[0].kind, EventKind::KnobRotated {
                direction: RotationDirection::Clockwise,
                raw_direction: 0x01,
            });
        }
    }

    #[test]
    fn decodes_counter_clockwise_and_protocol_knob_order_1_2_0() {
        let mut decoder = ProtocolDecoder::new();

        let counter_clockwise = decoder
            .decode(DeviceKind::Knobs3, &knob_frame([0x00, 0xFF, 0xFF]))
            .unwrap();
        assert_eq!(counter_clockwise.len(), 1);
        assert_eq!(counter_clockwise[0].control, ControlId::Knob(1));
        assert_eq!(counter_clockwise[0].kind, EventKind::KnobRotated {
            direction: RotationDirection::CounterClockwise,
            raw_direction: 0x00,
        });

        let second_protocol_knob = decoder
            .decode(DeviceKind::Knobs3, &knob_frame([0xFF, 0x01, 0xFF]))
            .unwrap();
        assert_eq!(second_protocol_knob.len(), 1);
        assert_eq!(second_protocol_knob[0].control, ControlId::Knob(2));

        let zero_protocol_knob = decoder
            .decode(DeviceKind::Knobs3, &knob_frame([0xFF, 0xFF, 0x01]))
            .unwrap();
        assert_eq!(zero_protocol_knob.len(), 1);
        assert_eq!(zero_protocol_knob[0].control, ControlId::Knob(0));
    }

    #[test]
    fn ignores_knob_idle_unknown_values_and_unrelated_frames() {
        let mut decoder = ProtocolDecoder::new();
        assert!(decoder
            .decode(DeviceKind::Knobs3, &knob_frame([0xFF, 0xFF, 0xFF]))
            .unwrap()
            .is_empty());

        assert!(decoder
            .decode(DeviceKind::Knobs3, &knob_frame([0x02, 0xFF, 0xFF]))
            .unwrap()
            .is_empty());

        let mut other_channel = knob_frame([0x01, 0xFF, 0xFF]);
        other_channel[1] = 0x29;
        assert!(decoder
            .decode(DeviceKind::Knobs3, &other_channel)
            .unwrap()
            .is_empty());

        let mut other_command = knob_frame([0x01, 0xFF, 0xFF]);
        other_command[5] = 0x04;
        assert!(decoder
            .decode(DeviceKind::Knobs3, &other_command)
            .unwrap()
            .is_empty());
    }

    fn dial_frame(command: u8, value: u8) -> [u8; 64] {
        let mut data = report();
        data[1] = 0x44; // dial channel
        data[2] = 0x03; // payload length, little-endian
        data[3] = 0x00;
        data[4] = command;
        data[5] = 0x01;
        data[6] = value;
        data
    }

    #[test]
    fn decodes_each_dial_rotation_report_and_preserves_raw_direction() {
        let mut decoder = ProtocolDecoder::new();

        for raw_direction in [0x00, 0x01, 0x01] {
            let data = dial_frame(0x03, raw_direction);
            let events = decoder.decode(DeviceKind::DialIps, &data).unwrap();
            assert_eq!(events.len(), 1);
            assert_eq!(events[0].control, ControlId::DialRotation);
            assert_eq!(
                events[0].kind,
                EventKind::DialRotated { raw_direction }
            );
        }
    }

    #[test]
    fn decodes_dial_push_press_and_release_from_command_04() {
        let mut decoder = ProtocolDecoder::new();

        let pressed = decoder
            .decode(DeviceKind::DialIps, &dial_frame(0x04, 0x01))
            .unwrap();
        assert_eq!(pressed.len(), 1);
        assert_eq!(pressed[0].control, ControlId::DialButton);
        assert_eq!(pressed[0].kind, EventKind::DialButtonPressed);

        let released = decoder
            .decode(DeviceKind::DialIps, &dial_frame(0x04, 0x00))
            .unwrap();
        assert_eq!(released.len(), 1);
        assert_eq!(released[0].kind, EventKind::DialButtonReleased);
    }

    #[test]
    fn ignores_unknown_dial_commands_and_other_channels() {
        let mut decoder = ProtocolDecoder::new();
        assert!(decoder
            .decode(DeviceKind::DialIps, &dial_frame(0x05, 0x01))
            .unwrap()
            .is_empty());

        let mut other_channel = dial_frame(0x03, 0x01);
        other_channel[1] = 0x43;
        assert!(decoder
            .decode(DeviceKind::DialIps, &other_channel)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn rejects_wrong_report_id_and_short_report() {
        let mut decoder = ProtocolDecoder::new();
        let mut data = report();
        data[0] = 0x02;
        assert!(matches!(
            decoder.decode(DeviceKind::Keys15Ips, &data),
            Err(DecodeError::WrongReportId { .. })
        ));
        assert!(matches!(
            decoder.decode(DeviceKind::Keys15Ips, &[0x01; 10]),
            Err(DecodeError::ReportTooShort { .. })
        ));
    }
}
