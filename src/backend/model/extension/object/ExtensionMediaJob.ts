import {Job} from '../../jobs/jobs/Job';
import {JobDTO} from '../../../../common/entities/job/JobDTO';
import {DynamicConfig} from '../../../../common/entities/DynamicConfig';
import {Config} from '../../../../common/config/private/Config';
import {Utils} from '../../../../common/Utils';
import {ILogger} from '../../../Logger';
import {SQLConnection} from '../../database/SQLConnection';
import {MediaEntity} from '../../database/enitites/MediaEntity';
import {PhotoEntity} from '../../database/enitites/PhotoEntity';
import {VideoEntity} from '../../database/enitites/VideoEntity';
import {IExtensionMediaJob} from '../IExtension';

/** The longest the clean up of an extension waits for the media its job is working on. */
const STOP_TIMEOUT = 10000;

/**
 * A job of an extension that goes through the indexed media, one after the other.
 * Like FileJob, but it hands out the media of the DB, not only their file paths.
 */
export class ExtensionMediaJob<C extends Record<string, unknown> = Record<string, unknown>> extends Job<C> {
  public readonly Name: string;
  public readonly ConfigTemplate: DynamicConfig[];
  private queue: MediaEntity[] = [];
  private lastId = 0;
  private counted = false;
  private stopped = false;
  /** The step that runs now, so the clean up can wait for it. */
  private currentStep: Promise<unknown> = Promise.resolve();

  constructor(private readonly definition: IExtensionMediaJob<C>,
              private readonly extLogger: ILogger) {
    super();
    this.Name = definition.name;
    this.ConfigTemplate = definition.config ?? [];
  }

  override get LOG_TAG(): string {
    return `[ExtensionMediaJob][${this.Name}]`;
  }

  // can't be started again while its extension is cleaned up
  public get Supported(): boolean {
    return !this.stopped;
  }

  public override toJSON(): JobDTO {
    return {...super.toJSON(), Description: this.definition.description};
  }

  /**
   * Stops the job and waits until it is done with the current media, so the extension can close what its handlers use.
   */
  public async stopAndWait(): Promise<void> {
    this.stopped = true;
    if (!this.InProgress) {
      return;
    }
    this.cancel();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      this.currentStep.catch(() => undefined), // the job reports it
      new Promise<void>(resolve => {
        timer = setTimeout(() => {
          this.extLogger.warn(`The job "${this.Name}" is still working on a media, not waiting for it any longer.`);
          resolve();
        }, STOP_TIMEOUT);
      })
    ]);
    clearTimeout(timer);
  }

  protected async init(): Promise<void> {
    this.queue = [];
    this.lastId = 0;
    this.counted = false;
  }

  protected step(): Promise<boolean> {
    const step = this.doStep();
    this.currentStep = step;
    return step;
  }

  private async doStep(): Promise<boolean> {
    if (!this.counted) {
      this.Progress.All = await (await this.repository()).count();
      this.counted = true;
      return true;
    }
    const media = this.queue.shift();
    if (!media) {
      return await this.loadBatch();
    }
    const file = Utils.concatUrls(media.directory.path, media.directory.name, media.name);
    this.Progress.log('processing: ' + file);
    try {
      await this.definition.process(media, this.config);
    } catch (e) {
      this.extLogger.error(`The job "${this.Name}" failed for ${file}:`, e);
      this.Progress.log(`Error during processing file: ${file}, ${String(e)}`);
    }
    this.Progress.Processed++;
    return true;
  }

  /** @returns false if there are no more media */
  private async loadBatch(): Promise<boolean> {
    // by id, not by offset: media that are added or deleted while the job runs don't shift the next batch
    const batch = await (await this.repository()).createQueryBuilder('media')
      .innerJoinAndSelect('media.directory', 'directory')
      .where('media.id > :lastId', {lastId: this.lastId})
      .orderBy('media.id')
      .limit(Config.Jobs.mediaProcessingBatchSize)
      .getMany();
    if (batch.length === 0) {
      return false;
    }
    this.lastId = batch[batch.length - 1].id;
    const count = batch.length;
    this.queue = this.definition.filter ? [...await this.definition.filter(batch, this.config)] : batch;
    const skipped = count - this.queue.length;
    if (skipped > 0) {
      this.Progress.log('batch skipping: ' + skipped);
      this.Progress.Skipped += skipped;
    }
    return true;
  }

  private async repository() {
    const connection = await SQLConnection.getConnection();
    const entities = {photo: PhotoEntity, video: VideoEntity};
    return connection.getRepository<MediaEntity>(this.definition.media ? entities[this.definition.media] : MediaEntity);
  }
}
