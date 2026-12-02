# dealer-appointments-api

Service appointment API for the dealer network's customer-facing apps. It's the system of record for service appointments. [dealer-customer-portal](https://github.com/cherryjain-msft/dealer-customer-portal) reads and cancels appointments through it.

> Fictional demo service. Data is kept in memory and resets when the server restarts.

## Run it

Requires Node.js 20 or later. There are no dependencies to install.

```bash
npm start   # http://localhost:4000
npm test
```

Set `PORT` to use a different port.

Seed data belongs to the demo customer Jordan Lee. Start times are generated relative to the current time so the cancellation rules can be exercised at any time of day.

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check. |
| GET | `/api/appointments` | The customer's appointments, sorted by start time. |
| GET | `/api/appointments/:id` | One appointment. |
| POST | `/api/appointments/:id/cancel` | Cancel an appointment. |

Errors retain the JSON field `{ "error": "message" }`. A cancellation refusal also
includes the same `cancellation` metadata as the appointment.

| Status | When |
| --- | --- |
| 404 | The appointment doesn't exist. |
| 409 | The appointment can't be canceled. The message explains why. |

## Cancellation rules

Only **booked** appointments can be canceled online, up to and including exactly
**2 hours** before the appointment start time. One millisecond after that deadline,
the API returns `409` and directs the customer to call their dealer/service advisor.
Checked-in appointments (including key drop) cannot be canceled online, regardless
of start time; customers must contact their service advisor to request a change.
All other non-booked statuses are also refused with status-specific guidance.
There are no cancellation or no-show fees.

The cutoff is `CANCEL_CUTOFF_HOURS` in `src/policy.js`.

### Cancellation contract

Each appointment in list/detail responses and a successful cancellation response
includes this additive object; existing appointment fields are unchanged:

```json
{
  "cancellation": {
    "allowed": true,
    "deadline": "2026-03-02T09:00:00.000Z",
    "reason": null,
    "reasonCode": null
  }
}
```

`deadline` is always the appointment start minus 2 hours, serialized as a UTC ISO
timestamp with milliseconds, even for non-booked appointments. `allowed` is the
server's current decision, not a guarantee that a later cancellation will succeed.
The portal should use this decision and display the deadline in the customer's
local time instead of independently calculating policy.

When refused, `reason` is actionable customer-facing text and `reasonCode` is
`cutoff_passed`, `checked_in`, `in_service`, `ready_for_pickup`, `completed`,
`canceled`, `no_show`, or `status_not_cancelable` for an unrecognized status.
Status refusals take precedence over cutoff refusals. Eligible appointments have
null reason and code.

A refused POST returns `409` with `{ "error": "<reason>", "cancellation": { ... } }`;
`error` equals `cancellation.reason`. A successful POST returns the appointment
with canonical `status: "canceled"`, `canceledAt`, and updated cancellation
metadata (`allowed: false`, `reasonCode: "canceled"`). Repeated cancellations
return `409` and preserve the original `canceledAt`. Unknown IDs still return
`404` with only the existing `error` field. Existing appointment history is not
rewritten.

Deploy this API contract before the coordinated customer portal and help-center
updates so the portal can consume server-authoritative metadata.

## Appointment statuses

`booked`, `checked_in`, `in_service`, `ready_for_pickup`, `completed`, `canceled` and `no_show`. See `src/statuses.js`.

## Scope

Authentication is out of scope for this demo. Every request acts as Jordan Lee.

## Related repositories

- [dealer-customer-portal](https://github.com/cherryjain-msft/dealer-customer-portal): the customer portal that calls this API.
- [dealer-help-center](https://github.com/cherryjain-msft/dealer-help-center): customer help articles.
