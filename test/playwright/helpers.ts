import {randomUUID} from 'node:crypto';
import {APIRequest, APIRequestContext, expect, Locator, Page, TestInfo, ViewportSize} from '@playwright/test';

// a fresh browser without the logged in admin session of global-setup.ts
export const notLoggedIn = {storageState: {cookies: [], origins: []}};
// the sessions that global-setup.ts saves
export const ADMIN_SESSION = 'test/playwright/.auth/admin.json';
export const USER_SESSION = 'test/playwright/.auth/user.json';
// a normal (not admin) user, created by the global setup
export const NORMAL_USER = {name: 'e2e-user', password: 'e2e-user', role: 3}; // UserRoles.User
// logged in as a normal (not admin) user, see global-setup.ts
export const asNormalUser = {storageState: USER_SESSION};

export const isGalleryContent = (url: URL): boolean => url.pathname === '/pgapi/gallery/content/';

/**
 * A test/playwright/media folder with accents, spaces and punctuation in its name: the journeys that use it check non-ASCII paths.
 * It has IMG_8943.jpg, IMG_9697.jpg and subdirectory/IMG_8824.jpg.
 */
export const ACCENTED_DIR = 'its  a along directory name. with special caracters(_.-.,-.,) 1234 56789 űáéú őóüö';

/**
 * Logs in on the login page, as admin by default.
 */
export const loginWithUi = async (page: Page, username = 'admin', password = 'admin'): Promise<void> => {
  await page.goto('/');
  await expect(page.locator('.card-body')).toBeVisible();
  await expect(page.locator('.col-sm-12').filter({hasText: 'Login'}).first()).toBeVisible();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  const login = page.waitForResponse(res => new URL(res.url()).pathname === '/pgapi/user/login');
  await page.locator('.col-sm-12 > .btn').click();
  await expectApiOk(await login, 'login');
};

/**
 * Logs out with the menu of the navbar.
 */
export const logoutWithUi = async (page: Page): Promise<void> => {
  await page.locator('button#button-frame-menu').click();
  const loggedOut = page.waitForResponse(res => new URL(res.url()).pathname === '/pgapi/user/logout');
  await page.locator('#dropdown-frame-menu ng-icon[name="ionLogOutOutline"]').click();
  await loggedOut;
};

/**
 * Scrolls down a screen at a time until the locator is rendered (the grid renders the photos while scrolling).
 */
export const scrollUntilAttached = async (page: Page, locator: Locator): Promise<void> => {
  await expect(async () => {
    if (await locator.count() === 0) {
      await page.mouse.wheel(0, page.viewportSize()?.height ?? 720);
    }
    await expect(locator).toBeAttached({timeout: 300});
  }).toPass({intervals: [100], timeout: 15000});
};

/**
 * Waits until the photos of the grid that are on the screen are loaded (no loading placeholder, no broken image).
 * The server generates the thumbnails on the first request, so they can come later than the content.
 */
export const expectVisiblePhotosLoaded = async (page: Page, timeout?: number): Promise<void> => {
  await expect(page.locator('app-gallery-grid .photo-link > img').first()).toBeVisible({timeout});
  await expect.poll(() => page.evaluate(() => {
    const inView = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    };
    const loading = [...document.querySelectorAll('app-gallery-grid app-gallery-grid-photo-loading')].filter(inView);
    const notLoaded = [...document.querySelectorAll<HTMLImageElement>('app-gallery-grid .photo-link > img')]
      .filter(inView).filter(img => !img.complete || img.naturalWidth === 0);
    return loading.length + notLoaded.length;
  }), {message: 'photos on the screen that are not loaded', timeout}).toBe(0);
};

/**
 * Waits until the lightbox shows the photo in high resolution: the lightbox shows the thumbnail
 * (upscaled, sometimes together with the loading large photo) until the large photo is loaded, then only the large photo.
 */
