import {ReIndexingSensitivity} from '../../../../src/common/config/Enums';
import {Config} from '../../../../src/common/config/private/Config';
import {Server} from '../../../../src/backend/server';
import * as path from 'node:path';
import * as chai from 'chai';
import {expect} from 'chai';
import {SuperAgentStatic} from 'superagent';
import {ProjectPath} from '../../../../src/backend/ProjectPath';
import {DBTestHelper} from '../../DBTestHelper';
import {TestHelper} from '../../../TestHelper';
import {default as chaiHttp, request} from 'chai-http';
import {ErrorCodes} from '../../../../src/common/entities/Error';
import {UserRoles} from '../../../../src/common/entities/UserDTO';
import {ORSearchQuery, SearchQueryDTO, SearchQueryTypes, TextSearch, TextSearchQueryMatchTypes} from '../../../../src/common/entities/SearchQueryDTO';
import AdmZip from 'adm-zip';
import * as fs from 'node:fs';
import {ObjectManagers} from '../../../../src/backend/model/ObjectManagers';

process.env['NODE_ENV'] = 'test';
chai.should();
chai.use(chaiHttp);

// to help WebStorm to handle the test cases
declare let describe: any;
declare const it: any;
declare global {
  export interface Object {
    should: Chai.Assertion;
  }
}

const tmpDescribe = describe;
describe = DBTestHelper.describe({sqlite: true});

