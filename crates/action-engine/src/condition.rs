//! What has to be true for a step of a macro to run.

use serde::Deserialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Fact { MicrophoneMuted, MicrophoneOn, Recording, NotRecording, Streaming, NotStreaming, Running, NotRunning, Front, NotFront }

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct Condition {
    #[serde(rename = "type")]
    pub fact: Fact,
    /// File name in lower case. Only for facts about a program.
    #[serde(default)]
    pub program: String,
}

/// Asked only for the facts that a condition needs.
pub trait World {
    /// `None` without a microphone.
    fn microphone_muted(&self) -> Option<bool>;
    /// Also false when OBS is closed.
    fn recording(&self) -> bool;
    fn streaming(&self) -> bool;
    /// `None` when Windows does not tell.
    fn running(&self, program: &str) -> Option<bool>;
    fn front(&self, program: &str) -> bool;
}

impl Condition {
    pub fn problem(&self) -> Option<String> {
        let about_program = matches!(self.fact, Fact::Running | Fact::NotRunning | Fact::Front | Fact::NotFront);
        (about_program && self.program.trim().is_empty()).then(|| "Wybierz program w warunku.".into())
    }

    /// What is not known does not hold.
    pub fn holds(&self, world: &dyn World) -> bool {
        match self.fact {
            Fact::MicrophoneMuted => world.microphone_muted() == Some(true),
            Fact::MicrophoneOn => world.microphone_muted() == Some(false),
            Fact::Recording => world.recording(),
            Fact::NotRecording => !world.recording(),
            Fact::Streaming => world.streaming(),
            Fact::NotStreaming => !world.streaming(),
            Fact::Running => world.running(&self.program) == Some(true),
            Fact::NotRunning => world.running(&self.program) == Some(false),
            Fact::Front => world.front(&self.program),
            Fact::NotFront => !world.front(&self.program),
        }
    }
}
