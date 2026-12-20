import {Component, computed, inject} from '@angular/core';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionGalleryAction} from '../extension.service';
import {ExtensionActionService} from '../extension-action.service';
import {ExtensionActionHelper} from '../extension-action.helper';
import {ContentLoaderService} from '../../gallery/contentLoader.service';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {UIGallerySectionData} from '../../../../../common/entities/extension/IClientUIConfig';
import {ActionIconComponent} from '../action-icon/action-icon.component';

/**
 * The buttons of the gallery actions of extensions in the gallery navbar, for the folder or search that is open.
 * Each is followed by a divider, like the app's own buttons right of them.
 */
@Component({
  selector: 'app-extension-gallery-navbar',
  templateUrl: './gallery-navbar.component.html',
  styleUrl: './gallery-navbar.component.css',
  imports: [ActionIconComponent]
})
export class GalleryNavbarComponent {
  private contentLoader = inject(ContentLoaderService);
  private authService = inject(AuthenticationService);
  private extensionService = inject(ExtensionService);
  private extensionActionService = inject(ExtensionActionService);

  private readonly content = computed((): UIGallerySectionData | null => ExtensionActionHelper.galleryContent(this.contentLoader.content()));

  readonly actions = computed((): ClientExtensionGalleryAction[] =>
    ExtensionActionHelper.galleryNavbarActions(this.extensionService.galleryNavbarActions(), this.content(), this.authService.user()?.role));

  onClick(action: ClientExtensionGalleryAction): void {
    const content = this.content();
    if (content) {
      this.extensionActionService.clickGallery(action, content).catch(console.error);
    }
  }
}
