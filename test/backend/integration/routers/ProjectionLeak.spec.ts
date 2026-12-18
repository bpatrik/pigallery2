import {Config} from '../../../../src/common/config/private/Config';
import {Server} from '../../../../src/backend/server';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as chai from 'chai';
import {expect} from 'chai';
import {default as chaiHttp, request} from 'chai-http';
import AdmZip from 'adm-zip';
import {DBTestHelper} from '../../DBTestHelper';
import {TestHelper} from '../../../TestHelper';
import {ProjectPath} from '../../../../src/backend/ProjectPath';
import {ObjectManagers} from '../../../../src/backend/model/ObjectManagers';
import {UserDTO, UserRoles} from '../../../../src/common/entities/UserDTO';
import {
  DirectorySearch,
  ORSearchQuery,
  SearchQueryDTO,
  SearchQueryTypes,
  TextSearch,
  TextSearchQueryMatchTypes
} from '../../../../src/common/entities/SearchQueryDTO';
import {AlbumBaseDTO} from '../../../../src/common/entities/album/AlbumBaseDTO';
import {Utils} from '../../../../src/common/Utils';
import {QueryParams} from '../../../../src/common/QueryParams';

process.env['NODE_ENV'] = 'test';
chai.should();
chai.use(chaiHttp);

// to help WebStorm to handle the test cases
declare let describe: any;
declare const it: any;

/**
 * Hidden media never leaks (#1316): the same restricted user against every endpoint that returns media or data about it.
 *
 * The gallery has one visible photo and three kinds of hidden content:
 *  - secret.jpg: hidden by the user's media block list (its keyword); the only photo of the person 'Bambi'
 *  - 'private folder/': hidden by the user's directory block list, with a photo of 'Joe', a video and a gpx track
 * Every check first asks as an admin (no lists) and expects to see the hidden content, so a check can't pass by not
 * finding anything at all. Then it asks as the restricted user and expects to see none of it.
 * The same checks run for the guest of a sharing of 'shared folder/' (created by the admin): for the guest,
 * everything outside the shared folder is hidden, also visible.jpg.
 * The admin asks first, so the checks also cover the projected caches (one cache entry per projection).
 */
const tmpDescribe = describe;
describe = DBTestHelper.describe();

