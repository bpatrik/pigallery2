import {expect} from 'chai';
import {DBTestHelper} from '../../../../DBTestHelper';
import {TestHelper} from '../../../../../TestHelper';
import {ExtensionJobs} from '../../../../../../src/backend/model/extension/object/ExtensionJobs';
import {ExtensionResourceTracker} from '../../../../../../src/backend/model/extension/object/ExtensionResourceTracker';
import {IExtensionMediaJob} from '../../../../../../src/backend/model/extension/IExtension';
import {ObjectManagers} from '../../../../../../src/backend/model/ObjectManagers';
import {JobRepository} from '../../../../../../src/backend/model/jobs/JobRepository';
import {ILogger} from '../../../../../../src/backend/Logger';
import {Config} from '../../../../../../src/common/config/private/Config';
import {JobProgressDTO, JobProgressStates} from '../../../../../../src/common/entities/job/JobProgressDTO';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const after: any;
declare const beforeEach: any;
declare const afterEach: any;
declare const it: any;
const tmpDescribe = describe;
describe = DBTestHelper.describe();

describe('ExtensionJobs', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;

  const NAME = 'Árvíztűrő job / #1';
  let errors: string[];
  let resources: ExtensionResourceTracker;
  let jobs: ExtensionJobs;
  let photos: string[];
  let video: string;

  const run = (config: Record<string, unknown> = {}): Promise<void> =>
    ObjectManagers.getInstance().JobManager.run(NAME, config, true, false);
  const progress = (): JobProgressDTO =>
    Object.values(ObjectManagers.getInstance().JobManager.getProgresses()).filter(p => p.jobName === NAME)
      .sort((a, b) => b.time.start - a.time.start)[0];
  const finished = async (): Promise<JobProgressDTO> => {
    const job = JobRepository.Instance.availableJobs[NAME];
    const start = Date.now();
    while (job.InProgress && Date.now() - start < 5000) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    expect(job.InProgress).to.be.false;
    return progress();
  };
  const added = (): boolean => !!JobRepository.Instance.availableJobs[NAME];

  before(async () => {
    await sqlHelper.initDB();
    await sqlHelper.setUpTestGallery();
    const g = sqlHelper.testGalleyEntities;
    photos = [g.p, g.p2, g.p3, g.p4].map(m => m.name).sort();
    video = g.v.name;
  });

  after(sqlHelper.clearDB);

  beforeEach(() => {
    errors = [];
    const log = (...args: unknown[]): void => {
      errors.push(args.map(a => a instanceof Error ? a.message : String(a)).join(' '));
    };
    const logger = {error: log, warn: log} as unknown as ILogger;
    resources = new ExtensionResourceTracker(logger);
    jobs = new ExtensionJobs(logger, resources);
    Config.Jobs.mediaProcessingBatchSize = 2; // several batches
  });

  afterEach(async () => {
    await resources.cleanUp();
    expect(added()).to.be.false;
    TestHelper.resetConfig();
  });

  it('should process every photo and video once, with its folder, metadata and the settings', async () => {
    const processed: string[] = [];
    jobs.addMediaJob<{ model: string }>({
      name: NAME,
      config: [{id: 'model', name: 'Model', description: '', type: 'string', defaultValue: 'small'}],
      process: async (m, config) => {
        expect(m.directory.name).to.be.a('string');
        expect(m.metadata.fileSize).to.be.a('number');
        expect(config.model).to.equal('small');
        processed.push(m.name);
      }
    });
    await run();
    const p = await finished();
    expect(processed.sort()).to.deep.equal([...photos, video].sort());
    expect(p.state).to.equal(JobProgressStates.finished);
    expect(p.steps).to.deep.equal({all: 5, processed: 5, skipped: 0});

    // again from the start
    processed.length = 0;
    await run();
    await finished();
    expect(processed).to.have.length(5);
  });

  it('should only take the photos or the videos, and skip what the filter drops', async () => {
    const processed: string[] = [];
    const batches: number[] = [];
    jobs.addMediaJob({
      name: NAME,
      media: 'photo',
      filter: (batch) => {
        batches.push(batch.length);
        return batch.filter(m => m.name !== photos[0]);
      },
      process: (m) => {
        processed.push(m.name);
      }
    });
    await run();
    expect((await finished()).steps).to.deep.equal({all: 4, processed: 3, skipped: 1});
    expect(processed.sort()).to.deep.equal(photos.slice(1));
    expect(batches).to.deep.equal([2, 2]);
  });

  it('should only take the videos', async () => {
    const processed: string[] = [];
    jobs.addMediaJob({name: NAME, media: 'video', process: (m) => void processed.push(m.name)});
    await run();
    expect((await finished()).steps.all).to.equal(1);
    expect(processed).to.deep.equal([video]);
  });

  it('should go on with the next media when one fails, but fail when the filter does', async () => {
    let failFilter = false;
    jobs.addMediaJob({
      name: NAME,
      filter: async (batch) => {
        if (failFilter) {
          throw new Error('no vector DB');
        }
        return batch;
      },
      process: async (m) => {
        if (m.name === video) {
          throw new Error('cannot read it');
        }
      }
    });
    await run();
    const p = await finished();
    expect(p.state).to.equal(JobProgressStates.finished);
    expect(p.steps.processed).to.equal(5);
    expect(errors).to.have.length(1);
    expect(errors[0]).to.contain(video).and.to.contain('cannot read it');

    failFilter = true;
    await run({again: true});
    expect((await finished()).state).to.equal(JobProgressStates.failed);
  });

  it('should stop before the cleanUp of the extension, after the current media', async () => {
    const log: string[] = [];
    let started: () => void;
    const working = new Promise<void>(resolve => started = resolve);
    jobs.addMediaJob({
      name: NAME,
      process: async () => {
        log.push('start');
        started();
        await new Promise(resolve => setTimeout(resolve, 30));
        log.push('end');
      }
    });
    await run();
    await working;
    const job = JobRepository.Instance.availableJobs[NAME];
    await resources.cleanUp(async () => {
      log.push('cleanUp');
    });
    expect(log).to.deep.equal(['start', 'end', 'cleanUp']);
    expect(added()).to.be.false;
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(log, 'no further media').to.have.length(3);
    expect(job.InProgress).to.be.false;
    expect(progress().state).to.equal(JobProgressStates.canceled);
  });

  it('should tell the admin its description', () => {
    jobs.addMediaJob({name: NAME, description: 'Finds similar photos', process: () => undefined});
    const job = ObjectManagers.getInstance().JobManager.getAvailableJobs().find(j => j.Name === NAME);
    expect(JSON.parse(JSON.stringify(job))).to.deep.equal({Name: NAME, Description: 'Finds similar photos', ConfigTemplate: []});
  });

  it('should skip an invalid job and a name that is already used, with a log', () => {
    const process = (): void => undefined;
    const indexing = JobRepository.Instance.availableJobs['Indexing'];
    for (const job of [undefined, {process}, {name: ' ', process}, {name: NAME}, {name: NAME, process, filter: 1},
      {name: NAME, process, media: 'gpx'}, {name: NAME, process, config: {}}, {name: 'Indexing', process}]) {
      errors.length = 0;
      jobs.addMediaJob(job as unknown as IExtensionMediaJob);
      expect(errors, JSON.stringify(job)).to.have.length(1);
      expect(errors[0]).to.contain('Skipping job');
    }
    expect(added()).to.be.false;
    expect(JobRepository.Instance.availableJobs['Indexing']).to.equal(indexing);
  });
});
