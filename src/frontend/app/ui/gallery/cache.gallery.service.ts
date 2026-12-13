import {ThemeModes} from '../../../../common/config/Enums';
import { Injectable, effect, inject, untracked } from '@angular/core';
import {ParentDirectoryDTO,} from '../../../../common/entities/DirectoryDTO';
import {Utils} from '../../../../common/Utils';
import {Config} from '../../../../common/config/public/Config';
import {IAutoCompleteItem} from '../../../../common/entities/AutoCompleteItem';
import {MediaDTO} from '../../../../common/entities/MediaDTO';
import {GroupingMethod, SortingMethod} from '../../../../common/entities/SortingMethods';
import {VersionService} from '../../model/version.service';
import {SearchQueryDTO, SearchQueryTypes,} from '../../../../common/entities/SearchQueryDTO';
import {
  ContentWrapper,
  ContentWrapperWithError,
  PackedContentWrapper,
  PackedContentWrapperWithError
} from '../../../../common/entities/ContentWrapper';
import {GridSizes} from '../../../../common/entities/GridSizes';
import {AuthenticationService} from '../../model/network/authentication.service';
import {UserDTO} from '../../../../common/entities/UserDTO';

interface CacheItem<T> {
  timestamp: number;
  item: T;
}

@Injectable({providedIn: 'root'})
export class GalleryCacheService {
  private versionService = inject(VersionService);

  private static readonly CONTENT_PREFIX = 'CONTENT:';
  private static readonly AUTO_COMPLETE_PREFIX = 'AUTOCOMPLETE:';
  private static readonly INSTANT_SEARCH_PREFIX = 'INSTANT_SEARCH:';
  private static readonly SEARCH_PREFIX = 'SEARCH:';
  private static readonly SORTING_PREFIX = 'SORTING:';
  private static readonly GROUPING_PREFIX = 'GROUPING:';
  private static readonly GRID_SIZE_PREFIX = 'GRID_SIZE:';
  private static readonly VERSION = 'VERSION';
  private static readonly USER = 'USER';
  private static readonly SLIDESHOW_SPEED = 'SLIDESHOW_SPEED';
  private static THEME_MODE = 'THEME_MODE';
  /** About half of what browsers store (5M characters): a longer content that does not fit is not worth emptying the cache for */
  private static readonly BIG_CONTENT_LENGTH = 2.5 * 1000 * 1000;

  constructor() {
    const authService = inject(AuthenticationService);

    // if it was a forced reload not a navigation, clear cache
    if (GalleryCacheService.wasAReload()) {
      GalleryCacheService.deleteCache();
    }

    // later versions are checked by VersionService.onNewVersion
    GalleryCacheService.checkVersion(this.versionService.version());

    // The cached content depends on what the user can see (e.g.: allow/block lists, sharing).
    // The server can answer 'not modified' to a different user, so the cache should not be reused.
    effect(() => {
      const user = authService.user();
      untracked(() => GalleryCacheService.onUser(user));
    });
  }

  /**
   * Clears the cache if the server's data version changed since it was stored.
   * Called synchronously by VersionService, so no stale content is served after a new version arrives.
   */
  public static checkVersion(ver: string | null): void {
    if (
        ver !== null &&
        localStorage.getItem(GalleryCacheService.VERSION) !== ver
    ) {
      GalleryCacheService.deleteCache();
      localStorage.setItem(GalleryCacheService.VERSION, ver);
    }
  }

  private static onUser(user: UserDTO | null): void {
    if (!user) {
      return;
    }
    const userKey = JSON.stringify([user.id ?? null, user.name, user.usedSharingKey ?? null, user.projectionKey ?? null]);
    try {
      if (localStorage.getItem(GalleryCacheService.USER) !== userKey) {
        GalleryCacheService.deleteCache();
        localStorage.setItem(GalleryCacheService.USER, userKey);
      }
    } catch {
      // ignoring errors
    }
  }

  private static wasAReload(): boolean {
    const perfEntries = performance.getEntriesByType(
        'navigation'
    ) as PerformanceNavigationTiming[];
    return perfEntries && perfEntries[0] && perfEntries[0].type === 'reload';
  }

  private static loadCacheItem(key: string): PackedContentWrapper | null {
    const tmp = localStorage.getItem(key);
    if (tmp != null) {
      const value: CacheItem<PackedContentWrapper> = JSON.parse(tmp);
      if (
          value.timestamp <
          Date.now() - Config.Search.searchCacheTimeout
      ) {
        localStorage.removeItem(key);
        return null;
      }
      return value.item;
    }

    return null;
  }

