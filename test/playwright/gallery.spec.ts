import {devices, expect, Page, test} from '@playwright/test';
import {
  asNormalUser,
  desktopViewport,
  expectCardCover,
  expectLightboxPhoto,
  expectNavbar,
  expectNoHorizontalScroll,
  expectVisiblePhotosLoaded,
  isGalleryContent,
  loginWithUi,
  NavbarExpectation,
  notLoggedIn,
  scrollUntilAttached
} from './helpers';

const photo = (page: Page, name: string) => page.locator(`.photo-link > img[alt="${name}"]`);
const lightboxTitle = (page: Page, text: string) =>
  page.locator('app-lightbox-controls > #controllers-container > .controls-title').filter({hasText: text});
const lightboxFaceNames = (page: Page) => page.locator('app-lightbox-controls .faces-container > .face > .face-name');
// the real title of test/playwright/media/IMG_1252.jpg in its metadata: it tests a long title with accents
const LONG_TITLE = 'This is a super long title with special characters -.,űáéúőpóüö';

/**
 * Sanity check of the gallery: what a logged in user notices right away when opening it.
 * Soft checks, so one failure does not hide the others.
 */
const expectGalleryLooksRight = async (page: Page, navbar: NavbarExpectation): Promise<void> => {
  const content = page.waitForResponse(res => isGalleryContent(new URL(res.url())));
  await page.goto('/gallery/');
  await content;

  await expectNavbar(page, navbar);

  // folders render with their covers (emptydirectory has nothing to show)
  const folders = page.locator('app-gallery-directory').filter({hasNotText: 'emptydirectory'});
  await expect(folders.first()).toBeVisible();
  for (const folder of await folders.all()) {
    await expectCardCover(folder);
  }
  await expectVisiblePhotosLoaded(page);
  // the blog of the folder (index.md) shows its first lines
  await expect.soft(page.locator('app-gallery-blog .blog .text-preview').first(), 'blog preview').toContainText('You can use this feature');
  // the e2e extension's section above the folders: the grid scrolls with it (scrollUntilAttached below)
  await expect.soft(page.locator('[data-extension-section="e2e-ui/folder-info"]'), 'section of an extension').toBeVisible();
  // its badge on the tiles of the photos: only on the rendered tiles (a click on a photo below goes through it)
  const badges = page.locator('app-gallery-grid e2e-ui-tile-badge');
  await expect.soft(badges.first(), 'badge of an extension on the tiles').toBeVisible();
  expect.soft(await badges.count(), 'badges only on the rendered tiles')
    .toBeLessThanOrEqual(await page.locator('app-gallery-grid app-gallery-grid-photo').count());
  await expectNoHorizontalScroll(page, 'gallery');

  // the lightbox shows the photo with its title and faces
  const squirrel = photo(page, 'IMG_5910.jpg');
  await scrollUntilAttached(page, squirrel);
  await squirrel.click();
  await expect.soft(lightboxTitle(page, 'Squirrel at berkely')).toBeVisible();
  await expect.soft(page.locator('app-lightbox-controls .faces-container a.face .face-name')
    .filter({hasText: 'Alvin the Squirrel'}), 'faces link to their search').toBeAttached();
  await expectLightboxPhoto(page, 'IMG_5910.jpg');
  await expectNoHorizontalScroll(page, 'lightbox');
  // no buttons of extensions on a photo that didn't ask for them (the e2e extension's are on its own photo only)
  await expect.soft(page.locator('app-lightbox-controls .extension-action'), 'no extension buttons').toHaveCount(0);
  // a photo the browser shows: no extension takes its place (the e2e extension's player is only for a broken video)
  await expect.soft(page.locator('app-gallery-lightbox-media app-extension-media-content'), 'the app shows the photo').toHaveCount(0);
  // the info panel links its keywords to a search
  await page.keyboard.press('i');
  await expect.soft(page.locator('app-info-panel .keywords a').filter({hasText: 'Berkley'})).toBeVisible();
  await expect.soft(page.locator('app-info-panel .extension-actions'), 'no extension buttons in the info panel').toHaveCount(0);
  await page.locator('app-info-panel .btn-close').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('app-gallery-lightbox-media img')).toHaveCount(0);

  // the info bar links the keywords and the place to a search, and the search finds the photo
  await squirrel.scrollIntoViewIfNeeded();
  await squirrel.hover();
  const info = squirrel.locator('xpath=../..').locator('.info');
  await expect.soft(info.locator('.photo-keywords a').filter({hasText: 'Alvin the Squirrel'})).toBeVisible();
  const place = info.locator('.photo-position a').filter({hasText: 'Berkeley'});
  await expect(place).toBeVisible();
  await place.click();
  await expect(page).toHaveURL(/\/search\//);
  await expect.soft(photo(page, 'IMG_5910.jpg'), 'the search finds the photo').toBeVisible();
  await expectVisiblePhotosLoaded(page);
};

