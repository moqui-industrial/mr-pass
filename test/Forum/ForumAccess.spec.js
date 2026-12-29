const S = 'mantle.public.SiteServices.',
    F = 'mantle.forum.ForumServices.',
    M = 'mantle.forum.ModerationServices.'
const run = (name, input) =>
    call(name, {
        input: name.endsWith('store#Category')
            ? { operationId: ec.user.randomString(32), ...input }
            : input,
    }).result
const party = {}
let siteId, parentId, childId, helpId, helpPost, reviewId
function sys(work) {
    const old = ec.artifactExecution.disableAuthz()
    try {
        return work()
    } finally {
        if (!old) ec.artifactExecution.enableAuthz()
    }
}
function failure(name, input) {
    try {
        run(name, input)
        return ''
    } catch (error) {
        ec.message.clearErrors()
        return String(error.message)
    }
}
const at = Date.now()
spec({
    stepwise: true,
    setupSpec() {
        login('john.doe')
    },
    cleanup() {
        login('john.doe')
    },
})
feature('a public child never widens an unpublished or restricted ancestor', {
    when() {
        siteId = run(S + 'create#Site', {
            name: 'Access matrix',
            ownerOrganizationId: 'ORG_ZIZI_SERVICES',
            ownerPartyId: ec.user.userAccount.partyId,
        }).siteId
        run(S + 'update#Site', {
            siteId,
            state: 'published',
            expectedRevision: 1,
        })
        parentId = run(F + 'store#Category', {
            siteId,
            name: 'Restricted parent',
        }).contactListId
        childId = run(F + 'store#Category', {
            siteId,
            name: 'Public child',
            parentContactListId: parentId,
        }).contactListId
        run(F + 'set#CategoryAccess', {
            siteId,
            contactListId: childId,
            visibility: 'public',
            publicationState: 'published',
            expectedRevision: 1,
            confirm: true,
        })
        logout()
        const disabled = failure(F + 'get#Category', {
            siteId,
            contactListId: childId,
        })
        login('john.doe')
        run(F + 'set#CategoryAccess', {
            siteId,
            contactListId: parentId,
            visibility: 'category',
            publicationState: 'published',
            expectedRevision: 1,
            confirm: true,
        })
        logout()
        const restricted = failure(F + 'get#Category', {
            siteId,
            contactListId: childId,
        })
        login('john.doe')
        return { disabled, restricted }
    },
    then({ disabled, restricted }) {
        disabled.includes('not found')
        restricted.includes('not found')
    },
})
feature(
    'category staff cannot bypass the ancestor ceiling or an ended site membership',
    {
        when() {
            sys(() => {
                for (const name of ['alice', 'bob']) {
                    party[name] = call(
                        'mantle.party.PartyServices.create#Person',
                        { firstName: name, lastName: 'Public' },
                    ).partyId
                    call('mantle.party.PartyServices.create#PartyUserAccount', {
                        partyId: party[name],
                        username: 'pass.access.' + name,
                        emailAddress: name + '@example.test',
                        newPassword: 'Lantern-quartz-41!',
                        newPasswordVerify: 'Lantern-quartz-41!',
                    })
                    call('create#mantle.public.PublicSiteParty', {
                        siteId,
                        partyId: party[name],
                        statusId: 'PspActive',
                        roleEnumId: 'PsroMember',
                        joinedDate: at,
                        revision: 1,
                    })
                }
                call('create#mantle.marketing.contact.ContactListParty', {
                    contactListId: childId,
                    partyId: party.alice,
                    statusId: 'CLPT_ACCEPTED',
                    roleTypeId: 'ListModerator',
                    fromDate: at - 1000,
                })
            })
            login('pass.access.alice', 'Lantern-quartz-41!')
            const ceiling = failure(F + 'get#Category', {
                siteId,
                contactListId: childId,
            })
            login('john.doe')
            run(S + 'set#Membership', {
                siteId,
                targetPartyId: party.alice,
                state: 'ended',
                expectedRevision: 1,
                reason: 'Membership revoked',
            })
            login('pass.access.alice', 'Lantern-quartz-41!')
            const ended = failure(F + 'get#Category', {
                siteId,
                contactListId: childId,
            })
            return { ceiling, ended }
        },
        then({ ceiling, ended }) {
            ceiling.includes('not found')
            ended.includes('not found')
        },
    },
)
feature(
    'help threads are visible only to the current member who participates',
    {
        when() {
            helpId = run(F + 'store#Category', {
                siteId,
                name: 'Help',
            }).contactListId
            run(F + 'set#CategoryAccess', {
                siteId,
                contactListId: helpId,
                visibility: 'help',
                publicationState: 'published',
                expectedRevision: 1,
                confirm: true,
            })
            sys(() => {
                const list = ec.entity
                    .find('mantle.marketing.contact.ContactList')
                    .condition('contactListId', helpId)
                    .one()
                list.set('postingEnumId', 'ClpAnyUser')
                list.update()
            })
            login('pass.access.bob', 'Lantern-quartz-41!')
            helpPost = run(F + 'publish#Post', {
                siteId,
                contactListId: helpId,
                title: 'Private help request',
                body: 'Sensitive help body',
                operationId: 'access-help-001',
            }).postId
            const own = run(F + 'get#Posts', {
                siteId,
                rootCommEventId: helpPost,
            }).postList.length
            login('john.doe')
            run(S + 'set#Membership', {
                siteId,
                targetPartyId: party.alice,
                state: 'active',
                expectedRevision: 2,
                reason: 'Restore membership',
            })
            login('pass.access.alice', 'Lantern-quartz-41!')
            const other = failure(F + 'get#Topic', {
                siteId,
                rootCommEventId: helpPost,
            })
            return { own, other }
        },
        then({ own, other }) {
            own === 1
            other.includes('not found')
        },
    },
)
feature(
    'pending edits invalidate review evidence and staff notes remain private',
    {
        when() {
            const review = run(M + 'find#Reviews', {
                siteId,
                contactListId: helpId,
            }).reviewList.find((r) => r.targetId === helpPost)
            reviewId = review.reviewId
            const claim = run(M + 'claim#Review', {
                siteId,
                reviewId,
                expectedRevision: review.revision,
            })
            const note = run(M + 'add#ReviewNote', {
                siteId,
                reviewId,
                body: 'Private evidence review',
                operationId: 'access-note-001',
            })
            login('pass.access.bob', 'Lantern-quartz-41!')
            run(F + 'update#Post', {
                siteId,
                postId: helpPost,
                body: 'Revised sensitive help',
                expectedRevision: 1,
            })
            const privateNote = failure(M + 'get#Review', { siteId, reviewId })
            login('john.doe')
            const stale = failure(M + 'decide#Review', {
                siteId,
                reviewId,
                expectedRevision: claim.revision,
                decision: 'approved',
                reason: 'Stale evidence',
            })
            const current = run(M + 'get#Review', { siteId, reviewId })
            return {
                stale,
                privateNote,
                notes: current.notes.length,
                revision: current.post.revision,
            }
        },
        then({ stale, privateNote, notes, revision }) {
            stale.includes('reload')
            privateNote.includes('Scoped moderator')
            notes === 1
            revision === 2
        },
    },
)
feature('a member finds their own help topics in search, page by page', {
    when() {
        const listId = run(F + 'store#Category', {
            siteId,
            name: 'Help search',
        }).contactListId
        run(F + 'set#CategoryAccess', {
            siteId,
            contactListId: listId,
            visibility: 'help',
            publicationState: 'published',
            expectedRevision: 1,
            confirm: true,
        })
        sys(() => {
            const list = ec.entity
                .find('mantle.marketing.contact.ContactList')
                .condition('contactListId', listId)
                .one()
            list.set('postingEnumId', 'ClpAnyUser')
            list.update()
        })
        login('pass.access.bob', 'Lantern-quartz-41!')
        for (const number of [1, 2]) {
            // past the time between two posts
            sys(() =>
                ec.entity
                    .find('mantle.forum.ForumMemberState')
                    .condition({ siteId, partyId: party.bob })
                    .updateAll({ lastPostedDate: null }),
            )
            run(F + 'publish#Post', {
                siteId,
                contactListId: listId,
                title: 'Printer question ' + number,
                body: 'The zanzibar printer is stuck',
                operationId: 'access-help-search-' + number,
            })
        }
        login('john.doe')
        for (const review of run(M + 'find#Reviews', {
            siteId,
            contactListId: listId,
        }).reviewList) {
            const claim = run(M + 'claim#Review', {
                siteId,
                reviewId: review.reviewId,
                expectedRevision: review.revision,
            })
            run(M + 'decide#Review', {
                siteId,
                reviewId: review.reviewId,
                expectedRevision: claim.revision,
                decision: 'approved',
                reason: 'A help question',
            })
        }
        const search = (more) =>
            run(F + 'search#Forum', {
                siteId,
                query: 'zanzibar',
                contactListId: listId,
                ...more,
            })
        const staff = search({})
        login('pass.access.bob', 'Lantern-quartz-41!')
        const first = search({ limit: 1 }),
            second = search({ limit: 1, cursor: first.nextCursor }),
            all = search({})
        login('john.doe')
        return { staff, first, second, all }
    },
    then({ staff, first, second, all }) {
        staff.topicList.length === 2
        all.topicList.length === 2
        all.nextCursor == null
        first.topicList.length === 1
        second.topicList.length === 1
        second.nextCursor == null
        first.topicList[0].rootCommEventId !==
            second.topicList[0].rootCommEventId
    },
})
feature('the last owner cannot leave or be ended', {
    when() {
        const mine = ec.user.userAccount.partyId
        return {
            leave: failure(S + 'leave#Site', { siteId, expectedRevision: 1 }),
            end: failure(S + 'set#Membership', {
                siteId,
                targetPartyId: mine,
                state: 'ended',
                expectedRevision: 1,
                reason: 'Attempt last-owner removal',
            }),
        }
    },
    then({ leave, end }) {
        leave.includes('another active owner')
        end.includes('another active owner')
    },
})
feature(
    'category moves rebind review scope and conceal old evidence from former category staff',
    {
        when() {
            sys(() =>
                call('create#mantle.marketing.contact.ContactListParty', {
                    contactListId: helpId,
                    partyId: party.alice,
                    statusId: 'CLPT_ACCEPTED',
                    roleTypeId: 'ListModerator',
                    fromDate: at - 1000,
                }),
            )
            const target = run(F + 'store#Category', {
                siteId,
                name: 'Restricted destination',
            }).contactListId
            run(F + 'set#CategoryAccess', {
                siteId,
                contactListId: target,
                visibility: 'category',
                publicationState: 'published',
                expectedRevision: 1,
                confirm: true,
            })
            const preview = run(M + 'preview#TopicAction', {
                siteId,
                rootCommEventId: helpPost,
                targetContactListId: target,
            })
            run(M + 'apply#TopicAction', {
                siteId,
                rootCommEventId: helpPost,
                targetContactListId: target,
                action: 'category',
                expectedRevision: preview.expectedRevision,
                expectedGeneration: preview.expectedGeneration,
                confirmAudience: true,
                reason: 'Restrict the help request audience',
            })
            const category = ec.entity
                .find('mantle.forum.ForumReviewItem')
                .disableAuthz()
                .condition('forumReviewItemId', reviewId)
                .one().contactListId
            const ordinal = run(F + 'get#Posts', {
                siteId,
                rootCommEventId: helpPost,
            }).postList[0].ordinal
            login('pass.access.alice', 'Lantern-quartz-41!')
            const evidence = failure(M + 'get#Review', { siteId, reviewId }),
                audit = run(M + 'find#Actions', {
                    siteId,
                    contactListId: helpId,
                }).actionList
            return {
                category,
                target,
                ordinal,
                evidence,
                leaked: audit.some(
                    (action) =>
                        action.targetId === helpPost ||
                        action.targetId === reviewId,
                ),
            }
        },
        then({ category, target, ordinal, evidence, leaked }) {
            category === target
            ordinal === 1
            evidence.includes('not found')
            leaked === false
        },
    },
)

