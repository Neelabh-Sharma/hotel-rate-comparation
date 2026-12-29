import type { Scenario, Supplier } from '../shared/contracts';

export const modes = ['normal', 'low', 'high', 'fail', 'empty', 'slow', 'flaky'] as const;
export type Mode = (typeof modes)[number];

const scenarios: Record<Scenario, [Mode, Mode]> = {
  normal: ['normal', 'normal'],
  'a-cheaper': ['low', 'high'],
  'b-cheaper': ['high', 'low'],
  tie: ['low', 'low'],
  'a-fails': ['fail', 'normal'],
  'both-fail': ['fail', 'fail'],
  'a-empty': ['empty', 'normal'],
  'both-empty': ['empty', 'empty'],
  'a-slow': ['slow', 'normal'],
  'a-retries': ['flaky', 'high'],
  'both-slow': ['slow', 'slow'],
};

export function modeFor(scenario: Scenario, supplier: Supplier): Mode {
  return scenarios[scenario][supplier === 'A' ? 0 : 1];
}