test.describe('Gallery sanity', () => {
  test.use(desktopViewport({width: 1400, height: 800}));

  test('Gallery should look right for an admin', {tag: '@sanity'}, async ({page}) => {
    await expectGalleryLooksRight(page, {tabs: ['Gallery', 'Albums', 'Faces', 'E2E timeline'], search: true, share: true, admin: true});
  });

  test.describe('normal user', () => {
    test.use(asNormalUser);

    test('Gallery should look right for a normal user', {tag: '@sanity'}, async ({page}) => {
      await expectGalleryLooksRight(page, {tabs: ['Gallery', 'Albums', 'Faces', 'E2E timeline'], search: true, share: true, admin: false});
    });
  });
});

test.describe('Gallery filters sanity', () => {
  test('Filters should look right', {tag: '@sanity'}, async ({page, isMobile}) => {
    const content = page.waitForResponse(res => isGalleryContent(new URL(res.url())));
    await page.goto('/gallery/');
    await content;
    const filterButton = page.locator('app-gallery-navbar button', {has: page.locator('ng-icon[name="ionFunnelOutline"]')});
    await expect.soft(filterButton, 'not highlighted while closed').not.toHaveClass(/(^| )btn-secondary/);
    await filterButton.click();
    await expect.soft(filterButton, 'highlighted while open').toHaveClass(/(^| )btn-secondary/);

    const panel = page.locator('app-gallery-filter');
    await expect.soft(panel.locator('.date-filter-wrapper .thumb').first(), 'date slider').toBeVisible();
    await expect.soft(panel.locator('.date-frequency'), 'number of photos over time is hidden by default').toHaveCount(0);
    await panel.locator('.date-toggle').click();
    await expect.soft(panel.locator('.date-frequency-bar').first(), 'number of photos over time').toBeVisible();
    // the popover of a bar does not block the button that hides them
    await panel.locator('.date-frequency-plot').first().hover();
    await expect.soft(page.locator('popover-container'), 'popover of a bar').toBeVisible();
    await panel.locator('.date-toggle').click();
    await expect.soft(panel.locator('.date-frequency'), 'hidden again').toHaveCount(0);
    await expectNoHorizontalScroll(page, 'filters');

    // select only the photos with one face, also without a mouse
    await page.locator('#gallery-filter-0').selectOption('Number of faces');
    const options = panel.locator('#gallery-filter-0 ~ .filter-column li');
    const oneFace = options.filter({hasText: /^\s*1\s/});
    if (!isMobile) {
      await oneFace.hover();
    }
    await oneFace.locator('ng-icon[name="ionFlagOutline"]').click();
    await expect.soft(panel.locator('#gallery-filter-0 ~ .filter-column li[aria-checked="true"]'), 'only one is selected').toHaveCount(1);
    await expect.soft(oneFace).toHaveAttribute('aria-checked', 'true');

    await expect.soft(panel.locator('.filter-result'), 'result').toHaveText(new RegExp('^' + await oneFace.locator('.badge').innerText() + ' of \\d+ items shown$'));

    // the last filter is reachable: on a phone by swiping
    const last = page.locator('#gallery-filter-3');
    await last.scrollIntoViewIfNeeded();
    await expect.soft(last, 'last filter').toBeInViewport({ratio: 0.9});

    await panel.getByRole('button', {name: 'Reset'}).click();
    await expect.soft(options.and(page.locator('[aria-checked="false"]')), 'everything is selected again').toHaveCount(0);

    await filterButton.click();
    await expect.soft(panel).toHaveCount(0);
    await expect.soft(filterButton, 'not highlighted after closing').not.toHaveClass(/(^| )btn-secondary/);
  });
});

