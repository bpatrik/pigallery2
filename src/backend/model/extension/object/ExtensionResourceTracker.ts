import {ILogger} from '../../../Logger';

/**
 * Everything an extension registers through its extension object, and how to undo it.
 * Cleaning up stops what is running (jobs), runs the extension's own cleanUp, then undoes the registrations in reverse order:
 * one that fails is logged, and the rest still run.
 * What the extension creates itself (timers, child processes, files, changes through `_app`) is its own cleanUp's job.
 * Not part of the extension API.
 */
export class ExtensionResourceTracker {
  private readonly undos: (() => void | Promise<void>)[] = [];
  private readonly stops: (() => Promise<void>)[] = [];
  private cleanedUp = false;

  constructor(private readonly logger: ILogger) {
  }

  /**
   * Registers something with its undo. After the clean up (e.g. from a timer the extension did not stop),
   * it logs and skips instead, so nothing of the old extension object comes back.
   * The undo is kept before `apply` runs, so it must work also if `apply` failed or did nothing.
   * `stop` runs before the extension's own cleanUp, for what still calls the extension.
   * @returns what `apply` returned, undefined if it was skipped
   */
  public track<T>(what: string, apply: () => T, undo: () => void | Promise<void>, stop?: () => Promise<void>): T | undefined {
    if (this.cleanedUp) {
      this.logger.error(`Skipping ${what}: the extension was cleaned up (e.g. on reload). ` +
        'Stop timers and other work of the extension in its cleanUp.');
      return undefined;
    }
    this.undos.push(undo);
    if (stop) {
      this.stops.push(stop);
    }
    return apply();
  }

  public async cleanUp(extensionCleanUp?: () => Promise<void>): Promise<void> {
    if (this.cleanedUp) {
      return;
    }
    this.cleanedUp = true;
    await Promise.all(this.stops.splice(0).map(stop => this.run('stopping a job', stop)));
    if (extensionCleanUp) {
      await this.run('the cleanUp of the extension', extensionCleanUp);
    }
    for (const undo of this.undos.splice(0).reverse()) {
      await this.run('undoing a registration', undo);
    }
  }

  private async run(what: string, fn: () => void | Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (e) {
      this.logger.error(`Error in ${what}:`, e);
    }
  }
}
