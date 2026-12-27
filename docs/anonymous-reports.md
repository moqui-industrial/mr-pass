# Anonymous issue reports

The inbox is off by default and requires PASS and Mantle in the same runtime.
Load the report entities and the seed-initial administrator grants and cleanup job before enabling it.
Set `pass@anonymous-reports` (environment `moqui_conf__pass__anonymous_reports`) to a JSON object like this one.

```json
{"enabled":true,"projects":{"group/project":{"repositoryId":"repository-id"}}}
```

Use the exact repository path and ID. Enable issues for that repository.
The site must match the repository. Remove an entry to disable that destination.

Send a form POST to `/-/do/submitReport` under the code mount.
Set `X-App-Report: 1`. Omit cookies, credentials and browser origins.
Use one field named `packet` with this JSON value.

```json
{"format":"local.issue.v1","project":"group/project","title":"List cannot load","body":"Steps to reproduce","operationId":"00000000-0000-4000-8000-000000000001","confidential":true}
```

Use a random UUID per report. Reuse it only for an identical retry.
Check for `accepted: true` and a matching operation ID. A 200 alone does not confirm receipt.
The server returns no issue number or read access. It limits each repository to ten new reports per minute.
All reports to a repository have one reporter, so the forum's limits for one member hold for them together: at its first trust
level three issues a day, ten seconds apart.
Apply request limits at the edge too. Anonymous means no account is required.
Network infrastructure can still process addresses. Keep personal data out of reports.

Run `node --test test/Smithy/anonymous-reports.cjs` to check access, validation, rate limits and retries.

Each refusal writes one WARN line with a reason code and, if known, the configured project id.
The line never contains report text, headers or addresses.

| Code | Meaning |
| --- | --- |
| `header` | A session, a credential, a browser origin, or no `X-App-Report: 1` |
| `config` | The inbox is off, its setting is not JSON, or PASS is in remote mode |
| `project` | The setting does not name the project |
| `packet` | The report has another form than the one above |
| `file` | The repository does not take reports, or the operation ID was used for another report |
| `busy` | More than ten reports in a minute |
| `error` | The forum refused the post, as one too soon after the last, or filing failed. Nothing is kept |

## The request of a report

Each report also makes a request (`mantle.request.Request`) that follows its confidential issue.

- Its name is "Confidential report #" with the issue's number. The title and text stay in the issue.
- It is in the repository's confidential project, so the repository's Owners see it.
- Its organization is the site's owner when that is an internal organization. Otherwise it has none.
- Its type comes from the reason: `missing` is a new feature, `other` is support, anything else is a bug fix.
- In an organization it gets the tag `manual` and the reason as a tag.
- It is completed when the issue is closed, and in progress again when the issue is opened again.

The request is made after the report is saved. If that fails, the log has an error and the report stays.
The forum holds the first posts of a reporter for review. Such a report gets its request when it is approved.
Its reason is kept for seven days. When it is approved later, its request is a bug fix with the tag `manual` only.

**Upgrading.** `pass.smithy.ReportEvidence` has a new column `version`, and `pass.smithy.IncidentFiling` is a new table.
The server adds both when it starts, unless that is turned off. Reports need both.
Requests that an earlier build made for reports (their `filedByPartyId` starts with `Report`) keep the form they had.
Give each the name and project (`rootWorkEffortId`, the repository's `confidentialWorkEffortId`) of a new one, delete its
`RequestCommEvent` row, and index requests again.

## Client incidents

A client incident of the monitor (`MonitorIncident` with source `client`) is filed as a confidential issue with a request.
Nothing makes such incidents yet.

- The inbox must be on. The issue goes to the project of `pass@anonymous-reports` that has the incident's service:
  its `serviceName` or `product`, its path, or the last part of its path.
- If no project has the service, or its repository does not take reports, nothing is filed. An error in the log names the
  incident and the service.
- It is filed after the incident is saved. If that fails, the log has an error and the incident stays.
  The next change of the incident tries again.
- An incident whose project is taken out of the setting is followed no more.
- It is filed once, however long it lasts. `pass.smithy.IncidentFiling` keeps the issue and the request of each incident for good.
- The issue is closed when the incident is resolved. With open work under it, or a status flow that has no way there, it stays
  open and the log has a warning.
- If the incident comes back, the issue is opened again only when the incident had closed it. An issue that somebody closed, or
  gave another resolution, stays closed.
- The request follows the issue, as that of a report does. It is in progress once the incident is mitigated or watched.

```json
{"enabled":true,"projects":{"group/project":{"repositoryId":"repository-id","serviceName":"phone-app"}}}
```

## Optional evidence

Require the reporter to review coded events before attaching them. Do not record by default.
A report can include a reason instead of text. Supported values are `incorrect`, `unresponsive`,
`missing`, `slow`, `unexpected` and `other`. It can include the program's `version` too, at most 64 characters.

```json
{"format":"local.issue.v1","project":"group/project","reason":"missing","operationId":"00000000-0000-4000-8000-000000000002","confidential":true,"evidence":{"mode":"once","events":[{"action":"ui.list.load","step":"data","outcome":"failed","ms":50}]}}
```

Use at most 100 events per submission. Use only coded actions, steps, outcomes and elapsed milliseconds.
Never include entered text, account identifiers, screen content or arbitrary event attributes.
A project can allow additional action names with an `actions` array in its private settings.

Independent batches require separate client consent and a project setting of `telemetryEnabled: true`.
Omitting this setting disables independent batches. The server accepts only `local.telemetry.v1` with
`evidence.mode` set to `shared` for these batches. The limit is 120 new batches per repository per minute.
They cannot create issues.

Only an administrator can run `pass.ReportEvidenceServices.review#ReportEvidence` locally.
Supply the site and private repository identifiers. The summary includes up to 250 rows per source.
It excludes issue text. It groups reports by coded outcomes and includes at most two samples per group.
Review excludes evidence older than seven days. A manual retry receipt retains only the site, repository, operation ID and payload hash. Install the hourly cleanup job from the seed data.
Check that it runs after upgrades. Confidential issue text follows the repository retention policy.

## Verify retry behavior

Run `moqui test mr-pass --spec ReportReceipts --db fresh` with the Git feature enabled in an isolated test runtime.
The fixture creates synthetic private repositories. It replaces only request data, settings and the reply channel.
The handler runs in separate transactions. The test waits for all workers to finish before it reads durable state.

- Repeat the same request concurrently. Confirm one confidential issue, one receipt and one linked evidence row.
- Interrupt the reply before commit. Confirm complete rollback. Replay the original request and inspect the new rows.
- Submit different reasons with one operation identifier. Compare the winner, stored reason and administrator review after replay.

The forum can enforce a minimum interval between new posts from one reporter.
Reports to the same repository share a reporter. Separate the test repositories to avoid coupling unrelated cases.
A receipt retry for the same content does not create another post.

The Node suite also replays a synthetic lost reply and checks encoded request and response sizes.
The transfer budgets cover the example packets. They exclude HTTP headers and transport overhead.
