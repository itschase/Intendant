import { expect, it, vi } from 'vitest';
import { createAnnouncementDispatchWake } from '../worker/lib/announcement-dispatch-wake';

it('does not add a third pass for a saturated backlog alone', async () => {
  const tick = vi.fn(async () => true);
  await createAnnouncementDispatchWake(tick)();
  expect(tick).toHaveBeenCalledTimes(2);
});

it('coalesces wake signals during the second pass into one non-overlapping final pass', async () => {
  let completeSecond!: (saturated: boolean) => void;
  let enterSecond!: () => void;
  let completeLast!: (saturated: boolean) => void;
  let enterLast!: () => void;
  const secondEntered = new Promise<void>(resolve => { enterSecond = resolve; });
  const lastEntered = new Promise<void>(resolve => { enterLast = resolve; });
  const tick = vi.fn<() => Promise<boolean>>()
    .mockResolvedValue(true)
    .mockImplementationOnce(async () => true)
    .mockImplementationOnce(() => new Promise<boolean>(resolve => { completeSecond = resolve; enterSecond(); }))
    .mockImplementationOnce(() => new Promise<boolean>(resolve => { completeLast = resolve; enterLast(); }));
  const request = createAnnouncementDispatchWake(tick);
  const first = request();
  await secondEntered;
  expect(request()).toBe(first);
  expect(request()).toBe(first);
  expect(tick).toHaveBeenCalledTimes(2);
  completeSecond(false);
  expect(await Promise.race([lastEntered.then(() => 'third'), first.then(() => 'finished')])).toBe('third');
  expect(request()).toBe(first);
  expect(tick).toHaveBeenCalledTimes(3);
  completeLast(true);
  await first;
  expect(tick).toHaveBeenCalledTimes(3);
});
