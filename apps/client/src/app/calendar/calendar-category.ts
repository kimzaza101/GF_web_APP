import type { EventCategory } from "@secretary/contracts";

export const CALENDAR_CATEGORIES: readonly {
  value: EventCategory;
  label: string;
  color: string;
}[] = [
  { value: "work", label: "งาน", color: "#315c91" },
  { value: "appointment", label: "นัดหมาย", color: "#b5263a" },
  { value: "important", label: "วันสำคัญ", color: "#7b4680" },
  { value: "holiday", label: "วันหยุด", color: "#326d50" },
  { value: "other", label: "อื่น ๆ", color: "#615b53" },
];

export function deviceAllDayCategory(calendar: string): EventCategory {
  return /วันหยุด|holidays?/i.test(calendar) ? "holiday" : "important";
}
