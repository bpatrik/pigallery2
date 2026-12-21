import {Component, computed, effect, inject, input, signal, untracked} from '@angular/core';
import {SubDirectoryDTO} from '../../../../../../common/entities/DirectoryDTO';
import {RouterLink} from '@angular/router';
import {Utils} from '../../../../../../common/Utils';
import {Media} from '../../Media';
import {Thumbnail, ThumbnailManagerService,} from '../../thumbnailManager.service';
import {QueryService} from '../../../../model/query.service';
import {CoverPhotoDTO} from '../../../../../../common/entities/PhotoDTO';

import { IconComponent } from '../../../../icon.component';
import {CssUrlPipe} from '../../../../pipes/CssUrlPipe';

@Component({
    selector: 'app-gallery-directory',
    templateUrl: './directory.gallery.component.html',
    styleUrl: './directory.gallery.component.css',
    imports: [
    RouterLink,
    IconComponent,
    CssUrlPipe
]
})
export class GalleryDirectoryComponent {
  private thumbnailService = inject(ThumbnailManagerService);
  queryService = inject(QueryService);

  readonly directory = input.required<SubDirectoryDTO>();
  readonly coverSize = input.required<number>(); // the width of the tile in CSS px, to pick the thumbnail
  readonly thumbnail = signal<Thumbnail | null>(null);

  public get SamplePhoto(): CoverPhotoDTO | undefined {
    return this.directory().cache?.cover ?? undefined;
  }

  // TODO: implement scroll
  /* isInView(): boolean {
     return document.body.scrollTop < this.container.nativeElement.offsetTop + this.container.nativeElement.clientHeight
       && document.body.scrollTop + window.innerHeight > this.container.nativeElement.offsetTop;
   }*/

  public readonly directoryPath = computed((): string => Utils.concatUrls(this.directory().path, this.directory().name));

  constructor() {
    // a new grid size changes the size of the tile: load the cover in the size that fits.
    // Only the size: a refresh of the content (e.g. opening the lightbox) must not load the covers again.
    effect((onCleanup) => {
      const size = this.coverSize();
      const cover = untracked(() => this.SamplePhoto);
      if (!cover) {
        this.thumbnail.set(null);
        return;
      }
      const thumbnail = untracked(() => this.thumbnailService.getThumbnail(new Media(cover, size, size)));
      this.thumbnail.set(thumbnail);
      onCleanup(() => thumbnail.destroy());
    });
  }
}

