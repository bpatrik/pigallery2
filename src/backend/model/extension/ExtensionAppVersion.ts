import * as fs from 'node:fs';
import * as path from 'node:path';
import * as semver from 'semver';

export interface ExtensionAppVersionCheck {
  /**
   * The app versions the extension supports: `engines.pigallery2` of its package.json, null if it declares none.
   */
  range: string | null;
  /**
   * False if the range is not a valid semver range.
   */
  valid: boolean;
  /**
   * Whether the app version is in the range (true if there is no range).
   */
  matches: boolean;
}

/**
 * An extension declares the app versions it supports in its package.json: `"engines": {"pigallery2": ">=4.0.0-0 <5"}`.
 */
export class ExtensionAppVersion {

  /**
   * Prerelease builds (e.g. 4.1.0-edge) match a range like any other version.
   */
  public static check(extPath: string, appVersion: string | undefined): ExtensionAppVersionCheck {
    const declared = ExtensionAppVersion.readDeclaredRange(extPath);
    if (declared === undefined || declared === '') {
      return {range: null, valid: true, matches: true};
    }
    if (typeof declared !== 'string' || semver.validRange(declared) === null) {
      return {range: typeof declared === 'string' ? declared : JSON.stringify(declared), valid: false, matches: false};
    }
    return {
      range: declared,
      valid: true,
      matches: !!appVersion && semver.satisfies(appVersion, declared, {includePrerelease: true})
    };
  }

  private static readDeclaredRange(extPath: string): unknown {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(extPath, 'package.json'), 'utf8')) as { engines?: { pigallery2?: unknown } };
      return pkg?.engines?.pigallery2;
    } catch {
      return undefined; // no or broken package.json
    }
  }
}
