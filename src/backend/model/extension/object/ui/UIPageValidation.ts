import {UserRoles} from '../../../../../common/entities/UserDTO';
import {UIPage} from '../../IExtension';
import {isOptional, isPlainObject, isString, UIValidation} from './UIValidation';

// a text, or texts by locale (LocalizedText)
const isText = (t: unknown): boolean => isString(t) ? t.trim() !== '' :
  isPlainObject(t) && Object.values(t).length > 0 && Object.values(t).every(v => isString(v) && v.trim() !== '');

/**
 * Checks the pages that extensions add (see UIExtension.addPage). Not part of the extension API.
 */
export class UIPageValidation {

  /**
   * The role a page needs: `User` by default, so sharing links don't get it.
   */
  public static minRole(page: UIPage): UserRoles {
    return page.when?.minRole ?? UserRoles.User;
  }

  /**
   * Why the page is invalid, or null if it is valid.
   * Its element is checked by UIExtension: only it knows the client elements.
   */
  public static validate(page: UIPage, existing: UIPage[]): string | null {
    if (!isPlainObject(page)) {
      return 'the page is not an object';
    }
    if (!UIValidation.isId(page.id)) {
      return 'id must be a non-empty string of letters, digits, - and _';
    }
    if (existing.some(p => p.id === page.id)) {
      return 'a page with this id already exists';
    }
    if (!isOptional(page.navLink, l => isPlainObject(l) && isText(l.name))) {
      return 'navLink.name must be a text, or texts by language, e.g. {en: \'Timeline\'}';
    }
    const iconError = page.navLink?.svgIcon === undefined ? null : UIValidation.validateIcon(page.navLink.svgIcon);
    if (iconError) {
      return 'navLink.' + iconError;
    }
    return UIValidation.validateWhen(page.when);
  }
}
