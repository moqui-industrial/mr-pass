// CC0 1.0 Universal plus Grant of Patent License. See LICENSE.md.
// Only the web request, project settings and reply channel are fixtures. Use real issue and receipt transactions.
const siteId = "TEST_REPORT"
let settings, report, repositoryId
const projects = {}
spec({
    requires: ["git"],
    setupSpec() {
        login("john.doe")
        const fixture = ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
        fixture.site(siteId, "reports.example.test")
        const group = fixture.group(siteId, "test-reports", "private")
        // The forum limits consecutive submissions by one reporter. Isolate each story in its own repository.
        for (const name of ["retry", "failure", "conflict", "batch"]) {
            const repo = fixture.repository(siteId, group, name, "private")
            fixture.issuesOn(siteId, repo.repositoryId)
            projects[name] = {id: repo.repositoryId, path: repo.repositoryPath}
        }
    }
})
function start(name, operationId) {
    const repo = projects[name]
    repositoryId = repo.id
    settings = {enabled: true, projects: {[repo.path]: {repositoryId}}}
    report = {
        project: repo.path,
        operationId,
        confidential: true,
        format: "local.issue.v1",
        reason: "missing",
        evidence: {mode: "once", events: [{action: "ui.list.load", step: "data", outcome: "failed", ms: 42}]}
    }
    return report
}
function send(packets, interrupt = false) {
    return parallel(
        packets.length,
        (thread, input) => {
            let response, cache
            const context = {
                user: ec.user,
                artifactExecution: ec.artifactExecution,
                web: {
                    request: {getHeader: key => (key === "x-app-report" ? "1" : null)},
                    parameters: {packet: input.packets[thread]},
                    response: {
                        setHeader: (k, v) => {
                            if (k === "Cache-Control") cache = v
                        }
                    },
                    sendJsonResponse: data => {
                        if (input.interrupt && data.accepted) throw Error("synthetic precommit interruption")
                        response = data
                    }
                },
                factory: {getConfValue: name => (name === "pass@anonymous-reports" ? input.config : "")},
                resource: ec.resource
            }
            // Load only the checked-in handler. Never execute packet data as code.
            const source = ec.resource.getLocationText("component://mr-pass/screen/Smithy/AnonymousReports.js")
            const {submit} = runInContext(source, {ec: context})
            submit(input.siteId)
            if (!response || cache !== "no-store") throw Error("Missing receipt or cache policy")
            return response
        },
        {siteId, interrupt, config: JSON.stringify(settings), packets: packets.map(p => JSON.stringify(p))},
        {transaction: true, timeout: 30}
    )
}
function persisted() {
    const rows = name => Array.from(ec.entity.find(name).condition({siteId, repositoryId}).disableAuthz().list())
    const issues = rows("mantle.smithy.SmithyIssue")
    const evidence = rows("pass.smithy.ReportEvidence")
    const receipts = rows("pass.smithy.ReportReceipt")
    return {
        issues: issues.length,
        confidential: issues.every(i => i.confidential === "Y"),
        evidence: evidence.length,
        receipts: receipts.length,
        linked: evidence.every(e => issues.some(i => i.issueNumber === e.issueNumber))
    }
}

feature("competing retries and a lost response leave one durable confidential issue", {
    when() {
        start("retry", "aaaa0000-bbbb-4000-8000-eeeeeeeeeeee")
        const before = persisted()
        const replies = send([report, report, report, report])
        const committed = persisted()
        // A disconnected client does not know which attempt committed. Reuse its original operation.
        const [recovered, conflict] = send([report, {...report, reason: "slow"}])
        const after = persisted()
        return {before, replies, committed, recovered, conflict, after}
    },
    then({before, replies, committed, recovered, conflict, after}) {
        before.issues === before.receipts
        before.evidence === before.receipts
        replies.length === 4
        replies.every(r => r.accepted === true && r.operationId === report.operationId)
        committed.issues === before.issues + 1
        committed.receipts === before.receipts + 1
        committed.evidence === before.evidence + 1
        committed.confidential === true
        committed.linked === true
        recovered.accepted === true
        recovered.operationId === report.operationId
        conflict.accepted === false
        JSON.stringify(after) === JSON.stringify(committed)
    }
})

