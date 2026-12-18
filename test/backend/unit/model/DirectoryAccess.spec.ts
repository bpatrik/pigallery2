import {DatabaseType} from '../../../../src/common/config/Enums';
import {expect} from 'chai';
import * as path from 'node:path';
import {DBTestHelper} from '../../DBTestHelper';
import {ObjectManagers} from '../../../../src/backend/model/ObjectManagers';
import {DirectoryAccess, DirectoryAccessTypes} from '../../../../src/backend/model/DirectoryAccess';
import {ContextUser, SessionUser, SessionContext} from '../../../../src/backend/model/SessionContext';
import {DirectorySearch, SearchQueryTypes, TextSearch, TextSearchQueryMatchTypes} from '../../../../src/common/entities/SearchQueryDTO';
import {UserRoles} from '../../../../src/common/entities/UserDTO';
import {SharingEntity} from '../../../../src/backend/model/database/enitites/SharingEntity';
import {UserEntity} from '../../../../src/backend/model/database/enitites/UserEntity';
import {DirectoryBaseDTO, ParentDirectoryDTO} from '../../../../src/common/entities/DirectoryDTO';
import {TestHelper} from '../../../TestHelper';
import {Config} from '../../../../src/common/config/private/Config';


declare let describe: any;
declare const before: any;
declare const after: any;
declare const afterEach: any;
declare const it: any;
const tmpDescribe = describe;
describe = DBTestHelper.describe();

