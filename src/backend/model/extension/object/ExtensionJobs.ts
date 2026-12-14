import {IExtensionJobs, IExtensionMediaJob} from '../IExtension';
import {ILogger} from '../../../Logger';
import {JobRepository} from '../../jobs/JobRepository';
import {ExtensionMediaJob} from './ExtensionMediaJob';
import {ExtensionResourceTracker} from './ExtensionResourceTracker';

export class ExtensionJobs implements IExtensionJobs {

  constructor(private readonly extLogger: ILogger,
              private readonly resources: ExtensionResourceTracker) {
  }

  addMediaJob<C extends Record<string, unknown>>(definition: IExtensionMediaJob<C>): void {
    const error = ExtensionJobs.validate(definition);
    if (error) {
      this.extLogger.error(`Skipping job ${String(definition?.name)}: ${error}`);
      return;
    }
    const name = definition.name;
    if (JobRepository.Instance.availableJobs[name]) {
      this.extLogger.error(`Skipping job ${name}: there is already a job with this name.`);
      return;
    }
    const job = new ExtensionMediaJob(definition, this.extLogger) as unknown as ExtensionMediaJob;
    this.resources.track('job ' + name, () => JobRepository.Instance.register(job), () => {
      // nothing to undo if registering failed
      if (JobRepository.Instance.availableJobs[name] === job) {
        JobRepository.Instance.remove(job);
      }
    }, () => job.stopAndWait());
  }

  // JavaScript extensions have no types
  private static validate(definition: IExtensionMediaJob<never>): string | null {
    if (typeof definition?.name !== 'string' || definition.name.trim() === '') {
      return 'it has no name.';
    }
    if (typeof definition.process !== 'function') {
      return '"process" has to be a function.';
    }
    if (definition.filter !== undefined && typeof definition.filter !== 'function') {
      return '"filter" has to be a function.';
    }
    if (definition.media !== undefined && definition.media !== 'photo' && definition.media !== 'video') {
      return '"media" has to be "photo" or "video"; leave it out for both.';
    }
    if (definition.config !== undefined && !Array.isArray(definition.config)) {
      return '"config" has to be a list of settings.';
    }
    return null;
  }
}
