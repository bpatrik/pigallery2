import {TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {GalleryCacheService} from './cache.gallery.service';
import {VersionService} from '../../model/version.service';
import {AuthenticationService} from '../../model/network/authentication.service';
import {UserDTO, UserRoles} from '../../../../common/entities/UserDTO';
import {PackedContentWrapperWithError} from '../../../../common/entities/ContentWrapper';
import {SearchQueryTypes, TextSearch} from '../../../../common/entities/SearchQueryDTO';
import {ThemeModes} from '../../../../common/config/Enums';

describe('GalleryCacheService', () => {

  const setUp = () => {
    const versionService = {version: signal<string | null>(null)};
    const authService = {user: signal<UserDTO | null>(null)};
    // a fresh injector per setUp, like a page reload
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {provide: VersionService, useValue: versionService},
        {provide: AuthenticationService, useValue: authService},
      ]
    });
    const service = TestBed.inject(GalleryCacheService);
    return {service, authService};
  };

  const cacheDir = (service: GalleryCacheService) =>
    service.setDirectory({directory: {name: 'dir', path: './', lastModified: 1, lastScanned: 1}} as PackedContentWrapperWithError);

  const admin = {id: 1, name: 'admin', role: UserRoles.Admin} as UserDTO;

  beforeEach(() => {
    localStorage.clear();
  });

  it('should keep the cached content for the same user', () => {
    const {service, authService} = setUp();
    authService.user.set(admin);
    TestBed.tick();
    cacheDir(service);
    authService.user.set(null); // logged out
    TestBed.tick();
    authService.user.set({...admin});
    TestBed.tick();
    expect(service.getDirectory('dir')!.directory).toBeDefined();
  });

  it('should drop the cached content when the user changes', () => {
    const {service, authService} = setUp();
    authService.user.set(admin);
    TestBed.tick();
    cacheDir(service);
    authService.user.set(null); // logged out
    TestBed.tick();
    authService.user.set({id: 0, name: 'Guest', role: UserRoles.LimitedGuest, usedSharingKey: 'key'} as UserDTO);
    TestBed.tick();
    expect(service.getDirectory('dir')!.directory).toBeUndefined();
  });

  it('should drop the cached content when the projection of the user changes', () => {
    const {service, authService} = setUp();
    authService.user.set(admin);
    TestBed.tick();
    cacheDir(service);
    authService.user.set({...admin, projectionKey: 'other'});
    TestBed.tick();
    expect(service.getDirectory('dir')!.directory).toBeUndefined();
  });

  it('should drop the cached content of an other user after reload', () => {
    const first = setUp();
    first.authService.user.set(admin);
    TestBed.tick();
    cacheDir(first.service);

    const second = setUp();
    second.authService.user.set({id: 2, name: 'user', role: UserRoles.User} as UserDTO);
    TestBed.tick();
    expect(second.service.getDirectory('dir')!.directory).toBeUndefined();
  });

  describe('content that does not fit', () => {
    const searchQuery = {type: SearchQueryTypes.any_text, value: 'a'} as TextSearch;
    const search = (length: number) =>
      ({searchResult: {searchQuery, media: [{n: 'x'.repeat(length)}]}}) as unknown as PackedContentWrapperWithError;
    const TOO_BIG = 10 * 1000 * 1000; // browsers (and jsdom) store about 5M characters

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should keep the rest of the cache when a search result is too big', () => {
      const {service} = setUp();
      cacheDir(service);
      service.setThemeMode(ThemeModes.dark);
      service.setSearch(search(TOO_BIG));
      expect(service.getSearch(searchQuery)).toBeNull();
      expect(service.getDirectory('dir')!.directory).toBeDefined();
      expect(service.getThemeMode()).toBe(ThemeModes.dark);
    });

    it('should not keep the old version of a search result that became too big', () => {
      const {service} = setUp();
      service.setSearch(search(10));
      expect(service.getSearch(searchQuery)).not.toBeNull();
      service.setSearch(search(TOO_BIG));
      expect(service.getSearch(searchQuery)).toBeNull();
    });

    it('should keep the rest of the cache when a directory is too big', () => {
      const {service} = setUp();
      cacheDir(service);
      service.setDirectory({directory: {name: 'big', path: './', media: [{n: 'x'.repeat(TOO_BIG)}]}} as unknown as PackedContentWrapperWithError);
      expect(service.getDirectory('big')!.directory).toBeUndefined();
      expect(service.getDirectory('dir')!.directory).toBeDefined();
    });

    it('should still empty the cache when it is full of small items', () => {
      vi.spyOn(console, 'error').mockReturnValue();
      const {service} = setUp();
      cacheDir(service);
      localStorage.setItem('SEARCH:other', 'x'.repeat(4.9 * 1000 * 1000));
      service.setSearch(search(500 * 1000));
      expect(localStorage.getItem('SEARCH:other')).toBeNull();
      expect(service.getDirectory('dir')!.directory).toBeUndefined();
    });
  });
});