describe('DirectoryAccess', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;

  const {none, parent, available} = DirectoryAccessTypes;

  const dq = (value: string, matchType = TextSearchQueryMatchTypes.exact_match, negate = false): DirectorySearch =>
    ({type: SearchQueryTypes.directory, value, matchType, negate});
  const glob = (value: string): DirectorySearch => dq(value, TextSearchQueryMatchTypes.globMatch);
  const fileName = (value: string): TextSearch =>
    ({type: SearchQueryTypes.file_name, value, matchType: TextSearchQueryMatchTypes.like});

  const userSession = (u: Partial<SessionUser>): Promise<SessionContext> =>
    ObjectManagers.getInstance().SessionManager.buildContext({
      id: 1,
      name: 'user',
      role: UserRoles.User,
      overrideAllowBlockList: true,
      ...u
    } as SessionUser);

  const sharingSession = (s: Partial<SharingEntity>, creator: Partial<UserEntity> = {}): Promise<SessionContext> => {
    const sm = ObjectManagers.getInstance().SessionManager;
    return sm.buildContext(sm.createSharingUser({
      sharingKey: 'key',
      creator: {id: 1, name: 'creator', role: UserRoles.Admin, overrideAllowBlockList: true, ...creator},
      ...s
    } as SharingEntity));
  };

  const accessOf = async (session: SessionContext, dirs: string[]) => {
    const ret: Record<string, DirectoryAccessTypes> = {};
    for (const d of dirs) {
      ret[d] = await session.directoryAccess.getAccess(path.normalize(d));
    }
    return ret;
  };

  /**
   * ./ (rootPhoto)
   *  public/ (publicPhoto)
   *    sub/ (subPhoto)
   *  private/ (privatePhoto)
   *    deep/ (deepPhoto)
   *  other/ (otherPhoto)
   */
  before(async () => {
    await sqlHelper.initDB();
    await sqlHelper.setUpNestedTestGallery();
  });

  after(sqlHelper.clearDB);

  describe('session context', () => {
    it('a new session context has no directory restriction', async () => {
      const s = new SessionContext();
      s.user = {} as ContextUser;
      expect(s.directoryAccess).to.be.instanceOf(DirectoryAccess);
      expect(await accessOf(s, ['/', 'public/sub'])).to.deep.equal({'/': available, 'public/sub': available});
    });

    it('can be serialized with its session context (no circular reference)', async () => {
      const s = await userSession({blockDirectoryList: [dq('private')]});
      const json = JSON.parse(JSON.stringify(s));
      expect(json.directoryAccess.blockList).to.deep.equal([dq('private')]);
      expect(json.directoryAccess.context).to.be.undefined;
    });
  });

  describe('users', () => {
    it('everything is available without lists', async () => {
      const s = await userSession({});
      expect(await accessOf(s, ['/', 'public/sub', 'not_existing'])).to.deep.equal({
        '/': available, 'public/sub': available, 'not_existing': available
      });
    });

    it('blocked directories are not available', async () => {
      const s = await userSession({blockDirectoryList: [dq('private')]});
      expect(await accessOf(s, ['private', 'private/deep', 'public'])).to.deep.equal({
        'private': none, 'private/deep': available, 'public': available
      });
    });

    it('trailing /* blocks the directory and everything below', async () => {
      const s = await userSession({blockDirectoryList: [glob('private/*')]});
      expect(await accessOf(s, ['private', 'private/deep', 'private/not_existing', 'privateer'])).to.deep.equal({
        'private': none, 'private/deep': none, 'private/not_existing': none, 'privateer': available
      });
    });

    it('/?* blocks only below the directory', async () => {
      const s = await userSession({blockDirectoryList: [glob('private/?*')]});
      expect(await accessOf(s, ['private', 'private/deep'])).to.deep.equal({
        'private': available, 'private/deep': none
      });
    });

    it('parents of allowed directories can be opened', async () => {
      const s = await userSession({allowDirectoryList: [glob('public/sub/*')]});
      expect(await accessOf(s, ['/', 'public', 'public/sub', 'public/sub/new', 'other', 'publicity', 'not_existing']))
        .to.deep.equal({
        '/': parent, 'public': parent, 'public/sub': available, 'public/sub/new': available,
        'other': none, 'publicity': none, 'not_existing': none
      });
    });

    it('parents of exact allowed directories can be opened', async () => {
      const s = await userSession({allowDirectoryList: [dq('public/sub')]});
      expect(await accessOf(s, ['/', 'public', 'public/sub', 'public/sub/deeper'])).to.deep.equal({
        '/': parent, 'public': parent, 'public/sub': available, 'public/sub/deeper': none
      });
    });

    it('parents of like searches are found in the DB', async () => {
      const s = await userSession({allowDirectoryList: [dq('sub', TextSearchQueryMatchTypes.like)]});
      expect(await accessOf(s, ['/', 'public', 'public/sub', 'other', 'private', 'not_existing'])).to.deep.equal({
        '/': parent, 'public': parent, 'public/sub': available, 'other': none, 'private': none, 'not_existing': none
      });
    });

    it('blocked directory is not a parent', async () => {
      const s = await userSession({allowDirectoryList: [dq('public/sub')], blockDirectoryList: [dq('public')]});
      expect(await accessOf(s, ['/', 'public', 'public/sub'])).to.deep.equal({
        '/': parent, 'public': none, 'public/sub': available
      });
    });

    // the lists are checked both in JS and in SQL, the two need to agree (MySQL's collation ignores the accents)
    describe('accents in the lists', () => {
      const isSQLite = (): boolean => Config.Database.type === DatabaseType.sqlite;
      afterEach(() => {
        Config.Database.sqlite!.accentInsensitiveSearch = false;
      });

      const check = async (ignoresAccents: boolean): Promise<void> => {
        const blocked = await userSession({blockDirectoryList: [dq('PRÍVATE')]});
        expect(await accessOf(blocked, ['private', 'public'])).to.deep.equal({
          'private': ignoresAccents ? none : available, 'public': available
        });
        const allowedGlob = await userSession({allowDirectoryList: [glob('públic/súb/*')]});
        expect(await accessOf(allowedGlob, ['/', 'public', 'public/sub', 'other'])).to.deep.equal(ignoresAccents
          ? {'/': parent, 'public': parent, 'public/sub': available, 'other': none}
          : {'/': parent, 'public': none, 'public/sub': none, 'other': none}); // root is a parent of any anchor
        // the parents of a like search come from the DB, the directory itself from JS
        const allowedLike = await userSession({allowDirectoryList: [dq('súb', TextSearchQueryMatchTypes.like)]});
        expect(await accessOf(allowedLike, ['/', 'public', 'public/sub', 'other'])).to.deep.equal(ignoresAccents
          ? {'/': parent, 'public': parent, 'public/sub': available, 'other': none}
          : {'/': none, 'public': none, 'public/sub': none, 'other': none});
      };

      it('follow the DB', async () => {
        await check(!isSQLite());
      });

      it('are ignored on SQLite with accentInsensitiveSearch', async () => {
        if (!isSQLite()) {
          return;
        }
        Config.Database.sqlite!.accentInsensitiveSearch = true;
        await check(true);
      });
    });
  });

  describe('sharing with directory query', () => {
    it('only the shared directories are available, no parents', async () => {
      const s = await sharingSession({directoryQuery: glob('public/*')});
      expect(await accessOf(s, ['/', 'public', 'public/sub', 'public/new_folder', 'other', 'publicity'])).to.deep.equal({
        '/': none, 'public': available, 'public/sub': available, 'public/new_folder': available, 'other': none, 'publicity': none
      });
    });

    it('exact directory sharing does not include subdirectories', async () => {
      const s = await sharingSession({directoryQuery: dq('public')});
      expect(await accessOf(s, ['public', 'public/sub'])).to.deep.equal({'public': available, 'public/sub': none});
    });

    it('inherits the lists of the creator', async () => {
      const s = await sharingSession({directoryQuery: glob('public/*')}, {blockDirectoryList: [dq('public/sub')]});
      expect(await accessOf(s, ['public', 'public/sub'])).to.deep.equal({'public': available, 'public/sub': none});
    });
  });

  describe('sharing without directory query', () => {
    it('only directories with visible photos are available, their parents can be opened', async () => {
      const s = await sharingSession({searchQuery: fileName('subPhoto')});
      expect(await accessOf(s, ['/', 'public', 'public/sub', 'other', 'private', 'not_existing'])).to.deep.equal({
        '/': parent, 'public': parent, 'public/sub': available, 'other': none, 'private': none, 'not_existing': none
      });
    });

    it('inherits the lists of the creator', async () => {
      const s = await sharingSession({searchQuery: fileName('Photo')}, {blockDirectoryList: [dq('public/sub')]});
      expect(await accessOf(s, ['public', 'public/sub', 'other'])).to.deep.equal({
        'public': available, 'public/sub': none, 'other': available
      });
    });
  });

  describe('getAvailableParents', () => {
    it('all parents are available for users, except the blocked ones', async () => {
      const s = await userSession({allowDirectoryList: [glob('a/b/c/*')], blockDirectoryList: [dq('a/b')]});
      // parents of a/b/c/d: root, a, a/b, a/b/c
      expect(s.directoryAccess.getAvailableParents(path.normalize('a/b/c/d'))).to.deep.equal([true, true, false, true]);
      expect(s.directoryAccess.getAvailableParents('/')).to.deep.equal([]);
    });

    it('sharing users can only open the shared directories', async () => {
      const s = await sharingSession({directoryQuery: glob('public/*')});
      // parents of public/sub/x: root, public, public/sub
      expect(s.directoryAccess.getAvailableParents(path.normalize('public/sub/x'))).to.deep.equal([false, true, true]);
    });

    it('sharing without directory query can open the parents of directories with photos', async () => {
      const s = await sharingSession({searchQuery: fileName('subPhoto')}, {blockDirectoryList: [dq('public')]});
      // parents of public/sub: root, public
      expect(s.directoryAccess.getAvailableParents(path.normalize('public/sub'))).to.deep.equal([true, false]);
    });

    it('supports deep directories', async () => {
      const s = await userSession({});
      const deep = Array.from({length: 60}, (_, i) => 'd' + i).join('/');
      expect(s.directoryAccess.getAvailableParents(deep)).to.deep.equal(new Array(60).fill(true));
    });
  });

  describe('isListedInSearch', () => {
    it('lists directories with photos below for users, with own photos for search-only sharing', async () => {
      const user = await userSession({});
      const sharing = await sharingSession({searchQuery: fileName('Photo')});
      expect(user.directoryAccess.isListedInSearch({mediaCount: 0, recursiveMediaCount: 1})).to.be.true;
      expect(sharing.directoryAccess.isListedInSearch({mediaCount: 0, recursiveMediaCount: 1})).to.be.false;
      expect(sharing.directoryAccess.isListedInSearch({mediaCount: 1, recursiveMediaCount: 1})).to.be.true;
    });
  });

  // Folders are checked in JS, their photos in SQL: if the two do not agree, a hidden folder still serves its photos.
  // keep it last: it replaces the test gallery
  describe('special characters in directory names', () => {
    const like = (value: string): DirectorySearch => dq(value, TextSearchQueryMatchTypes.like);
    const dirs = [
      'secret*dir', 'secret-other-dir', 'secret', 'what?', 'whats', '50%_off', '50 is off', '[ab]', 'a',
      'Árvíz*tűrő', 'Árvíz-tűrő', 'two  spaces*', 'two  spaces', 'trip', 'trip/day*1', 'trip/day*1/deep', 'trip/day-1', 'trip*', 'other/trip',
      '.', 'trip/sub', 'trip/sub/deep', 'other/trip/sub', 'strip'
    ];
    // '\\' is a separator on Windows, but a normal character of a folder name elsewhere
    const isWindows = path.sep === '\\';
    if (!isWindows) {
      dirs.push('trip\\sub', 'trip\\sub/in', 'trip\\*', 'back\\', 'x\\y');
    }

    before(async () => {
      await sqlHelper.initDB();
      const entries: Record<string, DirectoryBaseDTO> = {'.': TestHelper.getDirectoryEntry(null, '.')};
      for (const d of ['other', ...dirs]) {
        entries[d] ??= TestHelper.getDirectoryEntry(entries[path.posix.dirname(d)], path.posix.basename(d));
        TestHelper.getRandomizedPhotoEntry(entries[d], 'photo').name = 'photo.jpg';
      }
      // subdirectories are only saved with their parents
      for (const d of ['.', 'trip', 'trip/day*1', 'trip/sub', 'other', 'other/trip', ...(isWindows ? [] : ['trip\\sub'])]) {
        await ObjectManagers.getInstance().IndexingManager.saveToDB(entries[d] as ParentDirectoryDTO);
      }
    });

    const withPhoto = async (s: SessionContext): Promise<string[]> => {
      const ret: string[] = [];
      for (const d of dirs) {
        if (await ObjectManagers.getInstance().GalleryManager.authoriseMedia(s, path.join(d, 'photo.jpg'))) {
          ret.push(d);
        }
      }
      return ret;
    };

    const anyTrip = dirs.filter(d => d.includes('trip'));
    const tests: { search: DirectorySearch, matches: string[] }[] = [
      {search: dq('secret*dir'), matches: ['secret*dir']},
      {search: dq('/secret*dir/'), matches: ['secret*dir']},
      {search: like('secret*'), matches: ['secret*dir']},
      {search: glob('secret*dir'), matches: ['secret*dir', 'secret-other-dir']},
      {search: dq('what?'), matches: ['what?']},
      {search: like('hat?'), matches: ['what?']},
      {search: glob('what?'), matches: ['what?', 'whats']},
      {search: dq('50%_off'), matches: ['50%_off']},
      {search: like('%_'), matches: ['50%_off']},
      {search: glob('50%_*'), matches: ['50%_off']},
      {search: dq('[ab]'), matches: ['[ab]']},
      {search: glob('[ab]*'), matches: ['[ab]']},
      {search: dq('Árvíz*tűrő'), matches: ['Árvíz*tűrő']},
      {search: like('víz*'), matches: ['Árvíz*tűrő']},
      {search: dq('two  spaces*'), matches: ['two  spaces*']},
      {search: like('two spaces*'), matches: ['two  spaces*']},
      {search: dq('trip/day*1'), matches: ['trip/day*1']},
      {search: like('trip/day*'), matches: ['trip/day*1', 'trip/day*1/deep']},
      {search: glob('trip/day*1/*'), matches: ['trip/day*1', 'trip/day*1/deep']},
      // '\\' is never an escape character in the lists
      ...(isWindows ? [
        {search: dq('trip\\day*1'), matches: ['trip/day*1']},
        {search: like('trip\\day*'), matches: ['trip/day*1', 'trip/day*1/deep']},
        {search: glob('trip\\*'), matches: ['trip', 'trip/day*1', 'trip/day*1/deep', 'trip/day-1', 'trip/sub', 'trip/sub/deep']},
        {search: glob('trip\\day?1'), matches: ['trip/day*1', 'trip/day-1']},
        {search: glob('trip\\?ay-1'), matches: ['trip/day-1']},
        ...['trip\\sub\\', '.\\trip/\\sub/.'].flatMap(value => [
          {search: dq(value), matches: ['trip/sub']},
          {search: glob(value), matches: ['trip/sub']},
          {search: like(value), matches: ['trip/sub', 'trip/sub/deep', 'other/trip/sub']}
        ]),
        {search: glob('trip//sub\\*'), matches: ['trip/sub', 'trip/sub/deep']},
        ...['trip\\', '\\trip'].map(value => ({search: like(value), matches: anyTrip})),
        {search: dq('\\'), matches: ['.']},
        {search: glob('\\'), matches: ['.']},
        {search: like('\\'), matches: dirs},
        {search: glob('\\*'), matches: dirs}
      ] : [
        {search: dq('trip\\sub'), matches: ['trip\\sub']},
        {search: dq('./trip\\sub/'), matches: ['trip\\sub']},
        {search: dq('trip\\sub/in'), matches: ['trip\\sub/in']},
        {search: glob('trip\\sub'), matches: ['trip\\sub']},
        {search: glob('trip\\sub/*'), matches: ['trip\\sub', 'trip\\sub/in']},
        {search: glob('trip\\s?b'), matches: ['trip\\sub']},
        {search: glob('trip\\*'), matches: ['trip\\sub', 'trip\\sub/in', 'trip\\*']},
        {search: dq('trip\\*'), matches: ['trip\\*']},
        {search: like('p\\s'), matches: ['trip\\sub', 'trip\\sub/in']},
        {search: like('\\'), matches: dirs.filter(d => d.includes('\\'))},
        {search: dq('back\\'), matches: ['back\\']},
        {search: glob('back\\/*'), matches: ['back\\']},
        {search: dq('x\\y'), matches: ['x\\y']},
        {search: dq('x/y'), matches: []},
        {search: dq('\\'), matches: []}
      ]),
      {search: dq('trip*'), matches: ['trip*']},
      // only the slashes inside the value count
      ...['trip/sub', 'trip/sub/', '/trip/sub', './trip/sub', '//trip//sub//', 'trip/./sub'].flatMap(value => [
        {search: dq(value), matches: ['trip/sub']},
        {search: glob(value), matches: ['trip/sub']},
        {search: like(value), matches: ['trip/sub', 'trip/sub/deep', 'other/trip/sub']}
      ]),
      ...['/trip/sub/*', './trip/sub/*/'].map(value => ({search: glob(value), matches: ['trip/sub', 'trip/sub/deep']})),
      ...['trip', 'trip/', '/trip', './trip', './/trip/./'].map(value => ({search: like(value), matches: anyTrip})),
      {search: {type: SearchQueryTypes.directory, value: '/trip/'}, matches: anyTrip},
      {search: {type: SearchQueryTypes.directory, value: '/trip/', matchType: null!}, matches: anyTrip},
      // a like value can start and end inside a folder name
      ...['trip/su', 'ip/sub', 'rip/su', '/rip/su/'].map(value => ({search: like(value), matches: ['trip/sub', 'trip/sub/deep', 'other/trip/sub']})),
      ...['other/tr', 'her/trip', '/other/trip/'].map(value => ({search: like(value), matches: ['other/trip', 'other/trip/sub']})),
      {search: like('ip/sub/de'), matches: ['trip/sub/deep']},
      {search: like('er/trip/s'), matches: ['other/trip/sub']},
      // nothing but slashes is the root: every path contains it
      ...['/', '//', '.', './', '/./'].flatMap(value => [
        {search: dq(value), matches: ['.']},
        {search: glob(value), matches: ['.']},
        {search: like(value), matches: dirs}
      ]),
      ...['*', '/*', './*', '//*/'].map(value => ({search: glob(value), matches: dirs})),
      // no path contains '..'
      ...['..', '../trip', 'trip/..'].flatMap(value => [dq(value), glob(value), like(value)]).map(search => ({search, matches: []}))
    ];

    for (const {search, matches} of tests) {
      for (const negate of [false, true]) {
        it(`${negate ? 'not ' : ''}${TextSearchQueryMatchTypes[search.matchType!] ?? `matchType ${search.matchType}`}: ${search.value}`, async () => {
          const list = [{...search, negate}];
          const matching = dirs.filter(d => matches.includes(d) !== negate);
          const others = dirs.filter(d => matches.includes(d) === negate);

          const blocked = await userSession({blockDirectoryList: list});
          expect(dirs.filter(d => !blocked.directoryAccess.isBlocked(d)), 'not blocked directories').to.deep.equal(others);
          expect(await withPhoto(blocked), 'not blocked photos').to.deep.equal(others);

          const allowed = await userSession({allowDirectoryList: list});
          expect(dirs.filter(d => allowed.directoryAccess.isAllowed(d)), 'allowed directories').to.deep.equal(matching);
          expect(await withPhoto(allowed), 'allowed photos').to.deep.equal(matching);

          const shared = await sharingSession({directoryQuery: list[0]});
          expect(await withPhoto(shared), 'shared photos').to.deep.equal(matching);
        });
      }
    }
  });
});
