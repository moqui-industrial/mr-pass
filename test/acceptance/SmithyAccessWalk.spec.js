// Smithy's per-operation access walk (plan/design-smithy.md §19.2, §19.3; Dogfood DG14): an acceptance spec, as the design
// keeps the per-operation table out of the regression suite (SmithyAccess checks the rules there, one holder and one
// non-holder each). TABLE has every operation of SmithySchema.js with the need the design's §15 gives it, and the walk
// fails when the schema has an operation the table lacks or the table one the schema lacks. Then, for every operation,
// with no more input than the record it names:
// - concealment: an account with a confirmed address and no role gets the same answer for a private repository (or a
//   private group) as for one that does not exist, so no operation tells it the record is there;
// - sign-in: a signed-out caller is told to sign in, or Not Found, by every operation whose need is more than any, and
//   is never served by one.
// - members-only: signed out, a members-only repository answers every operation as one that does not exist, and a member
//   of the site with no role reads it;
// - roles: a Reporter, a Developer, a Maintainer and an Owner of the private repository read it, and none is served by an
//   operation whose need (a plain role or "site owner") is above the holder's.
// A holder's success is each operation's regression spec's (Mantle's test/smithy, PASS's test/Smithy): a call with no
// more than an id succeeds for few operations, so this walk checks the refusals that need no valid input. Run:
// ./moq accept mr-pass --spec SmithyAccessWalk
const fixtures = () => ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
const SITE = "PASS_SMITHY_WALK_ACCESS"
const HOST = "smithy-access-walk.example.test"
const STRANGER = "pass.saw.stranger"
const NONE = "PASS_SAW_NONE"
const MEMBER = "pass.saw.member"
const ROLES = {SmrReporter: 2, SmrDeveloper: 3, SmrMaintainer: 4, SmrOwner: 5}
const RANKS = {Reporter: 2, Developer: 3, Maintainer: 4, Owner: 5, "site owner": 6}
const holder = roleEnumId => "pass.saw." + roleEnumId.substring(3).toLowerCase()
const TABLE = {
    resolveSmithyPath: "any",
    getSmithyHome: "any",
    findGroups: "any",
    getGroup: "any",
    findGroupMembers: "any",
    findRepositories: "any",
    getRepository: "any",
    getTree: "any",
    getBlob: "any",
    downloadBlob: "any",
    getBlame: "any",
    findCommits: "any",
    getCommit: "any",
    getCompare: "any",
    findRefs: "any",
    downloadArchive: "any",
    getSmithySettings: "any",
    storeSmithySettings: "site owner",
    requestGroup: "confirmed",
    findGroupRequests: "site owner",
    decideGroupRequest: "site owner",
    createSubgroup: "Owner",
    updateGroup: "Owner",
    renameGroup: "Owner",
    deleteGroup: "Owner",
    setGroupMember: "Owner",
    leaveGroup: "account",
    createRepository: "Maintainer of the group; confirmed, by the policy, for the namespace",
    updateRepository: "Maintainer (pinnedSequence: Owner of the group)",
    setRepositoryVisibility: "Owner",
    renameRepository: "Owner",
    transferRepository: "Owner",
    setRepositoryArchived: "Owner",
    deleteRepository: "Owner",
    findRepositoryMembers: "Maintainer (reads; an Owner changes, 20)",
    setRepositoryMember: "Owner",
    getBranchRules: "Maintainer",
    storeBranchRule: "Maintainer",
    deleteBranchRule: "Maintainer",
    findWebhooks: "Maintainer",
    storeWebhook: "Maintainer",
    deleteWebhook: "Maintainer",
    testWebhook: "Maintainer",
    findWebhookDeliveries: "Maintainer",
    createRef: "Developer",
    deleteRef: "Maintainer",
    findGitAccess: "self",
    addSshKey: "self, confirmed",
    removeSshKey: "self",
    createAccessToken: "self, confirmed",
    revokeAccessToken: "self",
    getQuotaUsage: "self; Owner of the group; site owner",
    setQuota: "site owner",
    findIssues: "any",
    getIssue: "any",
    createIssue: "confirmed",
    updateIssue: "author (confirmed) within the edit window; Reporter",
    setIssueState: "author (not duplicate); Reporter",
    setIssueLabels: "Reporter",
    setIssueAssignees: "Reporter",
    setIssueMilestone: "Reporter",
    setIssueConfidential: "Owner",
    findLabels: "any",
    storeLabel: "Maintainer",
    deleteLabel: "Maintainer",
    findMilestones: "any",
    storeMilestone: "Maintainer",
    findAssignees: "Reporter",
    findMergeRequests: "any",
    getMergeRequest: "any",
    getMergeRequestChanges: "any",
    createMergeRequest: "confirmed",
    updateMergeRequest: "author; Developer",
    setMergeRequestReviewers: "Developer",
    submitReview: "confirmed",
    createReviewComment: "confirmed",
    resolveReviewThread: "the thread's or the merge request's author; Developer",
    setMergeRequestState: "author; Reporter",
    mergeMergeRequest: "Maintainer",
    forkRepository: "confirmed",
    findForks: "any",
    getEditContext: "any",
    commitFile: "confirmed",
    getAgreement: "any (handle of another: Developer)",
    setAgreement: "Owner",
    signAgreement: "confirmed",
    recheckAgreement: "author; Developer",
    declareBotOperator: "confirmed (the bot's operator)",
    confirmBotOperator: "Maintainer",
    setScopeForum: "Owner",
    reportSmithyTarget: "confirmed",
    hideSmithyTarget: "Owner of a group above the target; staff",
    convertTopicToIssue: "Reporter",
    storeIssueMailRoute: "Owner, and staff to enable",
    claimHeldReport: "confirmed",
    findPipelineRuns: "any",
    getPipelineRun: "any",
    getJobRun: "any",
    getJobLog: "any",
    downloadArtifact: "any",
    runPipeline: "Developer",
    rerunPipelineRun: "Developer",
    cancelPipelineRun: "Developer; the account that asked for it",
    retryJobRun: "Developer",
    approvePipelineRun: "Maintainer",
    findCiSecrets: "Maintainer",
    storeCiSecret: "Maintainer",
    deleteCiSecret: "Maintainer",
    findCiEnvironments: "Developer",
    storeCiEnvironment: "Maintainer",
    deleteCiEnvironment: "Maintainer",
    findDeployments: "Developer",
    getDeployment: "Developer",
    requestDeploy: "Developer",
    decideDeploy: "Maintainer",
    cancelDeploy: "Developer; the account that asked for it",
    getPipelineSettings: "Maintainer",
    storePipelineSettings: "Owner",
    getGroupLanding: "any",
    setGroupLanding: "Owner (GroupSettings, General, Landing)",
    getDocsPage: "any",
    findReleases: "any",
    getRelease: "any (a draft: Maintainer)",
    storeRelease: "Maintainer",
    deleteRelease: "Maintainer",
    addReleaseAsset: "Maintainer",
    removeReleaseAsset: "Maintainer",
    downloadReleaseAsset: "any",
    findComponents: "any",
    getAddons: "any",
    searchSite: "any",
    findRedirects: "site owner",
    storeRedirect: "site owner",
    deleteRedirect: "site owner",
    importRedirects: "site owner",
    resolveRedirect: "any",
    startGitHubImport: "Owner of the group; operator",
    getGitHubImport: "Owner of the group; operator",
    findGitHubImports: "Owner of the group; operator",
    resumeGitHubImport: "Owner of the group; operator",
    cancelGitHubImport: "Owner of the group; operator",
    findMirrors: "Maintainer",
    storeMirror: "Maintainer; stored as the Maintainer, whose right the framework checks at each push",
    deleteMirror: "Maintainer",
    pushMirror: "Maintainer",
}
const t = {}
const as = (username, work) => {
    if (username) login(username, "Lantern-quartz-41!")
    else logout()
    try {
        return work()
    } finally {
        login("john.doe")
    }
}
/* An operation's answer, with ids written as what they stand for, so the answers for two records compare. */
function answer(name, input, ids) {
    const out = fixtures().operation(name, {siteId: SITE, ...input})
    const kind = out && out.kind && typeof out.message === "string" ? out.kind : "served"
    let message = kind === "served" ? "" : out.message
    for (const [id, word] of Object.entries(ids || {})) message = message.split(id).join(word)
    return kind + ": " + message
}
spec({
    requires: ["git"],
    setupSpec() {
        login("john.doe")
        const f = fixtures()
        f.site(SITE, HOST)
        t.group = f.group(SITE, "pass-saw", "public")
        t.privateGroup = f.group(SITE, "pass-saw-closed", "private")
        t.public = f.repository(SITE, t.group, "open", "public", {"README.md": "# Open\n"}).repositoryId
        t.private = f.repository(SITE, t.group, "secret", "private", {"README.md": "# Secret\n"}).repositoryId
        f.issuesOn(SITE, t.public)
        f.issuesOn(SITE, t.private)
        f.account(SITE, STRANGER, {confirmed: true, settled: true})
        t.members = f.repository(SITE, t.group, "inside", "members", {"README.md": "# Inside\n"}).repositoryId
        f.account(SITE, MEMBER, {confirmed: true})
        for (const roleEnumId of Object.keys(ROLES))
            f.account(SITE, holder(roleEnumId), {confirmed: true, role: roleEnumId, repositoryId: t.private})
    }
})

