import {
  BehaviorIntent,
  CharacterAppState,
  PersonalityBehaviorBias,
  SemanticBehaviorInput,
  VariationHistory,
} from "./behavior-types.js";
import { BehaviorPolicy } from "./behavior-policy.js";
import { buildBehaviorIntent } from "./behavior-planner.js";
import { DEFAULT_RANDOM, emptyVariationHistory } from "./behavior-defaults.js";
import { DEFAULT_PERSONALITY_BIAS } from "./behavior-config.js";

export interface BehaviorPolicyOptions {
  random?: () => number;
  bias?: PersonalityBehaviorBias;
}

// Blueprint section 23 default policy: rule-based, stateful across calls
// (current state + variation history) but built only from pure functions.
export class RuleBasedBehaviorPolicy implements BehaviorPolicy {
  private currentState: CharacterAppState = "idle";
  private currentHistory: VariationHistory = emptyVariationHistory();

  constructor(private readonly options: BehaviorPolicyOptions = {}) {}

  predict(input: SemanticBehaviorInput | null | undefined): BehaviorIntent {
    const result = buildBehaviorIntent(input, {
      currentState: this.currentState,
      history: this.currentHistory,
      random: this.options.random ?? DEFAULT_RANDOM,
      bias: this.options.bias ?? DEFAULT_PERSONALITY_BIAS,
    });
    this.currentState = result.nextState;
    this.currentHistory = result.nextHistory;
    return result.intent;
  }

  getState(): CharacterAppState {
    return this.currentState;
  }

  getHistory(): VariationHistory {
    return {
      lastMotion: this.currentHistory.lastMotion,
      lastEmotion: this.currentHistory.lastEmotion,
      recentMotions: [...this.currentHistory.recentMotions],
    };
  }

  reset(): void {
    this.currentState = "idle";
    this.currentHistory = emptyVariationHistory();
  }
}
