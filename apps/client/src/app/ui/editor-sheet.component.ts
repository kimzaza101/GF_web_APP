import { Component, Input, Output, EventEmitter, inject } from "@angular/core";
import { NgTemplateOutlet } from "@angular/common";
import { IonContent, IonModal } from "@ionic/angular";
import { MobileViewportService } from "./mobile-viewport.service";

@Component({
  selector: "app-editor-sheet",
  standalone: true,
  imports: [NgTemplateOutlet, IonContent, IonModal],
  template: `
    <ng-template #editor><ng-content /></ng-template>
    @if (viewport.mobile()) {
      <ion-modal
        class="aria-editor-sheet"
        [isOpen]="open"
        [breakpoints]="[0, 1]"
        [initialBreakpoint]="1"
        [canDismiss]="canDismiss"
        [attr.aria-label]="label"
        (didDismiss)="handleDismiss()"
      >
        <ng-template
          ><ion-content
            ><ng-container [ngTemplateOutlet]="editor" /></ion-content
        ></ng-template>
      </ion-modal>
    } @else if (open) {
      <ng-container [ngTemplateOutlet]="editor" />
    }
  `,
})
export class EditorSheetComponent {
  readonly viewport = inject(MobileViewportService);
  @Input() open = false;
  @Input() busy = false;
  @Input() label = "แบบฟอร์ม";
  @Output() readonly closed = new EventEmitter<void>();
  readonly canDismiss = (): boolean => !this.busy || !this.open;
  handleDismiss(): void {
    if (this.viewport.mobile()) this.closed.emit();
  }
}
