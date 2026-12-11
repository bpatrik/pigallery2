import {Component, computed, input} from '@angular/core';
import type {ClientExtensionSection} from '../extension.service';
import {SlotComponent} from '../slot/slot.component';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {UIMediaSectionEnvironment} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';
import {Media} from '../../gallery/Media';

/**
 * The sections of extensions about one media (in the lightbox and its info panel): their elements, with the media.
 */
@Component({
  selector: 'app-extension-media-sections',
  templateUrl: './media-sections.component.html',
  styleUrl: './media-sections.component.css',
  imports: [SlotComponent]
})
export class MediaSectionsComponent {
  // the size of the thumbnail the sections get: the smallest one
  private static readonly THUMBNAIL_SIZE = 1;

  /** The sections to show; see {@link matching}. */
  readonly sections = input.required<ClientExtensionSection[]>();
  readonly media = input.required<MediaDTO>();

  // what the sections get: a new one only with a new media (next, previous or a reload)
  readonly environment = computed((): Omit<UIMediaSectionEnvironment, 'root'> => {
    const media = this.media();
    return {media, thumbnailUrl: new Media(media, MediaSectionsComponent.THUMBNAIL_SIZE, MediaSectionsComponent.THUMBNAIL_SIZE).getThumbnailPath()};
  });

  /** The sections whose `when` matches the media and the role. */
  static matching(sections: ClientExtensionSection[], media: MediaDTO | undefined, role: UserRoles | undefined): ClientExtensionSection[] {
    return media ? sections.filter(s => ExtensionActionUtils.matchesWhen(s.when, media, role)) : [];
  }
}