test.describe('Gallery', () => {
  test.beforeEach(async ({page}) => {
    const content = page.waitForResponse(res => isGalleryContent(new URL(res.url())));
    await page.goto('/gallery/');
    await content;
    // the e2e extension's section shows above the folders once its module loaded, and moves the page down:
    // wait for it, so the page doesn't move under the mouse
    await expect(page.locator('[data-extension-section="e2e-ui/folder-info"]')).toBeVisible();
  });

  test('Gallery should filter', async ({page}) => {
    const gridPhotos = page.locator('app-gallery-grid .photo-link > img');
    // without a filter, other photos are shown too
    await expect.poll(() => gridPhotos.count()).toBeGreaterThan(1);

    const filterButton = page.locator('app-gallery-navbar ng-icon[name="ionFunnelOutline"]');
    await filterButton.click();
    await page.locator('app-gallery-navbar #gallery-filter-0').selectOption('City');
    const berkeley = page.locator('app-gallery-navbar #gallery-filter-0 ~ .filter-column li').filter({hasText: 'Berkeley'});
    // only one photo was taken in Berkeley
    await expect(berkeley.locator('.badge')).toHaveText('1');
    // the "select only this" icon shows up on hover
    await berkeley.hover();
    await berkeley.locator('ng-icon[name="ionFlagOutline"]').click();

    await filterButton.click();
    // should indicate that the filters have changed
    await expect(page.locator('app-gallery-navbar .btn-secondary ng-icon[name="ionFunnelOutline"]')).toBeVisible();

    // only the Berkeley photo is shown, all the others are filtered out
    await expect(gridPhotos).toHaveCount(1);
    await expect(gridPhotos).toHaveAttribute('alt', 'IMG_5910.jpg');
    await expect(gridPhotos).toBeVisible();
  });


  test('Gallery should keep the sorting and the grid size of a folder', async ({page}) => {
    const sortingButton = page.locator('app-gallery-navbar #button-alignment');
    const gridSizeButton = page.locator('app-gallery-navbar #button-grid-size');
    const firstPhoto = page.locator('app-gallery-grid .photo-link > img').first();

    // sort by name, descending
    await sortingButton.click();
    await page.locator('#sorting-dropdown .sorting-grouping-item').filter({hasText: 'name'}).first().click();
    await page.locator('#sorting-dropdown .sorting-grouping-item').filter({hasText: 'descending'}).first().click();
    await page.locator('body').click({position: {x: 0, y: 0}});
    await expect(firstPhoto).toHaveAttribute('alt', 'wild-3.jpg');
    // the largest grid size
    await gridSizeButton.click();
    await page.locator('#grid-size-dropdown .sorting-grouping-item').last().click();
    await expect(gridSizeButton).toHaveClass(/\bbtn-secondary\b/);

    // another folder has its own sorting and grid size
    await page.locator('app-gallery-directory a[href="/gallery/dupl"]').first().click();
    await expect(page).toHaveURL(url => url.pathname === '/gallery/dupl');
    await expect(sortingButton).toHaveClass(/\bbtn-outline-secondary\b/);
    await expect(gridSizeButton).toHaveClass(/\bbtn-outline-secondary\b/);

    // back to the first folder: both are kept
    await page.locator('app-gallery-navbar a').filter({hasText: 'Home'}).click();
    await expect(firstPhoto).toHaveAttribute('alt', 'wild-3.jpg');
    await expect(sortingButton).toHaveClass(/\bbtn-secondary\b/);
    await expect(gridSizeButton).toHaveClass(/\bbtn-secondary\b/);
  });

  // CUJ 11: the index.md of a folder is its blog, collapsed to a preview until opened
  test('Gallery should open and close the blog of the folder', async ({page}) => {
    const blog = page.locator('app-gallery-blog .blog').first();
    const toggle = blog.locator('button.btn-blog-details');
    await expect(blog.locator('.text-preview')).toContainText('You can use this feature');
    await expect(blog.getByRole('heading', {name: 'h2 Heading'})).toHaveCount(0);

    // opened: the whole markdown, rendered
    await toggle.click();
    await expect(blog.locator('.text-preview')).toHaveCount(0);
    await expect(blog.getByRole('heading', {name: 'Blog', level: 1})).toBeVisible();
    await expect(blog.getByRole('heading', {name: 'h2 Heading', level: 2})).toBeVisible();
    await expect(blog.locator('markdown strong').filter({hasText: 'This is bold text'}).first()).toBeVisible();
    await expect(blog.locator('markdown blockquote').first()).toBeAttached();

    await toggle.click();
    await expect(blog.getByRole('heading', {name: 'h2 Heading'})).toHaveCount(0);
    await expect(blog.locator('.text-preview')).toContainText('You can use this feature');
  });

  // the grid renders only the photos near the screen: when the blog above it shrinks, the photos that move onto the screen render too
  test('Closing the blog of the folder at its end should show the photos below it', async ({page}) => {
    const blog = page.locator('app-gallery-blog .blog').first();
    const toggle = blog.locator('button.btn-blog-details');
    await toggle.click();
    await expect(blog.getByRole('heading', {name: 'h2 Heading', level: 2})).toBeVisible();
    const viewport = page.viewportSize()!;
    expect((await blog.boundingBox())!.height, 'the blog is longer than the grid renders ahead').toBeGreaterThan(1.5 * viewport.height);
    // read to its end: the close button is at the bottom of the screen
    await toggle.evaluate(e => window.scrollBy({top: e.getBoundingClientRect().bottom - window.innerHeight + 20, behavior: 'instant'}));
    await expect(toggle).toBeInViewport();

    await toggle.click();
    await expect(blog.getByRole('heading', {name: 'h2 Heading'})).toHaveCount(0);
    // no scroll: the grid moved up onto the screen
    const lowestPhotoOnScreen = (): Promise<number> => page.locator('app-gallery-grid app-gallery-grid-photo').evaluateAll(els =>
      Math.max(0, ...els.map(e => e.getBoundingClientRect()).filter(r => r.top < window.innerHeight).map(r => r.bottom)));
    await expect.poll(lowestPhotoOnScreen, {message: 'the photos fill the screen'}).toBeGreaterThanOrEqual(viewport.height);
  });

  test('Gallery should show infobar over photo', async ({page}) => {
    // contains a folder
    await expect(page.locator('app-gallery-directories.directories > app-gallery-directory > .button > .photo-container').first()).toBeVisible();

    // these photos should be visible
    await scrollUntilAttached(page, photo(page, 'IMG_6220.jpg'));
    await scrollUntilAttached(page, photo(page, 'IMG_5910.jpg'));
    const squirrel = photo(page, 'IMG_5910.jpg');
    await squirrel.scrollIntoViewIfNeeded();
    // 0.99: the hover animation scales the photo a bit, so it can be off by a fraction of a pixel
    await expect(squirrel).toBeInViewport({ratio: 0.99});
    await squirrel.hover();

    // the info bar slides up over the photo (it is below the photo, hidden, until then)
    const container = squirrel.locator('xpath=../..');
    const info = container.locator('.info');
    await expect(info).toBeVisible();
    await expect(info).toBeInViewport({ratio: 0.99});
    await expect.poll(async () => {
      const c = await container.boundingBox();
      const i = await info.boundingBox();
      return !!c && !!i && i.y >= c.y - 1 && i.y + i.height <= c.y + c.height + 1;
    }, {message: 'info bar is over the photo'}).toBe(true);

    await expect(info.locator('.photo-name')).toContainText('IMG_5910.jpg');
    await expect(info.locator('.photo-position')).toContainText('Berkeley');
    const keywords = info.locator('.photo-keywords a');
    await expect(keywords.filter({hasText: 'Berkley'})).toBeVisible();
    await expect(keywords.filter({hasText: 'Alvin the Squirrel'})).toBeVisible();
    await expect(keywords.filter({hasText: 'USA'})).toBeVisible();
  });


  test('Gallery should open lightbox', async ({page}) => {
    // contains a folder
    await expect(page.locator('app-gallery-directories.directories > app-gallery-directory > .button > .photo-container').first()).toBeVisible();

    const thumbnail = photo(page, 'IMG_5910.jpg');
    await scrollUntilAttached(page, thumbnail);
    await thumbnail.click();
    await expect(lightboxTitle(page, 'Squirrel at berkely')).toBeVisible();
    await expect(lightboxFaceNames(page).filter({hasText: 'Alvin the Squirrel'})).toBeVisible();

    await expectLightboxPhoto(page, 'IMG_5910.jpg');
  });


  test('Gallery should auto play in lightbox', async ({page}) => {
    await page.goto('/gallery/?p=IMG_5910.jpg');

    await expectLightboxPhoto(page, 'IMG_5910.jpg');
    await page.locator('.controls-background ng-icon[name="ionPlayOutline"]').click();

    // autoplay default delay is 5s, then the next photo loads (slow when all tests run, e.g. in UI mode)
    await expectLightboxPhoto(page, 'IMG_6220.jpg', 15000);
  });

  test('Gallery should auto open lightbox for IMG_5910.jpg', async ({page}) => {
    await page.goto('/gallery/?p=IMG_5910.jpg');
    // at least one photo should be visible
    await expect(page.locator('app-gallery-grid-photo').first()).toBeAttached();
    await expect(photo(page, 'IMG_5910.jpg')).toBeAttached(); // the main photo should be visible

    await expect(lightboxTitle(page, 'Squirrel at berkely')).toBeVisible();
    await expect(lightboxFaceNames(page).filter({hasText: 'Alvin the Squirrel'})).toBeVisible();
  });

  test('Gallery should auto open lightbox for IMG_1252.jpg', async ({page}) => {
    await page.goto('/gallery/?p=IMG_1252.jpg');
    // at least one photo should be visible
    await expect(page.locator('app-gallery-grid-photo').first()).toBeAttached();
    await expect(photo(page, 'IMG_1252.jpg')).toBeAttached(); // the main photo should be visible

    await expect(lightboxTitle(page, LONG_TITLE)).toBeVisible();
    await expect(lightboxFaceNames(page)).toHaveCount(0);
  });
});

