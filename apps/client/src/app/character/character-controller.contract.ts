export type Emotion =
  | "neutral"
  | "happy"
  | "excited"
  | "thinking"
  | "worried"
  | "annoyed"
  | "shy"
  | "sad"
  | "sleepy"
  | "surprised";

export type CharacterCommand = {
  emotion: Emotion;
  motion?: string;
  intensity?: number;
  speaking?: boolean;
};

export interface CharacterController {
  load(modelUrl: string): Promise<void>;
  setEmotion(emotion: Emotion): Promise<void>;
  playMotion(name: string, priority?: number): Promise<void>;
  setSpeaking(active: boolean): void;
  reset(): Promise<void>;
  setLipSync?(value: number): void;
}
