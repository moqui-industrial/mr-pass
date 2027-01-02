// Smithy's one access spec (plan/design-smithy.md §19.2), started in DG1 and extended each phase with a rule, one holder and
// one non-holder each: the view rule through the facade on the repository read (a members-only repository, a site member and
// a visitor), and concealment: a hidden repository, a private one by id, by path and on a rendered page answer exactly as
// what does not exist. DG2's rules: a write needs a confirmed address (on the form's post), code needs a Developer
// (createRef), settings need a Maintainer (storeBranchRule, and the Settings tab and page), ownership needs an Owner
// (setRepositoryVisibility, and the Members' forms and the Archive tab), and no Smithy write is a bearer link's. The rule
// behind each role is Mantle's (SmithyVisibility, SmithyRoles, SmithyMembers). DG3's rules: a confidential issue is Not Found
// on its page for a stranger and a Maintainer and shown to its reporter and an Owner, and triage needs a Reporter
// (setIssueLabels, setIssueState; Mantle's SmithyConfidential and SmithyIssues). DG4's rules: a private repository's merge
// request and one held for review are Not Found on their page to a stranger, whose review form has no approval, and the
// page of a Developer has no merge form for a protected branch (the rules are Mantle's SmithyMergeRequests; here the
// page's own view by caller, with no screen rendered). DG6's rule: a scope's moderation is its Owners' (the page's own
// rule, with no screen rendered, and the queue's read with the scope; Mantle's SmithyModerationTargets has the rest). DG8's
// rules: an import's page and a group's Import tab are its Owners', the Mirrors tab a Maintainer's; a Developer gets Not Found,
// as for an import that is not there (the pages' own rule, with no screen rendered; Mantle's SmithyGithubImport has the rest).
const fixtures = () => ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
const SITE = "PASS_SMITHY_ACCESS"
const HOST = "smithy-access.example.test"
const STRANGER = "pass.smithy.stranger"
const REPORTER = "pass.smithy.reporter"
const DEVELOPER = "pass.smithy.developer"
const MAINTAINER = "pass.smithy.maintainer"
const GUEST = "pass.smithy.guest"
const VIEWER = "pass.smithy.viewer"
const t = {}
const FILES = {"README.md": "# Access\n", "src/a.txt": "one\n"}
const as = (username, work) => {
    if (username) login(username, "Lantern-quartz-41!")
    else logout()
    try {
        return work()
    } finally {
        login("john.doe")
    }
}
spec({
    requires: ["git"],
    setupSpec() {
        login("john.doe")
        const f = fixtures()
        f.site(SITE, HOST)
        t.group = f.group(SITE, "pass-sma", "public")
        t.members = f.repository(SITE, t.group, "inside", "members", FILES)
        t.private = f.repository(SITE, t.group, "secret", "private", FILES)
        t.hidden = f.repository(SITE, t.group, "hidden", "public", FILES)
        f.run("update#mantle.smithy.SmithyRepository", {repositoryId: t.hidden.repositoryId, hiddenDate: Date.now()})
        // the stranger has no confirmed address; the others have one, and a role in the group
        f.account(SITE, STRANGER)
        t.work = f.repository(SITE, t.group, "work", "public", FILES)
        for (const [username, role] of [
            [REPORTER, "SmrReporter"],
            [DEVELOPER, "SmrDeveloper"],
            [MAINTAINER, "SmrMaintainer"]
        ])
            f.account(SITE, username, {confirmed: true, role, groupId: t.group})
        // DG3: issues on; a Guest; a public issue, and a confidential one its reporter, a Developer, filed
        f.account(SITE, GUEST, {confirmed: true, role: "SmrGuest", groupId: t.group})
        f.issuesOn(SITE, t.work.repositoryId)
        t.issue = f.issue(SITE, t.work.repositoryId, {title: "A public issue", body: "Text"}).issueNumber
        t.secret = as(DEVELOPER, () =>
            f.issue(SITE, t.work.repositoryId, {title: "A hole in the wall", body: "Details", confidential: true})
        ).issueNumber
        // DG4: a viewer with a confirmed address and no role; main is protected; a merge request in the public repository,
        // one in the private one, and one whose text is held for review
        f.account(SITE, VIEWER, {confirmed: true})
        const request = (repositoryId, branch) => {
            f.run("org.moqui.git.GitServices.create#GitRef", {repositoryId, refName: branch, refType: "branch"})
            f.run("org.moqui.git.GitServices.commit#GitFiles", {repositoryId, branch, message: "Change " + branch, fileMap: {"src/a.txt": branch + "\n"}})
            return f.operation("createMergeRequest", {
                siteId: SITE,
                repositoryId,
                sourceRef: branch,
                targetRef: "main",
                title: "Merge " + branch,
                body: "Text",
                sourceFormat: "markdown",
                operationId: "pass-sma-" + repositoryId + "-" + branch
            }).mergeRequestNum
        }
        f.operation("storeBranchRule", {
            siteId: SITE,
            repositoryId: t.work.repositoryId,
            branchRuleId: "",
            refPattern: "main",
            requireMergeRequest: true,
            operationId: "pass-sma-rule-1"
        })
        t.request = request(t.work.repositoryId, "topic-a")
        t.privateRequest = request(t.private.repositoryId, "topic-a")
        t.held = request(t.work.repositoryId, "topic-b")
        // held as the gate holds a first post (no flow moves an approved post back to pending)
        const heldRoot = f.operation("getMergeRequest", {siteId: SITE, repositoryId: t.work.repositoryId, mergeRequestNum: t.held})
            .mergeRequest.topic.rootCommEventId
        ec.entity
            .find("mantle.forum.ForumPostState")
            .condition("communicationEventId", heldRoot)
            .disableAuthz()
            .updateAll({statusId: "FpsPending"})
        // DG6: the group's category, the scope of its moderation
        t.category = ec.entity.find("mantle.smithy.SmithyGroup").condition("smithyGroupId", t.group).disableAuthz().one().contactListId
        // DG8: an import into the group, as a step leaves one (made here: the start asks GitHub)
        f.run("create#mantle.smithy.SmithyImportRun", {
            smithyImportRunId: "PASS_SMA_IMPORT",
            siteId: SITE,
            smithyGroupId: t.group,
            repositoryId: t.work.repositoryId,
            sourceEnumId: "SisGithub",
            sourceRepository: "acme/work",
            options: JSON.stringify({issues: true, pullRequests: true}),
            statusId: "SmiQueued",
            cursorJson: "{}",
            countsJson: "{}",
            reportJson: JSON.stringify({items: [], notCarried: {}}),
            startedByPartyId: ec.user.userAccount.partyId,
            createdDate: Date.now(),
            revision: 1
        })
        // the same group's id in an import of another site
        f.run("create#mantle.public.PublicSite", {siteId: "PASS_SMA_ELSEWHERE", ownerPartyId: "ORG_ZIZI_SERVICES", name: "Elsewhere", statusId: "PsiPublished", locale: "en", timeZone: "UTC", policyRevision: 1, generation: 1})
        f.run("create#mantle.smithy.SmithyImportRun", {
            smithyImportRunId: "PASS_SMA_ELSEWHERE",
            siteId: "PASS_SMA_ELSEWHERE",
            smithyGroupId: t.group,
            sourceEnumId: "SisGithub",
            sourceRepository: "acme/elsewhere",
            statusId: "SmiQueued",
            startedByPartyId: ec.user.userAccount.partyId,
            createdDate: Date.now(),
            revision: 1
        })
    },
    cleanup() {
        login("john.doe")
    }
})
feature("the facade carries the view rule: a site member reads a members-only repository, a visitor gets Not Found", {
    when() {
        const f = fixtures()
        const read = username =>
            as(username, () => f.operation("getRepository", {siteId: SITE, repositoryId: t.members.repositoryId}))
        return {member: read(STRANGER), visitor: read(null)}
    },
    then({member, visitor}) {
        member.repository.effectiveVisibility === "members"
        member.capabilities.canPush === false
        visitor.kind === "NotFound"
    }
})
feature("what Smithy conceals answers as what does not exist: by id, by path and on a rendered page", {
    when() {
        const f = fixtures()
        return as(STRANGER, () => ({
            hidden: f.operation("getRepository", {siteId: SITE, repositoryId: t.hidden.repositoryId}),
            missing: f.operation("getRepository", {siteId: SITE, repositoryId: "pass-smithy-none"}),
            concealed: f.operation("getRepository", {siteId: SITE, repositoryId: t.private.repositoryId}),
            routeConcealed: f.route(SITE, HOST, "/code/pass-sma/secret/-/commits/main"),
            routeMissing: f.route(SITE, HOST, "/code/pass-sma/nothing/-/commits/main"),
            routeShown: f.route(SITE, HOST, "/code/pass-sma/inside/-/commits/main"),
            page: f.render(SITE, HOST, "/code/pass-sma/secret/-/commits/main", "Smithy/RepositoryDetail/Commits", {
                repositoryId: t.private.repositoryId,
                namePath: "pass-sma/secret",
                refPath: "main"
            })
        }))
    },
    then({hidden, missing, concealed, routeConcealed, routeMissing, routeShown, page}) {
        hidden.kind === "NotFound"
        missing.kind === "NotFound"
        concealed.kind === "NotFound"
        concealed.message === missing.message
        hidden.message === missing.message
        routeShown.screenPath === "/Smithy/RepositoryDetail/Commits"
        routeConcealed.kind === "NotFound"
        routeConcealed.message === routeMissing.message
        // the page of a private repository is the framework's Not Found, with nothing of the repository in it
        page.errors.length === 1
        page.errors[0].includes("Page not found")
        page.html === ""
    }
})
feature("a write needs a confirmed address: the form of an account without one is refused, and says so", {
    when() {
        const f = fixtures()
        const create = (username, slug) =>
            as(username, () =>
                f.post(SITE, HOST, "createRepository", {
                    groupId: t.group,
                    slug,
                    visibility: "public",
                    operationId: "pass-sma-" + slug,
                    returnTo: "/code/new/repository?namespace=pass-sma"
                })
            )
        return {
            confirmed: create(MAINTAINER, "made"),
            unconfirmed: create(STRANGER, "refused"),
            made: f.route(SITE, HOST, "/code/pass-sma/made")
        }
    },
    then({confirmed, unconfirmed, made}) {
        confirmed.status === 303
        confirmed.location === "/code/pass-sma/made"
        confirmed.cache === "no-store"
        made.screenPath === "/Smithy/RepositoryDetail/Files"
        // the refusal goes back to the form with the design's text, and what was typed
        unconfirmed.status === 303
        unconfirmed.location === "/code/new/repository?namespace=pass-sma"
        unconfirmed.flash.form === "createRepository"
        unconfirmed.flash.error.message === "Confirm your email address to do this."
        unconfirmed.flash.values.slug === "refused"
    }
})
feature("code needs a Developer, settings a Maintainer and ownership an Owner: one holder and one non-holder each", {
    when() {
        const f = fixtures()
        const portal = ec.resource.script("component://mr-pass/screen/Shared/Portal.js")
        const repositoryId = t.work.repositoryId
        const call = (operation, input) => {
            const out = portal.attempt(operation, {siteId: SITE, repositoryId, ...input})
            return out.error ? out.error.reason || out.error.kind : "done"
        }
        const attempt = (username, operation, input) => as(username, () => call(operation, input))
        const branch = name => ({refType: "branch", name, fromRevision: "main", operationId: "pass-sma-" + name})
        const rule = pattern => ({refPattern: pattern, requireMergeRequest: true, operationId: "pass-sma-rule-" + pattern})
        const revision = () => f.operation("getRepository", {siteId: SITE, repositoryId}).repository.revision
        return {
            developer: attempt(DEVELOPER, "createRef", branch("by-developer")),
            reporter: attempt(REPORTER, "createRef", branch("by-reporter")),
            maintainerRule: attempt(MAINTAINER, "storeBranchRule", rule("main")),
            developerRule: attempt(DEVELOPER, "storeBranchRule", rule("next")),
            maintainerVisibility: attempt(MAINTAINER, "setRepositoryVisibility", {
                visibility: "members",
                expectedRevision: revision()
            }),
            // the site's operator is an Owner on the pages
            ownerVisibility: call("setRepositoryVisibility", {visibility: "members", expectedRevision: revision()})
        }
    },
    then({developer, reporter, maintainerRule, developerRule, maintainerVisibility, ownerVisibility}) {
        developer === "done"
        reporter === "accessDenied"
        maintainerRule === "done"
        developerRule === "accessDenied"
        maintainerVisibility === "accessDenied"
        ownerVisibility === "done"
    }
})
feature("a branch rule's form saves its protected files and shows them again, and a delete is asked again", {
    when() {
        const f = fixtures()
        const smithy = ec.resource.script("component://mr-pass/screen/Smithy/Smithy.js")
        const forms = ec.resource.script("component://mr-pass/screen/Smithy/SmithyForms.js")
        const repositoryId = t.work.repositoryId
        const tab = "/code/pass-sma/work/-/settings/branch-rules"
        return as(MAINTAINER, () => {
            const row = () => ec.entity.find("moqui.resource.GitBranchRule").condition({repositoryId, refPattern: "locked/*"}).disableAuthz().one()
            const save = (branchRuleId, protectedPaths, operationId) => ({
                ...f.post(SITE, HOST, "storeBranchRule", {
                    repositoryId,
                    branchRuleId,
                    refPattern: "locked/*",
                    requireMergeRequest: "true",
                    protectedPaths,
                    operationId,
                    returnTo: tab
                }),
                paths: row()?.protectedPaths
            })
            const remove = (branchRuleId, fields) =>
                f.post(SITE, HOST, "deleteBranchRule", {repositoryId, branchRuleId, returnTo: tab, ...fields}).flash
            const made = save("", "ci.xml, docs/*", "pass-sma-locked-1")
            const id = row().branchRuleId
            // the tab's own view, with no screen rendered: this rule's part of it
            const html = String(
                forms.repositorySettings(smithy.repositoryShell(SITE, repositoryId, "/code", tab), {smithy: "/code", account: "/account"}, {authenticated: true}, tab, "branch-rules").html
            )
            const shown = html.split("<article").find(part => part.includes('id="SmithyRule_' + id + '"')) || ""
            return {
                made,
                line: shown.includes("Protected files: ci.xml, docs/*"),
                field: (shown.match(/<input[^>]*name="protectedPaths"[^>]*>/) || [""])[0],
                hint: shown.includes("needs a Maintainer to approve its newest commit"),
                emptied: save(id, "", "pass-sma-locked-2"),
                deleteLink: shown.includes('href="' + tab + "?delete=" + id + '"'),
                unasked: remove(id, {}).error?.message,
                deleted: remove(id, {confirm: "yes"}).notice,
                left: !!row()
            }
        })
    },
    then({made, line, field, hint, emptied, deleteLink, unasked, deleted, left}) {
        deleteLink === true
        unasked === "Confirm this change on its own page first."
        deleted === "The branch rule was deleted."
        left === false
        made.status === 303
        made.flash.notice === "The branch rule was saved."
        made.paths === "ci.xml,docs/*"
        line === true
        field.includes('value="ci.xml, docs/*"')
        hint === true
        emptied.flash.notice === "The branch rule was saved."
        emptied.paths == null
    }
})
feature("a tab is shown to the role that may use it, and Settings is Not Found for anyone else", {
    when() {
        const smithy = ec.resource.script("component://mr-pass/screen/Smithy/Smithy.js")
        const forms = ec.resource.script("component://mr-pass/screen/Smithy/SmithyForms.js")
        // what each role reaches, read once from the shell and the settings' own rule, with no page built
        const look = username =>
            as(username, () => {
                const shell = smithy.repositoryShell(SITE, t.work.repositoryId, "/code", "/code/pass-sma/work/-/settings")
                const out = {tabs: shell.tabs.map(tab => tab.label).join(" ")}
                try {
                    const access = forms.settingsAccess(shell)
                    out.settings = access.tabs.join(" ")
                    out.changesMembers = access.changesMembers
                } catch (error) {
                    out.kind = error.moquiErrorKind
                }
                return out
            })
        // Account's Git access is Smithy's page: on a site that mounts no Smithy it is Not Found
        let unmounted = null
        try {
            forms.gitAccess(SITE, {account: "/account"}, {authenticated: true, mounts: [{app: "account"}]}, "/account/GitAccess")
        } catch (error) {
            unmounted = error.moquiErrorKind
        }
        return {reporter: look(REPORTER), maintainer: look(MAINTAINER), unmounted}
    },
    then({reporter, maintainer, unmounted}) {
        // a Reporter has no Settings tab, and the page is as one that does not exist
        reporter.tabs === "Files Commits Issues Merge requests Branches Tags Releases"
        reporter.kind === "NotFound"
        reporter.settings == null
        // a Maintainer has Settings with Branch rules and (DG5) Pipelines, reads the members without changing them, and has
        // no Archive
        maintainer.tabs === "Files Commits Issues Merge requests Branches Tags Releases Settings"
        maintainer.kind == null
        maintainer.settings === "general members branch-rules webhooks mirrors pipelines"
        maintainer.changesMembers === false
        unmounted === "NotFound"
    }
})
feature("a confidential issue is Not Found on its page for a stranger and a Maintainer, and shown to its reporter and an Owner", {
    when() {
        const smithy = ec.resource.script("component://mr-pass/screen/Smithy/Smithy.js")
        const issues = ec.resource.script("component://mr-pass/screen/Smithy/SmithyIssues.js")
        // the page's own view for a caller, with no screen rendered: what it marks and offers, or its refusal
        const page = number => {
            const path = "/code/pass-sma/work/-/issues/" + number
            try {
                const shell = smithy.repositoryShell(SITE, t.work.repositoryId, "/code", path)
                const html = issues.issueDetail(
                    shell,
                    String(number),
                    {smithy: "/code", account: "/account"},
                    {authenticated: true, site: {}},
                    path
                ).html
                return {
                    marked: html.includes('id="SmithyIssueConfidential"'),
                    title: html.includes("A hole in the wall"),
                    labels: html.includes('id="SmithyIssueLabels"'),
                    audience: html.includes('id="SmithyIssueAudience"'),
                    reply: html.includes('id="Smithy_publishPost"'),
                    ownersOnly: html.includes('name="ownersOnly"')
                }
            } catch (error) {
                ec.message.clearErrors()
                return {kind: error.moquiErrorKind, message: String(error.message)}
            }
        }
        return {
            stranger: as(STRANGER, () => page(t.secret)),
            ...as(MAINTAINER, () => ({maintainer: page(t.secret), missing: page(9999)})),
            reporter: as(DEVELOPER, () => page(t.secret)),
            owner: page(t.secret)
        }
    },
    then({stranger, maintainer, missing, reporter, owner}) {
        stranger.kind === "NotFound"
        maintainer.kind === "NotFound"
        // exactly as a number the repository does not have
        maintainer.message === missing.message
        // its reporter reads what was filed and may answer, with no triage field and no say over who reads it
        reporter.kind == null
        reporter.marked === true
        reporter.title === true
        reporter.reply === true
        // "Owners only" is an Owner's mark on an answer, never offered to the reporter
        reporter.ownersOnly === false
        owner.ownersOnly === true
        reporter.labels === false
        reporter.audience === false
        // an Owner (the site's operator) reads all of it and may make it public
        owner.marked === true
        owner.labels === true
        owner.audience === true
    }
})
feature("triage needs a Reporter: a Reporter labels and closes an issue, a Guest does neither", {
    when() {
        const f = fixtures()
        const portal = ec.resource.script("component://mr-pass/screen/Shared/Portal.js")
        const key = {siteId: SITE, repositoryId: t.work.repositoryId, issueNumber: t.issue}
        const first = f.operation("getIssue", key).issue.revision
        // each tries to label, then to close: a write that is done answers the revision the next one edits
        const triage = username =>
            as(username, () => {
                const answer = out => (out.error ? out.error.reason || out.error.kind : "done")
                const labels = portal.attempt("setIssueLabels", {...key, labelIds: [], expectedRevision: first})
                const close = portal.attempt("setIssueState", {
                    ...key,
                    state: "closed",
                    reason: "completed",
                    expectedRevision: labels.result?.revision ?? first
                })
                return {labels: answer(labels), close: answer(close)}
            })
        const guest = triage(GUEST)
        const reporter = triage(REPORTER)
        return {
            guestLabels: guest.labels,
            reporterLabels: reporter.labels,
            guestClose: guest.close,
            reporterClose: reporter.close,
            after: f.operation("getIssue", key).issue
        }
    },
    then({guestLabels, reporterLabels, guestClose, reporterClose, after}) {
        guestLabels === "accessDenied"
        reporterLabels === "done"
        guestClose === "accessDenied"
        reporterClose === "done"
        after.state === "closed"
        after.stateReason === "completed"
    }
})
feature("a merge request's page: no merge form for a Developer of a protected branch, no approval for a stranger, Not Found when held or private", {
    when() {
        // the page's own view for a caller, with no screen rendered; the rules behind it are Mantle's (SmithyMergeRequests)
        const bases = {smithy: "/code", account: "/account"}
        const page = (repository, slug, number) => {
            const path = "/code/pass-sma/" + slug + "/-/merge-requests/" + number
            try {
                const pages = ec.resource.script("component://mr-pass/screen/Smithy/SmithyReview.js")
                const shell = ec.resource.script("component://mr-pass/screen/Smithy/Smithy.js").repositoryShell(SITE, repository, "/code", path)
                const request = pages.requestShell(shell, String(number), bases, {authenticated: true}, path)
                return {html: pages.overview(shell, request, bases, {authenticated: true}, path, {}).html, head: request.headHtml}
            } catch (error) {
                ec.message.clearErrors()
                return {kind: error.moquiErrorKind || "Error"}
            }
        }
        const work = t.work.repositoryId
        return {
            developer: as(DEVELOPER, () => page(work, "work", t.request)),
            viewer: as(VIEWER, () => ({
                open: page(work, "work", t.request),
                held: page(work, "work", t.held),
                concealed: page(t.private.repositoryId, "secret", t.privateRequest)
            })),
            author: page(work, "work", t.held)
        }
    },
    then({developer, viewer, author}) {
        // main has a rule: a Developer's page has no merge form, and may approve
        developer.html.includes('id="SmithyMergeWho"')
        !developer.html.includes('id="SmithyMerge"')
        developer.html.includes('value="approve"')
        // a stranger with a confirmed address comments and reviews with a comment, never an approval
        viewer.open.html.includes('id="Smithy_publishPost"')
        viewer.open.html.includes('value="comment"')
        !viewer.open.html.includes('value="approve"')
        // one held for review is Not Found to a stranger, as a private repository's is; its author sees it marked
        viewer.held.kind === "NotFound"
        viewer.concealed.kind === "NotFound"
        author.head.includes('id="SmithyMergeRequestPending"')
    }
})
feature("moderation in a scope is its Owners': the queue for an Owner, Not Found for a Maintainer and a stranger", {
    when() {
        const f = fixtures()
        const scope = ec.resource.script("component://mr-pass/screen/Smithy/SmithyScope.js")
        const path = "/code/pass-sma/-/moderation"
        // the page's own rule for a caller, with no screen rendered: its scope, or its refusal
        const page = () => {
            try {
                const found = scope.moderation(SITE, t.group, "", {smithy: "/code", account: "/account"}, path, "")
                return {
                    scope: found.scope.contactListId,
                    base: found.scope.moderationBase,
                    tab: found.shell.tabs.some(tab => tab.label === "Moderation"),
                    queue:
                        f.operation("findReviews", {siteId: SITE, scopeContactListId: found.scope.contactListId}).kind || "read"
                }
            } catch (error) {
                ec.message.clearErrors()
                return {kind: error.moquiErrorKind, message: String(error.message)}
            }
        }
        const missing = () => {
            try {
                scope.moderation(SITE, "NO_SUCH_GROUP", "", {smithy: "/code", account: "/account"}, path, "")
            } catch (error) {
                ec.message.clearErrors()
                return String(error.message)
            }
        }
        return {
            owner: page(),
            ...as(MAINTAINER, () => ({
                maintainer: page(),
                missing: missing(),
                tab: ec.resource
                    .script("component://mr-pass/screen/Smithy/Smithy.js")
                    .groupShell(SITE, t.group, "/code", "/code/pass-sma")
                    .tabs.some(tab => tab.label === "Moderation"),
                queue: f.operation("findReviews", {siteId: SITE, scopeContactListId: t.category}).kind
            })),
            stranger: as(STRANGER, page)
        }
    },
    then({owner, maintainer, missing, tab, queue, stranger}) {
        owner.kind == null
        owner.scope === t.category
        owner.base === "/code/pass-sma/-/moderation"
        owner.tab === true
        owner.queue === "read"
        // exactly as a group that does not exist, with no tab that leads there, and the read refuses too
        maintainer.kind === "NotFound"
        maintainer.message === missing
        tab === false
        queue != null
        stranger.kind === "NotFound"
    }
})
feature("an import is its group's Owners' and the mirrors a Maintainer's: a Developer gets Not Found, as for an import that is not there", {
    when() {
        const smithy = ec.resource.script("component://mr-pass/screen/Smithy/Smithy.js")
        const forms = ec.resource.script("component://mr-pass/screen/Smithy/SmithyForms.js")
        const imports = ec.resource.script("component://mr-pass/screen/Smithy/SmithyImport.js")
        const bases = {smithy: "/code", account: "/account"}
        const signedIn = {authenticated: true}
        // each page's own rule for a caller, with no screen rendered: a text of the page, or its refusal
        const outcome = work => {
            try {
                return {html: String(work().html)}
            } catch (error) {
                ec.message.clearErrors()
                return {kind: error.moquiErrorKind, message: String(error.message)}
            }
        }
        const importPage = importId => outcome(() => imports.importPageView(SITE, bases, signedIn, "/code/import/" + importId, importId))
        const importTab = () =>
            outcome(() => forms.groupSettings(smithy.groupShell(SITE, t.group, "/code", "/code/pass-sma/-/settings/import"), bases, signedIn, "/code/pass-sma/-/settings/import", "import"))
        const mirrors = () =>
            outcome(() =>
                forms.repositorySettings(
                    smithy.repositoryShell(SITE, t.work.repositoryId, "/code", "/code/pass-sma/work/-/settings/mirrors"),
                    bases,
                    signedIn,
                    "/code/pass-sma/work/-/settings/mirrors",
                    "mirrors"
                )
            )
        return {
            owner: {
                run: importPage("PASS_SMA_IMPORT"),
                tab: importTab(),
                // the site's imports, an operator's (the site's owner here)
                list: outcome(() => imports.importPageView(SITE, bases, signedIn, "/code/import", "")),
                elsewhere: importPage("PASS_SMA_ELSEWHERE"),
                missing: importPage("NO_SUCH_IMPORT")
            },
            maintainer: as(MAINTAINER, () => ({mirrors: mirrors(), run: importPage("PASS_SMA_IMPORT")})),
            developer: as(DEVELOPER, () => ({
                run: importPage("PASS_SMA_IMPORT"),
                missing: importPage("NO_SUCH_IMPORT"),
                tab: importTab(),
                mirrors: mirrors(),
                list: outcome(() => imports.importPageView(SITE, bases, signedIn, "/code/import", ""))
            }))
        }
    },
    then({owner, maintainer, developer}) {
        owner.run.html.includes("Import of acme/work")
        owner.tab.html.includes('<a href="/code/import/PASS_SMA_IMPORT">acme/work</a>')
        maintainer.mirrors.html.includes("This repository has no push mirror.")
        maintainer.mirrors.html.includes('<a href="/code/pass-sma/work/-/settings/mirrors" aria-current="page">Mirrors</a>')
        maintainer.mirrors.html.includes("Smithy_storeMirror")
        !maintainer.mirrors.html.includes("not available on this server")
        owner.list.html.includes('<a href="/code/import/PASS_SMA_IMPORT">acme/work</a>')
        !owner.list.html.includes("acme/elsewhere")
        owner.elsewhere.kind === "NotFound"
        owner.elsewhere.message === owner.missing.message
        developer.list.kind === "NotFound"
        maintainer.run.kind === "NotFound"
        developer.run.kind === "NotFound"
        developer.run.message === developer.missing.message
        developer.tab.kind === "NotFound"
        developer.mirrors.kind === "NotFound"
    }
})
feature("no Smithy write is a bearer link's: none is among the writes a link's token authorizes", {
    when() {
        const operations = Object.keys(ec.resource.script("component://mr-pass/service/pass/SmithySchema.js"))
        const tokenWrites = ec.resource.script("component://mr-pass/service/pass/Transport.js").TOKEN_WRITES
        return {count: operations.length, byToken: operations.filter(name => tokenWrites.includes(name))}
    },
    then({count, byToken}) {
        count > 16
        byToken.length === 0
    }
})