  private static deleteCache(): void {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (
            key.startsWith(GalleryCacheService.CONTENT_PREFIX) ||
            key.startsWith(GalleryCacheService.SEARCH_PREFIX) ||
            key.startsWith(GalleryCacheService.INSTANT_SEARCH_PREFIX) ||
            key.startsWith(GalleryCacheService.AUTO_COMPLETE_PREFIX)
        )) {
          toRemove.push(key);
        }
      }

      for (const item of toRemove) {
        localStorage.removeItem(item);
      }
    } catch {
      // ignoring errors
    }
  }

  public getGrouping(cw: ContentWrapper): GroupingMethod {
    return this.getSortOrGroup(GalleryCacheService.GROUPING_PREFIX, cw) as GroupingMethod;
  }

  public getSorting(cw: ContentWrapper): SortingMethod {
    return this.getSortOrGroup(GalleryCacheService.SORTING_PREFIX, cw) as SortingMethod;
  }

  public setGrouping(cw: ContentWrapper, sorting: GroupingMethod): void {
    return this.setSortOrGroup(GalleryCacheService.GROUPING_PREFIX, cw, sorting);
  }

  public setSorting(cw: ContentWrapper,
                    sorting: SortingMethod): void {
    return this.setSortOrGroup(GalleryCacheService.SORTING_PREFIX, cw, sorting);
  }

  public removeGrouping(cw: ContentWrapper): void {
    return this.removeSortOrGroup(GalleryCacheService.GROUPING_PREFIX, cw);
  }

  public removeSorting(cw: ContentWrapper): void {
    return this.removeSortOrGroup(GalleryCacheService.SORTING_PREFIX, cw);
  }


  private getSortOrGroup(prefix: string, cw: ContentWrapper): SortingMethod | GroupingMethod | null {
    let key = prefix;
    if (cw?.searchResult?.searchQuery) {
      key += JSON.stringify(cw.searchResult.searchQuery);
    } else {
      key += cw?.directory?.path + '/' + cw?.directory?.name;
    }
    const tmp = localStorage.getItem(key);
    if (tmp != null) {
      return JSON.parse(tmp);
    }
    return null;
  }


  private removeSortOrGroup(prefix: string, cw: ContentWrapper): void {
    try {
      let key = GalleryCacheService.SORTING_PREFIX;
      if (cw?.searchResult?.searchQuery) {
        key += JSON.stringify(cw.searchResult.searchQuery);
      } else {
        key += cw?.directory?.path + '/' + cw?.directory?.name;
      }
      localStorage.removeItem(key);
    } catch (e) {
      this.reset();
      console.error(e);
    }
  }

  private setSortOrGroup(
      prefix: string,
      cw: ContentWrapper,
      sorting: SortingMethod | GroupingMethod
  ): void {
    try {
      let key = prefix;
      if (cw?.searchResult?.searchQuery) {
        key += JSON.stringify(cw.searchResult.searchQuery);
      } else {
        key += cw?.directory?.path + '/' + cw?.directory?.name;
      }
      localStorage.setItem(key, JSON.stringify(sorting));
    } catch (e) {
      this.reset();
      console.error(e);
    }
  }

  removeGridSize(cw: ContentWrapperWithError): void {
    let key = GalleryCacheService.GRID_SIZE_PREFIX;
    if (cw?.searchResult?.searchQuery) {
      key += JSON.stringify(cw.searchResult.searchQuery);
    } else {
      key += cw?.directory?.path + '/' + cw?.directory?.name;
    }
    localStorage.removeItem(key);
  }

  getGridSize(cw: ContentWrapperWithError): GridSizes | null {
    let key = GalleryCacheService.GRID_SIZE_PREFIX;
    if (cw?.searchResult?.searchQuery) {
      key += JSON.stringify(cw.searchResult.searchQuery);
    } else {
      key += cw?.directory?.path + '/' + cw?.directory?.name;
    }
    const tmp = localStorage.getItem(key);
    if (tmp != null) {
      return parseInt(tmp);
    }
    return null;
  }

  setGridSize(cw: ContentWrapperWithError, gs: GridSizes) {
    try {
      let key = GalleryCacheService.GRID_SIZE_PREFIX;
      if (cw?.searchResult?.searchQuery) {
        key += JSON.stringify(cw.searchResult.searchQuery);
      } else {
        key += cw?.directory?.path + '/' + cw?.directory?.name;
      }
      localStorage.setItem(key, gs.toString());
    } catch (e) {
      this.reset();
      console.error(e);
    }
  }

  public getAutoComplete(
      text: string,
      type: SearchQueryTypes | null | undefined
  ): IAutoCompleteItem[] | null {
    if (Config.Gallery.enableCache === false) {
      return null;
    }
    const key =
        GalleryCacheService.AUTO_COMPLETE_PREFIX +
        text +
        (type ? '_' + type : '');
    const tmp = localStorage.getItem(key);
    if (tmp != null) {
      const value: CacheItem<IAutoCompleteItem[]> = JSON.parse(tmp);
      if (
          value.timestamp <
          Date.now() - Config.Search.AutoComplete.cacheTimeout
      ) {
        localStorage.removeItem(key);
        return null;
      }
      return value.item;
    }
    return null;
  }

  public setAutoComplete(
      text: string,
      type: SearchQueryTypes | null | undefined,
      items: IAutoCompleteItem[]
  ): void {
    if (Config.Gallery.enableCache === false) {
      return;
    }
    const key =
        GalleryCacheService.AUTO_COMPLETE_PREFIX +
        text +
        (type ? '_' + type : '');
    const tmp: CacheItem<IAutoCompleteItem[]> = {
      timestamp: Date.now(),
      item: items,
    };
    try {
      localStorage.setItem(key, JSON.stringify(tmp));
    } catch (e) {
      this.reset();
      console.error(e);
    }
  }

  public getSearch(query: SearchQueryDTO): PackedContentWrapperWithError | null {
    if (Config.Gallery.enableCache === false) {
      return null;
    }
    if (typeof query === 'string') {
      throw new Error('query expected to by object. Got:' + query);
    }
    const key = GalleryCacheService.SEARCH_PREFIX + JSON.stringify(query);
    return GalleryCacheService.loadCacheItem(key);
  }

  public setSearch(cw: PackedContentWrapperWithError): void {
    if (Config.Gallery.enableCache === false || !cw.searchResult) {
      return;
    }
    const tmp: CacheItem<PackedContentWrapperWithError> = {
      timestamp: Date.now(),
      item: cw,
    };
    const key = GalleryCacheService.SEARCH_PREFIX + JSON.stringify(cw.searchResult.searchQuery);
    this.storeContent(key, JSON.stringify(tmp));
  }

  public getDirectory(directoryName: string): PackedContentWrapperWithError | null {
    if (Config.Gallery.enableCache === false) {
      return null;
    }
    try {
      const value = localStorage.getItem(
          GalleryCacheService.CONTENT_PREFIX + Utils.concatUrls(directoryName)
      );
      if (value != null) {
        return JSON.parse(value);
      }
    } catch {
      // ignoring errors
    }
    return {} as PackedContentWrapperWithError;
  }

  public setDirectory(cw: PackedContentWrapperWithError): void {
    const directory = cw?.directory;
    if (Config.Gallery.enableCache === false || !directory) {
      return;
    }

    const key =
        GalleryCacheService.CONTENT_PREFIX +
        Utils.concatUrls(directory.path, directory.name);
    if (directory.isPartial === true && localStorage.getItem(key)) {
      return;
    }

    this.storeContent(key, JSON.stringify(cw));
  }

  private storeContent(key: string, value: string): void {
    try {
      // try to fit it
      localStorage.setItem(key, value);
    } catch (e) {
      if (value.length > GalleryCacheService.BIG_CONTENT_LENGTH) {
        // the content itself is the problem (e.g. a flattened gallery), do not lose the rest of the cache for it
        localStorage.removeItem(key); // its old version
        return;
      }
      this.reset();
      console.error(e);
    }
  }

  /**
   * Update media state at cache too (Eg.: thumbnail rendered)
   * @param media: MediaBaseDTO
   */
  public mediaUpdated(media: MediaDTO): void {
    if (Config.Gallery.enableCache === false) {
      return;
    }

    try {
      const directoryKey =
          GalleryCacheService.CONTENT_PREFIX +
          Utils.concatUrls(media.directory.path, media.directory.name);
      const value = localStorage.getItem(directoryKey);
      if (value != null) {
        const directory: ParentDirectoryDTO = JSON.parse(value);
        directory?.media?.forEach((p) => {
          if (p.name === media.name) {
            // update data
            p.metadata = media.metadata;
            if (media.missingThumbnails) {
              p.missingThumbnails = media.missingThumbnails;
            } else {
              delete p.missingThumbnails;
            }

            // save changes
            localStorage.setItem(directoryKey, JSON.stringify(directory));
            return;
          }
        });
      }
    } catch (e) {
      this.reset();
      console.error(e);
    }
  }

  private reset(): void {
    try {
      const currentUserStr = localStorage.getItem('currentUser');
      const version = this.versionService.version();
      localStorage.clear();
      if (currentUserStr !== null) {
        localStorage.setItem('currentUser', currentUserStr);
      }
      if (version !== null) {
        localStorage.setItem(GalleryCacheService.VERSION, version);
      }
    } catch {
      // ignoring errors
    }
  }

  getThemeMode(): ThemeModes | null {
    const key = GalleryCacheService.THEME_MODE;
    const tmp = localStorage.getItem(key) as keyof typeof ThemeModes;
    if (tmp != null) {
      return ThemeModes[tmp];
    }
    return null;
  }


  setThemeMode(mode: ThemeModes): void {
    try {
      const key = GalleryCacheService.THEME_MODE;
      localStorage.setItem(key, ThemeModes[mode]);
    } catch (e) {
      this.reset();
      console.error(e);
    }
  }
}
