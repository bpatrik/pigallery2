import {ScrollLabelModes} from '../../../../../common/config/Enums';
import { Injectable, LOCALE_ID, computed, inject, linkedSignal } from '@angular/core';
import {formatDate, formatPercent} from '@angular/common';
import {GalleryCacheService} from '../cache.gallery.service';
import {Config} from '../../../../../common/config/public/Config';
import {GroupByTypes, GroupingMethod, SortByDirectionalTypes, SortByResultTypes, SortByTypes, SortingMethod} from '../../../../../common/entities/SortingMethods';
import {PG2ConfMap} from '../../../../../common/PG2ConfMap';
import {PhotoDTO} from '../../../../../common/entities/PhotoDTO';
import {SeededRandomService} from '../../../model/seededRandom.service';
import {ContentWrapper} from '../../../../../common/entities/ContentWrapper';
import {SubDirectoryDTO} from '../../../../../common/entities/DirectoryDTO';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {FileDTO} from '../../../../../common/entities/FileDTO';
import {Utils} from '../../../../../common/Utils';
import {ContentLoaderService, DirectoryContent} from '../contentLoader.service';

@Injectable({providedIn: 'root'})
export class GallerySortingService {
  private galleryCacheService = inject(GalleryCacheService);
  private galleryService = inject(ContentLoaderService);
  private rndService = inject(SeededRandomService);
  private locale = inject(LOCALE_ID);

  // an extension set the relevance of the search result, so it can be sorted and grouped by it
  public readonly hasRelevance = computed((): boolean => GallerySortingService.isRanked(this.galleryService.content()));

  // the sorting and grouping saved for the content (or its default), until the user changes them
  public readonly sorting = linkedSignal<SortingMethod>(() => {
    const c = this.galleryService.content();
    const saved = this.galleryCacheService.getSorting(c);
    return saved && this.isAvailable(saved) ? saved : this.getDefaultSorting(c);
  });
  public readonly grouping = linkedSignal<GroupingMethod>(() => {
    const c = this.galleryService.content();
    const saved = this.galleryCacheService.getGrouping(c);
    return saved && this.isAvailable(saved) ? saved : this.getDefaultGrouping(c);
  });
  private collator = new Intl.Collator(undefined, {numeric: true});

  private static isRanked(cw: ContentWrapper): boolean {
    return cw?.searchResult?.media?.some(m => typeof m.relevance === 'number') ?? false;
  }

  /** From 0 to 1. Media without it count as 0, also if an extension sent something else than a number. */
  private static relevance(m: MediaDTO): number {
    return typeof m.relevance === 'number' ? Math.min(1, Math.max(0, m.relevance)) : 0;
  }

  /** The same search may have no relevance any more (e.g. the extension is switched off). */
  private isAvailable(saved: SortingMethod | GroupingMethod): boolean {
    return saved.method !== SortByResultTypes.Relevance || this.hasRelevance();
  }

  private static isSame(a: SortingMethod | GroupingMethod, b: SortingMethod | GroupingMethod): boolean {
    return a.method === b.method && a.ascending === b.ascending;
  }

  isDefaultSortingAndGrouping(cw: ContentWrapper): boolean {
    return GallerySortingService.isSame(this.sorting(), this.getDefaultSorting(cw)) &&
      GallerySortingService.isSame(this.grouping(), this.getDefaultGrouping(cw));
  }

  getDefaultSorting(cw: ContentWrapper): SortingMethod {
    if (cw?.directory && cw?.directory.metaFile) {
      for (const file in PG2ConfMap.sorting) {
        if (cw.directory.metaFile.some((f) => f.name === file)) {
          return (PG2ConfMap.sorting)[file];
        }
      }
    }
    if (GallerySortingService.isRanked(cw)) {
      return {method: SortByResultTypes.Relevance, ascending: false};
    }
    if (cw?.searchResult) {
      return Config.Gallery.NavBar.SortingGrouping.defaultSearchSortingMethod;
    }
    return Config.Gallery.NavBar.SortingGrouping.defaultPhotoSortingMethod;
  }


  getDefaultGrouping(cw: ContentWrapper): GroupingMethod {
    if (cw?.searchResult) {
      const def = Config.Gallery.NavBar.SortingGrouping.defaultSearchGroupingMethod;
      // other groups (e.g. the days) would tear the best matches apart
      return GallerySortingService.isRanked(cw) && def.method !== GroupByTypes.NoGrouping ?
        {method: SortByResultTypes.Relevance, ascending: false} : def;
    }
    return Config.Gallery.NavBar.SortingGrouping.defaultPhotoGroupingMethod;
  }

