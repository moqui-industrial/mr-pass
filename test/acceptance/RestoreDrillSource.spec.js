// The restore drill's source (Dogfood DG9 G; docs/Run-Deploy.md, "A restore drill"; scripts/restore-drill.sh runs it):
// on a scratch instance (kept with --keep), a Smithy site with a db repository of two commits, an issue, a topic in its
// group's forum and a pipeline run whose job log is stored in the content database. The script then dumps that
// instance's two databases with moqui save-db, as the nightly job does (pg_dump, custom format; the job's own service
// skips in a test process, which has no embedded cluster of its own), and RestoreDrillCheck reads the same records on
// the instance the dumps were restored to. Run: scripts/restore-drill.sh (alone it makes the records only)
const fixtures = () => ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
const SITE = "RESTORE_DRILL"
const HOST = "restore-drill.example.test"
const t = {}
// create# takes no createdDate from its caller (a creation stamp is the clock's): a log chunk made earlier is set by name
function agedChunk(fields) {
    const was = ec.artifactExecution.disableAuthz()
    try {
        const chunk = ec.entity.makeValue("moqui.resource.GitRunLogChunk")
        chunk.setFields(fields, true, null, null)
        chunk.set("createdDate", new Date(fields.createdDate))
        chunk.create()
    } finally {
        if (!was) ec.artifactExecution.enableAuthz()
    }
}
spec({
    requires: ["git"],
    setupSpec() {
        login("john.doe")
    }
})
feature("the records the drill restores: a db repository, an issue, a forum topic and a run with its stored log", {
    when() {
        const f = fixtures()
        f.site(SITE, HOST)
        const group = f.group(SITE, "drill", "public")
        const made = f.repository(SITE, group, "code", "public", {"README.md": "# Restore drill\n\nThe first commit.\n"})
        f.commit(made.repositoryId, "Second drill commit", {"src/drill.txt": "restored from a backup\n"})
        f.issuesOn(SITE, made.repositoryId)
        const issue = f.issue(SITE, made.repositoryId, {title: "Drill issue", body: "An issue that **survives** a restore."})
        const topic = f.topic(SITE, f.forumOn(SITE, {groupId: group}), "Drill topic", "A topic that survives a restore.")
        // a run that ended two hours ago, its log chunks stored as one content blob by the daily retention, as the engine
        // leaves an ended job's; it is the chunk's age, set by name (agedChunk), that lets retention collect it
        f.run("update#mantle.smithy.SmithyRepository", {repositoryId: made.repositoryId, pipelinesEnabled: "Y"})
        const ended = ec.user.timestampMillis(ec.user.nowTimestamp) - 2 * 3600000
        for (const [entity, fields] of [
            ["moqui.resource.GitPipelineRun", {pipelineRunId: "RESTORE_DRILL_RUN", repositoryId: made.repositoryId, runNum: 1, pipelineName: "check",
                definitionSource: "file", event: "push", refName: "refs/heads/main", commitId: made.commitId, trusted: "Y", statusId: "GciSuccess",
                createdDate: ended, startedDate: ended, finishedDate: ended}],
            ["moqui.resource.GitJobRun", {gitJobRunId: "RESTORE_DRILL_JOB", pipelineRunId: "RESTORE_DRILL_RUN", repositoryId: made.repositoryId, jobName: "unit",
                attempt: 1, statusId: "GciSuccess", nextChunkSeq: 2, startedDate: ended, finishedDate: ended}],
            ["moqui.resource.GitRunLogChunk", {gitJobRunId: "RESTORE_DRILL_JOB", chunkSeq: 1, byteOffset: 0, chunkText: "drill: the log of a run\n", createdDate: ended}]
        ])
            if (entity === "moqui.resource.GitRunLogChunk") agedChunk(fields)
            else f.run("create#" + entity, fields)
        f.run("org.moqui.git.GitCiServices.expire#RunData", {})
        Object.assign(t, {repositoryId: made.repositoryId})
        return {
            issue,
            topic,
            job: ec.entity.find("moqui.resource.GitJobRun").condition("gitJobRunId", "RESTORE_DRILL_JOB").disableAuthz().one()
        }
    },
    then({issue, topic, job}) {
        issue.issueNumber === 1
        !!topic
        !!job.logBlobId
    }
})
