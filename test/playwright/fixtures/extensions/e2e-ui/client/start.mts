// The eager module of the e2e extension: the app loads it when it starts (after the login, never on the login page),
// creates it and calls its onInit with the extension's context. It marks the page, so the tests can see that it ran and for whom,
// and suggests the extension's search term in the search box.
import type {ExtensionClientContext, ExtensionModule} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class Start implements ExtensionModule {
  onInit(context: ExtensionClientContext): void {
    document.documentElement.dataset['e2eUiStartedFor'] = context.user?.name;

    const keyword = 'e2e-similar:(';
    context.events.search.autoComplete.after(async ({input: [text], output}) =>
      text.current && keyword.startsWith(text.current)
        ? [...output, {value: keyword, queryHint: keyword, notSearchable: true}]
        : output);
  }
}
