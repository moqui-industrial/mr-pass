// CC0 1.0 Universal plus Grant of Patent License. See LICENSE.md.
// Regression spec for confidential report Requests, client MonitorIncident EECA filing, and incident linking:
// - Manual reports create a confidential SmithyIssue + CommunicationEvent and, once the forum does not hold them, a typed
//   Request + RequestWorkEffort + RecordTag rows, which follows its issue when that is closed and opened again.
// - A MonitorIncident of source client is filed once, after its commit, as one confidential SmithyIssue + Request + RequestRecord +
//   RequestWorkEffort + RecordTag rows (IncidentFiling). Its issue follows its status, and what people did with the issue stands.
//   Other incidents are ignored, and so is one whose service no project of pass@anonymous-reports has.
// - Manual reports match open client incidents filed in the same repository by attached evidence first, else version,
//   and link via RequestRecord without merging or leaking confidential report text.
// Run: ./moq test mr-pass --spec AppIssueFiling
const SITE = "TEST_APP_ISSUES"
const projects = {}

spec({
    requires: ["git"],
    setupSpec() {
        login("john.doe")
        const fixture = ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
        fixture.site(SITE, "issues.example.test")
        const group = fixture.group(SITE, "demo-products", "private")
        for (const slug of ["demo-manual", "demo-auto", "demo-match"]) {
            const repo = fixture.repository(SITE, group, slug, "private")
            fixture.issuesOn(SITE, repo.repositoryId)
            projects[slug] = {id: repo.repositoryId, path: repo.repositoryPath, slug}
        }
        // the incidents' repositories are those of this setting
        const named = ["demo-auto", "demo-match"].map(slug => [projects[slug].path, {repositoryId: projects[slug].id}])
        named[1][1].serviceName = "match-app"
        setConf("pass@anonymous-reports", JSON.stringify({enabled: true, projects: Object.fromEntries(named)}))
    }
})

const change = (entity, fields) => ec.service.sync().name("update#" + entity).parameters(fields).disableAuthz().call()
// The forum holds a reporter's first posts for review: approved here, as its moderator does
function approveHeld(repositoryId) {
    for (const issue of ec.entity.find("mantle.smithy.SmithyIssue").condition({repositoryId}).disableAuthz().list()) {
        const state = ec.entity
            .find("mantle.forum.ForumPostState")
            .condition("communicationEventId", issue.rootCommEventId)
            .disableAuthz()
            .one()
        if (state?.statusId === "FpsPending")
            change("mantle.forum.ForumPostState", {communicationEventId: issue.rootCommEventId, statusId: "FpsApproved"})
    }
    ec.factory.waitWorkerPoolEmpty(50)
}

function sendManual(slug, packet, approve = true) {
    const repo = projects[slug]
    // Clear the per-reporter forum post cooldown and daily count between back-to-back test reports (no sleeps).
    ec.entity
        .find("mantle.forum.ForumMemberState")
        .condition("siteId", SITE)
        .disableAuthz()
        .updateAll({lastPostedDate: null, dayKey: null})
    const config = JSON.stringify({enabled: true, projects: {[repo.path]: {repositoryId: repo.id}}})
    const results = parallel(
        1,
        (_thread, input) => {
            let response = null
            const context = {
                user: ec.user,
                artifactExecution: ec.artifactExecution,
                logger: ec.logger,
                factory: {
                    getConfValue: name => (name === "pass@anonymous-reports" ? input.config : null)
                },
                web: {
                    request: {getHeader: key => (key === "x-app-report" ? "1" : null)},
                    parameters: {packet: input.packet},
                    response: {setHeader: () => {}},
                    sendJsonResponse: data => {
                        response = data
                    }
                },
                resource: ec.resource
            }
            const source = ec.resource.getLocationText("component://mr-pass/screen/Smithy/AnonymousReports.js")
            const submit = new Function("ec", source + "\nreturn submit")(context)
            submit(input.siteId)
            return response
        },
        {siteId: SITE, config, packet: JSON.stringify({project: repo.path, confidential: true, format: "local.issue.v1", ...packet})},
        {transaction: true, timeout: 30}
    )
    ec.factory.waitWorkerPoolEmpty(50)
    if (approve) approveHeld(repo.id)
    return results[0]
}

