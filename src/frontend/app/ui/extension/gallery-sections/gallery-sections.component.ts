import {Component, computed, inject, input} from '@angular/core';
import {SlotComponent} from '../slot/slot.component';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionSection} from '../extension.service';
import {ContentLoaderService} from '../../gallery/contentLoader.service';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {
  UIGallerySectionData,
  UIGallerySectionPosition,
  UIGalleryView
} from '../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';
import {ExtensionActionHelper} from '../extension-action.helper';

/**
 * The sections of extensions at one position of the gallery page, for the folder or search that is open.
 * The gallery only places one of these per position; nothing shows while no content is open.
 */
@Component({
  selector: 'app-extension-gallery-sections',
  templateUrl: './gallery-sections.component.html',
  imports: [SlotComponent]
})
export class GallerySectionsComponent {
  readonly position = input.required<UIGallerySectionPosition>();

  private contentLoader = inject(ContentLoaderService);
  private authService = inject(AuthenticationService);
  private extensionService = inject(ExtensionService);

  // what the sections' onChange gets: the page and the folder or search that is open; null while nothing is
  readonly data = computed((): UIGallerySectionData | null => ExtensionActionHelper.galleryContent(this.contentLoader.content()));

  // the sections of this position, for the page that is open and the user's role
  readonly sections = computed((): ClientExtensionSection[] => {
    const view: UIGalleryView | undefined = this.data()?.view;
    if (!view) {
      return [];
    }
    const role = this.authService.user()?.role;
    return this.extensionService.gallerySections().filter(section => {
      const gallery = section.placements.gallery;
      // in the gallery only the role counts: media and metadata are about one media
      return !!gallery && (gallery.position ?? 'aboveFolders') === this.position() &&
        (gallery.views ?? [view]).includes(view) && ExtensionActionUtils.matchesRole(section.when, role);
    });
  });
}
