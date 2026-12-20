import {Config} from '../../../../src/common/config/private/Config';
import {Server} from '../../../../src/backend/server';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as chai from 'chai';
import {expect} from 'chai';
import {default as chaiHttp, request} from 'chai-http';
import {DBTestHelper} from '../../DBTestHelper';
import {TestHelper} from '../../../TestHelper';
import {ProjectPath} from '../../../../src/backend/ProjectPath';
import {ObjectManagers} from '../../../../src/backend/model/ObjectManagers';
import {UserDTO, UserRoles} from '../../../../src/common/entities/UserDTO';
import {
  DirectorySearch,
  MediaPathsSearch,
  SearchListQuery,
  SearchQueryDTO,
  SearchQueryTypes,
  TextSearch,
  TextSearchQueryMatchTypes
} from '../../../../src/common/entities/SearchQueryDTO';
import {Utils} from '../../../../src/common/Utils';
import {Logger} from '../../../../src/backend/Logger';
import {ContentWrapperUtils} from '../../../../src/common/entities/ContentWrapper';
import {QueryParams} from '../../../../src/common/QueryParams';
import {IExtensionObject} from '../../../../src/backend/model/extension/IExtension';
import {ExtensionError} from '../../../../src/common/entities/extension/ExtensionError';
import {ErrorCodes} from '../../../../src/common/entities/Error';
import {SQLConnection} from '../../../../src/backend/model/database/SQLConnection';
import {MediaEntity} from '../../../../src/backend/model/database/enitites/MediaEntity';
import {SavedSearchEntity} from '../../../../src/backend/model/database/enitites/album/SavedSearchEntity';
import {PersonJunctionTable} from '../../../../src/backend/model/database/enitites/person/PersonJunctionTable';
import {UIActionDTO, UIExtensionDTO, UIFormDTO, UIPageDTO, UISectionDTO} from '../../../../src/common/entities/extension/IClientUIConfig';
import {ClientElementRef, UIAction, UIGalleryAction, UIMediaAction, UIPage, UISection} from '../../../../src/backend/model/extension/IExtension';
import {ExtensionListItem} from '../../../../src/common/entities/extension/ExtensionListItem';
import AdmZip from 'adm-zip';
import {ConfigClassBuilder} from 'typeconfig/node';
import {ServerExtensionsEntryConfig} from '../../../../src/common/config/private/subconfigs/ServerExtensionsConfig';

process.env['NODE_ENV'] = 'test';
chai.should();
chai.use(chaiHttp);

// to help WebStorm to handle the test cases
declare let describe: any;
declare const it: any;
declare const beforeEach: any;

/**
 * The REST routes of extensions check the media access like the gallery's own routes do (#1318):
 * a user with block lists and the guest of a sharing only reach the media they may see.
 * Gallery: visible.jpg and an accented file in the root, secret.jpg (hidden by the restricted user's keyword block list),
 * 'private folder/' (hidden by the restricted user's directory block list) and 'shared folder/' (the guest's sharing).
 */
const tmpDescribe = describe;
describe = DBTestHelper.describe();

