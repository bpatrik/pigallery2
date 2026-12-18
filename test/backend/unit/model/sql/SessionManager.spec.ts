import {expect} from 'chai';
import {mock} from 'node:test';
import {ObjectManagers} from '../../../../../src/backend/model/ObjectManagers';
import {UserEntity} from '../../../../../src/backend/model/database/enitites/UserEntity';
import {
  ANDSearchQuery,
  DatePatternFrequency,
  DatePatternSearch,
  DirectorySearch,
  SearchQueryTypes,
  SearchQueryDTO,
  SomeOfSearchQuery,
  TextSearch,
  TextSearchQueryMatchTypes
} from '../../../../../src/common/entities/SearchQueryDTO';
import {UserRoles} from '../../../../../src/common/entities/UserDTO';
import {Brackets} from 'typeorm';
import {DBTestHelper} from '../../../DBTestHelper';
import {SharingEntity} from '../../../../../src/backend/model/database/enitites/SharingEntity';
import {SessionManager} from '../../../../../src/backend/model/database/SessionManager';
import {Config} from '../../../../../src/common/config/private/Config';
import {DirectorySearchConfig} from '../../../../../src/common/config/private/PrivateConfig';
import {TestHelper} from '../../../../TestHelper';
import {SearchQueryUtils} from '../../../../../src/common/SearchQueryUtils';
import {SessionContext} from '../../../../../src/backend/model/SessionContext';
import {DirectoryAccessTypes} from '../../../../../src/backend/model/DirectoryAccess';
import {ParentDirectoryDTO} from '../../../../../src/common/entities/DirectoryDTO';

declare let describe: any;
declare const it: any;
declare const before: any;
declare const beforeEach: any;
declare const after: any;
const tmpDescribe = describe;
describe = DBTestHelper.describe(); // fake it so the IDE plays nicely (recognize the test)

