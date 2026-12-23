/* eslint-disable no-case-declarations */
import {DatabaseType} from '../../../common/config/Enums';
import {AutoCompleteItem} from '../../../common/entities/AutoCompleteItem';
import {SearchResultDTO} from '../../../common/entities/SearchResultDTO';
import {SQLConnection} from './SQLConnection';
import {PhotoEntity} from './enitites/PhotoEntity';
import {VideoEntity} from './enitites/VideoEntity';
import {DirectoryEntity} from './enitites/DirectoryEntity';
import {MediaEntity} from './enitites/MediaEntity';
import {PersonEntry} from './enitites/person/PersonEntry';
import {Brackets, ObjectLiteral, SelectQueryBuilder, WhereExpressionBuilder} from 'typeorm';
import {Config} from '../../../common/config/private/Config';
import {
  ANDSearchQuery,
  DatePatternFrequency,
  DatePatternSearch,
  DistanceSearch,
  ListSearchQueryTypes,
  MediaPathsSearch,
  NegatableSearchQuery,
  MediaTypeSearch,
  OrientationSearch,
  ORSearchQuery,
  RangeSearch,
  SearchListQuery,
  SearchQueryDTO,
  SearchQueryTypes,
  SomeOfSearchQuery,
  TextSearch,
  TextSearchQueryMatchTypes,
  TextSearchQueryTypes,
} from '../../../common/entities/SearchQueryDTO';
import {ObjectManagers} from '../ObjectManagers';
import {Utils} from '../../../common/Utils';
import {FileEntity} from './enitites/FileEntity';
import {foldText, sqlFoldsText, SQL_COLLATE} from './enitites/EntityUtils';
import {GroupSortByTypes, SortByTypes, SortingMethod} from '../../../common/entities/SortingMethods';
import {SessionContext} from '../SessionContext';
import {ExtensionDecorator} from '../extension/events/ExtensionDecorator';
import * as path from 'node:path';
import {SearchQueryTooLargeException} from '../../exceptions/SearchQueryTooLargeException';
import {GalleryManager} from './GalleryManager';

export class SearchManager {
  /**
   * Limit of a search query after its SOME_OF parts are flattened, see checkFlattenedSize.
   * It is the number of SQL parameters that SQLite allows: it would refuse a larger query anyway,
   * but only after building it blocked the server (seconds and hundreds of MBs, or worse). MySQL has no such limit.
   */
  private static readonly MAX_FLATTENED_SIZE = 32766;

  private DIRECTORY_SELECT = [
    'directory.id',
    'directory.name',
    'directory.path',
  ];
  // makes all search query params unique, so typeorm won't mix them
  private queryIdBase = 0;

  // The value of a param of like()
  private static likeValue(value: string): string {
    return sqlFoldsText() ? foldText(value)! : value;
  }

  /**
   * A text condition that ignores the accents and the case as far as the DB can, see sqlFoldsText().
   * @param escape '\' escapes the wildcards of the value (MySQL does it by default, SQLite only with ESCAPE)
   * @param wrap an SQL expression around the compared text (not around the IS NOT NULL check)
   */
  private static like(field: string, param: string, options: { negate?: boolean, escape?: boolean, wrap?: (expr: string) => string } = {}): string {
    const op = options.negate ? 'NOT LIKE' : 'LIKE';
    const wrap = options.wrap ?? ((expr: string): string => expr);
    if (Config.Database.type === DatabaseType.sqlite) {
      const esc = options.escape ? ' ESCAPE \'\\\'' : '';
      if (!sqlFoldsText()) {
        return `${wrap(field)} ${op} :${param}${esc}`;
      }
      // most captions, keywords and persons are empty: those rows need no call of the JS function (idea from #1218).
      // FALSE instead of NULL makes no difference, as the conditions are never negated with NOT (...)
      // The raw column is checked and folded, so the wrap runs once and only for rows that have a text.
      return `(${field} IS NOT NULL AND ${wrap(`fold(${field})`)} ${op} :${param}${esc})`;
    }
    return `${wrap(field)} ${op} :${param} COLLATE ${SQL_COLLATE}`;
  }

  // Whether an autocomplete text contains what was typed, ignoring the accents and the case (like MySQL's SQL_COLLATE)
  private static containsText(text: string, value: string): boolean {
    return foldText(text)!.toLowerCase().includes(foldText(value)!.toLowerCase());
  }

  public static setSorting<T extends ObjectLiteral>(
    query: SelectQueryBuilder<T>,
    sortings: SortingMethod[]
  ): SelectQueryBuilder<T> {
    if (!sortings || !Array.isArray(sortings)) {
      return query;
    }
    if (sortings.findIndex(s => s.method == SortByTypes.Random) !== -1 && sortings.length > 1) {
      throw new Error('Error during applying sorting: Can\' randomize and also sort the result. Bad input:' + sortings.map(s => GroupSortByTypes[s.method]).join(', '));
    }
    for (const sort of sortings) {
      switch (sort.method) {
        case SortByTypes.Date:
          if (Config.Gallery.ignoreTimestampOffset === true) {
            query.addOrderBy('media.metadata.creationDate + (coalesce(media.metadata.creationDateOffset,0) * 60000)', sort.ascending ? 'ASC' : 'DESC');
          } else {
            query.addOrderBy('media.metadata.creationDate', sort.ascending ? 'ASC' : 'DESC');
          }
          break;
        case SortByTypes.Rating:
          query.addOrderBy('media.metadata.rating', sort.ascending ? 'ASC' : 'DESC');
          break;
        case SortByTypes.Name:
          query.addOrderBy('media.name', sort.ascending ? 'ASC' : 'DESC');
          break;
        case SortByTypes.Directory:
          // Not the same order as the frontend's (GallerySortingService): that compares the paths segment by segment
          // (tree order: 2020, 2020/Summer, 2021) with a numeric collator. Here it is the parent path first
          // (2020, 2021, 2020/Summer) in the DB's collation, as the tree order needs a string concat that
          // differs between SQLite and MySQL. The frontend re-sorts the results anyway; this order only decides
          // which media survive the maxMediaResult limit and which one is the cover with AlbumCover.Sorting.
          query.addOrderBy('directory.path', sort.ascending ? 'ASC' : 'DESC');
          query.addOrderBy('directory.name', sort.ascending ? 'ASC' : 'DESC');
          query.addOrderBy('media.name', sort.ascending ? 'ASC' : 'DESC');
          break;
        case SortByTypes.PersonCount:
          query.addOrderBy('media.metadata.personsLength', sort.ascending ? 'ASC' : 'DESC');
          break;
        case SortByTypes.FileSize:
          query.addOrderBy('media.metadata.fileSize', sort.ascending ? 'ASC' : 'DESC');
          break;
        case SortByTypes.Random:
          if (Config.Database.type === DatabaseType.mysql) {
            query.groupBy('RAND(), media.id');
          } else {
            query.groupBy('RANDOM()');
          }
          break;
      }
    }

    return query;
  }

  private static autoCompleteItemsUnique(
    array: AutoCompleteItem[]
  ): AutoCompleteItem[] {
    const a = array.concat();
    for (let i = 0; i < a.length; ++i) {
      for (let j = i + 1; j < a.length; ++j) {
        if (a[i].equals(a[j])) {
          a.splice(j--, 1);
        }
      }
    }

    return a;
  }

  private static projectAutoComplete(q: SelectQueryBuilder<PhotoEntity>, session: SessionContext): void {
    if (session.projectionQuery) {
      if (session.hasDirectoryProjection) {
        q.leftJoin('media.directory', 'directory');
      }
      q.andWhere(session.projectionQuery);
    }
  }

