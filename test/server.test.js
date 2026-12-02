'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../src/server');
const { createStore } = require('../src/store');
const { ALL_STATUSES } = require('../src/statuses');

const fixedNow = new Date('2026-03-02T09:15:00.000Z');

async function withServer(fn, options = {}) {
  const server = createServer(createStore({ now: () => fixedNow, ...options }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('lists appointments in start-time order', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/appointments`);
    assert.equal(res.status, 200);
    const { appointments } = await res.json();
    assert.equal(appointments.length, 5);
    const starts = appointments.map((a) => Date.parse(a.start));
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
    for (const appointment of appointments) {
      const detail = await fetch(`${base}/api/appointments/${appointment.id}`);
      assert.deepEqual(await detail.json(), appointment);
      assert.deepEqual(Object.keys(appointment.cancellation).sort(), ['allowed', 'deadline', 'reason', 'reasonCode']);
      assert.equal(Date.parse(appointment.cancellation.deadline), Date.parse(appointment.start) - 2 * 60 * 60 * 1000);
    }
  });
});

test('cancels a booked appointment before the cutoff', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/appointments/APT-1001/cancel`, { method: 'POST' });
    assert.equal(res.status, 200);
    const appointment = await res.json();
    assert.equal(appointment.status, 'canceled');
    assert.equal(appointment.canceledAt, fixedNow.toISOString());
    assert.equal(appointment.cancellation.allowed, false);
    assert.equal(appointment.cancellation.reasonCode, 'canceled');
    const detail = await fetch(`${base}/api/appointments/APT-1001`);
    assert.deepEqual(await detail.json(), appointment);
    const repeat = await fetch(`${base}/api/appointments/APT-1001/cancel`, { method: 'POST' });
    assert.equal(repeat.status, 409);
    assert.deepEqual(await repeat.json(), {
      error: appointment.cancellation.reason,
      cancellation: appointment.cancellation,
    });
    const unchanged = await fetch(`${base}/api/appointments/APT-1001`);
    assert.deepEqual(await unchanged.json(), appointment);
  });
});

for (const offset of [-1, 0, 1]) {
  test(`GET and POST agree at the cancellation deadline ${offset} ms`, async () => {
    const deadline = '2026-03-02T09:15:00.000Z';
    const appointment = { id: 'APT-1', start: '2026-03-02T11:15:00.000Z', status: 'booked' };
    await withServer(async (base) => {
      const list = await (await fetch(`${base}/api/appointments`)).json();
      const before = await (await fetch(`${base}/api/appointments/APT-1`)).json();
      assert.deepEqual(list.appointments, [before]);
      assert.equal(before.cancellation.allowed, offset <= 0);
      assert.equal(before.cancellation.deadline, deadline);
      const res = await fetch(`${base}/api/appointments/APT-1/cancel`, { method: 'POST' });
      assert.equal(res.status, offset <= 0 ? 200 : 409);
      const body = await res.json();
      if (offset <= 0) {
        assert.equal(body.status, 'canceled');
        assert.equal(body.cancellation.reasonCode, 'canceled');
        assert.equal(body.cancellation.deadline, deadline);
      } else {
        assert.deepEqual(body, { error: before.cancellation.reason, cancellation: before.cancellation });
        const after = await (await fetch(`${base}/api/appointments/APT-1`)).json();
        assert.deepEqual(after, before);
      }
    }, { appointments: [appointment], now: () => new Date(fixedNow.getTime() + offset) });
  });
}

for (const status of ALL_STATUSES.filter((status) => status !== 'booked')) {
  test(`GET and POST refuse ${status} more than 24 hours before start without mutating history`, async () => {
    const appointment = {
      id: 'APT-1',
      start: '2026-03-04T11:15:00.000Z',
      status,
      checkedInAt: '2026-03-02T08:00:00.000Z',
      ...(status === 'canceled' ? { canceledAt: '2026-03-01T10:00:00.000Z' } : {}),
    };
    await withServer(async (base) => {
      const before = await (await fetch(`${base}/api/appointments/APT-1`)).json();
      const list = await (await fetch(`${base}/api/appointments`)).json();
      assert.deepEqual(list.appointments, [before]);
      const { cancellation, ...original } = before;
      assert.deepEqual(original, appointment);
      assert.equal(cancellation.allowed, false);
      assert.equal(cancellation.reasonCode, status);
      assert.match(cancellation.reason, /service advisor/);
      const res = await fetch(`${base}/api/appointments/APT-1/cancel`, { method: 'POST' });
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), { error: cancellation.reason, cancellation });
      const after = await (await fetch(`${base}/api/appointments/APT-1`)).json();
      assert.deepEqual(after, before);
      assert.deepEqual(appointment, original);
    }, { appointments: [appointment] });
  });
}

test('reevaluates metadata and enforcement when the clock crosses the deadline', async () => {
  let time = new Date(fixedNow);
  await withServer(async (base) => {
    const eligible = await (await fetch(`${base}/api/appointments/APT-1`)).json();
    assert.equal(eligible.cancellation.allowed, true);
    time = new Date(time.getTime() + 1);
    const expired = await (await fetch(`${base}/api/appointments/APT-1`)).json();
    assert.equal(expired.cancellation.allowed, false);
    const res = await fetch(`${base}/api/appointments/APT-1/cancel`, { method: 'POST' });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: expired.cancellation.reason, cancellation: expired.cancellation });
  }, {
    appointments: [{ id: 'APT-1', start: '2026-03-02T11:15:00.000Z', status: 'booked' }],
    now: () => time,
  });
});

test('returns 404 for an unknown appointment', async () => {
  await withServer(async (base) => {
    for (const [path, method] of [['APT-9999', 'GET'], ['APT-9999/cancel', 'POST']]) {
      const res = await fetch(`${base}/api/appointments/${path}`, { method });
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), { error: 'Appointment APT-9999 was not found.' });
    }
  });
});
