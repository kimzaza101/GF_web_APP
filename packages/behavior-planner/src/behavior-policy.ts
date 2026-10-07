import { BehaviorIntent, SemanticBehaviorInput } from "./behavior-types.js";

// Blueprint section 23: the policy abstraction lets a future tiny model
// replace the rule-based planner without changing consumers.
export interface BehaviorPolicy {
  predict(input: SemanticBehaviorInput | null | undefined): BehaviorIntent;
}
