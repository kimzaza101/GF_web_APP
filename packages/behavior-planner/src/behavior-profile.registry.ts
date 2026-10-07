import { EmotionName, EmotionProfile } from "./behavior-types.js";

// Logical expression profiles from blueprint section 10. Values are logical
// targets, never Live2D parameter IDs; the Character Controller maps them.
export const EMOTION_PROFILES: Record<EmotionName, EmotionProfile> = {
  neutral: {
    target: { mouthForm: 0, eyeOpen: 1, headZ: 0, energy: 0.3 },
    transitionMs: 450,
  },
  happy: {
    target: { mouthForm: 0.7, eyeOpen: 0.9, browY: 0.2, headZ: 2, energy: 0.7 },
    defaultMotion: "happy_idle",
    transitionMs: 350,
  },
  shy: {
    target: {
      mouthForm: 0.3,
      eyeOpen: 0.8,
      eyeX: -0.25,
      headX: -6,
      headZ: -3,
      blush: 0.8,
      energy: 0.35,
    },
    defaultMotion: "look_away",
    transitionMs: 500,
  },
  annoyed: {
    target: {
      mouthForm: -0.35,
      eyeOpen: 0.75,
      browY: -0.3,
      browAngle: -0.4,
      headX: 4,
      energy: 0.45,
    },
    defaultMotion: "arms_crossed",
    transitionMs: 300,
  },
  worried: {
    target: {
      mouthForm: -0.15,
      eyeOpen: 1.05,
      browY: 0.35,
      browAngle: 0.25,
      headZ: -2,
      energy: 0.3,
    },
    transitionMs: 450,
  },
  sad: {
    target: {
      mouthForm: -0.45,
      eyeOpen: 0.7,
      browY: -0.15,
      headY: -3,
      energy: 0.15,
    },
    transitionMs: 600,
  },
  sleepy: {
    target: { eyeOpen: 0.45, mouthForm: -0.05, headZ: 3, energy: 0.08 },
    transitionMs: 700,
  },
  excited: {
    target: { mouthForm: 0.85, eyeOpen: 1.1, browY: 0.35, energy: 1 },
    defaultMotion: "cheer",
    transitionMs: 200,
  },
  surprised: {
    target: { mouthForm: 0.15, eyeOpen: 1.2, browY: 0.6, energy: 0.8 },
    defaultMotion: "surprised",
    transitionMs: 150,
  },
  thinking: {
    target: { eyeX: 0.2, eyeY: 0.35, mouthForm: 0, headZ: 4, energy: 0.25 },
    defaultMotion: "thinking",
    transitionMs: 450,
  },
};