feature(
    'category membership decisions require current revisions and a recent sign-in for roles',
    {
        when() {
            login('john.doe')
            const input = {
                siteId,
                contactListId: helpId,
                targetPartyId: party.bob,
                state: 'active',
                reason: 'Category participation',
            }
            const missingRevision = failure(F + 'set#CategoryMember', input)
            const added = run(F + 'set#CategoryMember', {
                ...input,
                expectedRevision: 0,
            })
            const stale = failure(F + 'set#CategoryMember', {
                ...input,
                expectedRevision: 0,
            })
            // a role change asks a recent sign-in (require#RecentAuth): an internal login is none
            ec.user.logoutUser()
            ec.user.internalLoginUser('john.doe')
            const noAuth = failure(F + 'set#CategoryMember', {
                ...input,
                expectedRevision: added.revision,
                roleTypeId: 'ListModerator',
            })
            login('john.doe')
            const current = run(F + 'find#CategoryMembers', {
                siteId,
                contactListId: helpId,
            }).memberList.find((m) => m.partyId === party.bob)
            const wrong = failure(F + 'set#CategoryMember', {
                ...input,
                expectedRevision: current.revision,
                contactListPartyId: 'OTHER_PERIOD',
                state: 'ended',
            })
            return { missingRevision, added, stale, noAuth, current, wrong }
        },
        then({ missingRevision, added, stale, noAuth, current, wrong }) {
            !!current.contactListPartyId && wrong.includes('State changed')
            missingRevision.includes('State changed')
            added.revision === 1
            stale.includes('State changed')
            noAuth.includes('Confirm it is you')
            current.revision === 1
            current.roleTypeId == null
        },
    },
)
feature('site pages expose only their explicitly approved wiki version', {
    when() {
        login('john.doe')
        const wiki = (verb, input) =>
            call('org.moqui.resource.WikiServices.' + verb, input)
        let wikiPageId, first, second
        sys(() => {
            wiki('create#WikiSpace', {
                wikiSpaceId: 'PASSWIKI',
                description: 'Public page publication fixture',
            })
            wikiPageId = wiki('update#WikiPage', {
                wikiSpaceId: 'PASSWIKI',
                pageName: 'Guidelines',
                pageText: 'Approved guidelines\n',
            }).wikiPageId
            first = wiki('get#WikiPageHistory', { wikiPageId }).versionList[0]
                .versionName
            wiki('set#PublishedVersion', {
                wikiPageId,
                publishedVersionName: first,
            })
        })
        run(S + 'publish#SitePage', {
            siteId,
            pageRole: 'guidelines',
            wikiPageId,
            versionName: first,
            expectedRevision: 0,
        })
        sys(() => {
            wiki('update#WikiPage', {
                wikiSpaceId: 'PASSWIKI',
                wikiPageId,
                pageName: 'Guidelines',
                pageText: 'Unapproved replacement\n',
            })
            second = wiki('get#WikiPageHistory', { wikiPageId }).versionList[0]
                .versionName
        })
        logout()
        const body = run(S + 'get#SitePage', { siteId, pageRole: 'guidelines' })
            .page.body
        login('john.doe')
        sys(() =>
            wiki('set#PublishedVersion', {
                wikiPageId,
                publishedVersionName: second,
            }),
        )
        logout()
        const changed = failure(S + 'get#SitePage', {
            siteId,
            pageRole: 'guidelines',
        })
        login('john.doe')
        return { body, changed, first, second }
    },
    then({ body, changed, first, second }) {
        first !== second
        body.includes('Approved guidelines')
        !body.includes('Unapproved replacement')
        changed.includes('not found')
    },
})