  setSorting(sorting: SortingMethod): void {
    this.sorting.set(sorting);
    if (this.galleryService.content()) {
      if (
        !GallerySortingService.isSame(sorting, this.getDefaultSorting(this.galleryService.content()))
      ) {
        this.galleryCacheService.setSorting(
          this.galleryService.content(),
          sorting
        );
      } else {
        this.galleryCacheService.removeSorting(
          this.galleryService.content()
        );
      }
    }
  }

  setGrouping(grouping: GroupingMethod): void {
    this.grouping.set(grouping);
    if (this.galleryService.content()) {
      if (
        !GallerySortingService.isSame(grouping, this.getDefaultGrouping(this.galleryService.content()))
      ) {
        this.galleryCacheService.setGrouping(
          this.galleryService.content(),
          grouping
        );
      } else {
        this.galleryCacheService.removeGrouping(
          this.galleryService.content()
        );
      }
    }
  }

  private compareByName(a: MediaDTO, b: MediaDTO): number {
    const aSortable = Utils.sortableFilename(a.name);
    const bSortable = Utils.sortableFilename(b.name);

    if (aSortable === bSortable) {
      // If the trimmed filenames match, use the full name as tie breaker
      // This preserves a consistent final position for files named e.g.,
      // 10.jpg and 10.png, even if their starting position in the list
      // changes based on any previous sorting that's happened under different heuristics
      return this.collator.compare(a.name, b.name);
    }

    return this.collator.compare(aSortable, bSortable);
  }

  /** The directory of the media relative to the gallery root, '.' for the root. It always uses '/', also on a Windows server. */
  private directoryPath(m: MediaDTO): string {
    return Utils.concatUrls(m.directory.path, m.directory.name);
  }

  private directoryName(path: string): string {
    return path === '.' ? $localize`Home` : path;
  }

  /**
   * Tree order: a directory comes right before its subdirectories (2020, 2020/Summer, 2021),
   * so the paths are compared segment by segment, not as one string.
   */
  private sortByDirectory(media: MediaDTO[]): void {
    const segments = new Map<MediaDTO, string[]>();
    for (const m of media) {
      const p = this.directoryPath(m);
      segments.set(m, p === '.' ? [] : p.split('/'));
    }
    media.sort((a: MediaDTO, b: MediaDTO): number => {
      const aS = segments.get(a)!;
      const bS = segments.get(b)!;
      for (let i = 0; i < Math.min(aS.length, bS.length); i++) {
        const c = this.collator.compare(aS[i], bS[i]);
        if (c !== 0) {
          return c;
        }
      }
      return (aS.length - bS.length) || this.compareByName(a, b);
    });
  }

  private sortMedia(sorting: SortingMethod | GroupingMethod, media: MediaDTO[]): void {
    if (!media) {
      return;
    }
    switch (sorting.method) {
      case SortByTypes.Name:
        media.sort((a: PhotoDTO, b: PhotoDTO) => this.compareByName(a, b));
        break;
      case SortByTypes.Directory:
        this.sortByDirectory(media);
        break;
      case SortByTypes.Date:
        media.sort((a: PhotoDTO, b: PhotoDTO): number => {
          return Utils.getTimeMS(a.metadata.creationDate, a.metadata.creationDateOffset, Config.Gallery.ignoreTimestampOffset) - Utils.getTimeMS(b.metadata.creationDate, b.metadata.creationDateOffset, Config.Gallery.ignoreTimestampOffset);
        });
        break;
      case SortByTypes.Rating:
        media.sort(
          (a: PhotoDTO, b: PhotoDTO) =>
            (a.metadata.rating || 0) - (b.metadata.rating || 0)
        );
        break;
      case SortByTypes.PersonCount:
        media.sort(
          (a: PhotoDTO, b: PhotoDTO) =>
            (a.metadata?.faces?.length || 0) - (b.metadata?.faces?.length || 0)
        );
        break;
      case SortByTypes.FileSize:
        media.sort(
          (a: PhotoDTO, b: PhotoDTO) =>
            (a.metadata?.fileSize || 0) - (b.metadata?.fileSize || 0)
        );
        break;
      case SortByResultTypes.Relevance:
        // by date among equals, e.g. the exact matches
        media.sort((a, b) => (GallerySortingService.relevance(a) - GallerySortingService.relevance(b)) ||
          (a.metadata.creationDate - b.metadata.creationDate));
        break;
      case SortByTypes.Random:
        this.rndService.setSeed(media.length);
        for (let i = media.length - 1; i > 0; i--) {
          const j = Math.floor(this.rndService.get() * (i + 1));
          [media[i], media[j]] = [media[j], media[i]];
        }
        break;
    }
    if (!sorting.ascending) {
      media.reverse();
    }
    return;
  }

