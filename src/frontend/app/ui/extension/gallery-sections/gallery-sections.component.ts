import {Component, computed, inject, input} from '@angular/core';
import {SlotComponent} from '../slot/slot.component';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionSection} from '../extension.service';
import {ContentLoaderService} from '../../gallery/contentLoader.service';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {
  UIGallerySectionEnvironment,
  UIGallerySectionPosition,
  UIGalleryView
} from '../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';
import {Utils} from '../../../../../common/Utils';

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

  // what the sections get: the page and the folder or search that is open; null while nothing is
  readonly environment = computed((): Omit<UIGallerySectionEnvironment, 'root'> | null => {
    const content = this.contentLoader.content();
    if (content?.searchResult) {
      return {view: 'search', directory: null, searchQuery: content.searchResult.searchQuery, media: content.searchResult.media ?? []};
    }
    if (!content?.directory) {
      return null;
    }
    // relative to the media folder with '/', '' for the root (it comes as './' and '.', or '.' and '')
    const directory = Utils.concatUrls(content.directory.path, content.directory.name).split('/')
      .filter(s => s !== '' && s !== '.').join('/');
    return {view: directory === '' ? 'root' : 'folder', directory, searchQuery: null, media: content.directory.media ?? []};
  });

  // the sections of this position, for the page that is open and the user's role
  readonly sections = computed((): ClientExtensionSection[] => {
    const view: UIGalleryView | undefined = this.environment()?.view;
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