describe('GalleryRouter', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;

  let server: Server;
  const setUp = async () => {
    await sqlHelper.initDB();
    Config.Users.authenticationRequired = false;
    Config.Media.Video.enabled = true;
    Config.Media.folder = path.join(__dirname, '../../assets');
    Config.Media.tempFolder = TestHelper.TMP_DIR;
    ProjectPath.reset();
    server = new Server(false);
    await server.onStarted.wait();
  };
  const tearDown = async () => {
    await sqlHelper.clearDB();
  };


  describe('/GET /api/gallery/content/', async () => {

    beforeEach(setUp);
    afterEach(tearDown);

    it('should load gallery', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/');

      (result.should as any).have.status(200);
      expect(result.body.error).to.be.equal(null);
      expect(result.body.result).to.not.be.equal(null);
      expect(result.body.result.directory).to.not.be.equal(null);
    });

    it('should load gallery twice (to force loading form db)', async () => {
      Config.Indexing.reIndexingSensitivity = ReIndexingSensitivity.low;
      const _ = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/orientation');

      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/orientation');

      (result.should as any).have.status(200);
      expect(result.body.error).to.be.equal(null);
      expect(result.body.result).to.not.be.equal(null);
      expect(result.body.result.directory).to.not.be.equal(null);
    });


  });

  describe('express uri parsing', async () => {


    beforeEach(setUp);
    afterEach(tearDown);

    it('express should parse path orientation/JPEG', async () => {
      Config.Indexing.reIndexingSensitivity = ReIndexingSensitivity.low;
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/orientation/JPEG');


      (result.should as any).have.status(404);
    });


    it('express should parse path orientation encoded', async () => {
      Config.Indexing.reIndexingSensitivity = ReIndexingSensitivity.low;
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/' + encodeURIComponent('orientation'));


      (result.should as any).have.status(200);
      expect(result.body.error).to.be.equal(null);
      expect(result.body.result).to.not.be.equal(null);
      expect(result.body.result.directory).to.not.be.equal(null);
    });

    it('express should parse path orientation/JPEG encoded', async () => {
      Config.Indexing.reIndexingSensitivity = ReIndexingSensitivity.low;
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/' + encodeURIComponent('orientation/JPEG'));


      (result.should as any).have.status(404);
    });


  });

  describe('/GET /api/gallery/content/video.mp4/bestFit', async () => {

    beforeEach(setUp);
    afterEach(tearDown);

    it('should get video without transcoding', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/video.mp4/bestFit');

      (result.should as any).have.status(200);
      expect(result.body).to.be.instanceof(Buffer);
    });


  });

  describe('/GET /api/gallery//', async () => {

    beforeEach(setUp);
    afterEach(tearDown);

    it('should list root directory even with double slash', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery//');

      (result.should as any).have.status(200);
      expect(result.body.error).to.be.equal(null);
      expect(result.body.result).to.not.be.equal(null);
      expect(result.body.result.directory).to.not.be.equal(null);
    });
  });

  describe('/GET raw video, icon and thumbnail', async () => {

    beforeEach(setUp);
    afterEach(tearDown);

    it('should get raw video', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/video.mp4');

      (result.should as any).have.status(200);
      expect(result.body).to.be.instanceof(Buffer);
    });

    // CUJ 15: browsers (Safari always, others for seeking) ask for a video in ranges
    it('should serve a range of the raw video with 206 and Content-Range', async () => {
      const size = fs.statSync(path.join(__dirname, '../../assets/video.mp4')).size;
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/video.mp4')
        .set('Range', 'bytes=0-99');

      (result.should as any).have.status(206);
      expect(result.header['accept-ranges']).to.equal('bytes');
      expect(result.header['content-range']).to.equal('bytes 0-99/' + size);
      expect(Number(result.header['content-length'])).to.equal(100);
    });

    it('should serve a range from the middle of the bestFit video (seeking)', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/video.mp4/bestFit')
        .set('Range', 'bytes=100-');

      (result.should as any).have.status(206);
      expect(result.header['content-range']).to.match(/^bytes 100-\d+\/\d+$/);
    });

    it('should answer 416 to a range past the end of the video', async () => {
      const size = fs.statSync(path.join(__dirname, '../../assets/video.mp4')).size;
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/video.mp4')
        .set('Range', 'bytes=' + (size + 10) + '-');

      (result.should as any).have.status(416);
      expect(result.header['content-range']).to.equal('bytes */' + size);
    });

    it('should get video icon', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/video.mp4/icon');

      (result.should as any).have.status(200);
      expect(result.body).to.be.instanceof(Buffer);
    });

    it('should get video thumbnail (size 240)', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/video.mp4/240');

      (result.should as any).have.status(200);
      expect(result.body).to.be.instanceof(Buffer);
    });
  });

  describe('negative paths for non-existent media/meta', async () => {

    beforeEach(setUp);
    afterEach(tearDown);

    it('should return PATH_ERROR for non-existent video (raw)', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/nonexistent.mp4');

      (result.should as any).have.status(404);
      expect(result.body.error).to.not.be.equal(null);
      expect(result.body.result).to.be.equal(null);
      expect(result.body.error.code).to.be.equal(ErrorCodes.PATH_ERROR);
    });

    it('should return PATH_ERROR for non-existent video icon', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/nonexistent.mp4/icon');

      (result.should as any).have.status(404);
      expect(result.body.error).to.not.be.equal(null);
      expect(result.body.result).to.be.equal(null);
      expect(result.body.error.code).to.be.equal(ErrorCodes.PATH_ERROR);
    });

    it('should return PATH_ERROR for non-existent meta file (gpx)', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/nonexistent.gpx');

      (result.should as any).have.status(404);
      expect(result.body.error).to.not.be.equal(null);
      expect(result.body.result).to.be.equal(null);
      expect(result.body.error.code).to.be.equal(ErrorCodes.PATH_ERROR);
    });

    it('should return PATH_ERROR for non-existent meta file bestFit (gpx)', async () => {
      const result = await (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/content/nonexistent.gpx/bestFit');

      (result.should as any).have.status(404);
      expect(result.body.error).to.not.be.equal(null);
      expect(result.body.result).to.be.equal(null);
      expect(result.body.error.code).to.be.equal(ErrorCodes.PATH_ERROR);
    });
  });

  describe('Cache-Control', async () => {

    beforeEach(setUp);
    afterEach(tearDown);

    const get = (url: string) => (request.execute(server.Server) as SuperAgentStatic)
      .get(Config.Server.apiPath + url);

    it('should cache photos and thumbnails for a day', async () => {
      const photo = await get('/gallery/content/wild-1-small.jpg');
      (photo.should as any).have.status(200);
      expect(photo.headers['cache-control']).to.equal('private, max-age=86400');

      const thumbnail = await get('/gallery/content/wild-1-small.jpg/240');
      (thumbnail.should as any).have.status(200);
      expect(thumbnail.headers['cache-control']).to.equal('private, max-age=86400');
    });

    it('should revalidate bestFit video', async () => {
      const result = await get('/gallery/content/video.mp4/bestFit');
      (result.should as any).have.status(200);
      expect(result.headers['cache-control']).to.equal('private, no-cache');
      expect(result.headers['etag']).to.be.a('string');
    });

    it('should not store random photo', async () => {
      // the content request would save the folder in the background, the random query needs it in the DB
      await ObjectManagers.getInstance().IndexingManager.indexDirectory('.', true);
      const result = await get('/gallery/random/' + encodeURIComponent(JSON.stringify({type: SearchQueryTypes.any_text, value: 'wild'})));
      (result.should as any).have.status(200);
      expect(result.headers['content-type']).to.equal('image/jpeg');
      expect(result.headers['cache-control']).to.equal('no-store');
    });
  });

  // opened with their direct link, the files of the gallery are pages of the app's own origin
  describe('scripts in the served files', async () => {

    const mediaFolder = path.join(TestHelper.TMP_DIR, 'scripts');

    beforeEach(async () => {
      await setUp();
      await fs.promises.mkdir(mediaFolder, {recursive: true});
      for (const name of ['drawing.svg', 'track.gpx', 'notes.md']) {
        await fs.promises.writeFile(path.join(mediaFolder, name), '<svg xmlns="http://www.w3.org/2000/svg"/>');
      }
      await fs.promises.copyFile(path.join(__dirname, '../../assets/wild-1-small.jpg'), path.join(mediaFolder, 'photo.jpg'));
      await fs.promises.copyFile(path.join(__dirname, '../../assets/video.mp4'), path.join(mediaFolder, 'video.mp4'));
      Config.Media.folder = mediaFolder;
      ProjectPath.reset();
    });
    afterEach(async () => {
      await tearDown();
      await fs.promises.rm(mediaFolder, {recursive: true, force: true});
    });

    const get = (url: string, headers: Record<string, string> = {}) => (request.execute(server.Server) as SuperAgentStatic)
      .get(Config.Server.apiPath + '/gallery/content/' + url).set(headers);

    const expectNoScripts = (headers: Record<string, string>, message: string): void => {
      expect(headers['content-security-policy'], message).to.equal('sandbox allow-same-origin');
      expect(headers['x-content-type-options'], message).to.equal('nosniff');
    };

    for (const [name, type] of [
      ['drawing.svg', 'image/svg+xml'],
      ['track.gpx', 'application/gpx+xml'],
      ['notes.md', 'text/markdown; charset=utf-8'],
      ['photo.jpg', 'image/jpeg'],
      ['video.mp4', 'video/mp4']
    ]) {
      it('should not let scripts run in ' + name, async () => {
        const result = await get(name);
        (result.should as any).have.status(200);
        expect(result.headers['content-type']).to.equal(type);
        expect(result.headers['cache-control']).to.equal('private, max-age=86400');
        expectNoScripts(result.headers, name);
      });
    }

    it('should not let scripts run in a bestFit file', async () => {
      for (const name of ['track.gpx', 'video.mp4']) {
        const result = await get(name + '/bestFit');
        (result.should as any).have.status(200);
        expectNoScripts(result.headers, name);
      }
    });

    it('should keep the headers on a revalidated file and on a range', async () => {
      const etag = (await get('drawing.svg')).headers['etag'];
      const notModified = await get('drawing.svg', {'If-None-Match': etag}).ok(() => true);
      (notModified.should as any).have.status(304);
      expectNoScripts(notModified.headers, '304');

      const range = await get('video.mp4', {Range: 'bytes=0-99'});
      (range.should as any).have.status(206);
      expectNoScripts(range.headers, '206');
    });
  });

  describe('/GET /api/gallery/zip/', async () => {

    beforeEach(setUp);
    afterEach(tearDown);

    const getZip = async (query: SearchQueryDTO): Promise<{ status: number, headers: Record<string, string>, body: Buffer }> =>
      (request.execute(server.Server) as SuperAgentStatic)
        .get(Config.Server.apiPath + '/gallery/zip/' + encodeURIComponent(JSON.stringify(query)))
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });

    it('should zip the search result with unique file names', async () => {
      // the search needs the folders in the DB
      await ObjectManagers.getInstance().IndexingManager.indexDirectory('.', true);
      await ObjectManagers.getInstance().IndexingManager.indexDirectory('sidecar', true);

      const result = await getZip({
        type: SearchQueryTypes.OR,
        list: [
          {type: SearchQueryTypes.file_name, value: 'Chars'} as TextSearch,
          {type: SearchQueryTypes.file_name, value: 'öüóőúéáű'} as TextSearch
        ]
      } as ORSearchQuery);

      (result.should as any).have.status(200);
      expect(result.headers['content-type']).to.equal('application/zip');
      expect(result.headers['content-disposition']).to.equal('attachment; filename=SearchResults.zip');

      const entries = new AdmZip(result.body).getEntries();
      expect(entries.map(e => e.entryName).sort()).to.deep.equal([
        'Chars.jpg', 'Chars_2.jpg', 'Chars_exiftool.jpg', 'Chars_exiftool_2.jpg', 'test image öüóőúéáű-.,.jpg'
      ]);
      const assets = path.join(__dirname, '../../assets');
      const sources = ['Chars.jpg', 'Chars_exiftool.jpg', 'sidecar/Chars.jpg', 'sidecar/Chars_exiftool.jpg', 'test image öüóőúéáű-.,.jpg']
        .map(f => fs.readFileSync(path.join(assets, f)));
      for (const e of entries) {
        expect(sources.some(s => s.equals(e.getData())), e.entryName).to.be.true;
      }
    });

    it('should name the zip of the root folder after the gallery', async () => {
      await ObjectManagers.getInstance().IndexingManager.indexDirectory('.', true);

      // the root folder, as the navbar sends it
      const result = await getZip({
        type: SearchQueryTypes.directory,
        matchType: TextSearchQueryMatchTypes.exact_match,
        value: '.'
      } as TextSearch);

      (result.should as any).have.status(200);
      expect(result.headers['content-disposition']).to.equal('attachment; filename="' + Config.Server.applicationTitle + '.zip"');
    });

    it('should not zip an empty search result', async () => {
      await ObjectManagers.getInstance().IndexingManager.indexDirectory('.', true);
      const result = await getZip({type: SearchQueryTypes.file_name, value: 'no_such_file'} as TextSearch);
      expect(result.headers['content-type']).to.contain('application/json');
      expect(JSON.parse(result.body.toString('utf8')).error.code).to.equal(ErrorCodes.INPUT_ERROR);
    });
  });

  describe('role based access', async () => {

    beforeEach(setUp);
    afterEach(async () => {
      Config.Users.unAuthenticatedUserRole = UserRoles.Admin;
      await tearDown();
    });

    const get = (url: string) => (request.execute(server.Server) as SuperAgentStatic)
      .get(Config.Server.apiPath + url);

    it('LimitedGuest should not use autocomplete', async () => {
      Config.Users.unAuthenticatedUserRole = UserRoles.LimitedGuest;
      const result = await get('/autocomplete/a');
      (result.should as any).have.status(403);
    });

    it('Guest should use autocomplete', async () => {
      Config.Users.unAuthenticatedUserRole = UserRoles.Guest;
      const result = await get('/autocomplete/a');
      (result.should as any).have.status(200);
    });

    it('Guest should not see notifications', async () => {
      Config.Users.unAuthenticatedUserRole = UserRoles.Guest;
      const result = await get('/notifications');
      (result.should as any).have.status(403);
    });

    it('User should see notifications', async () => {
      Config.Users.unAuthenticatedUserRole = UserRoles.User;
      const result = await get('/notifications');
      (result.should as any).have.status(200);
    });
  });

});
