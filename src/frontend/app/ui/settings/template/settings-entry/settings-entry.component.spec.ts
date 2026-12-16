import '../../../../../../common/config/public/Config';
import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {WebConfigClassBuilder} from 'typeconfig/web';
import {IWebConfigClassPrivate} from 'typeconfig/common';
import {BsModalService} from 'ngx-bootstrap/modal';
import {SettingsEntryComponent} from './settings-entry.component';
import {ConfigStyle, SettingsService} from '../../settings.service';
import {SearchQueryParserService} from '../../../gallery/search/search-query-parser.service';
import {WebConfig} from '../../../../../../common/config/private/WebConfig';
import {NavigationLinkConfig, TAGS} from '../../../../../../common/config/public/ClientConfig';
import {NavigationLinkTypes} from '../../../../../../common/config/Enums';
import {ClientExtensionPage, ExtensionService} from '../../../extension/extension.service';
import {RecursiveState, StatefulConfig} from '../RecursiveState';
import {AuthenticationService} from '../../../../model/network/authentication.service';
import {UserRoles} from '../../../../../../common/entities/UserDTO';
import {ServerExtensionsEntryConfig} from '../../../../../../common/config/private/subconfigs/ServerExtensionsConfig';

// #1315: the client limits the input to the boundaries in the config metadata
describe('SettingsEntryComponent', () => {
  // the state of the sharing key length (unsignedInt, min: 8, max: 64), as the settings page gets it
  const sharingKeyLengthState = (): RecursiveState => {
    const wc = WebConfigClassBuilder.attachPrivateInterface(new WebConfig()) as IWebConfigClassPrivate<TAGS> & WebConfig;
    return (wc.Sharing as unknown as StatefulConfig).__state['sharingKeyLength'];
  };

  const setUp = (state: RecursiveState, ownRole = UserRoles.Admin) => {
    TestBed.configureTestingModule({
      imports: [SettingsEntryComponent],
      providers: [
        {provide: SettingsService, useValue: {configStyle: signal(ConfigStyle.full), edits: signal(0), settings: signal({Environment: {isDocker: false}})}},
        {provide: SearchQueryParserService, useValue: {}},
        {provide: BsModalService, useValue: {}},
        {provide: AuthenticationService, useValue: {isAuthorized: (r: UserRoles): boolean => r <= ownRole}},
      ]
    });
    const fixture = TestBed.createComponent(SettingsEntryComponent);
    fixture.componentInstance.writeValue(state);
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;
    return {component: fixture.componentInstance, input, fixture};
  };

  // nobody can grant a role above their own, e.g. an Admin can't set anything to Developer
  it('should offer only the roles up to the own role', () => {
    const wc = WebConfigClassBuilder.attachPrivateInterface(new WebConfig()) as IWebConfigClassPrivate<TAGS> & WebConfig;
    const state = (): RecursiveState => (wc.Album as unknown as StatefulConfig).__state['writeAccessMinRole'];
    expect(setUp(state()).component.optionsView.map(o => o.key)).toEqual([UserRoles.User, UserRoles.Admin]);
    TestBed.resetTestingModule();
    expect(setUp(state(), UserRoles.Developer).component.optionsView.map(o => o.key))
      .toEqual([UserRoles.User, UserRoles.Admin, UserRoles.Developer]);
  });

  // a Developer value (set by a Developer or in the config file) shows normally for an Admin, who can lower it
  it('should also offer a role above the own role if it is set already', () => {
    const wc = WebConfigClassBuilder.attachPrivateInterface(new WebConfig()) as IWebConfigClassPrivate<TAGS> & WebConfig;
    wc.Album.writeAccessMinRole = UserRoles.Developer;
    const state = (wc.Album as unknown as StatefulConfig).__state['writeAccessMinRole'];
    expect(setUp(state).component.optionsView.map(o => o.key))
      .toEqual([UserRoles.User, UserRoles.Admin, UserRoles.Developer]);
  });

  it('should render a number setting as a number input with the min and max of the config', () => {
    const state = sharingKeyLengthState();
    expect(state.min).toBe(8);
    expect(state.max).toBe(64);
    const {input} = setUp(state);
    expect(input.type).toBe('number');
    expect(input.min).toBe('8');
    expect(input.max).toBe('64');
  });

  it('should accept a value within the limits', () => {
    const state = sharingKeyLengthState();
    state.value = 32;
    const {component} = setUp(state);
    expect(component.validate()).toBeNull();
  });

  it('should not let the settings form accept a value out of the limits', () => {
    const state = sharingKeyLengthState();
    state.value = 200;
    const {component} = setUp(state);
    expect(component.validate()).toEqual({max: {max: 64, actual: 200}});
  });

  it('should not let the settings form accept a value below the limits', () => {
    const state = sharingKeyLengthState();
    state.value = 4;
    const {component} = setUp(state);
    expect(component.validate()).toEqual({min: {min: 8, actual: 4}});
  });

  it('should show the limits on the field when the typed value is out of them', async () => {
    const {input, fixture} = setUp(sharingKeyLengthState());
    const error = (): Element | null => (fixture.nativeElement as HTMLElement).querySelector('.text-danger');
    expect(error()).toBeNull();

    input.value = '200';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(error()!.textContent).toContain('The value must be between 8 and 64.');

    input.value = '16';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(error()).toBeNull();
  });

  // the navbar links of the settings page, with a page of an extension that is installed
  it('should add, change, rename and remove the link of an extension page', async () => {
    const wc = WebConfigClassBuilder.attachPrivateInterface(new WebConfig()) as IWebConfigClassPrivate<TAGS> & WebConfig;
    wc.Gallery.NavBar.links = [new NavigationLinkConfig(NavigationLinkTypes.gallery)];
    const st = (wc.Gallery.NavBar as unknown as StatefulConfig).__state['links'];
    const page = {id: 'timeline', name: 'Timeline', extensionId: 'ext', key: 'ext/timeline'} as ClientExtensionPage;
    TestBed.configureTestingModule({providers: [{provide: ExtensionService, useValue: {
      pages: signal([page]), findPage: (e: string, p: string) => e === 'ext' && p === 'timeline' ? page : undefined
    }}]});
    const {fixture} = setUp(st);
    const links = (): NavigationLinkConfig[] => st.value as NavigationLinkConfig[];
    const el = fixture.nativeElement as HTMLElement;
    const settle = async (): Promise<void> => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const pick = async (select: HTMLSelectElement, text: string): Promise<void> => {
      select.selectedIndex = [...select.options].findIndex(o => o.text.trim() === text);
      select.dispatchEvent(new Event('change'));
      await settle();
    };
    await settle();

    // an existing link can be changed into one
    await pick(el.querySelector('select')!, 'Extension page');
    await pick(el.querySelector('app-extension-page-link-select select')!, 'Timeline (ext)');
    expect(links()[0]).toMatchObject({type: NavigationLinkTypes.extensionPage, extensionId: 'ext', extensionPageId: 'timeline'});

    const name = el.querySelector('input[type=text]') as HTMLInputElement;
    expect(name.required).toBe(false);
    name.value = 'Idővonal';
    name.dispatchEvent(new Event('input'));
    await settle();
    expect(links()[0].name).toBe('Idővonal');

    el.querySelector<HTMLButtonElement>('.btn-primary.float-end')!.click();
    await settle();
    expect(links()).toHaveLength(2);
    el.querySelector<HTMLButtonElement>('.btn-danger')!.click();
    await settle();
    expect(links()).toHaveLength(1);
    expect(el.querySelector('app-extension-page-link-select')).toBeNull();
  });

  describe('enabled switch of an extension', () => {
    // the enabled state of an installed extension, as the settings page gets it (rootConfig is set by the TemplateComponent)
    const enabledState = (entry: Partial<ServerExtensionsEntryConfig>): { st: RecursiveState, conf: ServerExtensionsEntryConfig } => {
      const wc = WebConfigClassBuilder.attachPrivateInterface(new WebConfig()) as IWebConfigClassPrivate<TAGS> & WebConfig;
      wc.Extensions.extensions.addProperty('old-ext', {type: ServerExtensionsEntryConfig},
        Object.assign(new ServerExtensionsEntryConfig('old-ext'), entry));
      const conf = wc.Extensions.extensions['old-ext'] as ServerExtensionsEntryConfig;
      const st = (conf as unknown as StatefulConfig).__state['enabled'];
      st.rootConfig = conf as unknown as StatefulConfig;
      return {st, conf};
    };
    const render = async (st: RecursiveState) => {
      const {input, fixture} = setUp(st);
      await fixture.whenStable();
      fixture.detectChanges();
      return {input, fixture};
    };

    it('should be off and disabled while the extension is not loaded because of the app version, without changing the setting', async () => {
      const {st} = enabledState({appVersionMatches: false});
      const {input} = await render(st);
      expect(input.disabled).toBe(true);
      expect(input.checked).toBe(false);
      expect(st.value).toBe(true);
    });

    it('should turn back on as soon as "Load on any app version" is switched on', async () => {
      const {st, conf} = enabledState({appVersionMatches: false});
      const {input, fixture} = await render(st);

      conf.ignoreAppVersion = true;
      TestBed.inject(SettingsService).edits.update(e => e + 1);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(input.disabled).toBe(false);
      expect(input.checked).toBe(true);
    });

    it('should be a normal switch for an extension that supports the app version', async () => {
      const {input} = await render(enabledState({appVersionMatches: true}).st);
      expect(input.disabled).toBe(false);
      expect(input.checked).toBe(true);
    });
  });
});