  /**
   * A row is a photo's whole comma-joined keyword list, so LIMIT counts lists, not keywords.
   * Every round cuts the keywords found so far out of the list before matching,
   * so each returned row has a new keyword and the query can still stop early.
   */
  private async autoCompleteKeywords(session: SessionContext, value: string): Promise<string[]> {
    const limit = Config.Search.AutoComplete.ItemsPerCategory.keyword;
    const found = new Set<string>();
    if (value.includes(',')) { // a keyword can't contain a comma
      return [];
    }
    const repository = (await SQLConnection.getConnection()).getRepository(PhotoEntity);
    while (found.size < limit) {
      const params: Record<string, string> = {valueKW: SearchManager.likeValue('%' + value + '%')};
      let field = Config.Database.type === DatabaseType.mysql ?
        'CONCAT(\',\', media.metadata.keywords, \',\')' : '(\',\' || media.metadata.keywords || \',\')';
      [...found].forEach((k, i) => {
        params['foundKW' + i] = ',' + k + ',';
        field = `REPLACE(${field}, :foundKW${i}, ',')`;
      });
      const q = repository
        .createQueryBuilder('media')
        .select('DISTINCT(media.metadata.keywords)')
        .where(SearchManager.like(field, 'valueKW'), params);
      SearchManager.projectAutoComplete(q, session);
      const sizeBefore = found.size;
      for (const r of await q.limit(limit - found.size).getRawMany<{ metadataKeywords: string }>()) {
        r.metadataKeywords.split(',')
          .filter((k) => found.size < limit && SearchManager.containsText(k, value))
          .forEach((k) => found.add(k));
      }
      if (found.size === sizeBefore) { // no row with a new keyword
        break;
      }
    }
    return [...found];
  }

  // One query per column, so a row is one suggestion and LIMIT counts suggestions.
  private async autoCompletePositions(session: SessionContext, value: string): Promise<string[]> {
    const limit = Config.Search.AutoComplete.ItemsPerCategory.position;
    const found = new Set<string>();
    const repository = (await SQLConnection.getConnection()).getRepository(PhotoEntity);
    for (const column of ['city', 'country', 'state']) {
      if (found.size >= limit) {
        break;
      }
      const field = 'media.metadata.positionData.' + column;
      const q = repository
        .createQueryBuilder('media')
        .select(`DISTINCT(${field})`, 'name')
        .where(SearchManager.like(field, 'value'), {value: SearchManager.likeValue('%' + value + '%')});
      if (found.size > 0) { // the same name can be a city and a state
        q.andWhere(`${field} NOT IN (:...found)`, {found: [...found]});
      }
      SearchManager.projectAutoComplete(q, session);
      (await q.limit(limit - found.size).getRawMany<{ name: string }>())
        .forEach((r) => found.add(r.name));
    }
    return [...found];
  }

  async autocomplete(
    session: SessionContext,
    value: string,
    type: SearchQueryTypes
  ): Promise<AutoCompleteItem[]> {
    const connection = await SQLConnection.getConnection();

    const photoRepository = connection.getRepository(PhotoEntity);
    const mediaRepository = connection.getRepository(MediaEntity);
    const personRepository = connection.getRepository(PersonEntry);
    const directoryRepository = connection.getRepository(DirectoryEntity);

    const partialResult: AutoCompleteItem[][] = [];

    if (
      type === SearchQueryTypes.any_text ||
      type === SearchQueryTypes.keyword
    ) {
      partialResult.push(this.encapsulateAutoComplete(
        await this.autoCompleteKeywords(session, value),
        SearchQueryTypes.keyword
      ));
    }

    if (
      type === SearchQueryTypes.any_text ||
      type === SearchQueryTypes.person
    ) {
      // make sure all persons have up-to-date cache
      await ObjectManagers.getInstance().PersonManager.getAll(session);
      partialResult.push(
        this.encapsulateAutoComplete(
          (
            await personRepository
              .createQueryBuilder('person')
              .select('DISTINCT(person.name), cache.count')
              .leftJoin('person.cache', 'cache', 'cache.projectionKey = :pk', {pk: session.user.projectionKey})
              .where(SearchManager.like('person.name', 'value'), {
                value: SearchManager.likeValue('%' + value + '%'),
              })
              .andWhere('cache.count > 0 AND cache.valid = 1')
              .limit(
                Config.Search.AutoComplete.ItemsPerCategory.person
              )
              .orderBy('cache.count', 'DESC')
              .getRawMany<{ name: string }>()
          ).map((r) => r.name),
          SearchQueryTypes.person
        )
      );
    }

    if (
      type === SearchQueryTypes.any_text ||
      type === SearchQueryTypes.position ||
      type === SearchQueryTypes.distance
    ) {
      partialResult.push(this.encapsulateAutoComplete(
        await this.autoCompletePositions(session, value),
        type === SearchQueryTypes.distance ? type : SearchQueryTypes.position
      ));
    }

    if (
      type === SearchQueryTypes.any_text ||
      type === SearchQueryTypes.file_name
    ) {
      const q = mediaRepository
        .createQueryBuilder('media')
        .select('DISTINCT(media.name)')
        .where(SearchManager.like('media.name', 'value'), {
          value: SearchManager.likeValue('%' + value + '%'),
        });


      if (session.projectionQuery) {
        if (session.hasDirectoryProjection) {
          q.leftJoin('media.directory', 'directory');
        }
        q.andWhere(session.projectionQuery);
      }
      q.limit(
        Config.Search.AutoComplete.ItemsPerCategory.fileName
      );
      partialResult.push(
        this.encapsulateAutoComplete(
          (
            await q.getRawMany<{ name: string }>()
          ).map((r) => r.name),
          SearchQueryTypes.file_name
        )
      );
    }

    if (
      type === SearchQueryTypes.any_text ||
      type === SearchQueryTypes.caption
    ) {
      const q = photoRepository
        .createQueryBuilder('media')
        .select('DISTINCT(media.metadata.caption) as caption')
        .where(
          SearchManager.like('media.metadata.caption', 'value'),
          {value: SearchManager.likeValue('%' + value + '%')}
        );

      if (session.projectionQuery) {
        if (session.hasDirectoryProjection) {
          q.leftJoin('media.directory', 'directory');
        }
        q.andWhere(session.projectionQuery);
      }
      q.limit(
        Config.Search.AutoComplete.ItemsPerCategory.caption
      );
      partialResult.push(
        this.encapsulateAutoComplete(
          (
            await q.getRawMany<{ caption: string }>()
          ).map((r) => r.caption),
          SearchQueryTypes.caption
        )
      );
    }

    if (
      type === SearchQueryTypes.any_text ||
      type === SearchQueryTypes.title
    ) {
      const q = photoRepository
        .createQueryBuilder('media')
        .select('DISTINCT(media.metadata.title) as title')
        .where(
          SearchManager.like('media.metadata.title', 'value'),
          {value: SearchManager.likeValue('%' + value + '%')}
        );

      if (session.projectionQuery) {
        if (session.hasDirectoryProjection) {
          q.leftJoin('media.directory', 'directory');
        }
        q.andWhere(session.projectionQuery);
      }
      q.limit(
        Config.Search.AutoComplete.ItemsPerCategory.title
      );
      partialResult.push(
        this.encapsulateAutoComplete(
          (
            await q.getRawMany<{ title: string }>()
          ).map((r) => r.title),
          SearchQueryTypes.title
        )
      );
    }

    if (
      type === SearchQueryTypes.any_text ||
      type === SearchQueryTypes.directory
    ) {
      const dirQ = directoryRepository
        .createQueryBuilder('directory')
        .leftJoinAndSelect('directory.cache', 'cache', 'cache.projectionKey = :pk AND cache.valid = 1', {pk: session.user.projectionKey})
        .where(SearchManager.like('directory.name', 'value'), {
          value: SearchManager.likeValue('%' + value + '%'),
        })
        .andWhere('(cache.recursiveMediaCount > 0 OR cache.id is NULL)');
      session.directoryAccess.filterDirectoryQuery(dirQ, 'directory');
      const dirs = await dirQ
        .limit(
          Config.Search.AutoComplete.ItemsPerCategory.directory
        )
        .getMany();
      // fill cache as we need it for this autocomplete search
      for (const dir of dirs) {
        if (!dir.cache?.valid) {
          dir.cache = await ObjectManagers.getInstance().ProjectedCacheManager.setAndGetCacheForDirectory(connection, session, dir);
        }
      }
      partialResult.push(
        this.encapsulateAutoComplete(
          dirs.filter(d => d.cache.valid && session.directoryAccess.isListedInSearch(d.cache)).map((r) => r.name),
          SearchQueryTypes.directory
        )
      );
    }

    const result: AutoCompleteItem[] = [];

    while (result.length < Config.Search.AutoComplete.ItemsPerCategory.maxItems) {
      let adding = false;
      for (let i = 0; i < partialResult.length; ++i) {
        const item = partialResult[i].shift(); // first elements are more important
        if (!item) {
          continue;
        }
        result.push(item);
        adding = true;
      }
      if (!adding) {
        break;
      }
    }


    return SearchManager.autoCompleteItemsUnique(result);
  }