feature("the table names every operation of the schema, with its need", {
    when() {
        const schema = Object.keys(ec.resource.script("component://mr-pass/service/pass/SmithySchema.js"))
        return {
            unnamed: schema.filter(name => !Object.hasOwn(TABLE, name)).join(" "),
            gone: Object.keys(TABLE).filter(name => !schema.includes(name)).join(" "),
            blank: Object.entries(TABLE).filter(([, need]) => !need).map(([name]) => name).join(" ")
        }
    },
    then({unnamed, gone, blank}) {
        unnamed === ""
        gone === ""
        blank === ""
    }
})

feature("a private repository or group answers every operation as one that does not exist, to an account with no role", {
    when() {
        const schema = ec.resource.script("component://mr-pass/service/pass/SmithySchema.js")
        const differ = []
        let asked = 0
        as(STRANGER, () => {
            for (const [name, entry] of Object.entries(schema)) {
                const fields = entry.fields || []
                const key = fields.includes("repositoryId") ? "repositoryId" : fields.includes("groupId") ? "groupId" : null
                if (!key) continue
                const real = key === "repositoryId" ? t.private : t.privateGroup
                asked++
                const there = answer(name, {[key]: real}, {[real]: "<id>"})
                const absent = answer(name, {[key]: NONE}, {[NONE]: "<id>"})
                if (there !== absent || there.startsWith("served")) differ.push(name + " [" + there + "] [" + absent + "]")
            }
        })
        return {asked, differ: differ.join("\n")}
    },
    then({asked, differ}) {
        asked > 100
        differ === ""
    }
})

