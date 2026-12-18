import {expect, Page, test} from '@playwright/test';
import {ACCENTED_DIR, expectApiOk, expectLightboxPhoto, expectNoHorizontalScroll, expectVisiblePhotosLoaded, pressEnterLikeAPhoneKeyboard} from './helpers';

const SEARCH_KEYWORD = 104; // SearchQueryTypes.keyword
const EXACT_MATCH = 1; // TextSearchQueryMatchTypes.exact_match
const SEARCH_DIRECTORY = 102; // SearchQueryTypes.directory
const GLOB_MATCH = 3; // TextSearchQueryMatchTypes.globMatch

test.describe('Search', () => {
  test('Search builder should propagate to search bar', async ({page}) => {
    await page.goto('/gallery/');
    await expect(page.locator('.mb-0 > :nth-child(1) > .nav-link')).toContainText('Gallery');

    const searchBar = page.locator('app-gallery-search .search-text');
    const builderText = page.locator('app-gallery-search-query-builder app-gallery-search-field-base input.search-text');
    await searchBar.fill('a and b');
    await page.locator('app-gallery-search ng-icon[name="ionChevronDownOutline"]').click();
    await expect(builderText).toHaveValue('a and b');
    await page.locator('app-gallery-search-query-entry .delete-button').last().click();
    await expect(builderText).toHaveValue('a');
    await page.locator('modal-container .btn-close').click();
    await expect(searchBar).toHaveValue('a');
  });

  test('Search builder should keep the typed text with its empty brackets', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    const builder = page.locator('app-gallery-search-query-builder');
    const builderText = builder.locator('app-gallery-search-field-base input.search-text').first();
    const openBuilder = page.locator('app-gallery-search ng-icon[name="ionChevronDownOutline"]');
    await searchBar.fill('abb and ()');
    await openBuilder.click();
    await expect(builder.locator('app-gallery-search-query-entry')).toHaveCount(1);
    await expect(builderText).toHaveValue('abb and ()');

    // the brackets can be filled later, and the search bar follows
    await builderText.fill('abb and (cat or ())');
    await page.locator('modal-container .btn-close').click();
    await expect(page.locator('modal-container')).toHaveCount(0);
    await expect(searchBar).toHaveValue('abb and (cat or ())');
    await openBuilder.click();
    await expect(builder.locator('.delete-button')).not.toHaveCount(0);
    await expect(builderText).toHaveValue('abb and (cat or ())');
  });

  test('Search should find the photos of a typed text with accents', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    await searchBar.fill('űáéú őóüö');
    const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
    await searchBar.press('Enter');
    await expectApiOk(await search, 'the search');

    await expect(page).toHaveURL(/\/search\//);
    await expect(searchBar).toHaveValue('űáéú őóüö');
    // the photos of the folder with accents in its name, also of its subfolder
    for (const name of ['IMG_8943.jpg', 'IMG_9697.jpg', 'IMG_8824.jpg']) {
      await expect(page.locator(`.photo-link > img[alt="${name}"]`)).toBeVisible();
    }
    await expectVisiblePhotosLoaded(page);
  });

  // CUJ 21: the autocomplete of the search bar
  test('Search should suggest a keyword while typing and search for the picked suggestion', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    const autocomplete = page.locator('app-gallery-search .autocomplete-list');
    const suggestions = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/autocomplete/'));
    // typed key by key: the suggestions follow the keyup
    await searchBar.pressSequentially('Berk');
    await expectApiOk(await suggestions, 'the autocomplete');
    await expect(searchBar).toHaveAttribute('aria-expanded', 'true');
    const berkley = autocomplete.getByRole('option').filter({hasText: 'Berkley'});
    await expect(berkley.first()).toBeVisible();

    const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
    // clicking a suggestion fills the search bar and searches for it (the arrow of the suggestion only fills it)
    await berkley.first().click();
    await expect(searchBar).toHaveValue(/Berkley/);
    await expectApiOk(await search, 'the search');
    await expect(page).toHaveURL(/\/search\//);
    await expect(page.locator('.photo-link > img[alt="IMG_5910.jpg"]')).toBeVisible();
    await expect(autocomplete).toHaveCount(0);
  });

  test('Search should find only the videos or only the photos', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    await searchBar.pressSequentially('type:');
    const options = page.locator('app-gallery-search .autocomplete-list').getByRole('option');
    await expect(options).toHaveText([/type:photo/, /type:video/]);
    await options.filter({hasText: 'type:video'}).click();
    await expect(searchBar).toHaveValue('type:video');
    await searchBar.press('Enter');
    await expect(page).toHaveURL(/\/search\//);
    const media = page.locator('.photo-link > img');
    await expect(page.locator('.photo-link > img[alt="bunny.mp4"]')).toBeVisible();
    await expect(page.locator('.photo-link > img[alt$=".jpg"]')).toHaveCount(0);

    // switch to the photos in the query builder
    await page.locator('app-gallery-search ng-icon[name="ionChevronDownOutline"]').click();
    const type = page.locator('app-gallery-search-query-builder select[title="Type"]');
    await expect(type.locator('option:checked')).toHaveText('Video');
    await type.selectOption('Photo');
    await expect(page.locator('app-gallery-search-query-builder input.search-text').first()).toHaveValue('type:photo');
    await page.locator('modal-container .btn-close').click();
    await searchBar.press('Enter');
    await expect(page.locator('.photo-link > img[alt="bunny.mp4"]')).toHaveCount(0);
    await expect(media.first()).toBeVisible();
  });

  // some phone keyboards (e.g. Samsung's) only send input events, or their keyup comes before the text changes
  test('Search should suggest while a keyboard types without key events', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    const suggestions = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/autocomplete/'));
    // fill() sends one input event and no keydown or keyup
    await searchBar.fill('Berk');
    await expectApiOk(await suggestions, 'the autocomplete');
    await expect(page.locator('app-gallery-search .autocomplete-list').getByRole('option').filter({hasText: 'Berkley'}).first()).toBeVisible();
  });

  test('Search should show the end of the text after the right arrow takes a suggestion', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    // longer than the search bar
    await searchBar.fill('a and b and c and d and e and f and g and h and i and j and k and l and m and n and o and p and q and ');
    const suggestions = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/autocomplete/'));
    await searchBar.pressSequentially('Berk');
    await expectApiOk(await suggestions, 'the autocomplete');
    await expect(page.locator('app-gallery-search .autocomplete-list').getByRole('option').first()).toBeVisible();

    // picks the first suggestion and takes it
    await searchBar.press('ArrowDown');
    await searchBar.press('ArrowRight');
    await expect(searchBar).toHaveValue(/ and [a-z]+:"Berke?ley"$/);
    // the cursor is at the end of the taken suggestion, and the field scrolled there
    await expect.poll(() => searchBar.evaluate((el: HTMLInputElement) => ({
      cursorAtEnd: el.selectionStart === el.value.length,
      scrolledToEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
    }))).toEqual({cursorAtEnd: true, scrolledToEnd: true});
  });

  test('Search should suggest for a word typed in the middle of the text', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    await searchBar.fill('(  and big_ben)');
    // right after the bracket
    await searchBar.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 1));
    const suggestions = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/autocomplete/'));
    await searchBar.pressSequentially('Berk');
    await expectApiOk(await suggestions, 'the autocomplete');
    await expect(page.locator('app-gallery-search .autocomplete-list').getByRole('option').first()).toBeVisible();

    await searchBar.press('ArrowDown');
    await searchBar.press('ArrowRight');
    await expect(searchBar).toHaveValue(/^\([a-z]+:"Berke?ley" {2}and big_ben\)$/);
    // the cursor is right after the taken suggestion
    expect(await searchBar.evaluate((el: HTMLInputElement) => el.value.substring(0, el.selectionStart ?? 0))).toMatch(/"$/);
  });

  test('Search should only fill in a suggestion with its insert arrow', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    const suggestions = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/autocomplete/'));
    await searchBar.pressSequentially('Berk');
    await expectApiOk(await suggestions, 'the autocomplete');
    const berkley = page.locator('app-gallery-search .autocomplete-list').getByRole('option').filter({hasText: 'Berkley'}).first();
    // the arrow shows on the hovered suggestion
    await berkley.hover();
    await berkley.getByTitle('Insert').click();

    await expect(searchBar).toHaveValue(/Berkley/);
    await expect(page).toHaveURL(/\/gallery\/?$/);
  });

  test('Search should do nothing on Enter in an empty search bar', async ({page}) => {
    await page.goto('/gallery/');
    const searchBar = page.locator('app-gallery-search .search-text');
    await searchBar.fill('   ');
    await searchBar.press('Enter');
    await page.locator('app-gallery-search button[type="submit"]').click();

    // the folder stays open
    await expect(page.locator('app-gallery-directory').first()).toBeVisible();
    await expect(page).toHaveURL(/\/gallery\/?$/);
  });

  test('Search bar should clear when the gallery leaves the search', async ({page}) => {
    await page.goto('/search/big_ben');
    const searchBar = page.locator('app-gallery-search .search-text');
    await expect(searchBar).toHaveValue('big_ben');

    await page.locator('.navbar .nav-link').filter({hasText: 'Gallery'}).click();
    await expect(page).toHaveURL(/\/gallery\/?$/);
    await expect(searchBar).toHaveValue('');

    await page.goBack();
    await expect(searchBar).toHaveValue('big_ben');
  });

  test('Search dialog should suggest only the values of the type of a row', async ({page}) => {
    await page.goto('/gallery/');
    await page.locator('app-gallery-search ng-icon[name="ionChevronDownOutline"]').click();
    const row = page.locator('modal-container app-gallery-search-query-entry').first();
    await row.locator('select').first().selectOption({label: 'Keyword'});
    const text = row.locator('input[type="text"]');
    const suggestions = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/autocomplete/'));
    await text.pressSequentially('Berk');
    const response = await suggestions;
    await expectApiOk(response, 'the autocomplete');
    expect(new URL(response.url()).searchParams.get('type')).toBe(String(SEARCH_KEYWORD));

    const options = row.locator('.autocomplete-list').getByRole('option');
    // the keyword, not the place Berkeley
    await expect(options).toHaveText(['Berkley']);
    await text.press('ArrowDown');
    await text.press('Enter');

    await expect(text).toHaveValue('Berkley');
    await expect(options).toHaveCount(0);
    // Enter took the suggestion and did not search
    await expect(page.locator('modal-container')).toHaveCount(1);
    await expect(page.locator('modal-container app-gallery-search-field-base input.search-text')).toHaveValue(/keyword:.*Berkley/);
  });

  test('Search dialog should search on Enter and close', async ({page}) => {
    await page.goto('/gallery/');
    await page.locator('app-gallery-search ng-icon[name="ionChevronDownOutline"]').click();
    const builderText = page.locator('modal-container app-gallery-search-field-base input.search-text');
    await builderText.fill('big_ben');
    const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
    await builderText.press('Enter');
    await expectApiOk(await search, 'the search');

    await expect(page.locator('.photo-link > img[alt="big_ben.jpg"]')).toBeVisible();
    // like its Search button
    await expect(page.locator('modal-container')).toHaveCount(0);
  });

  // Android keyboards often send Enter as an unidentified key (229) that no keydown.enter handler sees
  test.describe('Enter key of a phone keyboard', () => {
    test('should search from the search bar', async ({page}) => {
      await page.goto('/gallery/');
      const searchBar = page.locator('app-gallery-search .search-text');
      // the keyboard shows a search key
      await expect.soft(searchBar).toHaveAttribute('enterkeyhint', 'search');
      await searchBar.fill('big_ben');
      const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
      await pressEnterLikeAPhoneKeyboard(searchBar);
      await expectApiOk(await search, 'the search');

      await expect(page).toHaveURL(/\/search\//);
      await expect(page.locator('.photo-link > img[alt="big_ben.jpg"]')).toBeVisible();
    });

    test('should search from the search dialog and close it', async ({page}) => {
      await page.goto('/gallery/');
      await page.locator('app-gallery-search ng-icon[name="ionChevronDownOutline"]').click();
      const builderText = page.locator('modal-container app-gallery-search-field-base input.search-text');
      await expect.soft(builderText).toHaveAttribute('enterkeyhint', 'search');
      await builderText.fill('big_ben');
      const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
      await pressEnterLikeAPhoneKeyboard(builderText);
      await expectApiOk(await search, 'the search');

      // the typed query, not an emptied one
      await expect(page.locator('.photo-link > img[alt="big_ben.jpg"]')).toBeVisible();
      await expect(page.locator('modal-container')).toHaveCount(0);
    });
  });

  test('Search deep link with a photo should open the lightbox on that photo', async ({page}) => {
    const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
    // accents in the search text and in the folder of the photo: the link has to encode both.
    // In search results the photo is identified with its folder (QueryService.getMediaStringId).
    await page.goto('/search/' + encodeURIComponent('űáéú őóüö') + '?p=' + encodeURIComponent(ACCENTED_DIR + '/IMG_8943.jpg'));
    await expectApiOk(await search, 'the search');

    await expectLightboxPhoto(page, 'IMG_8943.jpg');
    // not the fallback to the first photo of a stale link
    await expect(page.locator('app-toast-card')).toHaveCount(0);
    await expect(page.locator('app-lightbox-controls #rightArrow')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('app-gallery-lightbox-media img')).toHaveCount(0);
    // back on the results of the same search
    await expect(page).toHaveURL(url => decodeURIComponent(url.pathname) === '/search/űáéú őóüö' && !url.searchParams.has('p'));
    await expect(page.locator('.photo-link > img[alt="IMG_8943.jpg"]')).toBeInViewport();
  });

  test.describe('Malformed search link', () => {
    /**
     * The search bar still works after a broken link: a new search shows its results.
     */
    const expectSearchBarWorks = async (page: Page): Promise<void> => {
      const searchBar = page.locator('app-gallery-search .search-text');
      await searchBar.fill('big_ben');
      const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
      await searchBar.press('Enter');
      await expectApiOk(await search, 'the search');
      await expect(page.locator('.photo-link > img[alt="big_ben.jpg"]')).toBeVisible();
      await expect(page.locator('app-gallery .alert-danger')).toHaveCount(0);
    };

    test('should search for a link that is not a query object as text', async ({page}) => {
      const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
      // broken JSON: "{"
      await page.goto('/search/%7B');
      await expectApiOk(await search, 'the search');

      await expect(page.locator('app-gallery-search .search-text')).toHaveValue('{');
      await expect(page.getByText('Something went spectacularly wrong')).toHaveCount(0);
      await expect(page.locator('app-gallery .alert-danger')).toHaveCount(0);
      await expectSearchBarWorks(page);
    });

    test('should tell that the link is broken for an unknown search type, and keep the search bar working', async ({page}) => {
      await page.goto('/search/' + encodeURIComponent(JSON.stringify({t: 999, v: 'x'})));

      await expect(page.locator('app-gallery').getByText('This search link is broken')).toBeVisible();
      await expect(page.getByText('Something went spectacularly wrong')).toHaveCount(0);
      await expectSearchBarWorks(page);
    });
  });

  // Sanity check: what a user notices right away when opening search results. Soft checks, so one failure does not hide the others.
  test('Search should group by directory in tree order and link the directories', async ({page}) => {
    // the flattened accented folder: the media of the folder and of its subfolder
    const query = {type: SEARCH_DIRECTORY, value: ACCENTED_DIR + '/*', matchType: GLOB_MATCH};
    const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
    await page.goto('/search/' + encodeURIComponent(JSON.stringify(query)));
    await expectApiOk(await search, 'the search');

    // the grouping follows the sorting
    await page.locator('app-gallery-navbar #button-alignment').click();
    await page.locator('#sorting-dropdown .sorting-grouping-item').filter({hasText: 'directory'}).first().click();
    await page.locator('#sorting-dropdown .sorting-grouping-item').filter({hasText: 'ascending'}).first().click();
    await page.locator('body').click({position: {x: 0, y: 0}});

    // the whole path, the folder before its subfolder
    const headers = page.locator('app-gallery-grid .directory-link');
    await expect(headers).toHaveText([ACCENTED_DIR, ACCENTED_DIR + '/subdirectory']);
    await expect(headers.first()).toHaveAttribute('title', ACCENTED_DIR);
    // too long for the width of its photos: the start is cut, the end stays visible
    expect.soft(await headers.first().evaluate(el => el.scrollWidth > el.clientWidth), 'cut header').toBe(true);
    await expectNoHorizontalScroll(page, 'grouped by directory');

    await headers.last().click();
    await expect(page).toHaveURL(url => decodeURIComponent(url.pathname) === '/gallery/' + ACCENTED_DIR + '/subdirectory');
    await expect(page.locator('.photo-link > img[alt="IMG_8824.jpg"]')).toBeVisible();
  });

  test('Search results should look right', {tag: '@sanity'}, async ({page}) => {
    const query = {type: SEARCH_KEYWORD, value: 'Berkley', matchType: EXACT_MATCH};
    const search = page.waitForResponse(res => new URL(res.url()).pathname.startsWith('/pgapi/search/'));
    await page.goto('/search/' + encodeURIComponent(JSON.stringify(query)));
    await search;

    // the query is shown and the results render with loaded thumbnails
    await expect.soft(page.locator('app-gallery-search .search-text')).toHaveValue(/Berkley/);
    const squirrel = page.locator('.photo-link > img[alt="IMG_5910.jpg"]');
    await expect(squirrel).toBeVisible();
    await expectVisiblePhotosLoaded(page);
    await expectNoHorizontalScroll(page, 'search results');

    // opening a result shows it in the lightbox
    await squirrel.click();
    await expectLightboxPhoto(page, 'IMG_5910.jpg');
    await expectNoHorizontalScroll(page, 'lightbox');
  });

  test('Search builder should look right', {tag: '@sanity'}, async ({page}) => {
    await page.goto('/gallery/');
    await page.locator('app-gallery-search .search-text')
      .fill('rating>=3 and 2-of:(caption:sky position:Berkeley) and (keyword:Berkley or person:Alvin)');
    await page.locator('app-gallery-search ng-icon[name="ionChevronDownOutline"]').click();
    const body = page.locator('modal-container .modal-body');
    await expect(body.locator('app-gallery-search-query-entry').first()).toBeVisible();

    // every group (and, some of, or) is a box with its own add button
    const groups = body.locator('.query-group');
    await expect.soft(groups).toHaveCount(3);
    await expect.soft(body.locator('.query-group > .add-button')).toHaveCount(3);
    // the range shows both ends
    await expect.soft(body.locator('.query-range input')).toHaveCount(2);
    // the delete buttons are quiet (not filled red) and stay inside the dialog, on the first line of their row
    const deleteButtons = body.locator('.delete-button');
    await expect.soft(deleteButtons.first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const misplaced = await body.evaluate(b => {
      const box = b.getBoundingClientRect();
      return [...b.querySelectorAll('.delete-button')].filter(d => {
        const button = d.getBoundingClientRect();
        const row = d.parentElement!.getBoundingClientRect();
        return button.right > box.right + 1 || button.top - row.top > 8;
      }).length;
    });
    expect.soft(misplaced, 'delete buttons outside the dialog or below the first line of their row').toBe(0);
    await expectNoHorizontalScroll(page, 'search builder');
  });
});