  @ExtensionDecorator(e => e.gallery.SearchManager.search)
  public async search(session: SessionContext, queryIN: SearchQueryDTO): Promise<SearchResultDTO> {
    const query = await this.prepareQuery(queryIN);
    const connection = await SQLConnection.getConnection();

    const result: SearchResultDTO = {
      searchQuery: queryIN,
      directories: [],
      media: [],
      metaFile: [],
      resultOverflow: false,
    };

    const q = connection
      .getRepository(MediaEntity)
      .createQueryBuilder('media')
      .select(['media', ...this.DIRECTORY_SELECT])
      .where(this.buildWhereQuery(query))
      .leftJoin('media.directory', 'directory')
      .limit(Config.Search.maxMediaResult + 1);

    if (session.projectionQuery) {
      q.andWhere(session.projectionQuery);
    }

    try {
      result.media = await q.getMany();
    } catch (err) {
      throw SearchQueryTooLargeException.fromDBError(err);
    }

    if (result.media.length > Config.Search.maxMediaResult) {
      result.resultOverflow = true;
    }


    if (Config.Search.listMetafiles === true) {
      const dIds = Array.from(new Set(result.media.map(m => (m.directory as unknown as { id: number }).id)));
      result.metaFile = [];
      if (dIds.length > 0) {
        result.metaFile = await connection
          .getRepository(FileEntity)
          .createQueryBuilder('file')
          .select(['file', ...this.DIRECTORY_SELECT])
          .where(`file.directoryId IN(${dIds.join(',')})`)
          .leftJoin('file.directory', 'directory')
          .getMany();
      }
    }

    if (Config.Search.listDirectories === true) {
      const dirQuery = this.filterDirectoryQuery(query);
      if (dirQuery !== null) {
        const dirSQLQuery = connection
          .getRepository(DirectoryEntity)
          .createQueryBuilder('directory')
          .where(this.buildWhereQuery(dirQuery, true));
        session.directoryAccess.filterDirectoryQuery(dirSQLQuery, 'directory');
        result.directories = await dirSQLQuery
          .leftJoin('directory.cache', 'cache', 'cache.projectionKey = :pk AND cache.valid = 1', {pk: session.user.projectionKey})
          .leftJoin('cache.cover', 'cover')
          .leftJoin('cover.directory', 'coverDirectory')
          .limit(Config.Search.maxDirectoryResult + 1)
          .select([
            'directory',
            'cache.valid',
            'cache.oldestMedia',
            'cache.youngestMedia',
            'cache.mediaCount',
            'cache.recursiveMediaCount',
            'cover.name',
            'coverDirectory.name',
            'coverDirectory.path',
          ])
          .getMany();

        // setting covers
        if (result.directories) {
          await ObjectManagers.getInstance().GalleryManager.fillCacheForSubDirs(connection, session, result.directories);
        }
        // do not show empty directories in search results
        result.directories = result.directories.filter(d => session.directoryAccess.isListedInSearch(d.cache));
        if (
          result.directories.length > Config.Search.maxDirectoryResult
        ) {
          result.resultOverflow = true;
        }
      }
    }

    return result;
  }

  public async getNMedia(session: SessionContext, query: SearchQueryDTO, sortings: SortingMethod[], take: number, photoOnly = false) {
    const connection = await SQLConnection.getConnection();
    const sqlQuery: SelectQueryBuilder<PhotoEntity> = connection
      .getRepository(photoOnly ? PhotoEntity : MediaEntity)
      .createQueryBuilder('media')
      .select(['media', ...this.DIRECTORY_SELECT])
      .innerJoin('media.directory', 'directory')
      .where(await this.prepareAndBuildWhereQuery(query));

    if (session.projectionQuery) {
      sqlQuery.andWhere(session.projectionQuery);
    }
    SearchManager.setSorting(sqlQuery, sortings);

    return sqlQuery.limit(take).getMany();

  }

  public async getCount(session: SessionContext, query: SearchQueryDTO): Promise<number> {
    const connection = await SQLConnection.getConnection();

    const q = connection
      .getRepository(MediaEntity)
      .createQueryBuilder('media')
      .innerJoin('media.directory', 'directory')
      .where(await this.prepareAndBuildWhereQuery(query));
    if (session.projectionQuery) {
      q.andWhere(session.projectionQuery);
    }
    return await q.getCount();
  }

  public prepareAndBuildWhereQuery(queryIN: SearchQueryDTO, directoryOnly?: false, aliases?: Record<string, string>): Promise<Brackets>;
  /**
   * directoryOnly: null if the query has no directory related part
   */
  public prepareAndBuildWhereQuery(queryIN: SearchQueryDTO, directoryOnly: boolean, aliases?: Record<string, string>): Promise<Brackets | null>;
  public async prepareAndBuildWhereQuery(
    queryIN: SearchQueryDTO, directoryOnly = false,
    aliases: Record<string, string> = {}): Promise<Brackets | null> {
    let query = await this.prepareQuery(queryIN);
    if (directoryOnly) {
      const dirQuery = this.filterDirectoryQuery(query);
      if (dirQuery === null) {
        return null;
      }
      query = dirQuery;
    }
    return this.buildWhereQuery(query, directoryOnly, aliases);
  }

  public async prepareQuery(queryIN: SearchQueryDTO): Promise<SearchQueryDTO> {
    let query: SearchQueryDTO = await this.replaceExtensionTerms(Utils.clone(queryIN));
    query = this.expandDirectoryGlobs(query);
    query = this.assignQueryIDs(query); // assign local ids before flattening SOME_OF queries
    this.checkFlattenedSize(query);
    query = this.flattenSameOfQueries(query);
    query = await this.getGPSData(query);
    query = this.convertMatchTypeToGlob(query);
    return query;
  }

  /**
   * Does nothing on its own: extensions replace their own search terms here. It gets a copy that they can change.
   */
  @ExtensionDecorator(e => e.gallery.SearchManager.prepareQuery)
  private async replaceExtensionTerms(query: SearchQueryDTO): Promise<SearchQueryDTO> {
    return query;
  }