// a site owner who is no wiki administrator publishes a page of the site's publishing space, not a page of another space
// the wiki leaves open, and may not name such a space as the publishing space; one refusal whatever the reason (SEC-PSS-42)
feature("a site owner publishes only a page of the site's publishing space", {
    when() {
        const wiki = (verb, input) =>
            call('org.moqui.resource.WikiServices.' + verb, input)
        const published = (wikiSpaceId, pageName) => {
            const wikiPageId = wiki('update#WikiPage', {
                wikiSpaceId,
                pageName,
                pageText: pageName + ' text\n',
            }).wikiPageId
            const versionName = wiki('get#WikiPageHistory', { wikiPageId })
                .versionList[0].versionName
            wiki('set#PublishedVersion', {
                wikiPageId,
                publishedVersionName: versionName,
            })
            return { wikiPageId, versionName }
        }
        login('john.doe')
        const ownedSite = run(S + 'create#Site', {
            name: 'Owner pages',
            ownerOrganizationId: 'ORG_ZIZI_SERVICES',
            ownerPartyId: party.bob,
        }).siteId
        const { other, own } = sys(() => {
            wiki('create#WikiSpace', {
                wikiSpaceId: 'PASSOWNP',
                description: "The owner site's publishing space",
            })
            run(S + 'update#Site', {
                siteId: ownedSite,
                publishingWikiSpaceId: 'PASSOWNP',
                expectedRevision: 1,
            })
            // the owner is no staff: the wiki lets them into both spaces by rows of their own, so only the site's rule tells the two apart
            for (const wikiSpaceId of ['PASSWIKI', 'PASSOWNP'])
                ec.entity
                    .makeValue('moqui.resource.wiki.WikiSpaceUser')
                    .setAll({ wikiSpaceId, userId: ec.entity.find('moqui.security.UserAccount').condition('username', 'pass.access.bob').one().userId, allowView: 'Y', allowUpdate: 'Y' })
                    .createOrUpdate()
            return {
                other: published('PASSWIKI', 'Elsewhere'),
                own: published('PASSOWNP', 'Owner guidelines'),
            }
        })
        login('pass.access.bob', 'Lantern-quartz-41!')
        const elsewhere = failure(S + 'publish#SitePage', {
            siteId: ownedSite,
            pageRole: 'about',
            ...other,
            expectedRevision: 0,
        })
        const unknown = failure(S + 'publish#SitePage', {
            siteId: ownedSite,
            pageRole: 'about',
            wikiPageId: 'NO_SUCH_PAGE',
            versionName: other.versionName,
            expectedRevision: 0,
        })
        const ownPage = run(S + 'publish#SitePage', {
            siteId: ownedSite,
            pageRole: 'guidelines',
            ...own,
            expectedRevision: 0,
        })
        const otherSpace = failure(S + 'update#Site', {
            siteId: ownedSite,
            publishingWikiSpaceId: 'PASSWIKI',
            expectedRevision: 2,
        })
        login('john.doe')
        return { elsewhere, unknown, ownPage, otherSpace }
    },
    then({ elsewhere, unknown, ownPage, otherSpace }) {
        elsewhere.includes("a page in the site's publishing space")
        elsewhere === unknown
        ownPage.revision === 1
        otherSpace.includes('a wiki space you administer')
    },
})

