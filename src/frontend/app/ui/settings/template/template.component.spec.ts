import {ConfigPriority} from '../../../../../common/config/Enums';
import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {WebConfigClassBuilder} from 'typeconfig/web';
import {IWebConfigClassPrivate} from 'typeconfig/common';
import {TemplateComponent} from './template.component';
import {RecursiveState, subStates} from './RecursiveState';
import {SettingsService} from '../settings.service';
import {ScheduledJobsService} from '../scheduled-jobs.service';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {NavigationService} from '../../../model/navigation.service';
import {NotificationService} from '../../../model/notification.service';
import {ExtensionInstallerService} from '../extension-installer/extension-installer.service';
import {WebConfig} from '../../../../../common/config/private/WebConfig';
import {TAGS} from '../../../../../common/config/public/ClientConfig';
import {JobDTOUtils} from '../../../../../common/entities/job/JobDTO';
import {JobProgressDTO} from '../../../../../common/entities/job/JobProgressDTO';
import {ServerExtensionsEntryConfig} from '../../../../../common/config/private/subconfigs/ServerExtensionsConfig';
import {Config} from '../../../../../common/config/public/Config';

describe('TemplateComponent', () => {
  type Settings = IWebConfigClassPrivate<TAGS> & WebConfig;
  // the Users config of the states
  const users = (st: RecursiveState): { authenticationRequired: boolean } => st.value as { authenticationRequired: boolean };

  const createSettings = (authenticationRequired: boolean): Settings => {
    const wc: Settings = WebConfigClassBuilder.attachPrivateInterface(new WebConfig());
    wc.load({Users: {authenticationRequired}} as unknown as WebConfig);
    return wc;
  };

  const setUp = (configPath: string, jobsService: Record<string, unknown> = {progress: signal({}), getDefaultConfig: vi.fn()}) => {
    const settingsService = {
      settings: signal<Settings>(createSettings(true)),
      configPriority: signal(ConfigPriority.underTheHood),
      configStyle: signal(1),
      getSettings: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      imports: [TemplateComponent],
      providers: [
        {provide: SettingsService, useValue: settingsService},
        {provide: ScheduledJobsService, useValue: jobsService},
        {provide: AuthenticationService, useValue: {isAuthenticated: () => false}},
        {provide: NavigationService, useValue: {toLogin: vi.fn()}},
        {provide: NotificationService, useValue: {}},
        {provide: ExtensionInstallerService, useValue: {}},
      ]
    });
    // only the derived state is tested here, not the settings UI
    TestBed.overrideComponent(TemplateComponent, {set: {template: '', imports: []}});
    const fixture = TestBed.createComponent(TemplateComponent);
    fixture.componentRef.setInput('ConfigPath', configPath);
    return {component: fixture.componentInstance, fixture, settingsService};
  };

  it('should derive the states from a clone of the current settings', () => {
    const {component, settingsService} = setUp('Users');
    const states = component.states();

    expect(users(states).authenticationRequired).toBe(true);
    expect(states.value).not.toBe(settingsService.settings().Users);
    // cached while the settings do not change, so in-place UI edits stay
    users(states).authenticationRequired = false;
    expect(component.states()).toBe(states);
    expect(settingsService.settings().Users.authenticationRequired).toBe(true);
  });

  it('should re-derive the states when the settings are reloaded', () => {
    const {component, settingsService} = setUp('Users');
    const oldStates = component.states();
    users(oldStates).authenticationRequired = true;

    settingsService.settings.set(createSettings(false));

    const newStates = component.states();
    expect(newStates).not.toBe(oldStates);
    expect(users(newStates).authenticationRequired).toBe(false);
    // the old (dropped) states are not touched anymore
    expect(users(oldStates).authenticationRequired).toBe(true);
  });

  it('should derive the name, icon and nested configs from the config path', () => {
    const {component, fixture} = setUp('Users');
    expect(component.Name()).toBe('Users');
    expect(component.icon()).toBe('ionPersonOutline');
    expect(component.nestedConfigs().map(n => n.id)).toEqual(['Users.oidc']);

    fixture.componentRef.setInput('ConfigPath', 'Database');
    expect(subStates(component.states())['dbFolder']).toBeDefined();
    expect(component.Name()).toBe('Database');
    expect(component.icon()).toBe('ionServerOutline');
  });

  it('should mark the name as changed', () => {
    const {component} = setUp('Users');
    component.changed.set(true);
    expect(component.Name()).toBe('Users*');
  });

  it('should precompute the sorted keys and the expandable flags of the states', () => {
    const {component} = setUp('Users');
    const states = component.states();
    // the sub config and the array go last
    expect(states.keys!.slice(-2).sort()).toEqual(['enforcedUsers', 'oidc']);
    expect(states.keys).toContain('authenticationRequired');
    expect(subStates(states)['oidc'].isExpandableConfig).toBe(true);
    expect(subStates(states)['oidc'].keys!.length).toBeGreaterThan(0);
    expect(subStates(states)['authenticationRequired'].isExpandableConfig).toBe(false);
    // users have a custom UI
    expect(subStates(states)['enforcedUsers'].isExpandableArrayConfig).toBe(false);
    expect(subStates(states)['oidc'].isExtension).toBe(false);
  });

  it('should list the ui jobs with their progress and default config', () => {
    const defaultConfig = {indexChangesOnly: true};
    const progress = {jobName: 'Indexing'} as JobProgressDTO;
    const jobsService = {
      progress: signal({[JobDTOUtils.getHashName('Indexing', defaultConfig)]: progress}),
      getDefaultConfig: vi.fn((job: string) => job === 'Indexing' ? defaultConfig : null)
    };
    const {component} = setUp('Indexing', jobsService);
    const uiJobTag = component.states().tags?.uiJob;
    expect(uiJobTag).toBeDefined();
    const uiJob = uiJobTag!;
    const rows = component.uiJobRows().get(uiJob)!;

    expect(rows.map(r => r.job.job)).toEqual(['Indexing', 'Gallery Reset']);
    expect(rows.map(r => r.danger)).toEqual([false, true]);
    expect(rows.map(r => r.relevant)).toEqual([true, true]);
    expect(rows[0].progress).toBe(progress);
    expect(rows[1].progress).toBeUndefined();
    // the default configs are not looked up again on a progress change
    const calls = jobsService.getDefaultConfig.mock.calls.length;
    jobsService.progress.set({});
    expect(component.uiJobRows().get(uiJob)![0].progress).toBeUndefined();
    expect(jobsService.getDefaultConfig.mock.calls.length).toBe(calls);
  });
  describe('extension app version', () => {
    // like the settings from the server: the entry with its state, the volatile fields set by the server
    const extensionSettings = (entry: Partial<ServerExtensionsEntryConfig>): Settings => {
      const server: Settings = WebConfigClassBuilder.attachPrivateInterface(new WebConfig());
      server.Environment.appVersion = '4.1.0';
      server.Extensions.extensions.addProperty('old-ext', {type: ServerExtensionsEntryConfig},
        Object.assign(new ServerExtensionsEntryConfig('old-ext'), entry));
      const wc: Settings = WebConfigClassBuilder.attachPrivateInterface(new WebConfig());
      wc.load(JSON.parse(JSON.stringify(server.toJSON({attachState: true, attachVolatile: true}))) as WebConfig);
      return wc;
    };
    // the warning of each settings, in order
    const appVersionOf = (...settings: Settings[]): RecursiveState['extensionAppVersion'][] => {
      const {component, settingsService} = setUp('Extensions');
      return settings.map(s => {
        settingsService.settings.set(s);
        const extensions = subStates(component.states())['extensions'];
        expect(subStates(extensions)['old-ext'].isExtension).toBe(true);
        return subStates(extensions)['old-ext'].extensionAppVersion;
      });
    };

    it('should tell that an extension is not loaded because of the app version, with its range and the app version', () => {
      expect(appVersionOf(extensionSettings({appVersionRange: '>=3.0.0-0 <4', appVersionMatches: false})))
        .toEqual([{range: '>=3.0.0-0 <4', appVersion: '4.1.0', loadedAnyway: false}]);
    });

    it('should tell that an extension is loaded anyway', () => {
      expect(appVersionOf(extensionSettings({appVersionRange: '>=3.0.0-0 <4', appVersionMatches: false, ignoreAppVersion: true})))
        .toEqual([{range: '>=3.0.0-0 <4', appVersion: '4.1.0', loadedAnyway: true}]);
    });

    it('should disable the enabled switch while the extension is not loaded because of the app version', () => {
      const {component, settingsService} = setUp('Extensions');
      const enabledDisabled = (s: Settings): boolean | undefined => {
        settingsService.settings.set(s);
        const entry = subStates(subStates(component.states())['extensions'])['old-ext'];
        const enabled = subStates(entry)['enabled'];
        // the server's JSON drops the functions of the tags, the component puts them back
        return enabled.tags?.uiDisabled?.(enabled.rootConfig, s);
      };
      expect(enabledDisabled(extensionSettings({appVersionRange: '<4', appVersionMatches: false}))).toBe(true);
      expect(enabledDisabled(extensionSettings({appVersionRange: '<4', appVersionMatches: false, ignoreAppVersion: true}))).toBe(false);
      expect(enabledDisabled(extensionSettings({appVersionRange: '>=4.0.0-0', appVersionMatches: true}))).toBe(false);
    });

    it('should not warn about an extension that supports the app version, declares no range or is switched off', () => {
      expect(appVersionOf(
        extensionSettings({appVersionRange: '>=4.0.0-0 <5', appVersionMatches: true}),
        extensionSettings({appVersionRange: '', appVersionMatches: true}),
        extensionSettings({appVersionRange: '<4', appVersionMatches: false, enabled: false})
      )).toEqual([undefined, undefined, undefined]);
    });

    it('should show where the urls of the extension start, with its id (folder name) encoded', () => {
      const publicUrl = Config.Server.publicUrl;
      Config.Server.publicUrl = 'https://photos.example.com';
      try {
        const {component, settingsService} = setUp('Extensions');
        settingsService.settings.set(extensionSettings({}));
        const extensions = subStates(component.states())['extensions'];
        expect(subStates(extensions)['old-ext'].extensionUrl)
          .toBe('https://photos.example.com' + Config.Server.getAppUrl(Config.Server.apiPath, '/extension/old-ext') + '/');
      } finally {
        Config.Server.publicUrl = publicUrl;
      }
    });
  });
});
