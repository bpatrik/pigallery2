import * as bcrypt from 'bcrypt';
import {randomBytes} from 'node:crypto';

export class PasswordHelper {
  private static unknownUserHash: string | null = null;

  public static cryptPassword(password: string): string {
    const salt = bcrypt.genSaltSync(9);
    return bcrypt.hashSync(password, salt);
  }

  /**
   * Hash of a random password. Checking a password against it takes as long as for a real user,
   * so the response time of a login does not tell if the user exists.
   */
  public static getUnknownUserHash(): string {
    this.unknownUserHash ??= this.cryptPassword(randomBytes(32).toString('base64url'));
    return this.unknownUserHash;
  }

  public static comparePassword(
      password: string | null | undefined,
      encryptedPassword: string | null | undefined
  ): boolean {
    if (typeof password !== 'string' || typeof encryptedPassword !== 'string') {
      return false; // bcrypt would throw
    }
    try {
      return bcrypt.compareSync(password, encryptedPassword);
      // eslint-disable-next-line no-empty
    } catch {
    }
    return false;
  }
}
