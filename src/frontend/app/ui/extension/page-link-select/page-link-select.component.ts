import {Component, computed, inject, input, linkedSignal, output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {NavigationLinkConfig} from '../../../../../common/config/public/ClientConfig';
import {ExtensionService} from '../extension.service';

interface PageOption {
  extensionId: string;
  extensionPageId: string;
}

/**
 * Picks the extension page of a navbar link (NavigationLinkTypes.extensionPage) in the settings.
 * A page that is missing (e.g. its extension is off) stays picked, and says so.
 */
@Component({
  selector: 'app-extension-page-link-select',
  templateUrl: './page-link-select.component.html',
  imports: [FormsModule]
})
export class PageLinkSelectComponent {
  /** The link to edit: its `extensionId` and `extensionPageId` are set in place. */
  readonly link = input.required<NavigationLinkConfig>();
  readonly inputId = input.required<string>();
  readonly changed = output<void>();

  private extensionService = inject(ExtensionService);

  // the page the link points to; none on a new link
  readonly selected = linkedSignal((): PageOption | null => {
    const {extensionId, extensionPageId} = this.link();
    return extensionId && extensionPageId ? {extensionId, extensionPageId} : null;
  });
  readonly pages = this.extensionService.pages;
  readonly missing = computed((): PageOption | null => {
    const s = this.selected();
    return s && !this.extensionService.findPage(s.extensionId, s.extensionPageId) ? s : null;
  });
  // the same page is another object in the list
  readonly isSamePage = (a: PageOption | null, b: PageOption | null): boolean =>
    a?.extensionId === b?.extensionId && a?.extensionPageId === b?.extensionPageId;

  select(option: PageOption): void {
    this.selected.set(option);
    const link = this.link();
    link.extensionId = option.extensionId;
    link.extensionPageId = option.extensionPageId;
    this.changed.emit();
  }
}
