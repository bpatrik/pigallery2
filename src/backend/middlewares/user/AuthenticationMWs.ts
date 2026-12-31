import * as crypto from 'node:crypto';
import {NextFunction, Request, Response} from 'express';
import {ErrorCodes, ErrorDTO} from '../../../common/entities/Error';
import {UserRoles,} from '../../../common/entities/UserDTO';
import {ObjectManagers} from '../../model/ObjectManagers';
import {Config} from '../../../common/config/private/Config';
import {PasswordHelper} from '../../model/PasswordHelper';
import {Utils} from '../../../common/Utils';
import {QueryParams} from '../../../common/QueryParams';
import * as path from 'node:path';
import {Logger} from '../../Logger';
import {SessionUser, SessionContext} from '../../model/SessionContext';
import {Brackets} from 'typeorm';
import {DirectoryAccess, DirectoryAccessTypes} from '../../model/DirectoryAccess';
import {OIDCAuthService} from './OIDCAuthService';
import {RequestParams} from '../RequestParams';
import {RequestSession} from '../RequestSession';
import {LoginCredential} from '../../../common/entities/LoginCredential';
import {NotificationManager} from '../../model/NotifocationManager';
import {ProjectPath} from '../../ProjectPath';

const LOG_TAG = 'AuthenticationMWs';

export class AuthenticationMWs {
  private static proxyWarningShown = false;

  /**
   * Ids of sessions that were logged out (or replaced by a new login), kept
   * until the cookie would have expired anyway. The session itself lives in
   * the cookie, so without this a response that was sent before the logout
   * but answered after it would put the session cookie back and undo the
   * logout. The set is in memory only: the race lasts one request, so
   * losing it on a restart is harmless.
   */
  private static revokedSessionIds = new Map<string, number>();

  private static revokeSession(req: Request): void {
    const sessionId = req.session.sessionId;
    if (typeof sessionId !== 'string' || sessionId === '') {
      return;
    }
    // a response sent before the logout extended the expiry of its cookie,
    // so keep the id at least one full session timeout from now
    const until = Math.max(req.session.expires || 0, Date.now() + Config.Server.sessionTimeout);
    AuthenticationMWs.revokedSessionIds.set(sessionId, until);
    AuthenticationMWs.pruneRevokedSessions();
  }

  private static isSessionRevoked(sessionId: string | undefined): boolean {
    if (typeof sessionId !== 'string' || sessionId === '') {
      return false;
    }
    AuthenticationMWs.pruneRevokedSessions();
    return AuthenticationMWs.revokedSessionIds.has(sessionId);
  }

  private static pruneRevokedSessions(): void {
    const now = Date.now();
    for (const [sessionId, until] of AuthenticationMWs.revokedSessionIds) {
      if (until <= now) {
        AuthenticationMWs.revokedSessionIds.delete(sessionId);
      }
    }
  }

  public static async tryAuthenticate(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Users.authenticationRequired === false) {
      const user = ObjectManagers.getInstance().UserManager.getUnAuthenticatedUser();
      req.session.context = await ObjectManagers.getInstance().SessionManager.buildContext(user);
      return next();
    }
    try {
      // the page rendering uses the session user too
      await AuthenticationMWs.restoreSession(req);
      const user = await AuthenticationMWs.getSharingUser(req);
      if (user) {
        await AuthenticationMWs.startSession(req, user);
      }
      // eslint-disable-next-line no-empty
    } catch {
    }

