import {NextFunction, Request, Response} from 'express';
import {ErrorCodes, ErrorDTO} from '../../../common/entities/Error';
import {ObjectManagers} from '../../model/ObjectManagers';
import {Utils} from '../../../common/Utils';
import {Config} from '../../../common/config/private/Config';
import {RequestParams} from '../RequestParams';
import {UserDTO, UserRoles} from '../../../common/entities/UserDTO';
import {UserSettingsDTO} from '../../../common/entities/UserSettingsDTO';
import {RequestSession} from '../RequestSession';

export class UserMWs {
  public static async createUser(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Users.authenticationRequired === false) {
      return next(new ErrorDTO(ErrorCodes.USER_MANAGEMENT_DISABLED));
    }
    const body = req.body as { newUser?: UserDTO } | undefined;
    if (
      typeof body === 'undefined' ||
      typeof body.newUser === 'undefined'
    ) {
      return next();
    }

    if (UserMWs.isAboveOwnRole(req, body.newUser.role)) {
      return next(new ErrorDTO(ErrorCodes.USER_CREATION_ERROR, 'The role is not valid or above your own.'));
    }
    try {
      // only the fields an admin may set, e.g. not the link to an OIDC account
      const {name, password, role, overrideAllowBlockList, allowQuery, blockQuery, allowDirectoryList, blockDirectoryList} = body.newUser;
      await ObjectManagers.getInstance().UserManager.createUser({
        name, password, role, overrideAllowBlockList, allowQuery, blockQuery, allowDirectoryList, blockDirectoryList
      } as UserDTO);
      return next();
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.USER_CREATION_ERROR, null, err));
    }
  }

  public static async deleteUser(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Users.authenticationRequired === false) {
      return next(new ErrorDTO(ErrorCodes.USER_MANAGEMENT_DISABLED));
    }
    if (
      typeof req.params === 'undefined' ||
      typeof RequestParams.get(req, 'id') === 'undefined'
    ) {
      return next();
    }

    try {
      // the sessions of the deleted user end on their next request (see AuthenticationMWs.authenticate)
      await ObjectManagers.getInstance().UserManager.deleteUser(
        parseInt(RequestParams.getRequired(req, 'id'), 10)
      );
      return next();
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, null, err));
    }
  }

  public static async changeRole(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Users.authenticationRequired === false) {
      return next(new ErrorDTO(ErrorCodes.USER_MANAGEMENT_DISABLED));
    }
    const body = req.body as { newRole?: UserRoles } | undefined;
    if (
      typeof req.params === 'undefined' ||
      typeof RequestParams.get(req, 'id') === 'undefined' ||
      typeof body === 'undefined' ||
      typeof body.newRole === 'undefined'
    ) {
      return next();
    }

    if (UserMWs.isAboveOwnRole(req, body.newRole)) {
      return next(new ErrorDTO(ErrorCodes.INPUT_ERROR, 'The role is not valid or above your own.'));
    }
    try {
      await ObjectManagers.getInstance().UserManager.changeRole(
        parseInt(RequestParams.getRequired(req, 'id'), 10),
        body.newRole
      );
      return next();
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, null, err));
    }
  }

  public static async updateSettings(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Users.authenticationRequired === false) {
      return next(new ErrorDTO(ErrorCodes.USER_MANAGEMENT_DISABLED));
    }
    const body = req.body as { settings?: UserSettingsDTO } | undefined;
    if (
      typeof req.params === 'undefined' ||
      typeof RequestParams.get(req, 'id') === 'undefined' ||
      typeof body === 'undefined' ||
      typeof body.settings === 'undefined'
    ) {
      return next();
    }

    try {
      const updatedUser = await ObjectManagers.getInstance().UserManager.updateSettings(
        parseInt(RequestParams.getRequired(req, 'id'), 10),
        body.settings
      );
      if (req.session?.context?.user?.id === updatedUser.id) {
        //clean up after a change
        await ObjectManagers.getInstance().ProjectedCacheManager.cleanupNonExistingProjections();
      }
      return next();
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, 'Can\'t update user settings', err));
    }
  }

  public static async unlinkOidc(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Users.authenticationRequired === false) {
      return next(new ErrorDTO(ErrorCodes.USER_MANAGEMENT_DISABLED));
    }
    if (
      typeof req.params === 'undefined' ||
      typeof RequestParams.get(req, 'id') === 'undefined'
    ) {
      return next();
    }

    try {
      await ObjectManagers.getInstance().UserManager.setOidcSubject(
        parseInt(RequestParams.getRequired(req, 'id'), 10),
        null
      );
      return next();
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, null, err));
    }
  }

  public static async listUsers(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (Config.Users.authenticationRequired === false) {
      return next(new ErrorDTO(ErrorCodes.USER_MANAGEMENT_DISABLED));
    }

    try {
      let result = await ObjectManagers.getInstance().UserManager.find({});
      result = Utils.clone(result);
      for (const item of result) {
        item.password = '';
      }
      req.resultPipe = result;
      next();
    } catch (err) {
      return next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, null, err));
    }
  }

  // nobody can grant a role above their own (e.g. an Admin can't make a Developer)
  private static isAboveOwnRole(req: Request, role: UserRoles | undefined): boolean {
    if (typeof role === 'undefined') {
      return false;
    }
    const r = Number(role);
    return !Number.isInteger(r) || r > Number(RequestSession.getContext(req).user.role);
  }
}
