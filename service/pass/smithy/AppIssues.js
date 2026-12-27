// CC0 1.0 Universal plus Grant of Patent License. See LICENSE.md.
// The requests of app reports and of client incidents:
// - A manual report (recordReportRequest, once the report is saved and the forum does not hold its post): a mantle.request.Request
//   linked to the task of its confidential issue (RequestWorkEffort), with tags. It says that there is a report and no more: its
//   name is a number, and it is in the repository's confidential project, so it is its Owners' to see (RequestScope.js in
//   mr-mantle). It is done when its issue is (followIssue).
// - A client incident (fileIncident, after each change of it is saved): one confidential SmithyIssue with its Request, RequestRecord,
//   RequestWorkEffort and tags, in the repository that pass@anonymous-reports names for its service. The IncidentFiling row says
//   that it was filed and where, for good. The issue is closed when the incident is resolved, and opened again when that comes back,
//   but what people did with the issue stands.
// - Matching: a manual report's request is linked (RequestRecord) to an open client incident filed in the same repository, by the
//   attached evidence first, else by version. Nothing of the report's text goes to the incident.
// hemp: mr-pass:process/TakeAnonymousReport
const {blank, call, find, json, one, rows, text, uncheckedCall} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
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
const FILING = "pass.smithy.IncidentFiling"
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
        // one that somebody took off stays off
        const {recordTagDefinitionId} = def
        if (!find(RECORD_TAG, {recordEntityName: REQUEST, recordId: requestId, recordTagDefinitionId}).count()) {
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
    const {repo, version, reason, evidence, groupCode} = o
    const open = Array.from(
        ec.entity
            .find(INCIDENT)
            .condition("source", "client")
            .condition("statusId", "in", OPEN_INCIDENT_STATUSES)
            .orderBy("-detectedDate,-monitorIncidentId")
            .limit(200)
            .disableAuthz()
            .list()
    )
    if (!open.length) return null
    // those that are filed in this repository, by whichever name the setting gives it
    const filings = find(FILING, {repositoryId: repo.repositoryId}).condition("monitorIncidentId", "in", open.map(inc => inc.monitorIncidentId))
    const here = new Set(Array.from(filings.list(), filing => filing.monitorIncidentId))
    const openIncidents = open.filter(inc => here.has(inc.monitorIncidentId))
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
        if (best) return {incident: best}
    }

    // Priority 2: the version
    const wantedVersion = lower(version)
    if (wantedVersion) {
        for (const inc of openIncidents) {
            if (lower(inc.version) === wantedVersion) return {incident: inc}
            const regressions = Array.from(
                ec.entity
                    .find(REGRESSION)
                    .condition("monitorIncidentId", inc.monitorIncidentId)
                    .disableAuthz()
                    .list()
            )
            if (regressions.some(reg => lower(reg.candidateVersion) === wantedVersion)) {
                return {incident: inc}
            }
        }
    }
    return null
}

// ===== the request of a confidential issue made here =====
// The parties that stand for all who report to a repository (AnonymousReports.js file) and for the monitor
const reporterOf = repositoryId => "Report" + core().forum.hash(repositoryId).slice(0, 22)
const monitorOf = repositoryId => "Monitor" + core().forum.hash(repositoryId).slice(0, 21)
const requestsOf = (workEffortId, filedByPartyId) =>
    rows(REQUEST_WORK, {workEffortId})
        .map(link => one(REQUEST, {requestId: link.requestId}))
        .filter(request => request?.filedByPartyId === filedByPartyId)