function tagCodesOf(requestId) {
    const tags = Array.from(
        ec.entity
            .find("mantle.record.RecordTag")
            .condition({recordEntityName: "mantle.request.Request", recordId: requestId, thruDate: null})
            .disableAuthz()
            .list()
    )
    return tags
        .map(tag => {
            const def = ec.entity
                .find("mantle.record.RecordTagDefinition")
                .condition("recordTagDefinitionId", tag.recordTagDefinitionId)
                .disableAuthz()
                .one()
            return def?.tagCode || null
        })
        .filter(Boolean)
        .sort()
}

function requestForIssue(repositoryId, issueNumber) {
    const issue = ec.entity
        .find("mantle.smithy.SmithyIssue")
        .condition({repositoryId, issueNumber})
        .disableAuthz()
        .one()
    if (!issue) return null
    const rw = ec.entity
        .find("mantle.request.RequestWorkEffort")
        .condition("workEffortId", issue.workEffortId)
        .disableAuthz()
        .one()
    const req = rw
        ? ec.entity.find("mantle.request.Request").condition("requestId", rw.requestId).disableAuthz().one()
        : null
    return {issue, req, rw, tags: req ? tagCodesOf(req.requestId) : []}
}

feature("P2: manual reports create a confidential issue, typed Request, work link and tags; the Request follows its issue", {
    when() {
        const repoId = projects["demo-manual"].id
        const cases = [
            {reason: "incorrect", expectedType: "RqtBugFix", op: "10000001-bbbb-4000-8000-eeeeeeeeeeee", title: "Wrong total"},
            {reason: "missing", expectedType: "RqtNewFeature", op: "10000002-bbbb-4000-8000-eeeeeeeeeeee", title: "Missing filter"},
            {reason: "other", expectedType: "RqtSupport", op: "10000003-bbbb-4000-8000-eeeeeeeeeeee", title: "Need guidance"}
        ]
        const held = []
        const results = cases.map(c => {
            const packet = {operationId: c.op, reason: c.reason, title: c.title, body: "Private report body " + c.reason}
            const reply = sendManual("demo-manual", packet, false)
            const filed = ec.entity
                .find("mantle.smithy.SmithyIssue")
                .condition({repositoryId: repoId})
                .orderBy("-issueNumber")
                .disableAuthz()
                .list()[0]
            const state = ec.entity
                .find("mantle.forum.ForumPostState")
                .condition("communicationEventId", filed.rootCommEventId)
                .disableAuthz()
                .one()
            if (state.statusId === "FpsPending") held.push(requestForIssue(repoId, filed.issueNumber).req)
            approveHeld(repoId)
            const ev = ec.entity
                .find("pass.smithy.ReportEvidence")
                .condition({siteId: SITE, repositoryId: repoId, source: "manual", operationId: c.op})
                .disableAuthz()
                .one()
            const linked = ev ? requestForIssue(repoId, ev.issueNumber) : null
            return {
                expectedType: c.expectedType,
                reason: c.reason,
                reply,
                confidential: linked?.issue?.confidential || null,
                requestTypeEnumId: linked?.req?.requestTypeEnumId || null,
                requestStatusId: linked?.req?.statusId || null,
                requestDescription: linked?.req?.description || null,
                hasWorkLink: !!linked?.rw,
                tags: linked?.tags || []
            }
        })
        // the issue of the first report closed, opened again and closed as a duplicate
        const statusOf = issueNumber => {
            const {req} = requestForIssue(repoId, issueNumber)
            return req && [req.statusId, req.requestResolutionEnumId].join()
        }
        const issueStatus = (statusId, resolutionEnumId, issueNumber = 1) => {
            const {workEffortId} = requestForIssue(repoId, issueNumber).issue
            change("mantle.work.effort.WorkEffort", {workEffortId, statusId, resolutionEnumId})
            ec.factory.waitWorkerPoolEmpty(50)
            return statusOf(issueNumber)
        }
        const followed = [
            issueStatus("WeComplete", "WerCompleted"),
            issueStatus("WeInProgress", null),
            issueStatus("WeCancelled", "WerDuplicate")
        ]
        // one closed while it was held, and one of a reporter whose posts are held no more
        const report = operationId => ({operationId, reason: "slow", title: "Slow list", body: "Private report body"})
        sendManual("demo-manual", report("10000004-bbbb-4000-8000-eeeeeeeeeeee"), false)
        issueStatus("WeCancelled", "WerCannotReproduce", 4)
        approveHeld(repoId)
        const closedWhileHeld = statusOf(4)
        ec.entity.find("mantle.forum.ForumMemberState").condition("siteId", SITE).disableAuthz().updateAll({approvedContributions: 2})
        sendManual("demo-manual", report("10000005-bbbb-4000-8000-eeeeeeeeeeee"), false)
        return {results, held, followed, closedWhileHeld, notHeld: statusOf(5)}
    },
    then({results, held, followed, closedWhileHeld, notHeld}) {
        // the first posts of a reporter are held, and have no Request until they are approved
        held.length > 0 && held.every(req => req == null)
        followed.join(" ") === "ReqCompleted,RrFixed ReqInProgress,RrUnresolved ReqCompleted,RrDuplicate"
        closedWhileHeld === "ReqCompleted,RrCantReproduce"
        notHeld === "ReqSubmitted,RrUnresolved"
        results.length === 3
        results.every(r => r.reply?.accepted === true)
        results.every(r => r.confidential === "Y")
        results.every(r => r.requestTypeEnumId === r.expectedType)
        results.every(r => r.requestStatusId === "ReqSubmitted")
        results.every(r => r.requestDescription == null)
        results.every(r => r.hasWorkLink === true)
        results.every(r => r.tags.includes("manual") && r.tags.includes(r.reason))
    }
})