  /** The month of the media as year * 12 + month (0-11), in the same time zone as formatMediaDate(). */
  private static mediaMonth(m: MediaDTO): number {
    const d = new Date(Utils.getTimeMS(m.metadata.creationDate, m.metadata.creationDateOffset, Config.Gallery.ignoreTimestampOffset === true));
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  }

  private formatMediaDate(m: MediaDTO, format: string): string {
    if (Config.Gallery.ignoreTimestampOffset === true) {
      //Datepipe used this way, converts creationDate to date in local time.
      return formatDate(m.metadata.creationDate, format, this.locale, m.metadata.creationDateOffset ? m.metadata.creationDateOffset : 'UTC');
    }
    //Grouping with global time, requires a common timeframe.
    return formatDate(m.metadata.creationDate, format, this.locale, 'UTC');
  }

  private getGroupByNameFn(grouping: GroupingMethod) {
    switch (grouping.method) {
      case SortByTypes.Date:
        return (m: MediaDTO) => this.formatMediaDate(m, 'longDate');

      case SortByTypes.Name:
        // by the first letter without its accent (Á is in the A group), like the names sort
        return (m: MediaDTO) => (m.name.normalize('NFD').at(0) ?? '').toUpperCase();

      case SortByTypes.Directory:
        return (m: MediaDTO) => this.directoryPath(m);

      case SortByTypes.Rating:
        return (m: MediaDTO) => ((m as PhotoDTO).metadata.rating || 0).toString();

      case SortByTypes.FileSize: {
        const groups = [0.5, 1, 2, 5, 10, 15, 20, 30, 50, 100, 200, 500, 1000]; // MBs
        return (m: MediaDTO) => {
          const mbites = ((m as PhotoDTO).metadata.fileSize || 0) / 1024 / 1024;
          const i = groups.findIndex((s) => s > mbites);
          if (i == -1) {
            return '>' + groups[groups.length - 1] + ' MB';
          } else if (i == 0) {
            return '<' + groups[0] + ' MB';
          }
          return groups[i - 1] + ' - ' + groups[i] + ' MB';
        };
      }

      case SortByTypes.PersonCount:
        return (m: MediaDTO) => ((m as PhotoDTO).metadata.faces || []).length.toString();

      case SortByResultTypes.Relevance:
        // in steps of 10%, 100% is in the 90% - 100% group
        return (m: MediaDTO) => {
          const step = Math.min(9, Math.floor(GallerySortingService.relevance(m) * 10));
          return formatPercent(step / 10, this.locale) + ' - ' + formatPercent((step + 1) / 10, this.locale);
        };

    }
    return () => '';
  }

  /**
   * Returns the order the scroll indicator shows and the label of a media in it, or null if there should be no label.
   * The media are ordered by the grouping and only sorted within the groups,
   * so the label follows the grouping, or the sorting if there is no grouping.
   */
  public getScrollLabelFn(sorting: SortingMethod, grouping: GroupingMethod): ScrollLabelFn | null {
    const mode = Config.Gallery.NavBar.showScrollLabel;
    const method = grouping.method === GroupByTypes.NoGrouping ? sorting.method : grouping.method;
    if (mode === ScrollLabelModes.never || (mode === ScrollLabelModes.date && method !== SortByTypes.Date)) {
      return null;
    }
    switch (method) {
      case SortByTypes.Date:
        // coarser than the day of the group headers, but with the same time zone handling
        return {
          order: method,
          label: (m: MediaDTO) => m.metadata?.creationDate ? this.formatMediaDate(m, 'MMMM y') : '',
          month: (m: MediaDTO) => m.metadata?.creationDate ? GallerySortingService.mediaMonth(m) : null
        };
      case SortByTypes.Directory:
        return {order: method, label: (m: MediaDTO) => this.directoryName(this.directoryPath(m))};
      case SortByTypes.Name:
      case SortByTypes.Rating:
      case SortByTypes.FileSize:
      case SortByTypes.PersonCount:
      case SortByResultTypes.Relevance:
        return {order: method, label: this.getGroupByNameFn({method, ascending: true})};
    }
    return null;
  }

