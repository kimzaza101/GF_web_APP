import { Component, Input } from "@angular/core";

@Component({
  selector: "app-sparks-icon",
  standalone: true,
  template: `<img
    [src]="'assets/ui/icons/' + name + '.svg'"
    alt=""
    aria-hidden="true"
    width="24"
    height="24"
  />`,
  host: { "aria-hidden": "true" },
  styles: `
    :host {
      display: inline-flex;
      flex: 0 0 auto;
      vertical-align: middle;
      width: 24px;
      height: 24px;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  `,
})
export class SparksIconComponent {
  @Input({ required: true }) name = "";
}