describe('Extension routes', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;

  const assets = path.join(__dirname, '../../assets');
  const HIDDEN_DIR = 'private folder';
  const SHARED_DIR = 'shared folder';
  const HIDDEN_KEYWORD = 'USA Road trip';
  const ACCENTED = 'Árvíztűrő tükörfúrógép.jpg';
  // secret.jpg is the only photo of Bambi, private folder/Portrait.jpg of Joe
  const HIDDEN_ALBUM = 'album of Bambi';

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
  const sharingGuest: TestUser = {name: 'sharing guest', password: 'sharing-password', role: UserRoles.LimitedGuest};

  let server: Server;
  let ext: IExtensionObject<void>;
  const agents: Record<string, ReturnType<typeof request.agent>> = {};
  // what the media callbacks were called with
  const calls: string[] = [];
  // what the action handlers were called with
  const actionCalls: string[] = [];
  // the folders that were invalidated
  const invalidated: string[] = [];
  const extErrors: string[] = [];
  const extWarnings: string[] = [];

  const createGallery = (folder: string): void => {
    fs.mkdirSync(path.join(folder, HIDDEN_DIR), {recursive: true});
    fs.mkdirSync(path.join(folder, SHARED_DIR), {recursive: true});
    for (const name of ['visible.jpg', ACCENTED, 'to-delete.jpg']) {
      fs.copyFileSync(path.join(assets, 'exiftool.jpg'), path.join(folder, name));
    }
    fs.copyFileSync(path.join(assets, 'exiftool.jpg'), path.join(folder, SHARED_DIR, 'shared.jpg'));
    fs.copyFileSync(path.join(assets, 'edge_case_exif_data/before_epoch.jpg'), path.join(folder, 'secret.jpg'));
    fs.copyFileSync(path.join(assets, 'orientation/Portrait_1.jpg'), path.join(folder, HIDDEN_DIR, 'Portrait.jpg'));
  };

  const icon = {viewBox: '0 0 10 10', items: '<path d="M0 0h10v10z"/>'};
  const action = (id: string, extra: Partial<UIMediaAction> = {}): UIMediaAction => ({
    id, label: id, svgIcon: icon, target: 'media', placements: {mediaTile: {}}, ...extra
  });
  const registerActions = (): void => {
    // a '</script>' in a label must not end the script tag of index.html
    ext.ui.addAction(action('tag', {
      label: 'Tag </script><b>',
      action: {
        form: {customFields: [{id: 'note', label: 'Note', type: 'string'}]},
        handler: ({media, data, session}) => {
          actionCalls.push(session.user.name + ': ' + media.name + ' ' + JSON.stringify(data));
        }
      },
      // anything else on the object stays on the server
      secret: 'not for the browser'
    } as Partial<UIMediaAction>));
    ext.ui.addAction(action('for-guests', {
      when: {minRole: UserRoles.LimitedGuest},
      action: {invalidateDirectory: false, handler: ({media, session}) => actionCalls.push(session.user.name + ': ' + media.name)}
    }));
    ext.ui.addAction(action('for-admins', {
      // a later version's placement is dropped, the others stay
      placements: {mediaTile: {show: 'always'}, lightbox: {smallScreen: 'topBar', bigScreen: 'menu'}, folder: {}, infoPanel: {after: 'camera'}} as UIMediaAction['placements'],
      when: {minRole: UserRoles.Admin},
      action: {handler: ({media}) => actionCalls.push(media.name)}
    }));
    ext.ui.addAction(action('fail-on-accented', {
      action: {
        handler: ({media}) => {
          actionCalls.push(media.name);
          if (media.name === ACCENTED) {
            throw new ExtensionError(422, 'Not this one');
          }
        }
      }
    }));
    ext.ui.addAction(action('indicator', {when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}));
  };

  const registerRoutes = (): void => {
    ext.RESTApi.post.mediaJsonResponse(['/media/*mediaPath'], UserRoles.LimitedGuest, false, ({media, session}) => {
      calls.push(session.user.name + ': ' + media.name);
    });
    ext.RESTApi.get.mediaJsonResponse(['/info/*mediaPath'], UserRoles.LimitedGuest, false, ({media, params, query, body}) => {
      calls.push(media.name);
      return {name: media.name, directory: media.directory.name, params, query, body};
    });
    ext.RESTApi.get.mediaJsonResponse(['/thumb/:size/*mediaPath', '/hls/*mediaPath/:file', '/opt/*mediaPath{/:file}'],
      UserRoles.LimitedGuest, false, ({media, params}) => {
        calls.push(media.name + ' ' + JSON.stringify(params));
        return params;
      });
    ext.RESTApi.post.mediaJsonResponse(['/media-error/*mediaPath'], UserRoles.LimitedGuest, false, () => {
      throw new ExtensionError(422, 'Not rated yet');
    });
    ext.RESTApi.post.mediaJsonResponse(['/media-crash/*mediaPath'], UserRoles.LimitedGuest, false, () => {
      throw new Error('boom internals');
    });
    ext.RESTApi.post.mediaJsonResponse(['/tag/*mediaPath'], UserRoles.User, false, async ({media, body, repository}) => {
      const fields = (body as { data: { customFields: { caption: string, person: string } } }).data.customFields;
      media.metadata.caption = fields.caption;
      media.metadata.faces = [{name: fields.person, box: {left: 1, top: 1, width: 1, height: 1}}];
      await repository.save(media);
    });
    ext.RESTApi.get.mediaRawResponse(['/raw/*mediaPath'], UserRoles.LimitedGuest, ({media, fullPath, res}) => {
      calls.push(media.name);
      res.sendFile(fullPath);
    });
    ext.RESTApi.get.mediaRawResponse(['/raw-cached/*mediaPath'], UserRoles.LimitedGuest, ({fullPath, res}) => {
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.sendFile(fullPath);
    });
    // e.g. HLS: a playlist or segment generated for the media
    ext.RESTApi.get.mediaRawResponse(['/hls-raw/*mediaPath/:file'], UserRoles.LimitedGuest, async ({media, params, query, res}) => {
      calls.push(media.name + ' ' + params['file']);
      res.type('text/plain').send(media.name + ' ' + params['file'] + ' ' + JSON.stringify(query));
    });
    ext.RESTApi.get.mediaRawResponse(['/raw-error/*mediaPath'], UserRoles.LimitedGuest, async () => {
      throw new ExtensionError(422, 'Not converted yet');
    });
    ext.RESTApi.get.mediaRawResponse(['/raw-crash/*mediaPath'], UserRoles.LimitedGuest, () => {
      throw new Error('boom internals');
    });
    ext.RESTApi.get.mediaRawResponse(['/raw-crash-late/*mediaPath'], UserRoles.LimitedGuest, async ({res}) => {
      res.type('text/plain').write('partial');
      throw new Error('boom while streaming');
    });
    ext.RESTApi.get.jsonResponse(['/session'], UserRoles.LimitedGuest, ({session, user, query}) =>
      ({name: session.user.name, role: session.user.role, projectionKey: session.projectionKey, userName: user.name, query}));
    ext.RESTApi.post.jsonResponse(['/list'], UserRoles.LimitedGuest, async ({session, body}) =>
      (await ext.gallery.getMediaList(session, (body as { paths: string[] }).paths)).map(m => m.name));
    ext.RESTApi.get.jsonResponse(['/find'], UserRoles.LimitedGuest, async ({session}) =>
      (await ext.gallery.getMediaRepository(session).find()).map(m => m.name).sort());
    ext.RESTApi.post.jsonResponse(['/directory'], UserRoles.LimitedGuest, async ({session, body}) => {
      const dir = await ext.gallery.getDirectory(session, (body as { path: string }).path);
      return {media: dir.media.map(m => m.name), directories: (dir.directories ?? []).map(d => d.name)};
    });
    ext.RESTApi.get.jsonResponse(['/persons'], UserRoles.LimitedGuest, async ({session}) =>
      (await ext.gallery.getPersons(session)).map(p => ({name: p.name, count: p.cache?.count})));
    ext.RESTApi.get.jsonResponse(['/albums'], UserRoles.LimitedGuest, async ({session}) =>
      (await ext.gallery.getAlbums(session)).map(a => ({name: a.name, count: a.cache?.itemCount ?? 0, cover: a.cache?.cover?.name ?? null})));
    ext.RESTApi.post.jsonResponse(['/delete'], UserRoles.User, async ({session, body}) => {
      await ext.gallery.getMediaRepository(session).delete({id: (body as { id: number }).id} as MediaEntity);
      return 'deleted';
    });
    registerActions();
  };

  before(async () => {
    await sqlHelper.initDB();
    // initDB removes the tmp folder, so the gallery is created after it
    const folder = path.join(TestHelper.TMP_DIR, 'extension-routes-gallery');
    createGallery(folder);
    Config.Users.authenticationRequired = true;
    Config.Sharing.enabled = true;
    Config.Media.folder = folder;
    Config.Media.tempFolder = path.join(TestHelper.TMP_DIR, 'extension-routes-temp');
    // no extension is installed: the test registers its routes on an extension object of its own
    Config.Extensions.enabled = true;
    Config.Extensions.folder = path.join(TestHelper.TMP_DIR, 'extension-routes-extensions');
    fs.mkdirSync(Config.Extensions.folder, {recursive: true});
    ProjectPath.reset();
    // initDB already started the managers with the extensions off; the server starts them again
    await ObjectManagers.reset();
    server = new Server(false);
    await server.onStarted.wait();

    const om = ObjectManagers.getInstance();
    await om.IndexingManager.indexDirectory('.', true);
    await om.IndexingManager.indexDirectory(HIDDEN_DIR, true);
    await om.IndexingManager.indexDirectory(SHARED_DIR, true);
    await om.AlbumManager.addSavedSearch(HIDDEN_ALBUM, {type: SearchQueryTypes.person, value: 'Bambi'} as TextSearch);
    ext = (om.ExtensionManager as unknown as {
      createExtensionObject: (id: string, name: string, module: object) => IExtensionObject<void>
    }).createExtensionObject('route-test', 'route-test', {});
    ext.Logger.error = (...args: unknown[]) => {
      extErrors.push(args.map(a => a instanceof Error ? a.message : String(a)).join(' '));
    };
    ext.Logger.warn = (...args: unknown[]) => {
      extWarnings.push(args.map(a => String(a)).join(' '));
    };
    registerRoutes();
    // counts the invalidated folders
    const onDataChange = om.onDataChange.bind(om);
    om.onDataChange = async (dir = null) => {
      invalidated.push(dir ? Utils.concatUrls(dir.path, dir.name) : '');
      await onDataChange(dir);
    };

    for (const user of [admin, restricted]) {
      await om.UserManager.createUser(Utils.clone(user) as UserDTO);
      const agent = request.agent(server.Server);
      const res = await agent.post(Config.Server.apiPath + '/user/login')
        .send({loginCredential: {username: user.name, password: user.password, rememberMe: false}});
      res.should.have.status(200);
      agents[user.name] = agent;
    }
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

  beforeEach(() => {
    calls.length = 0;
    actionCalls.length = 0;
    invalidated.length = 0;
    extErrors.length = 0;
  });

  const url = (p: string): string => Config.Server.apiPath + '/extension/route-test' + p;
  const post = (user: TestUser, p: string, body: unknown) => agents[user.name].post(url(p)).send(body as object);
  // a media path in the url, as the app's own media urls encode it
  const mediaUrl = (media: string): string => media.split('/').map(encodeURIComponent).join('/');
  const postMedia = (user: TestUser, media: string) => post(user, '/media/' + mediaUrl(media), {data: {}});
  // without encoding, e.g. a raw '..'
  const getRaw = (user: TestUser, p: string) => agents[user.name].get(url(p));
  const mediaId = async (name: string): Promise<number> =>
    (await (await SQLConnection.getConnection()).getRepository(MediaEntity).findOneByOrFail({name})).id;

  describe('media route', () => {

    it('should call back with the media that the user may see', async () => {
      for (const media of ['visible.jpg', ACCENTED, 'secret.jpg', HIDDEN_DIR + '/Portrait.jpg', SHARED_DIR + '/shared.jpg']) {
        const res = await postMedia(admin, media);
        expect(res.status, media).to.equal(200);
        expect(res.body.result, media).to.equal('ok');
      }
      expect(calls).to.deep.equal(['test-admin: visible.jpg', 'test-admin: ' + ACCENTED, 'test-admin: secret.jpg',
        'test-admin: Portrait.jpg', 'test-admin: shared.jpg']);
    });

    it('should not reach the media hidden by the block lists', async () => {
      expect((await postMedia(restricted, 'visible.jpg')).status).to.equal(200);
      expect((await postMedia(restricted, 'secret.jpg')).status).to.equal(404);
      expect((await postMedia(restricted, HIDDEN_DIR + '/Portrait.jpg')).status).to.equal(404);
      expect(calls).to.deep.equal(['restricted: visible.jpg']);
    });

    it('should not reach the media outside the sharing', async () => {
      expect((await postMedia(sharingGuest, SHARED_DIR + '/shared.jpg')).status).to.equal(200);
      expect((await postMedia(sharingGuest, 'visible.jpg')).status).to.equal(404);
      expect((await postMedia(sharingGuest, HIDDEN_DIR + '/Portrait.jpg')).status).to.equal(404);
      expect(calls).to.have.lengthOf(1);
    });

    it('should not reach anything outside the media folder', async () => {
      for (const media of ['../visible.jpg', SHARED_DIR + '/../../visible.jpg', '../../package.json']) {
        expect((await postMedia(admin, media)).status, media).to.equal(404);
      }
      for (const p of ['/info/../visible.jpg', '/info/..%2Fvisible.jpg', '/info/' + encodeURIComponent(SHARED_DIR) + '/..%2F..%2Fvisible.jpg',
        '/info/%2E%2E/%2E%2E/package.json', '/info/..%5Cvisible.jpg']) {
        expect((await getRaw(admin, p)).status, p).to.equal(404);
      }
      expect(calls).to.deep.equal([]);
    });

    it('should answer 404 for a missing media, without calling back', async () => {
      expect((await postMedia(admin, 'missing.jpg')).status).to.equal(404);
      expect((await postMedia(admin, HIDDEN_DIR)).status).to.equal(404);
      expect((await post(admin, '/media', {media: 'visible.jpg'})).status).to.equal(404);
      expect((await post(admin, '/media/', {media: 'visible.jpg'})).status).to.equal(404);
      expect(calls).to.deep.equal([]);
    });

    it('should work on GET, with the media path, params, query and body', async () => {
      const res = await getRaw(admin, '/info/' + mediaUrl(SHARED_DIR + '/shared.jpg') + '?sort=%C3%A9');
      expect(res.status).to.equal(200);
      expect(res.body.result).to.deep.equal({name: 'shared.jpg', directory: SHARED_DIR, params: {}, query: {sort: 'é'}, body: {}});
      expect(calls).to.deep.equal(['shared.jpg']);
    });

    it('should find non-ASCII and encoded media paths, like the app\'s own media urls', async () => {
      expect((await getRaw(admin, '/info/' + mediaUrl(ACCENTED))).body.result.name).to.equal(ACCENTED);
      // %2F joins like a '/'
      expect((await getRaw(admin, '/info/' + encodeURIComponent(SHARED_DIR + '/shared.jpg'))).body.result.name).to.equal('shared.jpg');
      expect(calls).to.deep.equal([ACCENTED, 'shared.jpg']);
    });

    it('should pass the params around the media path', async () => {
      expect((await getRaw(admin, '/thumb/300/' + mediaUrl(ACCENTED))).body.result).to.deep.equal({size: '300'});
      expect((await getRaw(admin, '/hls/' + mediaUrl(SHARED_DIR + '/shared.jpg') + '/index.m3u8')).body.result).to.deep.equal({file: 'index.m3u8'});
      expect((await getRaw(admin, '/hls/visible.jpg/%C3%A1rv%C3%ADz%20seg%201.ts')).body.result).to.deep.equal({file: 'árvíz seg 1.ts'});
      expect((await getRaw(admin, '/opt/visible.jpg')).body.result).to.deep.equal({});
      expect(calls).to.have.lengthOf(4);
    });

    it('should answer 404 for a param that is not a single path segment', async () => {
      for (const file of ['..', '.', '%2E%2E', '..%2Fsecret.jpg', '..%2F..%2Fpackage.json', 'a%2Fb', 'a%5Cb', '%5C', '%00', 'x%00.ts']) {
        expect((await getRaw(admin, '/hls/visible.jpg/' + file)).status, file).to.equal(404);
      }
      expect((await getRaw(admin, '/thumb/..%2F..%2F/visible.jpg')).status).to.equal(404);
      expect(calls).to.deep.equal([]);
    });

    it('should not call back with a media hidden through a param', async () => {
      // the param can't move the media path: it's a single segment
      expect((await getRaw(restricted, '/hls/' + mediaUrl(HIDDEN_DIR + '/Portrait.jpg') + '/index.m3u8')).status).to.equal(404);
      expect((await getRaw(restricted, '/hls/secret.jpg/index.m3u8')).status).to.equal(404);
      expect((await getRaw(sharingGuest, '/hls/visible.jpg/index.m3u8')).status).to.equal(404);
      expect(calls).to.deep.equal([]);
    });

    it('should need a login and the minRole', async () => {
      const anonymous = request.agent(server.Server);
      expect((await anonymous.get(url('/info/visible.jpg'))).status).to.equal(401);
      expect((await post(sharingGuest, '/tag/' + mediaUrl(SHARED_DIR + '/shared.jpg'), {data: {customFields: {caption: 'x', person: 'y'}}}))
        .status).to.equal(403);
      expect(calls).to.deep.equal([]);
    });

    it('should log and skip a media route with the media path in the body (before 4.0)', async () => {
      // a compiled extension of the old API: the types don't stop it
      const oldPaths: string[] = ['/old-rate'];
      ext.RESTApi.post.mediaJsonResponse(oldPaths, UserRoles.User, false, ({media}) => calls.push(media.name));
      expect(extErrors).to.have.lengthOf(1);
      expect(extErrors[0]).to.contain('/extension/route-test/old-rate').and.to.contain('body.media');
      expect((await post(admin, '/old-rate', {media: 'visible.jpg', data: {}})).status).to.equal(404);
      expect(calls).to.deep.equal([]);
    });

    it('should send the status and message of an ExtensionError', async () => {
      const res = await post(admin, '/media-error/visible.jpg', {data: {}});
      expect(res.status).to.equal(422);
      expect(res.body.error.message).to.equal('Not rated yet');
      expect(res.body.error.code).to.equal(ErrorCodes.GENERAL_ERROR);
      expect(extErrors).to.deep.equal([]);
    });

    it('should log other errors with the extension and answer with a generic 500', async () => {
      const res = await post(admin, '/media-crash/visible.jpg', {data: {}});
      expect(res.status).to.equal(500);
      expect(JSON.stringify(res.body)).to.not.contain('boom internals');
      expect(extErrors).to.have.lengthOf(1);
      expect(extErrors[0]).to.contain('/extension/route-test/media-crash').and.to.contain('boom internals');
    });
  });

  describe('raw media route', () => {
    const file = (name: string): Buffer => fs.readFileSync(path.join(ProjectPath.ImageFolder, name));
    const getBinary = (user: TestUser, p: string, headers: Record<string, string> = {}) => {
      const r = agents[user.name].get(url(p)).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      Object.entries(headers).forEach(([k, v]) => r.set(k, v));
      return r;
    };

    it('should stream the media file, revalidated with its ETag', async () => {
      const res = await getBinary(admin, '/raw/' + mediaUrl(SHARED_DIR + '/shared.jpg'));
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.equal('image/jpeg');
      expect(res.headers['cache-control']).to.equal('private, no-cache');
      expect((res.body as Buffer).equals(file(SHARED_DIR + '/shared.jpg'))).to.be.true;
      expect(calls).to.deep.equal(['shared.jpg']);

      const again = await getBinary(admin, '/raw/' + mediaUrl(SHARED_DIR + '/shared.jpg'), {'If-None-Match': res.headers['etag']});
      expect(again.status).to.equal(304);
      const since = await getBinary(admin, '/raw/' + mediaUrl(SHARED_DIR + '/shared.jpg'), {'If-Modified-Since': res.headers['last-modified']});
      expect(since.status).to.equal(304);
    });

    it('should answer a range request', async () => {
      const res = await getBinary(admin, '/raw/' + mediaUrl(ACCENTED), {Range: 'bytes=0-9'});
      expect(res.status).to.equal(206);
      expect(res.headers['content-range']).to.match(/^bytes 0-9\//);
      expect((res.body as Buffer).equals(file(ACCENTED).subarray(0, 10))).to.be.true;
    });

    it('should keep the Cache-Control that the callback sets', async () => {
      const res = await getBinary(admin, '/raw-cached/visible.jpg');
      expect(res.status).to.equal(200);
      expect(res.headers['cache-control']).to.equal('private, max-age=60');
    });

    it('should send what the callback generates, with the params and query', async () => {
      const res = await getRaw(admin, '/hls-raw/' + mediaUrl(SHARED_DIR + '/shared.jpg') + '/seg%201.ts?q=%C3%A9');
      expect(res.status).to.equal(200);
      expect(res.text).to.equal('shared.jpg seg 1.ts {"q":"é"}');
      expect((await getRaw(admin, '/hls-raw/visible.jpg/..%2Fsecret.jpg')).status).to.equal(404);
      expect(calls).to.deep.equal(['shared.jpg seg 1.ts']);
    });

    it('should only reach the media the user may see, and nothing outside the media folder', async () => {
      expect((await getRaw(restricted, '/raw/secret.jpg')).status).to.equal(404);
      expect((await getRaw(restricted, '/raw/' + mediaUrl(HIDDEN_DIR + '/Portrait.jpg'))).status).to.equal(404);
      expect((await getRaw(sharingGuest, '/raw/visible.jpg')).status).to.equal(404);
      expect((await getRaw(sharingGuest, '/raw/' + mediaUrl(SHARED_DIR + '/shared.jpg'))).status).to.equal(200);
      for (const p of ['/raw/..%2F..%2Fpackage.json', '/raw/' + encodeURIComponent('../extension-routes-temp/x.jpg'),
        '/raw/' + mediaUrl(SHARED_DIR), '/raw/missing.jpg']) {
        expect((await getRaw(admin, p)).status, p).to.equal(404);
      }
      expect((await request.agent(server.Server).get(url('/raw/visible.jpg'))).status).to.equal(401);
      expect(calls).to.deep.equal(['shared.jpg']);
    });

    it('should send the status and message of an ExtensionError, not cached', async () => {
      const res = await getRaw(admin, '/raw-error/visible.jpg');
      expect(res.status).to.equal(422);
      expect(res.body.error.message).to.equal('Not converted yet');
      expect(res.headers['cache-control']).to.not.equal('private, no-cache');
      expect(extErrors).to.deep.equal([]);
    });

    it('should log other errors and answer with a generic 500, or cut the connection once sending started', async () => {
      const res = await getRaw(admin, '/raw-crash/visible.jpg');
      expect(res.status).to.equal(500);
      expect(JSON.stringify(res.body)).to.not.contain('boom internals');
      expect(extErrors).to.have.lengthOf(1);
      expect(extErrors[0]).to.contain('/extension/route-test/raw-crash').and.to.contain('boom internals');

      let error: Error | null = null;
      try {
        await getRaw(admin, '/raw-crash-late/visible.jpg');
      } catch (e) {
        error = e as Error;
      }
      expect(error, 'a partial response must not look complete').to.not.equal(null);
      expect(extErrors).to.have.lengthOf(2);
      expect(extErrors[1]).to.contain('/extension/route-test/raw-crash-late').and.to.contain('boom while streaming');
    });
  });

  describe('UI actions', () => {
    const runAction = (user: TestUser, id: string, items: unknown, data: unknown = {}) =>
      post(user, '/ui/action/' + id, {items, data});
    const uiConfig = async (agent: ReturnType<typeof request.agent>): Promise<UIExtensionDTO[]> =>
      (await agent.get(Config.Server.apiPath + '/extensions/ui-config')).body.result;
    const actionIds = (configs: UIExtensionDTO[]): string[] =>
      configs.find(c => c.extensionId === 'route-test')?.actions.map(a => a.id) ?? [];
    // the UIExtensionConfigs that index.html injects
    const injected = async (agent: ReturnType<typeof request.agent>, page = '/'): Promise<{ raw: string, configs: UIExtensionDTO[] }> => {
      const text = (await agent.get(page)).text;
      const raw = text.substring(text.indexOf('UIExtensionConfigs:') + 'UIExtensionConfigs:'.length, text.indexOf(', buildInfo'));
      return {raw, configs: JSON.parse(raw)};
    };

    it('should run the handler once per item, in order, with the form data', async () => {
      const res = await runAction(admin, 'tag', ['visible.jpg', ACCENTED, SHARED_DIR + '/shared.jpg'], {customFields: {note: 'árvíztűrő'}});
      expect(res.status).to.equal(200);
      expect(res.body.result).to.equal('ok');
      const data = JSON.stringify({customFields: {note: 'árvíztűrő'}});
      expect(actionCalls).to.deep.equal(['test-admin: visible.jpg ' + data, 'test-admin: ' + ACCENTED + ' ' + data,
        'test-admin: shared.jpg ' + data]);
    });

    it('should invalidate every folder of the items once', async () => {
      await runAction(admin, 'tag', ['visible.jpg', ACCENTED, SHARED_DIR + '/shared.jpg', 'secret.jpg']);
      expect(invalidated).to.have.lengthOf(2);
      expect(new Set(invalidated).size).to.equal(2);
    });

    it('should not invalidate with invalidateDirectory: false', async () => {
      expect((await runAction(admin, 'for-guests', ['visible.jpg', ACCENTED])).status).to.equal(200);
      expect(actionCalls).to.have.lengthOf(2);
      expect(invalidated).to.deep.equal([]);
    });

    it('should stop at the first error, send its message and still invalidate', async () => {
      const res = await runAction(admin, 'fail-on-accented', ['visible.jpg', ACCENTED, 'secret.jpg']);
      expect(res.status).to.equal(422);
      expect(res.body.error.message).to.equal('Not this one');
      expect(actionCalls).to.deep.equal(['visible.jpg', ACCENTED]);
      expect(invalidated).to.have.lengthOf(1);
    });

    it('should only run on media the user may see, as a whole', async () => {
      expect((await runAction(restricted, 'tag', ['visible.jpg', 'secret.jpg'])).status).to.equal(404);
      expect((await runAction(restricted, 'tag', [HIDDEN_DIR + '/Portrait.jpg'])).status).to.equal(404);
      expect((await runAction(sharingGuest, 'for-guests', ['visible.jpg'])).status).to.equal(404);
      expect((await runAction(admin, 'tag', ['../visible.jpg'])).status).to.equal(404);
      expect(actionCalls).to.deep.equal([]);
      expect((await runAction(sharingGuest, 'for-guests', [SHARED_DIR + '/shared.jpg'])).status).to.equal(200);
      expect(actionCalls).to.deep.equal(['Guest: shared.jpg']);
    });

    it('should answer 400 without a list of media paths', async () => {
      for (const items of [undefined, [], 'visible.jpg', [1], ['visible.jpg', null]]) {
        expect((await runAction(admin, 'tag', items)).status, JSON.stringify(items)).to.equal(400);
      }
      expect(actionCalls).to.deep.equal([]);
    });

    it('should need User by default and when.minRole otherwise', async () => {
      expect((await runAction(restricted, 'tag', ['visible.jpg'])).status).to.equal(200);
      expect((await runAction(sharingGuest, 'tag', [SHARED_DIR + '/shared.jpg'])).status).to.equal(403);
      expect((await runAction(restricted, 'for-admins', ['visible.jpg'])).status).to.equal(403);
      expect((await runAction(admin, 'for-admins', ['visible.jpg'])).status).to.equal(200);
      expect(actionCalls).to.deep.equal(['restricted: visible.jpg {}', 'visible.jpg']);
    });

    it('should not generate a route for an indicator', async () => {
      expect((await runAction(admin, 'indicator', ['visible.jpg'])).status).to.equal(404);
    });

    it('should send each user only the actions of their role', async () => {
      expect(actionIds(await uiConfig(agents[admin.name]))).to.deep.equal(['tag', 'for-guests', 'for-admins', 'fail-on-accented', 'indicator']);
      expect(actionIds(await uiConfig(agents[restricted.name]))).to.deep.equal(['tag', 'for-guests', 'fail-on-accented', 'indicator']);
      expect(actionIds(await uiConfig(agents[sharingGuest.name]))).to.deep.equal(['for-guests', 'indicator']);
      // no close(): it would close the server of every agent
      const anonymous = request.agent(server.Server);
      expect(await uiConfig(anonymous)).to.deep.equal([]);
    });

    it('should send only the fields the browser needs', async () => {
      const tag = (await uiConfig(agents[admin.name])).find(c => c.extensionId === 'route-test')!.actions[0];
      expect(tag).to.deep.equal({
        id: 'tag', label: 'Tag </script><b>', svgIcon: icon, target: 'media', placements: {mediaTile: {}},
        when: {minRole: UserRoles.User},
        action: {after: 'none', form: {customFields: [{id: 'note', label: 'Note', type: 'string'}]}}
      } as UIActionDTO);
    });

    it('should send the lightbox and info panel placements, and drop the unknown ones with a warning', async () => {
      const forAdmins = (await uiConfig(agents[admin.name])).find(c => c.extensionId === 'route-test')!.actions.find(a => a.id === 'for-admins')!;
      expect(forAdmins.placements).to.deep.equal({mediaTile: {show: 'always'}, lightbox: {smallScreen: 'topBar', bigScreen: 'menu'}, infoPanel: {after: 'camera'}});
      expect(extWarnings.filter(w => w.includes('for-admins'))).to.deep.equal(
        ['Action for-admins: skipping the placements this version doesn\'t know: folder']);
      // one route for every placement
      expect((await runAction(admin, 'for-admins', ['visible.jpg'])).status).to.equal(200);
    });

    it('should inject the actions of the role into index.html, with every < escaped', async () => {
      const forAdmin = await injected(agents[admin.name]);
      expect(actionIds(forAdmin.configs)).to.include('for-admins');
      expect(forAdmin.raw).to.not.contain('<');
      expect(forAdmin.configs[0].actions[0].label).to.equal('Tag </script><b>');
      expect(actionIds((await injected(agents[sharingGuest.name])).configs)).to.deep.equal(['for-guests', 'indicator']);
      const anonymous = request.agent(server.Server);
      expect((await injected(anonymous, '/login')).configs).to.deep.equal([]);
    });

    it('should log and skip invalid actions', async () => {
      const invalid: [unknown, string][] = [
        [null, 'not an object'],
        [action('bad id'), 'id must be'],
        [action('tag'), 'already exists'],
        [action('no-label', {label: ' '}), 'label'],
        [action('no-icon', {svgIcon: {} as UIMediaAction['svgIcon']}), 'svgIcon'],
        [action('bad-target', {target: 'directory' as 'media'}), 'target'],
        [action('no-placements', {placements: {}}), 'placements'],
        [action('bad-placement', {placements: {folder: {}} as UIMediaAction['placements']}), 'placements'],
        // the list of earlier versions
        [action('old-placements', {placements: ['mediaTile'] as unknown as UIMediaAction['placements']}), 'placements must be an object'],
        [action('bad-tile', {placements: {mediaTile: true as unknown as object}}), 'placements.mediaTile must be an object'],
        [action('bad-show', {placements: {mediaTile: {show: 'never' as 'always'}}}), 'placements.mediaTile.show'],
        [action('bad-small-screen', {placements: {lightbox: {smallScreen: 'hidden' as 'menu'}}}), 'placements.lightbox.smallScreen'],
        [action('bad-big-screen', {placements: {lightbox: {bigScreen: 'hidden' as 'menu'}}}), 'placements.lightbox.bigScreen'],
        [action('bad-row', {placements: {infoPanel: {after: 'lens' as 'camera'}}}), 'placements.infoPanel.after must be one of title, folder'],
        [action('old-visible', {alwaysVisible: true} as Partial<UIMediaAction>), 'alwaysVisible was replaced'],
        [action('bad-role', {when: {minRole: 42 as UserRoles}}), 'when.minRole'],
        [action('bad-media', {when: {media: 'image' as 'photo'}}), 'when.media'],
        [action('bad-filter', {when: {metadata: [{field: 'rating', comparator: '>', value: 4} as never]}}), 'when.metadata'],
        [action('no-handler', {action: {} as UIMediaAction['action']}), 'handler'],
        [action('bad-after', {action: {after: 'reload' as 'none', handler: () => undefined}}), 'after'],
        [action('bad-fields', {action: {form: {fields: ['rating' as 'title']}, handler: () => undefined}}), 'form.fields'],
        [action('bad-custom', {action: {form: {customFields: [{id: 'x', label: 'x', type: 'date' as 'string'}]}, handler: () => undefined}}), 'customFields'],
        [action('same-custom', {
          action: {
            form: {customFields: [{id: 'x', label: 'x', type: 'string'}, {id: 'x', label: 'y', type: 'number'}]},
            handler: () => undefined
          }
        }), 'unique'],
      ];
      for (const [a, message] of invalid) {
        extErrors.length = 0;
        ext.ui.addAction(a as UIAction);
        expect(extErrors, message).to.have.lengthOf(1);
        expect(extErrors[0], message).to.contain('Skipping action').and.to.contain(message);
      }
      expect(actionIds(await uiConfig(agents[admin.name]))).to.deep.equal(['tag', 'for-guests', 'for-admins', 'fail-on-accented', 'indicator']);
      expect((await runAction(admin, 'bad-after', ['visible.jpg'])).status).to.equal(404);
    });

    it('should log that addMediaButton was removed', () => {
      (ext.ui as unknown as { addMediaButton: (config: unknown, cb: unknown) => void })
        .addMediaButton({name: 'old button', apiPath: '/old'}, () => undefined);
      expect(extErrors).to.have.lengthOf(1);
      expect(extErrors[0]).to.contain('addMediaButton was removed in 4.0, use addAction').and.to.contain('old button');
    });

    describe('gallery actions', () => {
      const galleryAction = (id: string, extra: Partial<UIGalleryAction> = {}): UIGalleryAction => ({
        id, label: id, svgIcon: icon, target: 'gallery', placements: {galleryNavbar: {}}, ...extra
      });
      const runGallery = (user: TestUser, id: string, body: object) => post(user, '/ui/action/' + id, body);
      const galleryActions = (configs: UIExtensionDTO[]): UIActionDTO[] =>
        configs.find(c => c.extensionId === 'route-test')?.actions.filter(a => a.target === 'gallery') ?? [];
      const search: TextSearch = {type: SearchQueryTypes.any_text, value: 'árvíztűrő', matchType: TextSearchQueryMatchTypes.like};

      before(() => {
        ext.ui.addAction(galleryAction('folder-tool', {
          label: 'Folder tool',
          // a later version's placement is dropped
          placements: {galleryNavbar: {views: ['root', 'folder']}, sidebar: {}} as UIGalleryAction['placements'],
          action: {
            after: 'reloadContent',
            form: {customFields: [{id: 'note', label: 'Note', type: 'string'}]},
            handler: ({directory, searchQuery, data, session}) => {
              actionCalls.push(session.user.name + ': ' + JSON.stringify({directory, searchQuery, data}));
            }
          }
        }));
        ext.ui.addAction(galleryAction('gallery-for-guests', {
          when: {minRole: UserRoles.LimitedGuest},
          action: {handler: ({directory, session}) => actionCalls.push(session.user.name + ': ' + directory)}
        }));
        // writes through the repository invalidate the folder they changed
        ext.ui.addAction(galleryAction('gallery-writer', {
          action: {
            handler: async ({session, repository}) => {
              const media = await ext.gallery.getMedia(session, SHARED_DIR + '/shared.jpg');
              media.metadata.caption = 'from the gallery bar';
              await repository.save(media);
            }
          }
        }));
        ext.ui.addAction(galleryAction('gallery-indicator', {when: {minRole: UserRoles.LimitedGuest}}));
      });

      it('should run the handler once with the open folder and the form data', async () => {
        const res = await runGallery(admin, 'folder-tool', {directory: SHARED_DIR, data: {customFields: {note: 'árvíztűrő'}}});
        expect(res.status).to.equal(200);
        expect(res.body.result).to.equal('ok');
        expect((await runGallery(admin, 'folder-tool', {directory: ''})).status).to.equal(200);
        expect(actionCalls).to.deep.equal([
          'test-admin: ' + JSON.stringify({directory: SHARED_DIR, searchQuery: null, data: {customFields: {note: 'árvíztűrő'}}}),
          'test-admin: ' + JSON.stringify({directory: '', searchQuery: null, data: {}})
        ]);
        // the handler changed nothing through the repository
        expect(invalidated).to.deep.equal([]);
      });

      it('should run the handler with the open search', async () => {
        expect((await runGallery(restricted, 'folder-tool', {searchQuery: search})).status).to.equal(200);
        expect(actionCalls).to.deep.equal(['restricted: ' + JSON.stringify({directory: null, searchQuery: search, data: {}})]);
      });

      it('should only run on a folder the user may open', async () => {
        expect((await runGallery(restricted, 'folder-tool', {directory: HIDDEN_DIR})).status).to.equal(404);
        expect((await runGallery(admin, 'folder-tool', {directory: '../' + SHARED_DIR})).status).to.equal(404);
        expect((await runGallery(sharingGuest, 'gallery-for-guests', {directory: HIDDEN_DIR})).status).to.equal(404);
        expect(actionCalls).to.deep.equal([]);
        expect((await runGallery(sharingGuest, 'gallery-for-guests', {directory: SHARED_DIR})).status).to.equal(200);
        expect(actionCalls).to.deep.equal(['Guest: ' + SHARED_DIR]);
      });

      it('should answer 400 without exactly one of a folder and a search', async () => {
        for (const body of [{}, {directory: 1}, {searchQuery: 'x'}, {searchQuery: {}}, {directory: '', searchQuery: search}]) {
          expect((await runGallery(admin, 'folder-tool', body)).status, JSON.stringify(body)).to.equal(400);
        }
        expect(actionCalls).to.deep.equal([]);
      });

      it('should need User by default and when.minRole otherwise, and no route for an indicator', async () => {
        expect((await runGallery(sharingGuest, 'folder-tool', {directory: SHARED_DIR})).status).to.equal(403);
        expect((await runGallery(admin, 'gallery-indicator', {directory: SHARED_DIR})).status).to.equal(404);
        expect(actionCalls).to.deep.equal([]);
      });

      it('should invalidate the folders that the handler changed through the repository', async () => {
        expect((await runGallery(admin, 'gallery-writer', {directory: ''})).status).to.equal(200);
        expect(invalidated).to.deep.equal([SHARED_DIR]);
      });

      it('should send each user only the gallery actions of their role, with only the fields the browser needs', async () => {
        const forAdmin = galleryActions(await uiConfig(agents[admin.name]));
        expect(forAdmin.map(a => a.id)).to.deep.equal(['folder-tool', 'gallery-for-guests', 'gallery-writer', 'gallery-indicator']);
        expect(forAdmin[0]).to.deep.equal({
          id: 'folder-tool', label: 'Folder tool', svgIcon: icon, target: 'gallery', placements: {galleryNavbar: {views: ['root', 'folder']}},
          when: {minRole: UserRoles.User},
          action: {after: 'reloadContent', form: {customFields: [{id: 'note', label: 'Note', type: 'string'}]}}
        } as UIActionDTO);
        expect(extWarnings.filter(w => w.includes('folder-tool'))).to.deep.equal(
          ['Action folder-tool: skipping the placements this version doesn\'t know: sidebar']);
        expect(galleryActions(await uiConfig(agents[sharingGuest.name])).map(a => a.id)).to.deep.equal(['gallery-for-guests', 'gallery-indicator']);
      });

      it('should log and skip invalid gallery actions', async () => {
        const invalid: [unknown, string][] = [
          // ids are unique across both targets
          [galleryAction('tag'), 'already exists'],
          [galleryAction('media-place', {placements: {mediaTile: {}} as UIGalleryAction['placements']}), 'at least one of galleryNavbar'],
          [action('gallery-place', {placements: {galleryNavbar: {}} as UIMediaAction['placements']}), 'at least one of mediaTile'],
          [galleryAction('bad-bar', {placements: {galleryNavbar: true as unknown as object}}), 'placements.galleryNavbar must be an object'],
          [galleryAction('bad-views', {placements: {galleryNavbar: {views: ['album' as 'root']}}}), 'placements.galleryNavbar.views'],
          [galleryAction('empty-views', {placements: {galleryNavbar: {views: []}}}), 'placements.galleryNavbar.views'],
          [galleryAction('media-when', {when: {media: 'photo'} as UIGalleryAction['when']}), 'only has when.minRole'],
          [galleryAction('bad-role', {when: {minRole: 42 as UserRoles}}), 'when.minRole'],
          [galleryAction('no-handler', {action: {} as UIGalleryAction['action']}), 'handler'],
          [galleryAction('invalidate', {action: {invalidateDirectory: false as never, handler: () => undefined}}), 'only for media actions'],
          [galleryAction('form-fields', {action: {form: {fields: ['title']} as UIFormDTO, handler: () => undefined}}), 'action.form.fields'],
        ];
        for (const [a, message] of invalid) {
          extErrors.length = 0;
          ext.ui.addAction(a as UIAction);
          expect(extErrors, message).to.have.lengthOf(1);
          expect(extErrors[0], message).to.contain('Skipping action').and.to.contain(message);
        }
        expect(galleryActions(await uiConfig(agents[admin.name])).map(a => a.id)).to.deep.equal(
          ['folder-tool', 'gallery-for-guests', 'gallery-writer', 'gallery-indicator']);
        expect((await runGallery(admin, 'invalidate', {directory: ''})).status).to.equal(404);
      });
    });
  });

  describe('client modules', () => {
    const ACCENTED_MODULE = 'client/árvíztűrő.js';
    const anonymous = (): ReturnType<typeof request.agent> => request.agent(server.Server); // no close(): it would close the server of every agent
    const getFile = (agent: ReturnType<typeof request.agent>, p: string) => agent.get(url('/ui/files/' + p));
    const moduleUrls = async (agent: ReturnType<typeof request.agent>): Promise<string[]> =>
      ((await agent.get(Config.Server.apiPath + '/extensions/ui-config')).body.result as UIExtensionDTO[])
        .find(c => c.extensionId === 'route-test')?.modules.map(m => m.url) ?? [];

    before(() => {
      extErrors.length = 0;
      // the folder of the test's extension object: its own files and some that must never be served
      const folder = path.join(ProjectPath.ExtensionFolder, 'route-test');
      const files: Record<string, string> = {
        'server.js': 'module.exports.init = async () => {};',
        'package.json': '{"name": "route-test"}',
        '.env': 'SECRET=1',
        'client/popup.js': 'export const popup = 1;',
        'client/guests.mjs': 'export const guests = 1;',
        'client/undeclared.js': 'export const undeclared = 1;',
        [ACCENTED_MODULE]: 'export const accented = 1;',
        'node_modules/lib/index.js': 'export const lib = 1;'
      };
      for (const [file, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), {recursive: true});
        fs.writeFileSync(path.join(folder, file), content);
      }
      // './' is tolerated, also in what the actions get
      const popup = ext.ui.addClientElement('./client/popup.js');
      ext.ui.addClientModule('./client/guests.mjs', {minRole: UserRoles.LimitedGuest});
      ext.ui.addClientElement(ACCENTED_MODULE, {minRole: UserRoles.Admin});
      ext.ui.addAction(action('popup', {action: {element: popup, handler: () => undefined}}));
      expect(extErrors).to.deep.equal([]);
    });

    it('should serve a declared module as JavaScript with an ETag', async () => {
      const res = await getFile(agents[admin.name], 'client/popup.js');
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.match(/javascript/);
      expect(res.text).to.equal('export const popup = 1;');
      expect(res.headers['etag']).to.be.a('string');
      const again = await getFile(agents[admin.name], 'client/popup.js').set('If-None-Match', res.headers['etag']);
      expect(again.status).to.equal(304);
      expect((await getFile(agents[admin.name], encodeURI(ACCENTED_MODULE))).text).to.equal('export const accented = 1;');
    });

    it('should not serve anything else of the extension folder', async () => {
      for (const p of ['server.js', 'package.json', '.env', 'client/undeclared.js', 'client', 'node_modules/lib/index.js',
        'client/../server.js', 'client/%2e%2e/server.js', '..%2fserver.js', '../../../package.json', 'missing.js']) {
        expect((await getFile(agents[admin.name], p)).status, p).to.equal(404);
      }
    });

    it('should serve and list nothing without a session', async () => {
      expect((await getFile(anonymous(), 'client/popup.js')).status).to.equal(401);
      expect(await moduleUrls(anonymous())).to.deep.equal([]);
    });

    it('should serve and list each user only the modules of their role', async () => {
      const urls = await moduleUrls(agents[admin.name]);
      expect(urls.map(u => u.replace(/\?v=\d+$/, ''))).to.deep.equal(['/extension/route-test/ui/files/client/popup.js',
        '/extension/route-test/ui/files/client/guests.mjs', '/extension/route-test/ui/files/' + encodeURI(ACCENTED_MODULE)]);
      expect(urls.every(u => /\?v=\d+$/.test(u))).to.be.true;
      const configs = (await agents[admin.name].get(Config.Server.apiPath + '/extensions/ui-config')).body.result as UIExtensionDTO[];
      const modules = configs.find(c => c.extensionId === 'route-test')!.modules;
      expect(modules.map(m => m.path)).to.deep.equal(['client/popup.js', 'client/guests.mjs', ACCENTED_MODULE]);
      expect(modules.map(m => m.kind)).to.deep.equal(['element', 'module', 'element']);
      expect(await moduleUrls(agents[restricted.name])).to.deep.equal(urls.slice(0, 2));
      expect(await moduleUrls(agents[sharingGuest.name])).to.deep.equal(urls.slice(1, 2));

      expect((await getFile(agents[restricted.name], 'client/popup.js')).status).to.equal(200);
      expect((await getFile(agents[restricted.name], encodeURI(ACCENTED_MODULE))).status).to.equal(404);
      expect((await getFile(agents[sharingGuest.name], 'client/guests.mjs')).status).to.equal(200);
      expect((await getFile(agents[sharingGuest.name], 'client/popup.js')).status).to.equal(404);
    });

    it('should send the element of an action as the path of its module', async () => {
      const configs = (await agents[admin.name].get(Config.Server.apiPath + '/extensions/ui-config')).body.result as UIExtensionDTO[];
      const popup = configs.find(c => c.extensionId === 'route-test')!.actions.find(a => a.id === 'popup');
      expect(popup!.action).to.deep.equal({after: 'none', element: 'client/popup.js'});
    });

    it('should log and skip invalid modules and elements', async () => {
      const invalidModules: [unknown, unknown, string][] = [
        [42, undefined, 'must be a string'],
        ['/client/popup.js', undefined, 'relative'],
        ['../route-test/client/popup.js', undefined, 'relative'],
        ['client/../client/popup.js', undefined, 'relative'],
        ['client\\popup.js', undefined, 'relative'],
        ['C:/client/popup.js', undefined, 'does not exist'], // only a folder named 'C:' inside the extension folder
        ['client/.hidden.js', undefined, 'relative'],
        ['package.json', undefined, '.js or .mjs'],
        ['client/missing.js', undefined, 'does not exist'],
        // a file is a module or an element, not both
        ['client/popup.js', undefined, 'already added'],
        ['client/guests.mjs', undefined, 'already added'],
        ['client/undeclared.js', {minRole: 42}, 'minRole'],
        ['client/undeclared.js', 'admin', 'options']
      ];
      for (const [p, options, message] of invalidModules) {
        for (const kind of ['module', 'element'] as const) {
          extErrors.length = 0;
          if (kind === 'module') {
            ext.ui.addClientModule(p as string, options as { minRole: UserRoles });
          } else {
            ext.ui.addClientElement(p as string, options as { minRole: UserRoles });
          }
          expect(extErrors, message).to.have.lengthOf(1);
          expect(extErrors[0], message).to.contain('Skipping client ' + kind).and.to.contain(message);
        }
      }
      // a tag (the old API), a module (not an element), the ref of a skipped element
      const skipped = ext.ui.addClientElement('client/missing.js');
      extErrors.length = 0;
      for (const element of ['route-test-popup', {path: 'client/guests.mjs'}, skipped, 42, null]) {
        extErrors.length = 0;
        ext.ui.addAction(action('bad-element', {action: {element: element as ClientElementRef, handler: () => undefined}}));
        expect(extErrors[0], JSON.stringify(element)).to.contain('action.element must be what extension.ui.addClientElement() returned');
      }
      // users of the action could not load the element
      extErrors.length = 0;
      const adminsOnly = ext.ui.addClientElement('client/undeclared.js', {minRole: UserRoles.Admin});
      ext.ui.addAction(action('low-role', {action: {element: adminsOnly, handler: () => undefined}}));
      expect(extErrors[0]).to.contain('lower than the minRole of its element');
      ext.ui.addAction(action('admin-role', {when: {minRole: UserRoles.Admin}, action: {element: adminsOnly, handler: () => undefined}}));
      expect(extErrors).to.have.lengthOf(1);
      extErrors.length = 0;
      // a plain JS extension can still send it
      // @ts-expect-error -- the types reject element and form together
      ext.ui.addAction(action('element-and-form', {action: {element: 'route-test-x', form: {}, handler: () => undefined}}));
      expect(extErrors[0]).to.contain('can\'t be used together');
      expect((await moduleUrls(agents[admin.name]))).to.have.lengthOf(4);
    });

    describe('sections', () => {
      let popup: ClientElementRef;
      let adminsOnly: ClientElementRef;
      const section = (id: string, extra: Partial<UISection> = {}): UISection => ({
        id, element: popup, placements: {gallery: {}}, ...extra
      });
      const sections = async (agent: ReturnType<typeof request.agent>): Promise<UISectionDTO[]> =>
        ((await agent.get(Config.Server.apiPath + '/extensions/ui-config')).body.result as UIExtensionDTO[])
          .find(c => c.extensionId === 'route-test')?.sections ?? [];

      before(() => {
        // the elements of the client modules' before(): added again, they are only logged as duplicates
        popup = {path: 'client/popup.js'};
        adminsOnly = {path: ACCENTED_MODULE};
        fs.writeFileSync(path.join(ProjectPath.ExtensionFolder, 'route-test', 'client/guest-section.mjs'), 'export const section = 1;');
        const forGuests = ext.ui.addClientElement('client/guest-section.mjs', {minRole: UserRoles.LimitedGuest});
        extErrors.length = 0;
        extWarnings.length = 0;
        ext.ui.addSection(section('about', {placements: {gallery: {position: 'belowFolders', views: ['root', 'search']}}}));
        // a later version's placement is dropped, the gallery stays
        ext.ui.addSection(section('for-admins', {
          element: adminsOnly, when: {minRole: UserRoles.Admin},
          placements: {gallery: {}, tile: {}} as UISection['placements']
        }));
        ext.ui.addSection(section('for-guests', {element: forGuests, when: {minRole: UserRoles.LimitedGuest, media: 'photo'}}));
        // the info panel shows one media: its media filter applies, no warning
        ext.ui.addSection(section('lens-info', {placements: {infoPanel: {after: 'camera'}}, when: {media: 'photo'}}));
        // the lightbox shows one media too
        ext.ui.addSection(section('taken', {placements: {lightbox: {position: 'caption'}}, when: {media: 'video'}}));
        // so does a tile; one element on the tiles and in the info panel, with an option of a later version
        ext.ui.addSection(section('rating', {
          placements: {mediaTile: {show: 'always', position: 'cover', size: 'big'} as UISection['placements']['mediaTile'], infoPanel: {}},
          when: {metadata: [{field: 'rating', comparator: '>=', value: 1}]}
        }));
        // shows the media itself: in the lightbox after an error, on the tiles always
        ext.ui.addSection(section('player', {
          placements: {lightboxContent: {on: 'error'}, mediaTileContent: {on: 'always', size: 'big'} as UISection['placements']['mediaTileContent']},
          when: {media: 'video', fileExtensions: ['MKV', 'tar.gz', 'Árvíztűrő']}
        }));
        expect(extErrors).to.deep.equal([]);
      });

      it('should send each user only the sections of their role, none to a sharing link by default', async () => {
        expect((await sections(agents[admin.name])).map(s => s.id)).to.deep.equal(['about', 'for-admins', 'for-guests', 'lens-info', 'taken', 'rating', 'player']);
        expect((await sections(agents[restricted.name])).map(s => s.id)).to.deep.equal(['about', 'for-guests', 'lens-info', 'taken', 'rating', 'player']);
        expect((await sections(agents[sharingGuest.name])).map(s => s.id)).to.deep.equal(['for-guests']);
        expect(await sections(request.agent(server.Server))).to.deep.equal([]);
      });

      it('should send only the fields the browser needs, without the unknown placements', async () => {
        expect((await sections(agents[admin.name])).slice(0, 2)).to.deep.equal([
          {id: 'about', element: 'client/popup.js', placements: {gallery: {position: 'belowFolders', views: ['root', 'search']}},
            when: {minRole: UserRoles.User}},
          {id: 'for-admins', element: ACCENTED_MODULE, placements: {gallery: {}}, when: {minRole: UserRoles.Admin}}
        ] as UISectionDTO[]);
        expect((await sections(agents[admin.name])).find(s => s.id === 'lens-info')).to.deep.equal(
          {id: 'lens-info', element: 'client/popup.js', placements: {infoPanel: {after: 'camera'}}, when: {minRole: UserRoles.User, media: 'photo'}} as UISectionDTO);
        expect((await sections(agents[admin.name])).find(s => s.id === 'taken')).to.deep.equal(
          {id: 'taken', element: 'client/popup.js', placements: {lightbox: {position: 'caption'}}, when: {minRole: UserRoles.User, media: 'video'}} as UISectionDTO);
        // without the unknown option
        expect((await sections(agents[admin.name])).find(s => s.id === 'rating')).to.deep.equal(
          {id: 'rating', element: 'client/popup.js', placements: {mediaTile: {show: 'always', position: 'cover'}, infoPanel: {}},
            when: {minRole: UserRoles.User, metadata: [{field: 'rating', comparator: '>=', value: 1}]}} as UISectionDTO);
        expect((await sections(agents[admin.name])).find(s => s.id === 'player')).to.deep.equal(
          {id: 'player', element: 'client/popup.js', placements: {lightboxContent: {on: 'error'}, mediaTileContent: {on: 'always'}},
            when: {minRole: UserRoles.User, media: 'video', fileExtensions: ['MKV', 'tar.gz', 'Árvíztűrő']}} as UISectionDTO);
      });

      it('should warn about unknown placements and a media filter that never applies', () => {
        expect(extWarnings).to.deep.equal([
          'Section for-admins: skipping the placements this version doesn\'t know: tile',
          'Section for-guests: when.media, when.metadata and when.fileExtensions don\'t apply in the gallery, only when.minRole'
        ]);
      });

      it('should log and skip invalid sections', async () => {
        const skipped = ext.ui.addClientElement('client/missing.js');
        const invalid: [unknown, string][] = [
          [null, 'not an object'],
          [section('bad id'), 'id must be'],
          [section('about'), 'already exists'],
          [section('no-placements', {placements: {}}), 'placements must be an object with at least one of gallery, infoPanel, lightbox, mediaTile, lightboxContent, mediaTileContent'],
          [section('only-unknown', {placements: {tile: {}} as UISection['placements']}), 'placements'],
          [section('bad-gallery', {placements: {gallery: true as unknown as object}}), 'placements.gallery must be an object'],
          [section('bad-position', {placements: {gallery: {position: 'top' as 'aboveFolders'}}}), 'placements.gallery.position'],
          [section('bad-views', {placements: {gallery: {views: ['home' as 'root']}}}), 'placements.gallery.views'],
          [section('no-views', {placements: {gallery: {views: []}}}), 'placements.gallery.views'],
          [section('bad-row', {placements: {infoPanel: {after: 'lens' as 'camera'}}}), 'placements.infoPanel.after must be one of'],
          [section('bad-caption', {placements: {lightbox: {position: 'top' as 'caption'}}}), 'placements.lightbox.position must be one of caption'],
          [section('bad-tile', {placements: {mediaTile: true as unknown as object}}), 'placements.mediaTile must be an object'],
          [section('bad-show', {placements: {mediaTile: {show: 'never' as 'hover'}}}), 'placements.mediaTile.show must be \'hover\' or \'always\''],
          [section('bad-tile-position', {placements: {mediaTile: {position: 'corner' as 'cover'}}}), 'placements.mediaTile.position must be one of cover'],
          [section('no-trigger', {placements: {lightboxContent: {} as {on: 'error'}}}), 'placements.lightboxContent.on must be \'always\' or \'error\''],
          [section('bad-trigger', {placements: {mediaTileContent: {on: 'hover' as 'always'}}}), 'placements.mediaTileContent.on must be'],
          [section('bad-content', {placements: {lightboxContent: true as unknown as {on: 'error'}}}), 'placements.lightboxContent must be an object'],
          [section('bad-role', {when: {minRole: 42 as UserRoles}}), 'when.minRole'],
          [section('dot-extension', {when: {fileExtensions: ['.mkv']}}), 'when.fileExtensions must be a non-empty list of file extensions without the dot'],
          [section('path-extension', {when: {fileExtensions: ['mkv/../x']}}), 'when.fileExtensions must be'],
          [section('no-extensions', {when: {fileExtensions: []}}), 'when.fileExtensions must be'],
          [section('text-extensions', {when: {fileExtensions: 'mkv' as unknown as string[]}}), 'when.fileExtensions must be'],
          [section('no-element', {element: undefined as unknown as ClientElementRef}), 'section.element must be what extension.ui.addClientElement() returned'],
          [section('module', {element: {path: 'client/guests.mjs'}}), 'section.element must be what'],
          [section('skipped-element', {element: skipped}), 'section.element must be what'],
          // users of the section could not load the element
          [section('low-role', {element: adminsOnly}), 'lower than the minRole of its element']
        ];
        for (const [s, message] of invalid) {
          extErrors.length = 0;
          ext.ui.addSection(s as UISection);
          expect(extErrors, message).to.have.lengthOf(1);
          expect(extErrors[0], message).to.contain('Skipping section').and.to.contain(message);
        }
        expect((await sections(agents[admin.name])).map(s => s.id)).to.deep.equal(['about', 'for-admins', 'for-guests', 'lens-info', 'taken', 'rating', 'player']);
      });

      it('should skip a section in the gallery and about one media at once, which the types reject', async () => {
        extErrors.length = 0;
        // a plain JS extension can still send it
        // @ts-expect-error -- the gallery and the media places give their elements other data
        ext.ui.addSection(section('mixed', {placements: {gallery: {}, infoPanel: {}}}));
        expect(extErrors).to.have.lengthOf(1);
        expect(extErrors[0]).to.contain('placements.gallery can\'t be combined with infoPanel, lightbox, mediaTile, lightboxContent or mediaTileContent');
        extErrors.length = 0;
        // @ts-expect-error -- also not with the tiles
        ext.ui.addSection(section('mixed-tile', {placements: {gallery: {}, mediaTile: {}}}));
        expect(extErrors).to.have.lengthOf(1);
        expect(extErrors[0]).to.contain('placements.gallery can\'t be combined');
        extErrors.length = 0;
        // @ts-expect-error -- nor with an element that shows the media itself
        ext.ui.addSection(section('mixed-content', {placements: {gallery: {}, lightboxContent: {on: 'always'}}}));
        expect(extErrors).to.have.lengthOf(1);
        expect(extErrors[0]).to.contain('placements.gallery can\'t be combined');
        extErrors.length = 0;
        // @ts-expect-error -- an element in the place of the media gets another environment than one next to it
        ext.ui.addSection(section('content-and-caption', {placements: {lightboxContent: {on: 'error'}, lightbox: {}}}));
        expect(extErrors).to.have.lengthOf(1);
        expect(extErrors[0]).to.contain('placements.lightboxContent and mediaTileContent can\'t be combined with infoPanel, lightbox or mediaTile');
        const ids = (await sections(agents[admin.name])).map(s => s.id);
        expect(ids).to.not.include('mixed');
        expect(ids).to.not.include('mixed-tile');
        expect(ids).to.not.include('mixed-content');
        expect(ids).to.not.include('content-and-caption');
      });
    });

    describe('pages', () => {
      const popup: ClientElementRef = {path: 'client/popup.js'};
      const adminsOnly: ClientElementRef = {path: ACCENTED_MODULE};
      const pages = async (agent: ReturnType<typeof request.agent>): Promise<UIPageDTO[]> =>
        ((await agent.get(Config.Server.apiPath + '/extensions/ui-config')).body.result as UIExtensionDTO[])
          .find(c => c.extensionId === 'route-test')?.pages ?? [];

      it('should send each user only the pages of their role, none to a sharing link by default', async () => {
        extErrors.length = 0;
        // anything else on the page stays on the server
        ext.ui.addPage({id: 'timeline', element: popup, navLink: {name: {en: 'Timeline', hu: 'Idővonal'}, svgIcon: {...icon, secret: 1}}, secret: 1} as UIPage);
        ext.ui.addPage({id: 'for-admins', element: adminsOnly, when: {minRole: UserRoles.Admin}});
        expect(extErrors).to.deep.equal([]);

        const timeline = {id: 'timeline', element: 'client/popup.js', navLink: {name: {en: 'Timeline', hu: 'Idővonal'}, svgIcon: icon}, when: {minRole: UserRoles.User}};
        expect(await pages(agents[admin.name])).to.deep.equal([
          timeline, {id: 'for-admins', element: ACCENTED_MODULE, when: {minRole: UserRoles.Admin}}
        ]);
        expect(await pages(agents[restricted.name])).to.deep.equal([timeline]);
        expect(await pages(agents[sharingGuest.name])).to.deep.equal([]);
        expect(await pages(request.agent(server.Server))).to.deep.equal([]);
      });

      it('should log and skip invalid pages', async () => {
        const invalid: [unknown, string][] = [
          [null, 'not an object'],
          [{id: 'a/b', element: popup}, 'id must be'],
          [{element: popup}, 'id must be'],
          [{id: 'timeline', element: popup}, 'already exists'],
          [{id: 'x'}, 'page.element must be'],
          [{id: 'x', element: {path: 'client/missing.js'}}, 'page.element must be'],
          [{id: 'x', element: adminsOnly}, 'lower than the minRole of its element'],
          [{id: 'x', element: popup, when: {minRole: 'Admin'}}, 'when.minRole'],
          [{id: 'x', element: popup, navLink: {}}, 'navLink.name'],
          [{id: 'x', element: popup, navLink: {name: ' '}}, 'navLink.name'],
          [{id: 'x', element: popup, navLink: {name: {en: 1}}}, 'navLink.name'],
          [{id: 'x', element: popup, navLink: {name: 'x', svgIcon: {}}}, 'navLink.svgIcon must be'],
          [{id: 'x', element: popup, navLink: {name: 'x', svgIcon: null}}, 'navLink.svgIcon must be'],
        ];
        for (const [p, message] of invalid) {
          extErrors.length = 0;
          ext.ui.addPage(p as UIPage);
          expect(extErrors, message).to.have.lengthOf(1);
          expect(extErrors[0], message).to.contain('Skipping page').and.to.contain(message);
        }
        expect((await pages(agents[admin.name])).map(p => p.id)).to.deep.equal(['timeline', 'for-admins']);
      });
    });
  });

  describe('album events', () => {
    // what the deleteAlbum handlers saw: the album name in before (still in the DB), the id in after
    const seen: string[] = [];

    before(() => {
      ext.events.gallery.AlbumManager.deleteAlbum.before(async (input) => {
        const album = await (await SQLConnection.getConnection()).getRepository(SavedSearchEntity).findOneBy({id: input[0]});
        seen.push('before: ' + (album?.name ?? 'missing'));
        return input;
      });
      ext.events.gallery.AlbumManager.deleteAlbum.after(async ({input}) => {
        seen.push('after: ' + input[0]);
      });
    });

    it('should tell the extension before and after an album is deleted, but not after a failed delete', async () => {
      const om = ObjectManagers.getInstance();
      await om.AlbumManager.addSavedSearch('album to delete', {type: SearchQueryTypes.keyword, value: 'x'} as TextSearch);
      await om.AlbumManager.addSavedSearch('locked album', {type: SearchQueryTypes.keyword, value: 'y'} as TextSearch, true);
      const repo = (await SQLConnection.getConnection()).getRepository(SavedSearchEntity);
      const id = (await repo.findOneByOrFail({name: 'album to delete'})).id;
      const lockedId = (await repo.findOneByOrFail({name: 'locked album'})).id;

      const res = await agents[admin.name].delete(Config.Server.apiPath + '/albums/' + id);
      expect(res.body.error).to.equal(null);
      expect(seen).to.deep.equal(['before: album to delete', 'after: ' + id]);

      // a locked album can't be deleted: no after
      seen.length = 0;
      const locked = await agents[admin.name].delete(Config.Server.apiPath + '/albums/' + lockedId);
      expect(locked.body.error).to.not.equal(null);
      expect(seen).to.deep.equal(['before: locked album']);
    });
  });

  describe('client assets', () => {
    const ACCENTED_ASSET = 'client/assets/img/Árvíztűrő tükörfúrógép.svg';
    const getFile = (agent: ReturnType<typeof request.agent>, p: string) => agent.get(url('/ui/files/' + p));

    before(() => {
      extErrors.length = 0;
      const folder = path.join(ProjectPath.ExtensionFolder, 'route-test');
      const files: Record<string, string> = {
        'client/assets/style.css': 'p { color: red; }',
        [ACCENTED_ASSET]: '<svg xmlns="http://www.w3.org/2000/svg"/>',
        'client/assets/.env': 'SECRET=2',
        'client/assets/.hidden/secret.css': 'p {}',
        'client/assets-other/other.css': 'p {}',
        'client/guest-assets/guest.css': 'p { color: blue; }',
        'client/file.txt': 'not a folder',
        'node_modules/lib/package.json': '{"name": "lib"}',
        'node_modules/lib/dist/lib.js': 'export const dist = 1;'
      };
      for (const [file, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), {recursive: true});
        fs.writeFileSync(path.join(folder, file), content);
      }
      ext.ui.addClientAssets('client/assets/');
      ext.ui.addClientAssets('node_modules/lib/dist');
      ext.ui.addClientAssets('./client/guest-assets', {minRole: UserRoles.LimitedGuest});
      expect(extErrors).to.deep.equal([]);
    });

    it('should serve the files inside a declared folder, with their content type and an ETag', async () => {
      const css = await getFile(agents[admin.name], 'client/assets/style.css');
      expect(css.status).to.equal(200);
      expect(css.headers['content-type']).to.match(/^text\/css/);
      expect(css.text).to.equal('p { color: red; }');
      expect(css.headers['etag']).to.be.a('string');
      const svg = await getFile(agents[admin.name], encodeURI(ACCENTED_ASSET));
      expect(svg.status).to.equal(200);
      expect(svg.headers['content-type']).to.match(/^image\/svg\+xml/);
      // a library's build inside node_modules
      const lib = await getFile(agents[admin.name], 'node_modules/lib/dist/lib.js');
      expect(lib.status).to.equal(200);
      expect(lib.headers['content-type']).to.match(/javascript/);
    });

    it('should not serve dotfiles, files outside the folders or the folders themselves', async () => {
      for (const p of ['client/assets', 'client/assets/', 'client/assets/.env', 'client/assets/.hidden/secret.css',
        'client/assets/../popup.js', 'client/assets/../../server.js', 'client/assets/%2e%2e/%2e%2e/server.js',
        'client/assets%2f..%2f..%2fserver.js', 'client/assets-other/other.css', 'client/file.txt', 'client/assets/missing.css',
        'node_modules/lib/package.json', 'node_modules/lib/index.js', 'node_modules/lib/dist/../package.json']) {
        expect((await getFile(agents[admin.name], p)).status, p).to.equal(404);
      }
    });

    it('should serve each user only the folders of their role, and nothing without a session', async () => {
      expect((await getFile(agents[restricted.name], 'client/assets/style.css')).status).to.equal(200);
      expect((await getFile(agents[sharingGuest.name], 'client/assets/style.css')).status).to.equal(404);
      expect((await getFile(agents[sharingGuest.name], 'client/guest-assets/guest.css')).status).to.equal(200);
      // no close(): it would close the server of every agent
      expect((await getFile(request.agent(server.Server), 'client/guest-assets/guest.css')).status).to.equal(401);
    });

    it('should log and skip invalid folders', async () => {
      const invalid: [unknown, unknown, string][] = [
        [42, undefined, 'must be a string'],
        ['', undefined, 'extension folder itself'],
        ['./', undefined, 'extension folder itself'],
        ['/', undefined, 'extension folder itself'],
        ['.', undefined, 'relative'],
        ['/client/assets', undefined, 'relative'],
        ['../route-test/client/assets', undefined, 'relative'],
        ['client/../client/assets', undefined, 'relative'],
        ['client/assets/.hidden', undefined, 'relative'],
        ['client\\assets', undefined, 'relative'],
        ['node_modules', undefined, 'node_modules can\'t be served as a whole'],
        ['node_modules/', undefined, 'node_modules can\'t be served as a whole'],
        ['client/assets', undefined, 'already added'],
        ['client/missing', undefined, 'does not exist'],
        ['client/file.txt', undefined, 'not a folder'],
        ['client/assets-other', {minRole: 42}, 'minRole']
      ];
      for (const [p, options, message] of invalid) {
        extErrors.length = 0;
        ext.ui.addClientAssets(p as string, options as { minRole: UserRoles });
        expect(extErrors, message).to.have.lengthOf(1);
        expect(extErrors[0], message).to.contain('Skipping client assets').and.to.contain(message);
      }
      expect((await getFile(agents[admin.name], 'client/assets-other/other.css')).status).to.equal(404);
      expect((await getFile(agents[admin.name], 'server.js')).status).to.equal(404);
    });
  });

  describe('indexing event', () => {
    // the folders that the handler got, with their media and whether the DB has them already
    const indexed: string[] = [];
    let fail = false;

    before(() => {
      ext.events.gallery.IndexingManager.directoryIndexed.after(async ({input}) => {
        const [dir] = input;
        const paths = dir.media.map(m => path.join(dir.path, dir.name, m.name));
        const saved = await ext.gallery.getMediaList(ext.gallery.systemSession(), paths);
        indexed.push(dir.name + ': ' + saved.map(m => m.name).sort().join(', '));
        if (fail) {
          throw new Error('boom while handling the folder');
        }
      });
    });

    beforeEach(() => {
      indexed.length = 0;
    });

    it('should tell the extension which folder was saved, with media it can find in the DB', async () => {
      await ObjectManagers.getInstance().IndexingManager.indexDirectory(SHARED_DIR, true);
      expect(indexed).to.deep.equal([SHARED_DIR + ': shared.jpg']);
    });

    it('should go on with the other folders when the extension fails, one after the other', async () => {
      const origError = Logger.error;
      const errors: string[] = [];
      Logger.error = (...args: unknown[]): void => {
        errors.push(args.map(a => a instanceof Error ? a.message : String(a)).join(' '));
      };
      fail = true;
      try {
        const im = ObjectManagers.getInstance().IndexingManager;
        await Promise.all([im.indexDirectory(SHARED_DIR, true), im.indexDirectory(HIDDEN_DIR, true)]);
      } finally {
        fail = false;
        Logger.error = origError;
      }
      // each of them once
      expect([...indexed].sort()).to.deep.equal([HIDDEN_DIR + ': Portrait.jpg', SHARED_DIR + ': shared.jpg']);
      expect(errors).to.have.lengthOf(2);
      expect(errors[0]).to.contain('boom while handling the folder');
    });
  });

  describe('search event', () => {
    // the app gives the searched name to the extension, which adds every photo the user may see, or fails
    const ADD_ALL = 'add all photos';

    before(() => {
      ext.events.gallery.SearchManager.search.after(async ({input, output}) => {
        const [context, query] = input;
        if ((query as TextSearch).value === ADD_ALL) {
          const found = new Set(output.media.map(m => m.id));
          output.media.push(...(await ext.gallery.getMediaRepository(ext.gallery.getSession(context)).find()).filter(m => !found.has(m.id)));
        }
        return output;
      });
    });

    const search = async (user: TestUser, value: string): Promise<string[]> => {
      const query: TextSearch = {type: SearchQueryTypes.any_text, value};
      const res = await agents[user.name].get(Config.Server.apiPath + '/search/' + encodeURIComponent(JSON.stringify(query)));
      expect(res.body.error).to.equal(null);
      return (ContentWrapperUtils.unpack(res.body.result).searchResult!.media ?? []).map(m => m.name).sort();
    };

    it('should send the media that the extension adds, only those the user may see', async () => {
      expect(await search(admin, ADD_ALL)).to.include.members(['visible.jpg', ACCENTED, 'secret.jpg', 'Portrait.jpg', 'shared.jpg']);
      const forRestricted = await search(restricted, ADD_ALL);
      expect(forRestricted).to.include.members(['visible.jpg', ACCENTED, 'shared.jpg']);
      expect(forRestricted).to.not.include.members(['secret.jpg']);
      expect(forRestricted).to.not.include.members(['Portrait.jpg']);
      expect(await search(sharingGuest, ADD_ALL)).to.deep.equal(['shared.jpg']);
    });

    it('should leave the other searches as they are', async () => {
      expect(await search(admin, 'visible.jpg')).to.deep.equal(['visible.jpg']);
    });

    it('should give the extension a session with the projection of the user', async () => {
      const context = await ObjectManagers.getInstance().SessionManager.buildContext(
        (await ObjectManagers.getInstance().UserManager.findOne({name: restricted.name}))!);
      const session = ext.gallery.getSession(context);
      expect(session.user.name).to.equal(restricted.name);
      expect(session.projectionKey).to.equal((await agents[restricted.name].get(url('/session'))).body.result.projectionKey);
    });
  });

  describe('query event: an own search term', () => {
    const TERM = 'similar:(red car)';
    const term: TextSearch = {type: SearchQueryTypes.any_text, value: TERM};
    const and = (...list: SearchQueryDTO[]): SearchListQuery => ({type: SearchQueryTypes.AND, list});
    let found: string[] = [];
    let fail = false;
    let off = false;
    let guest: ReturnType<typeof request.agent>;

    const replaceTerm = (query: SearchQueryDTO): SearchQueryDTO => {
      if ((query as SearchListQuery).list) {
        (query as SearchListQuery).list = (query as SearchListQuery).list.map(replaceTerm);
        return query;
      }
      const {type, value, negate} = query as TextSearch;
      if (off || type !== SearchQueryTypes.any_text || value !== TERM) {
        return query;
      }
      if (fail) {
        throw new Error('no index');
      }
      return {type: SearchQueryTypes.media_paths, paths: found, negate} as MediaPathsSearch;
    };

    const searchWith = (agent: ReturnType<typeof request.agent>, query: SearchQueryDTO) =>
      agent.get(Config.Server.apiPath + '/search/' + encodeURIComponent(JSON.stringify(query)));
    const names = async (agent: ReturnType<typeof request.agent>, query: SearchQueryDTO): Promise<string[]> => {
      const res = await searchWith(agent, query);
      expect(res.body.error).to.equal(null);
      return (ContentWrapperUtils.unpack(res.body.result).searchResult!.media ?? []).map(m => m.name).sort();
    };
    const everything: TextSearch = {type: SearchQueryTypes.file_name, value: '.jpg'};

    before(async () => {
      ext.events.gallery.SearchManager.prepareQuery.after(async ({output}) => replaceTerm(output));
      const sharing = await agents[admin.name].post(Config.Server.apiPath + '/share/')
        .send({createSharing: {valid: 60 * 60 * 1000, password: sharingGuest.password, searchQuery: term}});
      expect(sharing.body.error, 'creating the sharing').to.equal(null);
      guest = request.agent(server.Server);
      const login = await guest.post(Config.Server.apiPath + '/share/login?' + QueryParams.gallery.sharingKey_query + '=' +
        sharing.body.result.sharingKey).send({password: sharingGuest.password});
      expect(login.body.error, 'guest login').to.equal(null);
      agents['term guest'] = guest; // closed with the others
    });

    after(() => {
      off = true; // the handler stays until the extension is unloaded
    });

    beforeEach(() => {
      found = ['visible.jpg', 'secret.jpg', SHARED_DIR + '/shared.jpg'];
      fail = false;
      off = false;
    });

    it('should find the media of the extension, only those the user may see', async () => {
      expect(await names(agents[admin.name], term)).to.deep.equal(['secret.jpg', 'shared.jpg', 'visible.jpg']);
      expect(await names(agents[restricted.name], term)).to.deep.equal(['shared.jpg', 'visible.jpg']);
      expect(await names(agents[admin.name], and(term, {type: SearchQueryTypes.file_name, value: 'visible'} as TextSearch))).to.deep.equal(['visible.jpg']);
    });

    it('should count the album of the term and keep its query', async () => {
      const om = ObjectManagers.getInstance();
      await om.AlbumManager.addSavedSearch('Red cars', term);
      try {
        const res = await agents[admin.name].get(Config.Server.apiPath + '/albums');
        const album = res.body.result.find((a: { name: string }) => a.name === 'Red cars');
        expect(album.cache.itemCount).to.equal(3);
        expect(album.searchQuery).to.deep.equal(term);
      } finally {
        const connection = await SQLConnection.getConnection();
        await connection.getRepository(SavedSearchEntity).delete({name: 'Red cars'});
      }
    });

    it('should limit the guest of a sharing to what the extension finds now', async () => {
      expect(await names(guest, term)).to.deep.equal(['secret.jpg', 'shared.jpg', 'visible.jpg']);
      const content = (media: string) => guest.get(Config.Server.apiPath + '/gallery/content/' + mediaUrl(media));
      expect((await content('visible.jpg')).status).to.equal(200);
      expect((await content(HIDDEN_DIR + '/Portrait.jpg')).status).to.not.equal(200);
      expect(await names(guest, everything)).to.deep.equal(['secret.jpg', 'shared.jpg', 'visible.jpg']);

      found = ['visible.jpg'];
      expect(await names(guest, everything)).to.deep.equal(['visible.jpg']);
      expect((await content('secret.jpg')).status).to.not.equal(200);
    });

    it('should show nothing to the guest when the extension fails or is off', async () => {
      fail = true;
      expect(await names(guest, everything)).to.deep.equal([]);
      expect((await searchWith(agents[admin.name], term)).body.error).to.not.equal(null);
      expect(await names(agents[admin.name], everything), 'other searches').to.include('visible.jpg');
      fail = false;
      off = true;
      expect(await names(guest, everything)).to.deep.equal([]);
    });
  });

  describe('session', () => {

    it('should give the callback the session of the request', async () => {
      const get = async (user: TestUser) => (await agents[user.name].get(url('/session?sort=%C3%A9'))).body.result;
      const adminSession = await get(admin);
      const restrictedSession = await get(restricted);
      expect(adminSession).to.deep.include({name: 'test-admin', role: UserRoles.Admin, userName: 'test-admin', query: {sort: 'é'}});
      expect(restrictedSession).to.deep.include({name: 'restricted', role: UserRoles.User});
      // different projections, different keys
      expect(restrictedSession.projectionKey).to.be.a('string').and.to.not.equal(adminSession.projectionKey);
      expect((await get(sharingGuest)).role).to.equal(UserRoles.LimitedGuest);
    });

    it('should give background work a system session that sees everything', async () => {
      const system = ext.gallery.systemSession();
      expect(system.user).to.deep.equal({id: 0, name: 'system', role: UserRoles.Admin});
      // no projection, like the admin
      expect(system.projectionKey).to.equal((await agents[admin.name].get(url('/session'))).body.result.projectionKey);
      expect(Object.isFrozen(system) && Object.isFrozen(system.user)).to.be.true;

      // also what the block lists of the restricted user and the sharing hide
      expect((await ext.gallery.getMediaList(system, ['secret.jpg', HIDDEN_DIR + '/Portrait.jpg', SHARED_DIR + '/shared.jpg']))
        .map(m => m.name)).to.deep.equal(['secret.jpg', 'Portrait.jpg', 'shared.jpg']);
      expect((await ext.gallery.getDirectory(system, HIDDEN_DIR)).media.map(m => m.name)).to.deep.equal(['Portrait.jpg']);
      expect((await ext.gallery.getMediaRepository(system).find()).map(m => m.name)).to.include.members(['secret.jpg', 'Portrait.jpg']);
      expect((await ext.gallery.getPersons(system)).map(p => p.name)).to.include('Bambi');
      expect((await ext.gallery.getAlbums(system)).map(a => a.name)).to.include(HIDDEN_ALBUM);
    });
  });

  describe('gallery.getMediaList', () => {

    it('should return the media in the order of the paths', async () => {
      const res = await post(admin, '/list', {paths: [ACCENTED, SHARED_DIR + '/shared.jpg', 'visible.jpg', 'secret.jpg']});
      expect(res.body.result).to.deep.equal([ACCENTED, 'shared.jpg', 'visible.jpg', 'secret.jpg']);
    });

    it('should fail as a whole if one of the media is hidden or missing', async () => {
      expect((await post(restricted, '/list', {paths: ['visible.jpg']})).body.result).to.deep.equal(['visible.jpg']);
      expect((await post(restricted, '/list', {paths: ['visible.jpg', 'secret.jpg']})).status).to.equal(404);
      expect((await post(sharingGuest, '/list', {paths: [SHARED_DIR + '/shared.jpg', 'visible.jpg']})).status).to.equal(404);
      expect((await post(admin, '/list', {paths: ['visible.jpg', 'missing.jpg']})).status).to.equal(404);
      expect((await post(admin, '/list', {paths: ['../visible.jpg']})).status).to.equal(404);
    });

    it('should take at most 1000 paths', async () => {
      expect((await post(admin, '/list', {paths: new Array(1000).fill('visible.jpg')})).body.result).to.have.lengthOf(1000);
      expect((await post(admin, '/list', {paths: new Array(1001).fill('visible.jpg')})).status).to.equal(400);
    });
  });

  describe('gallery.getThumbnail', () => {
    let sizes: number[];

    before(() => {
      sizes = Config.Media.Photo.thumbnailSizes;
    });

    afterEach(() => {
      Config.Media.Photo.thumbnailSizes = sizes;
    });

    it('should generate the thumbnail if it is missing, and return its path', async () => {
      const system = ext.gallery.systemSession();
      const file = await ext.gallery.getThumbnail(system, ACCENTED);
      expect(path.isAbsolute(file)).to.be.true;
      expect(ProjectPath.resolveInside(ProjectPath.TranscodedFolder, path.relative(ProjectPath.TranscodedFolder, file))).to.equal(file);
      const mtime = fs.statSync(file).mtimeMs;
      // the second time it is only looked up
      expect(await ext.gallery.getThumbnail(system, ACCENTED)).to.equal(file);
      expect(fs.statSync(file).mtimeMs).to.equal(mtime);
    });

    it('should use the smallest size that is big enough, also if the sizes are not in order', async () => {
      Config.Media.Photo.thumbnailSizes = [100, 60, 80];
      const size = async (minSize?: number): Promise<number> => {
        const file = await ext.gallery.getThumbnail(ext.gallery.systemSession(), 'visible.jpg', minSize);
        return parseInt(/_(\d+)q\d+[a-z]*\.webp$/.exec(file)![1], 10);
      };
      expect(await size()).to.equal(60);
      expect(await size(61)).to.equal(80);
      expect(await size(80)).to.equal(80);
      expect(await size(5000)).to.equal(100);
    });

    it('should answer 404 for a media that is missing, hidden from the user or outside the media folder', async () => {
      const context = await ObjectManagers.getInstance().SessionManager.buildContext(
        (await ObjectManagers.getInstance().UserManager.findOne({name: restricted.name}))!);
      const session = ext.gallery.getSession(context);
      for (const p of ['missing.jpg', 'secret.jpg', HIDDEN_DIR + '/Portrait.jpg', '../visible.jpg']) {
        const error = await ext.gallery.getThumbnail(session, p).then(() => null, (e: ExtensionError) => e);
        expect(error?.status, p).to.equal(404);
      }
    });
  });

  describe('gallery.getDirectory', () => {
    const directory = async (user: TestUser, p: string): Promise<{ status: number, media: string[], directories: string[] }> => {
      const res = await post(user, '/directory', {path: p});
      return {status: res.status, ...(res.body.result ?? {})};
    };

    it('should list the directory as the user sees it', async () => {
      const root = await directory(admin, '');
      expect(root.media).to.include.members(['visible.jpg', 'secret.jpg', ACCENTED]);
      expect(root.directories).to.have.members([HIDDEN_DIR, SHARED_DIR]);
      expect((await directory(admin, HIDDEN_DIR)).media).to.deep.equal(['Portrait.jpg']);

      const restrictedRoot = await directory(restricted, '.');
      expect(restrictedRoot.media).to.include('visible.jpg').and.to.not.include('secret.jpg');
      expect(restrictedRoot.directories).to.deep.equal([SHARED_DIR]);
      expect((await directory(restricted, HIDDEN_DIR)).status).to.equal(404);
    });

    it('should list only the sharing for its guest', async () => {
      expect((await directory(sharingGuest, SHARED_DIR)).media).to.deep.equal(['shared.jpg']);
      // the app's own listing doesn't open the root for the guest either
      expect((await directory(sharingGuest, '')).status).to.equal(404);
      expect((await directory(sharingGuest, HIDDEN_DIR)).status).to.equal(404);
    });

    it('should answer 404 for a missing directory and anything outside the media folder', async () => {
      for (const p of ['missing folder', '..', '../' + SHARED_DIR, SHARED_DIR + '/../..']) {
        expect((await directory(admin, p)).status, p).to.equal(404);
      }
    });
  });

  describe('gallery.getPersons and getAlbums', () => {

    it('should list the persons with their faces that the user may see', async () => {
      const persons = async (user: TestUser): Promise<{ name: string, count: number }[]> =>
        (await agents[user.name].get(url('/persons'))).body.result;
      expect(await persons(admin)).to.deep.include.members([{name: 'Bambi', count: 1}, {name: 'Joe', count: 1}]);
      expect((await persons(restricted)).map(p => p.name)).to.not.include.members(['Bambi']).and.to.not.include('Joe');
      // below Faces.readAccessMinRole
      expect((await agents[sharingGuest.name].get(url('/persons'))).status).to.equal(403);
    });

    it('should list the albums with the count and cover that the user may see', async () => {
      const albums = async (user: TestUser): Promise<{ name: string, count: number, cover: string | null }[]> =>
        (await agents[user.name].get(url('/albums'))).body.result;
      expect(await albums(admin)).to.deep.include({name: HIDDEN_ALBUM, count: 1, cover: 'secret.jpg'});
      // the album is listed, its photo is not counted or shown
      expect(await albums(restricted)).to.deep.include({name: HIDDEN_ALBUM, count: 0, cover: null});
      // below Album.readAccessMinRole
      expect((await agents[sharingGuest.name].get(url('/albums'))).status).to.equal(403);
    });
  });

  describe('media repository', () => {

    it('should find only the media that the user may see', async () => {
      const find = async (user: TestUser): Promise<string[]> => (await agents[user.name].get(url('/find'))).body.result;
      expect(await find(admin)).to.include.members(['secret.jpg', 'Portrait.jpg', 'shared.jpg']);
      expect(await find(restricted)).to.include('visible.jpg').and.to.not.include.members(['secret.jpg']);
      expect(await find(restricted)).to.not.include('Portrait.jpg');
      expect(await find(sharingGuest)).to.deep.equal(['shared.jpg']);
    });

    it('should save the metadata and the persons of a media', async () => {
      const conn = await SQLConnection.getConnection();
      const personsOf = async (name: string): Promise<string[]> => (await conn.getRepository(PersonJunctionTable)
        .createQueryBuilder('face').innerJoin('face.media', 'media').innerJoinAndSelect('face.person', 'person')
        .where('media.name = :name', {name}).getMany()).map(f => f.person.name);
      const tag = (caption: string, person: string) =>
        post(restricted, '/tag/' + mediaUrl(ACCENTED), {data: {customFields: {caption, person}}});

      expect((await tag('First caption', 'Alice Smith')).status).to.equal(200);
      let media = await conn.getRepository(MediaEntity).findOneByOrFail({name: ACCENTED});
      expect(media.metadata.caption).to.equal('First caption');
      expect(media.metadata.faces.map(f => f.name)).to.deep.equal(['Alice Smith']);
      expect(await personsOf(ACCENTED)).to.deep.equal(['Alice Smith']);

      expect((await tag('Second caption', 'Bob Jones')).status).to.equal(200);
      media = await conn.getRepository(MediaEntity).findOneByOrFail({name: ACCENTED});
      expect(media.metadata.caption).to.equal('Second caption');
      expect(await personsOf(ACCENTED)).to.deep.equal(['Bob Jones']);
      // search follows the persons
      const search = async (person: string): Promise<unknown[]> => (await agents[admin.name].get(Config.Server.apiPath + '/search/' +
        encodeURIComponent(JSON.stringify({type: SearchQueryTypes.person, value: person, matchType: TextSearchQueryMatchTypes.exact_match}))))
        .body.result.searchResult.media ?? [];
      expect(await search('Bob Jones')).to.have.lengthOf(1);
      expect(await search('Alice Smith')).to.have.lengthOf(0);
    });

    it('should not save or delete a media that the user may not see', async () => {
      const secretId = await mediaId('secret.jpg');
      const res = await post(restricted, '/delete', {id: secretId});
      expect(res.status).to.equal(404);
      expect(await mediaId('secret.jpg')).to.equal(secretId);
    });

    it('should delete a media from the DB', async () => {
      const res = await post(admin, '/delete', {id: await mediaId('to-delete.jpg')});
      expect(res.body.result).to.equal('deleted');
      const conn = await SQLConnection.getConnection();
      expect(await conn.getRepository(MediaEntity).findOneBy({name: 'to-delete.jpg'})).to.equal(null);
    });
  });

  const isLoaded = (id: string): boolean => ObjectManagers.getInstance().ExtensionManager.loaded.has(id);
  // saves the Extensions settings like the settings page does
  const saveExtensionSettings = async (id: string, entry: Record<string, unknown>): Promise<void> => {
    const settings = JSON.parse(JSON.stringify(ConfigClassBuilder.attachPrivateInterface(Config.Extensions).toJSON()));
    Object.assign(settings.extensions[id], entry);
    const res = await agents[admin.name].put(Config.Server.apiPath + '/settings').send({settings, settingsPath: 'Extensions'});
    expect(res.body.error, 'saving the settings').to.equal(null);
  };

  describe('install', () => {
    // the repository lists the extension, the download is the zip of the test
    const offerExtension = (id: string, range: string): void => {
      const em = ObjectManagers.getInstance().ExtensionManager;
      em.installer.repository.getExtensionList = async (): Promise<ExtensionListItem[]> =>
        [{id, name: id, zipUrl: 'http://localhost:1/' + id + '.zip'}];
      (em.installer as unknown as { downloadFile: (url: string, out: string) => Promise<void> }).downloadFile = async (url, out) => {
        const zip = new AdmZip();
        zip.addFile(id + '/package.json', Buffer.from(JSON.stringify({name: id, engines: {pigallery2: range}})));
        // logs its init and cleanUp, see installLog
        zip.addFile(id + '/server.js', Buffer.from('module.exports.init = async () => { (global.__installLog ??= []).push("init"); };\n' +
          'module.exports.cleanUp = async () => { global.__installLog.push("cleanUp"); };'));
        zip.addFile(id + '/node_modules/', Buffer.alloc(0)); // no npm install
        zip.writeZip(out);
      };
    };
    const install = (id: string) => agents[admin.name].post(Config.Server.apiPath + '/admin/extensions/install').send({id});
    const settingsOf = async (id: string): Promise<{ enabled: boolean, appVersionRange: string, appVersionMatches: boolean }> =>
      (await agents[admin.name].get(Config.Server.apiPath + '/settings')).body.result.Extensions.extensions[id];

    it('should install an extension for another app version, but not load it, and tell the admin', async () => {
      const id = 'other-app-version';
      offerExtension(id, '<1');

      const res = await install(id);

      expect(res.body.error).to.equal(null);
      expect(res.body.result).to.deep.equal({
        success: true,
        appVersionMismatch: {range: '<1', appVersion: Config.Environment.appVersion}
      });
      expect(fs.existsSync(path.join(ProjectPath.ExtensionFolder, id, 'server.js'))).to.be.true;
      expect(isLoaded(id)).to.be.false;
      // the settings page shows why it is not loaded; it is not switched off
      const settings = await settingsOf(id);
      expect(settings).to.include({enabled: true, appVersionRange: '<1', appVersionMatches: false});

      // turning on "Load on any app version" loads it on save, switching the extension off unloads it
      await saveExtensionSettings(id, {ignoreAppVersion: true});
      expect(isLoaded(id)).to.be.true;
      await saveExtensionSettings(id, {enabled: false});
      expect(isLoaded(id)).to.be.false;

      await agents[admin.name].post(Config.Server.apiPath + '/admin/extensions/delete').send({path: id});
    });

    it('should install and load an extension for this app version without a warning', async () => {
      const id = 'this-app-version';
      offerExtension(id, '>=1.0.0-0');

      const res = await install(id);

      expect(res.body.result).to.deep.equal({success: true});
      expect(isLoaded(id)).to.be.true;
      expect(await settingsOf(id)).to.include({appVersionRange: '>=1.0.0-0', appVersionMatches: true});

      await agents[admin.name].post(Config.Server.apiPath + '/admin/extensions/delete').send({path: id});
    });

    it('should replace the running extension when it is installed again, not run a second copy', async () => {
      const id = 'install-twice';
      offerExtension(id, '>=1.0.0-0');

      (global as any).__installLog = [];

      await install(id);
      const res = await install(id);

      expect(res.body.error).to.equal(null);
      expect((global as any).__installLog).to.deep.equal(['init', 'cleanUp', 'init']);
      expect([...ObjectManagers.getInstance().ExtensionManager.loaded.keys()].filter(k => k.startsWith(id))).to.deep.equal([id]);

      await agents[admin.name].post(Config.Server.apiPath + '/admin/extensions/delete').send({path: id});
      expect(isLoaded(id)).to.be.false;
      expect((global as any).__installLog).to.deep.equal(['init', 'cleanUp', 'init', 'cleanUp']);
      delete (global as any).__installLog;
    });
  });

  describe('clean up', () => {
    const id = 'clean-up-tables';
    // a plain JS extension with a table: the entity class is new after every reload (the require cache is cleared)
    const writeExtension = (): void => {
      const extPath = path.join(ProjectPath.ExtensionFolder, id);
      fs.mkdirSync(path.join(extPath, 'node_modules'), {recursive: true});
      fs.writeFileSync(path.join(extPath, 'package.json'), JSON.stringify({name: id}));
      fs.writeFileSync(path.join(extPath, 'client.js'), 'export const client = 1;');
      fs.mkdirSync(path.join(extPath, 'assets'), {recursive: true});
      fs.writeFileSync(path.join(extPath, 'assets', 'style.css'), 'p {}');
      fs.writeFileSync(path.join(extPath, 'server.js'), `
const {Entity, PrimaryGeneratedColumn, Column} = require('typeorm');
class CleanUpNote {}
PrimaryGeneratedColumn()(CleanUpNote.prototype, 'id');
Column({type: 'text'})(CleanUpNote.prototype, 'text');
Entity('clean_up_note')(CleanUpNote);
module.exports.init = async (ext) => {
  await ext.db.setExtensionTables([CleanUpNote]);
  ext.ui.addClientAssets('assets');
  ext.ui.addClientModule('client.js');
  ext.RESTApi.post.jsonResponse(['/note'], ${UserRoles.User}, async () => {
    const repo = (await ext.db.getSQLConnection()).getRepository(CleanUpNote);
    await repo.save({text: 'note'});
    return repo.count();
  });
};
`);
      Config.Extensions.extensions.addProperty(id, {type: ServerExtensionsEntryConfig}, new ServerExtensionsEntryConfig(id));
    };
    const reload = async (): Promise<void> => {
      const res = await agents[admin.name].post(Config.Server.apiPath + '/admin/extensions/reload').send({path: id});
      expect(res.body.error, 'reload').to.equal(null);
    };
    const tableClasses = (): number => SQLConnection.getEntries().filter(e => e.name === 'CleanUpNote').length;

    after(async () => {
      await agents[admin.name].post(Config.Server.apiPath + '/admin/extensions/delete').send({path: id});
    });

    const getClientModule = () => agents[admin.name].get(Config.Server.apiPath + '/extension/' + id + '/ui/files/client.js');
    const getClientAsset = () => agents[admin.name].get(Config.Server.apiPath + '/extension/' + id + '/ui/files/assets/style.css');

    it('should keep one entity class of a table across reloads and remove it when the extension is switched off', async () => {
      writeExtension();
      await reload();
      await reload();
      expect((await getClientModule()).status).to.equal(200);
      expect((await getClientAsset()).status).to.equal(200);

      expect(tableClasses()).to.equal(1);
      const conn = await SQLConnection.getConnection();
      expect(conn.entityMetadatas.filter(m => m.tableName === 'clean_up_note')).to.have.length(1);
      const res = await agents[admin.name].post(Config.Server.apiPath + '/extension/' + id + '/note').send({});
      expect(res.body.error).to.equal(null);
      expect(res.body.result).to.equal(1);

      await saveExtensionSettings(id, {enabled: false});
      expect(isLoaded(id)).to.be.false;
      expect(tableClasses()).to.equal(0);
      expect((await getClientModule()).status, 'the client module of a switched off extension').to.equal(404);
      expect((await getClientAsset()).status, 'the client assets of a switched off extension').to.equal(404);

      // switched on again: the table and its row are still there
      await saveExtensionSettings(id, {enabled: true});
      expect(tableClasses()).to.equal(1);
      const again = await agents[admin.name].post(Config.Server.apiPath + '/extension/' + id + '/note').send({});
      expect(again.body.error).to.equal(null);
      expect(again.body.result).to.equal(2);
    });
  });
});
