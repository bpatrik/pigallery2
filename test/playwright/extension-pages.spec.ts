// The pages of extensions and their tabs (#1318), with the e2e extension of test/playwright/fixtures/extensions/e2e-ui:
// 'timeline' (for users) has a tab, its year is in the url; 'admin-page' (for admins) has none.
import {expect, Page, test} from '@playwright/test';
import {asNormalUser, clickNavbarTab, desktopViewport, expectNavbar, expectNoHorizontalScroll, NORMAL_USER, notLoggedIn} from './helpers';

const PAGE = '/ext/e2e-ui/timeline';
const TAB = 'E2E timeline';

const timeline = (page: Page) => page.locator('app-frame e2e-ui-timeline-page');
const year = (page: Page) => timeline(page).locator('.year');
const tab = (page: Page) => page.locator('app-frame nav ul.navbar-nav.mb-0 .nav-link').filter({hasText: TAB});
const notFound = (page: Page) => page.locator('app-not-found');

test.describe('Extension pages', () => {

  test('Extension page should look right', {tag: '@sanity'}, async ({page}) => {
    await page.goto(PAGE);
    await expect(year(page)).toHaveText('Year 2024');
    await expect.soft(page).toHaveTitle(new RegExp(TAB));
    await expectNavbar(page, {tabs: ['Gallery', 'Albums', 'Faces', TAB], search: false, share: false, admin: true});
    await expectNoHorizontalScroll(page, 'extension page');
  });

  test('User should open the page from the navbar, change its year, go back and reload', async ({page}) => {
    await page.goto('/albums');
    await clickNavbarTab(page, TAB);
    await expect(page).toHaveURL(PAGE);
    await expect(year(page)).toHaveText('Year 2024');
    await expect(tab(page)).toHaveClass(/active/);

    await timeline(page).getByRole('button', {name: 'Previous year'}).click();
    await expect(year(page)).toHaveText('Year 2023');
    // the same element
    await expect(timeline(page).locator('.changes')).toHaveText('Changes 2');
    await expect(page).toHaveURL(PAGE + '?year=2023');
    await expect(tab(page)).toHaveClass(/active/);

    await page.reload();
    await expect(year(page)).toHaveText('Year 2023');

    await page.goBack();
    await expect(year(page)).toHaveText('Year 2024');
    await page.goBack();
    await expect(page).toHaveURL('/albums');
    await expect(timeline(page)).toHaveCount(0);
  });

  test.describe('on a phone', () => {
    test.use({viewport: {width: 412, height: 839}});

    test('User should open the page from the menu', async ({page}) => {
      await page.goto('/albums');
      await clickNavbarTab(page, TAB);
      await expect(year(page)).toHaveText('Year 2024');
      await expect(page).toHaveURL(PAGE);
    });
  });

  test('A failing page should show an error and leave the navbar usable', async ({page}) => {
    await page.goto(PAGE + '?fail=1');
    await expect(page.locator('app-extension-element .alert-danger')).toBeVisible();
    await clickNavbarTab(page, 'Albums');
    await expect(page).toHaveURL('/albums');
  });

  test('An unknown page should be "not found"', async ({page}) => {
    for (const url of ['/ext/e2e-ui/unknown', '/ext/unknown/timeline', '/ext/' + encodeURIComponent('Árvíz (tűrő)') + '/timeline']) {
      await page.goto(url);
      await expect(notFound(page), url).toBeVisible();
    }
  });

  test('Admin should open the page for admins', async ({page}) => {
    await page.goto('/ext/e2e-ui/admin-page');
    await expect(timeline(page)).toBeVisible();
  });

  test.describe('normal user', () => {
    test.use({...asNormalUser, ...desktopViewport({width: 1280, height: 720})});

    test('User should not find the page for admins', async ({page}) => {
      await page.goto('/ext/e2e-ui/admin-page');
      await expect(notFound(page)).toBeVisible();
      await page.goto('/gallery');
      await expect(page.locator('app-frame nav ul.navbar-nav.mb-0 .nav-link')).toHaveText(['Gallery', 'Albums', 'Faces', TAB]);
    });
  });

  test.describe('logged out', () => {
    test.use(notLoggedIn);

    test('User should get to the page after the login', async ({page}) => {
      await page.goto(PAGE + '?year=2020');
      await page.locator('#username').fill(NORMAL_USER.name);
      await page.locator('#password').fill(NORMAL_USER.password);
      await page.locator('.col-sm-12 > .btn').click();
      await expect(year(page)).toHaveText('Year 2020');
      await expect(page).toHaveURL(PAGE + '?year=2020');
      await expect(tab(page)).toBeVisible();
    });
  });
});
