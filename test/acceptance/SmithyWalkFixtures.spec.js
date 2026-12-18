// Smithy's golden-path walk's data (plan/design-smithy.md §19.1; test/acceptance/client/SmithyWalk): on the HTTP test community
// (PASS_HTTP, from ClientFixtures), Smithy mounted at /code beside the mounts the other fixtures made, a public group with a
// repository of two files with issues on, and a public account with a confirmed address that is a Maintainer of the group. It runs after
// the fixtures that store the site's mounts, which keep only the mounts they name. DG6: the group's forum is on, with a
// topic in its category, and a second public account with a confirmed address and no role writes in it (an account's own
// posts are ten seconds apart, so the walk's two writers are two accounts). DG14: the site walk's repository walk/site with
// docs, a release and a component, a stored redirect and an Owner of the group (client/SmithySiteWalk); the pipeline walk's
// merge requests, checks and failed run (client/SmithyPipelineWalk). Each record is made once.
const fixtures = () => ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
const SITE = "PASS_HTTP"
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
    dependsOn: ["ClientFixtures", "PortalFixtures"],
    requires: ["git"],
    setupSpec() {
        login("john.doe")
        ec.artifactExecution.disableAuthz()
    },
    cleanupSpec() {
        ec.artifactExecution.enableAuthz()
    }
})
feature("provision PASS_HTTP's Smithy with a group, a repository and its Maintainer", {
    when() {
        const f = fixtures()
        const mounted = () => ec.entity.find("mantle.public.PublicSiteApp").condition({siteId: SITE, appCode: "smithy"}).one()
        if (!mounted()) {
            const site = ec.entity.find("mantle.public.PublicSite").condition("siteId", SITE).one()
            const mounts = Array.from(ec.entity.find("mantle.public.PublicSiteApp").condition("siteId", SITE).list()).map(
                row => ({
                    appMountId: row.appMountId,
                    app: row.appCode,
                    pathPrefix: row.pathPrefix,
                    ...(row.targetId ? {targetId: row.targetId} : {})
                })
            )
            f.run("mantle.public.SiteServices.store#Mounts", {
                input: {
                    siteId: SITE,
                    expectedRevision: Number(site.policyRevision),
                    mounts: [...mounts, {app: "smithy", pathPrefix: "/code"}]
                }
            })
        }
        if (!ec.entity.find("mantle.smithy.SmithyGroup").condition({siteId: SITE, groupPath: "walk"}).one()) {
            const groupId = f.group(SITE, "walk", "public")
            f.repository(SITE, groupId, "guide", "public", {
                "README.md": "# Walk guide\n\nRead me first.\n",
                "src/hello.txt": "hello walker\n"
            })
            f.account(SITE, "pass.smithy.walker", {confirmed: true, role: "SmrMaintainer", groupId})
        }
        // DG3: the guide repository has issues on
        const guide = ec.entity.find("mantle.smithy.SmithyRepository").condition({siteId: SITE, repositoryPath: "walk/guide"}).one()
        if (guide.issuesEnabled !== "Y") f.issuesOn(SITE, guide.repositoryId)
        // DG6: the group's forum on (its Owner, the site's), with one topic in the group's category
        const walk = ec.entity.find("mantle.smithy.SmithyGroup").condition({siteId: SITE, groupPath: "walk"}).one()
        const scope = () => ec.resource.script("component://mr-pass/screen/Smithy/Smithy.js").groupShell(SITE, walk.smithyGroupId, "/code", "/code/walk").forumScope
        const category = scope()?.enabled ? scope().contactListId : f.forumOn(SITE, {groupId: walk.smithyGroupId})
        const topics = f.operation("findTopics", {siteId: SITE, scopeContactListId: category, limit: 30}).topicList || []
        if (!topics.some(topic => topic.title === "Walk topic")) f.topic(SITE, category, "Walk topic", "Talk about the **guide** here.")
        if (!ec.entity.find("moqui.security.UserAccount").condition("username", "pass.smithy.reader").one())
            f.account(SITE, "pass.smithy.reader", {confirmed: true, settled: true})
        return {
            forum: f.route(SITE, "127.0.0.1", "/code/walk/-/forum"),
            mount: mounted(),
            repository: f.route(SITE, "127.0.0.1", "/code/walk/guide"),
            issues: f.route(SITE, "127.0.0.1", "/code/walk/guide/-/issues")
        }
    },
    then({mount, repository, issues, forum}) {
        forum.screenPath === "/Smithy/GroupDetail/Forum"
        issues.screenPath === "/Smithy/RepositoryDetail/Issues"
        mount.pathPrefix === "/code"
        mount.disabled !== "Y"
        repository.screenPath === "/Smithy/RepositoryDetail/Files"
    }
})
// DG14 (client/SmithySiteWalk): walk/site, a component with docs at main and at the tag v1.0 and a published release of it;
// the site's redirect of the old path /old-walk-site to it; and pass.smithy.owner, an Owner of the group walk
feature("provision the site walk's repository with docs, a release and a component, a redirect and the group's Owner", {
    when() {
        const f = fixtures()
        const walk = ec.entity.find("mantle.smithy.SmithyGroup").condition({siteId: SITE, groupPath: "walk"}).one()
        const siteOf = () => ec.entity.find("mantle.smithy.SmithyRepository").condition({siteId: SITE, repositoryPath: "walk/site"}).one()
        if (!siteOf()) {
            const made = f.repository(SITE, walk.smithyGroupId, "site", "public", {
                "README.md": "# Walk site\n\nThe site walk's component.\n",
                "component.xml": '<?xml version="1.0" encoding="UTF-8"?>\n<component name="walk-site" version="1.0.0"/>\n',
                "docs/README.md": "# Walk docs\n\nStart with the [guide](guide.md).\n",
                "docs/guide.md": "# Walk guide v1\n\nThe first guide.\n"
            })
            // a release belongs to the repository's project, which its issues make
            f.turnOn(SITE, made.repositoryId, {docsEnabled: true, issuesEnabled: true})
            f.run("org.moqui.git.GitServices.create#GitRef", {repositoryId: made.repositoryId, refName: "v1.0", refType: "tag"})
            // main moves on past the tag: Docs at v1.0 is the first guide
            f.commit(made.repositoryId, "Second guide", {"docs/guide.md": "# Walk guide v2\n\nThe guide at main.\n"})
            const release = f.operation("storeRelease", {siteId: SITE, repositoryId: made.repositoryId, tag: "v1.0", name: "Walk site 1.0",
                notes: "The **first** release of the walk.", sourceFormat: "markdown", published: true, operationId: "pass-smithy-walk-release"})
            if (!release.tag) throw new Error("No release: " + release.message)
            const redirect = f.operation("storeRedirect", {siteId: SITE, oldPath: "/code/old-walk-site", targetPath: "/code/walk/site", operationId: "pass-smithy-walk-redirect"})
            if (redirect.kind) throw new Error("No redirect: " + redirect.message)
            f.account(SITE, "pass.smithy.owner", {confirmed: true, role: "SmrOwner", groupId: walk.smithyGroupId})
        }
        return {
            repository: siteOf(),
            docs: f.route(SITE, "127.0.0.1", "/code/walk/site/-/docs/v1.0/guide.md"),
            addons: f.route(SITE, "127.0.0.1", "/code/walk/-/addons.xml")
        }
    },
    then({repository, docs, addons}) {
        repository.docsEnabled === "Y"
        docs.screenPath === "/Smithy/RepositoryDetail/Docs"
        addons.screenPath === "/Smithy/GroupDetail/addons"
    }
})
// DG14 (client/SmithyPipelineWalk): main of walk/guide requires the check ci/check/unit. The branch walk-red's merge request
// has it failed, with run 901 whose job unit failed a test (rows as the engine writes them, since a spec cannot play the
// runner); walk-green's has it passed. The merge requests are made before pipelines are on, so the engine starts no run.
feature("provision the pipeline walk's merge requests, checks and failed run on walk/guide", {
    when() {
        const f = fixtures()
        const guide = ec.entity.find("mantle.smithy.SmithyRepository").condition({siteId: SITE, repositoryPath: "walk/guide"}).one()
        const repositoryId = guide.repositoryId
        const requestOf = branch => ec.entity.find("moqui.resource.GitMergeRequest").condition({repositoryId, sourceRef: branch}).one()
        if (!requestOf("walk-red")) {
            f.run("org.moqui.git.GitServices.store#GitBranchRule", {repositoryId, refPattern: "main", requiredStatusContexts: "ci/check/unit"})
            for (const branch of ["walk-red", "walk-green"]) {
                f.run("org.moqui.git.GitServices.create#GitRef", {repositoryId, refName: branch, refType: "branch"})
                f.run("org.moqui.git.GitServices.commit#GitFiles", {repositoryId, branch, message: "Change " + branch, fileMap: {["src/" + branch + ".txt"]: branch + "\n"}})
                f.operation("createMergeRequest", {siteId: SITE, repositoryId, sourceRef: branch, targetRef: "main", title: "Walk " + branch,
                    body: "A change for the pipeline walk.", operationId: "pass-smithy-walk-" + branch})
            }
            const red = requestOf("walk-red")
            const green = requestOf("walk-green")
            for (const [request, state, description] of [[red, "failure", "1 test failed"], [green, "success", "3 tests passed"]])
                f.run("org.moqui.git.GitServices.create#GitCommitStatus", {repositoryId, commitId: request.headCommitId, context: "ci/check/unit", state, description})
            f.run("update#mantle.smithy.SmithyRepository", {repositoryId, pipelinesEnabled: "Y"})
            const run = "PASS_SW_RUN901"
            const job = "PASS_SW_JOB901"
            // two hours ago: the daily retention (expire#RunData) then stores the ended job's chunks as its log, as the engine does;
            // it is the chunk's age, set by name (agedChunk), that lets retention collect it
            const now = ec.user.timestampMillis(ec.user.nowTimestamp) - 2 * 3600000
            const rows = [
                ["moqui.resource.GitPipelineRun", {pipelineRunId: run, repositoryId, runNum: 901, pipelineName: "check", definitionSource: "file", event: "merge-request",
                    mergeRequestId: red.mergeRequestId, refName: "refs/heads/walk-red", commitId: red.headCommitId, trusted: "Y", statusId: "GciFailure",
                    statusMessage: "1 test failed", createdDate: now, startedDate: now, finishedDate: now}],
                ["moqui.resource.GitJobRun", {gitJobRunId: job, pipelineRunId: run, repositoryId, jobName: "unit", attempt: 1, statusId: "GciFailure", image: "moqui-build",
                    nextChunkSeq: 2, testCount: 3, testFailedCount: 1, startedDate: now, finishedDate: now}],
                ["moqui.resource.GitJobStep", {gitJobRunId: job, stepSeq: 1, command: "./moq test walk", statusCode: "failure", exitCode: 1}],
                ["moqui.resource.GitRunLogChunk", {gitJobRunId: job, chunkSeq: 1, stepSeq: 1, byteOffset: 0, chunkText: "walk: 3 tests\nFAIL greets the walker\n", createdDate: now}],
                ["moqui.resource.GitRunTestFailure", {gitJobRunId: job, testSeq: 1, suiteName: "Walk", testName: "greets the walker", filePath: "src/hello.txt",
                    lineNumber: 1, message: "expected hello", durationMillis: 40}]
            ]
            for (const [entity, fields] of rows)
                if (entity === "moqui.resource.GitRunLogChunk") agedChunk(fields)
                else f.run("create#" + entity, fields)
            f.run("org.moqui.git.GitCiServices.expire#RunData", {})
        }
        return {
            red: requestOf("walk-red"),
            run: ec.entity.find("moqui.resource.GitPipelineRun").condition({repositoryId, runNum: 901}).one(),
            job: ec.entity.find("moqui.resource.GitJobRun").condition({gitJobRunId: "PASS_SW_JOB901"}).one(),
            route: f.route(SITE, "127.0.0.1", "/code/walk/guide/-/pipelines/901")
        }
    },
    then({red, run, job, route}) {
        !!red.headCommitId
        !!job.logBlobId
        run.mergeRequestId === red.mergeRequestId
        route.screenPath === "/Smithy/PipelineDetail"
    }
})
