import {expect} from 'chai';
import {JobRepository} from '../../../../../src/backend/model/jobs/JobRepository';
import {IJob} from '../../../../../src/backend/model/jobs/jobs/IJob';
import {DefaultsJobs} from '../../../../../src/common/entities/job/JobDTO';
import {MessengerRepository} from '../../../../../src/backend/model/messenger/MessengerRepository';
import {ExtensionMessenger} from '../../../../../src/backend/model/messenger/ExtensionMessenger';
import {TestHelper} from '../../../../TestHelper';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const afterEach: any;
declare const it: any;


describe('TopPickSendJob', () => {
  before(TestHelper.resetConfig);

  const messenger = new ExtensionMessenger('TestMessenger', [{
    id: 'testText',
    type: 'string',
    name: 'Text',
    description: 'A text',
    defaultValue: 'hello'
  }], {sendMedia: async () => undefined});

  afterEach(() => {
    if (MessengerRepository.Instance.get(messenger.Name)) {
      MessengerRepository.Instance.remove(messenger);
    }
  });

  // the job the app registers when it starts
  const getJob = (): IJob =>
    JobRepository.Instance.getAvailableJobs().find(j => j.Name === DefaultsJobs[DefaultsJobs['Top Pick Sending']])!;

  const messengerFields = (job: IJob): string[] =>
    job.ConfigTemplate.filter(c => c.validIf?.equalsValue === messenger.Name).map(c => c.id);

  // extensions add (and remove) their messengers after the app created the job
  it('should offer the settings of a messenger that was added after the job was created', () => {
    const job = getJob();
    MessengerRepository.Instance.register(messenger);
    expect(messengerFields(job)).to.deep.equal(['testText']);
  });

  it('should not offer the settings of a messenger that was removed', () => {
    MessengerRepository.Instance.register(messenger);
    const job = getJob();
    MessengerRepository.Instance.remove(messenger);
    expect(messengerFields(job)).to.deep.equal([]);
  });
});
