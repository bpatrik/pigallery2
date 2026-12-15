import {expect} from 'chai';
import {ExtensionEvent} from '../../../../../../src/backend/model/extension/events/ExtensionEvent';

describe('ExtensionEvent', () => {

  describe('input step', () => {
    let prepared: number;
    const event = (): ExtensionEvent<[{ id?: number }], void> =>
      new ExtensionEvent<[{ id?: number }], void>(async ([item]) => {
        prepared++;
        item.id = 7;
      });

    beforeEach(() => {
      prepared = 0;
    });

    it('should not run while no extension listens', async () => {
      const item: { id?: number } = {};
      await event().triggerBefore([item], {stopPropagation: false});
      expect(prepared).to.equal(0);
      expect(item.id).to.equal(undefined);
    });

    it('should give the handlers the prepared input, also an after handler alone', async () => {
      const e = event();
      const seen: (number | undefined)[] = [];
      e.after(async ({input}) => {
        seen.push(input[0].id);
      });
      const item: { id?: number } = {};
      const input = await e.triggerBefore([item], {stopPropagation: false}) as [{ id?: number }];
      await e.triggerAfter(input, undefined);
      expect(prepared).to.equal(1);
      expect(seen).to.deep.equal([7]);
    });
  });
});
