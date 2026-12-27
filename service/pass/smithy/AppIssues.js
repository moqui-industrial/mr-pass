// CC0 1.0 Universal plus Grant of Patent License. See LICENSE.md.
// The requests of app reports and of client incidents:
// - A manual report (recordReportRequest, once the report is saved and the forum does not hold its post): a mantle.request.Request
//   linked to the task of its confidential issue (RequestWorkEffort), with tags. It says that there is a report and no more: its
//   name is a number, and it is in the repository's confidential project, so it is its Owners' to see (RequestScope.js in
//   mr-mantle). It is done when its issue is (followIssue).
// - A client incident (fileIncident): one confidential SmithyIssue, its Request, RequestRecord, RequestWorkEffort, tags and
//   ReportEvidence (source=monitor, operationId=monitorIncidentId), in the repository that pass@anonymous-reports names for its
//   service.
// - Matching: a manual report's request is linked (RequestRecord) to an open client incident, by the attached evidence first, else
//   by product and version. Nothing of the report's text goes to the incident.
// hemp: mr-pass:process/TakeAnonymousReport
const {blank, call, find, json, one, rows, text} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const EVIDENCE = "pass.smithy.ReportEvidence"
const REQUEST = "mantle.request.Request"
const REQUEST_WORK = "mantle.request.RequestWorkEffort"
const REQUEST_RECORD = "mantle.request.RequestRecord"
const TAG_DEF = "mantle.record.RecordTagDefinition"
const RECORD_TAG = "mantle.record.RecordTag"
const INCIDENT = "moqui.monitor.MonitorIncident"
const REGRESSION = "moqui.monitor.MonitorRegression"
const INCIDENT_EVIDENCE = "moqui.monitor.MonitorIncidentEvidence"
const OPEN_INCIDENT_STATUSES = ["MicOpen", "MicMitigating", "MicMonitoring", "MicReopened"]
const CLOSED_WORK_STATUSES = ["WeComplete", "WeClosed", "WeCancelled"]
const ISSUE = "mantle.smithy.SmithyIssue"
const REPOSITORY = "mantle.smithy.SmithyRepository"
const WORK = "mantle.work.effort.WorkEffort"

const lower = value => text(value).toLowerCase()

function core() {
    return ec.resource.script("component://mr-mantle/service/mantle/smithy/SmithyCore.js")
}

function requestTypeForReason(reason) {
    const code = lower(reason)
    if (code === "missing" || code === "feature") return "RqtNewFeature"
    if (code === "other" || code === "support") return "RqtSupport"
    return "RqtBugFix"
}

function productCodeOf(repo, fallback) {
    return (
        text(repo?.componentName) ||
        text(repo?.slug) ||
        text(fallback).split("/").pop() ||
        null
    )
}

// The organization whose site it is, when it is an internal one, else none. Never another in its place: a request is its
// organization's people's to read, and keeps its organization for good.
function siteOrganization(siteId) {
    const partyId = one("mantle.public.PublicSite", {siteId})?.ownerPartyId
    return partyId && one("mantle.party.PartyRole", {partyId, roleTypeId: "OrgInternal"}) ? partyId : null
}

