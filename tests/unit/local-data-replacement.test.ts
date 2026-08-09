import {
  publishLocalDataReplacement,
  subscribeLocalDataReplacement,
} from '@/src/shared/runtime/local-data-replacement';

describe('local data replacement events', () => {
  it('notifies every active runtime consumer without letting one failure block the others', () => {
    const first = jest.fn(() => {
      throw new Error('consumer failed');
    });
    const second = jest.fn();
    const unsubscribeFirst = subscribeLocalDataReplacement(first);
    const unsubscribeSecond = subscribeLocalDataReplacement(second);

    expect(() => publishLocalDataReplacement({ source: 'backup_restore' })).not.toThrow();
    expect(first).toHaveBeenCalledWith({ source: 'backup_restore' });
    expect(second).toHaveBeenCalledWith({ source: 'backup_restore' });

    unsubscribeFirst();
    unsubscribeSecond();
    publishLocalDataReplacement({ source: 'local_reset' });

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
