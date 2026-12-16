// The eager module of the e2e extension: the app loads it when it starts (after the login, never on the login page),
// creates it and calls its onInit with the extension's context. It marks the page, so the tests can see that it ran and for whom,
// and suggests the values of the extension's search keyword 'e2e-similar' (server.ts).
import type {ExtensionClientContext, ExtensionModule} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

const KEYWORD = 'e2e-similar:';

export default class Start implements ExtensionModule {
  onInit(context: ExtensionClientContext): void {
    document.documentElement.dataset['e2eUiStartedFor'] = context.user?.name;

    context.events.search.autoComplete.after(async ({input: [box], output}) => {
      if (!box.current.startsWith(KEYWORD)) {
        return output;
      }
      const typed = box.current.slice(KEYWORD.length).replace(/^["(]/, '');
      return {
        ...output,
        more: output.more.then(async items => items.concat(
          (await context.api.getJson<string[]>('/similar-suggestions', {q: typed}))
            .map(value => ({value, queryHint: KEYWORD + (value.includes(' ') ? '(' + value + ')' : value)}))))
      };
    });
  }
}
