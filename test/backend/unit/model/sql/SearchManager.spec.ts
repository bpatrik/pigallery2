import {DatabaseType} from '../../../../../src/common/config/Enums';
import {LocationManager} from '../../../../../src/backend/model/database/LocationManager';
import {SQLConnection} from '../../../../../src/backend/model/database/SQLConnection';
import {SearchManager} from '../../../../../src/backend/model/database/SearchManager';
import {SearchResultDTO} from '../../../../../src/common/entities/SearchResultDTO';
import {Utils} from '../../../../../src/common/Utils';
import {DBTestHelper} from '../../../DBTestHelper';
import {
  ANDSearchQuery,
  DatePatternFrequency,
  DirectorySearch,
  DatePatternSearch,
  DateSearch,
  DistanceSearch,
  MediaPathsSearch,
  MediaTypeSearch,
  OrientationSearch,
  ORSearchQuery,
  PersonCountSearch,
  RatingSearch,
  ResolutionSearch,
  SearchListQuery,
  SearchQueryDTO,
  SearchQueryTypes,
  SomeOfSearchQuery,
  TextSearch,
  TextSearchQueryMatchTypes,
} from '../../../../../src/common/entities/SearchQueryDTO';
import {DirectoryBaseDTO, ParentDirectoryDTO, SubDirectoryDTO} from '../../../../../src/common/entities/DirectoryDTO';
import {TestHelper} from '../../../../TestHelper';
import {ObjectManagers} from '../../../../../src/backend/model/ObjectManagers';
import {GPSMetadata, PhotoDTO, PhotoMetadata} from '../../../../../src/common/entities/PhotoDTO';
import {VideoDTO} from '../../../../../src/common/entities/VideoDTO';
import {AutoCompleteItem} from '../../../../../src/common/entities/AutoCompleteItem';
import {Config} from '../../../../../src/common/config/private/Config';
import {SearchQueryParser} from '../../../../../src/common/SearchQueryParser';
import {SearchQueryUtils} from '../../../../../src/common/SearchQueryUtils';
import {FileDTO} from '../../../../../src/common/entities/FileDTO';
import {SortByTypes} from '../../../../../src/common/entities/SortingMethods';
import {SessionUser, SessionContext} from '../../../../../src/backend/model/SessionContext';
import {UserRoles} from '../../../../../src/common/entities/UserDTO';
import {UserEntity} from '../../../../../src/backend/model/database/enitites/UserEntity';
import {SharingEntity} from '../../../../../src/backend/model/database/enitites/SharingEntity';
import {SearchQueryTooLargeException} from '../../../../../src/backend/exceptions/SearchQueryTooLargeException';

const deepEqualInAnyOrder = require('deep-equal-in-any-order');
const chai = require('chai');

chai.use(deepEqualInAnyOrder);
const {expect} = chai;

// to help WebStorm to handle the test cases
declare let describe: any;
declare const after: any;
declare const before: any;
const tmpDescribe = describe;
describe = DBTestHelper.describe(); // fake it os IDE plays nicely (recognize the test)


class SearchManagerTest extends SearchManager {

  public override flattenSameOfQueries(query: SearchQueryDTO): SearchQueryDTO {
    return super.flattenSameOfQueries(query);
  }

  public override checkFlattenedSize(query: SearchQueryDTO): number {
    return super.checkFlattenedSize(query);
  }

}