test.describe('Gallery - dont wait for content load', () => {
  test.use(notLoggedIn);

  test('Gallery should auto open lightbox for IMG_5910.jpg', async ({page}) => {
    await loginWithUi(page);
    await page.goto('/gallery/?p=IMG_5910.jpg');
    // at least one photo should be visible
    await expect(page.locator('app-gallery-grid-photo').first()).toBeAttached();
    await expect(photo(page, 'IMG_5910.jpg')).toBeAttached(); // the main photo should be visible

    await expect(lightboxTitle(page, 'Squirrel at berkely')).toBeVisible();
    await expect(lightboxFaceNames(page).filter({hasText: 'Alvin the Squirrel'})).toBeVisible();
  });

  test('Gallery should auto open lightbox for IMG_1252.jpg', async ({page}) => {
    await loginWithUi(page);
    await page.goto('/gallery/?p=IMG_1252.jpg');
    // at least one photo should be visible
    await expect(page.locator('app-gallery-grid-photo').first()).toBeAttached();
    await expect(photo(page, 'IMG_1252.jpg')).toBeAttached(); // the main photo should be visible

    await expect(lightboxTitle(page, LONG_TITLE)).toBeVisible();
    await expect(page.locator('app-lightbox-controls .faces-container > .face')).toHaveCount(0);
  });
});

