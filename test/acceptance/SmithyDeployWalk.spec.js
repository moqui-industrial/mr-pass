// Smithy's deploy walk (Dogfood DG14; plan/design-smithy.md §10 "Deploy environments"): a repository with a deploy pipeline
// on the fake container host (the engine queues its runs and nothing runs), a Maintainer who stores the environment demo
// through Smithy/Do, and a Developer. Each step is a form's post and the page its actor then reads, in order: the Developer
// asks for a deployment (the environment's token an item of its vault, as a member's client leaves it) and its page waits
// for the pipeline; the run passes (played as the engine moves it); the
// Developer's page has no decision and an approval posted anyway is refused; the Maintainer refuses it, asked again first;
// the Developer asks again and cancels, asked again first; the Deployments list then shows both ends with who ended them.
// The deploy call to a target is the framework's (moqui-git ci_deploy_tests, against a loopback target; the target's token
// opens only under a lease a vault member's client approves), and the two-instance rehearsal is Dogfood DG9 H. The rules
// are the regression specs' (mr-mantle SmithyDeployments, mr-pass SmithyDeploy). Run: ./moq accept mr-pass --spec SmithyDeployWalk
const fixtures = () => ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
const SITE = "PASS_SMITHY_WALK_DEPLOY"
const HOST = "smithy-deploy-walk.example.test"
const DEV = "pass.sdw.dev"
const MAINT = "pass.sdw.maint"
const VAULT = "PSDW_VAULT"
const R = "/code/pass-sdw/app"
const CI_XML = '<ci><pipeline name="deploy" on="deploy"><job name="check" image="moqui-build"><step run="true"/></job></pipeline></ci>\n'
const t = {}
const as = (username, work) => {
    login(username, "Lantern-quartz-41!")
    try {
        return work()
    } finally {
        login("john.doe")
    }
}
const row = deploymentId => ec.entity.find("moqui.resource.GitDeployment").condition("deploymentId", deploymentId).useCache(false).disableAuthz().one()
/* The engine queues a deployment's run once the request commits, then moves it to waiting-pipeline: wait for that. */
function settled(deploymentId) {
    for (const started = Date.now(); row(deploymentId)?.statusId === "GdpRequested" && Date.now() - started < 5000; );
    return row(deploymentId)?.statusId
}
/* As the engine moves a deployment whose run passed, for an environment that requires approval. */
function passed(deploymentId) {
    settled(deploymentId)
    // the row as the engine writes it, past the status flow its update service keeps
    const value = row(deploymentId)
    value.set("statusId", "GdpWaitingApproval")
    const was = ec.artifactExecution.disableAuthz()
    try {
        value.update()
    } finally {
        if (!was) ec.artifactExecution.enableAuthz()
    }
}
const page = deploymentId =>
    fixtures().render(SITE, HOST, R + "/-/pipelines/deployments/" + deploymentId, "Smithy/DeploymentDetail", {repositoryId: t.repo, namePath: "pass-sdw/app", deploymentId})
