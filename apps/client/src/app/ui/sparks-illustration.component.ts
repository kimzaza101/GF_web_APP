import { Component, Input } from "@angular/core";

// Select artwork from the user's original 1254px sheet without changing pixels.
export const SPARKS_ILLUSTRATIONS = {
  "new-message": { x: 64, y: 150, width: 265, height: 198 },
  "reminder-bell": { x: 357, y: 150, width: 265, height: 198 },
  calendar: { x: 649, y: 150, width: 265, height: 198 },
  complete: { x: 942, y: 150, width: 265, height: 198 },
  alert: { x: 64, y: 404, width: 265, height: 202 },
  warning: { x: 357, y: 404, width: 265, height: 202 },
  error: { x: 649, y: 404, width: 265, height: 202 },
  success: { x: 942, y: 404, width: 265, height: 202 },
  info: { x: 64, y: 657, width: 265, height: 195 },
  sync: { x: 357, y: 657, width: 265, height: 195 },
  thinking: { x: 649, y: 657, width: 265, height: 195 },
  listening: { x: 942, y: 657, width: 265, height: 195 },
  "do-not-disturb": { x: 64, y: 909, width: 265, height: 190 },
  memo: { x: 357, y: 909, width: 265, height: 190 },
  settings: { x: 649, y: 909, width: 265, height: 190 },
  sleep: { x: 942, y: 909, width: 265, height: 190 },
} as const;
export type SparksIllustrationName = keyof typeof SPARKS_ILLUSTRATIONS;

@Component({
  selector: "app-sparks-illustration",
  standalone: true,
  host: { "aria-hidden": "true" },
  template: `<span
    class="artwork"
    [style.width.px]="size"
    [style.height.px]="rect.height * scale"
    [style.background-size]="1254 * scale + 'px ' + 1254 * scale + 'px'"
    [style.background-position]="
      -rect.x * scale + 'px ' + -rect.y * scale + 'px'
    "
  ></span>`,
  styles: `
    :host {
      display: inline-flex;
      flex: 0 0 auto;
      vertical-align: middle;
    }
    .artwork {
      display: block;
      background-image: url("/assets/ui/illustrations/notification-status-sheet.png");
      background-repeat: no-repeat;
    }
  `,
})
export class SparksIllustrationComponent {
  @Input({ required: true }) name: SparksIllustrationName = "info";
  @Input() size = 96;
  get rect() {
    return SPARKS_ILLUSTRATIONS[this.name];
  }
  get scale(): number {
    return this.size / this.rect.width;
  }
}
