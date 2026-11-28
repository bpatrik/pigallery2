import {expect} from 'chai';
import express from 'express';
import * as http from 'node:http';
import * as path from 'node:path';
import {AddressInfo} from 'node:net';
import {ExpressRouterWrapper} from '../../../../../src/backend/model/extension/ExpressRouterWrapper';
import {ILogger} from '../../../../../src/backend/Logger';
import {UserRoles} from '../../../../../src/common/entities/UserDTO';
import {TestHelper} from '../../../../TestHelper';
import {ObjectManagers} from '../../../../../src/backend/model/ObjectManagers';
import {Config} from '../../../../../src/common/config/private/Config';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const after: any;
declare const beforeEach: any;
declare const it: any;


describe('ExpressRouterWrapper', () => {
  before(TestHelper.resetConfig);

  const errors: string[] = [];
  const logger: ILogger = {
    silly: () => undefined,
    debug: () => undefined,
    verbose: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: (...args) => {
      errors.push(args.join(' '));
    },
  };

  let api: ExpressRouterWrapper;
  let server: http.Server;
  let port: number;

  before(async () => {
    const router = express.Router();
    api = new ExpressRouterWrapper(router, 'test-ext', logger);
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.session = {context: {user: {name: 'admin', role: UserRoles.Admin}}} as express.Request['session'];
      next();
    });
    app.use(router);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', () => resolve()));
    port = (server.address() as AddressInfo).port;
  });

  after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  beforeEach(() => {
    errors.length = 0;
  });

  const request = (method: string, path: string, body?: unknown): Promise<{ status: number, json: any }> =>
    new Promise((resolve, reject) => {
      const req = http.request({host: '127.0.0.1', port, method, path, agent: false,
        headers: body ? {'Content-Type': 'application/json'} : {}}, (res) => {
        let text = '';
        res.on('data', (c) => text += c);
        res.on('end', () => resolve({status: res.statusCode!, json: text.startsWith('{') ? JSON.parse(text) : null}));
      });
      req.on('error', reject);
      if (body) {
        req.write(JSON.stringify(body));
      }
      req.end();
    });

  it('should register Express 5 paths', async () => {
    api.get.jsonResponse(['/item/:id'], null!, (params) => ({id: params!['id']}));
    api.get.jsonResponse(['/files/*path'], null!, (params) => ({path: params!['path']}));
    api.get.jsonResponse(['/opt{/:name}'], null!, (params) => ({name: params!['name'] ?? null}));

    expect((await request('GET', '/test-ext/item/%C3%A1rv%C3%ADz')).json.result).to.deep.equal({id: 'árvíz'});
    expect((await request('GET', '/test-ext/files/a/b%2Fc.jpg')).json.result).to.deep.equal({path: ['a', 'b/c.jpg']});
    expect((await request('GET', '/test-ext/opt')).json.result).to.deep.equal({name: null});
    expect((await request('GET', '/test-ext/opt/x')).json.result).to.deep.equal({name: 'x'});
    expect(errors).to.deep.equal([]);
  });

  it('should reject the Express 4 path syntax at compile time', () => {
    const noop = (): null => null;
    // @ts-expect-error optional param
    expect(() => api.get.jsonResponse(['/old/:id?'], null, noop)).to.not.throw();
    // @ts-expect-error regex param
    expect(() => api.get.jsonResponse(['/old/:id(\\d+)'], null, noop)).to.not.throw();
    // @ts-expect-error unnamed wildcard
    expect(() => api.get.rawMiddleware(['/old/*'], null, noop)).to.not.throw();
    // @ts-expect-error unnamed wildcard in the middle
    expect(() => api.post.mediaJsonResponse(['/ok', '/old/*/x'], null, false, noop)).to.not.throw();
  });

  it('should log and skip paths that Express 5 can not parse', async () => {
    // not literals, so only the runtime check sees them
    const oldPaths: string[] = ['/legacy/*'];
    const mixed: string[] = ['/mixed', '/mixed/:id?'];
    const ok: string[] = ['/still-ok'];

    expect(() => api.get.jsonResponse(oldPaths, null!, () => 'legacy')).to.not.throw();
    expect(() => api.get.jsonResponse(mixed, null!, () => 'mixed')).to.not.throw();
    expect(() => api.get.jsonResponse(ok, null!, () => 'ok')).to.not.throw();

    expect(errors).to.have.lengthOf(2);
    expect(errors[0]).to.contain('/legacy/*').and.to.contain('Express 5');
    expect(errors[1]).to.contain('/mixed/:id?');
    // a skipped route is not reachable at all
    expect((await request('GET', '/test-ext/legacy/a')).status).to.equal(404);
    expect((await request('GET', '/test-ext/mixed')).status).to.equal(404);
    expect((await request('GET', '/test-ext/still-ok')).json.result).to.equal('ok');
  });

  it('should pass an empty body to the callback without a JSON body', async () => {
    api.get.jsonResponse(['/body'], null!, (params, body) => ({body}));
    api.post.jsonResponse(['/body'], null!, (params, body) => ({body}));

    expect((await request('GET', '/test-ext/body')).json.result).to.deep.equal({body: {}});
    expect((await request('POST', '/test-ext/body', {a: 'á'})).json.result).to.deep.equal({body: {a: 'á'}});
  });

  describe('mediaMiddleware', () => {
    const checked: string[] = [];
    let allowed: (mediaPath: string) => boolean;
    interface Managers {
      UserManager: unknown;
      SessionManager: unknown;
      GalleryManager: unknown;
    }
    let origManagers: Managers;
    let origAuthRequired: boolean;

    before(() => {
      const om = ObjectManagers.getInstance() as unknown as Managers;
      origManagers = {UserManager: om.UserManager, SessionManager: om.SessionManager, GalleryManager: om.GalleryManager};
      origAuthRequired = Config.Users.authenticationRequired;
      Config.Users.authenticationRequired = false;
      om.UserManager = {getUnAuthenticatedUser: () => ({name: 'guest', role: UserRoles.User})};
      om.SessionManager = {buildContext: async (user: unknown) => ({user})};
      om.GalleryManager = {
        authoriseMedia: async (_ctx: unknown, mediaPath: string) => {
          checked.push(mediaPath);
          return allowed(mediaPath);
        }
      };
    });

    after(() => {
      Object.assign(ObjectManagers.getInstance(), origManagers);
      Config.Users.authenticationRequired = origAuthRequired;
    });

    beforeEach(() => {
      checked.length = 0;
      allowed = () => true;
    });

    const send = (req: express.Request, res: express.Response) => {
      res.json({mediaPath: req.params['mediaPath'], file: req.params['file'] ?? null});
    };

    it('should run the middleware for a media the user may see', async () => {
      api.get.mediaMiddleware(['/preview/*mediaPath', '/sub/*mediaPath/:file'], UserRoles.User, send);

      expect((await request('GET', '/test-ext/preview/a/b%2Fc.mp4')).json)
        .to.deep.equal({mediaPath: path.join('a', 'b', 'c.mp4'), file: null});
      expect((await request('GET', '/test-ext/sub/%C3%A1/v.mp4/en.vtt')).json)
        .to.deep.equal({mediaPath: path.join('á', 'v.mp4'), file: 'en.vtt'});
      expect(checked).to.deep.equal([path.join('a', 'b', 'c.mp4'), path.join('á', 'v.mp4')]);
      expect(errors).to.deep.equal([]);
    });

    it('should answer 404 for a media the user may not see', async () => {
      api.get.mediaMiddleware(['/denied/*mediaPath'], UserRoles.User, send);
      allowed = () => false;

      const res = await request('GET', '/test-ext/denied/secret/v.mp4');
      expect(res.status).to.equal(404);
      expect(res.json).to.equal(null);
      expect(checked).to.deep.equal([path.join('secret', 'v.mp4')]);
    });

    it('should not run the middleware for a user below the role', async () => {
      let ran = false;
      api.get.mediaMiddleware(['/admin-only/*mediaPath'], UserRoles.Admin, () => {
        ran = true;
      });

      expect((await request('GET', '/test-ext/admin-only/v.mp4')).status).to.not.equal(200);
      expect(ran).to.equal(false);
      expect(checked).to.deep.equal([]);
    });

    it('should reject a media path that leaves the gallery folder', async () => {
      api.get.mediaMiddleware(['/escape/*mediaPath'], UserRoles.User, send);

      expect((await request('GET', '/test-ext/escape/..%2F..%2Fetc%2Fpasswd')).status).to.not.equal(200);
      expect(checked).to.deep.equal([]);
    });

    it('should reject a media route without *mediaPath at compile time', () => {
      // @ts-expect-error no *mediaPath wildcard
      expect(() => api.get.mediaMiddleware(['/no-media/:id'], UserRoles.User, send)).to.not.throw();
      // @ts-expect-error Express 4 syntax is still rejected
      expect(() => api.get.mediaMiddleware(['/old/*mediaPath/:id?'], UserRoles.User, send)).to.not.throw();
    });

    it('should log and skip a media route without a role or a *mediaPath', async () => {
      // not literals, so only the runtime check sees them
      const noWildcard: string[] = ['/no-wildcard/*path'];
      const oneWithout: string[] = ['/half/*mediaPath', '/half-other/:id'];
      const publicPaths: string[] = ['/public/*mediaPath'];

      api.get.mediaMiddleware(noWildcard, UserRoles.User, send);
      api.get.mediaMiddleware(oneWithout, UserRoles.User, send);
      api.get.mediaMiddleware(publicPaths, null!, send);

      expect(errors).to.have.lengthOf(3);
      expect(errors[0]).to.contain('/no-wildcard/*path').and.to.contain('*mediaPath');
      expect(errors[1]).to.contain('/half-other/:id');
      expect(errors[2]).to.contain('/public/*mediaPath').and.to.contain('minRole');
      expect((await request('GET', '/test-ext/no-wildcard/v.mp4')).status).to.equal(404);
      expect((await request('GET', '/test-ext/half/v.mp4')).status).to.equal(404);
      expect((await request('GET', '/test-ext/public/v.mp4')).status).to.equal(404);
      expect(checked).to.deep.equal([]);
    });
  });
});
