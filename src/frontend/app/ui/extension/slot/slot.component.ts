import {Component, input} from '@angular/core';
import {ElementComponent} from '../element/element.component';
import type {ClientExtensionSection} from '../extension.service';

/**
 * A fixed place of the app that shows the elements of extensions (e.g. the gallery's sections), one under the other,
 * in the given order. Each element is created once and gets a new `environment` through its `onChange`;
 * it is removed when it leaves the list. A failing element leaves no trace. Without sections the slot takes no space.
 */
@Component({
  selector: 'app-extension-slot',
  templateUrl: './slot.component.html',
  styleUrl: './slot.component.css',
  imports: [ElementComponent]
})
export class SlotComponent {
  /** The sections to show, already filtered for the place (e.g. by `when`). */
  readonly sections = input.required<ClientExtensionSection[]>();
  /** What the place gives every element besides its `root`, e.g. the folder that is open. */
  readonly environment = input.required<Record<string, unknown>>();
}