feature("a failed transaction leaves no issue or receipt and the same operation can recover", {
    when() {
        const packet = start("failure", "aaaa0001-bbbb-4000-8000-eeeeeeeeeeee")
        const before = persisted()
        let interrupted = false
        try {
            send([packet], true)
        } catch (error) {
            if (!String(error).includes("synthetic precommit interruption")) throw error
            interrupted = true
        }
        const rolledBack = persisted()
        const [retry] = send([packet])
        const after = persisted()
        return {before, interrupted, rolledBack, retry, after}
    },
    then({before, interrupted, rolledBack, retry, after}) {
        interrupted === true
        JSON.stringify(rolledBack) === JSON.stringify(before)
        retry.accepted === true
        after.issues === before.issues + 1
        after.receipts === before.receipts + 1
        after.evidence === before.evidence + 1
        after.linked === true
    }
})

feature("different submissions racing for one identifier preserve only the winning reason", {
    when() {
        const packet = start("conflict", "aaaa0002-bbbb-4000-8000-eeeeeeeeeeee")
        const packets = [packet, {...packet, reason: "slow"}]
        const before = persisted()
        const replies = send(packets)
        const after = persisted()
        const row = ec.entity
            .find("pass.smithy.ReportEvidence")
            .condition({siteId, repositoryId, source: "manual", operationId: packet.operationId})
            .disableAuthz()
            .one()
        const accepted = packets.filter((p, i) => replies[i].accepted)
        const replay = send(packets)
        const reviewed = ec.service
            .sync()
            .name("pass.ReportEvidenceServices.review#ReportEvidence")
            .parameters({siteId, repositoryId})
            .call().summary
        // only a system administrator reviews
        login("joe.developer")
        ec.message.pushErrors()
        let refused = ""
        try {
            ec.service
                .sync()
                .name("pass.ReportEvidenceServices.review#ReportEvidence")
                .parameters({siteId, repositoryId})
                .disableAuthz()
                .call()
            refused = ec.message.getErrorsString()
        } catch (error) {
            refused = String(error.message)
        } finally {
            ec.message.clearErrors()
            ec.message.popErrors()
            login("john.doe")
        }
        const matches = reviewed.groups.flatMap(g => g.reports).filter(r => r.issueNumber === row?.issueNumber)
        return {before, after, replies, replay, accepted, matches, refused, reason: row?.reasonCode, finalState: persisted()}
    },
    then({before, after, replies, replay, accepted, matches, refused, reason, finalState}) {
        refused.includes("Review denied")
        accepted.length === 1
        accepted[0]?.reason === reason
        replies.filter(r => r.accepted === false).length === 1
        replies.every((r, i) => r.accepted === replay[i].accepted)
        after.issues === before.issues + 1
        after.receipts === before.receipts + 1
        after.evidence === before.evidence + 1
        after.linked === true
        matches.length === 1
        matches[0]?.reason === reason
        JSON.stringify(after) === JSON.stringify(finalState)
    }
})

feature("independent batches need a second opt-in, stay out of issues and expire with their retry keys", {
    when() {
        start("batch", "aaaa0003-bbbb-4000-8000-eeeeeeeeeeee")
        const packet = {
            project: report.project,
            operationId: report.operationId,
            format: "local.telemetry.v1",
            evidence: {mode: "shared", events: report.evidence.events}
        }
        const [off] = send([packet])
        settings.projects[report.project].telemetryEnabled = true
        const [accepted, retry] = send([packet, packet])
        const stored = persisted()
        ec.entity
            .find("pass.smithy.ReportEvidence")
            .condition({siteId, repositoryId, source: "shared", operationId: packet.operationId})
            .disableAuthz()
            .updateAll({receivedDate: new Date(Date.now() - 8 * 86400000)})
        const services = "pass.ReportEvidenceServices."
        const summary = ec.service
            .sync()
            .name(services + "review#ReportEvidence")
            .parameters({siteId, repositoryId})
            .call().summary
        ec.service
            .sync()
            .name(services + "expire#ReportEvidence")
            .call()
        return {off, accepted, retry, stored, summary, after: persisted()}
    },
    then({off, accepted, retry, stored, summary, after}) {
        off.accepted === false
        accepted.accepted === true && retry.accepted === true
        stored.evidence === 1 && stored.issues === 0 && stored.receipts === 0
        summary.groups.length === 0
        after.evidence === 0
    }
})