// An incident made or changed, with what is filed of it, which follows after the commit
function incident(verb, fields) {
    ec.service.sync().name(verb + "#moqui.monitor.MonitorIncident").parameters(fields).disableAuthz().call()
    ec.factory.waitWorkerPoolEmpty(50)
}
const newIncident = fields => {
    const monitorIncidentId = "INC_" + ec.user.randomString(8)
    const defaults = {statusId: "MicOpen", severity: "major", source: "client", detectedDate: ec.user.nowTimestamp}
    incident("create", {monitorIncidentId, ...defaults, ...fields})
    return monitorIncidentId
}
const rowsOf = (entity, condition) => Array.from(ec.entity.find(entity).condition(condition).disableAuthz().list())
const requestLinks = monitorIncidentId =>
    rowsOf("mantle.request.RequestRecord", {recordEntityName: "moqui.monitor.MonitorIncident", recordId: monitorIncidentId})
// What an incident was filed as, now: how many issues and requests, and the states of its own
function filed(monitorIncidentId) {
    const filing = rowsOf("pass.smithy.IncidentFiling", {monitorIncidentId})[0]
    const {repositoryId, issueNumber, requestId} = filing
    const issue = rowsOf("mantle.smithy.SmithyIssue", {repositoryId, issueNumber})[0]
    const [task] = rowsOf("mantle.work.effort.WorkEffort", {workEffortId: issue.workEffortId})
    const [request] = rowsOf("mantle.request.Request", {requestId})
    return {workEffortId: issue.workEffortId, issueNumber, requestId, confidential: issue.confidential, task: task.statusId, request: request.statusId}
}
const states = monitorIncidentId => {
    const {task, request} = filed(monitorIncidentId)
    return task + " " + request
}
const setTask = (fields, verb = "set#TaskStatus") => {
    ec.service.sync().name("mantle.work.TaskServices." + verb).parameters(fields).disableAuthz().call()
    ec.factory.waitWorkerPoolEmpty(50)
}
const issuesIn = slug => rowsOf("mantle.smithy.SmithyIssue", {repositoryId: projects[slug].id}).length

