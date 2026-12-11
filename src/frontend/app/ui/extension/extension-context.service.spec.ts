import {TestBed} from '@angular/core/testing';
import {LOCALE_ID, signal} from '@angular/core';
import {Router} from '@angular/router';
import {Config} from '../../../../common/config/public/Config';
import {ExtensionContextService} from './extension-context.service';
import {AuthenticationService} from '../../model/network/authentication.service';
import {NetworkService} from '../../model/network/network.service';
import {NotificationService} from '../../model/notification.service';
import {UserDTO, UserRoles} from '../../../../common/entities/UserDTO';
import {MediaDTO} from '../../../../common/entities/MediaDTO';

describe('ExtensionContextService', () => {
  const user = signal<UserDTO | null>(null);
  let network: { getJson: ReturnType<typeof vi.fn>, postJson: ReturnType<typeof vi.fn> };
  let notification: Record<'success' | 'info' | 'warning' | 'error', ReturnType<typeof vi.fn>>;
  let router: { navigateByUrl: ReturnType<typeof vi.fn> };
  let urlBase: string;

  beforeEach(() => {
    urlBase = Config.Server.urlBase;
    user.set(null);
    network = {getJson: vi.fn(() => Promise.resolve(['lake'])), postJson: vi.fn(() => Promise.resolve('saved'))};
    notification = {success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn()};
    router = {navigateByUrl: vi.fn(() => Promise.resolve(true))};
    TestBed.configureTestingModule({
      providers: [
        {provide: AuthenticationService, useValue: {user}},
        {provide: NetworkService, useValue: network},
        {provide: NotificationService, useValue: notification},
        {provide: Router, useValue: router},
        {provide: LOCALE_ID, useValue: 'de'},
      ]
    });
  });

  afterEach(() => {
    Config.Server.urlBase = urlBase;
  });

  const create = (id = 'my-ext') => TestBed.inject(ExtensionContextService).create(id);

  it('should give the extension, the version, the locale and only the public fields of the user', () => {
    expect(create().user).toBeNull();
    user.set({id: 7, name: 'Árvíztűrő', role: UserRoles.User, projectionKey: 'secret', allowQuery: null});

    const ctx = create();

    expect(ctx.apiVersion).toBe(1);
    expect(ctx.extensionId).toBe('my-ext');
    expect(ctx.locale).toBe('de');
    expect(ctx.user).toEqual({name: 'Árvíztűrő', role: UserRoles.User});
    // always the current user
    user.set(null);
    expect(ctx.user).toBeNull();
  });

  it('should translate to the locale, its language, English or the first text', () => {
    const t = ExtensionContextService.translate;
    expect(create().t({en: 'Tag', de: 'Schlagwort'})).toBe('Schlagwort');
    expect(create().t('Same everywhere')).toBe('Same everywhere');
    expect(t({'pt-BR': 'Etiqueta (BR)', pt: 'Etiqueta', en: 'Tag'}, 'pt-br')).toBe('Etiqueta (BR)');
    expect(t({pt: 'Etiqueta', en: 'Tag'}, 'pt-BR')).toBe('Etiqueta');
    expect(t({fr: 'Étiquette', en: 'Tag'}, 'de')).toBe('Tag');
    expect(t({fr: 'Étiquette', hu: 'Címke'}, 'de')).toBe('Étiquette');
    expect(t({}, 'de')).toBe('');
    expect(t(undefined as unknown as string, 'de')).toBe('');
  });

  it('should call the routes of the extension', async () => {
    Config.Server.urlBase = '/myGallery';
    const ctx = create();

    await expect(ctx.api.getJson('/suggest', {q: 'la'})).resolves.toEqual(['lake']);
    expect(network.getJson).toHaveBeenCalledWith('/extension/my-ext/suggest', {q: 'la'});
    await expect(ctx.api.postJson('tags', {tag: 'lake'})).resolves.toBe('saved');
    expect(network.postJson).toHaveBeenCalledWith('/extension/my-ext/tags', {tag: 'lake'});
    await ctx.api.postJson('/ping');
    expect(network.postJson).toHaveBeenLastCalledWith('/extension/my-ext/ping', {});
    expect(ctx.api.url('/thumb?id=1')).toBe('/myGallery/' + Config.Server.apiPath.replace(/^\//, '') + '/extension/my-ext/thumb?id=1');
  });

  it('should encode the id of the extension: it is a folder name, which may have any character', async () => {
    const ctx = create('Árvíz #1 {x}\\y');

    await ctx.api.getJson('/suggest');
    expect(network.getJson).toHaveBeenCalledWith('/extension/%C3%81rv%C3%ADz%20%231%20%7Bx%7D%5Cy/suggest', undefined);
  });

  it('should build the paths and urls of media routes, every segment encoded', async () => {
    Config.Server.urlBase = '/myGallery';
    const ctx = create();
    const media = (path: string, dir: string, name: string): MediaDTO => ({name, directory: {path, name: dir}} as MediaDTO);
    const api = '/myGallery/' + Config.Server.apiPath.replace(/^\//, '') + '/extension/my-ext';

    expect(ctx.api.mediaUrl('/hls', media('2024/', 'trip #1', 'a?b.mp4'), 'seg 1.ts'))
      .toBe(api + '/hls/2024/trip%20%231/a%3Fb.mp4/seg%201.ts');
    // the root folder, accents, params before the media path, a path instead of a media
    expect(ctx.api.mediaUrl('/thumb/300', media('./', '.', 'Árvíz.jpg'))).toBe(api + '/thumb/300/%C3%81rv%C3%ADz.jpg');
    expect(ctx.api.mediaUrl('info', '/trip/100%.jpg')).toBe(api + '/info/trip/100%25.jpg');
    // a segment after it stays one segment
    expect(ctx.api.mediaUrl('/hls', 'a.mp4', '../x/y')).toBe(api + '/hls/a.mp4/..%2Fx%2Fy');

    expect(ctx.api.mediaPath('/info', media('2024/', 'trip', 'a b.jpg'))).toBe('/info/2024/trip/a%20b.jpg');
    await ctx.api.getJson(ctx.api.mediaPath('/info', 'a b.jpg'));
    expect(network.getJson).toHaveBeenCalledWith('/extension/my-ext/info/a%20b.jpg', undefined);

    for (const bad of [undefined, null, {name: 'a.jpg'}, 7]) {
      expect(() => ctx.api.mediaUrl('/info', bad as unknown as string), String(bad)).toThrow('must be a media or a path');
    }
    expect(() => ctx.api.mediaUrl('/hls', 'a.mp4', 7 as unknown as string)).toThrow('must be a media or a path');
    expect(() => ctx.api.mediaPath(undefined as unknown as string, 'a.jpg')).toThrow('must be a string');
  });

  it('should only navigate to pages of the app', async () => {
    const ctx = create();

    await expect(ctx.navigate('/search/' + encodeURIComponent('Árvíz'))).resolves.toBe(true);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/search/%C3%81rv%C3%ADz');
    for (const url of ['https://example.com', '//example.com', '/\\example.com', 'gallery', 'javascript:alert(1)', '', undefined]) {
      await expect(ctx.navigate(url as string), String(url)).rejects.toThrow('only opens pages of the app');
    }
    expect(router.navigateByUrl).toHaveBeenCalledTimes(1);
  });

  it('should show toasts', () => {
    const ctx = create();
    ctx.toast.success('ok');
    ctx.toast.info('fyi');
    ctx.toast.warning('careful');
    ctx.toast.error('failed');
    expect(notification.success).toHaveBeenCalledWith('ok');
    expect(notification.info).toHaveBeenCalledWith('fyi');
    expect(notification.warning).toHaveBeenCalledWith('careful');
    expect(notification.error).toHaveBeenCalledWith('failed');
  });
});