export const expectLightboxPhoto = async (page: Page, name: string, timeout?: number): Promise<void> => {
  await expect.poll(() => page.locator('app-gallery-lightbox-media img').evaluateAll((imgs: HTMLImageElement[]) => {
    if (imgs.length !== 1) {
      return imgs.length + ' images: ' + imgs.map(i => i.getAttribute('src')).join(', ');
    }
    const img = imgs[0];
    // e.g. while it zooms in from the tile: the thumbnail is not upscaled yet, but the large photo is not loading yet either
    if (img.classList.contains('thumbnail')) {
      return 'only the thumbnail: ' + img.getAttribute('src');
    }
    if (!img.complete || img.naturalWidth === 0) {
      return 'loading: ' + img.getAttribute('src');
    }
    const shownWidth = Math.round(img.getBoundingClientRect().width);
    // the app accepts a preview with 90% of the needed pixels (MediaIcon.MIN_SIZE_COVERAGE); 1 px for the rounding
    if (img.naturalWidth + 1 < shownWidth * 0.9) {
      return 'upscaled (' + img.naturalWidth + 'px shown as ' + shownWidth + 'px): ' + img.getAttribute('src');
    }
    return img.alt;
  }), {message: 'the lightbox shows the large photo', timeout}).toBe(name);
};

/**
 * The width of the loaded background image (the cover of a folder, album or face card), 0 if it does not load.
 */
export const backgroundImageWidth = (photo: Locator): Promise<number> => photo.evaluate(el => {
  const url = getComputedStyle(el).backgroundImage.match(/url\("(.*)"\)/)?.[1];
  return new Promise<number>(resolve => {
    if (!url) {
      return resolve(0);
    }
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth);
    img.onerror = () => resolve(0);
    img.src = url;
  });
});

/**
 * Checks (softly) that a folder, album or face card shows its cover and not the placeholder icon.
 */
export const expectCardCover = async (card: Locator): Promise<void> => {
  const name = await card.locator('.info').innerText();
  await expect.soft(card.locator('.no-image'), 'no placeholder instead of the cover: ' + name).toHaveCount(0);
  await expect.soft.poll(() => card.locator('.photo-container .photo').count().then(c => c === 0 ? 0 :
    backgroundImageWidth(card.locator('.photo-container .photo'))), {message: 'cover is loaded: ' + name}).toBeGreaterThan(0);
};

export interface NavbarExpectation {
  // the tabs in the order of the navbar (e.g.: Gallery, Albums, Faces)
  tabs: string[];
  search: boolean;
  share: boolean;
  admin: boolean;
}

// the navbar moves into its menu in two steps (bootstrap breakpoints of frame.component.html):
// below md the tabs, below xl the share button
export const NAVBAR_TABS_IN_MENU_BELOW = 768;
export const NAVBAR_SHARE_IN_MENU_BELOW = 1200;
const viewportWidth = (page: Page): number => page.viewportSize()?.width ?? 1280;

/**
 * Overrides the viewport of a desktop browser (test.use(desktopViewport(...))). A phone keeps the viewport of its device preset.
 */
export const desktopViewport = (viewport: ViewportSize) => ({
  viewport: async ({isMobile}: { isMobile: boolean }, use: (v: ViewportSize | null) => Promise<void>, testInfo: TestInfo) =>
    use(isMobile ? testInfo.project.use.viewport ?? null : viewport),
});

/**
 * Checks (softly) what the navbar offers to the current user.
 * On a smaller screen the tabs and the share button are in the menu (see NAVBAR_TABS_IN_MENU_BELOW, NAVBAR_SHARE_IN_MENU_BELOW).
 */
