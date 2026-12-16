import {expect} from 'chai';
import {ExtensionEvent} from '../../../src/common/ExtensionEvent';
import {createExtensionDecorator} from '../../../src/common/ExtensionDecorator';

describe('ExtensionDecorator', () => {
  const events = {step: new ExtensionEvent<[number], string>()};
  const ExtensionDecorator = createExtensionDecorator(() => events);

  class App {
    public readonly steps: number[] = [];

    @ExtensionDecorator(e => e.step)
    public async step(n: number): Promise<string> {
      this.steps.push(n);
      return 'app ' + n;
    }
  }

  it('should run the method between the handlers, or skip it when a before handler answers', async () => {
    const app = new App();
    expect(await app.step(1)).to.equal('app 1');

    events.step.before(async ([n]) => [n + 1]);
    events.step.after(async ({input, output}) => output + ' after ' + input[0]);
    expect(await app.step(1)).to.equal('app 2 after 2');

    events.step.before(async (input, event) => {
      event.stopPropagation = input[0] > 10;
      return event.stopPropagation ? 'extension' : input;
    });
    expect(await app.step(20)).to.equal('extension');
    expect(app.steps).to.deep.equal([1, 2]);
  });
});