  public applySorting(
    dirContent: DirectoryContent | undefined,
    sorting: SortingMethod,
    grouping: GroupingMethod
  ): GroupedDirectoryContent | null {
    if (!dirContent) {
      return null;
    }
    const c: GroupedDirectoryContent = {
      mediaGroups: [],
      directories: dirContent.directories,
      metaFile: dirContent.metaFile,
    };
    if (c.directories) {
      switch (sorting.method) {
        case SortByTypes.FileSize:
        case SortByTypes.PersonCount:
        case SortByTypes.Rating: // directories do not have rating
        case SortByTypes.Directory:
        case SortByTypes.Name:
          c.directories.sort((a, b) =>
            this.collator.compare(a.name, b.name)
          );
          break;
        case SortByTypes.Date:
          if (
            Config.Gallery.enableDirectorySortingByDate === true
          ) {
            c.directories.sort(
              (a, b) => (a.cache?.oldestMedia || a.lastModified) - (b.cache?.oldestMedia || b.lastModified)
            );
            break;
          }
          c.directories.sort((a, b) =>
            this.collator.compare(a.name, b.name)
          );
          break;
        case SortByResultTypes.Relevance: // directories do not have relevance: by name, whatever the direction is
          c.directories.sort((a, b) =>
            (sorting.ascending ? 1 : -1) * this.collator.compare(a.name, b.name)
          );
          break;
        case SortByTypes.Random:
          this.rndService.setSeed(c.directories.length);
          for (let i = c.directories.length - 1; i > 0; i--) {
            const j = Math.floor(this.rndService.get() * (i + 1));
            [c.directories[i], c.directories[j]] = [c.directories[j], c.directories[i]];
          }
          break;
      }

      if (!sorting.ascending) {
        c.directories.reverse();
      }
    }

    // group
    if (dirContent.media) {
      const mCopy = dirContent.media;
      this.sortMedia(grouping, mCopy);
      const groupFN = this.getGroupByNameFn(grouping);

      c.mediaGroups = [];
      let lastKey: string | null = null;

      for (const m of mCopy) {
        const k = groupFN(m);
        // by the key, the name of the root directory is not its key
        if (lastKey !== k) {
          lastKey = k;
          c.mediaGroups.push(grouping.method === GroupByTypes.Directory ?
            {name: this.directoryName(k), directoryPath: k, media: []} :
            {name: k, media: []});
        }
        c.mediaGroups[c.mediaGroups.length - 1].media.push(m);
      }
    }

    if (grouping.method === GroupByTypes.Date) {
      // We do not need the youngest as we group by day. All photos are from the same day
      c.mediaGroups.forEach((g, i) => {
        g.date = Utils.makeUTCMidnight(new Date(g.media?.[0]?.metadata?.creationDate), g.media?.[0]?.metadata?.creationDateOffset);
        // small groups share a line in the grid: days far from each other (e.g. 2025 and 2022) should not
        const prev = c.mediaGroups[i - 1]?.date;
        if (prev && Math.abs(g.date.getTime() - prev.getTime()) > MAX_DAYS_ON_SHARED_LINE * DAY_MS) {
          g.startsNewLine = true;
        }
      });
    }

    // sort groups
    for (const group of c.mediaGroups) {
      this.sortMedia(sorting, group.media);
    }

    return c;
  }
}

// the order the scroll indicator shows (to show the label like the group headers do) and the label of a media in it
export interface ScrollLabelFn {
  order: SortByDirectionalTypes | SortByResultTypes;
  label: (m: MediaDTO) => string;
  // the month of the media (year * 12 + month), for the timeline next to the scrollbar; only when the order is by date
  month?: (m: MediaDTO) => number | null;
}

export interface MediaGroup {
  name: string;
  date?: Date; // used for blog. It allows to chop off blog to smaller pieces
  directoryPath?: string; // the directory of the media, when grouped by directory
  startsNewLine?: boolean; // the grid does not put it on the line of the previous group
  media: MediaDTO[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
// date groups further apart than this do not share a line in the grid
const MAX_DAYS_ON_SHARED_LINE = 30;

export interface GroupedDirectoryContent {
  directories: SubDirectoryDTO[];
  mediaGroups: MediaGroup[];
  metaFile: FileDTO[];
}
