import { describe, expect, it } from 'vitest';
import { resolveLocalScheduleTime, validateScheduleInstant } from '../shared/schedule-time';

describe('schedule time interpretation', () => {
  it('resolves local dates in the named timezone without offset guessing', () => {
    expect(resolveLocalScheduleTime('2099-04-01','18:30','Asia/Kolkata')).toEqual({
      kind:'unique',candidates:[{iso:'2099-04-01T13:00:00.000Z',offset:'UTC+05:30'}],
    });
    expect(resolveLocalScheduleTime('2099-02-29','12:30','UTC')).toEqual({kind:'invalid'});
    expect(resolveLocalScheduleTime('','12:30','UTC')).toEqual({kind:'empty'});
  });

  it('rejects a skipped hour, and returns both instances for ambiguous local times', () => {
    expect(resolveLocalScheduleTime('2099-03-08','02:30','America/New_York')).toEqual({kind:'nonexistent'});
    expect(resolveLocalScheduleTime('2099-11-01','01:30','America/New_York')).toEqual({
      kind:'ambiguous',candidates:[
        {iso:'2099-11-01T05:30:00.000Z',offset:'UTC−04:00'},
        {iso:'2099-11-01T06:30:00.000Z',offset:'UTC−05:00'},
      ],
    });
  });

  it('accepts only explicit valid future ISO timestamps and normalizes the offset to UTC', () => {
    const now=Date.parse('2099-11-01T05:30:00.000Z');
    expect(validateScheduleInstant('2099-11-01T01:30:00-04:00',now)).toEqual({ok:false,reason:'past'});
    expect(validateScheduleInstant('2099-11-01T01:30:00-05:00',now)).toEqual({ok:true,iso:'2099-11-01T06:30:00.000Z'});
    for (const value of ['2099-11-01T01:30','2099-11-01','2099-11-31T06:30:00Z','2099-11-01T24:00:00Z']) {
      expect(validateScheduleInstant(value,now)).toEqual({ok:false,reason:'invalid'});
    }
  });
});