// in local mode a page's operation runs in process with no authority's run(): the facade applies its login-key rule, so a
// user signed in by a login key (as a header login is) calls no operation but an installed app's with a device's key, and
// the same user signed in by password does (SEC-PSF-01); an access token signs in to git only (SEC-PFS-61)
feature("in local mode a device's key calls no PASS operation but an app's, an access token signs in to none; a password does", {
    when() {
        const facade = (operation, input) => {
            try {
                return ec.service
                    .sync()
                    .throwOnError(true)
                    .name('pass.Facade.call#Operation')
                    .parameters({ operation, input })
                    .call().result
            } catch (error) {
                ec.message.clearErrors()
                return { kind: error.moquiErrorKind || 'Error', message: String(error.message) }
            }
        }
        login('pass.access.bob', 'Lantern-quartz-41!')
        // as Smithy's Account/GitAccess makes one for its user
        const made = sys(() =>
            call('org.moqui.impl.UserServices.create#UserAccessToken', {
                description: 'Laptop',
            }),
        )
        const byPassword = facade('getMembership', { siteId })
        logout()
        const tokenSignedIn = ec.user.loginUserKey(made.accessToken)
        ec.message.clearErrors()
        logout()
        // the row made a device's, as /sso/appToken's issue_device_key leaves one (deviceName, scope account, no description)
        sys(() => {
            const row = ec.entity
                .find('moqui.security.UserLoginKey')
                .condition('loginKey', made.loginKey)
                .one()
            row.setFields({ deviceName: 'Laptop', description: null, scope: 'account' }, true, null, null)
            row.update()
        })
        ec.user.loginUserKey(made.accessToken)
        const kind = ec.user.loginKeyKind
        const byDevice = facade('getMembership', { siteId })
        logout()
        login('john.doe')
        return { byPassword, tokenSignedIn, kind, byDevice }
    },
    then({ byPassword, tokenSignedIn, kind, byDevice }) {
        byPassword.membership.state === 'active'
        tokenSignedIn === false
        kind === 'device'
        byDevice.kind === 'Unauthorized'
        byDevice.message.includes('A login key calls only')
    },
})

