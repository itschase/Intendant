import { describe, expect, it } from 'vitest';
import { readRolePermissionDelta } from '../worker/lib/roles';

const field = (old_value: unknown, new_value: unknown) => ({ key: 'permissions', old_value, new_value });

describe('Discord role permission deltas', () => {
  it('names only changed direct grants and does not expand Administrator', () => {
    expect(readRolePermissionDelta(31, [field('9216', '1032'), { key: 'name', old_value: 'Ignore' }]))
      .toEqual({ granted: ['Administrator'], removed: ['Manage Messages'], otherBitsChanged: false });
    expect(readRolePermissionDelta(31, [field('0', String(1n << 60n))]))
      .toEqual({ granted: [], removed: [], otherBitsChanged: true });
  });

  it.each([
    undefined, null, {}, [], [null, { key: 'name' }], [{ key: 'permissions', new_value: '8' }],
    [field(0, '8')], [field('0', '-1')], [field('0', '0x08')], [field('0', '8'.repeat(33))], [field('8', '8')],
    [field('0', '8'), field('8', '0')], Array(65).fill(field('0', '8')),
  ].map(input => ({ input })))('omits incomplete, unchanged, oversized, or malformed input %#', ({ input }) => {
    expect(readRolePermissionDelta(31, input)).toBeUndefined();
  });

  it.each([13, 14, 15, 25, 30, 32])('omits unrelated event %d even if it contains a bitset', (event) => {
    expect(readRolePermissionDelta(event, [field('0', '8')])).toBeUndefined();
  });
});
