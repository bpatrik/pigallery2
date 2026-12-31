import {Brackets} from 'typeorm';
import {expect} from 'chai';
import {AuthenticationMWs} from '../../../../../src/backend/middlewares/user/AuthenticationMWs';
import {ErrorCodes, ErrorDTO} from '../../../../../src/common/entities/Error';
import {UserDTO, UserRoles} from '../../../../../src/common/entities/UserDTO';
import {ObjectManagers} from '../../../../../src/backend/model/ObjectManagers';
import {Config} from '../../../../../src/common/config/private/Config';
import * as path from 'node:path';
import {UserManager} from '../../../../../src/backend/model/database/UserManager';
import {DirectorySearch, SearchQueryTypes, TextSearch, TextSearchQueryMatchTypes} from '../../../../../src/common/entities/SearchQueryDTO';
import {SessionContext} from '../../../../../src/backend/model/SessionContext';
import {DirectoryAccess, DirectoryAccessTypes} from '../../../../../src/backend/model/DirectoryAccess';
import {DBTestHelper} from '../../../DBTestHelper';
import {QueryParams} from '../../../../../src/common/QueryParams';
import {UserMWs} from '../../../../../src/backend/middlewares/user/UserMWs';
import {OIDCAuthService} from '../../../../../src/backend/middlewares/user/OIDCAuthService';
import {TestHelper} from '../../../../TestHelper';
import {Logger} from '../../../../../src/backend/Logger';
import {NotificationManager} from '../../../../../src/backend/model/NotifocationManager';


declare let describe: any;
declare const it: any;
declare const after: any;
declare const beforeEach: any;
declare const afterEach: any;
const tmpDescribe = describe;
describe = DBTestHelper.describe();

