export type ChatInterruptCommand = "mute" | "stop";

export declare function classifyChatInterruptCommand(
  value: string,
): ChatInterruptCommand | null;
