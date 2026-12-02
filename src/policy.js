'use strict';

const { STATUSES } = require('./statuses');

// Customers can cancel online until this many hours before the appointment starts.
const CANCEL_CUTOFF_HOURS = 2;

const HOUR_MS = 60 * 60 * 1000;

const STATUS_REFUSALS = {
  [STATUSES.CHECKED_IN]: 'This appointment is already checked in, including by key drop. Please contact your service advisor to request a change.',
  [STATUSES.IN_SERVICE]: 'This appointment is already in service and cannot be canceled online. Please contact your service advisor to discuss your service.',
  [STATUSES.READY_FOR_PICKUP]: 'This appointment is ready for pickup and cannot be canceled online. Please contact your service advisor to arrange pickup.',
  [STATUSES.COMPLETED]: 'This appointment is completed and cannot be canceled. Please contact your service advisor if you need help with your service.',
  [STATUSES.CANCELED]: 'This appointment is already canceled. No further cancellation is needed. Please contact your service advisor if you need to book again.',
  [STATUSES.NO_SHOW]: 'This appointment is marked as a no-show and cannot be canceled. Please contact your service advisor to reschedule or correct its status.',
};

function cancelCutoff(appointment) {
  return new Date(Date.parse(appointment.start) - CANCEL_CUTOFF_HOURS * HOUR_MS);
}

function canCancel(appointment, now = new Date()) {
  const deadline = cancelCutoff(appointment).toISOString();
  if (appointment.status !== STATUSES.BOOKED) {
    const knownStatus = Object.hasOwn(STATUS_REFUSALS, appointment.status);
    return {
      allowed: false,
      deadline,
      reason: knownStatus
        ? STATUS_REFUSALS[appointment.status]
        : 'This appointment cannot be canceled online in its current status. Please contact your service advisor to request a change.',
      reasonCode: knownStatus ? appointment.status : 'status_not_cancelable',
    };
  }
  if (now.getTime() > Date.parse(deadline)) {
    return {
      allowed: false,
      deadline,
      reason: `Appointments can't be canceled online less than ${CANCEL_CUTOFF_HOURS} hours before the start time. Please call your dealer and speak with your service advisor to request a change.`,
      reasonCode: 'cutoff_passed',
    };
  }
  return { allowed: true, deadline, reason: null, reasonCode: null };
}

module.exports = { CANCEL_CUTOFF_HOURS, cancelCutoff, canCancel };
