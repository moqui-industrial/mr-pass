// S2 email participation: routes, scoped reply addresses, verified senders, deduplication, automatic mail,
// bounces, new topics by category address, attachment scanning and parity with web posting rules.
const S = 'mantle.public.SiteServices.',
    F = 'mantle.forum.ForumServices.',
    M = 'mantle.forum.ModerationServices.',
    D = 'mantle.forum.DeliveryServices.'
const run = (name, input) =>
    call(name, {
        input: /store#(Category|Route)$/.test(name)
            ? { operationId: ec.user.randomString(32), ...input }
            : input,
    }).result
const capture = ec.factory.getTool('MailCapture'),
    baseTime = Date.now()
const party = {}
let siteId, categoryId, rootId, token, annMessageId, emailTopic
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
function upsert(entity, fields) {
    sys(() => {
        const v = ec.entity.makeValue(entity)
        for (const [k, x] of Object.entries(fields)) v.set(k, x)
        v.createOrUpdate()
    })
}
const list = (name, fields) =>
    sys(() => Array.from(ec.entity.find(name).condition(fields).list()))
let clock = baseTime
/* One inbound email through the forum's email ECA service. */
function receive({
    to,
    from,
    subject,
    text,
    messageId,
    auth = true,
    extra = {},
    parts,
}) {
    clock += 20000
    ec.user.setEffectiveTime(clock)
    return call(D + 'process#Inbound', {
        emailMessageId: null,
        headers: {
            'delivered-to': to,
            'message-id':
                messageId || '<' + ec.user.randomString(16) + '@sender.test>',
            from,
            ...(auth
                ? {
                      'authentication-results':
                          'gw.example.test; dmarc=pass header.from=sender.test',
                  }
                : {}),
            ...extra,
        },
        fields: { from, subject: subject || 'Re: Welcome', toList: [to] },
        bodyPartList: parts || [
            { contentType: 'text/plain; charset=utf-8', contentText: text },
        ],
    }).result
}
spec({
    stepwise: true,
    setupSpec() {
        login('john.doe')
        // the mail gateway whose Authentication-Results count (the fixture mail's authserv-id)
        setConf('smtp-server@authserv-id', 'gw.example.test')
        ec.user.setEffectiveTime(baseTime)
        capture.enable()
        capture.clear()
    },
    cleanupSpec() {
        capture.reset()
        ec.user.setEffectiveTime(null)
        login('john.doe')
    },
})
feature('routes take registered domains and unique addresses', {
    when() {
        party.owner = ec.user.userAccount.partyId
        siteId = run(S + 'create#Site', {
            name: 'Inbound',
            ownerOrganizationId: 'ORG_ZIZI_SERVICES',
            ownerPartyId: party.owner,
        }).siteId
        run(S + 'store#Mounts', {
            siteId,
            expectedRevision: 1,
            mounts: [
                { app: 'forum', pathPrefix: '/forum' },
                { app: 'account', pathPrefix: '/account' },
            ],
            hosts: [{ hostname: 'inbound.example.test', canonical: true }],
        })
        run(S + 'update#Site', {
            siteId,
            state: 'published',
            expectedRevision: 2,
        })
        categoryId = run(F + 'store#Category', {
            siteId,
            name: 'Support',
        }).contactListId
        run(F + 'set#CategoryAccess', {
            siteId,
            contactListId: categoryId,
            visibility: 'public',
            publicationState: 'published',
            expectedRevision: 1,
            confirm: true,
        })
        upsert('moqui.basic.email.EmailServer', {
            emailServerId: 'PASS_INBOUND_SERVER',
            smtpHost: 'smtp.example.test',
            smtpPort: 25,
        })
        upsert('moqui.basic.email.EmailTemplate', {
            emailTemplateId: 'PASS_TEST_INBOUND',
            emailServerId: 'PASS_INBOUND_SERVER',
            fromAddress: 'community@example.test',
            subject: 'Forum notice',
            bodyScreenLocation: 'component://mr-pass/test/Forum/NoticeEmail.xml',
        })
        // the operator registers the deployment's sender for this site (mantle@forum-sender-sites, SEC-PFS-99)
        setConf('mantle@forum-sender-sites', 'community@example.test=' + siteId)
        run(D + 'store#MailSettings', {
            siteId,
            senderAddress: 'community@example.test',
            senderName: 'Community',
            templateId: 'PASS_TEST_INBOUND',
            expectedRevision: 0,
        })
        const unregistered = failure(D + 'store#Route', {
            siteId,
            address: 'support@elsewhere.test',
        })
        run(D + 'store#Route', {
            siteId,
            address: 'support@lists.example.test',
            contactListId: categoryId,
        })
        run(D + 'store#Route', {
            siteId,
            address: 'help@lists.example.test',
            contactListId: categoryId,
        })
        const duplicate = failure(D + 'store#Route', {
            siteId,
            address: 'Support@lists.example.test',
        })
        sys(() => {
            for (const name of ['ann', 'bob', 'cal']) {
                party[name] = call('mantle.party.PartyServices.create#Person', {
                    firstName: name,
                    lastName: 'Mail',
                }).partyId
                call('mantle.party.PartyServices.create#PartyUserAccount', {
                    partyId: party[name],
                    username: 'pass.mail.' + name,
                    emailAddress: name + '@sender.test',
                    newPassword: 'Lantern-quartz-41!',
                    newPasswordVerify: 'Lantern-quartz-41!',
                })
                const account = ec.entity
                    .find('moqui.security.UserAccount')
                    .condition('username', 'pass.mail.' + name)
                    .one()
                if (name !== 'cal')
                    call('create#moqui.security.public.VerifiedAddress', {
                        userId: account.userId,
                        emailAddress: account.emailAddress,
                        verifiedDate: baseTime,
                    })
                call('create#mantle.public.PublicSiteParty', {
                    siteId,
                    partyId: party[name],
                    statusId: 'PspActive',
                    roleEnumId: 'PsroMember',
                    revision: 1,
                    joinedDate: baseTime,
                })
                call('create#mantle.marketing.contact.ContactListParty', {
                    contactListId: categoryId,
                    partyId: party[name],
                    fromDate: baseTime - 60000,
                    statusId: 'CLPT_ACCEPTED',
                })
                call('create#mantle.forum.ForumPreference', {
                    siteId,
                    partyId: party[name],
                    scopeTypeCode: 'category',
                    scopeId: categoryId,
                    watchLevelEnumId: 'FwlWatching',
                    revision: 1,
                })
            }
        })
        return { unregistered, duplicate }
    },
    then({ unregistered, duplicate }) {
        unregistered.includes('not registered')
        duplicate.includes('already routed')
    },
})
feature('a notice carries a scoped reply address and thread identity', {
    when() {
        rootId = run(F + 'publish#Post', {
            siteId,
            contactListId: categoryId,
            title: 'Welcome',
            body: '<p>Say hello</p>',
            operationId: ec.user.randomString(32),
        }).rootCommEventId
        sys(() => call('mantle.forum.DeliveryWorkerServices.dispatch#Outbox', {}))
        const mail = capture
            .getMessages()
            .find((m) => m.toList.includes('ann@sender.test'))
        token =
            /^(?:support|help)\+([A-Za-z0-9_-]+)@lists\.example\.test$/.exec(
                mail.replyToList[0],
            )[1]
        annMessageId = mail.messageId
        return { mail }
    },
    then({ mail }) {
        token.length === 32
        mail.headers['List-Id'].startsWith(siteId)
    },
})
feature(
    'a verified reply posts once, without its quoted history, even through two aliases',
    {
        when() {
            const messageId = '<reply-1@sender.test>'
            const first = receive({
                to: 'support+' + token + '@lists.example.test',
                from: 'Ann <ann@sender.test>',
                messageId,
                text: 'Hello from my mail client.\n\nOn Monday, Community wrote:\n> Say hello\n',
            })
            const alias = receive({
                to: 'help@lists.example.test',
                from: 'ann@sender.test',
                messageId,
                text: 'Hello from my mail client.\n\nOn Monday, Community wrote:\n> Say hello\n',
            })
            const post = sys(() =>
                ec.entity
                    .find('mantle.party.communication.CommunicationEvent')
                    .condition('communicationEventId', first.postId || '')
                    .one(),
            )
            return {
                first,
                alias,
                body: post?.body,
                count: list('mantle.forum.ForumInboundReceipt', { siteId })
                    .length,
            }
        },
        then({ first, alias, body, count }) {
            first.result === 'pending' || first.result === 'posted'
            alias.result === 'duplicate'
            body.includes('Hello from my mail client.')
            !body.includes('Say hello')
            count === 1
        },
    },
)
feature(
    'forged, forwarded, unverified and expired senders are held or refused without a post',
    {
        when() {
            const forged = receive({
                to: 'support+' + token + '@lists.example.test',
                from: 'ann@sender.test',
                auth: false,
                text: 'Forged',
            })
            const forwarded = receive({
                to: 'support+' + token + '@lists.example.test',
                from: 'bob@sender.test',
                text: 'Forwarded',
            })
            const unverified = receive({
                to: 'support@lists.example.test',
                from: 'cal@sender.test',
                subject: 'New question',
                text: 'Unverified',
            })
            sys(() =>
                ec.entity
                    .find('mantle.forum.ForumReplyToken')
                    .condition({ siteId, partyId: party.ann })
                    .updateAll({ expireDate: new Date(baseTime - 1000) }),
            )
            const expired = receive({
                to: 'support+' + token + '@lists.example.test',
                from: 'ann@sender.test',
                text: 'Too late',
            })
            return { forged, forwarded, unverified, expired }
        },
        then({ forged, forwarded, unverified, expired }) {
            forged.result === 'held'
            forwarded.result === 'held'
            forwarded.reason.includes('another member')
            unverified.result === 'held'
            expired.result === 'rejected'
        },
    },
)
feature('automatic replies and our own mail are never posts', {
    when() {
        return {
            auto: receive({
                to: 'support@lists.example.test',
                from: 'bob@sender.test',
                text: 'I am away',
                extra: { 'auto-submitted': 'auto-replied' },
            }),
            own: receive({
                to: 'support@lists.example.test',
                from: 'community@example.test',
                text: 'Loop',
            }),
        }
    },
    then({ auto, own }) {
        auto.result === 'ignored'
        own.result === 'ignored'
    },
})
feature(
    'a category address starts a topic under web rules; replies by thread reference find their topic',
    {
        when() {
            const started = receive({
                to: 'support@lists.example.test',
                from: 'bob@sender.test',
                subject: 'Re: Fwd: A new question by email',
                text: 'How do I start?',
            })
            emailTopic = started.postId
            const threaded = receive({
                to: 'support@lists.example.test',
                from: 'ann@sender.test',
                subject: 'Re: Welcome',
                text: 'Replying by thread reference',
                extra: { 'in-reply-to': annMessageId },
            })
            const threadedPost = list('mantle.forum.ForumPostState', {
                communicationEventId: threaded.postId || '',
            })[0]
            const root = list('mantle.party.communication.CommunicationEvent', {
                communicationEventId: emailTopic || '',
            })[0]
            return {
                started,
                threaded,
                threadedRoot: threadedPost?.rootCommEventId,
                root,
            }
        },
        then({ started, threaded, threadedRoot, root }) {
            started.result === 'pending'
            root.subject === 'A new question by email'
            root.rootCommEventId == null
            threaded.result === 'pending' || threaded.result === 'posted'
            threadedRoot === rootId
        },
    },
)
feature(
    'approval of an emailed post sends one notification, and feedback reached its author',
    {
        when() {
            const r = list('mantle.forum.ForumReviewItem', {
                targetRecordId: emailTopic,
            })[0]
            capture.clear()
            run(M + 'decide#Review', {
                siteId,
                reviewId: r.forumReviewItemId,
                decision: 'approved',
                reason: 'Fine',
                expectedRevision: r.revision,
            })
            sys(() => call('mantle.forum.DeliveryWorkerServices.dispatch#Outbox', {}))
            sys(() => call('mantle.forum.DeliveryWorkerServices.dispatch#Outbox', {}))
            const outbox = list('mantle.forum.ForumOutbox', {
                communicationEventId: emailTopic,
                eventTypeCode: 'post',
            })
            return {
                outbox: outbox.length,
                toAnn: capture
                    .getMessages()
                    .filter((m) => m.toList.includes('ann@sender.test')).length,
            }
        },
        then({ outbox, toAnn }) {
            outbox === 1
            toAnn === 1
        },
    },
)
feature('an attachment that fails scanning is held and the text still posts', {
    when() {
        const bytes = new Uint8Array(
            Array.from('quarantine fixture').map((c) => c.charCodeAt(0)),
        )
        return receive({
            to: 'support@lists.example.test',
            from: 'ann@sender.test',
            subject: 'Re: Welcome',
            extra: { 'in-reply-to': annMessageId },
            parts: [
                {
                    contentType: 'text/plain',
                    contentText: 'See the attached file',
                },
                {
                    contentType: 'text/plain',
                    filename: 'notes.txt',
                    disposition: 'attachment',
                    contentBytes: bytes,
                },
            ],
        })
    },
    then(out) {
        out.result === 'pending' || out.result === 'posted'
        out.reason.includes('held for scanning')
    },
})
// a report is no authenticated sender's word (SEC-PFS-106, fault S5's rule): one marks its delivery alone (the ledger's hard bounce
// fact), and an address is blocked for every sender once reports name three of the site's deliveries to it (decision R11: the
// block is the ledger's MessageSuppression, which the forum's own mail meets too); bounces of the member's old address never
// count for the new one
feature('hard bounces for three of the forum notices to an address stop email to it; one, or an old address\'s, does not', {
    when() {
        const report = (from = 'MAILER-DAEMON@mx.sender.test', extra = {}) =>
            receive({
                to: 'support@lists.example.test',
                from,
                subject: 'Undelivered Mail Returned to Sender',
                extra: {
                    'content-type': 'multipart/report; report-type=delivery-status',
                    ...extra,
                },
                parts: [
                    { contentType: 'text/plain', contentText: 'Delivery failed.' },
                    {
                        contentType: 'message/delivery-status',
                        contentText:
                            'Final-Recipient: rfc822; ann@sender.test\nStatus: 5.1.1\n\nMessage-ID: ' +
                            annMessageId,
                    },
                ],
            })
        // the member's forum mail with a hard bounce fact
        const bounced = () =>
            list('mantle.party.MessageDelivery', {
                siteId,
                recipientPartyId: party.ann,
                receiptEnumId: 'MdrHardBounce',
            }).length
        // the ledger's blocks of the member's address: the third report blocks it for every sender too (plans/archive/Data-Model-Review.md,
        // fault S5)
        const blocks = () => {
            const address = String(list('moqui.security.UserAccount', { partyId: party.ann })[0]?.emailAddress || '')
                .trim()
                .toLowerCase()
            return list('mantle.party.MessageSuppression', { destinationKey: address, reasonEnumId: 'MsrHardBounce' }).filter(
                (row) => !row.organizationPartyId && !row.thruDate,
            ).length
        }
        const one = report()
        const afterOne = bounced()
        const blocksAfterOne = blocks()
        const current = list('mantle.party.MessageDelivery', { siteId, providerMessageId: annMessageId })[0]?.toAddress
        // deliveries of the member reported before: two to an old address, then two to the address reported now
        const bouncedTo = (prefix, toAddress) =>
            sys(() => {
                for (const n of [1, 2])
                    call('create#mantle.party.MessageDelivery', {
                        messageDeliveryId: prefix + n,
                        eventKey: 'spec:' + prefix + n,
                        sourceEnumId: 'MdsrcForumNotice',
                        recipientPartyId: party.ann,
                        toAddress,
                        channelEnumId: 'MdcEmail',
                        templateKey: 'spec',
                        siteId,
                        statusId: 'MdsSent',
                        receiptEnumId: 'MdrHardBounce',
                    })
            })
        bouncedTo('IM_OLD_', 'ann.old@sender.test')
        const again = report()
        const blocksAfterOld = blocks()
        bouncedTo('IM_BOUNCED_', current)
        const third = report()
        // a mail system of any name is known by its empty envelope sender
        const named = report('bounces@mx.sender.test', { 'return-path': '<>' })
        // the block the forum wrote is every sender's: a ledger delivery of another source to the address, even a transactional one
        const other = sys(() => {
            call('create#moqui.basic.Enumeration', {
                enumId: 'MdsrcSpecInbound',
                enumTypeId: 'MessageDeliverySource',
                description: 'Inbound spec source',
            })
            const address = list('moqui.security.UserAccount', { partyId: party.ann })[0].emailAddress
            return list('mantle.party.MessageDelivery', {
                messageDeliveryId: call('mantle.party.MessageServices.queue#Delivery', {
                    eventKey: 'spec:after-forum-bounce',
                    sourceEnumId: 'MdsrcSpecInbound',
                    recipientPartyId: party.ann,
                    toAddress: address,
                    templateKey: 'spec',
                    bodyParameters: { title: 'Spec' },
                    sendNow: true,
                }).deliveryId,
            })[0]
        })
        return { one, afterOne, blocksAfterOne, current, again, blocksAfterOld, third, named, blocksAfterThird: blocks(), other }
    },
    then({ one, afterOne, blocksAfterOne, current, again, blocksAfterOld, third, named, blocksAfterThird, other }) {
        !!current
        again.result === 'bounce'
        blocksAfterOld === 0
        other.statusId === 'MdsSuppressed'
        other.lastError === 'The address is suppressed'
        one.result === 'bounce'
        one.reason.includes('Hard bounce')
        afterOne === 1
        blocksAfterOne === 0
        third.result === 'bounce'
        named.reason.includes('Hard bounce')
        blocksAfterThird === 1
    },
})
feature('the mail screen shows routes and masked inbound outcomes, and the route to edit as it is', {
    when() {
        const { routeId } = run(D + 'store#Route', {
            siteId,
            address: 'paused@lists.example.test',
            contactListId: categoryId,
            active: false,
        })
        const render = () =>
            ec.screen
                .makeTest()
                .rootScreen('component://mr-pass/screen/Pass.xml')
                .render(
                    'Forum/Settings/Mail',
                    {
                        routeId,
                        resolvedSiteId: siteId,
                        publicHost: 'inbound.example.test',
                        publicPath: '/forum',
                    },
                    null,
                )
        const out = withConf('mantle@forum-inbound-accounts', '', render)
        // with an inbound account named, no notice that routes take no mail (SEC-PFS-85)
        const named = withConf('mantle@forum-inbound-accounts', 'SOME_ACCOUNT', render)
        const form = out.output.split('id="PassMailStoreRoute"')[1].split('</form>')[0]
        const input = (name) => (form.match(new RegExp(`<input[^>]* name="${name}"[^>]*>`, 'g')) || []).join()
        return { html: out.output, errors: out.errorMessages, namedHtml: named.output, routeId, input }
    },
    then({ html, errors, namedHtml, routeId, input }) {
        input('routeId').includes(`value="${routeId}"`)
        input('address').includes('value="paused@lists.example.test"')
        input('contactListId').includes(`value="${categoryId}"`)
        input('expectedRevision').includes('value="1"')
        input('active') !== '' && !/ checked/.test(input('active'))
        html.includes('PassMailNoInboundAccount')
        !namedHtml.includes('PassMailNoInboundAccount')
        errors.length === 0
        html.includes('support@lists.example.test')
        html.includes('Inbound messages')
        !html.includes('ann@sender.test')
        html.includes('PassMailStoreRoute')
    },
})
feature(
    "another domain's DKIM pass or a failed DMARC never authenticates a sender",
    {
        when() {
            const lookalike = receive({
                to: 'support@lists.example.test',
                from: 'bob@sender.test',
                text: 'Lookalike signer',
                auth: false,
                extra: {
                    'authentication-results':
                        'gw.example.test; dkim=pass header.d=sender.test.evil.example; dmarc=fail header.from=sender.test',
                },
            })
            const mixed = receive({
                to: 'support@lists.example.test',
                from: 'bob@sender.test',
                text: 'Mixed signatures',
                auth: false,
                extra: {
                    'authentication-results':
                        'gw.example.test; dkim=fail header.d=sender.test; dkim=pass header.d=attacker.example',
                },
            })
            const aligned = receive({
                to: 'support@lists.example.test',
                from: 'bob@sender.test',
                subject: 'Re: Welcome',
                text: 'Signed by my domain',
                auth: false,
                extra: {
                    'authentication-results':
                        'gw.example.test; dkim=pass header.d=sender.test',
                    'in-reply-to': annMessageId,
                },
            })
            return { lookalike, mixed, aligned }
        },
        then({ lookalike, mixed, aligned }) {
            lookalike.result === 'held'
            mixed.result === 'held'
            aligned.result !== 'held'
        },
    },
)
