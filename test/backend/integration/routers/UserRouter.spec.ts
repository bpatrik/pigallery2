import {DatabaseType} from '../../../../src/common/config/Enums';
import {Config} from '../../../../src/common/config/private/Config';
import {DirectorySearchConfig} from '../../../../src/common/config/private/PrivateConfig';
import {Server} from '../../../../src/backend/server';
import {LoginCredential} from '../../../../src/common/entities/LoginCredential';
import {UserDTO, UserRoles} from '../../../../src/common/entities/UserDTO';
import {SearchQueryTypes, SomeOfSearchQuery, TextSearch} from '../../../../src/common/entities/SearchQueryDTO';
import {SQLConnection} from '../../../../src/backend/model/database/SQLConnection';
import {ObjectManagers} from '../../../../src/backend/model/ObjectManagers';
import {QueryParams} from '../../../../src/common/QueryParams';
import {Utils} from '../../../../src/common/Utils';
import {SuperAgentStatic} from 'superagent';
import {RouteTestingHelper} from './RouteTestingHelper';
import {ErrorCodes} from '../../../../src/common/entities/Error';
import * as chai from "chai";
import {CookieNames} from '../../../../src/common/CookieNames';
import {default as chaiHttp, request} from "chai-http";
import {DBTestHelper} from '../../DBTestHelper';
import {TestHelper} from '../../../TestHelper';

process.env['NODE_ENV'] = 'test';
const should = chai.should();
chai.use(chaiHttp);