const idOf = location => String(location || "").split("/").pop()
spec({
    requires: ["git"],
    setupSpec() {
        login("john.doe")
        const f = fixtures()
        f.site(SITE, HOST)
        t.group = f.group(SITE, "pass-sdw", "public")
        const made = f.repository(SITE, t.group, "app", "private", {"README.md": "# App\n", "ci.xml": CI_XML})
        t.repo = made.repositoryId
        f.run("update#mantle.smithy.SmithyRepository", {repositoryId: t.repo, pipelinesEnabled: "Y"})
        f.run("update#mantle.smithy.SmithyGroup", {smithyGroupId: t.group, runnerMinutesMonthly: 1000})
        f.account(SITE, DEV, {confirmed: true, handle: "sdwdev", role: "SmrDeveloper", repositoryId: t.repo})
        f.account(SITE, MAINT, {confirmed: true, handle: "sdwmaint", role: "SmrMaintainer", repositoryId: t.repo})
        // the engine on, with a fake container host where nothing runs
        if (!ec.entity.find("moqui.server.instance.InstanceHostType").condition("hostTypeId", "fake").disableAuthz().one())
            f.run("create#moqui.server.instance.InstanceHostType", {hostTypeId: "fake", runStartService: "org.moqui.dev.InstanceServices.start#RunFake",
                runInspectService: "org.moqui.dev.InstanceServices.inspect#RunFake", runRemoveService: "org.moqui.dev.InstanceServices.remove#RunFake",
                runCleanupService: "org.moqui.dev.InstanceServices.cleanup#RunsFake"})
        f.run("create#moqui.server.instance.InstanceHost", {instanceHostId: "PSDW_FAKE", hostTypeId: "fake", hostAddress: "hang"})
        f.run("org.moqui.git.GitCiServices.store#RunnerPool", {runnerPoolId: "PSDW_TRUSTED", poolName: "default", ownerId: "smithy:group:" + t.group,
            instanceHostId: "PSDW_FAKE", trusted: true, enabled: true, maxConcurrent: 2, allowedImages: "moqui-build*"})
        // the operational vault of the target's token, the Maintainer a member of it (its rows, as a member's client leaves them)
        f.run("create#moqui.security.vault.Vault", {vaultId: VAULT, vaultKindEnumId: "VkOperational", lockEnumId: "VlSharedKey",
            ownerUserId: ec.entity.find("moqui.security.UserAccount").condition("username", MAINT).disableAuthz().one().userId, keyVersion: 1, revision: 1, vaultName: "Deploy walk"})
        f.run("create#moqui.security.vault.VaultMember", {vaultId: VAULT, userId: ec.entity.find("moqui.security.UserAccount").condition("username", MAINT).disableAuthz().one().userId,
            keyVersion: 1, roleEnumId: "VrManage", fromDate: ec.user.nowTimestamp})
    },
    cleanupSpec() {
        login("john.doe")
        const f = fixtures()
        if (ec.entity.find("moqui.security.vault.VaultItem").condition("vaultItemId", "PSDW_TOKEN_ITEM").disableAuthz().one())
            f.run("delete#moqui.security.vault.VaultItem", {vaultItemId: "PSDW_TOKEN_ITEM"})
        // the engine off again for the specs after this one, and nothing of this spec's left running
        if (ec.entity.find("moqui.resource.GitRunnerPool").condition("runnerPoolId", "PSDW_TRUSTED").disableAuthz().one())
            f.run("org.moqui.git.GitCiServices.store#RunnerPool", {runnerPoolId: "PSDW_TRUSTED", instanceHostId: "PSDW_FAKE", enabled: false})
        if (!t.repo) return
        for (const run of Array.from(ec.entity.find("moqui.resource.GitPipelineRun").condition("repositoryId", t.repo).disableAuthz().list()))
            if (["GciWaiting", "GciQueued", "GciRunning"].includes(run.statusId)) {
                ec.service.sync().name("org.moqui.git.GitCiServices.cancel#PipelineRun").parameters({pipelineRunId: run.pipelineRunId, includeHidden: true}).disableAuthz().call()
                ec.message.clearErrors()
            }
    }
})
feature("a Maintainer stores the environment; a Developer asks, the pipeline passes, the Maintainer refuses; the Developer asks again and cancels", {
    when() {
        const f = fixtures()
        const tab = R + "/-/settings/pipelines"
        const list = R + "/-/pipelines/deployments"
        const stored = as(MAINT, () =>
            f.post(SITE, HOST, "storeCiEnvironment", {repositoryId: t.repo, environmentId: "", name: "demo", allowedRefs: "main", was_allowedRefs: "",
                approvalRequired: "true", targetUrl: "https://deploy.sdw.example.com", was_targetUrl: "", vaultId: VAULT, was_vaultId: "",
                requiredPipeline: "deploy", was_requiredPipeline: "", operationId: ec.user.randomString(32), returnTo: tab})
        )
        const environmentId = ec.entity.find("moqui.resource.GitCiEnvironment").condition({repositoryId: t.repo, name: "demo"}).disableAuthz().one()?.gitCiEnvironmentId
        // the target's token, made in the vault by a member's client: the item bound to the environment
        f.run("create#moqui.security.vault.VaultItem", {vaultItemId: "PSDW_TOKEN_ITEM", vaultId: VAULT, keyVersion: 1, revision: 1, vaultItemTypeId: "api-key",
            bindingKey: "GitCiEnvironment:" + environmentId + ":targetToken", itemName: "demo target token", bodyCipher: "sealed", createdDate: ec.user.nowTimestamp})
        const ask = () => as(DEV, () => f.post(SITE, HOST, "requestDeploy", {repositoryId: t.repo, environmentId, refName: "main", operationId: ec.user.randomString(32), returnTo: list}))
        // the Developer asks: its page waits for the pipeline
        const asked = ask()
        const first = idOf(asked.location)
        const queued = settled(first)
        const waiting = as(DEV, () => page(first).html)
        // the run passed: the Developer's page shows no decision, and an approval posted anyway is refused
        passed(first)
        const developerPage = as(DEV, () => page(first).html)
        const self = R + "/-/pipelines/deployments/" + first
        const developerApproves = as(DEV, () => f.post(SITE, HOST, "decideDeploy", {repositoryId: t.repo, deploymentId: first, decision: "approve", returnTo: self}))
        // the Maintainer's page has the decision; Refuse is asked again on its own page, then refuses
        const maintainerPage = as(MAINT, () => page(first).html)
        const refused = as(MAINT, () =>
            f.post(SITE, HOST, "decideDeploy", {repositoryId: t.repo, deploymentId: first, decision: "refuse", reason: "Not this week", confirm: "yes",
                returnTo: self + "?confirm=refuse", successTo: self})
        )
        const refusedPage = as(DEV, () => page(first).html)
        // the Developer asks again and cancels it, asked again first
        const second = idOf(ask().location)
        settled(second)
        const secondSelf = R + "/-/pipelines/deployments/" + second
        const unasked = as(DEV, () => f.post(SITE, HOST, "cancelDeploy", {repositoryId: t.repo, deploymentId: second, returnTo: secondSelf}))
        const cancelled = as(DEV, () =>
            f.post(SITE, HOST, "cancelDeploy", {repositoryId: t.repo, deploymentId: second, confirm: "yes", returnTo: secondSelf + "?confirm=cancel", successTo: secondSelf})
        )
        const listed = as(DEV, () => f.render(SITE, HOST, list, "Smithy/RepositoryDetail/Deployments", {repositoryId: t.repo, namePath: "pass-sdw/app"}).html)
        return {stored, environmentId, asked, first, queued, waiting, developerPage, developerApproves, maintainerPage, refused, refusedPage, second, unasked,
            cancelled, listed, ends: [row(first).statusId, row(second).statusId]}
    },
    then(out) {
        out.stored.status === 303
        !!out.environmentId
        out.asked.status === 303
        out.queued === "GdpWaitingPipeline"
        out.waiting.includes('id="SmithyDeploymentState">Waiting for the pipeline</strong>')
        out.developerPage.includes('id="SmithyDeploymentState">Waiting for approval</strong>')
        !out.developerPage.includes("Smithy_decideDeploy_approve")
        !!out.developerApproves.flash.error
        out.maintainerPage.includes('href="' + R + "/-/pipelines/deployments/" + out.first + '?confirm=refuse"')
        out.refused.flash.notice === "The deployment was refused."
        out.refusedPage.includes('id="SmithyDeploymentState">Refused</strong>')
        out.unasked.flash.error.message === "Confirm this change on its own page first."
        out.cancelled.flash.notice === "The deployment was cancelled."
        out.ends == ["GdpRefused", "GdpCancelled"]
        out.listed.includes('<tr id="SmithyDeployment_' + out.first + '">')
        out.listed.includes('<tr id="SmithyDeployment_' + out.second + '">')
        out.listed.includes(">Refused</strong>")
        out.listed.includes(">Cancelled</strong>")
    }
})