// Its request, in the project of the repository's confidential issues, whose members are its Owners, for the organization whose site
// it is. Without that project there is none.
function makeRequest(repositoryId, workEffortId, fields, tags) {
    const {siteId, confidentialWorkEffortId} = one(REPOSITORY, {repositoryId})
    if (!confidentialWorkEffortId) return null
    const organizationPartyId = siteOrganization(siteId)
    const {requestName, ...others} = fields
    const {requestId} = call("mantle.request.RequestServices.create#Request", {
        organizationPartyId,
        rootWorkEffortId: confidentialWorkEffortId,
        statusId: "ReqSubmitted",
        requestName: "Confidential issue",
        ...others
    })
    // as the row's value: a client's words may have a '<', which a service parameter does not take
    one(REQUEST, {requestId}).set("requestName", requestName).update()
    call("create#" + REQUEST_WORK, {requestId, workEffortId})
    tagRequest(requestId, organizationPartyId, tags)
    return requestId
}

// ===== a manual report =====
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
    if (!repo || issue?.reporterPartyId !== filedByPartyId || issue.confidential !== "Y") return {}
    // what was reported in codes, kept for seven days: a report approved later has none
    const report = rows(EVIDENCE, {siteId: repo.siteId, repositoryId, source: "manual", issueNumber})[0] || {}
    const made = requestsOf(issue.workEffortId, filedByPartyId)[0]
    if (made) return {requestId: made.requestId}
    const requestId = makeRequest(
        repositoryId,
        issue.workEffortId,
        {
            requestTypeEnumId: requestTypeForReason(report.reasonCode),
            requestName: "Confidential report #" + Number(issue.issueNumber),
            filedByPartyId
        },
        ["manual", report.reasonCode]
    )
    if (!requestId) return {}
    const matched = matchOpenIncident({
        repo,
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

// ===== the request of a report or an incident follows its issue =====
const closedStatus = statusId => CLOSED_WORK_STATUSES.includes(statusId)
const RESOLUTIONS = {
    WerDuplicate: "RrDuplicate",
    WerWontComplete: "RrWontFix",
    WerIncomplete: "RrWontFix",
    WerCannotReproduce: "RrCantReproduce",
    WerInsufficient: "RrInsufficient"
}

const filedHere = issue => [reporterOf(issue.repositoryId), monitorOf(issue.repositoryId)].includes(issue.reporterPartyId)

// The task of such an issue was closed or opened again: its request follows after the commit (followIssue), so a failure there
// never undoes the change of the issue. Asked of every task that closes, so it goes by one read for any other.
function queueFollowIssue(workEffortId, fromStatusId) {
    const issue = one(ISSUE, {workEffortId})
    if (!issue || !filedHere(issue)) return
    ec.service
        .special()
        .name("pass.smithy.AppIssueServices.follow#ReportIssue")
        .parameters({workEffortId, wasClosed: closedStatus(fromStatusId)})
        .registerOnCommit()
}
function followReportIssue(workEffortId, wasClosed) {
    const {repositoryId, issueNumber} = one(ISSUE, {workEffortId}) || {}
    if (!repositoryId) return
    // of an incident: its row is locked before the issue's, as in followStatus
    const filing = find(FILING, {repositoryId, issueNumber}).forUpdate(true).one()
    const issue = find(ISSUE, {repositoryId, issueNumber}).forUpdate(true).one()
    const task = one(WORK, {workEffortId})
    if (!issue || !task || !filedHere(issue)) return
    const closed = closedStatus(task.statusId)
    // opened again: whoever closes it next, it is not by the end that closed it before
    if (!closed && wasClosed && filing?.closedDate != null)
        call("update#" + FILING, {monitorIncidentId: filing.monitorIncidentId, closedDate: null})
    for (const request of requestsOf(workEffortId, issue.reporterPartyId)) {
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

// The setting of the inbox, when it is on and here (not in remote mode)
function inbox() {
    const config = json(ec.factory.getConfValue("pass@anonymous-reports"))
    return config?.enabled === true && blank(ec.factory.getConfValue("pass@backend-url")) ? config : null
}
// The repository that takes a client incident: that of the project of pass@anonymous-reports whose serviceName or product is the
// incident's service or whose path is, else the first whose path ends with it. No other repository is looked for: its Owners would
// read what the server monitors. An incident no project takes is an error in the log.
function resolveRepositoryForIncident(incident, config) {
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

// An incident was made or changed. What is filed of it follows after the commit (file#Incident): a failure there is logged and never
// costs the incident. Queued as the system, so that nothing of the session of who changed it is asked, as their active organization.
function queueIncident(monitorIncidentId) {
    if (!inbox()) return
    ec.artifactExecution.runAsSystem(() =>
        ec.service.special().name("pass.smithy.AppIssueServices.file#Incident").parameters({monitorIncidentId}).registerOnCommit()
    )
}

const regressionsOf = monitorIncidentId =>
    Array.from(find(REGRESSION, {monitorIncidentId}).orderBy("monitorRegressionId").list())

// A step of the filing in a transaction of its own, with its own messages: what one step did stays when a later one fails
function apart(body) {
    ec.message.pushErrors()
    try {
        return ec.transaction.runRequireNew(null, "Error filing a client incident", body)
    } finally {
        ec.message.clearErrors()
        ec.message.popErrors()
    }
}

// The confidential issue of an incident with its request, and the row that says so: whether this made them, as another call may have
// while this one waited for the repository
function makeIncidentIssue(monitorIncidentId, repositoryId, git) {
    const repo = find(REPOSITORY, {repositoryId}).forUpdate(true).one()
    if (one(FILING, {monitorIncidentId})) return false
    const incident = one(INCIDENT, {monitorIncidentId})
    const regressions = regressionsOf(monitorIncidentId)
    const partyId = monitorOf(repositoryId)
    if (!one("mantle.party.Party", {partyId})) call("create#mantle.party.Party", {partyId, partyTypeEnumId: "PtyOrganization"})
    const first = regressions[0]
    const subject = (first && regressionSubject(first)) || incident.serviceName || monitorIncidentId
    const title = text(incident.title || "Client incident: " + subject)
        .replace(/[\r\n]+/g, " ")
        .slice(0, 200)
    const issues = ec.resource.script("component://mr-mantle/service/mantle/smithy/SmithyIssues.js")({
        core: core(),
        methods: {},
        text,
        flag: x => x === true || x === "Y"
    })
    const {issueNumber, workEffortId} = issues.fileIssue({
        r: {repo, git},
        partyId,
        title,
        source: buildIncidentBody(incident, regressions),
        confidential: true,
        confirmed: true,
        canModerate: true
    })
    const requestId = makeRequest(
        repositoryId,
        workEffortId,
        {
            requestTypeEnumId: "RqtBugFix",
            requestName: title,
            requestDate: incident.detectedDate || core().forum.now(),
            filedByPartyId: partyId
        },
        ["auto", first?.metric, productCodeOf(repo, incident.serviceName)]
    )
    ensureRequestRecord(requestId, INCIDENT, monitorIncidentId)
    call("create#" + FILING, {
        monitorIncidentId,
        siteId: repo.siteId,
        repositoryId,
        issueNumber,
        requestId,
        incidentStatusId: "MicOpen"
    })
    return true
}

// Whether the issue's task is still closed as the incident's end left it: not opened and closed since, nor given another resolution
const closedByEnd = (task, closedDate) =>
    closedDate != null &&
    task.statusId === "WeComplete" &&
    task.resolutionEnumId === "WerCompleted" &&
    task.actualCompletionDate != null &&
    ec.user.timestampMillis(task.actualCompletionDate) === ec.user.timestampMillis(closedDate)

// What is filed follows the incident when that goes to another status, and only then: any other change of it leaves the issue and the
// request as people have them. Its end closes an open issue, and its return opens the issue again that its end closed. The task and
// the row that says who closed it change together. moves false: the status is noted alone.
function followStatus(monitorIncidentId, moves) {
    // the row first: one change of an incident at a time, each by what the incident is then
    const filing = find(FILING, {monitorIncidentId}).forUpdate(true).one()
    const {statusId} = one(INCIDENT, {monitorIncidentId})
    if (filing.incidentStatusId === statusId) return
    const {repositoryId, issueNumber, requestId} = filing
    // then the issue's, as Smithy's own close and followReportIssue have it
    const workEffortId = find(ISSUE, {repositoryId, issueNumber}).forUpdate(true).one()?.workEffortId
    const task = workEffortId ? one(WORK, {workEffortId}) : null
    const move = to => uncheckedCall("mantle.work.TaskServices.set#TaskStatus", {workEffortId, statusId: to}).statusChanged
    let {closedDate} = filing
    if (task && moves && statusId === "MicResolved") {
        if (!closedStatus(task.statusId)) closedDate = move("WeComplete") ? one(WORK, {workEffortId}).actualCompletionDate : null
    } else if (task && moves && closedDate != null) {
        if (closedByEnd(task, closedDate)) {
            const {transitionList} = call("mantle.work.TaskServices.get#TaskStatusFlow", {workEffortId})
            const open = Array.from(transitionList || []).find(({toStatusId}) => !closedStatus(toStatusId))
            if (!open) throw Object.assign(new Error("its status flow has no way there"), {moquiRefusal: true})
            move(open.toStatusId)
        }
        closedDate = null
    }
    call("update#" + FILING, {monitorIncidentId, incidentStatusId: statusId, closedDate})
    if (!requestId || !["MicMitigating", "MicMonitoring"].includes(statusId)) return
    // locked, as the request may just be completed with its issue
    const request = find(REQUEST, {requestId}).forUpdate(true).one()
    if (["ReqSubmitted", "ReqReviewed"].includes(request?.statusId)) call("update#" + REQUEST, {requestId, statusId: "ReqInProgress"})
}
function followIncident(monitorIncidentId) {
    try {
        apart(() => followStatus(monitorIncidentId, true))
    } catch (error) {
        // a fault is tried again at the incident's next change. A task that may not go there, as one with open work under it may
        // not be completed, stays as it is, for people to decide.
        if (ec.message.isFault(error)) throw error
        ec.logger.warn("The issue of client incident " + monitorIncidentId + " does not follow its status: " + error.message)
        apart(() => followStatus(monitorIncidentId, false))
    }
}

// The tag of the incident's metric, which a regression that joined it later may bring
function tagMetric(monitorIncidentId) {
    const {requestId} = find(FILING, {monitorIncidentId}).forUpdate(true).one()
    if (requestId) tagRequest(requestId, one(REQUEST, {requestId})?.organizationPartyId, [regressionsOf(monitorIncidentId)[0]?.metric])
}

function fileIncidentSystem(monitorIncidentId) {
    const nothing = {filed: false, created: false}
    const config = inbox()
    const incident = config && one(INCIDENT, {monitorIncidentId})
    if (incident?.source !== "client") return nothing
    let filing = one(FILING, {monitorIncidentId})
    let created = false
    if (!filing) {
        const target = resolveRepositoryForIncident(incident, config)
        if (!target) return nothing
        created = apart(() => makeIncidentIssue(monitorIncidentId, target.repo.repositoryId, target.git))
        filing = one(FILING, {monitorIncidentId})
    }
    // a repository that was taken out of the setting gets no more of it
    else if (!Object.values(config.projects || {}).some(project => project?.repositoryId === filing.repositoryId)) return nothing
    followIncident(monitorIncidentId)
    apart(() => tagMetric(monitorIncidentId))
    const {siteId, repositoryId, issueNumber, requestId} = filing
    return {filed: true, created, siteId, repositoryId, issueNumber: Number(issueNumber), requestId}
}

const fileIncident = monitorIncidentId => ec.artifactExecution.runAsSystem(() => fileIncidentSystem(monitorIncidentId))

;({queueReportRequest, queueApprovedReport, recordReportRequest, queueFollowIssue, followIssue, queueIncident, fileIncident})
