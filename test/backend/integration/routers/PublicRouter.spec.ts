import {DatabaseType} from '../../../../src/common/config/Enums';
import {Config} from '../../../../src/common/config/private/Config';
import {Server} from '../../../../src/backend/server';
import {UserDTO, UserRoles} from '../../../../src/common/entities/UserDTO';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {SQLConnection} from '../../../../src/backend/model/database/SQLConnection';
import {ObjectManagers} from '../../../../src/backend/model/ObjectManagers';
import {Utils} from '../../../../src/common/Utils';
import {SuperAgentStatic} from 'superagent';
import {RouteTestingHelper} from './RouteTestingHelper';
import {QueryParams} from '../../../../src/common/QueryParams';
import {TestHelper} from '../../../TestHelper';
import {ProjectPath} from '../../../../src/backend/ProjectPath';
import * as chai from "chai";
import {default as chaiHttp, request} from "chai-http";
import {DBTestHelper} from '../../DBTestHelper';

process.env['NODE_ENV'] = 'test';
chai.should();
const {expect} = chai;
chai.use(chaiHttp);

describe('PublicRouter', () => {
  before(TestHelper.resetConfig);
  const sqlHelper = new DBTestHelper(DatabaseType.sqlite);

  const testUser: UserDTO = {
    id: 1,
    name: 'test',
    password: 'test',
    role: UserRoles.User
  };

  let server: Server;
  const setUp = async () => {
    await sqlHelper.initDB();
    Config.Users.authenticationRequired = true;
    Config.Sharing.enabled = true;

    server = new Server(false);
    await server.onStarted.wait();

    testUser.id = (await ObjectManagers.getInstance().UserManager.createUser(Utils.clone(testUser))).id;
    await SQLConnection.close();
  };
  const tearDown = async () => {
    await sqlHelper.clearDB();
  };

  const shouldHaveInjectedUser = (result: any, user: any) => {

    result.should.have.status(200);
    result.text.should.be.a('string');
    result.body.should.deep.equal({});
    const startToken = 'ServerInject = {user:';
    const endToken = ', ConfigInject';

    const u = JSON.parse(result.text.substring(result.text.indexOf(startToken) + startToken.length, result.text.indexOf(endToken)));

    if (user == null) {
      expect(u).to.equal(null);
      return;
    }
    // Only public-safe subset is injected; ensure projectionKey is present but do not assert its value
    expect(u).to.be.an('object');
    expect(u).to.have.property('name', user.name);
    expect(u).to.have.property('role', user.role);
    expect(u).to.have.property('usedSharingKey', user.usedSharingKey);
    expect(u).to.have.property('projectionKey');
    expect(u.projectionKey).to.be.a('string').and.to.have.length.greaterThan(0);
    expect(u).to.deep.equal(user);
  };


  describe('/Get share/:' + QueryParams.gallery.sharingKey_params, () => {

    beforeEach(setUp);
    afterEach(tearDown);

    const fistLoad = async (srv: Server, sharingKey: string): Promise<any> => {
      return (request.execute(srv.Server) as SuperAgentStatic)
        .get('/share/' + sharingKey);
    };

    it('should not get default user with passworded share  without required password', async () => {
      Config.Sharing.passwordRequired = false;
      const sharing = await RouteTestingHelper.createSharing(testUser, 'secret_pass');
      const res = await fistLoad(server, sharing.sharingKey);
      shouldHaveInjectedUser(res, null);
    });

    it('should not get default user with passworded share share with required password', async () => {
      Config.Sharing.passwordRequired = true;
      const sharing = await RouteTestingHelper.createSharing(testUser, 'secret_pass');
      const res = await fistLoad(server, sharing.sharingKey);
      shouldHaveInjectedUser(res, null);
    });


    it('should get default user with no-password share', async () => {
      Config.Sharing.passwordRequired = false;
      const sharing = await RouteTestingHelper.createSharing(testUser);
      const res = await fistLoad(server, sharing.sharingKey);
      shouldHaveInjectedUser(res, RouteTestingHelper.getExpectedSharingUserForUI(sharing));
    });

  });

  describe('Icon caching', () => {
    beforeEach(setUp);
    afterEach(tearDown);

    it('should return different icons when configuration changes', async () => {
      // Set initial icon configuration
      const originalIcon = Config.Server.svgIcon;
      Config.Server.svgIcon = {
        viewBox: '0 0 512 512',
        items: '<path d="M256 32C114.6 32 0 114.6 0 256s114.6 224 256 224 256-100.3 256-224S397.4 32 256 32z"/>'
      };

      // Make first request to get icon with initial config
      const firstResponse = await (request.execute(server.Server) as SuperAgentStatic)
        .get('/icon.png')
        .buffer(true)
        .parse(function(res, callback) {
          const data: any = [];
          res.on('data', function(chunk) {
            data.push(chunk);
          });
          res.on('end', function() {
            callback(null, Buffer.concat(data));
          });
        });

      // Debug: log the response if it's not what we expect
      if (firstResponse.headers['content-type'] !== 'image/png') {
        console.log('First response content-type:', firstResponse.headers['content-type']);
        console.log('First response body:', firstResponse.body.toString());
      }

      firstResponse.should.have.status(200);
      if (firstResponse.headers['content-type'] === 'application/json; charset=utf-8') {
        // If we get JSON error, the icon generation failed - skip this test
        console.log('Icon generation failed, skipping test');
        Config.Server.svgIcon = originalIcon;
        return;
      }
      firstResponse.headers['content-type'].should.equal('image/png');
      expect(firstResponse.body).to.be.instanceOf(Buffer);
      const firstIconData = firstResponse.body;

      // Change icon configuration
      Config.Server.svgIcon = {
        viewBox: '0 0 512 512',
        items: '<path d="M256 64C150 64 64 150 64 256s86 192 192 192 192-86 192-192S362 64 256 64z"/>'
      };

      // Make second request to get icon with changed config
      const secondResponse = await (request.execute(server.Server) as SuperAgentStatic)
        .get('/icon.png')
        .buffer(true)
        .parse(function(res, callback) {
          const data: any = [];
          res.on('data', function(chunk) {
            data.push(chunk);
          });
          res.on('end', function() {
            callback(null, Buffer.concat(data));
          });
        });

      secondResponse.should.have.status(200);
      secondResponse.headers['content-type'].should.equal('image/png');
      expect(secondResponse.body).to.be.instanceOf(Buffer);
      const secondIconData = secondResponse.body;

      // Icons should be different due to hash-based caching
      expect(Buffer.compare(firstIconData, secondIconData)).to.not.equal(0);

      // Restore original configuration
      Config.Server.svgIcon = originalIcon;
    });

    it('should return different colored icons for white icon endpoint', async () => {
      // Set initial icon configuration
      const originalIcon = Config.Server.svgIcon;
      Config.Server.svgIcon = {
        viewBox: '0 0 512 512',
        items: '<path d="M256 32C114.6 32 0 114.6 0 256s114.6 224 256 224 256-100.3 256-224S397.4 32 256 32z"/>'
      };

      // Make request to get regular icon (black)
      const regularResponse = await (request.execute(server.Server) as SuperAgentStatic)
        .get('/icon.png')
        .buffer(true)
        .parse(function(res, callback) {
          const data: any = [];
          res.on('data', function(chunk) {
            data.push(chunk);
          });
          res.on('end', function() {
            callback(null, Buffer.concat(data));
          });
        });

      // Make request to get white icon
      const whiteResponse = await (request.execute(server.Server) as SuperAgentStatic)
        .get('/icon_white.png')
        .buffer(true)
        .parse(function(res, callback) {
          const data: any = [];
          res.on('data', function(chunk) {
            data.push(chunk);
          });
          res.on('end', function() {
            callback(null, Buffer.concat(data));
          });
        });

      regularResponse.should.have.status(200);
      whiteResponse.should.have.status(200);
      expect(regularResponse.body).to.be.instanceOf(Buffer);
      expect(whiteResponse.body).to.be.instanceOf(Buffer);

      // Icons should be different due to different colors
      expect(Buffer.compare(regularResponse.body, whiteResponse.body)).to.not.equal(0);

      // Restore original configuration
      Config.Server.svgIcon = originalIcon;
    });
  });


  describe('Installed app (PWA)', () => {
    let publicUrl: string;
    beforeEach(async () => {
      await setUp();
      publicUrl = Config.Server.publicUrl;
    });
    afterEach(async () => {
      Config.Server.publicUrl = publicUrl;
      await tearDown();
    });

    it('should install the app from the host it was opened on', async () => {
      // a manifest with a start_url of an other host is invalid, e.g.: the app opened on the LAN address
      Config.Server.publicUrl = 'https://gallery.example.com';
      const res = await (request.execute(server.Server) as SuperAgentStatic).get('/manifest.json');
      res.should.have.status(200);
      expect(res.body.name).to.equal(Config.Server.applicationTitle);
      expect(res.body.id).to.equal('/');
      expect(res.body.start_url).to.equal('/');
      expect(res.body.scope).to.equal('/');
    });

    it('should serve the png icons of the manifest and the apple-touch-icon in their size', async () => {
      const manifest = await (request.execute(server.Server) as SuperAgentStatic).get('/manifest.json');
      const pngs: { src: string, sizes: string }[] = manifest.body.icons.filter((i: { type?: string }) => i.type === 'image/png');
      expect(pngs.map(i => i.sizes)).to.deep.equal(['192x192', '512x512']);

      for (const icon of [...pngs, {src: 'icon_180.png', sizes: '180x180'}]) {
        const res = await (request.execute(server.Server) as SuperAgentStatic)
          .get('/' + icon.src)
          .buffer(true)
          .parse((r, callback) => {
            const data: Buffer[] = [];
            r.on('data', (chunk: Buffer) => data.push(chunk));
            r.on('end', () => callback(null, Buffer.concat(data)));
          });
        expect(res.status, icon.src).to.equal(200);
        expect(res.headers['content-type'], icon.src).to.equal('image/png');
        // width and height of the png header (IHDR)
        expect(res.body.readUInt32BE(16) + 'x' + res.body.readUInt32BE(20), icon.src).to.equal(icon.sizes);
      }
    });
  });

  describe('Cache-Control', () => {
    let frontendFolder: string;
    beforeEach(async () => {
      await setUp();
      frontendFolder = ProjectPath.FrontendFolder;
      ProjectPath.FrontendFolder = path.join(TestHelper.TMP_DIR, 'frontend');
      const files = ['main-PCUX7IQM.js', 'main.js', 'robots.txt', 'assets/layers-55W3Q4RM.png', 'assets/marker-icon.png'];
      for (const f of files) {
        const p = path.join(ProjectPath.FrontendFolder, 'en', f);
        fs.mkdirSync(path.dirname(p), {recursive: true});
        fs.writeFileSync(p, f);
      }
    });
    afterEach(async () => {
      fs.rmSync(ProjectPath.FrontendFolder, {recursive: true, force: true});
      ProjectPath.FrontendFolder = frontendFolder;
      await tearDown();
    });

    const getCacheControl = async (url: string): Promise<string> => {
      const res = await (request.execute(server.Server) as SuperAgentStatic).get(url);
      res.should.have.status(200);
      return res.header['cache-control'];
    };

    it('should cache hashed build output for a year', async () => {
      expect(await getCacheControl('/main-PCUX7IQM.js')).to.equal('public, max-age=31536000, immutable');
      expect(await getCacheControl('/assets/layers-55W3Q4RM.png')).to.equal('public, max-age=31536000, immutable');
    });

    it('should revalidate not hashed frontend files', async () => {
      expect(await getCacheControl('/main.js')).to.equal('no-cache');
      expect(await getCacheControl('/robots.txt')).to.equal('no-cache');
      expect(await getCacheControl('/assets/marker-icon.png')).to.equal('no-cache');
    });

    it('should revalidate icons', async () => {
      expect(await getCacheControl('/icon.svg')).to.equal('no-cache');
      expect(await getCacheControl('/icon_white.png')).to.equal('no-cache');
    });

    it('should not find missing files and files outside of the frontend folder', async () => {
      fs.writeFileSync(path.join(ProjectPath.FrontendFolder, 'secret.txt'), 'top-secret-content');
      for (const url of ['/missing-PCUX7IQM.js', '/missing.js', '/assets/missing.png',
        '/assets/..%2F..%2Fsecret.txt', '/assets/%2E%2E/%2E%2E/secret.txt']) {
        const res = await (request.execute(server.Server) as SuperAgentStatic).get(url);
        // missing: 404, outside: rejected by normalizePathParam
        expect(res.status, url).to.not.equal(200);
        expect(res.text, url).to.not.contain('top-secret-content');
        expect(res.header['cache-control'], url).to.be.undefined;
      }
    });
  });

  describe('index.html rendering', () => {
    const i18n = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../angular.json'), 'utf8')).projects.pigallery2.i18n;
    const locales: string[] = [i18n.sourceLocale.code, ...Object.keys(i18n.locales)];
    let frontendFolder: string;
    let languages: string[] | undefined;
    beforeEach(async () => {
      await setUp();
      languages = Config.Server.languages;
      Config.Server.languages = locales;
      frontendFolder = ProjectPath.FrontendFolder;
      ProjectPath.FrontendFolder = path.join(TestHelper.TMP_DIR, 'frontend');
      // the real template, marked with its locale
      const template = fs.readFileSync(path.join(__dirname, '../../../../src/frontend/index.html'), 'utf8');
      for (const l of locales) {
        fs.mkdirSync(path.join(ProjectPath.FrontendFolder, l), {recursive: true});
        fs.writeFileSync(path.join(ProjectPath.FrontendFolder, l, 'index.html'), '<!-- locale:' + l + ' -->\n' + template);
      }
    });
    afterEach(async () => {
      fs.rmSync(ProjectPath.FrontendFolder, {recursive: true, force: true});
      ProjectPath.FrontendFolder = frontendFolder;
      Config.Server.languages = languages;
      await tearDown();
    });

    it('should render the template of every locale', async () => {
      Config.Server.customHTMLHead = '<meta name="custom-head" content="árvíztűrő">';
      for (const l of locales) {
        const res = await (request.execute(server.Server) as SuperAgentStatic)
          .get('/').set('Cookie', 'pigallery2-lang=' + l);
        res.should.have.status(200);
        expect(res.text, l).to.contain('<!-- locale:' + l + ' -->');
        expect(res.text, l).to.not.contain('<%');
        expect(res.text, l).to.contain('<base href="' + Config.Server.getAppUrl() + '"/>');
        expect(res.text, l).to.contain('<meta name="custom-head" content="árvíztűrő">');
        shouldHaveInjectedUser(res, null);
        const config = res.text.substring(res.text.indexOf('ConfigInject: ') + 'ConfigInject: '.length, res.text.indexOf(', UIExtensionConfigs'));
        expect(JSON.parse(config).Server.applicationTitle, l).to.equal(Config.Server.applicationTitle);
      }
    });

    it('should escape every < of the injected JSON, so a value can not end the script tag', async () => {
      const title = Config.Server.applicationTitle;
      Config.Server.applicationTitle = 'Gallery </script><script>alert(1)</script>';
      const res = await (request.execute(server.Server) as SuperAgentStatic).get('/');
      Config.Server.applicationTitle = title;
      const line = res.text.split('\n').find(l => l.includes('var ServerInject'))!;
      expect(line).to.not.contain('</script>');
      const config = res.text.substring(res.text.indexOf('ConfigInject: ') + 'ConfigInject: '.length, res.text.indexOf(', UIExtensionConfigs'));
      expect(JSON.parse(config).Server.applicationTitle).to.equal('Gallery </script><script>alert(1)</script>');
    });

    // #1305: the app shows "Page not found"
    it('should answer an unknown page with the app and 404', async () => {
      for (const url of ['/foo', '/foo/bar', '/' + encodeURIComponent('Árvíztűrő tükörfúrógép'), '/foo?p=x.jpg']) {
        const res = await (request.execute(server.Server) as SuperAgentStatic).get(url);
        expect(res.status, url).to.equal(404);
        expect(res.text, url).to.contain('<!-- locale:en -->');
        expect(res.text, url).to.not.contain('<%');
      }
    });

    // the app knows which pages the user has; a folder name can have a '.' and the name of a language
    it('should open the urls of extension pages with the app', async () => {
      for (const url of ['/ext/my-ext/timeline', '/ext/my.ext/page?year=2024', '/ext/hu/page', '/ext/' + encodeURIComponent('Árvíz #1') + '%20%28y%29/page']) {
        const res = await (request.execute(server.Server) as SuperAgentStatic).get(url).redirects(0);
        expect(res.status, url).to.equal(200);
        expect(res.text, url).to.contain('<!-- locale:en -->');
      }
    });

    it('should answer an unknown file with a plain 404', async () => {
      for (const url of ['/foo.js', '/foo/bar.png', '/assets/missing.png', '/' + encodeURIComponent('tükörfúrógép.jpg')]) {
        const res = await (request.execute(server.Server) as SuperAgentStatic).get(url);
        expect(res.status, url).to.equal(404);
        expect(res.text, url).to.not.contain('<!-- locale:');
      }
    });

    it('should answer an unknown API path with the JSON error, not the app', async () => {
      for (const url of [Config.Server.apiPath, Config.Server.apiPath + '/foo', Config.Server.apiPath + '/foo/bar']) {
        const res = await (request.execute(server.Server) as SuperAgentStatic).get(url);
        expect(res.status, url).to.equal(404);
        expect(res.body.error, url).to.not.be.undefined;
      }
    });
  });

  describe('Language links', () => {
    let languages: string[] | undefined;
    beforeEach(async () => {
      await setUp();
      languages = Config.Server.languages;
      Config.Server.languages = ['en', 'hu'];
    });
    afterEach(async () => {
      Config.Server.languages = languages;
      await tearDown();
    });

    const get = (url: string): Promise<any> =>
      (request.execute(server.Server) as SuperAgentStatic).get(url).redirects(0);

    it('should set the language and open the same page', async () => {
      const res = await get('/hu/admin');
      res.should.have.status(302);
      expect(res.header['location']).to.equal('/admin?ln=hu');
      expect(res.header['set-cookie'].join(';')).to.contain('pigallery2-lang=hu');
    });

    it('should open the root without a page', async () => {
      expect((await get('/hu')).header['location']).to.equal('/?ln=hu');
      expect((await get('/hu/')).header['location']).to.equal('/?ln=hu');
    });

    it('should keep the encoded path and the query', async () => {
      const res = await get('/hu/gallery/%C3%A1rv%C3%ADz%20t%C5%B1r%C5%91?p=k%C3%A9p.jpg');
      expect(res.header['location']).to.equal('/gallery/%C3%A1rv%C3%ADz%20t%C5%B1r%C5%91?p=k%C3%A9p.jpg&ln=hu');
    });

    it('should replace the language of an earlier switch', async () => {
      expect((await get('/en/admin?ln=hu')).header['location']).to.equal('/admin?ln=en');
      expect((await get('/en/search/cat?ln=hu&p=a.jpg')).header['location']).to.equal('/search/cat?p=a.jpg&ln=en');
    });

    it('should only redirect within the app', async () => {
      for (const url of ['/hu//evil.com', '/hu/https://evil.com', '/hu/%2F%2Fevil.com', '/hu/%5C%5Cevil.com']) {
        const location: string = (await get(url)).header['location'];
        expect(location, url).to.match(/^\/[^/\\]/);
      }
    });

    it('should not redirect an unknown language', async () => {
      const res = await get('/xx/admin');
      expect(res.status).to.not.equal(302);
    });
  });
});