describe('UserRouter', () => {
  before(TestHelper.resetConfig);
  const sqlHelper = new DBTestHelper(DatabaseType.sqlite);

  const testUser: UserDTO = {
    id: 1,
    name: 'test',
    password: 'test',
    projectionKey: DBTestHelper.defaultSession.user.projectionKey,
    role: UserRoles.User
  };
  const {password, ...expectedUser} = testUser;
  let server: Server;
  const setUp = async () => {
    await sqlHelper.initDB()

    server = new Server(false);
    await server.onStarted.wait();
    testUser.id = (await ObjectManagers.getInstance().UserManager.createUser(Utils.clone(testUser))).id;
    expectedUser.id = testUser.id;
    await SQLConnection.close();
  };
  const tearDown = async () => {
    await sqlHelper.clearDB()
  };



  const login = async (srv: Server): Promise<any> => {
    const result = await (request.execute(srv.Server) as SuperAgentStatic)
      .post(Config.Server.apiPath + '/user/login')
      .send({
        loginCredential: {
          password: testUser.password,
          username: testUser.name,
          rememberMe: false
        } as LoginCredential
      });

    RouteTestingHelper.shouldBeValidUIUser(result, expectedUser);
    return result;
  };


  describe('/POST user/login', () => {
    beforeEach(setUp);
    afterEach(tearDown);
    it('it should login', async () => {
      Config.Users.authenticationRequired = true;
      await login(server);

    });
    it('should reject a wrong password with CREDENTIAL_NOT_FOUND and 401', async () => {
      Config.Users.authenticationRequired = true;
      const result = await request.execute(server.Server)
        .post(Config.Server.apiPath + '/user/login')
        .send({loginCredential: {username: testUser.name, password: 'wrong', rememberMe: false} as LoginCredential});

      result.body.error.should.be.a('object');
      should.equal(result.body.error.code, ErrorCodes.CREDENTIAL_NOT_FOUND);
      should.equal(result.body.result, null);
      should.not.exist(result.headers['set-cookie']);
      result.should.have.status(401);
    });

    // remember me checked: the cookie survives a browser restart; unchecked: a session cookie, ends with the browser session
    const sessionCookie = async (rememberMe: boolean): Promise<string> => {
      const result = await request.execute(server.Server)
        .post(Config.Server.apiPath + '/user/login')
        .send({loginCredential: {username: testUser.name, password: testUser.password, rememberMe} as LoginCredential});
      RouteTestingHelper.shouldBeValidUIUser(result, expectedUser);
      const cookies = result.headers['set-cookie'] as unknown as string[];
      const cookie = cookies.find(c => c.startsWith(CookieNames.session + '='));
      should.exist(cookie);
      return cookie!;
    };

    it('should set a persistent session cookie with remember me', async () => {
      Config.Users.authenticationRequired = true;
      const cookie = await sessionCookie(true);
      const expires = cookie.match(/;\s*expires=([^;]+)/i);
      should.exist(expires, cookie);
      const lifetime = new Date(expires![1]).getTime() - Date.now();
      // whole seconds in the header
      lifetime.should.be.within(Config.Server.sessionTimeout - 60000, Config.Server.sessionTimeout + 1000);
    });

    it('should set a browser session cookie without remember me', async () => {
      Config.Users.authenticationRequired = true;
      const cookie = await sessionCookie(false);
      cookie.should.not.match(/;\s*expires=/i);
      cookie.should.not.match(/;\s*max-age=/i);
    });

    it('should login with a "some of" block query, set for the user or for everyone', async () => {
      Config.Users.authenticationRequired = true;
      const blockQuery = {
        type: SearchQueryTypes.SOME_OF, min: 2, list: ['a', 'b', 'c'].map(value => ({type: SearchQueryTypes.keyword, value} as TextSearch))
      } as SomeOfSearchQuery;
      const loginStatus = async (name: string): Promise<number> => (await request.execute(server.Server)
        .post(Config.Server.apiPath + '/user/login')
        .send({loginCredential: {username: name, password: 'pass', rememberMe: false} as LoginCredential})).status;
      const um = ObjectManagers.getInstance().UserManager;
      await um.createUser({name: 'blocked', password: 'pass', role: UserRoles.User, overrideAllowBlockList: true, blockQuery} as Partial<UserDTO> as UserDTO);
      await um.createUser({name: 'boss', password: 'pass', role: UserRoles.Admin} as UserDTO);
      const defaultQuery = Config.Users.blockQuery;
      const status: Record<string, number> = {user: await loginStatus('blocked')};
      Config.Users.blockQuery = blockQuery;
      try {
        status['global'] = await loginStatus('boss');
      } finally {
        Config.Users.blockQuery = defaultQuery;
      }
      status.should.deep.equal({user: 200, global: 200});
    });

    it('it skip login', async () => {
      Config.Users.authenticationRequired = false;
      const result = await request.execute(server.Server)
        .post(Config.Server.apiPath + '/user/login');

      result.should.have.status(404);
    });

    it('should login with an invalid directory list, also if it is set for everyone', async () => {
      Config.Users.authenticationRequired = true;
      await ObjectManagers.getInstance().UserManager.createUser({name: 'boss', password: 'pass', role: UserRoles.Admin} as UserDTO);
      Config.Users.blockDirectoryList = [new DirectorySearchConfig('')];
      try {
        const result = await request.execute(server.Server)
          .post(Config.Server.apiPath + '/user/login')
          .send({loginCredential: {username: 'boss', password: 'pass', rememberMe: false} as LoginCredential});
        result.should.have.status(200);
      } finally {
        Config.Users.blockDirectoryList = [];
      }
    });


  });


  describe('/GET user/me', () => {
    beforeEach(setUp);
    afterEach(tearDown);
    it('it should GET the authenticated user', async () => {
      Config.Users.authenticationRequired = true;

      const loginRes = await login(server);

      const result = await request.execute(server.Server)
        .get(Config.Server.apiPath + '/user/me')
        .set('Cookie', loginRes.res.headers['set-cookie']);

      RouteTestingHelper.shouldBeValidUIUser(result, expectedUser);
    });

    it('it should not authenticate', async () => {
      Config.Users.authenticationRequired = true;

      const result = await request.execute(server.Server)
        .get(Config.Server.apiPath + '/user/me');

      result.should.have.status(401);
    });

    it('it should authenticate as user with sharing key', async () => {
      Config.Users.authenticationRequired = true;
      Config.Sharing.enabled = true;
      Config.Sharing.passwordRequired = true;

      const sharingKey = (await RouteTestingHelper.createSharing(testUser, 'pass')).sharingKey;


      const loginRes = await login(server);
      const q: Record<string, string> = {};
      q[QueryParams.gallery.sharingKey_query] = sharingKey;
      const result = await request.execute(server.Server)
        .get(Config.Server.apiPath + '/user/me?' + QueryParams.gallery.sharingKey_query + '=' + sharingKey)
        .set('Cookie', loginRes.res.headers['set-cookie']);

      // should return with logged in user, not limited sharing one
      RouteTestingHelper.shouldBeValidUIUser(result, expectedUser);
    });


    it('it should authenticate with sharing key', async () => {
      Config.Users.authenticationRequired = true;
      Config.Sharing.enabled = true;
      Config.Sharing.passwordRequired = false;
      const sharing = (await RouteTestingHelper.createSharing(testUser));


      const q: Record<string, string> = {};
      q[QueryParams.gallery.sharingKey_query] = sharing.sharingKey;
      const result = await request.execute(server.Server)
        .get(Config.Server.apiPath + '/user/me?' + QueryParams.gallery.sharingKey_query + '=' + sharing.sharingKey);

      RouteTestingHelper.shouldBeValidUIUser(result, RouteTestingHelper.getExpectedSharingUserForUI(sharing));
    });

    it('it should not authenticate with sharing key without password', async () => {
      Config.Users.authenticationRequired = true;
      Config.Sharing.enabled = true;
      Config.Sharing.passwordRequired = true;
      const sharing = (await RouteTestingHelper.createSharing(testUser, 'pass_secret'));


      const q: Record<string, string> = {};
      q[QueryParams.gallery.sharingKey_query] = sharing.sharingKey;
      const result = await request.execute(server.Server)
        .get(Config.Server.apiPath + '/user/me?' + QueryParams.gallery.sharingKey_query + '=' + sharing.sharingKey);

      result.should.have.status(401);
      result.body.should.be.a('object');
      result.body.error.should.be.a('object');
      should.equal(result.body.error.code, ErrorCodes.NOT_AUTHENTICATED_SHARING);
    });

    it('it should authenticate as guest', async () => {
      Config.Users.authenticationRequired = false;

      const result = await request.execute(server.Server)
        .get(Config.Server.apiPath + '/user/me');

      const expectedGuestUser = {
        name: UserRoles[Config.Users.unAuthenticatedUserRole],
        projectionKey: DBTestHelper.defaultSession.user.projectionKey,
        role: Config.Users.unAuthenticatedUserRole
      } as UserDTO;


      RouteTestingHelper.shouldBeValidUIUser(result, expectedGuestUser);
    });
  });

  describe('/POST user/logout', () => {
    beforeEach(setUp);
    afterEach(tearDown);

    it('it should log out the user', async () => {
      Config.Users.authenticationRequired = true;
      const agent = request.agent(server.Server);
      const loginRes = await agent.post(Config.Server.apiPath + '/user/login')
        .send({loginCredential: {password: testUser.password, username: testUser.name, rememberMe: false} as LoginCredential});
      RouteTestingHelper.shouldBeValidUIUser(loginRes, expectedUser);

      const res = await agent.post(Config.Server.apiPath + '/user/logout');
      res.should.have.status(200);

      const me = await agent.get(Config.Server.apiPath + '/user/me');
      me.should.have.status(401);
      agent.close();
    });

    it('it should log out the sharing user', async () => {
      Config.Users.authenticationRequired = true;
      Config.Sharing.enabled = true;
      Config.Sharing.passwordRequired = false;
      const sharing = (await RouteTestingHelper.createSharing(testUser, 'pass_secret'));
      const agent = request.agent(server.Server);

      const loginRes = await agent.post(Config.Server.apiPath + '/share/login?' + QueryParams.gallery.sharingKey_query + '=' + sharing.sharingKey)
        .send({password: 'pass_secret'});
      RouteTestingHelper.shouldBeValidUIUser(loginRes, RouteTestingHelper.getExpectedSharingUserForUI(sharing));

      const res = await agent.post(Config.Server.apiPath + '/user/logout');
      res.should.have.status(200);

      // password protected sharing needs a new login
      const me = await agent.get(Config.Server.apiPath + '/user/me?' + QueryParams.gallery.sharingKey_query + '=' + sharing.sharingKey);
      me.should.have.status(401);
      should.equal(me.body.error.code, ErrorCodes.NOT_AUTHENTICATED_SHARING);
      agent.close();
    });
  });

  describe('user management (#1315)', () => {
    beforeEach(setUp);
    afterEach(tearDown);

    const admin = {name: 'admin_1315', password: 'admin_pass', role: UserRoles.Admin} as UserDTO;
    let adminId: number;
    let testUserId: number;

    beforeEach(async () => {
      Config.Users.authenticationRequired = true;
      const um = ObjectManagers.getInstance().UserManager;
      adminId = (await um.createUser(Utils.clone(admin))).id;
      testUserId = (await um.findOne({name: testUser.name}))!.id;
    });

    const loginAs = async (u: UserDTO): Promise<ReturnType<typeof request.agent>> => {
      const agent = request.agent(server.Server);
      const res = await agent.post(Config.Server.apiPath + '/user/login')
        .send({loginCredential: {username: u.name, password: u.password, rememberMe: false} as LoginCredential});
      res.should.have.status(200);
      should.equal(res.body.error, null);
      return agent;
    };

    it('should refuse the admin API to a normal user', async () => {
      const userAgent = await loginAs(testUser);
      const statuses: number[] = [];
      for (const url of ['/settings', '/user/list', '/admin/jobs/available']) {
        const res = await userAgent.get(Config.Server.apiPath + url);
        should.equal(res.body.error.code, ErrorCodes.NOT_AUTHORISED, url);
        should.equal(res.body.result, null, url);
        statuses.push(res.status);
      }
      userAgent.close();
      chai.expect(statuses).to.deep.equal([403, 403, 403]);
    });

    it('should end the session of a user whose role an admin changed', async () => {
      const userAgent = await loginAs(testUser);
      (await userAgent.get(Config.Server.apiPath + '/user/me')).should.have.status(200);
      const adminAgent = await loginAs(admin);

      const res = await adminAgent.post(Config.Server.apiPath + '/user/' + testUserId + '/role').send({newRole: UserRoles.Guest});
      res.should.have.status(200);
      should.equal(res.body.error, null);

      (await userAgent.get(Config.Server.apiPath + '/user/me')).should.have.status(401);
      // the admin's own session is not affected
      (await adminAgent.get(Config.Server.apiPath + '/user/me')).should.have.status(200);
      userAgent.close();
      adminAgent.close();
    });

    it('should end the session of a user an admin deleted', async () => {
      const userAgent = await loginAs(testUser);
      const adminAgent = await loginAs(admin);

      const res = await adminAgent.delete(Config.Server.apiPath + '/user/' + testUserId);
      res.should.have.status(200);
      should.equal(res.body.error, null);

      (await userAgent.get(Config.Server.apiPath + '/user/me')).should.have.status(401);
      userAgent.close();
      adminAgent.close();
    });

    it('should not let an admin delete themselves', async () => {
      const adminAgent = await loginAs(admin);
      const res = await adminAgent.delete(Config.Server.apiPath + '/user/' + adminId);

      res.body.error.should.be.a('object');
      should.exist(await ObjectManagers.getInstance().UserManager.findOne({name: admin.name}));
      adminAgent.close();
    });

    it('should not let the only admin lower their own role', async () => {
      const um = ObjectManagers.getInstance().UserManager;
      await um.deleteUser((await um.findOne({name: 'admin'}))!.id); // the default one
      const adminAgent = await loginAs(admin);
      const res = await adminAgent.post(Config.Server.apiPath + '/user/' + adminId + '/role').send({newRole: UserRoles.User});

      res.body.error.should.be.a('object');
      (await ObjectManagers.getInstance().UserManager.findOne({name: admin.name}))!.role.should.equal(UserRoles.Admin);
      adminAgent.close();
    });

    it('should not let an admin lower their own role, even if there is an other admin', async () => {
      await ObjectManagers.getInstance().UserManager.createUser({name: 'other_admin', password: 'pass', role: UserRoles.Admin} as UserDTO);
      const adminAgent = await loginAs(admin);
      const res = await adminAgent.post(Config.Server.apiPath + '/user/' + adminId + '/role').send({newRole: UserRoles.User});
      res.status.should.equal(403);
      res.body.error.code.should.equal(ErrorCodes.NOT_AUTHORISED);
      (await ObjectManagers.getInstance().UserManager.findOne({name: admin.name}))!.role.should.equal(UserRoles.Admin);
      adminAgent.close();
    });

    it('should not let an admin change, delete or unlink a Developer', async () => {
      const um = ObjectManagers.getInstance().UserManager;
      const dev = {name: 'developer', password: 'dev', role: UserRoles.Developer} as UserDTO;
      const devId = (await um.createUser(Utils.clone(dev))).id;
      const adminAgent = await loginAs(admin);
      const api = (p: string) => Config.Server.apiPath + '/user/' + devId + p;

      const responses = [
        await adminAgent.post(api('/role')).send({newRole: UserRoles.User}),
        await adminAgent.post(api('/settings')).send({settings: {newPassword: 'hacked'}}),
        await adminAgent.delete(api('/oidc')),
        await adminAgent.delete(api('')),
      ];
      chai.expect(responses.map(r => r.body.error?.code)).to.deep.equal(Array(4).fill(ErrorCodes.NOT_AUTHORISED));
      adminAgent.close();

      const stored = (await um.findOne({id: devId}))!;
      stored.role.should.equal(UserRoles.Developer);
      // the password did not change
      (await loginAs(dev)).close();
    });

    it('should not let an admin create a Developer or make a user Developer', async () => {
      const adminAgent = await loginAs(admin);
      const um = ObjectManagers.getInstance().UserManager;

      let res = await adminAgent.put(Config.Server.apiPath + '/user')
        .send({newUser: {name: 'dev', password: 'dev', role: UserRoles.Developer}});
      res.body.error.code.should.equal(ErrorCodes.USER_CREATION_ERROR);
      should.equal(await um.findOne({name: 'dev'}), null);

      res = await adminAgent.post(Config.Server.apiPath + '/user/' + testUserId + '/role').send({newRole: UserRoles.Developer});
      res.body.error.code.should.equal(ErrorCodes.INPUT_ERROR);
      (await um.findOne({name: testUser.name}))!.role.should.equal(UserRoles.User);

      res = await adminAgent.post(Config.Server.apiPath + '/user/' + testUserId + '/role').send({newRole: UserRoles.Admin});
      should.equal(res.body.error, null);
      (await um.findOne({name: testUser.name}))!.role.should.equal(UserRoles.Admin);
      adminAgent.close();
    });

    it('should not let an admin change an existing user by creating one with its id', async () => {
      const um = ObjectManagers.getInstance().UserManager;
      const dev = {name: 'developer', password: 'dev', role: UserRoles.Developer} as UserDTO;
      const devId = (await um.createUser(Utils.clone(dev))).id;
      const before = Utils.clone(await um.findOne({id: devId}));
      const adminAgent = await loginAs(admin);

      const create = (newUser: object) => adminAgent.put(Config.Server.apiPath + '/user').send({newUser});
      await create({id: devId, name: 'taken over', password: 'new pass', role: UserRoles.Admin});
      await create({id: String(devId), name: 'taken over 2', password: 'new pass', role: UserRoles.Admin});
      const res = await create({id: devId, name: dev.name, password: 'new pass'});
      res.body.error.code.should.equal(ErrorCodes.USER_CREATION_ERROR);
      adminAgent.close();

      chai.expect(await um.findOne({id: devId})).to.deep.equal(before);
      // the password did not change
      (await loginAs(dev)).close();
    });

    it('should create a user only with the fields an admin may set', async () => {
      const um = ObjectManagers.getInstance().UserManager;
      const adminAgent = await loginAs(admin);
      const allowed = {
        name: 'new user',
        role: UserRoles.User,
        overrideAllowBlockList: true,
        allowQuery: {type: SearchQueryTypes.any_text, value: 'cat'},
        blockQuery: {type: SearchQueryTypes.any_text, value: 'dog'},
        allowDirectoryList: [{type: SearchQueryTypes.directory, value: 'public'}],
        blockDirectoryList: [{type: SearchQueryTypes.directory, value: 'private'}]
      };

      const res = await adminAgent.put(Config.Server.apiPath + '/user')
        .send({newUser: {...allowed, password: 'pass', oidcSubject: 'https://idp|123', releaseNotesSeenVersion: '99.0.0'}});
      should.equal(res.body.error, null);
      adminAgent.close();

      const stored = await um.findOne({name: allowed.name, password: 'pass'});
      chai.expect(stored).to.deep.include({...allowed, oidcSubject: null, releaseNotesSeenVersion: null});
    });

    it('should refuse to create a user with a missing or invalid role, or with one above the own role', async () => {
      const um = ObjectManagers.getInstance().UserManager;
      const adminAgent = await loginAs(admin);
      const create = (role: unknown) => adminAgent.put(Config.Server.apiPath + '/user')
        .send({newUser: {name: 'new user', password: 'pass', role}});

      for (const role of [undefined, null, 'Developer', 'Admin', '5', '0x5', [5], {}, 4.5, 99]) {
        const res = await create(role);
        should.equal(res.body.error?.code, ErrorCodes.USER_CREATION_ERROR, JSON.stringify(role));
        should.equal(await um.findOne({name: 'new user'}), null, JSON.stringify(role));
      }

      // the role select of the users page sends a string
      should.equal((await create('3')).body.error, null);
      (await um.findOne({name: 'new user'}))!.role.should.equal(UserRoles.User);
      adminAgent.close();
    });

    it('should not let an admin set a role setting to Developer, but a Developer can', async () => {
      const putAlbum = (agent: ReturnType<typeof request.agent>, writeAccessMinRole: UserRoles) =>
        agent.put(Config.Server.apiPath + '/settings').send({
          settingsPath: 'Album',
          settings: {...JSON.parse(JSON.stringify(Config.Album)), writeAccessMinRole}
        });
      const putEnforcedUsers = (agent: ReturnType<typeof request.agent>, role: UserRoles) =>
        agent.put(Config.Server.apiPath + '/settings').send({
          settingsPath: 'Users',
          settings: {...JSON.parse(JSON.stringify(Config.Users)), enforcedUsers: [{name: 'enforced', password: 'pass', role}]}
        });
      const adminAgent = await loginAs(admin);

      let res = await putAlbum(adminAgent, UserRoles.Developer);
      res.body.error.code.should.equal(ErrorCodes.SETTINGS_ERROR);
      Config.Album.writeAccessMinRole.should.equal(UserRoles.Admin);
      res = await putEnforcedUsers(adminAgent, UserRoles.Developer);
      res.body.error.code.should.equal(ErrorCodes.SETTINGS_ERROR);
      Config.Users.enforcedUsers.should.deep.equal([]);

      res = await putAlbum(adminAgent, UserRoles.User);
      should.equal(res.body.error, null);
      Config.Album.writeAccessMinRole.should.equal(UserRoles.User);
      adminAgent.close();

      const dev = {name: 'developer', password: 'dev', role: UserRoles.Developer} as UserDTO;
      await ObjectManagers.getInstance().UserManager.createUser(Utils.clone(dev));
      const devAgent = await loginAs(dev);
      res = await putAlbum(devAgent, UserRoles.Developer);
      should.equal(res.body.error, null);
      Config.Album.writeAccessMinRole.should.equal(UserRoles.Developer);
      devAgent.close();

      // an admin can still save the settings that a Developer set to Developer
      const adminAgent2 = await loginAs(admin);
      res = await putAlbum(adminAgent2, UserRoles.Developer);
      should.equal(res.body.error, null);
      adminAgent2.close();
      TestHelper.resetConfig();
    });
  });
});
