import {ScrollLabelModes} from '../../../../../common/config/Enums';
import {TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {GallerySortingService} from './sorting.service';
import {GalleryCacheService} from '../cache.gallery.service';
import {ContentLoaderService, DirectoryContent} from '../contentLoader.service';
import {ContentWrapper, ContentWrapperWithError} from '../../../../../common/entities/ContentWrapper';
import {GroupByTypes, GroupingMethod, SortByResultTypes, SortByTypes, SortingMethod} from '../../../../../common/entities/SortingMethods';
import {Config} from '../../../../../common/config/public/Config';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {SubDirectoryDTO} from '../../../../../common/entities/DirectoryDTO';

// stores the sorting and grouping per folder, like the localStorage based cache
class FakeGalleryCacheService {
  sorting = new Map<string, SortingMethod>();
  grouping = new Map<string, GroupingMethod>();

  private static key(cw: ContentWrapper): string {
    return cw?.directory?.path + '/' + cw?.directory?.name;
  }

  getSorting(cw: ContentWrapper): SortingMethod | null {
    return this.sorting.get(FakeGalleryCacheService.key(cw)) ?? null;
  }

  getGrouping(cw: ContentWrapper): GroupingMethod | null {
    return this.grouping.get(FakeGalleryCacheService.key(cw)) ?? null;
  }

  setSorting(cw: ContentWrapper, s: SortingMethod): void {
    this.sorting.set(FakeGalleryCacheService.key(cw), s);
  }

  setGrouping(cw: ContentWrapper, g: GroupingMethod): void {
    this.grouping.set(FakeGalleryCacheService.key(cw), g);
  }

  removeSorting(cw: ContentWrapper): void {
    this.sorting.delete(FakeGalleryCacheService.key(cw));
  }

  removeGrouping(cw: ContentWrapper): void {
    this.grouping.delete(FakeGalleryCacheService.key(cw));
  }
}

const folder = (name: string, metaFile: { name: string }[] = []): ContentWrapperWithError =>
  ({directory: {name, path: './', metaFile}} as unknown as ContentWrapperWithError);

const media = (name: string, creationDate: number, rating = 0): MediaDTO =>
  ({name, metadata: {creationDate, rating, size: {width: 10, height: 10}}} as unknown as MediaDTO);

const detailedMedia = (name: string, creationDate: number, rating: number, faceCount: number, fileSize: number): MediaDTO =>
  ({
    name,
    metadata: {creationDate, rating, fileSize, faces: new Array(faceCount).fill({name: 'Jane Smith'}), size: {width: 10, height: 10}}
  } as unknown as MediaDTO);

describe('GallerySortingService', () => {
  let service: GallerySortingService;
  let cache: FakeGalleryCacheService;
  let content: ReturnType<typeof signal<ContentWrapperWithError>>;

  beforeEach(() => {
    content = signal(folder('Autumn trip'));
    TestBed.configureTestingModule({
      providers: [
        {provide: GalleryCacheService, useClass: FakeGalleryCacheService},
        {provide: ContentLoaderService, useValue: {content}}
      ]
    });
    service = TestBed.inject(GallerySortingService);
    cache = TestBed.inject(GalleryCacheService) as unknown as FakeGalleryCacheService;
  });

  describe('sorting and grouping of the content', () => {
    it('should use the default for a folder without saved sorting', () => {
      expect(service.sorting()).toEqual(Config.Gallery.NavBar.SortingGrouping.defaultPhotoSortingMethod);
      expect(service.grouping()).toEqual(Config.Gallery.NavBar.SortingGrouping.defaultPhotoGroupingMethod);
    });

    it('should use the sorting of the folder\'s .pg2conf file', () => {
      content.set(folder('Lake', [{name: '.order_descending_name.pg2conf'}]));
      expect(service.sorting()).toEqual({method: SortByTypes.Name, ascending: false});
    });

    it('should save the chosen sorting for the folder and restore it', () => {
      const byName = {method: SortByTypes.Name, ascending: true};
      service.setSorting(byName);
      expect(service.sorting()).toEqual(byName);
      expect(cache.getSorting(folder('Autumn trip'))).toEqual(byName);

      // another folder gets its own (default) sorting
      content.set(folder('Lake'));
      expect(service.sorting()).toEqual(Config.Gallery.NavBar.SortingGrouping.defaultPhotoSortingMethod);

      // back to the first folder
      content.set(folder('Autumn trip'));
      expect(service.sorting()).toEqual(byName);
    });

    it('should forget the saved sorting when the default is chosen again', () => {
      service.setSorting({method: SortByTypes.Name, ascending: true});
      // the menu sends a new object
      const {method, ascending} = service.getDefaultSorting(content());
      service.setSorting({method, ascending});
      expect(cache.getSorting(content())).toBeNull();
    });

    it('should forget the saved grouping when the default is chosen again', () => {
      service.setGrouping({method: GroupByTypes.NoGrouping, ascending: true});
      const {method, ascending} = service.getDefaultGrouping(content());
      service.setGrouping({method, ascending});
      expect(cache.getGrouping(content())).toBeNull();
    });

    it('should save the chosen grouping for the folder', () => {
      const noGrouping = {method: GroupByTypes.NoGrouping, ascending: true};
      service.setGrouping(noGrouping);
      content.set(folder('Lake'));
      expect(service.grouping()).toEqual(Config.Gallery.NavBar.SortingGrouping.defaultPhotoGroupingMethod);
      content.set(folder('Autumn trip'));
      expect(service.grouping()).toEqual(noGrouping);
    });

    it('should use the search defaults for a search result', () => {
      content.set({searchResult: {searchQuery: {}}} as unknown as ContentWrapperWithError);
      expect(service.sorting()).toEqual(Config.Gallery.NavBar.SortingGrouping.defaultSearchSortingMethod);
      expect(service.grouping()).toEqual(Config.Gallery.NavBar.SortingGrouping.defaultSearchGroupingMethod);
    });
  });

  describe('relevance', () => {
    const byRelevance = {method: SortByResultTypes.Relevance, ascending: false};
    const defaults = Config.Gallery.NavBar.SortingGrouping;
    const defaultGrouping = defaults.defaultSearchGroupingMethod;

    afterEach(() => {
      defaults.defaultSearchGroupingMethod = defaultGrouping;
    });

    const ranked = (name: string, creationDate: number, relevance?: number): MediaDTO => ({...media(name, creationDate), relevance});
    const result = (...list: MediaDTO[]): ContentWrapperWithError =>
      ({searchResult: {searchQuery: {}, media: list}} as unknown as ContentWrapperWithError);

    it('should be the default sorting and grouping if a media of the search result has one, also 0', () => {
      content.set(result(ranked('a.jpg', 1), ranked('b.jpg', 2, 0)));
      expect(service.hasRelevance()).toBe(true);
      expect(service.sorting()).toEqual(byRelevance);
      expect(service.grouping()).toEqual(byRelevance);
      expect(service.isDefaultSortingAndGrouping(content())).toBe(true);
    });

    it('should not group by default if the settings switch the groups of a search off', () => {
      defaults.defaultSearchGroupingMethod = {method: GroupByTypes.NoGrouping, ascending: true};
      content.set(result(ranked('a.jpg', 1, 1)));
      expect(service.sorting()).toEqual(byRelevance);
      expect(service.grouping().method).toBe(GroupByTypes.NoGrouping);
    });

    it('should group in steps of 10%, with the media without it and values out of 0 - 1 in the closest group', () => {
      const groups = service.applySorting({
        directories: [], metaFile: [],
        media: [ranked('best.jpg', 1, 1), ranked('too high.jpg', 2, 7), ranked('90.jpg', 3, 0.9), ranked('89.jpg', 4, 0.89),
          ranked('30.jpg', 5, 0.3), ranked('none.jpg', 6), ranked('negative.jpg', 7, -1)]
      }, byRelevance, byRelevance)!.mediaGroups;
      expect(groups.map(g => [g.name, ...g.media.map(m => m.name)])).toEqual([
        ['90% - 100%', 'too high.jpg', 'best.jpg', '90.jpg'],
        ['80% - 90%', '89.jpg'],
        ['30% - 40%', '30.jpg'],
        ['0% - 10%', 'negative.jpg', 'none.jpg']
      ]);
    });

    it('should not be used for a result without it, also if it was saved for that search', () => {
      content.set(result(ranked('a.jpg', 1, 1)));
      service.setSorting(byRelevance);
      service.setGrouping(byRelevance);
      content.set(result(ranked('a.jpg', 1)));
      expect(service.hasRelevance()).toBe(false);
      expect(service.sorting()).toEqual(Config.Gallery.NavBar.SortingGrouping.defaultSearchSortingMethod);
      expect(service.grouping()).toEqual(Config.Gallery.NavBar.SortingGrouping.defaultSearchGroupingMethod);
    });

    it('should show the best match first, the newest first among equals and the media without it last', () => {
      const dir = (name: string): SubDirectoryDTO => ({name, path: './'} as unknown as SubDirectoryDTO);
      const sorted = service.applySorting({
        directories: [dir('Zebra'), dir('Árvíz')], metaFile: [],
        media: [ranked('none.jpg', 9), ranked('weak.jpg', 5, 0.2), ranked('old exact.jpg', 1, 1), ranked('new exact.jpg', 3, 1)]
      }, byRelevance, {method: GroupByTypes.NoGrouping, ascending: true})!;
      expect(sorted.mediaGroups.map(g => g.media.map(m => m.name))).toEqual([
        ['new exact.jpg', 'old exact.jpg', 'weak.jpg', 'none.jpg']
      ]);
      expect(sorted.directories.map(d => d.name)).toEqual(['Árvíz', 'Zebra']);
    });
  });

  describe('applySorting', () => {
    const noGrouping = {method: GroupByTypes.NoGrouping, ascending: true};
    const names = (dc: DirectoryContent, s: SortingMethod, g: GroupingMethod = noGrouping): string[][] =>
      service.applySorting({...dc, media: [...dc.media]}, s, g)!.mediaGroups.map((mg) => mg.media.map((m) => m.name));

    const day = 24 * 60 * 60 * 1000;
    // accents and numbers in the names on purpose: the name sorting must handle both
    const dc: DirectoryContent = {
      directories: [],
      metaFile: [],
      media: [
        media('Éclair 10.jpg', Date.UTC(2025, 9, 2), 5),
        media('Éclair 2.jpg', Date.UTC(2025, 9, 1), 1),
        media('Árvíztűrő.jpg', Date.UTC(2025, 9, 1) + day / 2, 3),
      ]
    };

    it('should return null without content', () => {
      expect(service.applySorting(undefined, {method: SortByTypes.Name, ascending: true}, noGrouping)).toBeNull();
    });

    it('should sort by name with numbers in order', () => {
      expect(names(dc, {method: SortByTypes.Name, ascending: true})).toEqual([['Árvíztűrő.jpg', 'Éclair 2.jpg', 'Éclair 10.jpg']]);
      expect(names(dc, {method: SortByTypes.Name, ascending: false})).toEqual([['Éclair 10.jpg', 'Éclair 2.jpg', 'Árvíztűrő.jpg']]);
    });

    it('should sort by rating', () => {
      expect(names(dc, {method: SortByTypes.Rating, ascending: true})).toEqual([['Éclair 2.jpg', 'Árvíztűrő.jpg', 'Éclair 10.jpg']]);
    });

    it('should group by day and sort inside the groups', () => {
      const groups = names(dc, {method: SortByTypes.Name, ascending: true}, {method: GroupByTypes.Date, ascending: true});
      expect(groups).toEqual([['Árvíztűrő.jpg', 'Éclair 2.jpg'], ['Éclair 10.jpg']]);
    });

    describe('every sorting and grouping option (#1308)', () => {
      const MB = 1024 * 1024;
      // name, date, rating, number of faces, file size; the order differs for every option
      // (the names have accents on purpose: the sorting must be accent aware)
      const all: DirectoryContent = {
        directories: [],
        metaFile: [],
        media: [
          detailedMedia('Zebra.jpg', Date.UTC(2025, 0, 3), 1, 3, 0.2 * MB),
          detailedMedia('Árvíztűrő.jpg', Date.UTC(2025, 0, 1), 3, 1, 12 * MB),
          detailedMedia('Avocado.jpg', Date.UTC(2025, 0, 2), 2, 2, 3 * MB),
          detailedMedia('éclair.jpg', Date.UTC(2025, 0, 4), 4, 0, 1.5 * MB),
        ]
      };
      const flat = (s: SortingMethod, g: GroupingMethod = noGrouping): string[] => names(all, s, g).flat();

      it('should sort by name accent aware: Árvíztűrő sorts with A, not after Z', () => {
        expect(flat({method: SortByTypes.Name, ascending: true})).toEqual(['Árvíztűrő.jpg', 'Avocado.jpg', 'éclair.jpg', 'Zebra.jpg']);
      });

      it('should sort by date', () => {
        expect(flat({method: SortByTypes.Date, ascending: true})).toEqual(['Árvíztűrő.jpg', 'Avocado.jpg', 'Zebra.jpg', 'éclair.jpg']);
        expect(flat({method: SortByTypes.Date, ascending: false})).toEqual(['éclair.jpg', 'Zebra.jpg', 'Avocado.jpg', 'Árvíztűrő.jpg']);
      });

      it('should sort by rating', () => {
        expect(flat({method: SortByTypes.Rating, ascending: false})).toEqual(['éclair.jpg', 'Árvíztűrő.jpg', 'Avocado.jpg', 'Zebra.jpg']);
      });

      it('should sort by the number of persons', () => {
        expect(flat({method: SortByTypes.PersonCount, ascending: true})).toEqual(['éclair.jpg', 'Árvíztűrő.jpg', 'Avocado.jpg', 'Zebra.jpg']);
      });

      it('should sort by file size', () => {
        expect(flat({method: SortByTypes.FileSize, ascending: true})).toEqual(['Zebra.jpg', 'éclair.jpg', 'Avocado.jpg', 'Árvíztűrő.jpg']);
      });

      it('should group by date', () => {
        const groups = service.applySorting({...all, media: [...all.media]}, {method: SortByTypes.Name, ascending: true},
          {method: GroupByTypes.Date, ascending: false})!.mediaGroups;
        expect(groups.map(g => g.media.map(m => m.name))).toEqual([['éclair.jpg'], ['Zebra.jpg'], ['Avocado.jpg'], ['Árvíztűrő.jpg']]);
        expect(groups.map(g => g.date)).toEqual([4, 3, 2, 1].map(d => new Date(Date.UTC(2025, 0, d))));
      });

      it('should start a new line for a date group that is far from the previous one', () => {
        const trips: DirectoryContent = {
          directories: [],
          metaFile: [],
          media: [
            media('Beach.jpg', Date.UTC(2026, 5, 10)),
            media('Lake.jpg', Date.UTC(2025, 7, 20)),
            media('Castle.jpg', Date.UTC(2022, 3, 5)),
            media('Castle 2.jpg', Date.UTC(2022, 3, 3)),
            media('Forest.jpg', Date.UTC(2022, 2, 20)),
          ]
        };
        const groups = service.applySorting({...trips, media: [...trips.media]}, {method: SortByTypes.Name, ascending: true},
          {method: GroupByTypes.Date, ascending: false})!.mediaGroups;
        // 2026 -> 2025 -> 2022 are years apart; April 5, April 3 and March 20 of 2022 may share a line
        expect(groups.map(g => g.startsNewLine ?? false)).toEqual([false, true, true, false, false]);
      });

      it('should group by rating', () => {
        const groups = service.applySorting({...all, media: [...all.media]}, {method: SortByTypes.Name, ascending: true},
          {method: GroupByTypes.Rating, ascending: true})!.mediaGroups;
        expect(groups.map(g => g.name)).toEqual(['1', '2', '3', '4']);
      });

      it('should group by the number of persons', () => {
        const groups = service.applySorting({...all, media: [...all.media]}, {method: SortByTypes.Name, ascending: true},
          {method: GroupByTypes.PersonCount, ascending: true})!.mediaGroups;
        expect(groups.map(g => g.name)).toEqual(['0', '1', '2', '3']);
      });

      it('should group by file size', () => {
        const groups = service.applySorting({...all, media: [...all.media]}, {method: SortByTypes.Name, ascending: true},
          {method: GroupByTypes.FileSize, ascending: true})!.mediaGroups;
        expect(groups.map(g => [g.name, g.media.map(m => m.name)])).toEqual([
          ['<0.5 MB', ['Zebra.jpg']],
          ['1 - 2 MB', ['éclair.jpg']],
          ['2 - 5 MB', ['Avocado.jpg']],
          ['10 - 15 MB', ['Árvíztűrő.jpg']],
        ]);
      });

      it('should not group at all with no grouping', () => {
        expect(names(all, {method: SortByTypes.Name, ascending: true})).toHaveLength(1);
      });

      // #1308: a letter with an accent does not split the A group: Árvíztűrő is in the same group as Avocado,
      // like it sorts with A
      it('should group by name accent aware: Árvíztűrő is in the A group', () => {
        const groups = service.applySorting({...all, media: [...all.media]}, {method: SortByTypes.Name, ascending: true},
          {method: GroupByTypes.Name, ascending: true})!.mediaGroups;
        expect(groups.map(g => g.media.map(m => m.name))).toEqual([['Árvíztűrő.jpg', 'Avocado.jpg'], ['éclair.jpg'], ['Zebra.jpg']]);
      });

      it('should sort the folders by name accent aware, also for the options that only apply to media', () => {
        const dirs = (s: SortingMethod): string[] => service.applySorting({
          ...all,
          directories: ['Zurich', 'Árvíztűrő', 'Aspen', 'Évian'].map(name => ({name} as SubDirectoryDTO))
        }, s, noGrouping)!.directories.map(d => d.name);
        for (const method of [SortByTypes.Name, SortByTypes.Rating, SortByTypes.PersonCount, SortByTypes.FileSize]) {
          expect(dirs({method, ascending: true}), SortByTypes[method]).toEqual(['Árvíztűrő', 'Aspen', 'Évian', 'Zurich']);
        }
        expect(dirs({method: SortByTypes.Name, ascending: false})).toEqual(['Zurich', 'Évian', 'Aspen', 'Árvíztűrő']);
      });
    });

    it('should shuffle the same way for the same content', () => {
      const random = {method: SortByTypes.Random, ascending: null} as SortingMethod;
      const first = names(dc, random);
      expect([...first[0]].sort()).toEqual(dc.media.map((m) => m.name).sort());
      expect(names(dc, random)).toEqual(first);
    });

    describe('by directory', () => {
      // as the backend stores them: the root is ./ and ., its subdirectories are in ./
      const dir = (path: string, name: string) => ({path, name});
      const inDir = (name: string, directory: { path: string; name: string }): MediaDTO =>
        ({name, directory, metadata: {size: {width: 10, height: 10}}} as unknown as MediaDTO);
      const searchResult = (): DirectoryContent => ({
        directories: [],
        metaFile: [],
        media: [
          inDir('1.jpg', dir('2020/', 'Summer')),
          inDir('2.jpg', dir('2021/', 'Summer')),
          inDir('r.jpg', dir('./', '.')),
          inDir('y.jpg', dir('./', '2021')),
          inDir('t.jpg', dir('./', '2020 trip')),
          inDir('3.jpg', dir('2020/', 'Summer')),
          inDir('x.jpg', dir('./', '2020')),
          inDir('4.jpg', dir('2021/', 'Summer')),
          inDir('w.jpg', dir('2021\\', 'Winter')), // a Windows server
        ]
      });
      // the tree: a directory is right before its subdirectories, same-named directories are not mixed
      const tree = [['r.jpg'], ['x.jpg'], ['1.jpg', '3.jpg'], ['t.jpg'], ['y.jpg'], ['2.jpg', '4.jpg'], ['w.jpg']];

      it('should sort in tree order', () => {
        expect(names(searchResult(), {method: SortByTypes.Directory, ascending: true})).toEqual([tree.flat()]);
      });

      it('should reverse the tree order when descending', () => {
        expect(names(searchResult(), {method: SortByTypes.Directory, ascending: false})).toEqual([tree.flat().reverse()]);
      });

      it('should group by the whole path, with / also on Windows and Home for the root', () => {
        const groups = service.applySorting(searchResult(), {method: SortByTypes.Name, ascending: true},
          {method: GroupByTypes.Directory, ascending: true})!.mediaGroups;
        expect(groups.map(g => [g.name, g.directoryPath])).toEqual([
          ['Home', '.'], ['2020', '2020'], ['2020/Summer', '2020/Summer'], ['2020 trip', '2020 trip'],
          ['2021', '2021'], ['2021/Summer', '2021/Summer'], ['2021/Winter', '2021/Winter']
        ]);
        expect(groups.map(g => g.media.map(m => m.name))).toEqual(tree);
      });

      it('should label the scroll indicator with the path', () => {
        const fn = service.getScrollLabelFn({method: SortByTypes.Directory, ascending: true}, noGrouping);
        expect(searchResult().media.map(m => fn?.label(m))).toEqual(['2020/Summer', '2021/Summer', 'Home', '2021', '2020 trip',
          '2020/Summer', '2020', '2021/Summer', '2021/Winter']);
      });
    });
  });

  describe('getScrollLabelFn', () => {
    const photo = detailedMedia('Bravo.jpg', Date.UTC(2021, 5, 30, 23, 30), 4, 2, 3 * 1024 * 1024);
    const label = (s: SortingMethod, g: GroupingMethod) => service.getScrollLabelFn(s, g)?.label(photo);
    const sortBy = (method: SortingMethod['method']): SortingMethod => ({method, ascending: true});
    const groupBy = (method: GroupingMethod['method']): GroupingMethod => ({method, ascending: true});
    let mode: ScrollLabelModes;
    let ignoreOffset: boolean;

    beforeEach(() => {
      mode = Config.Gallery.NavBar.showScrollLabel;
      ignoreOffset = Config.Gallery.ignoreTimestampOffset;
      Config.Gallery.NavBar.showScrollLabel = ScrollLabelModes.always;
    });

    afterEach(() => {
      Config.Gallery.NavBar.showScrollLabel = mode;
      Config.Gallery.ignoreTimestampOffset = ignoreOffset;
    });

    it('should be the month and year for the date order', () => {
      expect(label(sortBy(SortByTypes.Date), groupBy(GroupByTypes.NoGrouping))).toBe('June 2021');
    });

    it('should be empty for a media without date', () => {
      const undated = {name: 'a.jpg', metadata: {size: {width: 10, height: 10}}} as unknown as MediaDTO;
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Date), groupBy(GroupByTypes.NoGrouping))?.label(undated)).toBe('');
    });

    it('should use the time zone handling of the date grouping', () => {
      const withOffset = {...photo, metadata: {...photo.metadata, creationDateOffset: '+02:00'}} as MediaDTO;
      Config.Gallery.ignoreTimestampOffset = true;
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Date), groupBy(GroupByTypes.NoGrouping))?.label(withOffset)).toBe('July 2021');
      Config.Gallery.ignoreTimestampOffset = false;
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Date), groupBy(GroupByTypes.NoGrouping))?.label(withOffset)).toBe('June 2021');
    });

    it('should reuse the group names of the other orders', () => {
      expect(label(sortBy(SortByTypes.Name), groupBy(GroupByTypes.NoGrouping))).toBe('B');
      expect(label(sortBy(SortByTypes.Rating), groupBy(GroupByTypes.NoGrouping))).toBe('4');
      expect(label(sortBy(SortByTypes.FileSize), groupBy(GroupByTypes.NoGrouping))).toBe('2 - 5 MB');
      expect(label(sortBy(SortByTypes.PersonCount), groupBy(GroupByTypes.NoGrouping))).toBe('2');
    });

    it('should not have a label for the random order', () => {
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Random), groupBy(GroupByTypes.NoGrouping))).toBeNull();
    });

    it('should follow the grouping and not the sorting', () => {
      // grouped by name, sorted by date: the dates jump back and forth with every group
      expect(label(sortBy(SortByTypes.Date), groupBy(GroupByTypes.Name))).toBe('B');
      // grouped by date, sorted by name: the dates are in order
      expect(label(sortBy(SortByTypes.Name), groupBy(GroupByTypes.Date))).toBe('June 2021');
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Name), groupBy(GroupByTypes.Date))?.order).toBe(SortByTypes.Date);
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Rating), groupBy(GroupByTypes.NoGrouping))?.order).toBe(SortByTypes.Rating);
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Date), groupBy(GroupByTypes.NoGrouping))).not.toBeNull();
    });

    it('should have no label in never mode', () => {
      Config.Gallery.NavBar.showScrollLabel = ScrollLabelModes.never;
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Date), groupBy(GroupByTypes.Date))).toBeNull();
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Name), groupBy(GroupByTypes.NoGrouping))).toBeNull();
    });

    it('should have a label only for the date order in date mode', () => {
      Config.Gallery.NavBar.showScrollLabel = ScrollLabelModes.date;
      expect(label(sortBy(SortByTypes.Name), groupBy(GroupByTypes.Date))).toBe('June 2021');
      expect(label(sortBy(SortByTypes.Date), groupBy(GroupByTypes.NoGrouping))).toBe('June 2021');
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Date), groupBy(GroupByTypes.Name))).toBeNull();
      expect(service.getScrollLabelFn(sortBy(SortByTypes.Name), groupBy(GroupByTypes.NoGrouping))).toBeNull();
    });
  });
});
