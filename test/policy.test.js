'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { canCancel } = require('../src/policy');
const { ALL_STATUSES } = require('../src/statuses');

const HOUR_MS = 60 * 60 * 1000;
const now = new Date('2026-03-02T09:00:00.000Z');

function startsIn(hours, status = 'booked') {
  return { id: 'APT-1', status, start: new Date(now.getTime() + hours * HOUR_MS).toISOString() };
}

for (const offset of [-1, 0, 1]) {
  test(`booked cancellation at deadline ${offset} ms`, () => {
    const appointment = startsIn(2);
    const decision = canCancel(appointment, new Date(now.getTime() + offset));
    assert.equal(decision.deadline, now.toISOString());
    assert.equal(decision.allowed, offset <= 0);
    if (offset <= 0) {
      assert.equal(decision.reason, null);
      assert.equal(decision.reasonCode, null);
    } else {
      assert.equal(decision.reasonCode, 'cutoff_passed');
      assert.match(decision.reason, /2 hours/);
      assert.match(decision.reason, /call your dealer/);
    }
  });
}

test('allows booked cancellation five hours before start', () => {
  assert.deepEqual(canCancel(startsIn(5), now), {
    allowed: true,
    deadline: '2026-03-02T12:00:00.000Z',
    reason: null,
    reasonCode: null,
  });
});

for (const status of ALL_STATUSES.filter((status) => status !== 'booked')) {
  test(`refuses ${status} before and after the cutoff with status-specific guidance`, () => {
    for (const hours of [30, 1]) {
      const decision = canCancel(startsIn(hours, status), now);
      assert.equal(decision.allowed, false);
      assert.equal(decision.reasonCode, status);
      assert.match(decision.reason, /service advisor/);
      assert.match(decision.reason, new RegExp(status.replaceAll('_', '[ -]')));
      assert.doesNotMatch(decision.reason, /fee/i);
      if (status === 'checked_in') assert.match(decision.reason, /key drop/);
    }
  });
}

test('refuses unrecognized statuses rather than treating them as booked', () => {
  const decision = canCancel(startsIn(30, 'confirmed'), now);
  assert.equal(decision.allowed, false);
  assert.equal(decision.reasonCode, 'status_not_cancelable');
  assert.match(decision.reason, /contact your service advisor/);
});

test('deadline normalizes an offset timestamp to UTC', () => {
  const appointment = { status: 'booked', start: '2026-03-02T13:00:00-05:00' };
  assert.equal(canCancel(appointment, now).deadline, '2026-03-02T16:00:00.000Z');
});