  /**
   * Builds the SQL Where query from search query
   * @param query input search query
   * @param directoryOnly Only builds directory related queries
   * @param aliases for SQL alias mapping
   * @private
   */
  public buildWhereQuery(
    query: SearchQueryDTO,
    directoryOnly = false,
    aliases: Record<string, string> = {}
  ): Brackets {
    const queryId = (query as SearchQueryDTOWithID).queryId;
    switch (query.type) {
      case SearchQueryTypes.AND:
        return new Brackets((q): unknown => {
          (query as ANDSearchQuery).list.forEach((sq) => {
              q.andWhere(this.buildWhereQuery(sq, directoryOnly, aliases));
            }
          );
          return q;
        });
      case SearchQueryTypes.OR:
        return new Brackets((q): unknown => {
          (query as ANDSearchQuery).list.forEach((sq) => {
              q.orWhere(this.buildWhereQuery(sq, directoryOnly, aliases));
            }
          );
          return q;
        });

      case SearchQueryTypes.distance:
        if (directoryOnly) {
          throw new Error('not supported in directoryOnly mode');
        }
        /**
         * This is a best effort calculation, not fully accurate in order to have higher performance.
         * see: https://stackoverflow.com/a/50506609
         */
        const earth = 6378.137; // radius of the earth in kilometer
        const latDelta = 1 / (((2 * Math.PI) / 360) * earth); // 1 km in degree
        const lonDelta = 1 / (((2 * Math.PI) / 360) * earth); // 1 km in degree
        const gps = (query as DistanceSearch).from.GPSData;
        if (gps?.latitude == null || gps.longitude == null) {
          throw new Error('Distance search query has no GPS coordinates');
        }

        // TODO: properly handle latitude / longitude boundaries
        const trimRange = (value: number, min: number, max: number): number => {
          return Math.min(Math.max(value, min), max);
        };

        const minLat = trimRange(
          gps.latitude -
          (query as DistanceSearch).distance * latDelta,
          -90,
          90
        );
        const maxLat = trimRange(
          gps.latitude +
          (query as DistanceSearch).distance * latDelta,
          -90,
          90
        );
        const minLon = trimRange(
          gps.longitude -
          ((query as DistanceSearch).distance * lonDelta) /
          Math.cos(minLat * (Math.PI / 180)),
          -180,
          180
        );
        const maxLon = trimRange(
          gps.longitude +
          ((query as DistanceSearch).distance * lonDelta) /
          Math.cos(maxLat * (Math.PI / 180)),
          -180,
          180
        );

        return new Brackets((q): unknown => {
          const textParam: Record<string, number | string> = {};
          textParam['maxLat' + queryId] = maxLat;
          textParam['minLat' + queryId] = minLat;
          textParam['maxLon' + queryId] = maxLon;
          textParam['minLon' + queryId] = minLon;
          if (!(query as DistanceSearch).negate) {
            q.where(
              `media.metadata.positionData.GPSData.latitude < :maxLat${queryId}`,
              textParam
            );
            q.andWhere(
              `media.metadata.positionData.GPSData.latitude > :minLat${queryId}`,
              textParam
            );
            q.andWhere(
              `media.metadata.positionData.GPSData.longitude < :maxLon${queryId}`,
              textParam
            );
            q.andWhere(
              `media.metadata.positionData.GPSData.longitude > :minLon${queryId}`,
              textParam
            );
          } else {
            q.where(
              `media.metadata.positionData.GPSData.latitude > :maxLat${queryId}`,
              textParam
            );
            q.orWhere(
              `media.metadata.positionData.GPSData.latitude < :minLat${queryId}`,
              textParam
            );
            q.orWhere(
              `media.metadata.positionData.GPSData.longitude > :maxLon${queryId}`,
              textParam
            );
            q.orWhere(
              `media.metadata.positionData.GPSData.longitude < :minLon${queryId}`,
              textParam
            );
          }
          return q;
        });

      case SearchQueryTypes.rating:
      case SearchQueryTypes.date:
      case SearchQueryTypes.person_count:
      case SearchQueryTypes.resolution:
        if (directoryOnly) {
          throw new Error('not supported in directoryOnly mode');
        }
        if (typeof (query as RangeSearch).min === 'undefined' && typeof (query as RangeSearch).max === 'undefined') {
          throw new Error(
            `Invalid search query: ${SearchQueryTypes[query.type]}(type: ${query.type}) query should contain min or max value. Query got: ${JSON.stringify(query)}`
          );
        }

        let field = '';
        let timeOffset = '';
        let min = (query as RangeSearch).min;
        let max = (query as RangeSearch).max;

        switch (query.type) {
          case SearchQueryTypes.date:
            timeOffset = Config.Gallery.ignoreTimestampOffset === true ? ' + (coalesce(media.metadata.creationDateOffset,0) * 60000)' : '';
            field = 'media.metadata.creationDate';
            break;

          case SearchQueryTypes.rating:
            field = 'media.metadata.rating';
            break;

          case SearchQueryTypes.person_count:
            field = 'media.metadata.personsLength';
            break;

          case SearchQueryTypes.resolution:
            field = 'media.metadata.size.width * media.metadata.size.height';
            if (min) {
              min *= 1000 * 1000;
            }
            if (max) {
              max *= 1000 * 1000;
            }
            break;
        }


        // dates are searched by whole days: the parser and the query builder give the max as midnight of the last day,
        // so the range ends right before the next day starts
        let maxRelation = '<=';
        if (query.type === SearchQueryTypes.date && typeof max !== 'undefined') {
          max += 24 * 60 * 60 * 1000;
          maxRelation = '<';
        }

        return new Brackets((q): unknown => {
          const negate = (query as NegatableSearchQuery).negate === true;
          const textParam: Record<string, unknown> = {};
          // reminder: !(a && b) = (!a || !b)
          const whereFN = negate ? 'orWhere' : 'andWhere';
          if (typeof min !== 'undefined') {
            textParam['min' + queryId] = min;
            q.where(
              `${field} ${timeOffset} ${negate ? '<' : '>='} :min${queryId}`,
              textParam
            );
          }
          if (typeof max !== 'undefined') {
            textParam['max' + queryId] = max;
            const relation = negate ? (maxRelation === '<' ? '>=' : '>') : maxRelation;
            q[typeof min !== 'undefined' ? whereFN : 'where'](
              `${field} ${timeOffset} ${relation} :max${queryId}`,
              textParam
            );
          }

          return q;
        });

      case SearchQueryTypes.orientation:
        if (directoryOnly) {
          throw new Error('not supported in directoryOnly mode');
        }
        return new Brackets((q): unknown => {
          const {landscape, negate} = query as OrientationSearch;
          const relation = landscape ? (negate ? '<' : '>=') : (negate ? '>' : '<=');
          q.where(`media.metadata.size.width ${relation} media.metadata.size.height`);
          return q;
        });

      case SearchQueryTypes.media_type: {
        if (directoryOnly) {
          throw new Error('not supported in directoryOnly mode');
        }
        const mediaType = (query as MediaTypeSearch).mediaType;
        if (mediaType !== 'photo' && mediaType !== 'video') {
          throw new Error('Invalid search query: unknown media type: ' + String(mediaType));
        }
        return new Brackets((q): unknown => {
          const textParam: Record<string, unknown> = {};
          // the discriminator column of the media table: TypeORM stores the entity class name
          textParam['mediaType' + queryId] = mediaType === 'video' ? VideoEntity.name : PhotoEntity.name;
          q.where(`media.type = :mediaType${queryId}`, textParam);
          return q;
        });
      }

      case SearchQueryTypes.date_pattern: {
        if (directoryOnly) {
          throw new Error('not supported in directoryOnly mode');
        }
        const tq = query as DatePatternSearch;

        return new Brackets((q): unknown => {
          // Fixed frequency
          if ((tq.frequency === DatePatternFrequency.years_ago ||
            tq.frequency === DatePatternFrequency.months_ago ||
            tq.frequency === DatePatternFrequency.weeks_ago ||
            tq.frequency === DatePatternFrequency.days_ago)) {

            if (tq.agoNumber == null || isNaN(tq.agoNumber)) {
              throw new Error('ago number is missing on date pattern search query with frequency: ' + DatePatternFrequency[tq.frequency] + ', ago number: ' + tq.agoNumber);
            }
            const to = new Date();
            to.setHours(0, 0, 0, 0);
            to.setUTCDate(to.getUTCDate() + 1);

            switch (tq.frequency) {
              case DatePatternFrequency.days_ago:
                to.setUTCDate(to.getUTCDate() - tq.agoNumber);
                break;
              case DatePatternFrequency.weeks_ago:
                to.setUTCDate(to.getUTCDate() - tq.agoNumber * 7);
                break;

              case DatePatternFrequency.months_ago:
                to.setTime(Utils.addMonthToDate(to, -1 * tq.agoNumber).getTime());
                break;

              case DatePatternFrequency.years_ago:
                to.setUTCFullYear(to.getUTCFullYear() - tq.agoNumber);
                break;
            }
            const from = new Date(to);
            from.setUTCDate(from.getUTCDate() - tq.daysLength);

            const textParam: Record<string, unknown> = {};
            textParam['to' + queryId] = to.getTime();
            textParam['from' + queryId] = from.getTime();
            if (tq.negate) {
              if (Config.Gallery.ignoreTimestampOffset === true) {
                q.where(
                  `(media.metadata.creationDate + (coalesce(media.metadata.creationDateOffset,0) * 60000)) >= :to${queryId}`,
                  textParam
                ).orWhere(`(media.metadata.creationDate + (coalesce(media.metadata.creationDateOffset,0) * 60000)) < :from${queryId}`,
                  textParam);
              } else {
                q.where(
                  `media.metadata.creationDate >= :to${queryId}`,
                  textParam
                ).orWhere(`media.metadata.creationDate < :from${queryId}`,
                  textParam);

              }
            } else {
              if (Config.Gallery.ignoreTimestampOffset === true) {
                q.where(
                  `(media.metadata.creationDate + (coalesce(media.metadata.creationDateOffset,0) * 60000)) < :to${queryId}`,
                  textParam
                ).andWhere(`(media.metadata.creationDate + (coalesce(media.metadata.creationDateOffset,0) * 60000)) >= :from${queryId}`,
                  textParam);
              } else {
                q.where(
                  `media.metadata.creationDate < :to${queryId}`,
                  textParam
                ).andWhere(`media.metadata.creationDate >= :from${queryId}`,
                  textParam);
              }
            }

          } else {
            // recurring
            // TODO: "today" is not coherent: the fixed frequencies above use the server's local day (JS),
            //  but these use the DB's clock: SQLite 'now' is UTC, MySQL CURDATE() is the MySQL server's time zone.
            //  Compute today's day/week/month in JS and pass them as parameters instead.
            //  Once fixed, SessionManager.getDayKey() only needs the local date (drop the UTC part).

            const textParam: Record<string, unknown> = {};
            textParam['diff' + queryId] = tq.daysLength;
            const addWhere = (duration: string, crossesDateBoundary: boolean) => {

              const relationEql = tq.negate ? '!=' : '=';

              // reminder: !(a&&b) = (!a || !b), that is what happening here if negate is true
              const relationTop = tq.negate ? '>' : '<=';
              const relationBottom = tq.negate ? '<=' : '>';
              // this is an XoR. during date boundary crossing we swap boolean logic again
              const whereFN = !!tq.negate !== crossesDateBoundary ? 'orWhere' : 'andWhere';


              if (Config.Database.type === DatabaseType.sqlite) {
                if (tq.daysLength == 0) {
                  if (Config.Gallery.ignoreTimestampOffset === true) {
                    q.where(
                      `CAST(strftime('${duration}',(media.metadataCreationDate + (media.metadataCreationDateOffset * 60000))/1000, 'unixepoch') AS INTEGER) ${relationEql} CAST(strftime('${duration}','now') AS INTEGER)`
                    );
                  } else {
                    q.where(
                      `CAST(strftime('${duration}',media.metadataCreationDate/1000, 'unixepoch') AS INTEGER) ${relationEql} CAST(strftime('${duration}','now') AS INTEGER)`
                    );
                  }
                } else {
                  if (Config.Gallery.ignoreTimestampOffset === true) {
                    q.where(
                      `CAST(strftime('${duration}',(media.metadataCreationDate + (media.metadataCreationDateOffset * 60000))/1000, 'unixepoch') AS INTEGER) ${relationTop} CAST(strftime('${duration}','now') AS INTEGER)`
                    )[whereFN](`CAST(strftime('${duration}',(media.metadataCreationDate + (media.metadataCreationDateOffset * 60000))/1000, 'unixepoch') AS INTEGER) ${relationBottom} CAST(strftime('${duration}','now','-:diff${queryId} day') AS INTEGER)`,
                      textParam);
                  } else {
                    q.where(
                      `CAST(strftime('${duration}',media.metadataCreationDate/1000, 'unixepoch') AS INTEGER) ${relationTop} CAST(strftime('${duration}','now') AS INTEGER)`
                    )[whereFN](`CAST(strftime('${duration}',media.metadataCreationDate/1000, 'unixepoch') AS INTEGER) ${relationBottom} CAST(strftime('${duration}','now','-:diff${queryId} day') AS INTEGER)`,
                      textParam);
                  }
                }
              } else {
                if (tq.daysLength == 0) {
                  if (Config.Gallery.ignoreTimestampOffset === true) {
                    q.where(
                      `CAST(FROM_UNIXTIME((media.metadataCreationDate + (media.metadataCreationDateOffset * 60000))/1000, '${duration}') AS SIGNED) ${relationEql} CAST(DATE_FORMAT(CURDATE(),'${duration}') AS SIGNED)`
                    );
                  } else {
                    q.where(
                      `CAST(FROM_UNIXTIME(media.metadataCreationDate/1000, '${duration}') AS SIGNED) ${relationEql} CAST(DATE_FORMAT(CURDATE(),'${duration}') AS SIGNED)`
                    );
                  }
                } else {
                  if (Config.Gallery.ignoreTimestampOffset === true) {
                    q.where(
                      `CAST(FROM_UNIXTIME((media.metadataCreationDate + (media.metadataCreationDateOffset * 60000))/1000, '${duration}') AS SIGNED) ${relationTop} CAST(DATE_FORMAT(CURDATE(),'${duration}') AS SIGNED)`
                    )[whereFN](`CAST(FROM_UNIXTIME((media.metadataCreationDate + (media.metadataCreationDateOffset * 60000))/1000, '${duration}') AS SIGNED) ${relationBottom} CAST(DATE_FORMAT((DATE_ADD(curdate(), INTERVAL -:diff${queryId} DAY)),'${duration}') AS SIGNED)`,
                      textParam);
                  } else {
                    q.where(
                      `CAST(FROM_UNIXTIME(media.metadataCreationDate/1000, '${duration}') AS SIGNED) ${relationTop} CAST(DATE_FORMAT(CURDATE(),'${duration}') AS SIGNED)`
                    )[whereFN](`CAST(FROM_UNIXTIME(media.metadataCreationDate/1000, '${duration}') AS SIGNED) ${relationBottom} CAST(DATE_FORMAT((DATE_ADD(curdate(), INTERVAL -:diff${queryId} DAY)),'${duration}') AS SIGNED)`,
                      textParam);
                  }
                }
              }
            };
            switch (tq.frequency) {
              case DatePatternFrequency.every_year:
                const d = new Date();
                if (tq.daysLength >= (Utils.isDateFromLeapYear(d) ? 366 : 365)) { // trivial result includes all photos
                  if (tq.negate) {
                    q.andWhere('FALSE');
                  }
                  return q;
                }

                const dayOfYear = Utils.getDayOfYear(d);
                addWhere('%m%d', dayOfYear - tq.daysLength < 0);
                break;
              case DatePatternFrequency.every_month:
                if (tq.daysLength >= 31) { // trivial result includes all photos
                  if (tq.negate) {
                    q.andWhere('FALSE');
                  }
                  return q;
                }
                addWhere('%d', (new Date()).getUTCDate() - tq.daysLength < 0);
                break;
              case DatePatternFrequency.every_week:
                if (tq.daysLength >= 7) { // trivial result includes all photos
                  if (tq.negate) {
                    q.andWhere('FALSE');
                  }
                  return q;
                }
                addWhere('%w', (new Date()).getUTCDay() - tq.daysLength < 0);
                break;
            }


          }

          return q;
        });
      }

      case SearchQueryTypes.SOME_OF:
        // the flattening only leaves the ones that can't match, see flattenSameOfQueries
        if ((query as SomeOfSearchQuery).list.length > 0) {
          throw new Error('Some of not supported');
        }
        return new Brackets((q): unknown => q.where('FALSE'));

      case SearchQueryTypes.media_paths:
        if (directoryOnly) {
          throw new Error('not supported in directoryOnly mode');
        }
        return this.buildMediaPathsQuery(query as MediaPathsSearch, queryId, aliases);
    }


    // this should be a text search from here on
    if (!TextSearchQueryTypes.includes(query.type)) {
      throw new Error(
        `Invalid search query: Unknown query type: ${SearchQueryTypes[query.type]}(type: ${query.type})`
      );
    }
    const matchType = (query as TextSearch).matchType;
    if (matchType !== TextSearchQueryMatchTypes.globMatch) {

      throw new Error(
        `Invalid text search query match type: ${matchType === undefined ? matchType : TextSearchQueryMatchTypes[matchType]}, it should be glob`
      );
    }

    // it should be only glob-matched text searches

    if (typeof (query as TextSearch).value === 'undefined') {
      throw new Error(
        `Invalid search query: ${SearchQueryTypes[query.type]}(type: ${query.type}) query should contain 'value' property. Query got: ${JSON.stringify(query)}`
      );
    }

    return new Brackets((q: WhereExpressionBuilder) => {
      const convertGlobToLike = (str: string): string => {
        // Match either an escaped character \\(.) or any unescaped SQL/glob special character
        return str.replace(/\\(.)|([*?%_])/g, (_: string, escaped: string | undefined, special: string | undefined) => {
          if (escaped) {
            if (escaped === '*' || escaped === '?') {
              return escaped;
            } // \* -> *, \? -> ?
            if (escaped === '\\') {
              return '\\\\';
            }                  // \\ -> \\
            return '\\' + escaped;                                 // e.g., \% -> \%
          }

          // Handle unescaped special characters
          if (special === '*') {
            return '%';
          }
          if (special === '?') {
            return '_';
          }
          return '\\' + special;                                   // % -> \%, _ -> \_
        });
      };

      const createMatchString = (str: string): string => {
        return convertGlobToLike(str);
        // MySQL uses C escape syntax in strings, details:
        // https://stackoverflow.com/questions/14926386/how-to-search-for-slash-in-mysql-and-why-escaping-not-required-for-wher
        /*
        if (Config.Database.type === DatabaseType.mysql) {
          /// this reqExp replaces the "\\" to "\\\\\"
          return '%' + str.replace(new RegExp('\\\\', 'g'), '\\\\') + '%';
        }
        return `%${str}%`;*/
      };

      // if the expression is negated, we use AND instead of OR as nowhere should that match
      const whereFN = (query as TextSearch).negate ? 'andWhere' : 'orWhere';
      const whereFNRev = (query as TextSearch).negate ? 'orWhere' : 'andWhere';

      // A double space in a name is usually a typo, and the search query parser collapses it (#1309),
      // so runs of spaces are collapsed on both sides. The three REPLACEs collapse up to 8 spaces.
      const collapseSpaces = (fieldName: string): string =>
        `REPLACE(REPLACE(REPLACE(${fieldName}, '  ', ' '), '  ', ' '), '  ', ' ')`;
      const textValue = (query as TextSearch).value.replace(/ {2,}/g, ' ');

      const likeValue = (value: string): string => SearchManager.likeValue(value);
      // convertGlobToLike escapes with '\', that is the default in MySQL but SQLite has no default escape character
      const likeExpr = (field: string, paramName: string, wrap?: (expr: string) => string): string =>
        SearchManager.like(field, paramName + queryId, {negate: (query as TextSearch).negate, escape: true, wrap});
      const getLikeExpr = (fieldName: string, paramName: string): string => likeExpr(fieldName, paramName, collapseSpaces);

      const textParam: Record<string, unknown> = {};
      textParam['text' + queryId] = likeValue(createMatchString(textValue));

      // NULL NOT LIKE 'x' is NULL, so a negated search needs to add the rows without a value back
      const matchNullableField = (fieldName: string): void => {
        q[whereFN](
          new Brackets((qbr): void => {
            qbr.where(getLikeExpr(fieldName, 'text'), textParam);
            if ((query as TextSearch).negate) {
              qbr.orWhere(`${fieldName} IS NULL`);
            }
          })
        );
      };

      if (
        query.type === SearchQueryTypes.any_text ||
        query.type === SearchQueryTypes.directory
      ) {
        // '\' is also a path separator here, except where it escapes a wildcard ('\*', '\?', see convertMatchTypeToGlob)
        const dirPathStr = textValue.replace(/\\([*?])|\\\\?/g, (escape: string, wildcard: string | undefined) => wildcard ? escape : '/');
        const alias = aliases['directory'] ?? 'directory';
        // Glob conversion uses '\' as escape character, so the path is processed with '/' separators,
        // and only the final LIKE pattern is converted to the OS specific separator that is stored in the DB.
        const toDBSeparator = (likeStr: string): string => {
          if (path.sep === '/') {
            return likeStr;
          }
          // '\' is the LIKE escape character in both DBs (see getLikeExpr), so it needs to be escaped
          return likeStr.replace(/\//g, '\\\\');
        };
        // './' is the root of the gallery: the pattern has to match the full path, like SearchQueryUtils.matchDirectorySearch.
        // Without it, 'trip' finds the directories with that name at any depth.
        if (query.type === SearchQueryTypes.directory && dirPathStr.startsWith('./')) {
          // like SearchQueryUtils.normalizeDirectoryPath, but that would also replace the '\' of the escaped wildcards
          const fullPath = dirPathStr.split('/').filter(p => p !== '' && p !== '.').join('/');
          textParam['fullPath' + queryId] = likeValue(toDBSeparator(createMatchString(fullPath)));
          textParam['rootPath' + queryId] = path.join('.', path.sep);
          const pathAndName = Config.Database.type === DatabaseType.mysql ?
            `CONCAT(${alias}.path, ${alias}.name)` : `${alias}.path || ${alias}.name`;
          q[whereFN](
            getLikeExpr(`(CASE WHEN ${alias}.name = '.' THEN '' WHEN ${alias}.path = :rootPath${queryId} THEN ${alias}.name ELSE ${pathAndName} END)`, 'fullPath'),
            textParam
          );
          return q;
        }
        const fullDirPath = path.posix.normalize(path.posix.join('./', dirPathStr));
        textParam['fullPath' + queryId] = likeValue(toDBSeparator(createMatchString(fullDirPath)));
        q[whereFN](
          getLikeExpr(`${alias}.path`, 'fullPath'),
          textParam
        );

        const directoryPath = {
          name: path.posix.basename(fullDirPath),
          parent: path.posix.join(path.posix.dirname(fullDirPath), '/'),
        };
        q[whereFN](
          new Brackets((dq): unknown => {
            textParam['dirName' + queryId] = likeValue(createMatchString(
              directoryPath.name
            ));
            dq[whereFNRev](
              getLikeExpr(`${alias}.name`, 'dirName'),
              textParam
            );
            if (dirPathStr.includes('/')) {
              textParam['parentName' + queryId] = likeValue(toDBSeparator(createMatchString(
                directoryPath.parent
              )));
              dq[whereFNRev](
                getLikeExpr(`${alias}.path`, 'parentName'),
                textParam
              );
            }
            return dq;
          })
        );
      }

      if (
        (query.type === SearchQueryTypes.any_text && !directoryOnly) ||
        query.type === SearchQueryTypes.file_name
      ) {
        q[whereFN](
          getLikeExpr('media.name', 'text'),
          textParam
        );
      }

      if (
        (query.type === SearchQueryTypes.any_text && !directoryOnly) ||
        query.type === SearchQueryTypes.caption
      ) {
        matchNullableField('media.metadata.caption');
      }

      if (
        (query.type === SearchQueryTypes.any_text && !directoryOnly) ||
        query.type === SearchQueryTypes.title
      ) {
        matchNullableField('media.metadata.title');
      }

      if (
        (query.type === SearchQueryTypes.any_text && !directoryOnly) ||
        query.type === SearchQueryTypes.position
      ) {
        matchNullableField('media.metadata.positionData.country');
        matchNullableField('media.metadata.positionData.state');
        matchNullableField('media.metadata.positionData.city');
      }

      // Matching for array type fields
      const matchArrayField = (fieldName: string): void => {
        q[whereFN](
          new Brackets((qbr): void => {

            qbr[whereFN](
              new Brackets((qb): void => {
                const globPattern = convertGlobToLike((query as TextSearch).value);

                textParam['CtextC' + queryId] = likeValue(`%,${globPattern},%`);
                if (sqlFoldsText()) {
                  // with a comma on both ends one pattern covers all four cases: one fold() call per row instead of four
                  qb[whereFN](
                    likeExpr(fieldName, 'CtextC', (expr): string => `(',' || ${expr} || ',')`),
                    textParam
                  );
                  return;
                }
                textParam['Ctext' + queryId] = likeValue(`%,${globPattern}`);
                textParam['textC' + queryId] = likeValue(`${globPattern},%`);
                textParam['text_exact' + queryId] = likeValue(globPattern);

                qb[whereFN](
                  likeExpr(fieldName, 'CtextC'),
                  textParam
                );
                qb[whereFN](
                  likeExpr(fieldName, 'Ctext'),
                  textParam
                );
                qb[whereFN](
                  likeExpr(fieldName, 'textC'),
                  textParam
                );
                qb[whereFN](
                  likeExpr(fieldName, 'text_exact'),
                  textParam
                );
              })
            );
            if ((query as TextSearch).negate) {
              qbr.orWhere(`${fieldName} IS NULL`);
            }
          })
        );
      };

      if (
        (query.type === SearchQueryTypes.any_text && !directoryOnly) ||
        query.type === SearchQueryTypes.person
      ) {
        matchArrayField('media.metadata.persons');
      }

      if (
        (query.type === SearchQueryTypes.any_text && !directoryOnly) ||
        query.type === SearchQueryTypes.keyword
      ) {
        matchArrayField('media.metadata.keywords');
      }
      return q;
    });
  }

  /**
   * The list goes to the DB as one JSON value, so its length is not limited by the number of SQL params.
   */
  private buildMediaPathsQuery(query: MediaPathsSearch, queryId: string, aliases: Record<string, string>): Brackets {
    if (!Array.isArray(query.paths) || !query.paths.every(p => typeof p === 'string')) {
      throw new Error('Invalid search query: media_paths needs a list of paths');
    }
    const param = 'mediaPaths' + queryId;
    const directory = aliases['directory'] ?? 'directory';
    const rows = query.paths.map(p => {
      const {directoryParent, directoryName, fileName} = GalleryManager.splitMediaPath(p);
      return [directoryParent, directoryName, fileName];
    });
    // utf8mb4_bin: the collation of the columns (columnCharsetCS)
    const list = Config.Database.type === DatabaseType.mysql
      ? `SELECT jt.dp COLLATE utf8mb4_bin, jt.dn COLLATE utf8mb4_bin, jt.n COLLATE utf8mb4_bin FROM JSON_TABLE(:${param}, '$[*]' COLUMNS(` +
      `dp VARCHAR(1024) PATH '$[0]', dn VARCHAR(1024) PATH '$[1]', n VARCHAR(1024) PATH '$[2]')) AS jt`
      : `SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(:${param})`;
    return new Brackets((q): unknown =>
      q.where(`(${directory}.path, ${directory}.name, media.name) ${query.negate ? 'NOT IN' : 'IN'} (${list})`, {[param]: JSON.stringify(rows)}));
  }

  public hasDirectoryQuery(query: SearchQueryDTO): boolean {
    switch (query.type) {
      case SearchQueryTypes.AND:
      case SearchQueryTypes.OR:
      case SearchQueryTypes.SOME_OF:
        return (query as SearchListQuery).list.some(q => this.hasDirectoryQuery(q));
      case SearchQueryTypes.any_text:
      case SearchQueryTypes.directory:
        return true;
    }
    return false;
  }

  /**
   * Throws if flattenSameOfQueries would make a too large query, without building it.
   * The size estimates the SQL parameters from below: one for a condition (most types have more), and one for a list,
   * so that empty and deeply nested lists are not free.
   */
  protected checkFlattenedSize(query: SearchQueryDTO): number {
    if (!ListSearchQueryTypes.includes(query.type)) {
      // any_text checks at least 10 fields
      return query.type === SearchQueryTypes.any_text ? 10 : 1;
    }
    const list = (query as SearchListQuery).list || [];
    const min = (query.type === SearchQueryTypes.SOME_OF && (query as SomeOfSearchQuery).min) || 1;
    if (!Array.isArray(list) || !Number.isInteger(min) || min < 1) {
      throw new Error(`Invalid search query: ${SearchQueryTypes[query.type]}(type: ${query.type}) query has an invalid list or min value`);
    }
    const itemSizes = list.map((q) => this.checkFlattenedSize(q));
    if (min > list.length) {
      return 1; // has no combinations
    }
    // Follows the recursion of getAllCombinations, from its deepest level up. At each level, sizes[i] is the size of
    // picking the rest of the items from list[level + i] on: the combinations with that item and the ones without it.
    const sizes: number[] = new Array<number>(list.length - min + 2).fill(0);
    for (let level = min - 1; level >= 0; --level) {
      for (let i = list.length - min; i >= 0; --i) {
        sizes[i] += itemSizes[level + i] + sizes[i + 1];
      }
      // the size only grows with the levels
      if (sizes[0] >= SearchManager.MAX_FLATTENED_SIZE) {
        throw new SearchQueryTooLargeException();
      }
    }
    return sizes[0] + 1;
  }

  protected flattenSameOfQueries(query: SearchQueryDTO): SearchQueryDTO {
    switch (query.type) {
      case SearchQueryTypes.AND:
      case SearchQueryTypes.OR:
        return {
          type: query.type,
          list: ((query as SearchListQuery).list || []).map(
            (q): SearchQueryDTO => this.flattenSameOfQueries(q)
          ),
        } as SearchListQuery;
      case SearchQueryTypes.SOME_OF:
        const someOfQ = query as SomeOfSearchQuery;
        someOfQ.min = someOfQ.min || 1;

        if (someOfQ.min === 1) {
          return this.flattenSameOfQueries({
            type: SearchQueryTypes.OR,
            list: (someOfQ as SearchListQuery).list,
          } as ORSearchQuery);
        }

        // Can't match. Not an empty OR: an empty list has no condition, so it would match everything.
        if (someOfQ.min > (someOfQ.list || []).length) {
          return {type: SearchQueryTypes.SOME_OF, min: someOfQ.min, list: []} as SomeOfSearchQuery;
        }

        if (someOfQ.min === ((query as SearchListQuery).list || []).length) {
          return this.flattenSameOfQueries({
            type: SearchQueryTypes.AND,
            list: (someOfQ as SearchListQuery).list,
          } as ANDSearchQuery);
        }

        const getAllCombinations = (
          num: number,
          arr: SearchQueryDTO[],
          start = 0
        ): SearchQueryDTO[] | null => {
          if (num <= 0 || num > arr.length || start >= arr.length) {
            return null;
          }
          if (num <= 1) {
            return arr.slice(start);
          }
          if (num === arr.length - start) {
            return [
              {
                type: SearchQueryTypes.AND,
                list: arr.slice(start),
              } as ANDSearchQuery,
            ];
          }
          const ret: ANDSearchQuery[] = [];
          for (let i = start; i < arr.length; ++i) {
            const subRes = getAllCombinations(num - 1, arr, i + 1);
            if (subRes === null) {
              break;
            }
            const and: ANDSearchQuery = {
              type: SearchQueryTypes.AND,
              list: [arr[i]],
            };
            if (subRes.length === 1) {
              if (subRes[0].type === SearchQueryTypes.AND) {
                and.list.push(...(subRes[0] as ANDSearchQuery).list);
              } else {
                and.list.push(subRes[0]);
              }
            } else {
              and.list.push({
                type: SearchQueryTypes.OR,
                list: subRes,
              } as ORSearchQuery);
            }
            ret.push(and);
          }

          if (ret.length === 0) {
            return null;
          }
          return ret;
        };

        return this.flattenSameOfQueries({
          type: SearchQueryTypes.OR,
          list: getAllCombinations(
            someOfQ.min,
            (query as SearchListQuery).list
          ),
        } as ORSearchQuery);
    }
    return query;
  }


  /**
   * A directory glob with a trailing '/*' means the directory itself and everything below it.
   * The SQL glob only matches below the directory, so the directory itself is added as an exact match.
   * See SearchQueryUtils.matchDirectorySearch for the same logic without DB.
   */
  protected expandDirectoryGlobs(query: SearchQueryDTO): SearchQueryDTO {
    if (Array.isArray((query as SearchListQuery).list)) {
      (query as SearchListQuery).list = (query as SearchListQuery).list.map(q => this.expandDirectoryGlobs(q));
      return query;
    }
    const tq = query as TextSearch;
    if (query.type !== SearchQueryTypes.directory ||
      tq.matchType !== TextSearchQueryMatchTypes.globMatch ||
      typeof tq.value !== 'string') {
      return query;
    }
    // '\' is a separator in a directory glob, like in SearchQueryUtils.matchDirectorySearch.
    // It has to be replaced before convertMatchTypeToGlob escapes the wildcards of the other match types with it.
    const value = tq.value.replace(/\\/g, '/');
    tq.value = value;
    if (!value.endsWith('/*')) {
      return query;
    }
    const dir = value.slice(0, -2);
    if (path.posix.normalize(path.posix.join('./', dir)) === '.') {
      return query; // root and below is everything, the glob already matches it
    }
    return {
      type: tq.negate ? SearchQueryTypes.AND : SearchQueryTypes.OR,
      list: [
        {
          type: SearchQueryTypes.directory,
          value: dir,
          matchType: TextSearchQueryMatchTypes.exact_match,
          ...(tq.negate && {negate: true})
        } as TextSearch,
        query
      ]
    } as SearchListQuery;
  }

  protected convertMatchTypeToGlob(query: SearchQueryDTO): SearchQueryDTO {
    const list: unknown = (query as ANDSearchQuery | ORSearchQuery).list;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; ++i) {
        list[i] = this.convertMatchTypeToGlob(list[i] as SearchQueryDTO);
      }
    }
    if (
      TextSearchQueryTypes.includes(query.type) &&
      (query as TextSearch).matchType !== TextSearchQueryMatchTypes.globMatch
    ) {
      if (typeof (query as TextSearch).value !== 'string') {
        throw new Error(
          `Invalid search query: ${SearchQueryTypes[query.type]}(type: ${query.type}) query should contain 'value' property. Query got: ${JSON.stringify(query)}`
        );
      }
      (query as TextSearch).value = (query as TextSearch).value.replace(/([\\*?])/g, '\\$1');
      if ((query as TextSearch).matchType != TextSearchQueryMatchTypes.exact_match) {
        (query as TextSearch).value = `*${(query as TextSearch).value}*`;
      }
      (query as TextSearch).matchType = TextSearchQueryMatchTypes.globMatch;
    }
    return query;
  }

  /**
   * Assigning IDs to search queries. It is a help / simplification to typeorm,
   * so less parameters are needed to pass down to SQL.
   * Witch SOME_OF query the number of WHERE constrains have O(N!) complexity
   */
  private assignQueryIDs(
    queryIN: SearchQueryDTO,
    id = {value: 1}
  ): SearchQueryDTO {
    // It is possible that one SQL query contains multiple searchQueries
    // (like: where (<searchQuery1> AND (<searchQuery2>))
    // lets make params unique across multiple queries
    if (id.value === 1) {
      this.queryIdBase++;
      if (this.queryIdBase > 10000) {
        this.queryIdBase = 0;
      }
    }
    if (Array.isArray((queryIN as SearchListQuery).list)) {
      (queryIN as SearchListQuery).list.forEach((q) =>
        this.assignQueryIDs(q, id)
      );
      return queryIN;
    }
    (queryIN as SearchQueryDTOWithID).queryId =
      this.queryIdBase + '_' + id.value;
    id.value++;
    return queryIN;
  }

  /**
   * Returns only those parts of a query tree that only contains directory-related search queries
   */
  private filterDirectoryQuery(query: SearchQueryDTO): SearchQueryDTO | null {
    switch (query.type) {
      case SearchQueryTypes.AND:
        const andList = (query as SearchListQuery).list.map((q) =>
          this.filterDirectoryQuery(q)
        );
        // if any of the queries contain non dir query the whole and query is a non dir query
        if (andList.indexOf(null) !== -1) {
          return null;
        }
        return {
          type: SearchQueryTypes.AND,
          list: andList.filter((q): q is SearchQueryDTO => q !== null),
        } as ANDSearchQuery;

      case SearchQueryTypes.OR:
        const orRet = {
          type: SearchQueryTypes.OR,
          list: (query as SearchListQuery).list
            .map((q) => this.filterDirectoryQuery(q))
            .filter((q): q is SearchQueryDTO => q !== null),
        } as ORSearchQuery;
        if (orRet.list.length === 0) {
          return null;
        }
        return orRet;

      case SearchQueryTypes.any_text:
      case SearchQueryTypes.directory:
        return query;

      case SearchQueryTypes.SOME_OF:
        if ((query as SomeOfSearchQuery).list.length > 0) {
          throw new Error('"Some of" queries should have been already flattened');
        }
        return null; // can't match, see flattenSameOfQueries
    }
    // of none of the above, its not a directory search
    return null;
  }

  private async getGPSData(query: SearchQueryDTO): Promise<SearchQueryDTO> {
    const list: unknown = (query as ANDSearchQuery | ORSearchQuery).list;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; ++i) {
        list[i] = await this.getGPSData(list[i] as SearchQueryDTO);
      }
    }
    if (query.type === SearchQueryTypes.distance) {
      const from = (query as DistanceSearch).from;
      if (from.value) {
        from.GPSData = await ObjectManagers.getInstance().LocationManager.getGPSData(from.value);
      }
    }
    return query;
  }

  private encapsulateAutoComplete(
    values: string[],
    type: SearchQueryTypes
  ): AutoCompleteItem[] {
    const res: AutoCompleteItem[] = [];
    values.forEach((value): void => {
      res.push(new AutoCompleteItem(value, type));
    });
    return res;
  }
}

export interface SearchQueryDTOWithID extends SearchQueryDTO {
  queryId: string;
}
