import {Injectable, Signal, computed, inject} from '@angular/core';
import {ExtensionService} from '../extension.service';
import {ExtensionActionHelper} from '../extension-action.helper';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {ExtensionMediaContent, ExtensionMediaContentPlace} from './extension-media-content';

/** Gives the places of the media (the lightbox, the tiles) what decides whether an element of an extension shows their media. */
@Injectable({providedIn: 'root'})
export class ExtensionMediaContentService {
  private readonly extensionService = inject(ExtensionService);
  private readonly authService = inject(AuthenticationService);

  /**
   * @param place - the place of the media
   * @param media - the media it shows; every media starts over
   * @param placeFailed - the place's own media failed, if the place keeps this as a signal (e.g. a thumbnail)
   */
  create(place: ExtensionMediaContentPlace, media: Signal<MediaDTO | null | undefined>, placeFailed?: Signal<boolean>): ExtensionMediaContent {
    const sections = place === 'lightboxContent' ? this.extensionService.lightboxContentSections : this.extensionService.mediaTileContentSections;
    return new ExtensionMediaContent(place,
      computed(() => ExtensionActionHelper.mediaSections(sections(), media(), this.authService.user()?.role)),
      media, placeFailed);
  }
}