feature(
    'the last bound category owner cannot leave through a legacy mailbox service',
    {
        when() {
            login('john.doe')
            const left = failure(F + 'leave#Category', {
                siteId,
                contactListId: helpId,
            })
            return { left }
        },
        then({ left }) {
            left.includes('another active category owner') ||
                left.includes('last owner of a mailbox')
        },
    },
)
feature('a help category cannot be joined to read other members threads', {
    when() {
        sys(() => {
            for (const name of ['carol', 'dave']) {
                party[name] = call('mantle.party.PartyServices.create#Person', {
                    firstName: name,
                    lastName: 'Public',
                }).partyId
                call('mantle.party.PartyServices.create#PartyUserAccount', {
                    partyId: party[name],
                    username: 'pass.access.' + name,
                    emailAddress: name + '@example.test',
                    newPassword: 'Lantern-quartz-41!',
                    newPasswordVerify: 'Lantern-quartz-41!',
                })
                const userId = ec.entity
                    .find('moqui.security.UserAccount')
                    .condition('username', 'pass.access.' + name)
                    .one().userId
                call('create#moqui.security.public.VerifiedAddress', {
                    userId,
                    emailAddress: name + '@example.test',
                    verifiedDate: at,
                })
                call('create#mantle.public.PublicSiteParty', {
                    siteId,
                    partyId: party[name],
                    statusId: 'PspActive',
                    roleEnumId: name === 'dave' ? 'PsroOwner' : 'PsroMember',
                    joinedDate: at,
                    revision: 1,
                })
            }
        })
        login('pass.access.carol', 'Lantern-quartz-41!')
        const joined = failure(F + 'join#Category', {
            siteId,
            contactListId: helpId,
        })
        const other = failure(F + 'get#Topic', {
            siteId,
            rootCommEventId: helpPost,
        })
        return { joined, other }
    },
    then({ joined, other }) {
        joined.includes('not permitted')
        other.includes('not found')
    },
})
feature('a staff suspension cannot be undone by joining again', {
    when() {
        sys(() => {
            const s = ec.entity
                .find('mantle.public.PublicSite')
                .condition('siteId', siteId)
                .one()
            s.set('registrationModeEnumId', 'PrmOpen')
            s.update()
        })
        run(S + 'set#Membership', {
            siteId,
            targetPartyId: party.carol,
            state: 'suspended',
            expectedRevision: 1,
            reason: 'Conduct review',
        })
        login('pass.access.carol', 'Lantern-quartz-41!')
        const rejoin = failure(S + 'join#Site', { siteId })
        login('john.doe')
        const state = ec.entity
            .find('mantle.public.PublicSiteParty')
            .disableAuthz()
            .condition({ siteId, partyId: party.carol })
            .one().statusId
        return { rejoin, state }
    },
    then({ rejoin, state }) {
        rejoin.includes('not permitted')
        state === 'PspSuspended'
    },
})
feature('category moderators cannot sanction themselves or higher-ranked staff', {
    when() {
        login('pass.access.alice', 'Lantern-quartz-41!')
        const owner = failure(M + 'set#Sanction', {
            siteId,
            contactListId: helpId,
            targetPartyId: ec.entity
                .find('moqui.security.UserAccount')
                .disableAuthz()
                .condition('username', 'john.doe')
                .one().partyId,
            kind: 'silence',
            reason: 'Rank check',
            operationId: 'access-rank-001',
        })
        const self = failure(M + 'set#Sanction', {
            siteId,
            contactListId: helpId,
            targetPartyId: party.alice,
            kind: 'silence',
            reason: 'Self check',
            operationId: 'access-rank-002',
        })
        const member = run(M + 'set#Sanction', {
            siteId,
            contactListId: helpId,
            targetPartyId: party.bob,
            kind: 'silence',
            reason: 'Ordinary member',
            operationId: 'access-rank-003',
        })
        // the member's page in the moderator's category: the link of the sanction and the page after a save stay there
        const view = ec.resource.script('component://mr-pass/screen/Shared/View.js')
        const page = (parameters) =>
            view.load('MemberModeration', siteId, parameters, { forum: '/forum', members: '/members', account: '/account' },
                { authenticated: true, membershipState: 'active' }, null)
        const query = (path) => Object.fromEntries(path.replace(/^[^?]*\?|#.*$/g, '').split('&').map((pair) => pair.split('=')))
        const row = page({ targetPartyId: party.bob, contactListId: helpId }).rows.find((v) => v.sanctionId === member.sanctionId)
        const link = query(row.action.href)
        const opened = page(link)
        const sent = { formAction: 'endSanction', ...link, ...opened.set.endSanction, reason: 'Served' }
        view.save('MemberModeration', siteId, sent)
        const back = query(view.savedPath('MemberModeration', '/forum/Moderation/MemberDetail/save', sent))
        const ended = page(back).rows.find((v) => v.sanctionId === member.sanctionId)
        return { owner, self, member, link, chosen: opened.chosen, forms: opened.forms.map((form) => form.op), back, ended }
    },
    then({ owner, self, member, link, chosen, forms, back, ended }) {
        owner.includes('higher-ranked')
        self.includes('themselves')
        !!member.sanctionId
        link.contactListId === helpId && link.targetPartyId === party.bob
        chosen.sanctionId === member.sanctionId && forms.includes('endSanction')
        back.contactListId === helpId && back.targetPartyId === party.bob
        Number(ended.thruDate) <= Date.now() && !ended.action
    },
})
feature('only an operator or an internal list owner binds an existing mailbox', {
    when() {
        const contactListId = sys(
            () =>
                call('create#mantle.marketing.contact.ContactList', {
                    contactListTypeEnumId: 'MAILBOX',
                    contactListName: 'Internal mailbox',
                    isPublic: 'N',
                }).contactListId,
        )
        login('pass.access.dave', 'Lantern-quartz-41!')
        const owner = failure(F + 'bind#Mailbox', {
            siteId,
            contactListId,
            confirm: true,
            operationId: 'access-bind-001',
        })
        login('john.doe')
        const operator = run(F + 'bind#Mailbox', {
            siteId,
            contactListId,
            confirm: true,
            operationId: 'access-bind-002',
        })
        // Finish the adopted mailbox's conversion so later publication on this site is not held back.
        call('mantle.forum.BootstrapServices.dispatch#Conversions', {})
        return { owner, operator }
    },
    then({ owner, operator }) {
        owner.includes('not found')
        !!operator
    },
})
feature('renaming a category keeps its parent and access ceiling', {
    when() {
        const before = ec.entity
            .find('mantle.forum.ForumCategory')
            .disableAuthz()
            .condition('contactListId', childId)
            .one()
        run(F + 'store#Category', {
            siteId,
            contactListId: childId,
            name: 'Renamed child',
            expectedRevision: Number(before.policyRevision),
        })
        const after = ec.entity
            .find('mantle.forum.ForumCategory')
            .disableAuthz()
            .condition('contactListId', childId)
            .one()
        return {
            parent: after.parentContactListId,
            rules: after.rules,
            beforeRules: before.rules,
        }
    },
    then({ parent, rules, beforeRules }) {
        parent === parentId
        rules === beforeRules
    },
})
feature('editing a reported post keeps its review decidable, by another moderator than its author', {
    when() {
        const openId = run(F + 'store#Category', {
            siteId,
            name: 'Open discussion',
        }).contactListId
        run(F + 'set#CategoryAccess', {
            siteId,
            contactListId: openId,
            visibility: 'public',
            publicationState: 'published',
            expectedRevision: 1,
            confirm: true,
        })
        sys(() =>
            call('create#mantle.marketing.contact.ContactListParty', {
                contactListId: openId,
                partyId: party.alice,
                statusId: 'CLPT_ACCEPTED',
                roleTypeId: 'ListModerator',
                fromDate: at - 1000,
            }),
        )
        const postId = run(F + 'publish#Post', {
            siteId,
            contactListId: openId,
            title: 'Staff announcement',
            body: 'Original wording',
            operationId: 'access-report-001',
        }).postId
        login('pass.access.dave', 'Lantern-quartz-41!')
        const reviewId = run(M + 'flag#Post', {
            siteId,
            postId,
            reason: 'Wording concern',
            operationId: 'access-report-002',
        }).reviewId
        login('john.doe')
        run(F + 'update#Post', {
            siteId,
            postId,
            body: 'Corrected wording',
            reason: 'Address the report',
            expectedRevision: 1,
        })
        const item = ec.entity
            .find('mantle.forum.ForumReviewItem')
            .disableAuthz()
            .condition('forumReviewItemId', reviewId)
            .one()
        login('pass.access.alice', 'Lantern-quartz-41!')
        const decided = run(M + 'decide#Review', {
            siteId,
            reviewId,
            expectedRevision: Number(item.revision),
            decision: 'dismissed',
            reason: 'Wording corrected',
        })
        return { targetRevision: Number(item.targetRevision), decided }
    },
    then({ targetRevision, decided }) {
        targetRevision === 2
        decided.state === 'dismissed'
    },
})