// the original files are served from the app's own origin: a script in them would run with the session of the user
test.describe('Direct link of a file', () => {
  const directLink = (path: string): string => '/pgapi/gallery/content/' + path.split('/').map(encodeURIComponent).join('/');
  // not in a folder of the root: one more folder card there would move the photos that other tests scroll to
  const SVG = 'extension actions/drawing/drawing with script.svg';

  test('should show an svg without running its script', async ({page}) => {
    await page.goto(directLink(SVG));

    await expect(page.locator('circle')).toBeVisible();
    await expect(page.locator('svg')).not.toHaveAttribute('data-script');
  });

  test('should play a video', async ({page}) => {
    await page.goto(directLink('bunny.mp4'));

    // the browser's own player requests the video again, with the session cookie
    await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0);
  });

  test('should not change how the lightbox shows the svg', async ({page}) => {
    const original = page.waitForResponse(res => new URL(res.url()).pathname === directLink(SVG));
    await page.goto('/gallery/' + encodeURIComponent('extension actions/drawing') + '?p=' + encodeURIComponent('drawing with script.svg'));
    await page.locator('app-lightbox-controls #rightArrow, app-lightbox-controls button#button-basic').first().waitFor();
    await page.keyboard.press('+');

    expect((await original).headers()['content-type']).toBe('image/svg+xml');
    await expectLightboxPhoto(page, 'drawing with script.svg');
  });
});

