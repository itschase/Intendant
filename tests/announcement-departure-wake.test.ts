import { afterEach, expect, it, vi } from 'vitest';
import { createDepartureWakeScheduler } from '../worker/lib/announcement-departure-wake';

afterEach(() => vi.useRealTimers());

it('wakes for staggered departures independently without shortening either ban-correlation window', () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  const calls: number[] = [];
  const notify = createDepartureWakeScheduler(() => calls.push(Date.now()));

  notify(0);
  vi.advanceTimersByTime(15_000);
  notify(15_000);
  vi.advanceTimersByTime(15_099);
  expect(calls).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(calls).toEqual([30_100]);
  vi.advanceTimersByTime(14_999);
  expect(calls).toEqual([30_100]);
  vi.advanceTimersByTime(1);
  expect(calls).toEqual([30_100, 45_100]);
  expect(vi.getTimerCount()).toBe(0);
});

it('coalesces burst arrivals, rearms for an earlier eligible event and leaves no timers behind', () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  const dispatch = vi.fn();
  const notify = createDepartureWakeScheduler(dispatch);
  for (let i = 0; i < 200; i++) notify(0);
  expect(vi.getTimerCount()).toBe(1);

  vi.advanceTimersByTime(400);
  notify(-30_000);
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(99);
  expect(dispatch).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(dispatch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(29_600);
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
