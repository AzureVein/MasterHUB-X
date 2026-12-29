//! How strongly the music beats, for lights and backgrounds. It is heard only while something needs it: the sound that
//! goes to the speakers is measured and dropped at once. The way of finding a beat comes from HubDeck.

use crate::tones::{Splitter, Tones};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use windows::Win32::Media::Audio::{eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED};

/// Two beats never come closer.
const BETWEEN_BEATS: f32 = 0.28;
/// Seconds in which most of a beat fades.
const FADE: f32 = 0.2;
const PAUSE: Duration = Duration::from_millis(10);
/// Headphones may have been unplugged.
const AFTER_PROBLEM: Duration = Duration::from_secs(1);
/// Nothing comes from the speakers while they are silent.
const SILENCE: Duration = Duration::from_millis(300);

/// What needs the music.
#[derive(Clone, Copy, Debug)]
pub enum Listener { Lights, Screens, Tones }

static WANTED: [AtomicBool; 3] = [const { AtomicBool::new(false) }; 3];
static PULSE: AtomicU32 = AtomicU32::new(0);
static TONES: Mutex<Option<Tones>> = Mutex::new(None);
static RUNNING: Mutex<bool> = Mutex::new(false);

fn wanted() -> bool { WANTED.iter().any(|wanted| wanted.load(Relaxed)) }

/// Starts to listen when somebody needs it, and stops when nobody does.
pub fn hear_music(listener: Listener, needed: bool) {
    if WANTED[listener as usize].swap(needed, Relaxed) == needed || !needed { return; }
    let mut running = RUNNING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if *running { return; }
    *running = true;
    thread::spawn(|| {
        // SAFETY: only this thread uses the objects that it makes.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        loop {
            while wanted() {
                if let Err(error) = listen() { report(&error.message()); thread::sleep(AFTER_PROBLEM); }
            }
            silence();
            // Checked under the lock, so that a wish that comes now is not lost.
            let mut running = RUNNING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            if !wanted() { *running = false; return; }
        }
    });
}

/// The same problem comes back every second, so only a new one is written down.
fn report(problem: &str) {
    static LAST: OnceLock<Mutex<String>> = OnceLock::new();
    let mut last = LAST.get_or_init(Mutex::default).lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if *last != problem { eprintln!("[MUSIC-ERROR] {problem}"); *last = problem.into(); }
}

/// From 0, in silence, to 1, at a beat.
pub fn music_pulse() -> f32 { f32::from_bits(PULSE.load(Relaxed)) }

/// How strong each tone is now. Heard only for `Listener::Tones`.
pub fn music_tones() -> Tones { TONES.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).unwrap_or_default() }

fn silence() {
    PULSE.store(0, Relaxed);
    *TONES.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
}

fn listen() -> windows::core::Result<()> {
    // SAFETY: the format is freed after its only use, and every buffer that was taken is given back.
    unsafe {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let speakers = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
        let name = speakers.GetId().map(|id| { let text = id.to_string().unwrap_or_default(); CoTaskMemFree(Some(id.0 as _)); text })?;
        let client: IAudioClient = speakers.Activate(CLSCTX_ALL, None)?;
        let format = client.GetMixFormat()?;
        let (rate, channels, bits) = ((*format).nSamplesPerSec, usize::from((*format).nChannels.max(1)), (*format).wBitsPerSample);
        let started = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, format, None);
        CoTaskMemFree(Some(format as _));
        started?;
        let capture: IAudioCaptureClient = client.GetService()?;
        client.Start()?;
        let mut beat = Beat::new(rate);
        let mut splitter = Splitter::new(rate);
        let mut samples = Vec::new();
        let (mut last_sound, mut last_look) = (Instant::now(), Instant::now());
        while wanted() {
            thread::sleep(PAUSE);
            // Other speakers may have been chosen meanwhile.
            if last_look.elapsed() > Duration::from_secs(2) {
                last_look = Instant::now();
                let now = devices.GetDefaultAudioEndpoint(eRender, eConsole)?.GetId()?;
                let same = now.to_string().unwrap_or_default() == name;
                CoTaskMemFree(Some(now.0 as _));
                if !same { break; }
            }
            while capture.GetNextPacketSize()? > 0 {
                let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                samples.clear();
                let count = frames as usize * channels;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() { samples.resize(frames as usize, 0.0); }
                else if bits == 32 { samples.extend(std::slice::from_raw_parts(data.cast::<f32>(), count).chunks(channels).map(|parts| parts.iter().sum::<f32>() / channels as f32)); }
                else if bits == 16 { samples.extend(std::slice::from_raw_parts(data.cast::<i16>(), count).chunks(channels).map(|parts| parts.iter().map(|part| f32::from(*part) / 32768.0).sum::<f32>() / channels as f32)); }
                capture.ReleaseBuffer(frames)?;
                last_sound = Instant::now();
                PULSE.store(beat.hear(&samples).to_bits(), Relaxed);
                if WANTED[Listener::Tones as usize].load(Relaxed) { let tones = splitter.hear(&samples); *TONES.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(tones); }
            }
            if last_sound.elapsed() > SILENCE { silence(); }
        }
        client.Stop()
    }
}