feature("P3: a client incident is filed once, after it is saved, and its issue is closed at its end and opened again when it is back", {
    when() {
        newIncident({title: "Server error spike", source: "regression", serviceName: "demo-auto", version: "1.0.0"})
        const afterServer = issuesIn("demo-auto")

        // a title is a client's words: any characters
        const title = "Completion drop in <ExampleTask>"
        const id = newIncident({title, serviceName: "demo-auto", version: "1.1.0"})
        const first = filed(id)
        ec.service
            .sync()
            .name("create#moqui.monitor.MonitorRegression")
            .parameters({
                monitorRegressionId: "REG_" + ec.user.randomString(8),
                serviceName: "demo-auto",
                metric: "completion",
                baselineVersion: "1.0.0",
                candidateVersion: "1.1.0",
                baselineValue: 0.95,
                candidateValue: 0.62,
                statusId: "MrgOpen",
                monitorIncidentId: id
            })
            .disableAuthz()
            .call()
        // a regression that joins the incident later: the tag of its metric comes with the incident's next change
        incident("update", {monitorIncidentId: id, severity: "critical"})
        const links = requestLinks(id)
        const request = rowsOf("mantle.request.Request", {requestId: first.requestId})[0]
        const tags = tagCodesOf(first.requestId)

        const steps = {}
        for (const statusId of ["MicMonitoring", "MicResolved", "MicReopened"]) {
            incident("update", {monitorIncidentId: id, statusId})
            steps[statusId] = states(id)
        }

        // one of a service that no project of the setting has: kept, and filed nowhere
        const otherId = newIncident({title: "Slow start", serviceName: "demo-manual"})
        return {
            afterServer,
            first,
            links: links.map(link => link.requestId),
            requestType: request.requestTypeEnumId,
            named: request.requestName === title,
            tags,
            steps,
            last: {issues: issuesIn("demo-auto"), requests: requestLinks(id).length},
            other: {
                kept: rowsOf("moqui.monitor.MonitorIncident", {monitorIncidentId: otherId}).length,
                filed: rowsOf("pass.smithy.IncidentFiling", {monitorIncidentId: otherId}).length
            }
        }
    },
    then({afterServer, first, links, requestType, named, tags, steps, last, other}) {
        afterServer === 0
        first.confidential === "Y"
        first.request === "ReqSubmitted"
        links == [first.requestId]
        requestType === "RqtBugFix"
        named === true
        tags == ["auto", "completion", "demo-auto"]
        steps.MicMonitoring === first.task + " ReqInProgress"
        steps.MicResolved === "WeComplete ReqCompleted"
        /^We(?!Complete|Closed|Cancelled)\w+ ReqInProgress$/.test(steps.MicReopened)
        last == {issues: 1, requests: 1}
        other == {kept: 1, filed: 0}
    }
})

feature("P3: what people do with an incident's issue stands, and an incident is saved whatever becomes of its issue", {
    when() {
        // closed by somebody: the incident goes on, ends and comes back
        const byHand = newIncident({title: "Stall in ExampleList", serviceName: "demo-auto"})
        setTask({workEffortId: filed(byHand).workEffortId, statusId: "WeCancelled"})
        const closed = [states(byHand)]
        for (const statusId of ["MicMitigating", "MicResolved", "MicReopened"]) {
            incident("update", {monitorIncidentId: byHand, statusId})
            closed.push(states(byHand))
        }

        // closed at the incident's end, opened again and closed by somebody (by a form of the task, which leaves its completion
        // date as it was), and the incident comes back
        const again = newIncident({title: "Stall in ExampleTree", serviceName: "demo-auto"})
        incident("update", {monitorIncidentId: again, statusId: "MicResolved"})
        const {workEffortId} = filed(again)
        const {transitionList} = ec.service.sync().name("mantle.work.TaskServices.get#TaskStatusFlow").parameters({workEffortId}).disableAuthz().call()
        const open = Array.from(transitionList).find(({toStatusId}) => !toStatusId.startsWith("WeC"))
        setTask({workEffortId, statusId: open.toStatusId}, "update#Task")
        const opened = states(again)
        setTask({workEffortId, statusId: "WeComplete"}, "update#Task")
        incident("update", {monitorIncidentId: again, statusId: "MicReopened"})
        const closedAgain = states(again)

        // work under it is still open: it is not completed, and the incident ends all the same
        const above = newIncident({title: "Stall in ExampleTable", serviceName: "demo-auto"})
        const task = rowsOf("mantle.work.effort.WorkEffort", {workEffortId: filed(above).workEffortId})[0]
        ec.service
            .sync()
            .name("create#mantle.work.effort.WorkEffort")
            .parameters({
                parentWorkEffortId: task.workEffortId,
                rootWorkEffortId: task.rootWorkEffortId,
                workEffortTypeEnumId: "WetTask",
                workEffortName: "Find the cause",
                statusId: "WeInProgress"
            })
            .disableAuthz()
            .call()
        const before = states(above)
        incident("update", {monitorIncidentId: above, statusId: "MicResolved"})
        const ended = rowsOf("moqui.monitor.MonitorIncident", {monitorIncidentId: above})[0].statusId

        // in one transaction with the incident nothing is filed yet
        const within = ec.transaction.runRequireNew(null, "Could not make an incident", () => {
            const monitorIncidentId = "INC_" + ec.user.randomString(8)
            ec.service
                .sync()
                .name("create#moqui.monitor.MonitorIncident")
                .parameters({monitorIncidentId, statusId: "MicOpen", source: "client", serviceName: "demo-auto", title: "Stall in ExampleChart"})
                .disableAuthz()
                .call()
            return {monitorIncidentId, filed: rowsOf("pass.smithy.IncidentFiling", {monitorIncidentId}).length}
        })
        ec.factory.waitWorkerPoolEmpty(50)
        return {
            closed,
            opened,
            closedAgain,
            before,
            after: states(above),
            ended,
            within: within.filed,
            // the project is taken out of the setting: the issue is followed no more
            removed: withConf("pass@anonymous-reports", JSON.stringify({enabled: true, projects: {}}), () => {
                incident("update", {monitorIncidentId: within.monitorIncidentId, statusId: "MicMitigating"})
                return states(within.monitorIncidentId)
            }),
            later: rowsOf("pass.smithy.IncidentFiling", {monitorIncidentId: within.monitorIncidentId}).length
        }
    },
    then({closed, opened, closedAgain, before, after, ended, within, removed, later}) {
        closed.every(state => state === "WeCancelled ReqCompleted")
        opened.endsWith(" ReqInProgress")
        closedAgain === "WeComplete ReqCompleted"
        after === before
        ended === "MicResolved"
        within === 0
        removed.endsWith(" ReqSubmitted")
        later === 1
    }
})