function cleanTagCode(value) {
    const cleaned = lower(value)
        .replace(/[^a-z0-9._:/-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60)
    return cleaned || null
}

function tagRequest(requestId, organizationPartyId, rawTags) {
    if (!requestId || !organizationPartyId) return []
    const forum = core().forum
    const stamp = forum.now()
    const codes = Array.from(new Set((rawTags || []).map(cleanTagCode).filter(Boolean)))
    const applied = []
    for (const tagCode of codes) {
        let def = one(TAG_DEF, {organizationPartyId, tagCode})
        if (!def) {
            // one at a time in an organization, as two first reports would both make the same tag
            find("mantle.party.Party", {partyId: organizationPartyId}).forNoKeyUpdate(true).one()
            def = one(TAG_DEF, {organizationPartyId, tagCode})
        }
        if (!def) {
            const recordTagDefinitionId =
                "RT" + forum.hash(JSON.stringify([organizationPartyId, tagCode])).slice(0, 32)
            def = ec.entity
                .find(TAG_DEF)
                .condition("recordTagDefinitionId", recordTagDefinitionId)
                .disableAuthz()
                .one()
            if (!def) {
                ec.entity
                    .makeValue(TAG_DEF)
                    .setFields(
                        {
                            recordTagDefinitionId,
                            organizationPartyId,
                            tagCode,
                            description: tagCode
                        },
                        true,
                        null,
                        null
                    )
                    .create()
                def = ec.entity
                    .find(TAG_DEF)
                    .condition("recordTagDefinitionId", recordTagDefinitionId)
                    .disableAuthz()
                    .one()
            }
        }
        if (!def || def.retiredDate != null) continue
        const existing = ec.entity
            .find(RECORD_TAG)
            .condition({
                recordEntityName: REQUEST,
                recordId: requestId,
                recordTagDefinitionId: def.recordTagDefinitionId,
                thruDate: null
            })
            .disableAuthz()
            .one()
        if (!existing) {
            ec.entity
                .makeValue(RECORD_TAG)
                .setFields(
                    {
                        recordEntityName: REQUEST,
                        recordId: requestId,
                        organizationPartyId,
                        recordTagDefinitionId: def.recordTagDefinitionId,
                        fromDate: stamp
                    },
                    true,
                    null,
                    null
                )
                .create()
        }
        applied.push(tagCode)
    }
    return applied
}

function ensureRequestRecord(requestId, recordEntityName, recordId) {
    if (!requestId || !recordEntityName || !recordId) return
    const existing = ec.entity
        .find(REQUEST_RECORD)
        .condition({requestId, recordEntityName, recordId})
        .disableAuthz()
        .one()
    if (existing) return
    ec.entity
        .makeValue(REQUEST_RECORD)
        .setFields(
            {
                requestId,
                recordEntityName,
                recordId,
                linkedDate: core().forum.now()
            },
            true,
            null,
            null
        )
        .create()
}

// ===== match manual report to open client MonitorIncident =====
function serviceMatchesProduct(serviceName, repo, project) {
    const svc = lower(serviceName)
    if (!svc) return false
    const candidates = [repo?.componentName, repo?.slug, repo?.repositoryPath, project].map(lower).filter(Boolean)
    return candidates.some(name => name === svc || name.endsWith("/" + svc))
}

function subjectTokens(value) {
    return lower(value)
        .split(/[:/,\s]+/)
        .filter(Boolean)
}

function regressionSubject(row) {
    try {
        return text(row.subject)
    } catch {
        return ""
    }
}

function matchOpenIncident(o) {
    const {repo, project, version, reason, evidence, groupCode} = o
    const openIncidents = Array.from(
        ec.entity
            .find(INCIDENT)
            .condition("source", "client")
            .condition("statusId", "in", OPEN_INCIDENT_STATUSES)
            .orderBy("-detectedDate,-monitorIncidentId")
            .limit(200)
            .disableAuthz()
            .list()
    ).filter(inc => serviceMatchesProduct(inc.serviceName, repo, project))
    if (!openIncidents.length) return null

    const events = Array.isArray(evidence?.events) ? evidence.events : []
    const actions = Array.from(new Set(events.map(e => lower(e.action)).filter(Boolean)))
    const steps = Array.from(new Set(events.map(e => lower(e.step)).filter(Boolean)))
    const outcomes = Array.from(
        new Set(events.map(e => lower(e.outcome)).filter(val => val && val !== "ok"))
    )
    const reasonCode = lower(reason)
    const groupLower = lower(groupCode)
    const hasEvidenceSignals =
        actions.length > 0 || steps.length > 0 || outcomes.length > 0 || !!reasonCode || (!!groupLower && groupLower !== "manual")

    // Priority 1: match by attached evidence (task, activity, step, reason against regression subject / incident evidence)
    if (hasEvidenceSignals) {
        let best = null
        let bestScore = 0
        for (const inc of openIncidents) {
            const regressions = Array.from(
                ec.entity
                    .find(REGRESSION)
                    .condition("monitorIncidentId", inc.monitorIncidentId)
                    .disableAuthz()
                    .list()
            )
            const evRows = Array.from(
                ec.entity
                    .find(INCIDENT_EVIDENCE)
                    .condition("monitorIncidentId", inc.monitorIncidentId)
                    .disableAuthz()
                    .list()
            )
            const blobParts = [inc.title, inc.summary]
            const tokenSet = new Set()
            const metrics = new Set()
            for (const reg of regressions) {
                const subj = regressionSubject(reg)
                if (subj) {
                    blobParts.push(subj)
                    for (const tok of subjectTokens(subj)) tokenSet.add(tok)
                }
                if (reg.metric) metrics.add(lower(reg.metric))
            }
            for (const ev of evRows) {
                for (const part of [ev.refId, ev.summary, ev.detailJson]) {
                    if (!part) continue
                    blobParts.push(part)
                    for (const tok of subjectTokens(part)) tokenSet.add(tok)
                }
            }
            const haystack = lower(blobParts.filter(Boolean).join(" "))
            let score = 0
            let matchedAction = false
            let matchedReason = false
            if (groupLower && groupLower !== "manual" && haystack.includes(groupLower)) {
                score += 10
                matchedAction = true
            }
            for (const action of actions) {
                if (tokenSet.has(action) || haystack.includes(action)) {
                    score += 6
                    matchedAction = true
                }
            }
            if (reasonCode && (tokenSet.has(reasonCode) || haystack.includes(reasonCode))) {
                score += 4
                matchedReason = true
            }
            if (reasonCode === "slow" && metrics.has("cost_p50")) {
                score += 3
                matchedReason = true
            }
            if (reasonCode === "unresponsive" && metrics.has("frustration_rate")) {
                score += 3
                matchedReason = true
            }
            for (const outcome of outcomes) {
                if (tokenSet.has(outcome)) {
                    score += 2
                    matchedReason = true
                }
            }
            if (matchedAction || matchedReason) {
                for (const step of steps) {
                    if (tokenSet.has(step)) score += 3
                }
            }
            if (score > bestScore) {
                bestScore = score
                best = inc
            }
        }
        if (best) return {incident: best, matchKind: "evidence"}
    }

    // Priority 2: fallback to app/product and version
    const wantedVersion = lower(version)
    if (wantedVersion) {
        for (const inc of openIncidents) {
            if (lower(inc.version) === wantedVersion) return {incident: inc, matchKind: "product_version"}
            const regressions = Array.from(
                ec.entity
                    .find(REGRESSION)
                    .condition("monitorIncidentId", inc.monitorIncidentId)
                    .disableAuthz()
                    .list()
            )
            if (regressions.some(reg => lower(reg.candidateVersion) === wantedVersion)) {
                return {incident: inc, matchKind: "product_version"}
            }
        }
    }
    return null
}

// ===== the request of a manual report =====
// The party that stands for all who report to a repository (AnonymousReports.js file)
const reporterOf = repositoryId => "Report" + core().forum.hash(repositoryId).slice(0, 22)
const requestsOf = (workEffortId, filedByPartyId) =>
    rows(REQUEST_WORK, {workEffortId})
        .map(link => one(REQUEST, {requestId: link.requestId}))
        .filter(request => request?.filedByPartyId === filedByPartyId)

function queueReportRequest(repositoryId, issueNumber) {
    ec.service
        .special()
        .name("pass.smithy.AppIssueServices.record#ReportRequest")
        .parameters({repositoryId, issueNumber})
        .registerOnCommit()
}
// A report that the forum held for review (a reporter's first posts are) was approved: its request is made now
function queueApprovedReport(rootCommEventId) {
    const issue = one(ISSUE, {rootCommEventId})
    if (issue && issue.reporterPartyId === reporterOf(issue.repositoryId)) queueReportRequest(issue.repositoryId, issue.issueNumber)
}
function reportRequest(repositoryId, issueNumber) {
    const repo = one(REPOSITORY, {repositoryId})
    // locked, as in followReportIssue: one of the two at a time, each with what the other did
    const issue = find(ISSUE, {repositoryId, issueNumber}).forUpdate(true).one()
    const filedByPartyId = reporterOf(repositoryId)
    // the project of the repository's confidential issues, whose members are its Owners: with none there is no request
    const rootWorkEffortId = repo?.confidentialWorkEffortId
    if (issue?.reporterPartyId !== filedByPartyId || issue.confidential !== "Y" || !rootWorkEffortId) return {}
    // what was reported in codes, kept for seven days: a report approved later has none
    const report = rows(EVIDENCE, {siteId: repo.siteId, repositoryId, source: "manual", issueNumber})[0] || {}
    const made = requestsOf(issue.workEffortId, filedByPartyId)[0]
    if (made) return {requestId: made.requestId}
    const organizationPartyId = siteOrganization(repo.siteId)
    const {requestId} = call("mantle.request.RequestServices.create#Request", {
        organizationPartyId,
        rootWorkEffortId,
        requestTypeEnumId: requestTypeForReason(report.reasonCode),
        statusId: "ReqSubmitted",
        requestName: "Confidential report #" + Number(issue.issueNumber),
        filedByPartyId
    })
    call("create#" + REQUEST_WORK, {requestId, workEffortId: issue.workEffortId})
    tagRequest(requestId, organizationPartyId, ["manual", report.reasonCode])
    const matched = matchOpenIncident({
        repo,
        project: repo.repositoryPath,
        version: report.version,
        reason: report.reasonCode,
        evidence: json(report.evidenceJson),
        groupCode: report.groupCode
    })
    if (matched) ensureRequestRecord(requestId, INCIDENT, matched.incident.monitorIncidentId)
    // the issue may be closed by now, as one closed while its post was held
    followReportIssue(issue.workEffortId, false)
    return {requestId}
}
const recordReportRequest = (repositoryId, issueNumber) => ec.artifactExecution.runAsSystem(() => reportRequest(repositoryId, issueNumber))

// ===== a report's request follows its issue =====
const closedStatus = statusId => CLOSED_WORK_STATUSES.includes(statusId)
const RESOLUTIONS = {
    WerDuplicate: "RrDuplicate",
    WerWontComplete: "RrWontFix",
    WerIncomplete: "RrWontFix",
    WerCannotReproduce: "RrCantReproduce",
    WerInsufficient: "RrInsufficient"
}

// The task of a report's issue was closed or opened again: its request follows after the commit (followIssue), so a failure there
// never undoes the change of the issue. Asked of every task that closes, so it goes by one read for any other.
function queueFollowIssue(workEffortId, fromStatusId) {
    const issue = one(ISSUE, {workEffortId})
    if (!issue || issue.reporterPartyId !== reporterOf(issue.repositoryId)) return
    ec.service
        .special()
        .name("pass.smithy.AppIssueServices.follow#ReportIssue")
        .parameters({workEffortId, wasClosed: closedStatus(fromStatusId)})
        .registerOnCommit()
}
function followReportIssue(workEffortId, wasClosed) {
    const issue = find(ISSUE, {workEffortId}).forUpdate(true).one()
    const task = one(WORK, {workEffortId})
    if (!issue || !task) return
    const closed = closedStatus(task.statusId)
    for (const request of requestsOf(workEffortId, reporterOf(issue.repositoryId))) {
        const done = ["ReqCompleted", "ReqCancelled"].includes(request.statusId)
        if (closed && !done)
            call("update#" + REQUEST, {
                requestId: request.requestId,
                statusId: "ReqCompleted",
                requestResolutionEnumId:
                    RESOLUTIONS[task.resolutionEnumId] ||
                    (task.statusId === "WeCancelled" ? "RrWontFix" : request.requestTypeEnumId === "RqtBugFix" ? "RrFixed" : "RrCompleted")
            })
        // open again with its issue; one that somebody completed while the issue was open stays completed
        else if (!closed && wasClosed && request.statusId === "ReqCompleted")
            call("update#" + REQUEST, {
                requestId: request.requestId,
                statusId: "ReqInProgress",
                requestResolutionEnumId: "RrUnresolved"
            })
    }
}
const followIssue = (workEffortId, wasClosed) => ec.artifactExecution.runAsSystem(() => followReportIssue(workEffortId, wasClosed))

// ===== automatic confidential issue + Request for client MonitorIncident =====
function validPrivateTracker(repo) {
    if (!repo || repo.issuesEnabled !== "Y" || repo.visibilityEnumId !== "SmvPrivate") return null
    const git = ec.entity
        .find("moqui.resource.GitRepository")
        .condition("repositoryId", repo.repositoryId)
        .disableAuthz()
        .one()
    if (!git || git.archivedDate != null || !core().mounted(repo.siteId)) return null
    return {repo, git}
}

// The repository that takes a client incident: that of the project of pass@anonymous-reports whose serviceName or product is the
// incident's service or whose path is, else the first whose path ends with it. No other repository is looked for: its Owners would read what the server
// monitors. With the inbox off there is nothing to file; with it on, an incident no project takes is an error in the log.
function resolveRepositoryForIncident(incident) {
    const config = json(ec.factory.getConfValue("pass@anonymous-reports"))
    if (config?.enabled !== true) return null
    const service = lower(incident.serviceName)
    const refused = why => {
        ec.logger.error(
            "Client incident " + incident.monitorIncidentId + " of service " + (service || "(none)") + " was not filed: " + why
        )
        return null
    }
    const projects = service ? Object.entries(config.projects || {}).filter(([, target]) => !blank(target?.repositoryId)) : []
    const [path, target] =
        projects.find(([path, target]) => [target.serviceName, target.product, path].map(lower).includes(service)) ||
        projects.find(([path]) => lower(path).endsWith("/" + service)) ||
        []
    if (!path) return refused("no project of pass@anonymous-reports has this service")
    const repo = one(REPOSITORY, {repositoryId: target.repositoryId})
    const tracker = repo?.repositoryPath === path ? validPrivateTracker(repo) : null
    return (
        tracker ||
        refused("the repository of project " + path + " is not there, or is not a private one that is not archived, with its issues on")
    )
}

function requestStatusForIncident(incidentStatusId, currentStatusId) {
    if (incidentStatusId === "MicResolved") return "ReqCompleted"
    if (incidentStatusId === "MicMitigating" || incidentStatusId === "MicMonitoring") return "ReqInProgress"
    if (incidentStatusId === "MicReopened") return currentStatusId === "ReqCompleted" ? "ReqInProgress" : currentStatusId || "ReqSubmitted"
    if (currentStatusId === "ReqCompleted") return "ReqInProgress"
    return currentStatusId || "ReqSubmitted"
}

function buildIncidentBody(incident, regressions) {
    const lines = [
        "Automatic client incident report (coded telemetry only).",
        "",
        "- Incident: `" + incident.monitorIncidentId + "`",
        "- Service: `" + (incident.serviceName || "unknown") + "`"
    ]
    if (incident.version) lines.push("- Version: `" + incident.version + "`")
    if (incident.severity) lines.push("- Severity: `" + incident.severity + "`")
    if (incident.statusId) lines.push("- Status: `" + incident.statusId + "`")
    if (regressions.length) {
        lines.push("", "### Regressions")
        for (const reg of regressions) {
            const subj = regressionSubject(reg)
            const parts = [reg.metric || "metric"]
            if (subj) parts.push("subject=" + subj)
            if (reg.baselineVersion || reg.candidateVersion) {
                parts.push("versions=" + (reg.baselineVersion || "-") + "->" + (reg.candidateVersion || "-"))
            }
            if (reg.baselineValue != null || reg.candidateValue != null) {
                parts.push("values=" + (reg.baselineValue ?? "-") + "->" + (reg.candidateValue ?? "-"))
            }
            if (reg.candidateSamples != null) parts.push("samples=" + reg.candidateSamples)
            if (reg.confidence != null) parts.push("confidence=" + reg.confidence)
            lines.push("- `" + parts.join(" ") + "`")
        }
    }
    return lines.join("\n")
}

function syncExistingStatus(incident, existingEvidence, repo, regressions) {
    const issue = ec.entity
        .find("mantle.smithy.SmithyIssue")
        .condition({repositoryId: repo.repositoryId, issueNumber: existingEvidence.issueNumber})
        .disableAuthz()
        .one()
    const links = Array.from(
        ec.entity
            .find(REQUEST_RECORD)
            .condition({recordEntityName: INCIDENT, recordId: incident.monitorIncidentId})
            .disableAuthz()
            .list()
    )
    let incRequest = null
    if (issue?.workEffortId) {
        for (const link of links) {
            const matchesWork = ec.entity
                .find(REQUEST_WORK)
                .condition({requestId: link.requestId, workEffortId: issue.workEffortId})
                .disableAuthz()
                .one()
            if (matchesWork) {
                incRequest = ec.entity.find(REQUEST).condition("requestId", link.requestId).disableAuthz().one()
                break
            }
        }
    }
    let reqStatus = incRequest?.statusId || null
    if (incRequest) {
        const targetReqStatus = requestStatusForIncident(incident.statusId, incRequest.statusId)
        if (targetReqStatus && targetReqStatus !== incRequest.statusId) {
            incRequest.set("statusId", targetReqStatus)
            incRequest.update()
            reqStatus = targetReqStatus
        }
        const primaryMetric = regressions[0]?.metric || null
        if (primaryMetric && incRequest.organizationPartyId) {
            tagRequest(incRequest.requestId, incRequest.organizationPartyId, ["auto", primaryMetric, productCodeOf(repo, incident.serviceName)])
        }
    }
    if (issue?.workEffortId) {
        const task = ec.entity
            .find("mantle.work.effort.WorkEffort")
            .condition("workEffortId", issue.workEffortId)
            .disableAuthz()
            .one()
        if (task) {
            const isClosed = CLOSED_WORK_STATUSES.includes(task.statusId)
            if (incident.statusId === "MicResolved" && !isClosed) {
                task.set("statusId", "WeComplete")
                task.update()
            } else if (incident.statusId !== "MicResolved" && isClosed) {
                task.set("statusId", "WeInProgress")
                task.update()
            }
        }
    }
    return {
        requestId: incRequest?.requestId || null,
        workEffortId: issue?.workEffortId || null,
        statusId: reqStatus
    }
}

function fileIncidentSystem(monitorIncidentId) {
    const empty = {
        filed: false,
        created: false,
        siteId: null,
        repositoryId: null,
        issueNumber: null,
        requestId: null,
        workEffortId: null,
        statusId: null
    }
    const incident = monitorIncidentId
        ? ec.entity.find(INCIDENT).condition("monitorIncidentId", monitorIncidentId).disableAuthz().one()
        : null
    if (!incident || incident.source !== "client") return empty
    const target = resolveRepositoryForIncident(incident)
    if (!target) return empty
    const {repo, git} = target
    const c = core()
    const {hash, now} = c.forum
    // Lock the repository row to serialize concurrent incident updates for the same repository.
    const lockedRepo = ec.entity
        .find("mantle.smithy.SmithyRepository")
        .condition("repositoryId", repo.repositoryId)
        .forUpdate(true)
        .disableAuthz()
        .one()
    if (!lockedRepo) return empty

    const regressions = Array.from(
        ec.entity
            .find(REGRESSION)
            .condition("monitorIncidentId", monitorIncidentId)
            .orderBy("monitorRegressionId")
            .disableAuthz()
            .list()
    )
    const primaryReg = regressions[0] || null
    const primarySubject = primaryReg ? regressionSubject(primaryReg) : ""
    const evidencePayload = {
        monitorIncidentId,
        serviceName: incident.serviceName || null,
        version: incident.version || null,
        severity: incident.severity || null,
        statusId: incident.statusId || null,
        regressions: regressions.map(reg => ({
            monitorRegressionId: reg.monitorRegressionId,
            metric: reg.metric || null,
            subject: regressionSubject(reg) || null,
            baselineVersion: reg.baselineVersion || null,
            candidateVersion: reg.candidateVersion || null,
            baselineValue: reg.baselineValue ?? null,
            candidateValue: reg.candidateValue ?? null,
            baselineSamples: reg.baselineSamples ?? null,
            candidateSamples: reg.candidateSamples ?? null,
            confidence: reg.confidence ?? null,
            magnitude: reg.magnitude ?? null,
            severity: reg.severity || null,
            statusId: reg.statusId || null
        }))
    }
    const key = {
        siteId: lockedRepo.siteId,
        repositoryId: lockedRepo.repositoryId,
        source: "monitor",
        operationId: monitorIncidentId
    }
    const existing = ec.entity.find(EVIDENCE).condition(key).disableAuthz().one()
    if (existing) {
        existing.setFields(
            {
                reasonCode: primaryReg?.metric || existing.reasonCode || null,
                groupCode: primarySubject || existing.groupCode || incident.serviceName || "monitor",
                evidenceJson: JSON.stringify(evidencePayload)
            },
            true,
            null,
            null
        )
        existing.update()
        const synced = syncExistingStatus(incident, existing, lockedRepo, regressions)
        return {
            filed: true,
            created: false,
            siteId: lockedRepo.siteId,
            repositoryId: lockedRepo.repositoryId,
            issueNumber: Number(existing.issueNumber),
            requestId: synced.requestId,
            workEffortId: synced.workEffortId,
            statusId: synced.statusId
        }
    }

    const partyId = "Monitor" + hash(lockedRepo.repositoryId).slice(0, 21)
    if (!ec.entity.find("mantle.party.Party").condition("partyId", partyId).disableAuthz().one()) {
        ec.entity
            .makeValue("mantle.party.Party")
            .setFields({partyId, partyTypeEnumId: "PtyOrganization"}, true, null, null)
            .create()
    }
    const title = text(
        incident.title ||
            "Client incident: " + (primarySubject || incident.serviceName || monitorIncidentId)
    )
        .replace(/[\r\n]+/g, " ")
        .trim()
        .slice(0, 200)
    const issues = ec.resource.script("component://mr-mantle/service/mantle/smithy/SmithyIssues.js")({
        core: c,
        methods: {},
        text,
        flag: x => x === true || x === "Y"
    })
    const filed = issues.fileIssue({
        r: {repo: lockedRepo, git},
        partyId,
        title,
        source: buildIncidentBody(incident, regressions),
        confidential: true,
        confirmed: true,
        canModerate: true
    })

    const workEffort = ec.entity
        .find("mantle.work.effort.WorkEffort")
        .condition("workEffortId", filed.workEffortId)
        .disableAuthz()
        .one()
    const organizationPartyId = siteOrganization(lockedRepo.siteId)
    const requestId = ec.entity.sequencedIdPrimary(REQUEST)
    const statusId = requestStatusForIncident(incident.statusId, null)
    ec.entity
        .makeValue(REQUEST)
        .setFields(
            {
                requestId,
                organizationPartyId,
                // seen by who sees the task: the repository's Owners
                rootWorkEffortId: workEffort?.rootWorkEffortId || null,
                requestTypeEnumId: "RqtBugFix",
                statusId,
                requestName: title,
                requestDate: incident.detectedDate || now(),
                filedByPartyId: partyId
            },
            true,
            null,
            null
        )
        .create()
    ensureRequestRecord(requestId, INCIDENT, monitorIncidentId)
    ec.entity
        .makeValue(REQUEST_WORK)
        .setFields({requestId, workEffortId: filed.workEffortId}, true, null, null)
        .create()
    tagRequest(requestId, organizationPartyId, [
        "auto",
        primaryReg?.metric || null,
        productCodeOf(lockedRepo, incident.serviceName)
    ])

    const evRow = {
        ...key,
        issueNumber: filed.issueNumber,
        reasonCode: primaryReg?.metric || null,
        groupCode: primarySubject || incident.serviceName || "monitor",
        evidenceJson: JSON.stringify(evidencePayload),
        receivedDate: now()
    }
    ec.entity.makeValue(EVIDENCE).setFields(evRow, true, null, null).create()

    if (incident.statusId === "MicResolved" && workEffort && !CLOSED_WORK_STATUSES.includes(workEffort.statusId)) {
        workEffort.set("statusId", "WeComplete")
        workEffort.update()
    }

    return {
        filed: true,
        created: true,
        siteId: lockedRepo.siteId,
        repositoryId: lockedRepo.repositoryId,
        issueNumber: Number(filed.issueNumber),
        requestId,
        workEffortId: filed.workEffortId,
        statusId
    }
}

function fileIncident(monitorIncidentId) {
    return ec.artifactExecution.runAsSystem(() => fileIncidentSystem(monitorIncidentId))
}

;({queueReportRequest, queueApprovedReport, recordReportRequest, queueFollowIssue, followIssue, fileIncident})