export const expectNavbar = async (page: Page, expected: NavbarExpectation): Promise<void> => {
  const tabsInMenu = viewportWidth(page) < NAVBAR_TABS_IN_MENU_BELOW;
  const shareInMenu = viewportWidth(page) < NAVBAR_SHARE_IN_MENU_BELOW;
  await expect.soft(page.locator('app-frame nav app-gallery-search'), 'search bar').toHaveCount(expected.search ? 1 : 0);
  if (!tabsInMenu) {
    await expect.soft(page.locator('app-frame nav ul.navbar-nav.mb-0 .nav-link'), 'navbar tabs').toHaveText(expected.tabs);
  }
  if (!shareInMenu) {
    await expect.soft(page.locator('app-frame nav button#shareButton'), 'share button').toHaveCount(expected.share ? 1 : 0);
  }

  const menuButton = page.locator('button#button-frame-menu');
  await menuButton.click();
  const menu = page.locator('#dropdown-frame-menu');
  await expect(menu).toBeVisible();
  if (tabsInMenu) {
    await expect.soft(menu.locator('li.d-md-none a.dropdown-item').filter({visible: true}), 'tabs in the menu')
      .toHaveText(expected.tabs);
  }
  if (shareInMenu) {
    await expect.soft(menu.locator('app-gallery-share button.dropdown-item').filter({visible: true}), 'share in the menu')
      .toHaveCount(expected.share ? 1 : 0);
  }
  // the Tools submenu is there for every user, the admin link only for admins
  await menu.locator('a.dropdown-item').filter({hasText: 'Tools'}).click();
  // the submenu is rendered in the body
  const toolsMenu = page.locator('ul.dropdown-menu').filter({has: page.locator('a.dropdown-item')}).last();
  await expect(toolsMenu).toBeVisible();
  await expect.soft(page.locator('a.dropdown-item[href="/admin"]'), 'admin menu').toHaveCount(expected.admin ? 1 : 0);
  await menuButton.click();
  await expect(menu).toHaveCount(0);
};

/**
 * Opens a tab of the navbar (e.g.: Faces). On a small screen (phone) the tabs are in the menu.
 */
export const clickNavbarTab = async (page: Page, tab: string): Promise<void> => {
  if (viewportWidth(page) < NAVBAR_TABS_IN_MENU_BELOW) {
    await page.locator('button#button-frame-menu').click();
    await page.locator('#dropdown-frame-menu li.d-md-none a.dropdown-item').filter({hasText: tab}).click();
    return;
  }
  await page.locator('app-frame nav ul.navbar-nav.mb-0 .nav-link').filter({hasText: tab}).click();
};

/**
 * Checks (softly) that the page fits the width of the screen: no horizontal scroll (e.g.: on a phone).
 * On failure, the message lists the innermost elements whose box or content (e.g.: text that does not wrap)
 * sticks out on the right of the screen, and by how much.
 */
export const expectNoHorizontalScroll = async (page: Page, where: string): Promise<void> => {
  await expect.soft.poll(() => page.evaluate(() => {
    const root = document.documentElement;
    const width = root.clientWidth;
    if (root.scrollWidth <= width && document.body.scrollWidth <= document.body.clientWidth) {
      return 'fits';
    }
    const name = (el: Element): string => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
      [...el.classList].slice(0, 3).map(c => '.' + c).join('');
    const inFixed = (el: Element | null): boolean => !!el && (getComputedStyle(el).position === 'fixed' || inFixed(el.parentElement));
    // the right edge of the element or of its overflowing content; fixed elements don't scroll the page
    const right = (el: Element): number => inFixed(el) ? 0 :
      el.getBoundingClientRect().right + Math.max(0, el.scrollWidth - el.clientWidth);
    const overflows = (el: Element): boolean => right(el) > width + 0.5;
    const culprits = [...document.body.querySelectorAll('*')]
      .filter(el => overflows(el) && ![...el.children].some(overflows))
      .slice(0, 5)
      .map(el => name(el) + ' in ' + (el.parentElement ? name(el.parentElement) : '-') +
        ' "' + (el.textContent ?? '').trim().replace(/\s+/g, ' ').substring(0, 40) + '"' +
        ' by ' + Math.round(right(el) - width) + 'px');
    return 'html scrollWidth ' + root.scrollWidth + ' > clientWidth ' + width +
      ', body scrollWidth ' + document.body.scrollWidth + ' > clientWidth ' + document.body.clientWidth +
      '; sticking out: ' + culprits.join(', ');
  }), {message: 'no horizontal scroll: ' + where, timeout: 2000}).toBe('fits');
};

/**
 * Swipes with a real touch (Chromium only, the context needs hasTouch, e.g.: a phone device preset).
 * dx < 0 swipes to the left (next photo in the lightbox).
 */
