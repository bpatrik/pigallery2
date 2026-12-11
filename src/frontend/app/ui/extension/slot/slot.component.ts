import {Component, computed, input} from '@angular/core';
import {ElementComponent} from '../element/element.component';
import type {ClientExtensionSection} from '../extension.service';
import {UISectionPlacement} from '../../../../../common/entities/extension/IClientUIConfig';

/**
 * A fixed place of the app that shows the elements of extensions (e.g. the gallery's sections), one under the other,
 * in the given order. Each element is created once: `onInit` gets the place, `onChange` the `data` and every new one.
 * It is removed when it leaves the list. A failing element leaves no trace. Without sections the slot takes no space.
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
  /** The place, for the `place` of `onInit`'s environment. */
  readonly place = input.required<UISectionPlacement>();
  /** What the place gives every element's `onChange`, e.g. the folder that is open. */
  readonly data = input.required<object>();

  // what onInit gets besides the root; the same object as long as the place is
  readonly environment = computed((): Record<string, unknown> => ({place: this.place()}));
}
