import { Injectable, signal } from "@angular/core";
import { Capacitor } from "@capacitor/core";
import {
  QueueStrategy,
  TextToSpeech,
} from "@capacitor-community/text-to-speech";

import { DEVICE_SPEECH_LANG } from "./device-speech.mjs";

const ENABLED_KEY = "secretary.deviceSpeech.enabled";

/**
 * Text-to-speech on the user's own device: Android TextToSpeech in the
 * Capacitor app, Web Speech API (speechSynthesis) in the browser. No audio
 * leaves the device and no server TTS is needed.
 */
@Injectable({ providedIn: "root" })
export class DeviceSpeechService {
  /** Per-device user choice; default off. */
  readonly enabled = signal(readEnabled());
  readonly supported =
    Capacitor.isNativePlatform() ||
    (typeof window !== "undefined" && "speechSynthesis" in window);

  setEnabled(value: boolean): void {
    this.enabled.set(value);
    try {
      localStorage.setItem(ENABLED_KEY, value ? "1" : "0");
    } catch {
      // Storage can be unavailable (private mode); keep the in-memory value.
    }
    if (!value) this.stop();
  }

  /** Resolves when the utterance ends; rejects on engine errors. */
  speak(text: string): Promise<void> {
    return TextToSpeech.speak({
      text,
      lang: DEVICE_SPEECH_LANG,
      rate: 1,
      pitch: 1,
      volume: 1,
      queueStrategy: QueueStrategy.Flush,
    });
  }

  stop(): void {
    if (!this.supported) return;
    void TextToSpeech.stop().catch(() => undefined);
  }

  async hasThaiVoice(): Promise<boolean> {
    if (!this.supported) return false;
    if (Capacitor.isNativePlatform()) {
      const result = await TextToSpeech.isLanguageSupported({
        lang: DEVICE_SPEECH_LANG,
      }).catch(() => ({ supported: false }));
      return result.supported;
    }
    const voices = await loadWebVoices();
    return voices.some((voice) => voice.lang.toLowerCase().startsWith("th"));
  }

  /** Opens Android's voice data installer. Not available on web. */
  async openVoiceInstall(): Promise<void> {
    if (Capacitor.isNativePlatform()) await TextToSpeech.openInstall();
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === "1";
  } catch {
    return false;
  }
}

// Chrome fills getVoices() asynchronously; wait briefly for voiceschanged.
function loadWebVoices(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis;
  const voices = synth.getVoices();
  if (voices.length > 0) return Promise.resolve(voices);
  return new Promise((resolve) => {
    const done = () => {
      synth.removeEventListener("voiceschanged", done);
      clearTimeout(timer);
      resolve(synth.getVoices());
    };
    const timer = setTimeout(done, 1500);
    synth.addEventListener("voiceschanged", done);
  });
}
