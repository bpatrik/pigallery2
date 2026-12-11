import {expect} from 'chai';
import {ExtensionResourceTracker} from '../../../../../../src/backend/model/extension/object/ExtensionResourceTracker';
import {ILogger} from '../../../../../../src/backend/Logger';
import {TestHelper} from '../../../../../TestHelper';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const beforeEach: any;
declare const it: any;


describe('ExtensionResourceTracker', () => {
  before(TestHelper.resetConfig);

  let errors: string[];
  let tracker: ExtensionResourceTracker;

  beforeEach(() => {
    errors = [];
    const logger = {
      error: (...args: unknown[]) => errors.push(args.map(a => a instanceof Error ? a.message : String(a)).join(' '))
    } as unknown as ILogger;
    tracker = new ExtensionResourceTracker(logger);
  });

  it('should run the cleanUp of the extension first, then undo in reverse order', async () => {
    const log: string[] = [];
    for (const name of ['a', 'b', 'c']) {
      tracker.track(name, () => log.push('do ' + name), () => {
        log.push('undo ' + name);
      });
    }

    await tracker.cleanUp(async () => {
      log.push('cleanUp');
    });

    expect(log).to.deep.equal(['do a', 'do b', 'do c', 'cleanUp', 'undo c', 'undo b', 'undo a']);
  });

  it('should log a failing cleanUp or undo and still run the rest', async () => {
    const log: string[] = [];
    tracker.track('a', () => undefined, () => {
      log.push('undo a');
    });
    tracker.track('b', () => undefined, () => {
      throw new Error('undo b failed');
    });

    await tracker.cleanUp(async () => {
      throw new Error('cleanUp failed');
    });

    expect(log).to.deep.equal(['undo a']);
    expect(errors.join('\n')).to.contain('cleanUp failed').and.to.contain('undo b failed');
  });

  it('should return what apply returned, and await an async apply', async () => {
    expect(tracker.track('a', () => 42, () => undefined)).to.equal(42);
    expect(await tracker.track('b', async () => 'done', () => undefined)).to.equal('done');
  });

  it('should skip and log what is registered after the clean up, and clean up only once', async () => {
    let undos = 0;
    tracker.track('a', () => undefined, () => {
      undos++;
    });
    await tracker.cleanUp();
    await tracker.cleanUp();

    let applied = false;
    expect(tracker.track('late', () => {
      applied = true;
    }, () => undefined)).to.equal(undefined);

    expect(undos).to.equal(1);
    expect(applied).to.be.false;
    expect(errors.join('\n')).to.contain('Skipping late: the extension was cleaned up');
  });
});
