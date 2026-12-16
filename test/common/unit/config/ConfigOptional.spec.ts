import {expect} from 'chai';
import {ServerConfig} from '../../../../src/common/config/private/PrivateConfig';

// The settings page requires a value for every setting that is not `uiOptional`
// and disables the save button of the whole card while one is missing.
describe('Config optional settings', () => {
  // there is nothing to set up in the Messaging card without an SMTP server
  const intentionallyRequired = ['Messaging.Email.smtp.host', 'Messaging.Email.smtp.user', 'Messaging.Email.smtp.password'];

  it('should mark the settings that are shown and empty by default as uiOptional', () => {
    const missing: string[] = [];
    const walk = (config: any, prefix: string): void => {
      const state: Record<string, any> = config.__state;
      for (const key of Object.keys(state)) {
        const p = state[key];
        // not on the settings page (with the default settings)
        if (p.volatile || p.tags?.secret || (p.tags?.relevant && !p.tags.relevant(config))) {
          continue;
        }
        if (p.isConfigType) {
          walk(p.value, prefix + key + '.');
        } else if ((p.value === '' || p.value === null || typeof p.value === 'undefined') && p.tags && !p.tags.uiOptional) {
          missing.push(prefix + key);
        }
      }
    };
    walk(new ServerConfig(), '');
    expect(missing.filter(m => !intentionallyRequired.includes(m)), 'add "uiOptional: true" to the tags of these settings')
      .to.deep.equal([]);
  });
});
