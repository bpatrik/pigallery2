import {expect} from 'chai';
import express from 'express';
import * as http from 'node:http';
import {AddressInfo} from 'node:net';
import {ExpressRouterWrapper} from '../../../../../src/backend/model/extension/ExpressRouterWrapper';
import {ILogger} from '../../../../../src/backend/Logger';
import {UserRoles} from '../../../../../src/common/entities/UserDTO';
import {TestHelper} from '../../../../TestHelper';
import {ExtensionError} from '../../../../../src/common/entities/extension/ExtensionError';
import {ErrorCodes} from '../../../../../src/common/entities/Error';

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
    api.get.jsonResponse(['/item/:id'], null, ({params}) => ({id: params['id']}));
    api.get.jsonResponse(['/files/*path'], null, ({params}) => ({path: params['path']}));
    api.get.jsonResponse(['/opt{/:name}'], null, ({params}) => ({name: params['name'] ?? null}));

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
    api.get.jsonResponse(['/body'], null, ({body}) => ({body}));
    api.post.jsonResponse(['/body'], null, ({body}) => ({body}));

    expect((await request('GET', '/test-ext/body')).json.result).to.deep.equal({body: {}});
    expect((await request('POST', '/test-ext/body', {a: 'á'})).json.result).to.deep.equal({body: {a: 'á'}});
  });

  it('should pass params, query and body in one object, without a session on a public route', async () => {
    api.post.jsonResponse(['/echo/:id'], null, (req) => req);

    const res = await request('POST', '/test-ext/echo/%C3%A1?sort=%C3%A9&n=1', {b: 'ű'});
    expect(res.json.result).to.deep.equal({params: {id: 'á'}, query: {sort: 'é', n: '1'}, body: {b: 'ű'}});
  });

  it('should send the status and message of an ExtensionError', async () => {
    api.get.jsonResponse(['/conflict'], null, () => {
      throw new ExtensionError(409, 'Already rated: Árvíztűrő');
    });

    const res = await request('GET', '/test-ext/conflict');
    expect(res.status).to.equal(409);
    expect(res.json.error.message).to.equal('Already rated: Árvíztűrő');
    // a 403 of an extension must not log the user out, so it never uses NOT_AUTHORISED
    expect(res.json.error.code).to.equal(ErrorCodes.GENERAL_ERROR);
    expect(errors).to.deep.equal([]);
  });

  it('should log any other error and answer with a generic 500', async () => {
    api.get.jsonResponse(['/broken'], null, async () => {
      throw new Error('secret internals');
    });

    const res = await request('GET', '/test-ext/broken');
    expect(res.status).to.equal(500);
    expect(JSON.stringify(res.json ?? '')).to.not.contain('secret internals');
    expect(errors).to.have.lengthOf(1);
    expect(errors[0]).to.contain('/test-ext/broken').and.to.contain('secret internals');
  });

  it('should reject positional callbacks at compile time', () => {
    // @ts-expect-error the callbacks before 4.0 took (params, body, user)
    expect(() => api.get.jsonResponse(['/positional-type'], null, (params: unknown, body: unknown) => body)).to.not.throw();
    // @ts-expect-error the media callbacks before 4.0 took (params, body, user, media, repository)
    expect(() => api.post.mediaJsonResponse(['/positional-media-type'], UserRoles.User, false, (params: unknown, body: unknown) => body)).to.not.throw();
  });

  it('should log and skip a positional callback', async () => {
    // a compiled extension of the old API: the types don't stop it
    const positional = ((params: unknown, body: unknown) => ({params, body})) as unknown as () => unknown;
    expect(() => api.get.jsonResponse(['/positional'], null, positional)).to.not.throw();
    expect(() => api.post.mediaJsonResponse(['/positional-media'], UserRoles.User, false, positional)).to.not.throw();

    expect(errors).to.have.lengthOf(2);
    expect(errors[0]).to.contain('/test-ext/positional').and.to.contain('one object');
    expect(errors[1]).to.contain('/test-ext/positional-media').and.to.contain('one object');
    expect((await request('GET', '/test-ext/positional')).status).to.equal(404);
    expect((await request('POST', '/test-ext/positional-media', {media: 'a.jpg'})).status).to.equal(404);
  });

  it('should log and skip a media route without a minRole', async () => {
    expect(() => api.post.mediaJsonResponse(['/public-media'], null!, false, () => 'ok')).to.not.throw();

    expect(errors).to.have.lengthOf(1);
    expect(errors[0]).to.contain('/test-ext/public-media').and.to.contain('minRole');
    expect((await request('POST', '/test-ext/public-media', {media: 'a.jpg'})).status).to.equal(404);
  });
});