    return next();
  }

  public static async authenticate(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Users.authenticationRequired === false) {
      const user = ObjectManagers.getInstance().UserManager.getUnAuthenticatedUser();
      req.session.context = await ObjectManagers.getInstance().SessionManager.buildContext(user);
      return next();
    }

    try {
      // if already authenticated, do not try to use sharing authentication
      if (await AuthenticationMWs.restoreSession(req)) {
        return next();
      }
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.INTERNAL, null, err));
    }

    let user;
    try {
      user = await AuthenticationMWs.getSharingUser(req);
    } catch {
      // no sharing user, handled below
    }

    // no sharing user yet (eg.: its password protected)
    if (!user) {
      return next(
        new ErrorDTO(ErrorCodes.NOT_AUTHENTICATED_SHARING, 'Not authenticated sharing')
      );
    }


    try {
      await AuthenticationMWs.startSession(req, user);
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.INTERNAL, null, err));
    }
    return next();
  }

  public static normalizePathParam(
    paramName: string
  ): (req: Request, res: Response, next: NextFunction) => void {
    return function normalizePathParam(
      req: Request,
      res: Response,
      next: NextFunction
    ): void {
      const p = ProjectPath.normalizeRequestPath(RequestParams.get(req, paramName));
      if (p === null) {
        return next(new ErrorDTO(ErrorCodes.INPUT_ERROR, 'Invalid path'));
      }
      req.params[paramName] = p;
      return next();
    };
  }


  public static authoriseMetaFiles(
    paramName: string
  ): (req: Request, res: Response, next: NextFunction) => Promise<void> {
    return async function authoriseMetaFiles(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const p = RequestParams.getRequired(req, paramName);

        if (!await ObjectManagers.getInstance().GalleryManager.authoriseMetaFile(RequestSession.getContext(req), p)) {
          res.sendStatus(404); // same as not existing
          return;
        }

        return next();
      } catch (e) {
        // On error, fail closed to be safe
        Logger.warn(LOG_TAG, 'authoriseMetaFiles error:', e);
        res.sendStatus(404); // same as not existing
        return;
      }
    };
  }

  /**
   * Authorises the directory against the directory allow and block lists of the session (see DirectoryAccess).
   * Not available directories get the same error as not existing ones, so it can't be used to find out if a directory exists.
   * It sets req.directoryAccess for the next middlewares.
   */
  public static authoriseDirectory(
    paramName: string
  ): (req: Request, res: Response, next: NextFunction) => Promise<void> {
    return async function authoriseDirectory(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const dirRelPath: string = RequestParams.get(req, paramName) || path.sep;
        const access = req.session.context?.directoryAccess
          ? await req.session.context.directoryAccess.getAccess(dirRelPath)
          : DirectoryAccessTypes.none;
        if (access === DirectoryAccessTypes.none) {
          return AuthenticationMWs.directoryNotFound(next);
        }
        req.directoryAccess = access;
        return next();
      } catch (e) {
        // On error, fail closed to be safe
        Logger.warn(LOG_TAG, 'authoriseDirectory error:', e);
        return AuthenticationMWs.directoryNotFound(next);
      }
    };
  }

  /**
   * The response for not existing and not available directories. They need to be the same:
   * GalleryMWs.listDirectory answers not existing directories with the same status and error.
   */
  /**
   * Logs a failed login in a stable format for fail2ban (see docs/setup/advanced/fail2ban.md):
   * Failed login from IP `<ip>` <details>
   * User input in details must be JSON.stringify-ed: a raw newline would start a new log line
   * that the client controls, e.g. a fake failed login of someone else's IP.
   */
  private static logFailedLogin(req: Request, details: string): void {
    Logger.warn(LOG_TAG, 'Failed login from IP `' + req.ip + '` ' + details);
  }

  /**
   * Behind a reverse proxy, req.ip is the proxy's IP unless Server.trustProxy is set,
   * so fail2ban would only ever see (and ban) the proxy. Tell the admin once.
   */
  private static warnIfBehindUntrustedProxy(req: Request): void {
    if (AuthenticationMWs.proxyWarningShown ||
      Config.Server.trustProxy !== 'false' ||
      !req.headers?.['x-forwarded-for']) {
      return;
    }
    AuthenticationMWs.proxyWarningShown = true;
    const msg = 'The request came through a reverse proxy (it has an X-Forwarded-For header), but Server.trustProxy does not trust it, ' +
      'so failed logins are logged with the proxy\'s IP (' + req.ip + ') instead of the client\'s. ' +
      'Set Server.trustProxy (e.g. to "uniquelocal") so tools like fail2ban see the real IP.';
    Logger.warn(LOG_TAG, msg);
    NotificationManager.warning(msg);
  }

  private static directoryNotFound(next: NextFunction): void {
    return next(new ErrorDTO(ErrorCodes.DIRECTORY_NOT_FOUND, 'Directory not found'));
  }

  public static authoriseMedia(
    paramName: string
  ): (req: Request, res: Response, next: NextFunction) => Promise<void> {
    return async function authoriseMedia(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const mediaRelPath = RequestParams.getRequired(req, paramName);

        if (!await ObjectManagers.getInstance().GalleryManager.authoriseMedia(RequestSession.getContext(req), mediaRelPath)) {
          res.sendStatus(404); // same as a not existing media, so it can't be used to probe paths
          return;
        }


        return next();
      } catch (e) {
        // On error, fail closed to be safe
        Logger.warn(LOG_TAG, 'authoriseMedia error:', e);
        res.sendStatus(404); // same as a not existing media, so it can't be used to probe paths
        return;
      }
    };
  }

  public static authorise(
    role: UserRoles
  ): (req: Request, res: Response, next: NextFunction) => void {
    return function authorise(
      req: Request,
      res: Response,
      next: NextFunction
    ): void {
      // fail closed: a request without session is not authorised
      const userRole = req.session.context?.user.role;
      if (userRole === undefined || userRole < role) {
        return next(new ErrorDTO(ErrorCodes.NOT_AUTHORISED));
      }
      return next();
    };
  }

  public static async shareLogin(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Sharing.enabled === false) {
      return next();
    }
    AuthenticationMWs.warnIfBehindUntrustedProxy(req);
    const sharingKey = AuthenticationMWs.getSharingKey(req);
    // not enough parameter
    if (!sharingKey) {
      return next(
        new ErrorDTO(ErrorCodes.INPUT_ERROR, 'no sharing key provided')
      );
    }

    try {
      const body = req.body as { password?: string } | undefined;
      const password = (body ? body.password : null) || null;
      const sharing = await ObjectManagers.getInstance().SharingManager.findOne(sharingKey);

      if (
        !sharing ||
        sharing.expires < Date.now() ||
        ((Config.Sharing.passwordRequired === true ||
            sharing.password) &&
          !PasswordHelper.comparePassword(password, sharing.password))
      ) {
        AuthenticationMWs.logFailedLogin(req, 'with sharing:' + JSON.stringify(sharingKey) + ', bad password');
        return next(new ErrorDTO(ErrorCodes.CREDENTIAL_NOT_FOUND));
      }

      await AuthenticationMWs.startSession(req, ObjectManagers.getInstance().SessionManager.createSharingUser(sharing));
      return next();
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, null, err));
    }
  }

  public static inverseAuthenticate(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    if (typeof req.session.context?.user !== 'undefined') {
      return next(new ErrorDTO(ErrorCodes.ALREADY_AUTHENTICATED));
    }
    return next();
  }

  public static async login(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void | Response> {
    if (Config.Users.authenticationRequired === false) {
      return res.sendStatus(404);
    }
    AuthenticationMWs.warnIfBehindUntrustedProxy(req);

    // not enough parameters
    const body = req.body as { loginCredential?: Partial<LoginCredential> } | undefined;
    if (
      typeof body === 'undefined' ||
      typeof body.loginCredential === 'undefined' ||
      typeof body.loginCredential.username !== 'string' ||
      typeof body.loginCredential.password !== 'string' ||
      body.loginCredential.username.length === 0 ||
      body.loginCredential.password.length === 0
    ) {
      AuthenticationMWs.logFailedLogin(req, 'no user or password provided');
      return next(
        new ErrorDTO(
          ErrorCodes.INPUT_ERROR,
          'not all parameters are included for loginCredential'
        )
      );
    }
    const credential = body.loginCredential;
    try {
      // let's find the user
      const user = await ObjectManagers.getInstance().UserManager.findOne({
        name: credential.username,
        password: credential.password,
      });
      if (!user) {
        throw new Error('No entry found');
      }
      await AuthenticationMWs.startSession(req, user, credential.rememberMe);
      return next();
    } catch (err) {
      // tell the admin in the log if the user is missing, e.g. because the DB got rebuilt; the client never learns it
      const exists = !!(await ObjectManagers.getInstance().UserManager.findOne({name: credential.username}).catch(() => null));
      AuthenticationMWs.logFailedLogin(req, 'for user:' + JSON.stringify(credential.username)
        + (exists ? ', bad password' : ', the user does not exist'));
      return next(
        new ErrorDTO(
          ErrorCodes.CREDENTIAL_NOT_FOUND,
          'credentials not found during login',
          err
        )
      );
    }
  }

  public static async oidcLogin(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = await OIDCAuthService.getUserFromAuthenticationResponse(req);
      await AuthenticationMWs.startSession(req, user, true);
      return next();
    } catch (err) {
      return next(err);
    }
  }

  /**
   * Starts the session again from the current DB row of its user,
   * so changing the own user (e.g.: the password) does not end the session. Use it after user changes.
   */
  public static async refreshSession(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const id = req.session.context?.user?.id;
    if (typeof id !== 'number') {
      return next();
    }
    try {
      const user = await ObjectManagers.getInstance().UserManager.findOne({id});
      if (user) {
        await AuthenticationMWs.startSession(req, user, req.session.rememberMe);
      }
      return next();
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, null, err));
    }
  }

  public static logout(req: Request, res: Response, next: NextFunction): void {
    AuthenticationMWs.revokeSession(req);
    delete req.session.context;
    delete req.session.stamp;
    delete req.session.rememberMe;
    delete req.session.sessionId;
    return next();
  }

  /**
   * Logs in the user (or sharing guest) for this session.
   * Only "remember me" sessions survive closing the browser.
   */
  private static async startSession(req: Request, user: SessionUser, rememberMe = false): Promise<void> {
    const sm = ObjectManagers.getInstance().SessionManager;
    const sessionUser = Utils.clone(user);
    delete sessionUser.password;
    // Starting the same session again (a sharing link on every request, a
    // refreshed session, logging in as the same user) keeps its id:
    // revoking it would end the parallel requests that still carry the
    // cookie from before. Only a different user or sharing replaces it,
    // and then the old cookie must not come back.
    const identity = (u: SessionUser): string => u.usedSharingKey ? 'sharing:' + u.usedSharingKey : 'user:' + u.id;
    const current = req.session.context?.user;
    if (!current || identity(current) !== identity(sessionUser) ||
      typeof req.session.sessionId !== 'string' || req.session.sessionId === '' ||
      AuthenticationMWs.isSessionRevoked(req.session.sessionId)) {
      AuthenticationMWs.revokeSession(req);
      req.session.sessionId = crypto.randomUUID();
    }
    req.session.context = await sm.buildContext(sessionUser);
    req.session.stamp = await sm.getSessionStamp(sessionUser);
    req.session.rememberMe = rememberMe;
    AuthenticationMWs.extendSession(req);
  }

  /**
   * The session is stored in the cookie. It ends if it timed out or its user or sharing got deleted or changed
   * (see SessionManager.getSessionStamp).
   * Returns false if there is no session (anymore).
   */
  private static async restoreSession(req: Request): Promise<boolean> {
    const context = req.session.context;
    if (typeof context === 'undefined') {
      return false;
    }
    // A cookie from before session ids existed ends here instead of
    // getting an id now: parallel requests carrying it would each mint a
    // different id, and a logout could only revoke the one it was shown,
    // so a late response with another would log the user back in. The
    // user logs in once after the update and gets an id then.
    if (typeof req.session.sessionId !== 'string' || req.session.sessionId === '' ||
      AuthenticationMWs.isSessionRevoked(req.session.sessionId) ||
      !context?.user || !(req.session.expires > Date.now()) || !req.session.stamp ||
      req.session.stamp !== await ObjectManagers.getInstance().SessionManager.getSessionStamp(context.user)) {
      delete req.session.context;
      delete req.session.stamp;
      delete req.session.rememberMe;
      delete req.session.sessionId;
      return false;
    }
    // fix context. projectionQuery gets lost in the session between calls
    // Brackets do not survive serialization, so rebuild the context if they are not real Brackets anymore (fail closed)
    if (AuthenticationMWs.isContextBroken(context)) {
      req.session.context = await ObjectManagers.getInstance().SessionManager.buildContext(context.user);
    }
    AuthenticationMWs.extendSession(req);
    return true;
  }

  /**
   * Sessions expire after Server.sessionTimeout of inactivity.
   */
  private static extendSession(req: Request): void {
    req.session.expires = Date.now() + Config.Server.sessionTimeout;
    if (req.session.rememberMe) {
      req.sessionOptions.expires = new Date(req.session.expires);
    }
  }

  /**
   * Returns true if the prebuilt queries of the context got lost (e.g.: during session serialization)
   */
  private static isContextBroken(context: SessionContext): boolean {
    if (!context.user.projectionKey) {
      return false; // context was never built
    }
    // Rebuild also if there is no projection, so config changes (e.g.: new allow/block lists) are applied
    if (!(context.projectionQuery instanceof Brackets)) {
      return true;
    }
    // its methods and SQL filters are lost too
    return !(context.directoryAccess instanceof DirectoryAccess);
  }

  private static getSharingKey(req: Request): string | undefined {
    return (req.query[QueryParams.gallery.sharingKey_query] as string) ||
      RequestParams.get(req, QueryParams.gallery.sharingKey_params);
  }

  private static async getSharingUser(req: Request): Promise<SessionUser | null> {
    const sharingKey = this.getSharingKey(req);
    if (
      Config.Sharing.enabled === false || !(typeof sharingKey === 'string' && sharingKey !== '')
    ) {
      return null;
    }
    const sharing = await ObjectManagers.getInstance().SharingManager.findOne(sharingKey);
    if (!sharing || sharing.expires < Date.now()) {
      return null;
    }

    // no 'free login' if passwords are required, or it is set
    if (
      Config.Sharing.passwordRequired === true ||
      sharing.password
    ) {
      return null;
    }

    return ObjectManagers.getInstance().SessionManager.createSharingUser(sharing);

  }
}
