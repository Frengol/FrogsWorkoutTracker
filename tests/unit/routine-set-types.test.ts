import { inheritLatestCompletedSetTypes } from '@/src/modules/routines/set-types';

describe('routine set type inheritance', () => {
  it('uses the saved routine sequence when the exercise has no completed history', () => {
    expect(
      inheritLatestCompletedSetTypes({
        routineSetTypes: ['warmup', 'normal', 'failure', 'normal'],
        latestCompletedSetTypes: [],
      }),
    ).toEqual(['warmup', 'normal', 'failure', 'normal']);
  });

  it('inherits only the configured number of working sets and removes a saved warmup when the latest execution has none', () => {
    expect(
      inheritLatestCompletedSetTypes({
        routineSetTypes: ['warmup', 'normal', 'normal', 'normal'],
        latestCompletedSetTypes: ['normal', 'failure', 'failure', 'normal', 'failure'],
      }),
    ).toEqual(['normal', 'failure', 'failure']);
  });

  it('copies every completed warmup even when the saved routine has none', () => {
    expect(
      inheritLatestCompletedSetTypes({
        routineSetTypes: ['normal', 'normal', 'normal'],
        latestCompletedSetTypes: ['warmup', 'warmup', 'normal', 'failure', 'failure'],
      }),
    ).toEqual(['warmup', 'warmup', 'normal', 'failure', 'failure']);
  });

  it('fills missing working positions with the corresponding saved routine types', () => {
    expect(
      inheritLatestCompletedSetTypes({
        routineSetTypes: ['warmup', 'normal', 'failure', 'normal'],
        latestCompletedSetTypes: ['warmup', 'normal', 'failure'],
      }),
    ).toEqual(['warmup', 'normal', 'failure', 'normal']);
  });

  it('normalizes legacy working types and keeps later warmups in their recorded order', () => {
    expect(
      inheritLatestCompletedSetTypes({
        routineSetTypes: ['failure', 'normal'],
        latestCompletedSetTypes: ['drop', 'warmup', 'assisted'],
      }),
    ).toEqual(['normal', 'warmup', 'normal']);
  });
});