describe('SessionManager', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;
  describe('buildContext', () => {

    // Reset ObjectManagers before each test
    beforeEach(async () => {
      await sqlHelper.initDB();
    });

    after(sqlHelper.clearDB);

    it('should create a basic context with user and no queries', async () => {
      // Create a basic user with no queries
      const sm = new SessionManager();
      const user = new UserEntity();
      user.id = 1;
      user.name = 'testuser';
      user.role = UserRoles.Admin;

      // Create the context
      const context = await sm.buildContext(user);

      // Verify the context
      expect(context).to.not.be.null;
      expect(context.user).to.be.eql(user);
      expect(context.projectionQuery).to.be.undefined;
    });

    it('should create a context with allowQuery and set projectionQuery', async () => {
      // Create a basic user with no queries
      const sm = new SessionManager();
      // Create a user with allowQuery
      const user = new UserEntity();
      user.id = 2;
      user.name = 'allowuser';
      user.role = UserRoles.Admin;
      user.overrideAllowBlockList = true;
      user.allowQuery = {
        type: SearchQueryTypes.directory,
        value: '/allowed/path',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;

      // Mock the SearchManager.prepareAndBuildWhereQuery method
      const mockProjectionQuery = new Brackets(qb => qb.where('directory.path = :path', {path: '/allowed/path'}));
      ObjectManagers.getInstance().SearchManager = {
        prepareAndBuildWhereQuery: (query: any) => {
          // Verify the query is passed correctly
          expect(query).to.be.eql(user.allowQuery);
          return Promise.resolve(mockProjectionQuery);
        },
        hasDirectoryQuery:()=>true
      } as any;



      // Create the context
      const context = await sm.buildContext(user);

      // Verify the context
      expect(context).to.not.be.null;
      expect(context.user).to.be.eql(user);
      expect(context.projectionQuery).to.be.eql(mockProjectionQuery);
      expect(context.user.projectionKey).to.be.a('string').and.not.empty;
    });

    it('should create a context with blockQuery, negate it, and set projectionQuery', async () => {
      // Create a basic user with no queries
      const sm = new SessionManager();
      // Create a user with blockQuery
      const user = new UserEntity();
      user.id = 3;
      user.name = 'blockuser';
      user.role = UserRoles.Admin;
      user.overrideAllowBlockList = true;
      user.blockQuery = {
        type: SearchQueryTypes.directory,
        value: '/blocked/path',
        matchType: TextSearchQueryMatchTypes.exact_match,
        negate: false
      } as TextSearch;

      // Clone the original blockQuery for later comparison
      const originalBlockQuery = JSON.parse(JSON.stringify(user.blockQuery));

      // Mock the SearchManager.prepareAndBuildWhereQuery method
      const mockProjectionQuery = new Brackets(qb => qb.where('directory.path != :path', {path: '/blocked/path'}));
      ObjectManagers.getInstance().SearchManager = {
        prepareAndBuildWhereQuery: (query: any) => {
          // Verify the query has been negated
          expect(query).to.not.be.eql(originalBlockQuery);
          expect(query.negate).to.be.true;
          return Promise.resolve(mockProjectionQuery);
        },
        hasDirectoryQuery:()=>true
      } as any;

      // Create the context
      const context = await sm.buildContext(user);

      // Verify the context
      expect(context).to.not.be.null;
      expect(context.user).to.be.eql(user);
      expect(context.projectionQuery).to.be.eql(mockProjectionQuery);
      expect(context.user.projectionKey).to.be.a('string').and.not.empty;
      // Verify the blockQuery was not changed
      expect((user.blockQuery as TextSearch).negate).to.be.false;
    });

    it('should create a context with both allowQuery and blockQuery, combine them with AND', async () => {
      const sm = new SessionManager();
      // Create a user with both allowQuery and blockQuery
      const user = new UserEntity();
      user.id = 4;
      user.name = 'bothuser';
      user.role = UserRoles.Admin;
      user.overrideAllowBlockList = true;
      user.allowQuery = {
        type: SearchQueryTypes.AND,
        list:[
          {
            type: SearchQueryTypes.directory,
            value: '/allowed/path',
            matchType: TextSearchQueryMatchTypes.exact_match
          } as TextSearch,
          {
            type: SearchQueryTypes.file_name,
            value: 'photo',
            matchType: TextSearchQueryMatchTypes.exact_match
          } as TextSearch
        ]
      } as ANDSearchQuery;
      user.blockQuery = {
        type: SearchQueryTypes.directory,
        value: '/blocked/path',
        matchType: TextSearchQueryMatchTypes.exact_match,
        negate: false
      } as TextSearch;

      // Clone the original queries for later comparison
      const originalAllowQuery = JSON.parse(JSON.stringify(user.allowQuery));

      // Mock the SearchManager.prepareAndBuildWhereQuery method
      const mockProjectionQuery = new Brackets(qb => qb.where('complex combined query'));
      ObjectManagers.getInstance().SearchManager = {
        prepareAndBuildWhereQuery: (query: any) => {
          // Verify the query is an AND combination of allowQuery and negated blockQuery
          expect(query.type).to.be.eql(SearchQueryTypes.AND);
          expect(query.list).to.have.lengthOf(2);
          expect(query.list[0]).to.be.eql(originalAllowQuery);
          expect(query.list[1].negate).to.be.true;
          return Promise.resolve(mockProjectionQuery);
        },
        hasDirectoryQuery:()=>true
      } as any;

      // Create the context
      const context = await sm.buildContext(user);

      // Verify the context
      expect(context).to.not.be.null;
      expect(context.user).to.be.eql(user);
      expect(context.projectionQuery).to.be.eql(mockProjectionQuery);
      expect(context.user.projectionKey).to.be.a('string').and.not.empty;
      // Verify the blockQuery was not changed
      expect((user.blockQuery as TextSearch).negate).to.be.false;
    });

    it('should generate consistent projectionKey for the same query', async () => {
      const sm = new SessionManager();
      // Create two identical users with the same query
      const user1 = new UserEntity();
      user1.id = 5;
      user1.name = 'user1';
      user1.role = UserRoles.Admin;
      user1.overrideAllowBlockList = true;
      user1.allowQuery = {
        type: SearchQueryTypes.directory,
        value: '/allowed/path',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;

      const user2 = new UserEntity();
      user2.id = 6;
      user2.name = 'user2';
      user2.role = UserRoles.Admin;
      user2.overrideAllowBlockList = true;
      user2.allowQuery = {
        type: SearchQueryTypes.directory,
        value: '/allowed/path',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;
      // Mock the SearchManager.prepareAndBuildWhereQuery method
 /*     ObjectManagers.getInstance().SearchManager = {
        prepareAndBuildWhereQuery: (query: any) => {
          return Promise.resolve(mockProjectionQuery);
        }
      } as any;*/

      // Create the contexts
      const context1 = await sm.buildContext(user1);
      const context2 = await sm.buildContext(user2);

      // Verify both users have the same projectionKey despite being different users
      expect(context1.user.projectionKey).to.be.a('string').and.not.empty;
      expect(context2.user.projectionKey).to.be.a('string').and.not.empty;
      expect(context1.user.projectionKey).to.be.eql(context2.user.projectionKey);
    });
  });

  describe('buildAllowListForSharing', () => {
    // Reset ObjectManagers before each test
    beforeEach(async () => {
      await sqlHelper.initDB();
    });

    afterEach(sqlHelper.clearDB);

    it('should return sharing.searchQuery unchanged when creator has no allow/block query', async () => {
      const sm = new SessionManager();
      const creator = new UserEntity();
      creator.id = 10;
      creator.name = 'creator1';
      creator.role = UserRoles.Admin;
      creator.overrideAllowBlockList = true; // use only user queries; none set

      const sharing = new SharingEntity();
      sharing.creator = creator as any;
      sharing.searchQuery = {
        type: SearchQueryTypes.directory,
        value: '/shared/path',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;

      const result = sm.buildAllowListForSharing(sharing);
      expect(result).to.be.eql(sharing.searchQuery);
    });

    it('should AND creator allowQuery with sharing.searchQuery', async () => {
      const sm = new SessionManager();
      const creator = new UserEntity();
      creator.id = 11;
      creator.name = 'creator2';
      creator.role = UserRoles.Admin;
      creator.overrideAllowBlockList = true;
      creator.allowQuery = {
        type: SearchQueryTypes.directory,
        value: '/allowed/by/creator',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;

      const sharing = new SharingEntity();
      sharing.creator = creator as any;
      sharing.searchQuery = {
        type: SearchQueryTypes.file_name,
        value: 'holiday',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;

      const result = sm.buildAllowListForSharing(sharing) as ANDSearchQuery;
      expect(result.type).to.be.eql(SearchQueryTypes.AND);
      expect(result.list).to.have.lengthOf(2);
      expect(result.list[0]).to.be.eql(creator.allowQuery);
      expect(result.list[1]).to.be.eql(sharing.searchQuery);
    });

    it('should AND creator (allow AND negated block) with sharing.searchQuery', async () => {
      const sm = new SessionManager();
      const creator = new UserEntity();
      creator.id = 12;
      creator.name = 'creator3';
      creator.role = UserRoles.Admin;
      creator.overrideAllowBlockList = true;
      creator.allowQuery = {
        type: SearchQueryTypes.directory,
        value: '/allowed',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;
      creator.blockQuery = {
        type: SearchQueryTypes.file_name,
        value: 'secret',
        matchType: TextSearchQueryMatchTypes.exact_match,
        negate: false
      } as TextSearch;

      const sharing = new SharingEntity();
      sharing.creator = creator as any;
      sharing.searchQuery = {
        type: SearchQueryTypes.directory,
        value: '/event/path',
        matchType: TextSearchQueryMatchTypes.exact_match
      } as TextSearch;

      const result = sm.buildAllowListForSharing(sharing) as ANDSearchQuery;
      expect(result.type).to.be.eql(SearchQueryTypes.AND);
      expect(result.list).to.have.lengthOf(2);
      const creatorQuery = result.list[0] as ANDSearchQuery;
      expect(creatorQuery.type).to.be.eql(SearchQueryTypes.AND);
      expect(creatorQuery.list).to.have.lengthOf(2);
      expect(creatorQuery.list[0]).to.be.eql(creator.allowQuery);
      expect((creatorQuery.list[1] as TextSearch).negate).to.be.true;
      expect(result.list[1]).to.be.eql(sharing.searchQuery);
    });
  });

  describe('getAvailableUserSessions', () => {
    // Reset ObjectManagers before each test
    beforeEach(async () => {
      await sqlHelper.initDB();
    });

    afterEach(sqlHelper.clearDB);

    it('should return unauthenticated session when authenticationRequired is false', async () => {
      const sm = new SessionManager();

      // Backup and override config
      const originalAuthRequired = Config.Users.authenticationRequired;
      (Config.Users as any).authenticationRequired = false;

      // Stub UserManager.getUnAuthenticatedUser
      const om = ObjectManagers.getInstance();
      const originalGetUnauth = (om.UserManager as any).getUnAuthenticatedUser;

      const unauthUser = new UserEntity();
      unauthUser.id = 99 as any;
      unauthUser.name = 'unauth';
      unauthUser.role = UserRoles.Guest as any;

      (om.UserManager as any).getUnAuthenticatedUser = () => unauthUser;

      // Also ensure find() would not be used (defensive)
      const originalFind = (om.UserManager as any).find;
      (om.UserManager as any).find = () => { throw new Error('find() should not be called when auth is disabled'); };

      try {
        const sessions = await sm.getAvailableUserSessions();
        expect(sessions).to.have.lengthOf(1);
        expect(sessions[0].user).to.eql(unauthUser);
        expect(sessions[0].projectionQuery).to.be.undefined;
        expect(sessions[0].user.projectionKey).to.be.a('string').and.not.empty;
      } finally {
        // restore stubs and config
        (om.UserManager as any).getUnAuthenticatedUser = originalGetUnauth;
        (om.UserManager as any).find = originalFind;
        (Config.Users as any).authenticationRequired = originalAuthRequired;
      }
    });

    it('should return contexts for users when authenticationRequired is true', async () => {
      const sm = new SessionManager();

      // Backup and enforce config
      const originalAuthRequired = Config.Users.authenticationRequired;
      (Config.Users as any).authenticationRequired = true;

      const om = ObjectManagers.getInstance();
      // Stub UserManager.find to return two users
      const originalFind = (om.UserManager as any).find;

      const u1 = new UserEntity();
      u1.id = 1 as any;
      u1.name = 'u1';
      u1.role = UserRoles.User as any;

      const u2 = new UserEntity();
      u2.id = 2 as any;
      u2.name = 'u2';
      u2.role = UserRoles.Admin as any;

      (om.UserManager as any).find = () => Promise.resolve([u1, u2]);

      try {
        const sessions = await sm.getAvailableUserSessions();
        expect(sessions).to.have.lengthOf(2);
        const users = sessions.map(s => s.user);
        expect(users).to.have.members([u1 as any, u2 as any]);
        sessions.forEach(s => {
          expect(s.projectionQuery).to.be.undefined;
          expect(s.user.projectionKey).to.be.a('string').and.not.empty;
        });
      } finally {
        (om.UserManager as any).find = originalFind;
        (Config.Users as any).authenticationRequired = originalAuthRequired;
      }
    });
  });

  describe('directory allow/block list', () => {
    const dq = (value: string, matchType = TextSearchQueryMatchTypes.exact_match, negate = false): DirectorySearch =>
      ({type: SearchQueryTypes.directory, value, matchType, negate});
    const anyPhoto = {type: SearchQueryTypes.file_name, value: 'Photo', matchType: TextSearchQueryMatchTypes.like} as TextSearch;

    const user = (u: Partial<UserEntity> = {}): UserEntity => ({
      id: 1,
      name: 'user',
      role: UserRoles.User,
      overrideAllowBlockList: true,
      ...u
    } as UserEntity);

    const sharing = (s: Partial<SharingEntity> = {}): SharingEntity => ({
      sharingKey: 'key',
      searchQuery: anyPhoto,
      creator: user(),
      ...s
    } as unknown as SharingEntity);

    beforeEach(async () => {
      await sqlHelper.initDB();
    });

    after(sqlHelper.clearDB);

    it('builds directory lists and filters into the context', async () => {
      const sm = new SessionManager();
      const context = await sm.buildContext(user({
        allowDirectoryList: [dq('public')],
        blockDirectoryList: [dq('private')]
      }));
      expect(context.directoryAccess.allowLists).to.deep.equal([[dq('public')]]);
      expect(context.directoryAccess.blockList).to.deep.equal([dq('private')]);
      expect(context.directoryAccess.allowQuery!.directory).to.be.instanceOf(Brackets);
      expect(context.directoryAccess.allowQuery!.directories).to.be.instanceOf(Brackets);
      expect(context.directoryAccess.notBlockedQuery!.directory).to.be.instanceOf(Brackets);
      expect(context.directoryAccess.notBlockedQuery!.directories).to.be.instanceOf(Brackets);
      // media in not available directories is filtered too
      expect(context.projectionQuery).to.be.instanceOf(Brackets);
      expect(context.hasDirectoryProjection).to.be.true;
      expect(context.user.projectionKey).to.not.equal(SessionManager.NO_PROJECTION_KEY);
    });

    it('does not set directory filters for empty lists', async () => {
      const sm = new SessionManager();
      const context = await sm.buildContext(user({allowDirectoryList: [], blockDirectoryList: []}));
      expect(context.directoryAccess.allowLists).to.be.undefined;
      expect(context.directoryAccess.blockList).to.be.undefined;
      expect(context.directoryAccess.allowQuery).to.be.undefined;
      expect(context.directoryAccess.notBlockedQuery).to.be.undefined;
      expect(context.projectionQuery).to.be.undefined;
      expect(context.user.projectionKey).to.equal(SessionManager.NO_PROJECTION_KEY);
    });

    it('uses the global config if the user does not override it', async () => {
      const sm = new SessionManager();
      Config.Users.allowDirectoryList = [new DirectorySearchConfig('public')];
      try {
        const context = await sm.buildContext(user({overrideAllowBlockList: false, allowDirectoryList: [dq('other')]}));
        expect(context.directoryAccess.allowLists).to.deep.equal([[dq('public')]]);
        // plain objects, not the config instances
        expect(context.directoryAccess.allowLists![0][0]).to.not.be.instanceOf(DirectorySearchConfig);
        expect(context.user.projectionKey).to.equal(sm.createProjectionKey(
          {type: SearchQueryTypes.directory, value: './public', matchType: TextSearchQueryMatchTypes.exact_match} as TextSearch));
      } finally {
        Config.Users.allowDirectoryList = [];
      }
    });

    it('shows nothing on invalid directory lists', async () => {
      const sm = new SessionManager();
      const invalid: any[] = [
        [{type: SearchQueryTypes.directory, value: ''}],
        [{type: SearchQueryTypes.keyword, value: 'public'}],
        [{value: 'public'}],
        [{type: SearchQueryTypes.directory, value: 'public', matchType: 999}],
        [{type: SearchQueryTypes.directory, value: 'public', negate: 'yes'}],
        dq('public') // not an array
      ];
      for (const list of invalid) {
        for (const key of ['allowDirectoryList', 'blockDirectoryList']) {
          const context = await sm.buildContext(user({[key]: list}));
          expect(context.user.projectionKey, key + JSON.stringify(list)).to.equal(SessionManager.NOTHING_PROJECTION_KEY);
        }
      }
    });

    describe('sharing', () => {
      it('creates sharing user with the directory query of the sharing', () => {
        const sm = new SessionManager();
        const sharingUser = sm.createSharingUser(sharing({directoryQuery: dq('public')}));
        expect(sharingUser.role).to.equal(UserRoles.LimitedGuest);
        expect(sharingUser.overrideAllowBlockList).to.be.true;
        expect(sharingUser.sharingDirectoryQuery).to.deep.equal(dq('public'));
        expect(sm.createSharingUser(sharing()).sharingDirectoryQuery).to.be.null;
      });

      it('default directory view does not limit the directories', async () => {
        const sm = new SessionManager();
        const context = await sm.buildContext(sm.createSharingUser(sharing({
          directoryQuery: dq('*', TextSearchQueryMatchTypes.globMatch),
          defaultDirectoryView: 'public'
        })));
        expect(context.directoryAccess.allowLists).to.deep.equal([[dq('*', TextSearchQueryMatchTypes.globMatch)]]);
      });

      it('sharing without directory query gets directory access by visible photos', async () => {
        const sm = new SessionManager();
        const context = await sm.buildContext(sm.createSharingUser(sharing()));
        expect(context.directoryAccess.byPhotos).to.be.true;
        expect(context.directoryAccess.allowLists).to.be.undefined;
        const dirContext = await sm.buildContext(sm.createSharingUser(sharing({directoryQuery: dq('public')})));
        expect(dirContext.directoryAccess.byPhotos).to.be.undefined;
        const userContext = await sm.buildContext(user());
        expect(userContext.directoryAccess.byPhotos).to.be.undefined;
      });

      it('sharing without search query is valid with directory query', async () => {
        const sm = new SessionManager();
        const context = await sm.buildContext(sm.createSharingUser(sharing({searchQuery: null, directoryQuery: dq('public')})));
        expect(context.directoryAccess.allowLists).to.deep.equal([[dq('public')]]);
        // the directory query filters the media
        expect(context.projectionQuery).to.be.instanceOf(Brackets);
      });

      it('sharing needs a search or a directory query', () => {
        const sm = new SessionManager();
        expect(() => sm.createSharingUser(sharing({searchQuery: null}))).to.throw();
        expect(() => sm.createSharingUser(sharing({searchQuery: {type: SearchQueryTypes.any_text, value: ''} as TextSearch}))).to.throw();
      });

      it('combines the directory query of the sharing with the lists of the creator', async () => {
        const sm = new SessionManager();
        const context = await sm.buildContext(sm.createSharingUser(sharing({
          directoryQuery: dq('public'),
          creator: user({allowDirectoryList: [dq('other')], blockDirectoryList: [dq('private')]})
        })));
        expect(context.directoryAccess.allowLists).to.deep.equal([[dq('other')], [dq('public')]]);
        expect(context.directoryAccess.blockList).to.deep.equal([dq('private')]);
      });

      it('inherits the effective directory lists of the creator', () => {
        const sm = new SessionManager();
        Config.Users.blockDirectoryList = [new DirectorySearchConfig('global')];
        try {
          const own = sm.createSharingUser(sharing({creator: user({blockDirectoryList: [dq('private')]})}));
          expect(own.blockDirectoryList).to.deep.equal([dq('private')]);

          const global = sm.createSharingUser(sharing({
            creator: user({overrideAllowBlockList: false, blockDirectoryList: [dq('private')]})
          }));
          expect(global.blockDirectoryList).to.deep.equal([dq('global')]);
          expect(global.blockDirectoryList![0]).to.not.be.instanceOf(DirectorySearchConfig);
        } finally {
          Config.Users.blockDirectoryList = [];
        }
      });

      it('projection key matches the one used for cache cleanup and depends on the directory query', async () => {
        const sm = new SessionManager();
        const sh = sharing({directoryQuery: dq('public'), creator: user({blockDirectoryList: [dq('private')]})});
        const context = await sm.buildContext(sm.createSharingUser(sh));
        expect(context.user.projectionKey).to.equal(sm.createProjectionKey(sm.buildAllowListForSharing(sh)!));
        // the directory query also filters the media
        const context2 = await sm.buildContext(sm.createSharingUser({...sh, directoryQuery: dq('other')} as SharingEntity));
        expect(context2.user.projectionKey).to.not.equal(context.user.projectionKey);
      });
    });
  });

  describe('lists that can not be used', () => {
    const photo = {type: SearchQueryTypes.file_name, value: 'Photo'} as TextSearch;
    const buildContext = (u: Partial<UserEntity>): Promise<SessionContext> => ObjectManagers.getInstance().SessionManager.buildContext({
      id: 1, name: 'user', role: UserRoles.User, overrideAllowBlockList: true, ...u
    } as UserEntity);

    // the session works, but it looks like an empty gallery
    const expectEmptyGallery = async (context: SessionContext): Promise<void> => {
      const om = ObjectManagers.getInstance();
      expect(context.user.projectionKey).to.equal(SessionManager.NOTHING_PROJECTION_KEY);
      expect(await context.directoryAccess.getAccess('.')).to.equal(DirectoryAccessTypes.parent);
      const root = (await om.GalleryManager.listDirectory(context, '.', undefined, undefined, {allowIndexing: false}))!;
      expect(root.directories).to.deep.equal([]);
      expect(root.media).to.deep.equal([]);
      for (const dir of ['public', 'public/sub', 'not existing']) {
        expect(await context.directoryAccess.getAccess(dir), dir).to.equal(DirectoryAccessTypes.none);
        expect(await om.GalleryManager.authoriseMetaFile(context, dir + '/track.gpx'), dir).to.equal(false);
      }
      const everything = (await om.SearchManager.search(DBTestHelper.defaultSession, photo)).media;
      expect(everything).to.not.deep.equal([]);
      expect(await om.GalleryManager.authoriseMedia(context, everything.find(m => m.name.startsWith('rootPhoto'))!.name)).to.equal(false);
      const found = await om.SearchManager.search(context, {type: SearchQueryTypes.any_text, value: 'p'} as TextSearch);
      expect([found.media, found.directories, found.metaFile]).to.deep.equal([[], [], []]);
      expect(await om.SearchManager.autocomplete(context, 'p', SearchQueryTypes.any_text)).to.deep.equal([]);
    };

    before(async () => {
      await sqlHelper.initDB();
      await sqlHelper.setUpNestedTestGallery();
    });

    after(sqlHelper.clearDB);

    it('an invalid directory list shows an empty gallery', async () => {
      const list = [{type: SearchQueryTypes.directory, value: ''}] as DirectorySearch[];
      await expectEmptyGallery(await buildContext({blockDirectoryList: list}));
      await expectEmptyGallery(await buildContext({allowDirectoryList: list}));
    });

    it('a too large query shows an empty gallery', async () => {
      await expectEmptyGallery(await buildContext({
        allowQuery: {type: SearchQueryTypes.SOME_OF, min: 2, list: new Array(300).fill(photo)} as SomeOfSearchQuery
      }));
    });

    // such lists can't be saved any more, but older versions did
    describe('saved with an empty group', () => {
      const group = (type: SearchQueryTypes, ...list: SearchQueryDTO[]): SearchQueryDTO => ({type, list} as SearchQueryDTO);
      const queries: Record<string, SearchQueryDTO> = {
        'Photo or ()': group(SearchQueryTypes.OR, photo, group(SearchQueryTypes.AND)),
        'Photo and (Photo or ())': group(SearchQueryTypes.AND, photo, group(SearchQueryTypes.OR, photo, group(SearchQueryTypes.AND))),
        'Photo or an empty text': group(SearchQueryTypes.OR, photo, {type: SearchQueryTypes.any_text, value: ''} as TextSearch),
        '()': group(SearchQueryTypes.AND),
        'some of ()': group(SearchQueryTypes.SOME_OF),
        'Photo or some of ()': group(SearchQueryTypes.OR, photo, group(SearchQueryTypes.SOME_OF))
      };
      const shareContext = (creator: Partial<UserEntity>, searchQuery: SearchQueryDTO): Promise<SessionContext> => {
        const sm = ObjectManagers.getInstance().SessionManager;
        return sm.buildContext(sm.createSharingUser({
          sharingKey: 'key', searchQuery, creator: {id: 1, name: 'creator', role: UserRoles.Admin, ...creator}
        } as unknown as SharingEntity));
      };

      for (const [name, query] of Object.entries(queries)) {
        it('an allow or block query shows an empty gallery: ' + name, async () => {
          await expectEmptyGallery(await buildContext({allowQuery: query}));
          await expectEmptyGallery(await buildContext({blockQuery: query}));
        });

        it('a sharing opens with an empty gallery: ' + name, async () => {
          await expectEmptyGallery(await shareContext({}, query));
          await expectEmptyGallery(await shareContext({overrideAllowBlockList: true, allowQuery: query}, photo));
          await expectEmptyGallery(await shareContext({overrideAllowBlockList: true, blockQuery: query}, photo));
        });
      }

      it('the global lists show an empty gallery', async () => {
        const {allowQuery, blockQuery} = Config.Users;
        try {
          Config.Users.allowQuery = queries['Photo or ()'];
          await expectEmptyGallery(await buildContext({overrideAllowBlockList: false}));
          Config.Users.allowQuery = allowQuery;
          Config.Users.blockQuery = queries['Photo or ()'];
          await expectEmptyGallery(await buildContext({overrideAllowBlockList: false}));
        } finally {
          Object.assign(Config.Users, {allowQuery, blockQuery});
        }
      });
    });

    it('an extension that breaks every search query shows an empty gallery', async () => {
      const stub = mock.method(ObjectManagers.getInstance().SearchManager, 'prepareAndBuildWhereQuery', async () => {
        throw new Error('extension error');
      });
      let context: SessionContext;
      try {
        context = await buildContext({allowQuery: photo});
      } finally {
        stub.mock.restore();
      }
      await expectEmptyGallery(context);
    });
  });

  // The folders are checked by their full path, the photos in SQL: a folder has to mean the same for both.
  describe('folders with the same name', () => {
    const {exact_match, globMatch} = TextSearchQueryMatchTypes;
    const dq = (value: string, matchType = exact_match, negate = false): DirectorySearch =>
      ({type: SearchQueryTypes.directory, value, matchType, negate});
    const allPhotos = {type: SearchQueryTypes.file_name, value: '.jpg', matchType: TextSearchQueryMatchTypes.like} as TextSearch;
    // every folder has one photo, named after the path of the folder
    const folders = ['', 'trip', 'trip/sub', 'trip/sub/trip', 'trip2', 'other', 'other/trip', 'other/trip/sub', 'other/trip2',
      'tra', 'tra/xp', 'other/tra', 'other/tra/xp'];
    const photoOf = (folder: string): string => 'at-' + folder.replace(/\//g, '-') + '.jpg';

    const userContext = (u: Partial<UserEntity>): Promise<SessionContext> => ObjectManagers.getInstance().SessionManager.buildContext({
      id: 1, name: 'user', role: UserRoles.User, overrideAllowBlockList: true, ...u
    } as UserEntity);
    const sharingContext = (s: Partial<SharingEntity>): Promise<SessionContext> => {
      const sm = ObjectManagers.getInstance().SessionManager;
      return sm.buildContext(sm.createSharingUser({
        sharingKey: 'key', creator: {id: 1, name: 'creator', role: UserRoles.Admin}, ...s
      } as unknown as SharingEntity));
    };

    const searchedFolders = async (context: SessionContext, query: TextSearch = allPhotos): Promise<string[]> => {
      const names = (await ObjectManagers.getInstance().SearchManager.search(context, query)).media.map(m => m.name);
      return folders.filter(f => names.includes(photoOf(f)));
    };
    const foldersWithPhotoAccess = async (context: SessionContext): Promise<string[]> => {
      const ret: string[] = [];
      for (const f of folders) {
        if (await ObjectManagers.getInstance().GalleryManager.authoriseMedia(context, (f ? f + '/' : '') + photoOf(f))) {
          ret.push(f);
        }
      }
      return ret;
    };
    const openableFolders = async (context: SessionContext): Promise<string[]> => {
      const ret: string[] = [];
      for (const f of folders) {
        if (await context.directoryAccess.getAccess(f || '.') === DirectoryAccessTypes.available) {
          ret.push(f);
        }
      }
      return ret;
    };
    const expectFolders = async (context: SessionContext, expected: string[], what = ''): Promise<void> => {
      expect(await openableFolders(context), what + ' open').to.deep.equal(expected);
      expect(await searchedFolders(context), what + ' search').to.deep.equal(expected);
      expect(await foldersWithPhotoAccess(context), what + ' photo').to.deep.equal(expected);
    };

    before(async () => {
      await sqlHelper.initDB();
      const dirs: Record<string, ParentDirectoryDTO> = {};
      for (const f of folders) {
        const parent = f === '' ? null : dirs[f.split('/').slice(0, -1).join('/')];
        dirs[f] = TestHelper.getDirectoryEntry(parent as any, f === '' ? '.' : f.split('/').pop()!) as ParentDirectoryDTO;
        TestHelper.getRandomizedPhotoEntry(dirs[f] as any, 'photo').name = photoOf(f);
      }
      await DBTestHelper.persistTestDir(dirs[''] as any);
      // grandchildren are only saved with their parents
      for (const f of folders.filter(d => d !== '' && folders.some(c => c.startsWith(d + '/')))) {
        await ObjectManagers.getInstance().IndexingManager.saveToDB(dirs[f]);
      }
    });

    after(sqlHelper.clearDB);

    it('the test gallery has every folder', async () => {
      expect(await searchedFolders(DBTestHelper.defaultSession)).to.deep.equal(folders);
    });

    it('a folder sharing only shows the photos of the shared folder', async () => {
      await expectFolders(await sharingContext({directoryQuery: dq('trip')}), ['trip']);
      await expectFolders(await sharingContext({directoryQuery: dq('trip/*', globMatch)}), ['trip', 'trip/sub', 'trip/sub/trip']);
      await expectFolders(await sharingContext({directoryQuery: dq('trip/sub')}), ['trip/sub']);
      await expectFolders(await sharingContext({directoryQuery: dq('other/trip/*', globMatch)}), ['other/trip', 'other/trip/sub']);
      await expectFolders(await sharingContext({directoryQuery: dq('.')}), ['']);
    });

    it('a folder sharing does not count the photos of the other folder in the cached data', async () => {
      const context = await sharingContext({directoryQuery: dq('trip')});
      const om = ObjectManagers.getInstance();
      const shared = await om.GalleryManager.listDirectory(context, 'trip');
      expect(shared!.cache!.mediaCount).to.equal(1);
      expect(shared!.cache!.recursiveMediaCount).to.equal(1);
      const other = await om.GalleryManager.listDirectory(context, 'other/trip');
      expect(other!.cache!.mediaCount).to.equal(0);
      expect(other!.media).to.deep.equal([]);
    });

    it('a directory allow list only shows the allowed folder', async () => {
      await expectFolders(await userContext({allowDirectoryList: [dq('trip')]}), ['trip']);
      await expectFolders(await userContext({allowDirectoryList: [dq('trip'), dq('tra/*', globMatch)]}), ['trip', 'tra', 'tra/xp']);
    });

    it('a directory block list only hides the blocked folder', async () => {
      await expectFolders(await userContext({blockDirectoryList: [dq('trip')]}), folders.filter(f => f !== 'trip'));
      await expectFolders(await userContext({blockDirectoryList: [dq('trip/*', globMatch)]}),
        folders.filter(f => f !== 'trip' && !f.startsWith('trip/')));
    });

    it('the same folders are available for opening, searching and loading photos', async () => {
      const queries = [
        ...['trip', './trip', '/trip', 'trip/', '/trip/', 'trip/sub', 'sub', '.', './', '/'].map(v => dq(v)),
        ...['trip', 'trip/*', '/trip/*', 'trip/?*', 'trip*', '*trip', 'tr*p', 't*r*p', 'tri?', '?rip', '*', '?*', '*/trip', '*/sub', 'a/b*c', 'other/tr*p', 'o*/sub', '*sub*']
          .map(v => dq(v, globMatch))
      ];
      for (const q of [...queries, ...queries.map(d => ({...d, negate: true}))]) {
        const matching = folders.filter(f => SearchQueryUtils.matchDirectorySearch(f, q));
        const what = JSON.stringify(q);
        await expectFolders(await sharingContext({directoryQuery: q}), matching, 'sharing ' + what);
        await expectFolders(await userContext({allowDirectoryList: [q]}), matching, 'allow ' + what);
        await expectFolders(await userContext({blockDirectoryList: [q]}), folders.filter(f => !matching.includes(f)), 'block ' + what);
      }
    });

    it('a directory search that starts with ./ matches the full path', async () => {
      const search = (value: string, matchType = globMatch): Promise<string[]> =>
        searchedFolders(DBTestHelper.defaultSession, dq(value, matchType) as TextSearch);
      expect(await search('./trip', exact_match)).to.deep.equal(['trip']);
      expect(await search('./', exact_match)).to.deep.equal(['']);
      expect(await search('./trip*')).to.deep.equal(['trip', 'trip/sub', 'trip/sub/trip', 'trip2']);
      expect(await search('./tr*p')).to.deep.equal(['trip', 'trip/sub/trip', 'tra/xp']);
      expect(await search('./*/trip')).to.deep.equal(['trip/sub/trip', 'other/trip']);
      // without ./ the name is found at any depth
      expect(await search('trip*')).to.include('other/trip2');
    });

    it('the directory search and the search sharing still find every folder with the name', async () => {
      const trip = dq('trip') as TextSearch;
      const trips = ['trip', 'trip/sub/trip', 'other/trip'];
      expect(await searchedFolders(DBTestHelper.defaultSession, trip)).to.deep.equal(trips);
      expect(await searchedFolders(await sharingContext({searchQuery: trip}))).to.deep.equal(trips);
    });
  });

  describe('allow query and sharing that can not match', () => {
    const fileName = (value: string): TextSearch => ({type: SearchQueryTypes.file_name, value} as TextSearch);
    // both items match every photo, but only 2 items can't give 5 matches
    const never = {type: SearchQueryTypes.SOME_OF, min: 5, list: [fileName('Photo'), fileName('.jpg')]} as SomeOfSearchQuery;

    before(async () => {
      await sqlHelper.initDB();
      await sqlHelper.setUpNestedTestGallery();
    });

    after(sqlHelper.clearDB);

    const expectNothing = async (context: SessionContext): Promise<void> => {
      const om = ObjectManagers.getInstance();
      const photo = (await om.SearchManager.search(DBTestHelper.defaultSession, fileName('privatePhoto'))).media[0];
      expect((await om.SearchManager.search(context, fileName('Photo'))).media).to.deep.equal([]);
      expect(await om.GalleryManager.authoriseMedia(context, 'private/' + photo.name)).to.equal(false);
      const root = await om.GalleryManager.listDirectory(context, '.');
      expect(root!.media).to.deep.equal([]);
      expect(root!.cache!.recursiveMediaCount).to.equal(0);
      expect(await om.PersonManager.getAll(context)).to.deep.equal([]);
    };

    it('the test gallery has the photo', async () => {
      const om = ObjectManagers.getInstance();
      const photo = (await om.SearchManager.search(DBTestHelper.defaultSession, fileName('privatePhoto'))).media[0];
      expect(await om.GalleryManager.authoriseMedia(DBTestHelper.defaultSession, 'private/' + photo.name)).to.equal(true);
    });

    it('an allow query shows nothing', async () => {
      await expectNothing(await ObjectManagers.getInstance().SessionManager.buildContext({
        id: 1, name: 'user', role: UserRoles.User, overrideAllowBlockList: true, allowQuery: never
      } as unknown as UserEntity));
    });

    it('a sharing shows nothing', async () => {
      const sm = ObjectManagers.getInstance().SessionManager;
      await expectNothing(await sm.buildContext(sm.createSharingUser({
        sharingKey: 'key', searchQuery: never, creator: {id: 1, name: 'creator', role: UserRoles.Admin}
      } as unknown as SharingEntity)));
    });
  });

  describe('createProjectionKey with relative dates', () => {
    before(async () => {
      await sqlHelper.initDB();
    });

    afterEach(() => {
      mock.timers.reset();
    });

    after(sqlHelper.clearDB);

    it('should keep projectionKey stable across days for queries without relative dates', () => {
      const sm = new SessionManager();
      const nonRelativeQuery: TextSearch = {
        type: SearchQueryTypes.keyword,
        value: 'summer',
        matchType: TextSearchQueryMatchTypes.like
      };

      mock.timers.enable({apis: ['Date'], now: new Date('2026-06-10T12:00:00Z')});
      const key1 = sm.createProjectionKey(nonRelativeQuery);

      mock.timers.tick(24 * 60 * 60 * 1000);
      const key2 = sm.createProjectionKey(nonRelativeQuery);

      expect(key2).to.equal(key1);
    });

    it('should change projectionKey across midnight for queries with relative dates', () => {
      const sm = new SessionManager();
      const directRelative: DatePatternSearch = {
        type: SearchQueryTypes.date_pattern,
        daysLength: 2,
        frequency: DatePatternFrequency.every_year
      };
      const nestedRelative: ANDSearchQuery = {
        type: SearchQueryTypes.AND,
        list: [
          {type: SearchQueryTypes.keyword, value: 'holiday'} as TextSearch,
          directRelative
        ]
      };

      mock.timers.enable({apis: ['Date'], now: new Date('2026-06-10T10:00:00Z')});
      const directDay1Morning = sm.createProjectionKey(directRelative);
      const nestedDay1Morning = sm.createProjectionKey(nestedRelative);

      mock.timers.tick(60 * 60 * 1000);
      expect(sm.createProjectionKey(directRelative)).to.equal(directDay1Morning);
      expect(sm.createProjectionKey(nestedRelative)).to.equal(nestedDay1Morning);

      mock.timers.tick(24 * 60 * 60 * 1000);
      const directDay2 = sm.createProjectionKey(directRelative);
      const nestedDay2 = sm.createProjectionKey(nestedRelative);

      expect(directDay2).to.not.equal(directDay1Morning);
      expect(nestedDay2).to.not.equal(nestedDay1Morning);
    });

    it('should match buildContext projectionKey in getProjectionKeyForUser', async () => {
      const sm = new SessionManager();
      const plainUser = new UserEntity();
      plainUser.id = 20;
      plainUser.name = 'plain';
      plainUser.role = UserRoles.User;
      plainUser.overrideAllowBlockList = true;

      const relativeUser = new UserEntity();
      relativeUser.id = 21;
      relativeUser.name = 'relative';
      relativeUser.role = UserRoles.User;
      relativeUser.overrideAllowBlockList = true;
      relativeUser.allowQuery = {
        type: SearchQueryTypes.date_pattern,
        daysLength: 2,
        frequency: DatePatternFrequency.every_year
      } as DatePatternSearch;

      const plainCtx = await sm.buildContext(plainUser);
      expect(sm.getProjectionKeyForUser(plainUser)).to.equal(plainCtx.user.projectionKey);
      expect(sm.getProjectionKeyForUser(plainUser)).to.equal(SessionManager.NO_PROJECTION_KEY);

      const relCtx = await sm.buildContext(relativeUser);
      expect(sm.getProjectionKeyForUser(relativeUser)).to.equal(relCtx.user.projectionKey);
    });
  });
});