/// Finds beats in the low tones.
struct Beat {
    rate: f32,
    low: f32,
    /// How fast the filter of the low tones follows the sound.
    follow: f32,
    /// Usual strength of the low tones, and of the whole sound.
    usual_low: Option<f32>,
    usual: f32,
    loud: f32,
    since_beat: f32,
    strength: f32,
}

impl Beat {
    fn new(rate: u32) -> Self {
        let rate = rate.max(8000) as f32;
        Self { rate, low: 0.0, follow: 1.0 - (-std::f32::consts::TAU * 150.0 / rate).exp(), usual_low: None, usual: 0.0, loud: 0.0, since_beat: 1.0, strength: 0.0 }
    }

    /// The pulse after these samples.
    fn hear(&mut self, samples: &[f32]) -> f32 {
        if samples.is_empty() { return self.strength; }
        let (mut low, mut all) = (0.0, 0.0);
        for sample in samples {
            self.low += self.follow * (sample - self.low);
            low += self.low * self.low;
            all += sample * sample;
        }
        let count = samples.len() as f32;
        let (low, all, time) = (low / count, (all / count).sqrt(), count / self.rate);
        // How far a value goes towards a new one in this time.
        let part = |seconds: f32| 1.0 - (-time / seconds).exp();
        // A sound that starts loud is not one long beat.
        let usual_low = *self.usual_low.get_or_insert_with(|| { self.usual = all; low });
        self.since_beat += time;
        if low > 1e-5 && low > usual_low * 1.6 && self.since_beat >= BETWEEN_BEATS { self.since_beat = 0.0; }
        self.usual_low = Some(usual_low + (low - usual_low) * part(0.33));
        self.usual += (all - self.usual) * part(2.0);
        self.loud += (all - self.loud) * part(0.05);
        // Between the beats the light follows the loudness a little.
        let louder = if self.usual > 1e-4 && self.loud > 1e-4 { ((self.loud / self.usual - 0.6) * 0.4).clamp(0.0, 0.4) } else { 0.0 };
        self.strength = (-self.since_beat / FADE).exp().max(louder);
        self.strength
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 48_000;
    /// Ten seconds of a sound, in packets of 10 ms. Gives the pulse after each of them.
    fn heard(sound: impl Fn(f32) -> f32) -> Vec<f32> {
        let mut beat = Beat::new(RATE);
        (0..1000).map(|packet| beat.hear(&(0..480).map(|index| sound((packet * 480 + index) as f32 / RATE as f32)).collect::<Vec<_>>())).collect()
    }
    fn beats(pulse: &[f32]) -> usize { pulse.windows(2).filter(|pair| pair[1] > 0.9 && pair[0] <= 0.9).count() }
    fn drum(time: f32) -> f32 { let since = time % 0.5; (std::f32::consts::TAU * 60.0 * time).sin() * (-since * 18.0).exp() * 0.7 }

    #[test]
    fn a_drum_gives_a_beat_every_time() {
        let pulse = heard(|time| drum(time) + (std::f32::consts::TAU * 1200.0 * time).sin() * 0.05);
        assert!((18..=20).contains(&beats(&pulse)), "{}", beats(&pulse));
        // The light fades before the next beat.
        assert!(pulse.iter().skip(100).any(|pulse| *pulse < 0.3));
    }

    #[test]
    fn a_steady_tone_and_silence_have_no_beat() {
        assert!(beats(&heard(|time| (std::f32::consts::TAU * 80.0 * time).sin() * 0.5)) <= 1);
        assert!(heard(|_| 0.0).iter().skip(200).all(|pulse| *pulse < 0.01));
    }

    #[test]
    fn nobody_listens_without_a_need() {
        hear_music(Listener::Lights, false);
        assert!(!wanted() && !*RUNNING.lock().unwrap() && music_pulse() == 0.0);
    }
}
