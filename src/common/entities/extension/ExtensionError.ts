/**
 * Throw it from an extension's REST callback to answer with this HTTP status and message,
 * e.g. `throw new ExtensionError(404, 'No rating yet')`. A 401 logs the user out in the app.
 * Any other error is logged and answered with a generic 500.
 */
export class ExtensionError extends Error {
  /** Recognises the error also when the extension ships its own copy of this class (`instanceof` would fail). */
  public readonly isExtensionError = true;

  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'ExtensionError';
  }

  public static is(e: unknown): e is ExtensionError {
    return e instanceof Error && (e as Partial<ExtensionError>).isExtensionError === true &&
      typeof (e as Partial<ExtensionError>).status === 'number';
  }
}