export const swipe = async (page: Page, dx: number, dy = 0): Promise<void> => {
  const size = page.viewportSize() ?? {width: 400, height: 800};
  const start = {x: Math.round(size.width / 2 - dx / 2), y: Math.round(size.height / 2 - dy / 2)};
  await touchDrag(page, start, {x: start.x + dx, y: start.y + dy}, 5);
};

/**
 * Drags a finger from one point of the screen to another, with a real touch (Chromium only, the context needs hasTouch).
 */
export const touchDrag = async (page: Page, from: { x: number, y: number }, to: { x: number, y: number }, steps = 10): Promise<void> => {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{x: Math.round(x), y: Math.round(y)}],
  });
  await touch('touchStart', from.x, from.y);
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps);
  }
  await touch('touchEnd', to.x, to.y);
  await cdp.detach();
};

/**
 * Pinches with two real touch points around the middle of the screen (Chromium only, the context needs hasTouch).
 * scale > 1 spreads the fingers (zoom in), scale < 1 pinches them together (zoom out).
 */
export const pinch = async (page: Page, scale: number): Promise<void> => {
  const size = page.viewportSize() ?? {width: 400, height: 800};
  const center = {x: size.width / 2, y: size.height / 2};
  const startDistance = scale >= 1 ? 50 : 150;
  const endDistance = startDistance * scale;
  const cdp = await page.context().newCDPSession(page);
  const points = (distance: number) => [
    {x: Math.round(center.x - distance / 2), y: Math.round(center.y), id: 0},
    {x: Math.round(center.x + distance / 2), y: Math.round(center.y), id: 1},
  ];
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: points(startDistance)});
  const steps = 5;
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: points(startDistance + (endDistance - startDistance) * i / steps),
    });
  }
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await cdp.detach();
};

/**
 * Double taps with a real touch in the middle of the screen (the context needs hasTouch).
 */
export const doubleTap = async (page: Page, at?: { x: number, y: number }): Promise<void> => {
  const size = page.viewportSize() ?? {width: 400, height: 800};
  const {x, y} = at ?? {x: size.width / 2, y: size.height / 2};
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
};

/**
 * Checks that an API call (an APIResponse or the Response of a page) succeeded: HTTP OK and no error in the answer.
 */
export const expectApiOk = async (res: { ok(): boolean, json(): Promise<{ error?: unknown } | null> }, what: string): Promise<void> => {
  expect(res.ok(), what).toBe(true);
  expect((await res.json())?.error ?? null, what + ': no error in the answer').toBeNull();
};

/**
 * Presses Enter in a field the way Android keyboards often send it while a word is being typed:
 * the keydown comes as an unidentified key (keyCode 229), so no Enter key handler of the page sees it,
 * but the browser still submits the form of the field.
 */
export const pressEnterLikeAPhoneKeyboard = async (field: Locator): Promise<void> => {
  await field.evaluate(() => {
    const hideEnter = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter') {
        return;
      }
      // only hidden from the handlers, the default action (submitting the form) still happens
      e.stopImmediatePropagation();
      window.removeEventListener('keydown', hideEnter, true);
    };
    window.addEventListener('keydown', hideEnter, true);
  });
  await field.press('Enter');
};

// what an expired, deleted or not existing sharing link tells the user (#1307): one message, so a key can't be probed
export const INVALID_LINK_MESSAGE = 'This link is invalid or has expired';

const SEARCH_DIRECTORY = 102; // SearchQueryTypes.directory
const EXACT_MATCH = 1; // TextSearchQueryMatchTypes.exact_match
const GLOB_MATCH = 3; // TextSearchQueryMatchTypes.globMatch

export interface CreatedSharing {
  sharingKey: string;
  // when the sharing expires (ms since epoch, server clock; the e2e server runs on the same machine)
  expires: number;
}

/**
 * Creates a directory sharing through the API and returns it (the same as createSharingWithApi of share.spec.ts).
 * @param creator a logged-in request context (e.g.: admin), it becomes the creator of the sharing
 * @param options.valid how long the sharing is available in ms
 */
