// The restore drill's check (Dogfood DG9 G; docs/Run-Deploy.md, "A restore drill"; scripts/restore-drill.sh runs it):
// on the instance a backup of RestoreDrillSource's was restored to (moqui load-save into an empty cluster; --db
// existing), Smithy reads what the source made: the db repository's two commits and its files (git objects and refs
// in the database), the issue with its text, the topic in the group's forum, and the run with its job's log (a blob of
// the content database, which the backup dumps beside the main one). Where nothing was restored it is skipped.
const fixtures = () => ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
const SITE = "RESTORE_DRILL"
spec({
    requires: ["git"],
    setupSpec() {
        login("john.doe")
        // a database nothing was restored to (a suite's run of every acceptance spec) has no drill: skipped, not failed
        if (!ec.entity.find("mantle.public.PublicSite").condition("siteId", SITE).disableAuthz().one())
            skip("no restored drill here: scripts/restore-drill.sh restores RestoreDrillSource's dumps, then runs this")
    }
})
feature("the restored instance reads the repository, the issue, the forum topic and the run's log", {
    when() {
        const f = fixtures()
        const found = f.operation("resolveSmithyPath", {siteId: SITE, path: "drill/code"})
        const repositoryId = found.repositoryId
        const commits = (f.operation("findCommits", {siteId: SITE, repositoryId, refPath: "main"}).commitList || []).map(c => c.message || c.title || c.subject)
        const readme = f.operation("getBlob", {siteId: SITE, repositoryId, refPath: "main/README.md", plain: true})
        const added = f.operation("getBlob", {siteId: SITE, repositoryId, refPath: "main/src/drill.txt", plain: true})
        const issue = f.operation("getIssue", {siteId: SITE, repositoryId, issueNumber: 1})
        // the group's forum category, as its pages find it
        const group = f.operation("resolveSmithyPath", {siteId: SITE, path: "drill"})
        const scope = ec.resource.script("component://mr-pass/screen/Smithy/Smithy.js").groupShell(SITE, group.groupId, "/code", "/code/drill").forumScope
        const topics = f.operation("findTopics", {siteId: SITE, scopeContactListId: scope?.contactListId, limit: 30})
        const log = f.operation("getJobLog", {siteId: SITE, repositoryId, runNum: 1, jobRunId: "RESTORE_DRILL_JOB", watch: false})
        return {
            kind: found.kind,
            commits: JSON.stringify(commits),
            readme: JSON.stringify(readme),
            added: JSON.stringify(added),
            issue,
            topics: JSON.stringify(topics),
            log
        }
    },
    then({kind, commits, readme, added, issue, topics, log}) {
        kind === "repository"
        commits.includes("Second drill commit")
        commits.includes("First commit")
        readme.includes("The first commit.")
        added.includes("restored from a backup")
        issue.issue.title === "Drill issue"
        topics.includes("Drill topic")
        log.finished === true
        String(log.text).includes("drill: the log of a run")
    }
})