feature("a signed-out caller is told to sign in, or Not Found, by every operation that needs more than any", {
    when() {
        const schema = ec.resource.script("component://mr-pass/service/pass/SmithySchema.js")
        const served = []
        let asked = 0
        as(null, () => {
            for (const [name, entry] of Object.entries(schema)) {
                if (/^any/.test(TABLE[name] || "")) continue
                const fields = entry.fields || []
                const input = {
                    ...(fields.includes("repositoryId") ? {repositoryId: t.public} : {}),
                    ...(fields.includes("groupId") && !fields.includes("repositoryId") ? {groupId: t.group} : {}),
                    // a report or a hide names its target by type and id, checked before who asks
                    ...(fields.includes("targetType") ? {targetType: "repository", targetId: t.public} : {})
                }
                asked++
                const got = answer(name, input)
                if (!/^(AuthenticationRequired|NotFound|Unauthorized):/.test(got)) served.push(name + " [" + got + "]")
            }
        })
        return {asked, served: served.join("\n")}
    },
    then({asked, served}) {
        asked > 80
        served === ""
    }
})

feature("signed out, a members-only repository answers every operation as one that does not exist; a site member reads it", {
    when() {
        const schema = ec.resource.script("component://mr-pass/service/pass/SmithySchema.js")
        const differ = []
        let asked = 0
        as(null, () => {
            for (const [name, entry] of Object.entries(schema)) {
                if (!(entry.fields || []).includes("repositoryId")) continue
                asked++
                const there = answer(name, {repositoryId: t.members}, {[t.members]: "<id>"})
                const absent = answer(name, {repositoryId: NONE}, {[NONE]: "<id>"})
                if (there !== absent || there.startsWith("served")) differ.push(name + " [" + there + "] [" + absent + "]")
            }
        })
        const read = as(MEMBER, () => answer("getRepository", {repositoryId: t.members}))
        return {asked, differ: differ.join("\n"), read}
    },
    then({asked, differ, read}) {
        asked > 80
        differ === ""
        read === "served: "
    }
})

feature("each role of the private repository reads it, and is served by no operation that needs more than its role", {
    when() {
        const schema = ec.resource.script("component://mr-pass/service/pass/SmithySchema.js")
        const served = []
        const read = {}
        let asked = 0
        for (const [roleEnumId, rank] of Object.entries(ROLES)) {
            as(holder(roleEnumId), () => {
                read[roleEnumId] = answer("getRepository", {repositoryId: t.private})
                for (const [name, entry] of Object.entries(schema)) {
                    const need = RANKS[TABLE[name]]
                    if (!need || need <= rank) continue
                    const fields = entry.fields || []
                    const input = fields.includes("repositoryId") ? {repositoryId: t.private} : fields.includes("groupId") ? {groupId: t.group} : {}
                    asked++
                    const got = answer(name, input)
                    if (got.startsWith("served")) served.push(roleEnumId + " " + name)
                }
            })
        }
        return {asked, served: served.join("\n"), read}
    },
    then({asked, served, read}) {
        asked > 100
        served === ""
        read == {SmrReporter: "served: ", SmrDeveloper: "served: ", SmrMaintainer: "served: ", SmrOwner: "served: "}
    }
})
