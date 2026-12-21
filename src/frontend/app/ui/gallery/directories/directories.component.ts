import {Component, computed, inject, input} from '@angular/core';
import {SubDirectoryDTO} from '../../../../../common/entities/DirectoryDTO';
import {GridSizes} from '../../../../../common/entities/GridSizes';
import {GalleryNavigatorService} from '../navigator/navigator.service';

import {GalleryDirectoryComponent} from './directory/directory.gallery.component';

interface TileParams {
  minWidth: number; // CSS px
  minPerRow: number; // even if the tiles get narrower than minWidth
}

// the grid size of the folder scales the tiles, like the photos (extra large shows 1 per row on a phone, like the photos)
const TILE_PARAMS: Record<GridSizes, TileParams> = {
  [GridSizes.extraSmall]: {minWidth: 90, minPerRow: 2},
  [GridSizes.small]: {minWidth: 120, minPerRow: 2},
  [GridSizes.medium]: {minWidth: 180, minPerRow: 2},
  [GridSizes.large]: {minWidth: 260, minPerRow: 2},
  [GridSizes.extraLarge]: {minWidth: 360, minPerRow: 1},
};

@Component({
  selector: 'app-gallery-directories',
  templateUrl: './directories.component.html',
  styleUrl: './directories.component.css',
  host: {
    '[style.--tile-min-width.px]': 'tileParams().minWidth',
    '[style.--tiles-min-per-row]': 'tileParams().minPerRow',
  },
  imports: [GalleryDirectoryComponent]
})
export class DirectoriesComponent {
  private static readonly GAP = 4; // the gap of directories.component.css
  private readonly navigatorService = inject(GalleryNavigatorService);

  readonly directories = input.required<SubDirectoryDTO[]>();
  protected readonly tileParams = computed((): TileParams =>
    TILE_PARAMS[this.navigatorService.girdSize()] ?? TILE_PARAMS[GridSizes.medium]);
  // read once: after resizing the window, the covers keep their thumbnails until a reload
  private readonly screenWidth = window.innerWidth;
  // The width of a tile in CSS px, estimated from the screen like the grid of the CSS lays them out: it only picks the size of the cover thumbnail.
  readonly coverSize = computed((): number => {
    const {minWidth, minPerRow} = this.tileParams();
    const gap = DirectoriesComponent.GAP;
    const perRow = Math.max(minPerRow, Math.floor((this.screenWidth + gap) / (minWidth + gap)));
    return Math.ceil((this.screenWidth - (perRow - 1) * gap) / perRow);
  });
}
