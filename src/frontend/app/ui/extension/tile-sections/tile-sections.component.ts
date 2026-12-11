import {Component, ViewEncapsulation, computed, inject, input} from '@angular/core';
import {ElementComponent} from '../element/element.component';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionSection} from '../extension.service';
import {ExtensionActionHelper} from '../extension-action.helper';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {Media} from '../../gallery/Media';
import {UIMediaSectionData, UIMediaSectionEnvironment} from '../../../../../common/entities/extension/IClientUIConfig';

/**
 * The sections of extensions on one media tile of the grid (`placements.mediaTile`): each one a layer as big as the tile,
 * over the photo. A click goes through them to the photo, except on the parts an element makes clickable.
 * The tile has them only while the grid renders it (on and near the screen); `show: 'hover'` ones only while it is hovered.
 * A failing element leaves no trace (the console has it).
 */
@Component({
  selector: 'app-extension-tile-sections',
  templateUrl: './tile-sections.component.html',
  styleUrl: './tile-sections.component.css',
  // the elements of extensions are created outside Angular: only plain CSS reaches them, see the CSS file
  encapsulation: ViewEncapsulation.None,
  imports: [ElementComponent]
})
export class TileSectionsComponent {
  /** The media of the tile, with the size the tile shows it. */
  readonly gridMedia = input.required<Media>();
  /** The tile has the mouse or the focus: its `show: 'hover'` sections show too (not on a touch screen). */
  readonly hovered = input(false);

  /** What every element's `onInit` gets besides its root: the same object for all of them, so no element is created again. */
  readonly environment: Omit<UIMediaSectionEnvironment, 'root'> = {place: 'mediaTile'};

  // a touch screen has no hover: a tap sends a mouseenter, then opens the photo, and the mouseleave never comes
  private readonly canHover = typeof window.matchMedia !== 'function' || !window.matchMedia('(hover: none)').matches;
  private extensionService = inject(ExtensionService);
  private authService = inject(AuthenticationService);

  // the sections whose `when` matches the media and the user
  private readonly matching = computed((): ClientExtensionSection[] =>
    ExtensionActionHelper.mediaSections(this.extensionService.mediaTileSections(), this.gridMedia().media, this.authService.user()?.role));

  /** The sections to show now, in the order of the extensions and their sections. */
  readonly sections = computed((): ClientExtensionSection[] =>
    this.hovered() && this.canHover ? this.matching() : this.matching().filter(s => s.placements.mediaTile?.show === 'always'));

  /** What the elements' `onChange` gets: the thumbnail the tile shows, so the browser has it already. */
  readonly data = computed((): UIMediaSectionData => {
    const gridMedia = this.gridMedia();
    return {media: gridMedia.media, thumbnailUrl: gridMedia.getThumbnailPath()};
  });
}
