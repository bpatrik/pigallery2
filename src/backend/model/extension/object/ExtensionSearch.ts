import {IExtensionSearch, IExtensionSearchConverter} from '../IExtension';
import {ILogger} from '../../../Logger';
import {ExtensionResourceTracker} from './ExtensionResourceTracker';
import {extensionSearchKeywords} from '../events/ExtensionSearchKeywords';

export class ExtensionSearch implements IExtensionSearch {
  private readonly keywords: string[] = [];

  constructor(private readonly extLogger: ILogger,
              private readonly resources: ExtensionResourceTracker) {
  }

  addKeyword(keyword: string, convert: IExtensionSearchConverter): void {
    const error = extensionSearchKeywords.validate(keyword, convert);
    if (error) {
      this.extLogger.error(`Skipping search keyword ${String(keyword)}: ${error}`);
      return;
    }
    this.resources.track('search keyword ' + keyword, () => {
      extensionSearchKeywords.add(keyword, convert);
      this.keywords.push(keyword);
    }, () => {
      extensionSearchKeywords.remove(keyword, convert);
      const i = this.keywords.indexOf(keyword);
      if (i !== -1) {
        this.keywords.splice(i, 1);
      }
    });
  }

  /** The keywords of the extension, for the browser. */
  getKeywords(): string[] {
    return [...this.keywords];
  }
}