describe('Authentication middleware', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;


  beforeEach(sqlHelper.initDB);
  after(sqlHelper.clearDB);


  describe('authenticate', async () => {
    // session validation against the DB is tested in 'session revocation'
    let origGetSessionStamp: any;
    beforeEach(() => {
      origGetSessionStamp = ObjectManagers.getInstance().SessionManager.getSessionStamp;
      ObjectManagers.getInstance().SessionManager.getSessionStamp = async (): Promise<string> => 'stamp';
    });
    afterEach(() => {
      ObjectManagers.getInstance().SessionManager.getSessionStamp = origGetSessionStamp;
    });

    it('should call next on authenticated', (done: (err?: any) => void) => {
      const req: any = {
        session: {
          context: {
            user: 'A user'
          },
          expires: Date.now() + 10000,
          stamp: 'stamp', sessionId: 'test-session'
        },
        sessionOptions: {},
        query: {},
        params: {}
      };
      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).to.be.undefined;
          done();
        } catch (err) {
          done(err);
        }
      };
      AuthenticationMWs.authenticate(req, null!, next);

    });

    it('should call next with error on not authenticated', (done: (err?: any) => void) => {
      const req: any = {
        session: {},
        sessionOptions: {},
        query: {},
        params: {}
      };
      Config.Users.authenticationRequired = true;
      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).not.to.be.undefined;
          expect(err.code).to.be.eql(ErrorCodes.NOT_AUTHENTICATED_SHARING, 'Error code should be NOT_AUTHENTICATED_SHARING');
          done();
        } catch (err) {
          done(err);
        }
      };
      AuthenticationMWs.authenticate(req, {
        status: () => {
          // empty
        }
      } as any, next);

    });

    it('should rebuild context to restore projectionQuery if missing but projectionKey is present', async () => {
      Config.Users.authenticationRequired = true;
      const user: any = {name: 'Guest', role: UserRoles.LimitedGuest, projectionKey: 'k1'};
      const rebuiltContext: any = {user, projectionQuery: {some: 'query'}};
      const req: any = {
        session: {context: {user, projectionQuery: undefined}, expires: Date.now() + 10000, stamp: 'stamp', sessionId: 'test-session'},
        query: {},
        params: {}
      };
      let called = 0;
      const orig = ObjectManagers.getInstance().SessionManager.buildContext;
      ObjectManagers.getInstance().SessionManager.buildContext = async (u: any) => {
        called++;
        expect(u).to.eql(user);
        return rebuiltContext;
      };
      let nextErr: any = 'not-called';
      await AuthenticationMWs.authenticate(req, null as any, (err: any) => {
        nextErr = err;
      });
      // restore
      ObjectManagers.getInstance().SessionManager.buildContext = orig;

      expect(nextErr).to.be.undefined;
      expect(called).to.eql(1);
      expect(req.session.context).to.eql(rebuiltContext);
      expect(req.session.context.projectionQuery).to.deep.equal({some: 'query'});
    });

    it('should rebuild context if projectionQuery is an empty object', async () => {
      Config.Users.authenticationRequired = true;
      const user: any = {name: 'Guest', role: UserRoles.LimitedGuest, projectionKey: 'k-empty'};
      const rebuiltContext: any = {user, projectionQuery: {restored: true}};
      const req: any = {
        session: {context: {user, projectionQuery: {}}, expires: Date.now() + 10000, stamp: 'stamp', sessionId: 'test-session'},
        query: {},
        params: {}
      };
      let called = 0;
      const orig = ObjectManagers.getInstance().SessionManager.buildContext;
      ObjectManagers.getInstance().SessionManager.buildContext = async (u: any) => {
        called++;
        expect(u).to.eql(user);
        return rebuiltContext;
      };
      let nextErr: any = 'not-called';
      await AuthenticationMWs.authenticate(req, null as any, (err: any) => {
        nextErr = err;
      });
      ObjectManagers.getInstance().SessionManager.buildContext = orig;

      expect(nextErr).to.be.undefined;
      expect(called).to.eql(1);
      expect(req.session.context).to.eql(rebuiltContext);
      expect(req.session.context.projectionQuery).to.deep.equal({restored: true});
    });

    const countRebuilds = async (originalContext: any): Promise<number> => {
      Config.Users.authenticationRequired = true;
      const req: any = {session: {context: originalContext, expires: Date.now() + 10000, stamp: 'stamp', sessionId: 'test-session'}, query: {}, params: {}};

      let called = 0;
      const orig = ObjectManagers.getInstance().SessionManager.buildContext;
      (ObjectManagers.getInstance().SessionManager as any).buildContext = async () => {
        called++;
        return originalContext;
      };
      let nextErr: any = 'not-called';
      await AuthenticationMWs.authenticate(req, null as any, (err: any) => {
        nextErr = err;
      });
      (ObjectManagers.getInstance().SessionManager as any).buildContext = orig;

      expect(nextErr).to.be.undefined;
      expect(req.session.context).to.eql(originalContext);
      return called;
    };

    it('should NOT rebuild context if projectionQuery and directoryAccess are present', async () => {
      const user: any = {name: 'Guest', role: UserRoles.LimitedGuest, projectionKey: 'k2'};
      const originalContext: any = {user, projectionQuery: new Brackets(q => q.where('1=1'))};
      originalContext.directoryAccess = new DirectoryAccess(originalContext);
      expect(await countRebuilds(originalContext)).to.eql(0);
    });

    it('should rebuild context if directoryAccess got lost during serialization', async () => {
      const user: any = {name: 'Guest', role: UserRoles.LimitedGuest, projectionKey: 'k2'};
      const originalContext: any = {user, projectionQuery: new Brackets(q => q.where('1=1'))};
      // a deserialized session only has the plain data
      originalContext.directoryAccess = JSON.parse(JSON.stringify(new DirectoryAccess(originalContext, {blockList: []})));
      expect(await countRebuilds(originalContext)).to.eql(1);
    });
  });

  describe('session revocation', async () => {
    // the session travels in the cookie, only plain data survives between requests
    const toCookie = (session: any) => JSON.parse(JSON.stringify(session));

    const authenticate = async (session: any, sharingKey?: string) => {
      const req: any = {
        session, sessionOptions: {}, params: {},
        query: sharingKey ? {[QueryParams.gallery.sharingKey_query]: sharingKey} : {}
      };
      let err: any = 'not-called';
      await AuthenticationMWs.authenticate(req, {} as any, (e?: any) => {
        err = e;
      });
      return {req, err};
    };

    const expectEnded = async (session: any, sharingKey?: string) => {
      const r = await authenticate(session, sharingKey);
      expect(r.err).to.be.instanceOf(ErrorDTO);
      // both go out as 401 (see RenderingMWs.renderError)
      expect([ErrorCodes.NOT_AUTHENTICATED, ErrorCodes.NOT_AUTHENTICATED_SHARING]).to.include(r.err.code);
      expect(r.req.session.context).to.be.undefined;
    };

    const expectAlive = async (session: any, sharingKey?: string) => {
      const r = await authenticate(session, sharingKey);
      expect(r.err).to.be.undefined;
      expect(r.req.session.context).to.not.be.undefined;
      return r.req.session;
    };

    const createUser = (name: string, role = UserRoles.User) =>
      ObjectManagers.getInstance().UserManager.createUser({name, password: 'pass', role} as UserDTO);

    const login = async (name: string, rememberMe = false) => {
      const req: any = {
        session: {}, sessionOptions: {}, query: {}, params: {},
        body: {loginCredential: {username: name, password: 'pass', rememberMe}}
      };
      let err: any = 'not-called';
      await AuthenticationMWs.login(req, null!, (e?: any) => {
        err = e;
      });
      expect(err).to.be.undefined;
      return toCookie(req.session);
    };

    const createSharing = async (creator: UserDTO, password: string | null = null, expires = Date.now() + 100000) => {
      const sharingKey = 'key_' + Math.random().toString(36).substring(2);
      await ObjectManagers.getInstance().SharingManager.createSharing({
        sharingKey,
        searchQuery: {type: SearchQueryTypes.directory, value: 'shared', matchType: TextSearchQueryMatchTypes.exact_match} as TextSearch,
        expires,
        timeStamp: Date.now(),
        password,
        creator
      } as any);
      return sharingKey;
    };

    const shareLogin = async (sharingKey: string, password: string | null = null) => {
      const req: any = {
        session: {}, sessionOptions: {}, params: {}, body: {password},
        query: {[QueryParams.gallery.sharingKey_query]: sharingKey}
      };
      let err: any = 'not-called';
      await AuthenticationMWs.shareLogin(req, {status: (): void => undefined} as any, (e?: any) => {
        err = e;
      });
      expect(err).to.be.undefined;
      return toCookie(req.session);
    };

    beforeEach(() => {
      Config.Users.authenticationRequired = true;
      Config.Sharing.enabled = true;
    });

    it('keeps valid sessions', async () => {
      await createUser('alice');
      const loginSession = await login('alice');
      // buildContext signs the DB row and keeps the password hash out of the cookie
      expect(loginSession.stamp).to.be.a('string');
      expect(loginSession.context.user).to.not.have.property('password');
      const session = await expectAlive(loginSession);
      // still valid when served from the cache
      await expectAlive(toCookie(session));
    });

    it('ends a session after logout, also for a cookie from before it', async () => {
      await createUser('judy');
      const session = await login('judy');
      await expectAlive(toCookie(session));
      // the logout answers after a request that was sent before it: that
      // response puts the old cookie back, but it must stay logged out
      const req: any = {session: toCookie(session), sessionOptions: {}};
      AuthenticationMWs.logout(req, {} as any, (): void => undefined);
      expect(req.session.context).to.be.undefined;
      await expectEnded(toCookie(session));
      // logging in again starts a new session that works
      await expectAlive(await login('judy'));
    });

    it('ends a session cookie from before session ids existed', async () => {
      await createUser('legacy');
      const session = await login('legacy');
      delete session.sessionId;
      // parallel requests carrying the old cookie must not each mint their
      // own id: a logout could only revoke the one it was shown, and a
      // late response with another would log the user back in. The old
      // cookie ends instead, so the user logs in once after the update.
      await expectEnded(toCookie(session));
      await expectEnded(toCookie(session));
      await expectAlive(await login('legacy'));
    });

    it('keeps the session id when the same user or sharing starts again', async () => {
      // a sharing link starts its session on every request, and parallel
      // requests still carry the cookie from before: revoking the id on
      // every start would end them
      const judy = await createUser('judy2');
      const session = await login('judy2');
      const relogin: any = {
        session: toCookie(session), sessionOptions: {}, query: {}, params: {},
        body: {loginCredential: {username: 'judy2', password: 'pass', rememberMe: false}}
      };
      await AuthenticationMWs.login(relogin, null!, (): void => undefined);
      expect(relogin.session.sessionId).to.equal(session.sessionId);
      await expectAlive(toCookie(session));

      const sharingKey = await createSharing(judy);
      const guest = await shareLogin(sharingKey);
      const again: any = {
        session: toCookie(guest), sessionOptions: {}, params: {},
        query: {[QueryParams.gallery.sharingKey_query]: sharingKey}
      };
      await AuthenticationMWs.tryAuthenticate(again, {} as any, (): void => undefined);
      expect(again.session.sessionId).to.equal(guest.sessionId);
      await expectAlive(toCookie(guest), sharingKey);
    });

    it('ends the session of a deleted user', async () => {
      const erin = await createUser('erin');
      const session = await login('erin');
      await expectAlive(toCookie(session));
      await ObjectManagers.getInstance().UserManager.deleteUser(erin.id);
      await expectEnded(toCookie(session));
    });

    it('ends the session of a demoted admin', async () => {
      const carol = await createUser('carol', UserRoles.Admin);
      const session = await login('carol');
      await expectAlive(toCookie(session));
      await ObjectManagers.getInstance().UserManager.changeRole(carol.id, UserRoles.User);
      await expectEnded(toCookie(session));
    });

    it('ends the sessions of a user that got linked to or unlinked from an OIDC account', async () => {
      const um = ObjectManagers.getInstance().UserManager;
      const grace = await createUser('grace');
      for (const subject of ['https://idp|123', null]) {
        const session = await login('grace');
        await expectAlive(toCookie(session));
        await um.setOidcSubject(grace.id, subject);
        await expectEnded(toCookie(session));
      }
      await expectAlive(await login('grace'));
    });

    it('ends the sessions of a user whose settings or password changed', async () => {
      const dave = await createUser('dave');
      const session = await login('dave');
      await ObjectManagers.getInstance().UserManager.updateSettings(dave.id, {
        overrideAllowBlockList: true,
        blockDirectoryList: [{type: SearchQueryTypes.directory, value: 'private', matchType: TextSearchQueryMatchTypes.exact_match}]
      });
      await expectEnded(toCookie(session));

      const session2 = await login('dave');
      await ObjectManagers.getInstance().UserManager.updateSettings(dave.id, {newPassword: 'pass'});
      await expectEnded(toCookie(session2));
    });

    // mimics the router: the user change is followed by refreshSession
    const changeOwnUser = async (session: any, mw: (req: any, res: any, next: any) => Promise<void>, body: any) => {
      const req: any = {session, sessionOptions: {}, params: {id: '' + session.context.user.id}, body};
      for (const m of [mw, AuthenticationMWs.refreshSession]) {
        let err: any = 'not-called';
        await m(req, null!, (e?: any) => {
          err = e;
        });
        expect(err).to.be.undefined;
      }
      return toCookie(req.session);
    };

    it('keeps the own session after changing the own role', async () => {
      await createUser('frank', UserRoles.Developer);
      const session = await changeOwnUser(await login('frank', true), UserMWs.changeRole, {newRole: UserRoles.Admin});
      const s = await expectAlive(session);
      expect(s.context.user.role).to.equal(UserRoles.Admin);
      expect(s.context.user.password).to.be.undefined;
      expect(s.rememberMe).to.be.true;
    });

    it('keeps the own session after changing the own password', async () => {
      await createUser('fred');
      const other = await login('fred');
      const session = await changeOwnUser(await login('fred'), UserMWs.updateSettings, {settings: {newPassword: 'new'}});
      await expectAlive(session);
      await expectEnded(other);
    });

    it('keeps the session after changing an other user', async () => {
      await createUser('admin2', UserRoles.Admin);
      const target = await createUser('target');
      const session = await login('admin2');
      const req: any = {session, sessionOptions: {}, params: {id: '' + target.id}, body: {newRole: UserRoles.Admin}};
      await UserMWs.changeRole(req, null!, (): void => undefined);
      await AuthenticationMWs.refreshSession(req, null!, (): void => undefined);
      expect(req.session.stamp).to.equal(session.stamp);
      expect(req.session.context.user.name).to.equal('admin2');
    });

    it('starts a remembered session on OIDC login', async () => {
      const olga = await createUser('olga');
      const origGetUser = OIDCAuthService.getUserFromAuthenticationResponse;
      OIDCAuthService.getUserFromAuthenticationResponse = async () => ObjectManagers.getInstance().UserManager.findOne({id: olga.id}) as Promise<UserDTO>;
      const req: any = {session: {}, sessionOptions: {}, query: {}, params: {}};
      let err: any = 'not-called';
      try {
        await AuthenticationMWs.oidcLogin(req, null!, (e?: any) => {
          err = e;
        });
      } finally {
        OIDCAuthService.getUserFromAuthenticationResponse = origGetUser;
      }
      expect(err).to.be.undefined;
      expect(req.session.rememberMe).to.be.true;
      expect(req.session.context.user).to.not.have.property('password');
      await expectAlive(toCookie(req.session));
    });

    it('ends timed out sessions', async () => {
      await createUser('gina');
      const session = await login('gina', true);
      expect(session.expires).to.be.greaterThan(Date.now());
      session.expires = Date.now() - 1;
      await expectEnded(session);
      // sessions without server side expiry (e.g.: created before it existed)
      const session2 = await login('gina');
      delete session2.expires;
      await expectEnded(session2);
    });

    it('extends the session on use', async () => {
      await createUser('hank');
      const session = await login('hank', true);
      session.expires = Date.now() + 1000;
      const r = await authenticate(session);
      expect(r.err).to.be.undefined;
      expect(r.req.session.expires).to.be.greaterThan(Date.now() + Config.Server.sessionTimeout - 10000);
      expect(r.req.sessionOptions.expires.getTime()).to.equal(r.req.session.expires);
    });

    it('rejects sessions without stamp', async () => {
      const ivy = await createUser('ivy', UserRoles.Admin);
      await expectEnded({context: {user: {id: ivy.id, name: 'ivy', role: UserRoles.Admin}}, expires: Date.now() + 10000});
    });

    it('rejects an unknown sharing key with CREDENTIAL_NOT_FOUND', async () => {
      const req: any = {
        session: {}, sessionOptions: {}, params: {}, body: {},
        query: {[QueryParams.gallery.sharingKey_query]: 'no_such_key'}
      };
      let err: ErrorDTO | undefined;
      await AuthenticationMWs.shareLogin(req, {} as any, (e?: any) => {
        err = e;
      });
      expect(err?.code).to.equal(ErrorCodes.CREDENTIAL_NOT_FOUND);
      expect(req.session.context).to.be.undefined;
    });

    it('ends the guest session of a deleted sharing', async () => {
      const owner = await createUser('owner', UserRoles.Admin);
      const sharingKey = await createSharing(owner);
      const session = await shareLogin(sharingKey);
      await expectAlive(toCookie(session));
      await ObjectManagers.getInstance().SharingManager.deleteSharing(sharingKey);
      await expectEnded(toCookie(session));
      await expectEnded(toCookie(session), sharingKey);
    });

    it('ends the guest session of an expired sharing', async () => {
      const owner = await createUser('owner', UserRoles.Admin);
      const sharingKey = await createSharing(owner, null!, Date.now() + 300);
      const session = await shareLogin(sharingKey);
      await expectAlive(toCookie(session));
      await new Promise(resolve => setTimeout(resolve, 400));
      await expectEnded(toCookie(session), sharingKey);
    });

    it('ends the guest sessions of a deleted user\'s sharings', async () => {
      const owner = await createUser('owner', UserRoles.Admin);
      const sharingKey = await createSharing(owner);
      const session = await shareLogin(sharingKey);
      await ObjectManagers.getInstance().UserManager.deleteUser(owner.id);
      await expectEnded(toCookie(session), sharingKey);
    });

    it('ends the guest session after the sharing changed', async () => {
      const owner = await createUser('owner', UserRoles.Admin);
      const sharingKey = await createSharing(owner, 'secret');
      const session = await shareLogin(sharingKey, 'secret');
      await expectAlive(toCookie(session));
      const sharing = await ObjectManagers.getInstance().SharingManager.findOne(sharingKey);
      await ObjectManagers.getInstance().SharingManager.updateSharing({
        id: sharing!.id,
        creator: owner,
        password: 'other',
        searchQuery: sharing!.searchQuery,
        expires: sharing!.expires
      } as any, true);
      await expectEnded(toCookie(session), sharingKey);
    });

    it('logs in a guest again with the key of a passwordless sharing', async () => {
      const owner = await createUser('owner', UserRoles.Admin);
      const sharingKey = await createSharing(owner);
      const session = await shareLogin(sharingKey);
      const sharing = await ObjectManagers.getInstance().SharingManager.findOne(sharingKey);
      await ObjectManagers.getInstance().SharingManager.updateSharing({
        id: sharing!.id,
        creator: owner,
        password: null,
        searchQuery: {type: SearchQueryTypes.directory, value: 'other', matchType: TextSearchQueryMatchTypes.exact_match} as TextSearch,
        expires: sharing!.expires
      } as any, true);
      const s = await expectAlive(toCookie(session), sharingKey);
      expect(s.stamp).to.not.equal(session.stamp);
    });
  });

  describe('remember me', async () => {
    const login = async (name: string, rememberMe: boolean) => {
      await ObjectManagers.getInstance().UserManager.createUser({name, password: 'pass', role: UserRoles.User} as UserDTO);
      const req: any = {
        session: {}, sessionOptions: {}, query: {}, params: {},
        body: {loginCredential: {username: name, password: 'pass', rememberMe}}
      };
      let err: any = 'not-called';
      await AuthenticationMWs.login(req, null!, (e?: any) => {
        err = e;
      });
      expect(err).to.be.undefined;
      return req;
    };

    beforeEach(() => {
      Config.Users.authenticationRequired = true;
    });

    it('makes the cookie outlive the browser session for the session timeout', async () => {
      const req = await login('remembered', true);
      expect(req.session.rememberMe).to.be.true;
      expect(req.sessionOptions.expires).to.be.instanceOf(Date);
      expect(req.sessionOptions.expires.getTime()).to.equal(req.session.expires);
      expect(req.session.expires).to.be.within(Date.now() + Config.Server.sessionTimeout - 10000, Date.now() + Config.Server.sessionTimeout);
    });

    it('keeps a browser session cookie without it', async () => {
      const req = await login('forgotten', false);
      expect(req.session.rememberMe).to.be.false;
      // neither expires nor maxAge: the browser drops the cookie when it closes
      expect(req.sessionOptions.expires).to.be.undefined;
      expect(req.sessionOptions.maxAge).to.be.undefined;
      // the server side timeout applies still
      expect(req.session.expires).to.be.greaterThan(Date.now());
    });
  });

  describe('inverseAuthenticate', async () => {

    it('should call next with error on authenticated', (done: (err?: any) => void) => {
      const req: any = {
        session: {},
        sessionOptions: {},
      };
      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).to.be.undefined;
          done();
        } catch (err) {
          done(err);
        }
      };
      AuthenticationMWs.inverseAuthenticate(req, null!, next);

    });


    it('should call next error on authenticated', (done: (err?: any) => void) => {
      const req: any = {
        session: {
          context: {
            user: 'A user'
          }
        },
        sessionOptions: {},
      };
      const next: any = (err: ErrorDTO) => {
        expect(err).not.to.be.undefined;
        expect(err.code).to.be.eql(ErrorCodes.ALREADY_AUTHENTICATED);
        done();
      };
      AuthenticationMWs.inverseAuthenticate(req, null!, next);

    });
  });

  describe('authorise', async () => {
    it('should call next on authorised', (done: (err?: any) => void) => {
      const req: any = {
        session: {
          context: {
            user: {
              role: UserRoles.LimitedGuest
            }
          }
        },
        sessionOptions: {}
      };
      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).to.be.undefined;
          done();
        } catch (err) {
          done(err);
        }
      };
      AuthenticationMWs.authorise(UserRoles.LimitedGuest)(req, null!, next);

    });

    it('should call next with error on not authorised', (done: (err?: any) => void) => {
      const req: any = {
        session: {
          context: {
            user: {
              role: UserRoles.LimitedGuest
            }
          }
        },
        sessionOptions: {}
      };
      const next: any = (err: ErrorDTO) => {
        expect(err).not.to.be.undefined;
        expect(err.code).to.be.eql(ErrorCodes.NOT_AUTHORISED);
        done();
      };
      AuthenticationMWs.authorise(UserRoles.Developer)(req, {
        status: () => {
          // empty
        }
      } as any, next);

    });
  });

  describe('login', async () => {


    describe('should call input ErrorDTO next on missing...', async () => {
      it('body', (done: (err?: any) => void) => {
        const req: any = {
          query: {},
          params: {}
        };
        const next: any = (err: ErrorDTO) => {
          expect(err).not.to.be.undefined;
          expect(err.code).to.be.eql(ErrorCodes.INPUT_ERROR);
          done();
        };
        AuthenticationMWs.login(req, null!, next);

      });

      it('loginCredential', (done: (err?: any) => void) => {
        const req: any = {
          body: {},
          query: {},
          params: {}
        };
        const next: any = (err: ErrorDTO) => {
          try {
            expect(err).not.to.be.undefined;
            expect(err.code).to.be.eql(ErrorCodes.INPUT_ERROR);
            done();
          } catch (err) {
            done(err);
          }
        };
        AuthenticationMWs.login(req, null!, next);


      });


      it('loginCredential content', (done: (err?: any) => void) => {
        const req: any = {
          body: {loginCredential: {}},
          query: {},
          params: {}
        };
        const next: any = (err: ErrorDTO) => {
          try {
            expect(err).not.to.be.undefined;
            expect(err.code).to.be.eql(ErrorCodes.INPUT_ERROR);
            done();
          } catch (err) {
            done(err);
          }
        };
        AuthenticationMWs.login(req, null!, next);


      });

    });

    it('should call next with error if password is empty string', (done: (err?: any) => void) => {
      const req: any = {
        body: {
          loginCredential: {
            username: 'aa',
            password: ''
          }
        },
        query: {},
        params: {}
      };
      const testUser = 'test user';
      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).not.to.be.undefined;
          expect(err.code).to.be.eql(ErrorCodes.INPUT_ERROR);
          done();
        } catch (err) {
          done(err);
        }
      };
      ObjectManagers.getInstance().UserManager = {
        findOne: () => {
          return Promise.resolve(testUser);
        }
      } as any;

      AuthenticationMWs.login(req, null!, next);
    });

    it('should call next with error on not finding user', (done: (err?: any) => void) => {
      const req: any = {
        body: {
          loginCredential: {
            username: 'aa',
            password: 'bb'
          }
        },
        query: {},
        params: {}
      };
      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).not.to.be.undefined;
          expect(err.code).to.be.eql(ErrorCodes.CREDENTIAL_NOT_FOUND);
          done();
        } catch (err) {
          done(err);
        }
      };
      ObjectManagers.getInstance().UserManager = {
        findOne: (_: never): Promise<UserDTO> => {
          return Promise.reject(null);
        }
      } as UserManager;
      AuthenticationMWs.login(req, null!, next);


    });

    it('should call next with user on the session on finding user', (done: (err?: any) => void) => {
      const req: any = {
        session: {},
        body: {
          loginCredential: {
            username: 'aa',
            password: 'bb'
          }
        },
        query: {},
        params: {}
      };
      const testUser = {name: 'test user', role: UserRoles.User};
      const testContext = {user: testUser};

      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).to.be.undefined;
          expect(req.session.context).to.be.eql(testContext);
          done();
        } catch (error) {
          console.error(error);
          done(error);
        }
      };

      ObjectManagers.getInstance().UserManager = {
        findOne: () => {
          return Promise.resolve(testUser);
        }
      } as any;

      // Add SearchManager mock to avoid errors in buildContext
      ObjectManagers.getInstance().SearchManager = {
        prepareAndBuildWhereQuery: () => {
          return Promise.resolve(null);
        }
      } as any;

      // @ts-expect-error the mock returns a partial SessionContext
      ObjectManagers.getInstance().SessionManager.buildContext = async (user: any) => {
        expect(user).to.deep.include(testUser);
        return testContext;
      };


      AuthenticationMWs.login(req, null!, next);
    });

    it('should create context with allowQuery', (done: (err?: any) => void) => {
      const req: any = {
        session: {},
        body: {
          loginCredential: {
            username: 'aa',
            password: 'bb'
          }
        },
        query: {},
        params: {}
      };

      const testUser = {
        name: 'testuser',
        role: UserRoles.Admin,
        allowQuery: {
          type: SearchQueryTypes.directory,
          text: '/allowed/path',
          matchType: TextSearchQueryMatchTypes.exact_match
        }
      };

      const projectionQuery = {someQueryObject: true};
      const testContext = {
        user: testUser,
        projectionQuery: projectionQuery
      };

      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).to.be.undefined;
          expect(req.session?.context).to.be.eql(testContext);
          done();
        } catch (e) {
          done(e);
        }
      };

      ObjectManagers.getInstance().UserManager = {
        findOne: () => {
          return Promise.resolve(testUser);
        }
      } as any;


      // @ts-expect-error the mock returns a partial SessionContext
      ObjectManagers.getInstance().SessionManager.buildContext = async (user: any) => {
        expect(user).to.deep.include(testUser);
        return testContext;
      };


      AuthenticationMWs.login(req, null!, next);
    });

    it('should create context with blockQuery', (done: (err?: any) => void) => {
      const req: any = {
        session: {},
        body: {
          loginCredential: {
            username: 'aa',
            password: 'bb'
          }
        },
        query: {},
        params: {}
      };

      const testUser = {
        name: 'testuser',
        role: UserRoles.Admin,
        blockQuery: {
          type: SearchQueryTypes.directory,
          text: '/blocked/path',
          matchType: TextSearchQueryMatchTypes.exact_match
        }
      };

      const projectionQuery = {someQueryObject: true};
      const testContext = {
        user: testUser,
        projectionQuery: projectionQuery
      };


      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).to.be.undefined;
          expect(req.session?.context).to.be.eql(testContext);
          done();
        } catch (e) {
          done(e);
        }
      };

      // @ts-expect-error a partial mock, not a full UserManager
      ObjectManagers.getInstance().UserManager = {
        findOne: () => {
          return Promise.resolve(testUser);
        }
      } as UserManager;

      ObjectManagers.getInstance().SearchManager = {
        prepareAndBuildWhereQuery: (query: any) => {
          // In real code, the blockQuery would be negated first
          expect(query).not.to.be.undefined;
          return Promise.resolve(projectionQuery);
        }
      } as any;

      // @ts-expect-error the mock returns a partial SessionContext
      ObjectManagers.getInstance().SessionManager.buildContext = async (user: any) => {
        expect(user).to.deep.include(testUser);
        return testContext;
      };

      AuthenticationMWs.login(req, null!, next);
    });

    it('should create context with both allowQuery and blockQuery', (done: (err?: any) => void) => {
      const req: any = {
        session: {},
        body: {
          loginCredential: {
            username: 'aa',
            password: 'bb'
          }
        },
        query: {},
        params: {}
      };

      const testUser = {
        name: 'testuser',
        role: UserRoles.Admin,
        allowQuery: {
          type: SearchQueryTypes.directory,
          text: '/allowed/path',
          matchType: TextSearchQueryMatchTypes.exact_match
        },
        blockQuery: {
          type: SearchQueryTypes.directory,
          text: '/blocked/path',
          matchType: TextSearchQueryMatchTypes.exact_match
        }
      };

      const projectionQuery = {someQueryObject: true};
      const testContext = {
        user: {
          ...testUser,
          projectionKey: 'some-hash-value'
        },
        projectionQuery: projectionQuery
      };

      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).to.be.undefined;
          expect(req.session.context).to.be.eql(testContext);
          expect(req.session.context.user.projectionKey).not.to.be.undefined;
          done();
        } catch (e) {
          done(e);
        }
      };

      // @ts-expect-error a partial mock, not a full UserManager
      ObjectManagers.getInstance().UserManager = {
        findOne: () => {
          return Promise.resolve({...testUser});
        }
      } as UserManager;

      ObjectManagers.getInstance().SearchManager = {
        prepareAndBuildWhereQuery: (query: any) => {
          // In the real code, this would be an AND query combining allowQuery and negated blockQuery
          expect(query.type).to.be.eql(SearchQueryTypes.AND);
          expect(query.list).to.have.lengthOf(2);
          return Promise.resolve(projectionQuery);
        }
      } as any;

      // @ts-expect-error the mock returns a partial SessionContext
      ObjectManagers.getInstance().SessionManager.buildContext = async (user: any) => {
        expect(user).to.deep.include({
          name: testUser.name,
          role: testUser.role
        });
        return testContext;
      };

      AuthenticationMWs.login(req, null!, next);
    });
  });

  describe('normalizePathParam', async () => {
    const run = (p: string | string[]): { err: ErrorDTO | undefined, value: string } => {
      const req: any = {params: {directory: p}};
      let err: ErrorDTO | undefined;
      AuthenticationMWs.normalizePathParam('directory')(req, {} as any, (e?: unknown) => {
        err = e as ErrorDTO;
      });
      return {err, value: req.params.directory};
    };

    it('should reject paths escaping the base folder', () => {
      for (const p of ['..', '../', '../..', 'a/../..', '../x.jpg', 'a/../../x.jpg', '..\\x.jpg'.replace('\\', path.sep)]) {
        const ret = run(p);
        expect(ret.err, p).to.be.instanceOf(ErrorDTO);
        expect(ret.err!.code, p).to.equal(ErrorCodes.INPUT_ERROR);
      }
    });

    it('should normalize paths inside the base folder', () => {
      expect(run(undefined!)).to.deep.equal({err: undefined, value: path.sep});
      expect(run('a/b.jpg')).to.deep.equal({err: undefined, value: path.normalize('a/b.jpg')});
      expect(run('a/../b.jpg')).to.deep.equal({err: undefined, value: 'b.jpg'});
      expect(run('/a/b.jpg')).to.deep.equal({err: undefined, value: path.normalize('/a/b.jpg')});
      expect(run('..foo.jpg')).to.deep.equal({err: undefined, value: '..foo.jpg'});
    });

    // Express 5 gives a wildcard param (/*directory) as its decoded segments
    it('should join and normalize wildcard params', () => {
      expect(run(['a', 'b.jpg'])).to.deep.equal({err: undefined, value: path.normalize('a/b.jpg')});
      expect(run(['árvíz', 'tükör fúró.jpg'])).to.deep.equal({err: undefined, value: path.normalize('árvíz/tükör fúró.jpg')});
      expect(run(['a', '..', 'b.jpg'])).to.deep.equal({err: undefined, value: 'b.jpg'});
      expect(run(['', ''])).to.deep.equal({err: undefined, value: path.sep});
      // a leading '/' makes it absolute, so '..' stops at the base folder
      expect(run(['', '..', 'x'])).to.deep.equal({err: undefined, value: path.normalize('/x')});
    });

    it('should reject wildcard params escaping the base folder', () => {
      // a segment can contain a decoded '/' (from %2F)
      for (const p of [['..'], ['..', 'x.jpg'], ['a', '..', '..'], ['../x.jpg'], ['a/../..', 'x.jpg']]) {
        const ret = run(p);
        expect(ret.err, p.join('|')).to.be.instanceOf(ErrorDTO);
        expect(ret.err!.code, p.join('|')).to.equal(ErrorCodes.INPUT_ERROR);
      }
    });
  });

  describe('authoriseMedia', async () => {

    const buildReq = (mediaRelPath: string) => ({
      session: {
        context: {
          user: {role: UserRoles.LimitedGuest}
        }
      },
      params: {
        mediaPath: path.normalize(mediaRelPath)
      }
    });

    const run = (req: any) => new Promise((resolve) => {
      const res = {sendStatus: (code: number) => resolve(code)} as any;
      const next = () => resolve('ok');
      const mw = AuthenticationMWs.authoriseMedia('mediaPath');
      // Normalization is called by the router, mimic it here
      AuthenticationMWs.normalizePathParam('mediaPath')(req as any, {} as any, () => {
        (mw as any)(req as any, res, next);
      });
    });

    it('should call next if GalleryManager.authoriseMedia allows', async () => {
      const req = buildReq('/allowed/dir/photo.jpg');

      // Mock GalleryManager to allow
      (ObjectManagers.getInstance() as any).GalleryManager = {
        authoriseMedia: async (_session: any, _mediaPath: string) => true
      } as any;

      const result = await run(req);
      expect(result).to.eql('ok');
    });

    it('should deny (404) if GalleryManager.authoriseMedia denies', async () => {
      const req = buildReq('/allowed/dir/photo.jpg');

      // Mock GalleryManager to deny
      (ObjectManagers.getInstance() as any).GalleryManager = {
        authoriseMedia: async (_session: any, _mediaPath: string) => false
      } as any;

      const result = await run(req);
      expect(result).to.eql(404);
    });

    it('should deny (404) on error thrown by GalleryManager.authoriseMedia', async () => {
      const req = buildReq('/allowed/dir/photo.jpg');

      (ObjectManagers.getInstance() as any).GalleryManager = {
        authoriseMedia: async () => {
          throw new Error('db error');
        }
      } as any;

      const result = await run(req);
      expect(result).to.eql(404);
    });
  });

  describe('authoriseMetaFiles', async () => {
    const buildReq = (metaPath: string) => ({
      session: {
        context: {
          user: {role: UserRoles.LimitedGuest}
        }
      },
      params: {
        metaPath: path.normalize(metaPath)
      }
    });

    const run = (req: any) => new Promise((resolve) => {
      const res = {sendStatus: (code: number) => resolve(code)} as any;
      const next = () => resolve('ok');
      const mw = AuthenticationMWs.authoriseMetaFiles('metaPath');
      AuthenticationMWs.normalizePathParam('metaPath')(req as any, {} as any, () => {
        (mw as any)(req as any, res, next);
      });
    });

    it('should call next if GalleryManager.authoriseMetaFile allows', async () => {
      const req = buildReq('/some/dir/notes.md');
      (ObjectManagers.getInstance() as any).GalleryManager = {
        authoriseMetaFile: async (_session: any, _path: string) => true
      } as any;
      const result = await run(req);
      expect(result).to.eql('ok');
    });

    it('should deny if GalleryManager.authoriseMetaFile denies', async () => {
      const req = buildReq('/some/dir/notes.md');
      (ObjectManagers.getInstance() as any).GalleryManager = {
        authoriseMetaFile: async (_session: any, _path: string) => false
      } as any;
      const result = await run(req);
      expect(result).to.eql(404); // same as not existing
    });

    it('should deny (404) on error thrown by GalleryManager.authoriseMetaFile', async () => {
      const req = buildReq('/some/dir/notes.md');
      (ObjectManagers.getInstance() as any).GalleryManager = {
        authoriseMetaFile: async () => {
          throw new Error('db error');
        }
      } as any;
      const result = await run(req);
      expect(result).to.eql(404); // same as not existing
    });
  });

  describe('logout', async () => {
    it('should call next on logout', (done: (err?: any) => void) => {
      const req: any = {
        session: {
          context: {
            user: {
              role: UserRoles.LimitedGuest
            }
          }
        }
      };
      const next: any = (err: ErrorDTO) => {
        try {
          expect(err).to.be.undefined;
          expect(req.session.context).to.be.undefined;
          done();
        } catch (err) {
          done(err);
        }
      };
      AuthenticationMWs.logout(req, null!, next);

    });

  });


  describe('authoriseDirectory', async () => {
    const dq = (value: string, matchType = TextSearchQueryMatchTypes.exact_match): DirectorySearch =>
      ({type: SearchQueryTypes.directory, value, matchType});

    const userContext = (u: any) => ObjectManagers.getInstance().SessionManager.buildContext({
      id: 1, name: 'user', role: UserRoles.User, overrideAllowBlockList: true, ...u
    });

    const authorise = async (context: SessionContext, directory: string) => {
      const req: any = {session: {context}, params: {directory: path.normalize(directory)}, query: {}};
      let nextArgs: any[] = null!;
      await AuthenticationMWs.authoriseDirectory('directory')(req, {} as any, (...args: any[]) => {
        nextArgs = args;
      });
      const code: ErrorCodes | null = (nextArgs[0] as ErrorDTO | undefined)?.code ?? null;
      return {req, code, nextArgs};
    };

    it('lets available directories through', async () => {
      const ctx = await userContext({allowDirectoryList: [dq('public/*', TextSearchQueryMatchTypes.globMatch)]});
      const r = await authorise(ctx, 'public/sub');
      expect(r.nextArgs).to.deep.equal([]);
      expect(r.code).to.be.null;
      expect(r.req.directoryAccess).to.equal(DirectoryAccessTypes.available);
    });

    it('lets parents of available directories through', async () => {
      const ctx = await userContext({allowDirectoryList: [dq('public/sub')]});
      const r = await authorise(ctx, 'public');
      expect(r.nextArgs).to.deep.equal([]);
      expect(r.req.directoryAccess).to.equal(DirectoryAccessTypes.parent);
    });

    it('stops with not found for not available directories', async () => {
      const ctx = await userContext({
        allowDirectoryList: [dq('public/*', TextSearchQueryMatchTypes.globMatch)],
        blockDirectoryList: [dq('public/private')]
      });
      for (const d of ['other', 'public/private', 'publicity']) {
        const r = await authorise(ctx, d);
        expect(r.nextArgs[0], d).to.be.instanceOf(ErrorDTO);
        expect((r.nextArgs[0] as ErrorDTO).code, d).to.equal(ErrorCodes.DIRECTORY_NOT_FOUND);
        // GalleryMWs.listDirectory answers not existing directories with the same error (see its spec)
        expect(r.nextArgs, d).to.deep.equal([new ErrorDTO(ErrorCodes.DIRECTORY_NOT_FOUND, 'Directory not found')]);
        expect(r.req.directoryAccess, d).to.be.undefined;
      }
    });

    it('answers the same for not available and not existing directories', async () => {
      const ctx = await userContext({blockDirectoryList: [dq('private/*', TextSearchQueryMatchTypes.globMatch)]});
      const existing = await authorise(ctx, 'private');
      const notExisting = await authorise(ctx, 'private/not_existing_' + Date.now());
      expect(notExisting.code).to.equal(existing.code);
      expect(notExisting.nextArgs).to.deep.equal(existing.nextArgs);
    });

    it('sharing users can not open parents', async () => {
      const sm = ObjectManagers.getInstance().SessionManager;
      const ctx = await sm.buildContext(sm.createSharingUser({
        sharingKey: 'key',
        directoryQuery: dq('public/*', TextSearchQueryMatchTypes.globMatch),
        defaultSearchView: {type: SearchQueryTypes.any_text, value: 'x'},
        creator: {id: 1, name: 'creator', role: UserRoles.Admin}
      } as any));
      expect((await authorise(ctx, 'public')).req.directoryAccess).to.equal(DirectoryAccessTypes.available);
      expect((await authorise(ctx, 'public/sub')).req.directoryAccess).to.equal(DirectoryAccessTypes.available);
      expect((await authorise(ctx, '/')).code).to.equal(ErrorCodes.DIRECTORY_NOT_FOUND);
      expect((await authorise(ctx, 'other')).code).to.equal(ErrorCodes.DIRECTORY_NOT_FOUND);
    });

    it('fails closed', async () => {
      const r = await authorise(undefined!, 'public');
      expect(r.code).to.equal(ErrorCodes.DIRECTORY_NOT_FOUND);
      const ctx = await userContext({});
      (ctx.directoryAccess as any).blockList = {}; // broken context
      const r2 = await authorise(ctx, 'public');
      expect(r2.code).to.equal(ErrorCodes.DIRECTORY_NOT_FOUND);
    });
  });

  describe('failed login log (fail2ban)', async () => {
    const origWarn = Logger.warn;
    let warnings: string[];

    beforeEach(() => {
      warnings = [];
      Logger.warn = (...args: unknown[]) => {
        warnings.push(args.join(' '));
      };
      NotificationManager.notifications = [];
      (AuthenticationMWs as any).proxyWarningShown = false;
      Config.Server.trustProxy = 'false';
    });

    afterEach(() => {
      Logger.warn = origWarn;
      NotificationManager.notifications = [];
      Config.Server.trustProxy = 'false';
    });

    const failLogin = async (username: string, headers: Record<string, string> = {}): Promise<void> => {
      const req: any = {
        ip: '203.0.113.7',
        headers,
        body: {loginCredential: {username, password: 'wrong'}},
        query: {},
        params: {}
      };
      ObjectManagers.getInstance().UserManager = {
        findOne: () => Promise.resolve(null)
      } as any;
      await new Promise<void>((resolve) => AuthenticationMWs.login(req, null!, () => resolve()));
    };

    it('logs the client IP in a stable format', async () => {
      await failLogin('admin');
      expect(warnings).to.have.length(1);
      expect(warnings[0]).to.equal('AuthenticationMWs Failed login from IP `203.0.113.7` for user:"admin", the user does not exist');
    });

    it('does not let the username start a new (forged) log line', async () => {
      await failLogin('x\n1/1/2026, 1:00:00 AM[WARN_] AuthenticationMWs Failed login from IP `192.168.1.50` for user:y');
      expect(warnings).to.have.length(1);
      expect(warnings[0]).to.not.contain('\n');
      expect(warnings[0]).to.match(/^AuthenticationMWs Failed login from IP `203\.0\.113\.7` for user:"x\\n/);
    });

    it('warns once when a proxy is not trusted', async () => {
      await failLogin('a', {'x-forwarded-for': '198.51.100.1'});
      await failLogin('b', {'x-forwarded-for': '198.51.100.1'});
      expect(warnings.filter(w => w.includes('Server.trustProxy'))).to.have.length(1);
      expect(NotificationManager.notifications).to.have.length(1);
      expect(NotificationManager.notifications[0].message).to.contain('Server.trustProxy');
    });

    it('does not warn about the proxy without one or when it is trusted', async () => {
      await failLogin('a');
      Config.Server.trustProxy = 'uniquelocal';
      await failLogin('b', {'x-forwarded-for': '198.51.100.1'});
      expect(warnings.filter(w => w.includes('Server.trustProxy'))).to.have.length(0);
      expect(NotificationManager.notifications).to.have.length(0);
    });
  });
});