export const createDirectorySharingWithApi = async (creator: APIRequestContext, dir: string,
                                                    options: { password?: string, recursive?: boolean, valid?: number, preventDownload?: boolean } = {}):
  Promise<CreatedSharing> => {
  const res = await creator.post('/pgapi/share/', {
    data: {
      createSharing: {
        valid: options.valid ?? 24 * 60 * 60 * 1000,
        ...(options.password && {password: options.password}),
        ...(options.preventDownload && {preventDownload: true}),
        directoryQuery: options.recursive
          ? {type: SEARCH_DIRECTORY, value: dir + '/*', matchType: GLOB_MATCH}
          : {type: SEARCH_DIRECTORY, value: dir, matchType: EXACT_MATCH},
      },
    },
  });
  await expectApiOk(res, 'creating the sharing');
  const result = (await res.json()).result;
  expect(result?.sharingKey, 'sharing key').toBeTruthy();
  return {sharingKey: result.sharingKey, expires: result.expires};
};

/**
 * The page of an invalid sharing link: only the message, no gallery around it (#1307).
 */
export const expectInvalidLinkPage = async (page: Page, timeout?: number): Promise<void> => {
  await expect(page.getByText(INVALID_LINK_MESSAGE)).toBeVisible({timeout});
  await expect(page.locator('app-gallery')).toHaveCount(0);
  await expect(page.getByText('Something went spectacularly wrong')).toHaveCount(0);
};

/**
 * Deletes those of the sharings that still exist: a test may have deleted them already, or they expired.
 * Deleting a missing sharing would log a server error.
 */
export const deleteSharingsWithApi = async (admin: APIRequestContext, sharingKeys: string[]): Promise<void> => {
  if (sharingKeys.length === 0) {
    return;
  }
  // listing also removes the expired sharings
  const res = await admin.get('/pgapi/share/listAll');
  await expectApiOk(res, 'listing the sharings');
  const existing = new Set(((await res.json()).result as { sharingKey: string }[]).map(s => s.sharingKey));
  for (const sharingKey of sharingKeys.filter(k => existing.has(k))) {
    await expectApiOk(await admin.delete('/pgapi/share/' + sharingKey), 'deleting the sharing ' + sharingKey);
  }
};

export interface TestUser {
  name: string;
  password: string;
  role: number; // UserRoles
}

/**
 * A user of its own for a test (unique name), so changing or deleting it does not affect the other tests.
 * Delete it with deleteUserWithApi.
 * @param role UserRoles, a normal user (3) by default
 */
export const createUserWithApi = async (admin: APIRequestContext, prefix: string, role = 3): Promise<TestUser> => {
  const user = {name: prefix + '-' + randomUUID(), password: 'pass', role};
  await expectApiOk(await admin.put('/pgapi/user', {data: {newUser: user}}), 'creating the user ' + user.name);
  return user;
};

/**
 * Deletes the user if it exists (a test might have deleted it already). Returns whether it existed.
 */
export const deleteUserWithApi = async (admin: APIRequestContext, name: string): Promise<boolean> => {
  const users: { id: number, name: string }[] = (await (await admin.get('/pgapi/user/list')).json()).result;
  const user = users.find(u => u.name === name);
  if (!user) {
    return false;
  }
  await expectApiOk(await admin.delete('/pgapi/user/' + user.id), 'deleting the user ' + name);
  return true;
};

/**
 * A request context logged in as the user, e.g.: to create sharings as that user.
 */
export const loginWithApi = async (playwright: { request: APIRequest }, baseURL: string | undefined,
                                   user: { name: string, password: string }): Promise<APIRequestContext> => {
  const context = await playwright.request.newContext({baseURL});
  const res = await context.post('/pgapi/user/login', {
    data: {loginCredential: {username: user.name, password: user.password, rememberMe: false}},
  });
  await expectApiOk(res, user.name + ' login');
  return context;
};

const isApi = (url: string): boolean => new URL(url).pathname.startsWith('/pgapi/');

/**
 * Counts the API requests of the page that did not finish yet. Call it before the requests start.
 */
export const trackPendingApiRequests = (page: Page): () => number => {
  let pending = 0;
  page.on('request', req => {
    if (isApi(req.url())) {
      pending++;
    }
  });
  const done = (req: { url: () => string }): void => {
    if (isApi(req.url())) {
      pending--;
    }
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return () => pending;
};