describe('SearchManager', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;

  // The "now" of the test photos: 12:00 in the photos' local time (+02:00) on the DB's current date.
  // The date patterns read the photos' local time; with the real clock, "now" would already be tomorrow there
  // in the last 2 hours of the UTC day. The every-year patterns compare with the DB's date (SQLite: UTC, MySQL: its time zone),
  // so setUpSqlDB() asks the DB for it. Not set on load: midnight can pass until the tests run.
  let testNow: number;
  /**
   * dir  <-- root: '.'
   * |- v
   * |- p
   * |- p2
   * |- gpx
   * |-> subDir
   *     |- pFaceLess
   * |-> subDir2
   *     |- p4
   */

  let dir: ParentDirectoryDTO;
  let subDir: SubDirectoryDTO;
  let subDir2: SubDirectoryDTO;
  let v: VideoDTO;
  let p: PhotoDTO;
  let p2: PhotoDTO;
  let pFaceLess: PhotoDTO;
  let p4: PhotoDTO;
//  let p5: PhotoDTO;
  // let p6: PhotoDTO;
  let gpx: FileDTO;


  const setUpTestGallery = async (): Promise<void> => {
    const directory: ParentDirectoryDTO = TestHelper.getDirectoryEntry();
    subDir = TestHelper.getDirectoryEntry(directory, 'The Phantom Menace');
    subDir2 = TestHelper.getDirectoryEntry(directory, 'Return of the Jedi');
    p = TestHelper.getPhotoEntry1(directory);
    p.metadata.creationDate = testNow;
    p.metadata.creationDateOffset = '+02:00';
    p.metadata.keywords!.push('question mark?');
    p2 = TestHelper.getPhotoEntry2(directory);
    p2.metadata.creationDate = testNow - 60 * 60 * 24 * 1000;
    p2.metadata.creationDateOffset = '+02:00';
    p2.metadata.keywords!.push('underscore_');
    v = TestHelper.getVideoEntry1(directory);
    v.metadata.creationDate = testNow - 60 * 60 * 24 * 7 * 1000;
    v.metadata.creationDateOffset = '+02:00';
    gpx = TestHelper.getRandomizedGPXEntry(directory);
    p4 = TestHelper.getPhotoEntry4(subDir2);
    let d = new Date(testNow);
    //set creation date to one year and one day earlier
    p4.metadata.creationDate = d.getTime() - 60 * 60 * 24 * (Utils.isDateFromLeapYear(d) ? 367 : 366) * 1000;
    p4.metadata.creationDateOffset = '+02:00';
    const pFaceLessTmp = TestHelper.getPhotoEntry3(subDir);
    delete (pFaceLessTmp.metadata as {faces?: unknown}).faces;
    d = new Date(testNow);
    //we create a date 1 month and 1 day before now
    d = Utils.addMonthToDate(d, -1); //subtract 1 month in the "human way"
    d.setDate(d.getDate() - 1); //subtract 1 day
    pFaceLessTmp.metadata.creationDate = d.getTime();
    pFaceLessTmp.metadata.creationDateOffset = '+02:00';

    dir = await DBTestHelper.persistTestDir(directory);
    subDir = dir.directories[0];
    subDir2 = dir.directories[1];
    p = (dir.media.filter(m => m.name === p.name)[0] as any);
    p.directory = dir;
    p2 = (dir.media.filter(m => m.name === p2.name)[0] as any);
    p2.directory = dir;
    gpx = (dir.metaFile[0] as any);
    gpx.directory = dir;
    v = (dir.media.filter(m => m.name === v.name)[0] as any);
    v.directory = dir;
    p4 = (dir.directories[1].media![0] as any);
    p4.directory = dir.directories[1];
    pFaceLess = (dir.directories[0].media![0] as any);
    pFaceLess.directory = dir.directories[0];
  };

  // CURRENT_DATE or CURRENT_TIME of the DB as text
  const getDBClock = async (what: 'DATE' | 'TIME'): Promise<string> =>
    (await (await SQLConnection.getConnection()).query(`SELECT CAST(CURRENT_${what} AS CHAR) AS val`))[0].val;

  const setUpSqlDB = async () => {
    await sqlHelper.initDB();
    testNow = Date.parse(await getDBClock('DATE') + 'T12:00:00+02:00');
    await setUpTestGallery();
  };


  before(async () => {
    await setUpSqlDB();
  });


  after(sqlHelper.clearDB);
  beforeEach(() => {
    sqlHelper.resetConfig();
    Config.Search.listDirectories = true;
    Config.Search.listMetafiles = false;
  });

  it('should get autocomplete', async () => {
    const sm = new SearchManager();


    expect((await sm.autocomplete(DBTestHelper.defaultSession, 'tat', SearchQueryTypes.any_text))).to.deep.equalInAnyOrder([
      new AutoCompleteItem('Tatooine', SearchQueryTypes.position)]);
    expect((await sm.autocomplete(DBTestHelper.defaultSession, 'star', SearchQueryTypes.any_text))).to.deep.equalInAnyOrder([
      new AutoCompleteItem('star wars', SearchQueryTypes.keyword),
      new AutoCompleteItem('death star', SearchQueryTypes.keyword)]);

    expect((await sm.autocomplete(DBTestHelper.defaultSession, 'wars', SearchQueryTypes.any_text))).to.deep.equalInAnyOrder([
      new AutoCompleteItem('star wars', SearchQueryTypes.keyword)]);

    expect((await sm.autocomplete(DBTestHelper.defaultSession, 'phantom', SearchQueryTypes.any_text))).to.deep.equalInAnyOrder([
      new AutoCompleteItem('phantom menace', SearchQueryTypes.keyword),
      new AutoCompleteItem('The Phantom Menace', SearchQueryTypes.directory)]);

    expect((await sm.autocomplete(DBTestHelper.defaultSession, 'arch', SearchQueryTypes.any_text))).eql([
      new AutoCompleteItem('Research City', SearchQueryTypes.position)]);

    Config.Search.AutoComplete.ItemsPerCategory.maxItems = 99999;
    expect((await sm.autocomplete(DBTestHelper.defaultSession, 'wa', SearchQueryTypes.any_text))).to.deep.equalInAnyOrder([
      new AutoCompleteItem('star wars', SearchQueryTypes.keyword),
      new AutoCompleteItem('Anakin Skywalker', SearchQueryTypes.person),
      new AutoCompleteItem('Luke Skywalker', SearchQueryTypes.person)]);

    Config.Search.AutoComplete.ItemsPerCategory.maxItems = 1;
    expect((await sm.autocomplete(DBTestHelper.defaultSession, 'a', SearchQueryTypes.any_text))).to.deep.equalInAnyOrder([
      new AutoCompleteItem('Anakin Skywalker', SearchQueryTypes.person),
      new AutoCompleteItem('Amber stone', SearchQueryTypes.caption),
      new AutoCompleteItem('Castilon', SearchQueryTypes.position),
      new AutoCompleteItem('star wars', SearchQueryTypes.keyword),
      new AutoCompleteItem('The Phantom Menace', SearchQueryTypes.directory)]);
    Config.Search.AutoComplete.ItemsPerCategory.maxItems = 5;
    Config.Search.AutoComplete.ItemsPerCategory.fileName = 5;
    Config.Search.AutoComplete.ItemsPerCategory.fileName = 5;

    expect((await sm.autocomplete(DBTestHelper.defaultSession, 'sw', SearchQueryTypes.any_text))).to.deep.equalInAnyOrder([
      new AutoCompleteItem('sw1.jpg', SearchQueryTypes.file_name),
      new AutoCompleteItem('sw2.jpg', SearchQueryTypes.file_name),
      new AutoCompleteItem('sw3.jpg', SearchQueryTypes.file_name),
      new AutoCompleteItem('sw4.jpg', SearchQueryTypes.file_name),
      new AutoCompleteItem(v.name, SearchQueryTypes.file_name)]);

    expect((await sm.autocomplete(DBTestHelper.defaultSession, v.name, SearchQueryTypes.any_text))).to.deep.equalInAnyOrder(
      [new AutoCompleteItem(v.name, SearchQueryTypes.file_name)]);

  });

  const searchifyMedia = <T extends FileDTO | PhotoDTO>(m: T): T => {
    const tmpDir: DirectoryBaseDTO = m.directory as DirectoryBaseDTO;
    const tmpM = tmpDir.media;
    const tmpD = tmpDir.directories;
    const tmpP = tmpDir.cache?.cover;
    const tmpMT = tmpDir.metaFile;
    delete tmpDir.directories;
    delete tmpDir.media;
    delete tmpDir.cache?.cover;
    delete tmpDir.cache?.valid;
    delete tmpDir.metaFile;
    const ret = Utils.clone(m);
    delete (ret.directory as DirectoryBaseDTO).lastScanned;
    delete (ret.directory as {lastModified?: unknown}).lastModified;
    delete (ret.directory as DirectoryBaseDTO).cache;
    if ((ret as PhotoDTO).metadata &&
      ((ret as PhotoDTO).metadata as PhotoMetadata).faces && !((ret as PhotoDTO).metadata as PhotoMetadata).faces!.length) {
      delete ((ret as PhotoDTO).metadata as PhotoMetadata).faces;
    }
    tmpDir.directories = tmpD;
    tmpDir.media = tmpM;
    if (tmpDir.cache) {
      tmpDir.cache.cover = tmpP;
    }
    tmpDir.metaFile = tmpMT;
    return ret;
  };

  const searchifyDir = (d: DirectoryBaseDTO): DirectoryBaseDTO => {
    const tmpM = d.media;
    const tmpD = d.directories;
    const tmpP = d.cache!.cover;
    const tmpMT = d.metaFile;
    delete d.directories;
    delete d.media;
    delete d.metaFile;
    const ret = Utils.clone(d);
    delete ret.cache?.id;
    d.directories = tmpD;
    d.media = tmpM;
    d.cache!.cover = tmpP;
    d.metaFile = tmpMT;
    ret.isPartial = true;
    return ret;
  };

  const removeDir = (result: SearchResultDTO) => {
    result.media = result.media.map(m => searchifyMedia(m));
    result.metaFile = result.metaFile.map(m => searchifyMedia(m));
    result.directories = result.directories.map(m => searchifyDir(m) as SubDirectoryDTO);
    return Utils.clone(result);
  };

  describe('projectionQuery (session scoped filter)', () => {
    it('getCount should respect projectionQuery', async () => {
      const sm = new SearchManager();

      const projQ = ({
        value: 'wookiees',
        matchType: TextSearchQueryMatchTypes.exact_match,
        type: SearchQueryTypes.keyword
      } as TextSearch);
      const session = Utils.clone(DBTestHelper.defaultSession);
      session.projectionQuery = await sm.prepareAndBuildWhereQuery(projQ);

      const searchQ = {value: 'star wars', matchType: TextSearchQueryMatchTypes.exact_match, type: SearchQueryTypes.keyword} as TextSearch;

      // validate projection less count
      expect(await sm.getCount(DBTestHelper.defaultSession, projQ)).to.equal(1);
      expect(await sm.getCount(DBTestHelper.defaultSession, searchQ)).to.equal(4);

      // test
      expect(await sm.getCount(session, searchQ)).to.equal(1);

    });

    it('getNMedia should respect projectionQuery', async () => {
      const sm = new SearchManager();

      const projQ = ({
        value: 'wookiees',
        matchType: TextSearchQueryMatchTypes.exact_match,
        type: SearchQueryTypes.keyword
      } as TextSearch);
      const session = Utils.clone(DBTestHelper.defaultSession);
      session.projectionQuery = await sm.prepareAndBuildWhereQuery(projQ);

      const searchQ = {value: 'star wars', matchType: TextSearchQueryMatchTypes.exact_match, type: SearchQueryTypes.keyword} as TextSearch;

      const media = await sm.getNMedia(session, searchQ, [{
        method: SortByTypes.Random,
        ascending: null
      }], 10, true);

      expect(Utils.clone(media)).to.deep.equalInAnyOrder([searchifyMedia(pFaceLess)]);
    });


    describe('autocomplete', () => {
      beforeEach(sqlHelper.resetConfig);

      it('autocomplete should respect projectionQuery', async () => {
        const sm = new SearchManager();

        const projQ = ({
          value: 'wookiees',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.keyword
        } as TextSearch);
        const session = await ObjectManagers.getInstance().SessionManager.buildContext({
          overrideAllowBlockList: true,
          allowQuery: projQ
        } as any);

        // validate projection less count
        expect((await sm.autocomplete(DBTestHelper.defaultSession, 'phantom', SearchQueryTypes.any_text)).length).to.equal(2);

        // test
        expect((await sm.autocomplete(session, 'star', SearchQueryTypes.any_text)).length).to.equal(1);
        expect(await sm.autocomplete(session, 'star', SearchQueryTypes.any_text)).to.deep.equal([{
          value: 'star wars',
          type: SearchQueryTypes.keyword,
        }]);
      });

      it('autocomplete should apply directory projection to directory suggestions', async () => {
        const sm = new SearchManager();
        const projQ = ({
          value: 'The Phantom Menace',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.directory
        } as TextSearch);
        const session = await ObjectManagers.getInstance().SessionManager.buildContext({
          overrideAllowBlockList: true,
          allowQuery: projQ
        } as any);

        // Without projection, searching 'Return' yields the directory suggestion
        expect(await sm.autocomplete(DBTestHelper.defaultSession, 'Return', SearchQueryTypes.directory))
          .to.deep.equalInAnyOrder([new AutoCompleteItem('Return of the Jedi', SearchQueryTypes.directory)]);

        // With projection to a different directory, expect no directory suggestion (should be filtered out)
        expect(await sm.autocomplete(session, 'Return', SearchQueryTypes.directory))
          .to.deep.equalInAnyOrder([]);

        expect(await sm.autocomplete(session, 'Phantom', SearchQueryTypes.directory))
          .to.deep.equalInAnyOrder([new AutoCompleteItem('The Phantom Menace', SearchQueryTypes.directory)]);
      });

      it('autocomplete should apply directory projection to keyword suggestions', async () => {
        const sm = new SearchManager();
        const projQ = ({
          value: 'The Phantom Menace',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.directory
        } as TextSearch);
        const session = await ObjectManagers.getInstance().SessionManager.buildContext({
          overrideAllowBlockList: true,
          allowQuery: projQ
        } as any);

        // Without projection, searching 'Return' yields the directory suggestion
        expect(await sm.autocomplete(DBTestHelper.defaultSession, 'Natalie', SearchQueryTypes.keyword))
          .to.deep.equalInAnyOrder([new AutoCompleteItem('Natalie Portman', SearchQueryTypes.keyword)]);

        // With projection to a different directory, expect no directory suggestion (should be filtered out)
        expect(await sm.autocomplete(session, 'Natalie', SearchQueryTypes.keyword))
          .to.deep.equalInAnyOrder([]);
      });


      it('autocomplete should apply keyword projection to file_name suggestions', async () => {
        const sm = new SearchManager();
        // Project to photos with keyword "wookiees" which earlier narrowed results to pFaceLess
        const projQ = ({
          value: 'wookiees',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.keyword
        } as TextSearch);
        const session = await ObjectManagers.getInstance().SessionManager.buildContext({
          overrideAllowBlockList: true,
          allowQuery: projQ
        } as any);

        // Without projection, many sw*.jpg are returned for 'sw'
        const noProj = await sm.autocomplete(DBTestHelper.defaultSession, 'sw', SearchQueryTypes.file_name);
        expect(noProj.length).to.be.greaterThan(1);

        // With projection, expect only the single media file name from the projected set
        const withProj = await sm.autocomplete(session, 'sw', SearchQueryTypes.file_name);
        expect(withProj).to.deep.equalInAnyOrder([
          new AutoCompleteItem(pFaceLess.name, SearchQueryTypes.file_name)
        ]);
      });

      it('autocomplete should apply projection to person suggestions', async () => {
        const sm = new SearchManager();

        // Project to photos with "Boba Fett" person, which should include only p (sw1.jpg)
        // p contains: Boba Fett, Luke Skywalker, Han Solo, Unkle Ben, R2-D2
        const projQ = ({
          value: 'Boba Fett',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.person
        } as TextSearch);
        const session = await ObjectManagers.getInstance().SessionManager.buildContext({
          overrideAllowBlockList: true,
          allowQuery: projQ
        } as any);

        // Without projection, searching 'a' should return multiple people
        const noProj = await sm.autocomplete(DBTestHelper.defaultSession, 'a', SearchQueryTypes.person);
        expect(noProj.length).to.be.greaterThan(2); // Should include Anakin Skywalker from p2 and p4

        // With projection to Boba Fett photos, expect only people from that photo set
        // 'a' should match Han Solo (from p/sw1.jpg) but not Anakin Skywalker (from p2/p4)
        Config.Search.AutoComplete.ItemsPerCategory.person = 999;
        Config.Search.AutoComplete.ItemsPerCategory.maxItems = 999;
        const withProj = await sm.autocomplete(session, 'a', SearchQueryTypes.person);
        expect(withProj).to.deep.equalInAnyOrder([
          new AutoCompleteItem('Boba Fett', SearchQueryTypes.person),
          new AutoCompleteItem('Anakin Skywalker', SearchQueryTypes.person),
          new AutoCompleteItem('Luke Skywalker', SearchQueryTypes.person),
          new AutoCompleteItem('Han Solo', SearchQueryTypes.person)
        ]);
      });

      it('autocomplete should filter out persons with count=0 when projection is applied', async () => {
        const sm = new SearchManager();

        // Project to photos with keyword "wookiees" which only matches pFaceLess (sw3.jpg)
        // but pFaceLess has no faces, so all persons should have count=0
        const projQ = ({
          value: 'wookiees',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.keyword
        } as TextSearch);
        const session = await ObjectManagers.getInstance().SessionManager.buildContext({
          overrideAllowBlockList: true,
          allowQuery: projQ
        } as any);

        // Without projection, should return people matching the search term
        const noProj = await sm.autocomplete(DBTestHelper.defaultSession, 'skywalker', SearchQueryTypes.person);
        expect(noProj.length).to.be.equal(2); // Should find Luke and Anakin Skywalker

        // With projection to photos with no faces, expect no person suggestions (all have count=0)
        const withProj = await sm.autocomplete(session, 'skywalker', SearchQueryTypes.person);
        expect(withProj).to.deep.equalInAnyOrder([]);

        // Test with a broader search term
        const withProjBroad = await sm.autocomplete(session, 'a', SearchQueryTypes.person);
        expect(withProjBroad).to.deep.equalInAnyOrder([]);
      });
    });
    it('search should respect projectionQuery', async () => {
      const sm = new SearchManager();

      const projQ = ({
        value: 'wookiees',
        matchType: TextSearchQueryMatchTypes.exact_match,
        type: SearchQueryTypes.keyword
      } as TextSearch);
      const session = Utils.clone(DBTestHelper.defaultSession);
      session.projectionQuery = await sm.prepareAndBuildWhereQuery(projQ);

      const searchQ = {value: 'star wars', matchType: TextSearchQueryMatchTypes.exact_match, type: SearchQueryTypes.keyword} as TextSearch;

      Config.Search.listDirectories = false;
      Config.Search.listMetafiles = false;

      const result = await sm.search(session, searchQ);
      expect(removeDir(result)).to.deep.equalInAnyOrder(removeDir({
        searchQuery: searchQ,
        directories: [],
        media: [pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
    });
  });

  describe('advanced search', () => {
    beforeEach(async () => {
      sqlHelper.resetConfig();
      Config.Search.listDirectories = false;
      Config.Search.listMetafiles = false;
    });

    it('should ignore a list that is not an array', async () => {
      const sm = new SearchManager();
      // a crafted query from the URL: only AND, OR and SOME_OF queries have a list, and it is an array
      const query = {
        type: SearchQueryTypes.caption,
        value: 'photo',
        list: {length: 1000000000}
      } as unknown as TextSearch;

      const prepared = await sm.prepareQuery(query);
      expect(prepared.type).to.equal(SearchQueryTypes.caption);
      expect((prepared as TextSearch).value).to.equal('*photo*'); // the default 'like' match as a glob
    });

    it('should AND', async () => {
      const sm = new SearchManager();

      let query: SearchQueryDTO = {
        type: SearchQueryTypes.AND,
        list: [{value: p.metadata.faces![0].name, type: SearchQueryTypes.person} as TextSearch,
          {value: p2.metadata.caption, type: SearchQueryTypes.caption} as TextSearch]
      } as ANDSearchQuery;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
      query = ({
        type: SearchQueryTypes.AND,
        list: [{value: p.metadata.faces![0].name, type: SearchQueryTypes.person} as TextSearch,
          {value: p.metadata.caption, type: SearchQueryTypes.caption} as TextSearch]
      } as ANDSearchQuery);
      expect(await sm.search(DBTestHelper.defaultSession, query)).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      // make sure that this shows both photos. We need this the the rest of the tests
      query = ({value: 'a', type: SearchQueryTypes.person} as TextSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        type: SearchQueryTypes.AND,
        list: [{
          type: SearchQueryTypes.AND,
          list: [{value: 'a', type: SearchQueryTypes.person} as TextSearch,
            {value: p.metadata.keywords![0], type: SearchQueryTypes.keyword} as TextSearch]
        } as ANDSearchQuery,
          {value: p.metadata.caption, type: SearchQueryTypes.caption} as TextSearch
        ]
      } as ANDSearchQuery);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

    });

    it('should OR', async () => {
      const sm = new SearchManager();

      let query: SearchQueryDTO = {
        type: SearchQueryTypes.OR,
        list: [{value: 'Not a person', type: SearchQueryTypes.person} as TextSearch,
          {value: 'Not a caption', type: SearchQueryTypes.caption} as TextSearch]
      } as ORSearchQuery;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
      query = ({
        type: SearchQueryTypes.OR,
        list: [{value: p.metadata.faces![0].name, type: SearchQueryTypes.person} as TextSearch,
          {value: p2.metadata.caption, type: SearchQueryTypes.caption} as TextSearch]
      } as ORSearchQuery);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        type: SearchQueryTypes.OR,
        list: [{value: p.metadata.faces![0].name, type: SearchQueryTypes.person} as TextSearch,
          {value: p.metadata.caption, type: SearchQueryTypes.caption} as TextSearch]
      } as ORSearchQuery);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      // make sure that this shows both photos. We need this the the rest of the tests
      query = ({value: 'a', type: SearchQueryTypes.person} as TextSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        type: SearchQueryTypes.OR,
        list: [{
          type: SearchQueryTypes.OR,
          list: [{value: 'a', type: SearchQueryTypes.person} as TextSearch,
            {value: p.metadata.keywords![0], type: SearchQueryTypes.keyword} as TextSearch]
        } as ORSearchQuery,
          {value: p.metadata.caption, type: SearchQueryTypes.caption} as TextSearch
        ]
      } as ORSearchQuery);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));


      query = ({
        type: SearchQueryTypes.OR,
        list: [{
          type: SearchQueryTypes.OR,
          list: [{value: p.metadata.keywords![0], type: SearchQueryTypes.keyword} as TextSearch,
            {value: p2.metadata.keywords![0], type: SearchQueryTypes.keyword} as TextSearch]
        } as ORSearchQuery,
          {value: pFaceLess.metadata.caption, type: SearchQueryTypes.caption} as TextSearch
        ]
      } as ORSearchQuery);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

    });

    it('should minimum of', async () => {
      const sm = new SearchManager();

      let query: SomeOfSearchQuery = {
        type: SearchQueryTypes.SOME_OF,
        list: [{value: 'jpg', type: SearchQueryTypes.file_name} as TextSearch,
          {value: 'mp4', type: SearchQueryTypes.file_name} as TextSearch]
      } as SomeOfSearchQuery;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, pFaceLess, p4, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        type: SearchQueryTypes.SOME_OF,
        list: [{value: 'R2', type: SearchQueryTypes.person} as TextSearch,
          {value: 'Anakin', type: SearchQueryTypes.person} as TextSearch,
          {value: 'Luke', type: SearchQueryTypes.person} as TextSearch,
          {value: 'Non-Existing', type: SearchQueryTypes.person} as TextSearch]
      } as SomeOfSearchQuery);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));


      query.min = 2;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query.min = 3;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query.min = 4;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        type: SearchQueryTypes.SOME_OF,
        min: 3,
        list: [{value: 'sw', type: SearchQueryTypes.file_name} as TextSearch,
          {value: 'R2', type: SearchQueryTypes.person} as TextSearch,
          {value: 'Kamino', type: SearchQueryTypes.position} as TextSearch,
          {value: 'Han', type: SearchQueryTypes.person} as TextSearch]
      } as SomeOfSearchQuery);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

    });

    describe('SOME_OF with a min above the number of its items', () => {
      const text = (value: string, type: SearchQueryTypes): TextSearch => ({type, value} as TextSearch);
      const someOf = (min: number, ...list: SearchQueryDTO[]): SomeOfSearchQuery =>
        ({type: SearchQueryTypes.SOME_OF, min, list} as SomeOfSearchQuery);
      const and = (...list: SearchQueryDTO[]): ANDSearchQuery => ({type: SearchQueryTypes.AND, list} as ANDSearchQuery);
      const or = (...list: SearchQueryDTO[]): ORSearchQuery => ({type: SearchQueryTypes.OR, list} as ORSearchQuery);
      // both items match every photo and video, only the min can't be reached
      const never = someOf(5, text('sw', SearchQueryTypes.file_name), text('.', SearchQueryTypes.file_name));
      const folder = text('Return of the Jedi', SearchQueryTypes.directory); // has p4
      const jedi = text('Jedi', SearchQueryTypes.directory);
      const video = text('mp4', SearchQueryTypes.file_name);

      const cases: Record<string, { query: SearchQueryDTO, media: () => string[], directories?: string[] }> = {
        'alone': {query: never, media: () => []},
        'with directory searches': {query: someOf(3, folder, text('.', SearchQueryTypes.directory)), media: () => []},
        'without items': {query: someOf(2), media: () => []},
        'in AND': {query: and(folder, never), media: () => []},
        'in OR': {query: or(folder, never), media: () => [p4.name], directories: ['Return of the Jedi']},
        'in OR in AND': {query: and(folder, or(never, video)), media: () => []},
        'as a needed item of a SOME_OF': {query: someOf(2, folder, never), media: () => []},
        'as one item of a SOME_OF': {query: someOf(1, folder, never), media: () => [p4.name], directories: ['Return of the Jedi']},
        'as one of more items of a SOME_OF': {
          query: someOf(2, folder, never, jedi, video), media: () => [p4.name], directories: ['Return of the Jedi']
        },
      };
      for (const [name, {query, media, directories}] of Object.entries(cases)) {
        it('should not match ' + name, async () => {
          Config.Search.listDirectories = true;
          const sm = new SearchManager();
          const result = await sm.search(DBTestHelper.defaultSession, query);
          expect(result.media.map(m => m.name).sort()).to.deep.equal(media());
          expect(result.directories.map(d => d.name)).to.deep.equal(directories ?? []);
          expect(await sm.getCount(DBTestHelper.defaultSession, query)).to.equal(media().length);
        });
      }
    });

    it('should search date', async () => {
      const sm = new SearchManager();

      let query: DateSearch = {max: 0, type: SearchQueryTypes.date} as DateSearch;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        min: p2.metadata.creationDate, type: SearchQueryTypes.date
      } as DateSearch);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        min: p.metadata.creationDate,
        negate: true,
        type: SearchQueryTypes.date
      } as DateSearch);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p2, pFaceLess, p4, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        max: p.metadata.creationDate + 1000000000,
        type: SearchQueryTypes.date
      } as DateSearch);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, pFaceLess, v, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

    });

    it('should search rating', async () => {
      const sm = new SearchManager();

      let query: RatingSearch = {max: 0, type: SearchQueryTypes.rating} as RatingSearch;


      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({max: 5, type: SearchQueryTypes.rating} as RatingSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({max: 5, negate: true, type: SearchQueryTypes.rating} as RatingSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({min: 2, type: SearchQueryTypes.rating} as RatingSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p2, pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({min: 2, negate: true, type: SearchQueryTypes.rating} as RatingSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      // rating!:1..2
      query = ({min: 1, max: 2, negate: true, type: SearchQueryTypes.rating} as RatingSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      // rating!=2
      query = ({min: 2, max: 2, negate: true, type: SearchQueryTypes.rating} as RatingSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
    });

    it('should search date by whole days', async () => {
      const sm = new SearchManager();
      const DAY = 24 * 60 * 60 * 1000;
      // the parser and the query builder give midnight (UTC) of the day, compared to the local time of the photo
      const dayOf = (m: PhotoDTO | VideoDTO): number =>
        Math.floor((m.metadata.creationDate + 2 * 60 * 60 * 1000) / DAY) * DAY;

      // date=<day of p2>
      let query = ({min: dayOf(p2), max: dayOf(p2), type: SearchQueryTypes.date} as DateSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p2],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      // date!=<day of p2>
      query = ({min: dayOf(p2), max: dayOf(p2), negate: true, type: SearchQueryTypes.date} as DateSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, pFaceLess, p4, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      // date:<day of v>..<day of p2> includes both ends
      query = ({min: dayOf(v), max: dayOf(p2), type: SearchQueryTypes.date} as DateSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p2, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      // date<=<day of p2>
      query = ({max: dayOf(p2), type: SearchQueryTypes.date} as DateSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p2, v, p4, pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      // date!:<day of v>..<day of p2>
      query = ({min: dayOf(v), max: dayOf(p2), negate: true, type: SearchQueryTypes.date} as DateSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, pFaceLess, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
    });


    it('should search person count', async () => {
      const sm = new SearchManager();

      let query: PersonCountSearch = {max: 0, type: SearchQueryTypes.person_count} as PersonCountSearch;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [pFaceLess, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({max: 20, type: SearchQueryTypes.person_count} as PersonCountSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, pFaceLess, p4, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({max: 20, negate: true, type: SearchQueryTypes.person_count} as PersonCountSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));


      query = ({max: 4, type: SearchQueryTypes.person_count} as PersonCountSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p2, p4, pFaceLess, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({min: 2, type: SearchQueryTypes.person_count} as PersonCountSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({min: 5, type: SearchQueryTypes.person_count} as PersonCountSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({min: 2, negate: true, type: SearchQueryTypes.person_count} as PersonCountSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [v, pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
    });

    it('should search resolution', async () => {
      const sm = new SearchManager();

      let query: ResolutionSearch =
        {max: 0, type: SearchQueryTypes.resolution} as ResolutionSearch;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({max: 1, type: SearchQueryTypes.resolution} as ResolutionSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({min: 3, type: SearchQueryTypes.resolution} as ResolutionSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));


      query = ({min: 3, negate: true, type: SearchQueryTypes.resolution} as ResolutionSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, pFaceLess, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({max: 3, negate: true, type: SearchQueryTypes.resolution} as ResolutionSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

    });


    it('should hide the square photos too when an orientation is blocked', async () => {
      const find = async (query: SearchQueryDTO): Promise<string[]> =>
        (await new SearchManager().search(DBTestHelper.defaultSession, query)).media.map(m => m.name).sort();
      const all = [p, p2, pFaceLess, p4, v].map(m => m.name).sort();
      const landscape = {type: SearchQueryTypes.orientation, landscape: true} as OrientationSearch;
      const portrait = {type: SearchQueryTypes.orientation, landscape: false} as OrientationSearch;
      const portraits = await find(portrait);
      expect((await find(landscape)).filter(n => portraits.includes(n)), 'square ones').to.not.deep.equal([]);

      for (const query of [landscape, portrait]) {
        const found = await find(query);
        const negated = SearchQueryUtils.negate(query);
        expect(await find(negated)).to.deep.equal(all.filter(n => !found.includes(n)));
        expect(await find(SearchQueryUtils.negate(negated))).to.deep.equal(found);
      }
    });

    it('should search orientation', async () => {
      const sm = new SearchManager();

      let query = {
        landscape: false,
        type: SearchQueryTypes.orientation
      } as OrientationSearch;
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        landscape: true,
        type: SearchQueryTypes.orientation
      } as OrientationSearch);
      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, pFaceLess, v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));


    });

    it('should find exactly the other media with a negated "some of" query', async () => {
      const find = async (query: SearchQueryDTO): Promise<string[]> =>
        (await new SearchManager().search(DBTestHelper.defaultSession, query)).media.map(m => m.name).sort();
      const all = [p, p2, pFaceLess, p4, v].map(m => m.name).sort();
      const someOf = (min: number | undefined, ...list: SearchQueryDTO[]): SomeOfSearchQuery =>
        ({type: SearchQueryTypes.SOME_OF, min, list} as SomeOfSearchQuery);
      const items = [
        {type: SearchQueryTypes.keyword, value: 'wookiee'} as TextSearch,
        {type: SearchQueryTypes.person, value: 'R2'} as TextSearch,
        {type: SearchQueryTypes.person, value: 'Han', negate: true} as TextSearch,
        {type: SearchQueryTypes.directory, value: 'Jedi'} as TextSearch
      ];
      const queries = [
        ...[undefined, 1, 2, 3, 4, 5].map(min => someOf(min, ...items)), // 5: can't match
        someOf(2, someOf(2, ...items), someOf(5, ...items), items[1])
      ];
      for (const query of queries) {
        const found = await find(query);
        const negated = SearchQueryUtils.negate(query);
        expect(await find(negated), JSON.stringify(query)).to.deep.equal(all.filter(n => !found.includes(n)));
        expect(await find(SearchQueryUtils.negate(negated)), 'twice ' + JSON.stringify(query)).to.deep.equal(found);
      }
    });

    it('should search media type', async () => {
      // the manager that builds the projection of the session too: the parameter names are unique per manager
      const sm = ObjectManagers.getInstance().SearchManager;
      const search = async (query: SearchQueryDTO, session = DBTestHelper.defaultSession): Promise<string[]> =>
        (await sm.search(session, query)).media.map(m => m.name).sort();
      const photo = {type: SearchQueryTypes.media_type, mediaType: 'photo'} as MediaTypeSearch;
      const video = {type: SearchQueryTypes.media_type, mediaType: 'video'} as MediaTypeSearch;
      const photos = [p, p2, pFaceLess, p4].map(m => m.name).sort();

      expect(await search(photo)).to.deep.equal(photos);
      expect(await search(video)).to.deep.equal([v.name]);
      // combined with a text search that matches photos too, only the video stays
      const swVideos = {type: SearchQueryTypes.AND, list: [video, {type: SearchQueryTypes.any_text, value: 'sw'} as TextSearch]} as ANDSearchQuery;
      expect(await search(swVideos)).to.deep.equal([v.name]);

      // a user whose videos are blocked
      const session = await ObjectManagers.getInstance().SessionManager.buildContext({
        overrideAllowBlockList: true, blockQuery: video
      } as any);
      expect(await search({type: SearchQueryTypes.any_text, value: ''} as TextSearch, session)).to.not.include(v.name);
      expect(await search(photo, session)).to.deep.equal(photos);
      expect(await search(video, session)).to.deep.equal([]);
    });

    it('should refuse an unknown media type', async () => {
      const query = {type: SearchQueryTypes.media_type, mediaType: 'audio'} as unknown as SearchQueryDTO;
      let error: Error | undefined;
      await new SearchManager().search(DBTestHelper.defaultSession, query).catch((e: Error) => error = e);
      expect(error?.message).to.contain('unknown media type');
    });

    it('should search distance', async () => {
      ObjectManagers.getInstance().LocationManager = new LocationManager();
      const sm = new SearchManager();

      ObjectManagers.getInstance().LocationManager.getGPSData = async (): Promise<GPSMetadata> => {
        return {
          longitude: 10,
          latitude: 10
        };
      };

      let query = {
        from: {value: 'Tatooine'},
        distance: 1,
        type: SearchQueryTypes.distance
      } as DistanceSearch;

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        from: {GPSData: {latitude: 0, longitude: 0}},
        distance: 112 * 10, // number of km per degree = ~111km
        type: SearchQueryTypes.distance
      } as DistanceSearch);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        from: {GPSData: {latitude: 0, longitude: 0}},
        distance: 112 * 10, // number of km per degree = ~111km
        negate: true,
        type: SearchQueryTypes.distance
      } as DistanceSearch);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [pFaceLess, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
      query = ({
        from: {GPSData: {latitude: 10, longitude: 10}},
        distance: 1,
        type: SearchQueryTypes.distance
      } as DistanceSearch);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

      query = ({
        from: {GPSData: {latitude: 10, longitude: 10}},
        distance: 112 * 5, // number of km per degree = ~111km
        type: SearchQueryTypes.distance
      } as DistanceSearch);

      expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, pFaceLess, p4],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));

    });

    /**
     * flattenSameOfQueries converts some-of queries to AND and OR queries
     * E.g.:
     * 2-of:(A B C) to (A and (B or C)) or (B and C)
     * this tests makes sure that all queries has at least 2 constraints
     */
    (it('should flatter SOME_OF query', () => {
      const sm = new SearchManagerTest();
      const parser = new SearchQueryParser();
      const alphabet = 'abcdefghijklmnopqrs';


      const shortestDepth = (q: SearchQueryDTO): number => {
        let depth = 0;
        if ((q as SearchListQuery).list) {
          if (q.type === SearchQueryTypes.AND) {
            for (const l of (q as SearchListQuery).list) {
              depth += shortestDepth(l);
            }
            return depth;
          }
          // it's an OR
          const lengths = (q as SearchListQuery).list.map(l => shortestDepth(l)).sort();
          return lengths[0];
        }
        return 1;
      };

      const checkBoolLogic = (q: SearchQueryDTO) => {
        if ((q as SearchListQuery).list) {
          expect((q as SearchListQuery).list).to.not.equal(1);
          for (const l of (q as SearchListQuery).list) {
            checkBoolLogic(l);
          }
        }
      };

      for (let i = 1; i < alphabet.length / 2; ++i) {
        const query: SomeOfSearchQuery = {
          type: SearchQueryTypes.SOME_OF,
          min: i,
          //
          list: alphabet.split('').map(t => ({
            type: SearchQueryTypes.file_name,
            value: t
          } as TextSearch))
        };
        const q = sm.flattenSameOfQueries(query);
        expect(shortestDepth(q)).to.equal(i, parser.stringify(query) + '\n' + parser.stringify(q));
        checkBoolLogic(q);
      }
    }) as any).timeout(20000);

    (it('should execute complex SOME_OF query', async () => {
      const sm = new SearchManager();

      const query: SomeOfSearchQuery = {
        type: SearchQueryTypes.SOME_OF,
        min: 5,
        //
        list: 'abcdefghijklmnopqrstu'.split('').map(t => ({
          type: SearchQueryTypes.file_name,
          value: t
        } as TextSearch))
      };
      expect(removeDir(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [v],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
    }) as any).timeout(40000);

    (it('should tell when a SOME_OF query is too large for the database', async () => {
      // the MySQL driver fills in the parameters on the client, so MySQL has no parameter limit
      if (sqlHelper.dbType !== DatabaseType.sqlite) {
        return;
      }
      const sm = new SearchManager();

      // flattened, 4 of 25 persons is ~15k person checks with up to 4 SQL parameters each:
      // above SQLite's 32766 SQL variables
      const query: SomeOfSearchQuery = {
        type: SearchQueryTypes.SOME_OF,
        min: 4,
        list: Array.from({length: 25}, (_, i) => ({
          type: SearchQueryTypes.person,
          value: 'Person ' + i,
          matchType: TextSearchQueryMatchTypes.exact_match
        } as TextSearch))
      };
      let error: unknown = null;
      try {
        await sm.search(DBTestHelper.defaultSession, query);
      } catch (err) {
        error = err;
      }
      expect(error).to.be.instanceOf(SearchQueryTooLargeException);
      expect((error as Error).message).to.contain('too large');
    }) as any).timeout(40000);

    describe('SOME_OF size limit', () => {
      const items = (n: number, type: SearchQueryTypes = SearchQueryTypes.file_name): SearchQueryDTO[] =>
        Array.from({length: n}, (_, i) => ({type, value: 'item ' + i} as TextSearch));
      const someOf = (min: number | undefined, list: SearchQueryDTO[]): SomeOfSearchQuery =>
        ({type: SearchQueryTypes.SOME_OF, min, list} as SomeOfSearchQuery);
      const prepare = async (query: SearchQueryDTO): Promise<{ error: unknown, flattened: boolean }> => {
        let flattened = false;
        const sm = new class extends SearchManagerTest {
          public override flattenSameOfQueries(q: SearchQueryDTO): SearchQueryDTO {
            flattened = true;
            return super.flattenSameOfQueries(q);
          }
        }();
        try {
          await sm.prepareQuery(query);
        } catch (error) {
          return {error, flattened};
        }
        return {error: null, flattened};
      };

      // The sizes are over the limit, but small enough to be harmless without it
      const tooLarge: Record<string, SearchQueryDTO> = {
        'one SOME_OF': someOf(4, items(40)),
        'items with many SQL parameters': someOf(4, items(22, SearchQueryTypes.any_text)),
        'nested SOME_OF': someOf(3, Array.from({length: 12}, () => someOf(3, items(12)))),
        'SOME_OF siblings': {
          type: SearchQueryTypes.AND,
          list: Array.from({length: 5}, () => someOf(4, items(22)))
        } as ANDSearchQuery,
        'items with an empty list': someOf(4, Array.from({length: 40}, () => ({type: SearchQueryTypes.AND, list: []} as SearchListQuery))),
      };
      for (const [name, query] of Object.entries(tooLarge)) {
        it('should reject before flattening: ' + name, async () => {
          const {error, flattened} = await prepare(query);
          expect(error).to.be.instanceOf(SearchQueryTooLargeException);
          expect(flattened).to.equal(false);
        });
      }

      it('should reject an invalid min or list', async () => {
        for (const min of [-1, 1.5, '2']) {
          const {error, flattened} = await prepare(someOf(min as number, items(3)));
          expect((error as Error)?.message).to.contain('Invalid search query', 'min: ' + min);
          expect(flattened).to.equal(false);
        }
        for (const list of ['abcd', {length: 4}]) {
          const {error, flattened} = await prepare(someOf(2, list as unknown as SearchQueryDTO[]));
          expect((error as Error)?.message).to.contain('Invalid search query', 'list: ' + JSON.stringify(list));
          expect(flattened).to.equal(false);
        }
      });

      it('should accept a missing min or list, and a min above the length of the list', async () => {
        for (const query of [someOf(undefined, items(3)), someOf(0, items(3)), someOf(1e9, items(3)), someOf(2, []),
          someOf(undefined, undefined as unknown as SearchQueryDTO[])]) {
          expect((await prepare(query)).error).to.equal(null, JSON.stringify(query));
        }
      });

      it('should count the conditions of the flattened query', () => {
        const sm = new SearchManagerTest();
        const conditions = (q: SearchQueryDTO): number => (q as SearchListQuery).list ?
          (q as SearchListQuery).list.reduce((sum, l) => sum + conditions(l), 0) : 1;
        for (let n = 1; n <= 9; ++n) {
          for (let min = 1; min <= n; ++min) {
            const size = sm.checkFlattenedSize(someOf(min, items(n)));
            // +1 for the list itself
            expect(size).to.equal(conditions(sm.flattenSameOfQueries(someOf(min, items(n)))) + 1, `${min} of ${n}`);
          }
        }
      });

      it('should check a huge query fast', () => {
        const sm = new SearchManagerTest();
        // would be ~1e299 combinations
        expect(() => sm.checkFlattenedSize(someOf(500, items(1000)))).to.throw(SearchQueryTooLargeException);
        // leaving out 1 of many: few combinations, but long ones
        expect(() => sm.checkFlattenedSize(someOf(30000, items(30001)))).to.throw(SearchQueryTooLargeException);
      });

      it('should still run a realistic SOME_OF query', async () => {
        const sm = new SearchManager();
        const query = someOf(3, [...items(17, SearchQueryTypes.any_text),
          ...'jpg'.split('').map(value => ({type: SearchQueryTypes.any_text, value} as TextSearch))]);
        const result = await sm.search(DBTestHelper.defaultSession, query);
        expect(result.media.map(m => m.name)).to.include(p.name);
      }).timeout(40000);
    });

    it('search result should return directory', async () => {
      Config.Search.listDirectories = true;
      const sm = new SearchManager();

      const cloned = Utils.clone(searchifyDir(subDir));
      cloned.cache!.valid = true;
      cloned.cache!.cover = {
        directory: {
          name: subDir.name,
          path: subDir.path
        },
        name: pFaceLess.name
      } as any;
      const query = {
        value: subDir.name,
        type: SearchQueryTypes.any_text
      } as TextSearch;
      expect(removeDir(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [cloned],
        media: [pFaceLess],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
    });


    it('search result should not return recursively empty directory', async () => {
      Config.Search.listDirectories = true;
      const sm = new SearchManager();
      const session = await ObjectManagers.getInstance().SessionManager.buildContext({
        allowQuery: {value: 'YOU WONT FIND IT', type: SearchQueryTypes.keyword} as TextSearch,
        overrideAllowBlockList: true
      } as any);

      let query = {
        value: subDir.name,
        type: SearchQueryTypes.any_text
      } as TextSearch;
      expect(removeDir(await sm.search(session, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));


      query = {
        value: dir.name,
        type: SearchQueryTypes.any_text
      } as TextSearch;
      expect(removeDir(await sm.search(session, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO));
    });

    it('search result should return meta files', async () => {
      Config.Search.listMetafiles = true;
      const sm = new SearchManager();

      const query = {
        value: dir.name,
        type: SearchQueryTypes.any_text,
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;
      expect(removeDir(await sm.search(DBTestHelper.defaultSession, query)))
        .to.deep.equalInAnyOrder(removeDir({
        searchQuery: query,
        directories: [],
        media: [p, p2, v],
        metaFile: [gpx],
        resultOverflow: false
      } as SearchResultDTO));
    });

    describe('should search text', () => {
      it('should reject query without value', async () => {
        const sm = new SearchManager();
        // e.g. legacy saved search with 'text' instead of 'value'
        const query = {text: 'Landscape', type: SearchQueryTypes.keyword} as unknown as TextSearch;
        let error: Error = null!;
        try {
          await sm.search(DBTestHelper.defaultSession, query);
        } catch (e) {
          error = e as Error;
        }
        expect(error).to.be.instanceOf(Error);
        expect(error.message).to.contain('Invalid search query');
      });

      it('as any', async () => {
        const sm = new SearchManager();

        let query = {value: 'sw', type: SearchQueryTypes.any_text} as TextSearch;
        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, {value: 'sw', type: SearchQueryTypes.any_text} as TextSearch)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, pFaceLess, v, p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

        query = ({value: 'sw', negate: true, type: SearchQueryTypes.any_text} as TextSearch);

        expect(removeDir(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

        query = ({value: 'Boba', type: SearchQueryTypes.any_text} as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

        query = ({value: 'Boba', negate: true, type: SearchQueryTypes.any_text} as TextSearch);
        // also the video, that has no caption, title and position (NULL in the DB)
        expect(removeDir(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p2, pFaceLess, p4, v],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

        query = ({value: 'Boba', negate: true, type: SearchQueryTypes.any_text} as TextSearch);
        // all should have faces, except pFaceLess and the video
        const sRet = await sm.search(DBTestHelper.defaultSession, query);
        for (const item of sRet.media) {
          if (item.id === pFaceLess.id || item.id === v.id) {
            continue;
          }

          expect((item as PhotoDTO).metadata.faces).to.be.not.an('undefined');
          expect((item as PhotoDTO).metadata.faces).to.be.lengthOf.above(1);
        }


        query = ({
          value: 'Boba',
          type: SearchQueryTypes.any_text,
          matchType: TextSearchQueryMatchTypes.exact_match
        } as TextSearch);
        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

        query = ({
          value: 'Boba Fett',
          type: SearchQueryTypes.any_text,
          matchType: TextSearchQueryMatchTypes.exact_match
        } as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

      });

      it('as position', async () => {
        const sm = new SearchManager();


        const query = {value: 'Tatooine', type: SearchQueryTypes.position} as TextSearch;
        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });


      it('as keyword', async () => {
        const sm = new SearchManager();


        let query = {
          value: 'kie',
          type: SearchQueryTypes.keyword
        } as TextSearch;
        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p2, pFaceLess],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = ({
          value: 'wa',
          type: SearchQueryTypes.keyword
        } as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, pFaceLess, p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = ({
          value: 'han s',
          type: SearchQueryTypes.keyword
        } as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = ({
          value: 'star wars',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.keyword
        } as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, pFaceLess, p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = ({
          value: 'wookiees',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.keyword
        } as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [pFaceLess],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });


      it('as caption', async () => {
        const sm = new SearchManager();


        const query = {
          value: 'han',
          type: SearchQueryTypes.caption
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));
      });

      it('as title', async () => {
        const sm = new SearchManager();

        // explicit title: type
        let query: TextSearch = {
          value: 'Shuttle',
          type: SearchQueryTypes.title
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p2],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        // bare any_text matches the title too (the bug this fixes)
        query = {value: 'Shuttle', type: SearchQueryTypes.any_text} as TextSearch;
        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p2],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));
      });

      it('as file_name', async () => {
        const sm = new SearchManager();

        let query = {
          value: 'sw',
          type: SearchQueryTypes.file_name
        } as TextSearch;


        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, pFaceLess, v, p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = ({
          value: 'sw4',
          type: SearchQueryTypes.file_name
        } as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, {
          value: 'sw4',
          type: SearchQueryTypes.file_name
        } as TextSearch))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });

      it('as directory', async () => {
        const sm = new SearchManager();

        let query = {
          value: 'of the J',
          type: SearchQueryTypes.directory
        } as TextSearch;

        expect(removeDir(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

        query = ({
          value: '.',
          type: SearchQueryTypes.directory
        } as TextSearch);

        expect(removeDir(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, v, pFaceLess, p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

        query = ({
          value: '.',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.directory
        } as TextSearch);


        expect(removeDir(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, v],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));


        query = ({
          value: '/Return of the Jedi',
          //    matchType: TextSearchQueryMatchTypes.like,
          type: SearchQueryTypes.directory
        } as TextSearch);

        expect(removeDir(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));

        query = ({
          value: '/Return of the Jedi',
          matchType: TextSearchQueryMatchTypes.exact_match,
          type: SearchQueryTypes.directory
        } as TextSearch);

        expect(removeDir(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), JSON.stringify(query));


      });

      it('as person', async () => {
        const sm = new SearchManager();

        let query = {
          value: 'Boba',
          type: SearchQueryTypes.person
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = ({
          value: 'Boba',
          type: SearchQueryTypes.person,
          matchType: TextSearchQueryMatchTypes.exact_match
        } as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = ({
          value: 'Boba Fett',
          type: SearchQueryTypes.person,
          matchType: TextSearchQueryMatchTypes.exact_match
        } as TextSearch);

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, {
          value: 'Boba Fett',
          type: SearchQueryTypes.person,
          matchType: TextSearchQueryMatchTypes.exact_match
        } as TextSearch))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });

      // #1309: p2 has the keyword and the person 'Padmé Amidala'
      describe('with accents', () => {
        const names = async (query: TextSearch): Promise<string[]> =>
          (await new SearchManager().search(DBTestHelper.defaultSession, query)).media.map(m => m.name);
        const autocomplete = (value: string, type = SearchQueryTypes.any_text): Promise<AutoCompleteItem[]> =>
          new SearchManager().autocomplete(DBTestHelper.defaultSession, value, type);

        // MySQL ignores the accents by its collation, SQLite only with this switch (it makes the search slower)
        beforeEach(() => {
          Config.Database.sqlite!.accentInsensitiveSearch = true;
        });
        afterEach(sqlHelper.resetConfig);

        it('should suggest accented text typed without the accents', async () => {
          expect(await autocomplete('padme')).to.deep.equalInAnyOrder([
            new AutoCompleteItem('Padmé Amidala', SearchQueryTypes.keyword),
            new AutoCompleteItem('Padmé Amidala', SearchQueryTypes.person)]);
          expect(await autocomplete('PADMÉ', SearchQueryTypes.keyword)).to.deep.equal([
            new AutoCompleteItem('Padmé Amidala', SearchQueryTypes.keyword)]);
        });

        it('should ignore the accents on SQLite only when it is switched on', async () => {
          if (sqlHelper.dbType !== DatabaseType.sqlite) {
            return;
          }
          Config.Database.sqlite!.accentInsensitiveSearch = false;
          expect(await names({value: 'padme', type: SearchQueryTypes.any_text} as TextSearch)).to.deep.equal([]);
          expect(await autocomplete('padme')).to.deep.equal([]);
          expect(await names({value: 'Padmé', type: SearchQueryTypes.any_text} as TextSearch)).to.deep.equal([p2.name]);
        });

        it('should find accented text typed with the accents', async () => {
          expect(await names({value: 'Padmé', type: SearchQueryTypes.any_text} as TextSearch)).to.deep.equal([p2.name]);
          expect(await names({value: 'padmé amidala', type: SearchQueryTypes.keyword} as TextSearch)).to.deep.equal([p2.name]);
          expect(await names({value: 'Padmé', type: SearchQueryTypes.person} as TextSearch)).to.deep.equal([p2.name]);
          expect(await names({
            value: 'Padmé Amidala',
            type: SearchQueryTypes.person,
            matchType: TextSearchQueryMatchTypes.exact_match
          } as TextSearch)).to.deep.equal([p2.name]);
        });

        it('should find accented text typed without the accents', async () => {
          const found = [
            await names({value: 'padme', type: SearchQueryTypes.any_text} as TextSearch),
            await names({value: 'Padme Amidala', type: SearchQueryTypes.keyword} as TextSearch),
            await names({value: 'padme', type: SearchQueryTypes.person} as TextSearch)
          ];
          expect(found).to.deep.equal([[p2.name], [p2.name], [p2.name]]);
        });

        // SQLite's LIKE ignores the case only of ASCII letters
        it('should ignore the case of accented letters', async () => {
          expect(await names({value: 'PADMÉ', type: SearchQueryTypes.any_text} as TextSearch)).to.deep.equal([p2.name]);
          expect(await names({value: 'PADMÉ AMIDALA', type: SearchQueryTypes.person} as TextSearch)).to.deep.equal([p2.name]);
        });

        it('should leave out accented text from a negated search typed without the accents', async () => {
          expect(await names({value: 'padme', type: SearchQueryTypes.person, negate: true} as TextSearch))
            .to.not.include(p2.name);
        });
      });

      it('with globMatch', async () => {
        const sm = new SearchManager();

        // Test 1: Match filenames starting with sw
        let query = {
          value: 'sw*',
          type: SearchQueryTypes.file_name,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;


        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, pFaceLess, v, p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), (new SearchQueryParser()).stringify(query));

        //  Match wildcard with keyword
        query = {
          value: '*\\?',
          type: SearchQueryTypes.keyword,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;


        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), (new SearchQueryParser()).stringify(query));


        //  Match underscore (sql wildcard) with keyword
        query = {
          value: '*_',
          type: SearchQueryTypes.keyword,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;


        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p2],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), (new SearchQueryParser()).stringify(query));

        // Test 2: Match filenames ending with .jpg
        query = {
          value: '*.jpg',
          type: SearchQueryTypes.file_name,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, pFaceLess, p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), (new SearchQueryParser()).stringify(query));

        // Test 3: Match Mos Eis* city under position
        query = {
          value: 'Mos Eis*',
          type: SearchQueryTypes.position,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), (new SearchQueryParser()).stringify(query));

        // Test 4: Negated glob match (no jpg)
        query = {
          value: '*.jpg',
          type: SearchQueryTypes.file_name,
          negate: true,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [v],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO), (new SearchQueryParser()).stringify(query));

        // Test 5: Exact match using glob (no wildcards)
        query = {
          value: 'sw1.jpg',
          type: SearchQueryTypes.file_name,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        // Test 6: Wildcard ? (single character)
        query = {
          value: 'sw?.jpg',
          type: SearchQueryTypes.file_name,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, pFaceLess, p4],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        // Test 7: Escaped wildcard (should not act as wildcard)
        query = {
          value: 'sw\\*.jpg',
          type: SearchQueryTypes.file_name,
          matchType: TextSearchQueryMatchTypes.globMatch
        } as TextSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query))).to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));
      });

    });

    describe('search date pattern', () => {
      let p5: PhotoDTO;
      let p6: PhotoDTO;
      let p7: PhotoDTO;
      let sm: SearchManager;

      before(async function(this: Mocha.Context): Promise<void> {
        this.timeout(60000);
        sqlHelper.resetConfig();
        await sqlHelper.clearDB();
        // the DB's date must not change during these tests
        while (await getDBClock('TIME') >= '23:59:40') {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        await setUpSqlDB();
        p5 = TestHelper.getBasePhotoEntry(subDir2, 'p5-23h-ago.jpg');
        p5.metadata.creationDate = testNow - 60 * 60 * 24 * 1000 - 1000;
        //p5.metadata.creationDateOffset = "+02:00";
        p6 = TestHelper.getBasePhotoEntry(subDir2, 'p6-300d-ago.jpg');
        p6.metadata.creationDate = testNow - 60 * 60 * 24 * 300 * 1000;
        //p6.metadata.creationDateOffset = "+02:00";
        p7 = TestHelper.getBasePhotoEntry(subDir2, 'p7-1y-ago.jpg');
        // exactly 1 year ago keeps today's day; the every-year patterns match by day
        const d = new Date(testNow);
        d.setUTCFullYear(d.getUTCFullYear() - 1);
        p7.metadata.creationDate = d.getTime();
        p7.metadata.creationDateOffset = '+02:00';

        subDir2 = await DBTestHelper.persistTestDir(subDir2) as any;
        p4 = subDir2.media![0];
        p4.directory = subDir2;
        p5 = subDir2.media![1];
        p5.directory = subDir2;
        p6 = subDir2.media![2];
        p6.directory = subDir2;
        p7 = subDir2.media![3];
        p7.directory = subDir2;
        Config.Search.listDirectories = false;
        Config.Search.listMetafiles = false;

        sm = new SearchManager();
      });

      it('last-0-days:every-year', async () => {


        let query: DatePatternSearch = {
          daysLength: 0,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        };

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = {
          daysLength: 0,
          negate: true,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        };

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p2, p4, pFaceLess, v, p5, p6],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });

      it('last-1-days:every-year', async () => {
        let query: DatePatternSearch = {
          daysLength: 1,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));


        query = {
          daysLength: 1,
          negate: true,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p2, p4, pFaceLess, v, p5, p6],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });
      it('last-2-days:every-year', async () => {
        let query = {
          daysLength: 2,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, p4, p5, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = {
          daysLength: 2,
          negate: true,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [v, pFaceLess, p6],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });
      it('last-1-days:10-days-ago', async () => {

        let query = {
          daysLength: 1,
          agoNumber: 10,
          frequency: DatePatternFrequency.days_ago,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));


        query = {
          daysLength: 1,
          agoNumber: 10,
          negate: true,
          frequency: DatePatternFrequency.days_ago,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, p4, pFaceLess, v, p5, p6, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });
      it('last-3-days:1-month-ago', async () => {
        let query = {
          daysLength: 3,
          agoNumber: 1,
          frequency: DatePatternFrequency.months_ago,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [pFaceLess],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = {
          daysLength: 3,
          agoNumber: 1,
          negate: true,
          frequency: DatePatternFrequency.months_ago,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, p4, v, p5, p6, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });

      it('last-3-days:12-month-ago', async () => {
        let query = {
          daysLength: 3,
          agoNumber: 12,
          frequency: DatePatternFrequency.months_ago,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p4, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = {
          daysLength: 3,
          agoNumber: 12,
          negate: true,
          frequency: DatePatternFrequency.months_ago,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, v, p5, p6, pFaceLess],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });
      it('last-366-days:every-year', async () => {
        let query = {
          daysLength: 366,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, p4, pFaceLess, v, p5, p6, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = {
          daysLength: 366,
          negate: true,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

      });
      it('last-32-days:every-month', async () => {
        const query = {
          daysLength: 32,
          frequency: DatePatternFrequency.every_month,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, p4, pFaceLess, v, p5, p6, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));


      });
      it('last-364-days:every-year', async () => {
        let query = {
          daysLength: 364,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [p, p2, p4, pFaceLess, v, p5, p6, p7],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));

        query = {
          daysLength: 364,
          negate: true,
          frequency: DatePatternFrequency.every_year,
          type: SearchQueryTypes.date_pattern
        } as DatePatternSearch;

        expect(Utils.clone(await sm.search(DBTestHelper.defaultSession, query)))
          .to.deep.equalInAnyOrder(removeDir({
          searchQuery: query,
          directories: [],
          media: [],
          metaFile: [],
          resultOverflow: false
        } as SearchResultDTO));


      });
    });
  });

  it('should get random photo', async () => {
    const sm = new SearchManager();

    let query = {
      value: 'xyz',
      type: SearchQueryTypes.keyword
    } as TextSearch;

    expect(await sm.getNMedia(DBTestHelper.defaultSession, query, [{
      method: SortByTypes.Random,
      ascending: null
    }], 1, true)).to.deep.equalInAnyOrder([]);

    query = ({
      value: 'wookiees',
      matchType: TextSearchQueryMatchTypes.exact_match,
      type: SearchQueryTypes.keyword
    } as TextSearch);
    expect(Utils.clone(await sm.getNMedia(DBTestHelper.defaultSession, query, [{
      method: SortByTypes.Random,
      ascending: null
    }], 1, true))).to.deep.equalInAnyOrder([searchifyMedia(pFaceLess)]);
  });

  it('prepareAndBuildWhereQuery should not fail on directory only', async () => {
    const sm = new SearchManager();
    const query = {
      type: SearchQueryTypes.AND,
      list: [
        {
          matchType: TextSearchQueryMatchTypes.like,
          negate: true,
          type: SearchQueryTypes.keyword,
          value: 'Urbex'
        },
        {
          matchType: TextSearchQueryMatchTypes.like,
          type: SearchQueryTypes.directory,
          value: 'KRIKš'
        } as TextSearch
      ]
    } as ANDSearchQuery;

    // This should not throw TypeError: Cannot read properties of null (reading 'queryId')
    await sm.prepareAndBuildWhereQuery(query, true, {directory: 'directories'});
  });



  describe('Directory allow/block list', () => {
    const dq = (value: string, matchType = TextSearchQueryMatchTypes.exact_match, negate = false): DirectorySearch =>
      ({type: SearchQueryTypes.directory, value, matchType, negate});
    const glob = (value: string): DirectorySearch => dq(value, TextSearchQueryMatchTypes.globMatch);
    const dirSearch = (value: string): TextSearch =>
      ({type: SearchQueryTypes.directory, value, matchType: TextSearchQueryMatchTypes.like});
    const fileName = (value: string): TextSearch =>
      ({type: SearchQueryTypes.file_name, value, matchType: TextSearchQueryMatchTypes.like});
    const anyPhoto = fileName('Photo');

    const buildSession = (u: Partial<SessionUser>): Promise<SessionContext> =>
      ObjectManagers.getInstance().SessionManager.buildContext({
        id: 1,
        name: 'user',
        role: UserRoles.User,
        overrideAllowBlockList: true,
        ...u
      } as SessionUser);

    const sharingSession = (s: Partial<SharingEntity>): Promise<SessionContext> => {
      const sm = ObjectManagers.getInstance().SessionManager;
      return sm.buildContext(sm.createSharingUser({
        sharingKey: 'key',
        creator: {id: 1, name: 'creator', role: UserRoles.Admin} as UserEntity,
        ...s
      } as unknown as SharingEntity));
    };

    const searchMediaNames = async (session: SessionContext, q: SearchQueryDTO) =>
      (await ObjectManagers.getInstance().SearchManager.search(session, q)).media.map(m => m.name.split('_')[0]).sort();
    const searchDirNames = async (session: SessionContext, q: SearchQueryDTO) =>
      (await ObjectManagers.getInstance().SearchManager.search(session, q)).directories.map(d => d.name).sort();

    before(async () => {
      await sqlHelper.initDB();
      await sqlHelper.setUpNestedTestGallery();
    });

    after(async () => {
      // restore the default gallery of this spec
      await setUpSqlDB();
    });

    it('trailing /* in a directory search matches the directory and everything below', async () => {
      expect(await searchMediaNames(DBTestHelper.defaultSession, glob('private/*'))).to.deep.equal(['deepPhoto', 'privatePhoto']);
      expect(await searchMediaNames(DBTestHelper.defaultSession, glob('private/?*'))).to.deep.equal(['deepPhoto']);
      expect(await searchMediaNames(DBTestHelper.defaultSession, dq('private/*', TextSearchQueryMatchTypes.globMatch, true)))
        .to.deep.equal(['otherPhoto', 'publicPhoto', 'rootPhoto', 'subPhoto']);
    });

    it('filters media of blocked directories', async () => {
      const s = await buildSession({blockDirectoryList: [dq('private')]});
      expect(await searchMediaNames(s, anyPhoto)).to.deep.equal(['deepPhoto', 'otherPhoto', 'publicPhoto', 'rootPhoto', 'subPhoto']);
      const sRec = await buildSession({blockDirectoryList: [glob('private/*')]});
      expect(await searchMediaNames(sRec, anyPhoto)).to.deep.equal(['otherPhoto', 'publicPhoto', 'rootPhoto', 'subPhoto']);
    });

    it('filters media to allowed directories', async () => {
      const s = await buildSession({allowDirectoryList: [glob('public/*')]});
      expect(await searchMediaNames(s, anyPhoto)).to.deep.equal(['publicPhoto', 'subPhoto']);
    });

    it('filters directories in search results', async () => {
      const s = await buildSession({blockDirectoryList: [glob('private/*')]});
      expect(await searchDirNames(s, dirSearch('deep'))).to.deep.equal([]);
      expect(await searchDirNames(DBTestHelper.defaultSession, dirSearch('deep'))).to.deep.equal(['deep']);
      // parents of allowed directories are not listed
      const sAllow = await buildSession({allowDirectoryList: [dq('public/sub')]});
      expect(await searchDirNames(sAllow, dirSearch('u'))).to.deep.equal(['sub']);
    });

    it('filters directories in autocomplete', async () => {
      const s = await buildSession({blockDirectoryList: [glob('private/*')]});
      const ac = await ObjectManagers.getInstance().SearchManager.autocomplete(s, 'p', SearchQueryTypes.directory);
      expect(ac.map(a => a.value)).to.deep.equal(['public']);
    });

    it('sharing directory query limits the directories and the media', async () => {
      const s = await sharingSession({directoryQuery: glob('public/*')});
      expect(await searchMediaNames(s, anyPhoto)).to.deep.equal(['publicPhoto', 'subPhoto']);
      expect(await searchDirNames(s, dirSearch('u'))).to.deep.equal(['public', 'sub']);
    });

    it('search sharing lists only directories with visible photos', async () => {
      const s = await sharingSession({searchQuery: fileName('subPhoto')});
      expect(await searchMediaNames(s, anyPhoto)).to.deep.equal(['subPhoto']);
      // public only has photos below it
      expect(await searchDirNames(s, dirSearch('u'))).to.deep.equal(['sub']);
      const ac = await ObjectManagers.getInstance().SearchManager.autocomplete(s, 'u', SearchQueryTypes.directory);
      expect(ac.map(a => a.value)).to.deep.equal(['sub']);
    });

    // keep it last: it adds a directory to the test gallery
    it('treats SQL wildcards (_ and %) in directory searches as literal characters', async () => {
      const underscore = TestHelper.getDirectoryEntry(TestHelper.getDirectoryEntry(null, '.'), 'under_score');
      TestHelper.getRandomizedPhotoEntry(underscore, 'underscorePhoto');
      await ObjectManagers.getInstance().IndexingManager.saveToDB(underscore as ParentDirectoryDTO);

      expect(await searchMediaNames(DBTestHelper.defaultSession, dq('under_score'))).to.deep.equal(['underscorePhoto']);
      const s = await sharingSession({directoryQuery: dq('under_score')});
      expect(await searchMediaNames(s, anyPhoto)).to.deep.equal(['underscorePhoto']);
      // '_' and '%' would match any characters if they were not escaped
      expect(await searchMediaNames(DBTestHelper.defaultSession, dq('publi_'))).to.deep.equal([]);
      expect(await searchMediaNames(DBTestHelper.defaultSession, dq('pub%'))).to.deep.equal([]);
    });
  });

  // #1309: the search query parser collapses double spaces (they are usually a typo),
  // so a search with single spaces has to find the names that have more spaces on the disk
  describe('names with double spaces', () => {
    const names = async (query: TextSearch): Promise<string[]> =>
      (await new SearchManager().search(DBTestHelper.defaultSession, query)).media.map(m => m.name.split('_')[0]).sort();
    const dirNames = async (query: TextSearch): Promise<string[]> =>
      (await new SearchManager().search(DBTestHelper.defaultSession, query)).directories.map(d => d.name).sort();

    before(async () => {
      await sqlHelper.initDB();
      const root = TestHelper.getDirectoryEntry(null, '.');
      const trip = TestHelper.getDirectoryEntry(root, 'summer  trip   2024');
      const other = TestHelper.getDirectoryEntry(root, 'winter trip');
      const sunset = TestHelper.getRandomizedPhotoEntry(trip, 'beach  sunset');
      sunset.metadata.caption = 'sunset  over    the sea';
      TestHelper.getRandomizedPhotoEntry(other, 'snow');
      await DBTestHelper.persistTestDir(root);
    });

    after(async () => {
      // restore the default gallery of this spec
      await setUpSqlDB();
    });

    it('should find a directory', async () => {
      expect(await dirNames({type: SearchQueryTypes.directory, value: 'summer trip 2024'} as TextSearch))
        .to.deep.equal(['summer  trip   2024']);
      expect(await names({type: SearchQueryTypes.directory, value: 'summer trip 2024'} as TextSearch)).to.deep.equal(['beach  sunset']);
      expect(await names({
        type: SearchQueryTypes.directory,
        value: 'summer trip 2024',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch)).to.deep.equal(['beach  sunset']);
      expect(await names({type: SearchQueryTypes.directory, value: 'summer trip 2024', negate: true} as TextSearch))
        .to.deep.equal(['snow']);
    });

    it('should find a file name, a caption and any text', async () => {
      expect(await names({type: SearchQueryTypes.file_name, value: 'beach sunset'} as TextSearch)).to.deep.equal(['beach  sunset']);
      expect(await names({type: SearchQueryTypes.caption, value: 'sunset over the sea'} as TextSearch)).to.deep.equal(['beach  sunset']);
      expect(await names({type: SearchQueryTypes.any_text, value: 'sunset over'} as TextSearch)).to.deep.equal(['beach  sunset']);
    });

    it('should find the names with a query that has double spaces', async () => {
      // e.g. a query of the API or of a block list, that did not go through the parser
      expect(await names({type: SearchQueryTypes.file_name, value: 'beach  sunset'} as TextSearch)).to.deep.equal(['beach  sunset']);
      expect(await names({type: SearchQueryTypes.directory, value: 'summer  trip   2024'} as TextSearch)).to.deep.equal(['beach  sunset']);
    });
  });

  // '\' is the escape character of glob searches, so a plain text search has to escape it
  describe('text with a backslash', () => {
    const names = async (value: string, matchType?: TextSearchQueryMatchTypes): Promise<string[]> =>
      (await new SearchManager().search(DBTestHelper.defaultSession, {type: SearchQueryTypes.caption, value, matchType} as TextSearch))
        .media.map(m => m.name.split('_')[0]).sort();

    before(async () => {
      await sqlHelper.initDB();
      const root = TestHelper.getDirectoryEntry(null, '.');
      TestHelper.getRandomizedPhotoEntry(root, 'backslash').metadata.caption = 'C:\\photos\\ of the trip';
      TestHelper.getRandomizedPhotoEntry(root, 'star').metadata.caption = 'C:\\photos* of the trip';
      TestHelper.getRandomizedPhotoEntry(root, 'plain').metadata.caption = 'photos of the trip';
      await DBTestHelper.persistTestDir(root);
    });

    after(async () => {
      // restore the default gallery of this spec
      await setUpSqlDB();
    });

    it('should find a backslash inside the text', async () => {
      expect(await names('C:\\photos')).to.deep.equal(['backslash', 'star']);
      expect(await names('C:\\photos\\ of the trip', TextSearchQueryMatchTypes.exact_match)).to.deep.equal(['backslash']);
    });

    it('should find a backslash at the end of the text', async () => {
      // not escaped, it would escape the wildcard that a "like" search adds after it
      expect(await names('photos\\')).to.deep.equal(['backslash']);
    });
  });

  // the any text search also looks for the directories, see DirectoryAccess.spec.ts for the directory lists
  describe('directory names with a wildcard character', () => {
    const names = async (type: SearchQueryTypes, value: string, matchType?: TextSearchQueryMatchTypes, negate?: boolean): Promise<string[]> =>
      (await new SearchManager().search(DBTestHelper.defaultSession, {type, value, matchType, negate} as TextSearch))
        .media.map(m => m.name.split('_')[0]).sort();

    before(async () => {
      await sqlHelper.initDB();
      const root = TestHelper.getDirectoryEntry(null, '.');
      TestHelper.getRandomizedPhotoEntry(TestHelper.getDirectoryEntry(root, 'trip*1'), 'star');
      TestHelper.getRandomizedPhotoEntry(TestHelper.getDirectoryEntry(root, 'trip?1'), 'question');
      TestHelper.getRandomizedPhotoEntry(TestHelper.getDirectoryEntry(root, 'trip-1'), 'plain');
      await DBTestHelper.persistTestDir(root);
    });

    after(async () => {
      // restore the default gallery of this spec
      await setUpSqlDB();
    });

    for (const type of [SearchQueryTypes.directory, SearchQueryTypes.any_text]) {
      it('should only be a wildcard in a glob search: ' + SearchQueryTypes[type], async () => {
        const {exact_match, like, globMatch} = TextSearchQueryMatchTypes;
        expect(await names(type, 'trip*1', exact_match)).to.deep.equal(['star']);
        expect(await names(type, 'trip?1', exact_match)).to.deep.equal(['question']);
        expect(await names(type, 'trip*', like)).to.deep.equal(['star']);
        expect(await names(type, 'rip?', like)).to.deep.equal(['question']);
        expect(await names(type, 'trip*1', exact_match, true)).to.deep.equal(['plain', 'question']);
        expect(await names(type, 'rip?', like, true)).to.deep.equal(['plain', 'star']);
        expect(await names(type, 'trip*1', globMatch)).to.deep.equal(['plain', 'question', 'star']);
        expect(await names(type, 'trip?1', globMatch, true)).to.deep.equal([]);
      });
    }
  });

  describe('media paths (what extensions replace their search term with)', () => {
    const ACCENTED = 'Árvíztűrő "tükör" (1).jpg';
    const names = async (query: SearchQueryDTO): Promise<string[]> =>
      (await new SearchManager().search(DBTestHelper.defaultSession, query)).media.map(m => m.name).sort();
    const paths = (list: string[], negate?: boolean): MediaPathsSearch => ({type: SearchQueryTypes.media_paths, paths: list, ...(negate && {negate})});

    before(async () => {
      await sqlHelper.initDB();
      const root = TestHelper.getDirectoryEntry(null, '.');
      const sub = TestHelper.getDirectoryEntry(root, 'trip');
      const add = (d: DirectoryBaseDTO, name: string, rating: 1 | 5): void => {
        const photo = TestHelper.getRandomizedPhotoEntry(d, name);
        photo.name = name;
        photo.metadata.rating = rating;
      };
      add(root, 'a.jpg', 5);
      add(root, ACCENTED, 1);
      add(sub, 'a.jpg', 1);
      add(sub, 'b.jpg', 5);
      await DBTestHelper.persistTestDir(root);
    });

    after(async () => {
      // restore the default gallery of this spec
      await setUpSqlDB();
    });

    it('should find the media by path, not only by name', async () => {
      expect(await names(paths(['trip/a.jpg']))).to.deep.equal(['a.jpg']);
      expect(await names(paths(['a.jpg', ACCENTED, 'trip/missing.jpg', 'b.jpg']))).to.deep.equal(['a.jpg', ACCENTED]);
      expect(await names(paths(['A.jpg']))).to.deep.equal([]);
      expect(await names(paths([]))).to.deep.equal([]);
    });

    it('should negate the list and combine it with other searches', async () => {
      expect(await names(paths(['a.jpg', ACCENTED], true))).to.deep.equal(['a.jpg', 'b.jpg']);
      expect(await names(paths([], true))).to.have.length(4);
      const rating = {type: SearchQueryTypes.rating, min: 5, max: 5} as RatingSearch;
      expect(await names({type: SearchQueryTypes.AND, list: [paths(['trip/a.jpg', 'trip/b.jpg']), rating]} as ANDSearchQuery)).to.deep.equal(['b.jpg']);
      expect(await names({type: SearchQueryTypes.OR, list: [paths(['trip/a.jpg']), rating]} as ORSearchQuery)).to.deep.equal(['a.jpg', 'a.jpg', 'b.jpg']);
    });

    it('should take more paths than the number of SQL params', async () => {
      expect(await names(paths(['trip/b.jpg', ...Array.from({length: 40000}, (_, i) => 'trip/missing ' + i + '.jpg')]))).to.deep.equal(['b.jpg']);
    });
  });
});