feature("P4: manual reports link to open client incidents by evidence first, else version, without merging or leaking text", {
    when() {
        const repoId = projects["demo-match"].id
        const incA = "INC_MA_" + ec.user.randomString(6)
        const incB = "INC_MB_" + ec.user.randomString(6)

        // Incident A (version 2.0.0) has evidence matching ui.list.load / data / failed
        incident("create", {
                monitorIncidentId: incA,
                title: "List load failures in demo-match",
                severity: "major",
                statusId: "MicOpen",
                source: "client",
                serviceName: "match-app",
                version: "2.0.0",
                detectedDate: new Date(Date.now() - 120000)
            })
        ec.service
            .sync()
            .name("create#moqui.monitor.MonitorIncidentEvidence")
            .parameters({
                monitorIncidentId: incA,
                evidenceSeqId: "01",
                evidenceDate: ec.user.nowTimestamp,
                kind: "regression",
                refId: "demo-match:ui.list.load/data/failed",
                summary: "Completion drop on ui.list.load/data/failed"
            })
            .disableAuthz()
            .call()
        const regAParams = {
            monitorRegressionId: "REG_MA_" + ec.user.randomString(6),
            serviceName: "match-app",
            metric: "completion",
            baselineVersion: "1.9.0",
            candidateVersion: "2.0.0",
            baselineValue: 0.96,
            candidateValue: 0.55,
            statusId: "MrgOpen",
            monitorIncidentId: incA
        }
        const regAVal = ec.entity.makeValue("moqui.monitor.MonitorRegression")
        if (regAVal.getEntityDefinition?.()?.isField?.("subject")) {
            regAParams.subject = "demo-match:ui.list.load/data/failed"
        }
        ec.service.sync().name("create#moqui.monitor.MonitorRegression").parameters(regAParams).disableAuthz().call()

        // Incident B (version 2.1.0) is for a different action
        incident("create", {
                monitorIncidentId: incB,
                title: "Media play stall in demo-match",
                severity: "major",
                statusId: "MicOpen",
                source: "client",
                serviceName: "match-app",
                version: "2.1.0",
                detectedDate: ec.user.nowTimestamp
            })
        ec.service
            .sync()
            .name("create#moqui.monitor.MonitorIncidentEvidence")
            .parameters({
                monitorIncidentId: incB,
                evidenceSeqId: "01",
                evidenceDate: ec.user.nowTimestamp,
                kind: "regression",
                refId: "demo-match:ui.media.play/ui/timeout",
                summary: "Timeout on ui.media.play"
            })
            .disableAuthz()
            .call()

        // Manual report 1: version 2.1.0 BUT attached evidence matches Incident A -> Priority 1 (evidence) wins!
        const canary1 = "CONFIDENTIAL_CANARY_EVIDENCE_TEXT"
        const op1 = "20000001-bbbb-4000-8000-eeeeeeeeeeee"
        const r1 = sendManual("demo-match", {
            operationId: op1,
            reason: "incorrect",
            version: "2.1.0",
            title: "List failed to load",
            body: canary1,
            evidence: {mode: "once", events: [{action: "ui.list.load", step: "data", outcome: "failed", ms: 85}]}
        })
        const ev1 = ec.entity
            .find("pass.smithy.ReportEvidence")
            .condition({siteId: SITE, repositoryId: repoId, source: "manual", operationId: op1})
            .disableAuthz()
            .one()
        const manual1 = requestForIssue(repoId, ev1.issueNumber)
        const linksA = Array.from(
            ec.entity
                .find("mantle.request.RequestRecord")
                .condition({recordEntityName: "moqui.monitor.MonitorIncident", recordId: incA})
                .disableAuthz()
                .list()
        ).map(l => l.requestId)

        // Check no confidential text leaked into Incident A's issue, task, or incident record
        const incAIssue = requestForIssue(repoId, filed(incA).issueNumber)
        const incAComm = ec.entity
            .find("mantle.party.communication.CommunicationEvent")
            .condition("communicationEventId", incAIssue.issue.rootCommEventId)
            .disableAuthz()
            .one()
        const incARow = ec.entity
            .find("moqui.monitor.MonitorIncident")
            .condition("monitorIncidentId", incA)
            .disableAuthz()
            .one()

        // Manual report 2: no matching evidence, version 2.1.0 -> Priority 2 (product + version) matches Incident B
        const canary2 = "CONFIDENTIAL_CANARY_VERSION_TEXT"
        const op2 = "20000002-bbbb-4000-8000-eeeeeeeeeeee"
        const r2 = sendManual("demo-match", {
            operationId: op2,
            reason: "other",
            version: "2.1.0",
            title: "General note on 2.1.0",
            body: canary2
        })
        const ev2 = ec.entity
            .find("pass.smithy.ReportEvidence")
            .condition({siteId: SITE, repositoryId: repoId, source: "manual", operationId: op2})
            .disableAuthz()
            .one()
        const manual2 = requestForIssue(repoId, ev2.issueNumber)
        const linksB = Array.from(
            ec.entity
                .find("mantle.request.RequestRecord")
                .condition({recordEntityName: "moqui.monitor.MonitorIncident", recordId: incB})
                .disableAuthz()
                .list()
        ).map(l => l.requestId)

        // Resolve Incident B and verify a new manual report on 2.1.0 does NOT link to the resolved incident
        incident("update", {monitorIncidentId: incB, statusId: "MicResolved"})
        const op3 = "20000003-bbbb-4000-8000-eeeeeeeeeeee"
        sendManual("demo-match", {
            operationId: op3,
            reason: "other",
            version: "2.1.0",
            title: "After resolve",
            body: "After resolve body"
        })
        const ev3 = ec.entity
            .find("pass.smithy.ReportEvidence")
            .condition({siteId: SITE, repositoryId: repoId, source: "manual", operationId: op3})
            .disableAuthz()
            .one()
        const manual3 = requestForIssue(repoId, ev3.issueNumber)
        const links3 = Array.from(
            ec.entity
                .find("mantle.request.RequestRecord")
                .condition({requestId: manual3.req.requestId, recordEntityName: "moqui.monitor.MonitorIncident"})
                .disableAuthz()
                .list()
        )

        return {
            r1,
            r2,
            manual1ReqId: manual1.req.requestId,
            incAReqId: incAIssue.req.requestId,
            manual1IssueNum: manual1.issue.issueNumber,
            incAIssueNum: incAIssue.issue.issueNumber,
            linksA,
            leaked1:
                String(incAComm?.body || "").includes(canary1) ||
                String(incARow?.summary || "").includes(canary1),
            manual2ReqId: manual2.req.requestId,
            linksB,
            links3Count: links3.length
        }
    },
    then({r1, r2, manual1ReqId, incAReqId, manual1IssueNum, incAIssueNum, linksA, leaked1, manual2ReqId, linksB, links3Count}) {
        r1.accepted === true
        r2.accepted === true
        // Linked via RequestRecord, NEVER merged into one Request or one Issue
        manual1ReqId !== incAReqId
        manual1IssueNum !== incAIssueNum
        linksA.includes(incAReqId)
        linksA.includes(manual1ReqId)
        !linksB.includes(manual1ReqId)
        leaked1 === false
        linksB.includes(manual2ReqId)
        links3Count === 0
    }
})
