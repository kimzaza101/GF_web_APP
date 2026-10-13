import { Injectable } from "@angular/core";
import { RuleBasedBehaviorPolicy } from "@secretary/behavior-planner";
import type {
  BehaviorIntent,
  CharacterAppState,
  PersonalityBehaviorBias,
  SemanticBehaviorInput,
} from "@secretary/behavior-planner";

export interface BehaviorPlannerOptions {
  bias?: PersonalityBehaviorBias;
  random?: () => number;
}

/**
 * Thin Angular wrapper around the pure behavior-planner core. The wrapper owns
 * Math.random (production randomness) and the current intent; all behavior
 * decisions stay in @secretary/behavior-planner pure functions.
 */
@Injectable({ providedIn: "root" })
export class BehaviorPlannerService {
  private policy = new RuleBasedBehaviorPolicy({ random: Math.random });
  private lastIntent: BehaviorIntent = this.policy.predict({
    appState: "idle",
  });

  configure(options: BehaviorPlannerOptions): void {
    this.policy = new RuleBasedBehaviorPolicy({
      random: options.random ?? Math.random,
      bias: options.bias,
    });
    this.lastIntent = this.policy.predict({ appState: "idle" });
  }

  plan(input: SemanticBehaviorInput | null | undefined): BehaviorIntent {
    this.lastIntent = this.policy.predict(input);
    return this.lastIntent;
  }

  setState(state: CharacterAppState): BehaviorIntent {
    return this.plan({ appState: state });
  }

  reset(): BehaviorIntent {
    this.policy.reset();
    this.lastIntent = this.policy.predict({ appState: "idle" });
    return this.lastIntent;
  }

  getCurrentState(): CharacterAppState {
    return this.policy.getState();
  }

  getCurrentIntent(): BehaviorIntent {
    return this.lastIntent;
  }
}