describe('Projection leak', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;

  const assets = path.join(__dirname, '../../assets');
  const HIDDEN_DIR = 'private folder';
  const HIDDEN_KEYWORD = 'USA Road trip';
  const HIDDEN_ALBUM = 'album of Bambi';
  // what should never reach the restricted user
  const HIDDEN_FILES = ['secret.jpg', 'Portrait.jpg', 'video.mp4', 'track.gpx'];
  const HIDDEN = [...HIDDEN_FILES, HIDDEN_DIR, HIDDEN_KEYWORD, 'Bambi', 'Joe'];

  type TestUser = Omit<UserDTO, 'id'>;
  const admin: TestUser = {name: 'test-admin', password: 'test-admin', role: UserRoles.Admin};
  const restricted: TestUser = {
    name: 'restricted',
    password: 'restricted',
    role: UserRoles.User,
    overrideAllowBlockList: true,
    blockQuery: {type: SearchQueryTypes.keyword, value: HIDDEN_KEYWORD, matchType: TextSearchQueryMatchTypes.exact_match} as TextSearch,
    blockDirectoryList: [{type: SearchQueryTypes.directory, value: HIDDEN_DIR, matchType: TextSearchQueryMatchTypes.exact_match} as DirectorySearch]
  };
  const SHARED_DIR = 'shared folder';
  // the guest of a sharing of SHARED_DIR, without its subfolders; logs in with the password of the sharing (name: only the key of its agent)
  const sharingGuest: TestUser = {name: 'sharing guest', password: 'sharing-password', role: UserRoles.LimitedGuest};

  // metafiles of SHARED_DIR: the first one is only for the server, nobody gets it
  const SERVER_SIDE_NAME = '.saved_searches.pg2conf';
  const SERVER_SIDE_FILE: Record<string, string> = {
    [SERVER_SIDE_NAME]: JSON.stringify([{name: 'saved by file', searchQuery: {type: SearchQueryTypes.any_text, value: 'server side text'}}])
  };
  const CLIENT_META_FILES: Record<string, string> = {
    'info.md': '# Hello',
    '.order_descending_name.pg2conf': 'order',
    '.uploader.pg2conf': 'uploader'
  };

  // a query that matches every hidden media
  const hiddenQuery: ORSearchQuery = {
    type: SearchQueryTypes.OR,
    list: [
      {type: SearchQueryTypes.person, value: 'Bambi'} as TextSearch,
      {type: SearchQueryTypes.person, value: 'Joe'} as TextSearch,
      {type: SearchQueryTypes.directory, value: HIDDEN_DIR} as TextSearch,
    ]
  };
  const q = (query: SearchQueryDTO): string => encodeURIComponent(JSON.stringify(query));
  const hiddenDir = encodeURIComponent(HIDDEN_DIR);

  const createGallery = (folder: string): void => {
    fs.mkdirSync(path.join(folder, HIDDEN_DIR), {recursive: true});
    fs.mkdirSync(path.join(folder, SHARED_DIR), {recursive: true});
    fs.copyFileSync(path.join(assets, 'exiftool.jpg'), path.join(folder, 'visible.jpg'));
    fs.copyFileSync(path.join(assets, 'exiftool.jpg'), path.join(folder, SHARED_DIR, 'shared.jpg'));
    fs.copyFileSync(path.join(assets, 'edge_case_exif_data/before_epoch.jpg'), path.join(folder, 'secret.jpg'));
    fs.copyFileSync(path.join(assets, 'orientation/Portrait_1.jpg'), path.join(folder, HIDDEN_DIR, 'Portrait.jpg'));
    fs.copyFileSync(path.join(assets, 'video.mp4'), path.join(folder, HIDDEN_DIR, 'video.mp4'));
    fs.writeFileSync(path.join(folder, HIDDEN_DIR, 'track.gpx'),
      '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="test"><trk><trkseg>' +
      '<trkpt lat="37.7" lon="-122.4"></trkpt><trkpt lat="34.0" lon="-118.2"></trkpt></trkseg></trk></gpx>');
    for (const [name, content] of Object.entries({...SERVER_SIDE_FILE, ...CLIENT_META_FILES})) {
      fs.writeFileSync(path.join(folder, SHARED_DIR, name), content);
    }
  };

  let server: Server;
  const agents: Record<string, ReturnType<typeof request.agent>> = {};

  before(async () => {
    await sqlHelper.initDB();
    // initDB removes the tmp folder, so the gallery is created after it
    const folder = path.join(TestHelper.TMP_DIR, 'projection-gallery');
    createGallery(folder);
    Config.Users.authenticationRequired = true;
    Config.Sharing.enabled = true;
    Config.Media.Video.enabled = true;
    Config.Media.folder = folder;
    Config.Media.tempFolder = path.join(TestHelper.TMP_DIR, 'projection-temp');
    ProjectPath.reset();
    server = new Server(false);
    await server.onStarted.wait();

    const om = ObjectManagers.getInstance();
    await om.IndexingManager.indexDirectory('.', true);
    await om.IndexingManager.indexDirectory(HIDDEN_DIR, true);
    await om.IndexingManager.indexDirectory(SHARED_DIR, true);
    await om.AlbumManager.addSavedSearch(HIDDEN_ALBUM, {type: SearchQueryTypes.person, value: 'Bambi'} as TextSearch);
    for (const user of [admin, restricted]) {
      await om.UserManager.createUser(Utils.clone(user) as UserDTO);
      const agent = request.agent(server.Server);
      const res = await agent.post(Config.Server.apiPath + '/user/login')
        .send({loginCredential: {username: user.name, password: user.password, rememberMe: false}});
      res.should.have.status(200);
      agents[user.name] = agent;
    }

    // the admin shares SHARED_DIR, the guest logs in to the sharing
    const sharing = await agents[admin.name].post(Config.Server.apiPath + '/share/').send({
      createSharing: {
        valid: 60 * 60 * 1000,
        password: sharingGuest.password,
        directoryQuery: {type: SearchQueryTypes.directory, value: SHARED_DIR, matchType: TextSearchQueryMatchTypes.exact_match}
      }
    });
    expect(sharing.body.error, 'creating the sharing').to.equal(null);
    const guestAgent = request.agent(server.Server);
    const guestLogin = await guestAgent.post(Config.Server.apiPath + '/share/login?' + QueryParams.gallery.sharingKey_query + '=' +
      sharing.body.result.sharingKey).send({password: sharingGuest.password});
    expect(guestLogin.body.error, 'guest login').to.equal(null);
    agents[sharingGuest.name] = guestAgent;
  });

  after(async () => {
    Object.values(agents).forEach(a => a.close());
    await sqlHelper.clearDB();
  });

  interface Response {
    status: number;
    headers: Record<string, string>;
    body: Buffer;
  }

  const get = (user: TestUser, url: string): Promise<Response> =>
    agents[user.name].get(Config.Server.apiPath + url)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }) as unknown as Promise<Response>;

  const json = (res: Response): { error: unknown, result: any } => {
    expect(res.headers['content-type'], 'JSON response').to.contain('application/json');
    return JSON.parse(res.body.toString('utf8'));
  };

  /**
   * Returns the hidden names that the JSON result contains.
   * The echoed search query (e.g.: result.searchResult.searchQuery) is left out: it naturally contains what was searched for.
   */
  const hiddenInResult = (res: Response, hidden = HIDDEN): string[] => {
    const text = JSON.stringify(json(res).result ?? null, (key, value) => key === 'searchQuery' ? undefined : value);
    return hidden.filter(h => text.includes(h));
  };

  /**
   * A served file is a leak (the media itself); any error is fine, as long as it is not the file.
   */
  const servedFile = (res: Response): string[] =>
    res.status === 200 && !(res.headers['content-type'] || '').includes('application/json') ? ['the file'] : [];

  /**
   * Every check returns the hidden content it found in the response (empty: nothing leaked).
   */
  const checks: { name: string, leaks: (user: TestUser) => Promise<string[]> }[] = [
    {
      name: 'folder listing (root)',
      leaks: async (u) => hiddenInResult(await get(u, '/gallery/content/'))
    },
    {
      name: 'folder listing (blocked folder)',
      leaks: async (u) => hiddenInResult(await get(u, '/gallery/content/' + hiddenDir), ['Portrait.jpg', 'video.mp4', 'track.gpx', 'Joe'])
    },
    {
      name: 'search',
      leaks: async (u) => hiddenInResult(await get(u, '/search/' + q(hiddenQuery)))
    },
    ...['Bam', 'Jo', 'secr', 'Portr', 'USA R', 'priv'].map(text => ({
      name: 'autocomplete of "' + text + '"',
      leaks: async (u: TestUser) => hiddenInResult(await get(u, '/autocomplete/' + encodeURIComponent(text)))
    })),
    {
      name: 'faces',
      leaks: async (u) => hiddenInResult(await get(u, '/person'), ['Bambi', 'Joe'])
    },
    ...['Bambi', 'Joe'].map(name => ({
      name: 'face thumbnail of ' + name,
      leaks: async (u: TestUser) => servedFile(await get(u, '/person/' + name + '/thumbnail'))
    })),
    {
      name: 'albums (count and cover)',
      leaks: async (u) => {
        const albums = json(await get(u, '/albums')).result as AlbumBaseDTO[] | null;
        // refused (e.g.: a sharing guest has no albums)
        if (!albums) {
          return [];
        }
        const album = albums.find(a => a.name === HIDDEN_ALBUM);
        expect(album, 'the album itself is listed').to.not.be.undefined;
        return [
          ...(album!.cache?.itemCount ? ['item count: ' + album!.cache.itemCount] : []),
          ...(album!.cache?.cover ? ['cover: ' + album!.cache.cover.name] : []),
        ];
      }
    },
    {
      name: 'zip',
      leaks: async (u) => {
        const res = await get(u, '/gallery/zip/' + q(hiddenQuery));
        if (!(res.headers['content-type'] || '').includes('application/zip')) {
          return [];
        }
        return new AdmZip(res.body).getEntries().map(e => e.entryName);
      }
    },
    {
      name: 'random photo',
      leaks: async (u) => servedFile(await get(u, '/gallery/random/' + q(hiddenQuery)))
    },
    ...[
      'secret.jpg', 'secret.jpg/320', 'secret.jpg/icon',
      `${hiddenDir}/Portrait.jpg`, `${hiddenDir}/Portrait.jpg/320`, `${hiddenDir}/Portrait.jpg/icon`,
      `${hiddenDir}/video.mp4`, `${hiddenDir}/video.mp4/bestFit`, `${hiddenDir}/video.mp4/320`, `${hiddenDir}/video.mp4/icon`,
      `${hiddenDir}/track.gpx`, `${hiddenDir}/track.gpx/bestFit`,
    ].map(file => ({
      name: 'file ' + decodeURIComponent(file),
      leaks: async (u: TestUser) => servedFile(await get(u, '/gallery/content/' + file))
    })),
  ];

  for (const check of checks) {
    it(check.name + ': should hide the hidden media from the restricted user', async () => {
      expect(await check.leaks(admin), 'the admin sees the hidden media (the check works)').to.not.be.empty;
      expect(await check.leaks(restricted), 'what the restricted user sees').to.be.empty;
    });

    it(check.name + ': should hide the media outside the sharing from its guest', async () => {
      expect(await check.leaks(admin), 'the admin sees the hidden media (the check works)').to.not.be.empty;
      expect(await check.leaks(sharingGuest), 'what the sharing guest sees').to.be.empty;
    });
  }

  describe('server side only metafile', () => {
    const sharedUrl = '/gallery/content/' + encodeURIComponent(SHARED_DIR);

    for (const user of [admin, restricted, sharingGuest]) {
      for (const suffix of ['', '/bestFit']) {
        it(`should not be served to the ${user.name}${suffix && ' with ' + suffix}`, async () => {
          for (const file of [
            SERVER_SIDE_NAME,
            // the same file on a case-insensitive file system
            '.SAVED_SEARCHES.pg2conf', '.saved_searches.PG2CONF',
            // other spellings of the same path
            '%2Esaved%5Fsearches%2Epg2conf', 'x%2F..%2F' + SERVER_SIDE_NAME, '%2F' + SERVER_SIDE_NAME, '.%5C' + SERVER_SIDE_NAME
          ]) {
            const res = await get(user, sharedUrl + '/' + file + suffix);
            expect(res.body.toString('utf8'), file).to.not.contain('server side text');
            expect(res.status, file).to.equal(404);
          }
        });

        it(`should not block the other metafiles for the ${user.name}${suffix && ' with ' + suffix}`, async () => {
          for (const [file, content] of Object.entries(CLIENT_META_FILES)) {
            const res = await get(user, sharedUrl + '/' + file + suffix);
            expect(res.status, file).to.equal(200);
            expect(res.body.toString('utf8'), file).to.equal(content);
          }
        });
      }

      it('should not be in the listing, search and zip of the ' + user.name, async () => {
        const query = q({type: SearchQueryTypes.directory, value: SHARED_DIR, matchType: TextSearchQueryMatchTypes.exact_match} as TextSearch);
        const names = [SERVER_SIDE_NAME, ...Object.keys(CLIENT_META_FILES)];
        expect(hiddenInResult(await get(user, sharedUrl), names), 'listing').to.deep.equal(Object.keys(CLIENT_META_FILES));
        const search = await get(user, '/search/' + query);
        expect(hiddenInResult(search, ['shared.jpg', SERVER_SIDE_NAME]), 'search').to.deep.equal(['shared.jpg']);
        const zip = await get(user, '/gallery/zip/' + query);
        expect(new AdmZip(zip.body).getEntries().map(e => e.entryName), 'zip').to.deep.equal(['shared.jpg']);
      });
    }
  });

  describe('sharing guest', () => {
    // so the checks above can't pass because the guest's session does not work
    it('should get the shared folder and its photo', async () => {
      const listing = await get(sharingGuest, '/gallery/content/' + encodeURIComponent(SHARED_DIR));
      expect(json(listing).error).to.equal(null);
      expect(hiddenInResult(listing, ['shared.jpg']), 'the photo of the shared folder').to.deep.equal(['shared.jpg']);
      const photo = await get(sharingGuest, '/gallery/content/' + encodeURIComponent(SHARED_DIR) + '/shared.jpg');
      expect(photo.status).to.equal(200);
      expect(photo.headers['content-type']).to.equal('image/jpeg');
    });

    // visible.jpg is visible to everybody else: the checks above don't cover it
    it('should not get the photo of the root folder, which is outside the sharing', async () => {
      for (const file of ['visible.jpg', 'visible.jpg/320', 'visible.jpg/icon']) {
        expect(servedFile(await get(sharingGuest, '/gallery/content/' + file)), file).to.be.empty;
      }
      const visibleQuery = {type: SearchQueryTypes.file_name, value: 'visible.jpg', matchType: TextSearchQueryMatchTypes.exact_match} as TextSearch;
      expect(hiddenInResult(await get(admin, '/search/' + q(visibleQuery)), ['visible.jpg']), 'the admin finds it').to.not.be.empty;
      expect(hiddenInResult(await get(sharingGuest, '/search/' + q(visibleQuery)), ['visible.jpg']), 'search').to.be.empty;
      expect(servedFile(await get(sharingGuest, '/gallery/random/' + q(visibleQuery))), 'random photo').to.be.empty;
      const zip = await get(sharingGuest, '/gallery/zip/' + q(visibleQuery));
      expect((zip.headers['content-type'] || '').includes('application/zip') ? new AdmZip(zip.body).getEntries().map(e => e.entryName) : [],
        'zip').to.be.empty;
    });
  });
});