// #1515: a folder tile has about the same physical size on every screen. A CSS pixel already is about the same physical size
// everywhere, so only the width of the screen counts, not the device or its orientation (an iPad in portrait showed 2 huge tiles per row).
// The grid size of the folder scales them, like the photos.
test.describe('Folder tiles', () => {
  const phone = devices['Pixel 7'];
  const tablet = devices['iPad Mini'];
  for (const {name, device, viewport, perRow} of [
    {name: 'a phone in portrait', device: phone, viewport: phone.viewport, perRow: 2},
    {name: 'a tablet in portrait', device: tablet, viewport: {width: 768, height: 1024}, perRow: 4},
    {name: 'a tablet in landscape', device: tablet, viewport: {width: 1024, height: 768}, perRow: 5},
  ]) {
    test.describe('on ' + name, () => {
      // a touch screen like the device, in Chromium
      test.use({viewport, userAgent: device.userAgent, deviceScaleFactor: device.deviceScaleFactor, isMobile: true, hasTouch: true});

      test(`should show ${perRow} folders per row with sharp but not oversized covers`, async ({page}) => {
        const content = page.waitForResponse(res => isGalleryContent(new URL(res.url())));
        await page.goto('/gallery/');
        await content;
        const folders = page.locator('app-gallery-directory .photo-container');
        await expect(folders.nth(perRow)).toBeVisible(); // the root has more folders than fit into a row
        const tops = await folders.evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)));
        expect(tops.filter(top => top === tops[0]).length, 'folders in the first row').toBe(perRow);

        // the tiles are about 200 CSS px wide on all of these (2-2.6x screens): the 540 px thumbnail is sharp enough, 1080 is a waste
        const cover = page.locator('app-gallery-directory .photo-container .photo').first();
        await expect.poll(() => cover.evaluate(el => getComputedStyle(el).backgroundImage), {message: 'the cover thumbnail'})
          .toMatch(/\/540"\)$/);
      });
    });
  }

  test.describe('on a desktop', () => {
    test.use(desktopViewport({width: 1400, height: 800}));

    test('should follow the grid size of the folder', async ({page}) => {
      const content = page.waitForResponse(res => isGalleryContent(new URL(res.url())));
      await page.goto('/gallery/');
      await content;
      const tile = page.locator('app-gallery-directory .photo-container').first();
      const cover = page.locator('app-gallery-directory .photo-container .photo').first();
      const tileWidth = async (): Promise<number> => (await tile.boundingBox())?.width ?? 0;
      await expect(cover).toBeVisible();
      const mediumWidth = await tileWidth();

      // the menu lists the sizes from extra small to extra large
      const widths: number[] = [];
      for (let i = 0; i < 5; ++i) {
        await page.locator('app-gallery-navbar #button-grid-size').click();
        await page.locator('#grid-size-dropdown .sorting-grouping-item').nth(i).click();
        await page.locator('body').click({position: {x: 0, y: 0}});
        widths.push(await tileWidth());
      }
      expect(widths[2], 'medium is the default').toBeCloseTo(mediumWidth, 0);
      expect(widths, 'from extra small to extra large').toEqual([...widths].sort((a, b) => a - b));
      expect(new Set(widths).size, 'each size differs').toBe(5);
      // the bigger tiles of extra large (about 460 px) load a bigger cover than the 320 px one of medium (about 200 px)
      await expect.poll(() => cover.evaluate(el => getComputedStyle(el).backgroundImage), {message: 'the cover thumbnail'})
        .toMatch(/\/540"\)$/);
    });
  });
});
