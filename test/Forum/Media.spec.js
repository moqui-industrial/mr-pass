const S = 'mantle.public.SiteServices.',
    F = 'mantle.forum.ForumServices.'
const run = (name, input) => call(name, { input }).result
let siteId, categoryId, cleanId, badId, rootId
const started = Date.now()
function failure(work) {
    try {
        work()
        return ''
    } catch (error) {
        ec.message.clearErrors()
        return String(error.message)
    }
}
function upload(text) {
    return ec.resource
        .script('component://mr-mantle/service/mantle/forum/Forum.js')
        .execute('stageAttachment', {
            siteId,
            contactListId: categoryId,
            file: {
                name: 'fixture.txt',
                size: text.length,
                contentType: 'text/plain',
                write(location) {
                    ec.resource.getLocationReference(location).putText(text)
                },
            },
        }).attachment
}
// a real 1x1 PNG
const PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQMgn7DwAClAGcHVtGXwAAAABJRU5ErkJggg=='
/* A file given as image/png (or contentType) with these bytes, staged for a post (or with purpose), authorization off as a
   page's call. */
function stagePng(bytes, purpose, contentType = 'image/png', name = null) {
    const old = ec.artifactExecution.disableAuthz()
    try {
        return ec.resource
            .script('component://mr-mantle/service/mantle/forum/Forum.js')
            .execute(
                'stageAttachment',
                Object.assign(
                    {
                        siteId,
                        file: {
                            name:
                                name ??
                                (contentType === 'text/plain'
                                    ? 'notes.txt'
                                    : purpose === 'avatar'
                                      ? 'avatar.png'
                                      : 'image.png'),
                            size: bytes.length,
                            contentType,
                            write(location) {
                                ec.resource
                                    .getLocationReference(location)
                                    .putBytes(bytes)
                            },
                        },
                    },
                    purpose ? { purpose } : { contactListId: categoryId },
                ),
            ).attachment
    } finally {
        if (!old) ec.artifactExecution.enableAuthz()
    }
}
spec({
    stepwise: true,
    setupSpec() {
        login('john.doe')
        ec.user.setEffectiveTime(started)
    },
    cleanupSpec() {
        login('john.doe')
    },
})
feature('staging is actor-owned and scanner rejection is quarantined', {
    when() {
        siteId = run(S + 'create#Site', {
            name: 'Media fixture',
            ownerOrganizationId: 'ORG_ZIZI_SERVICES',
            ownerPartyId: ec.user.userAccount.partyId,
        }).siteId
        run(S + 'update#Site', {
            siteId,
            state: 'published',
            expectedRevision: 1,
        })
        categoryId = run(F + 'store#Category', {
            siteId,
            name: 'Media',
            operationId: 'media-category-001',
        }).contactListId
        run(F + 'set#CategoryAccess', {
            siteId,
            contactListId: categoryId,
            visibility: 'public',
            publicationState: 'published',
            confirm: true,
            expectedRevision: 1,
        })
        const old = ec.artifactExecution.disableAuthz()
        let clean, bad
        try {
            clean = upload('clean fixture')
            bad = upload('quarantine fixture')
        } finally {
            if (!old) ec.artifactExecution.enableAuthz()
        }
        cleanId = clean.attachmentId
        badId = bad.attachmentId
        const staged = failure(() =>
            run(F + 'get#Attachment', { siteId, attachmentId: cleanId }),
        )
        return { clean, bad, staged }
    },
    then({ clean, bad, staged }) {
        clean.scanState === 'clean'
        bad.scanState === 'quarantined'
        staged.includes('not found')
    },
})
/* With no scanner of PASS's own the server's malware scan is its scan step (PortalMedia.scannerService), with the same
   quarantine: the EICAR test string, in two halves so that no scanner takes the repository for infected, a scanner that
   does not answer, and a file too large to scan, which over-size="allow" lets by elsewhere and nobody looked at. */
feature("with no pass@scanner-service the server's malware scan decides, by the same quarantine", {
    when() {
        const scanner = ec.factory.getTool('MalwareScanner')
        const EICAR = [
            'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR',
            '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
        ].join('')
        const old = ec.artifactExecution.disableAuthz()
        try {
            return withConf('pass@scanner-service', '', () => {
                const none = failure(() => upload('no scanner'))
                return withConf('resource-facade/malware-scan@address', scanner.start(), () => {
                    const clean = upload('an ordinary note'),
                        bad = upload('note ' + EICAR)
                    scanner.stop()
                    const down = upload('while the scanner is down')
                    scanner.start()
                    const large = withConf('resource-facade/malware-scan@over-size', 'allow', () =>
                        withConf('resource-facade/malware-scan@max-bytes', '10', () => upload('a note over the size')),
                    )
                    return { none, clean, bad, down, large }
                })
            })
        } finally {
            if (!old) ec.artifactExecution.enableAuthz()
        }
    },
    then({ none, clean, bad, down, large }) {
        none.includes('Media scanning and storage must be configured')
        clean.scanState === 'clean'
        bad.scanState === 'quarantined'
        down.scanState === 'quarantined'
        large.scanState === 'quarantined'
    },
})
feature(
    'failed finalization rolls back post, revision, receipt and outbox together',
    {
        when() {
            const operationId = 'media-rollback-001',
                error = failure(() =>
                    run(F + 'publish#Post', {
                        siteId,
                        contactListId: categoryId,
                        title: 'Atomic failure',
                        body: 'Must roll back',
                        operationId,
                        attachmentIds: [cleanId, badId],
                    }),
                )
            const count = (name) =>
                ec.entity
                    .find(name)
                    .disableAuthz()
                    .condition('siteId', siteId)
                    .count()
            const state = ec.entity
                .find('mantle.forum.ForumAttachment')
                .disableAuthz()
                .condition('forumAttachmentId', cleanId)
                .one()
            return {
                error,
                topics: count('mantle.forum.ForumTopic'),
                outbox: count('mantle.forum.ForumOutbox'),
                receipts: count('mantle.forum.ForumOperationReceipt'),
                bound: state.communicationEventId,
            }
        },
        then({ error, topics, outbox, receipts, bound }) {
            error.includes('scanning')
            topics === 0
            outbox === 0
            receipts === 1
            bound === null
        },
    },
)
feature(
    'downloads follow current publication and abandoned staging expires after seven days',
    {
        when() {
            rootId = run(F + 'publish#Post', {
                siteId,
                contactListId: categoryId,
                title: 'Attached',
                body: 'Safe file',
                operationId: 'media-valid-001',
                attachmentIds: [cleanId],
            }).rootCommEventId
            logout()
            const visible = run(F + 'get#Attachment', {
                siteId,
                attachmentId: cleanId,
            }).attachment.filename
            login('john.doe')
            run(F + 'set#CategoryAccess', {
                siteId,
                contactListId: categoryId,
                visibility: 'members',
                publicationState: 'published',
                confirm: true,
                expectedRevision: 2,
            })
            logout()
            const hidden = failure(() =>
                run(F + 'get#Attachment', { siteId, attachmentId: cleanId }),
            )
            login('john.doe')
            ec.user.setEffectiveTime(started + 8 * 86400000)
            const cleanup = call(
                'mantle.forum.MediaWorkerServices.cleanup#StagedAttachments',
                {},
            )
            return {
                visible,
                hidden,
                removed: cleanup.removedCount,
                remaining: ec.entity
                    .find('mantle.forum.ForumAttachment')
                    .disableAuthz()
                    .condition('forumAttachmentId', badId)
                    .count(),
            }
        },
        then({ visible, hidden, removed, remaining }) {
            visible === 'fixture.txt'
            hidden.includes('not found')
            // Other specs' abandoned staging expires in the same run; this spec's own item is gone.
            removed >= 1
            remaining === 0
        },
    },
)

// R:B2-9: a file is held to the bytes of the type it is given as (PortalMedia.matches), a post's and an avatar's alike
feature(
    'a file given as image/png whose bytes are not a PNG is refused and not kept; a real PNG is staged',
    {
        when() {
            login('john.doe')
            const count = () =>
                ec.entity
                    .find('mantle.forum.ForumAttachment')
                    .disableAuthz()
                    .condition('siteId', siteId)
                    .count()
            const before = count()
            const text = new Uint8Array(
                Array.from('not an image').map((c) => c.charCodeAt(0)),
            )
            const post = failure(() => stagePng(text))
            const avatar = failure(() => stagePng(text, 'avatar'))
            const after = count()
            const real = stagePng(StringUtilities.base64Decode(PNG))
            return {
                post,
                avatar,
                kept: after - before,
                real,
                staged: count() - after,
            }
        },
        then({ post, avatar, kept, real, staged }) {
            post.includes('is not the image/png file it says it is')
            avatar.includes('is not the image/png file it says it is')
            kept === 0
            real.scanState === 'clean'
            staged === 1
        },
    },
)
// the text rule (PortalMedia.matches): no NUL byte and valid UTF-8 throughout
// An upload over the limit is refused by its size, before it is written or counted: a forum attachment (the site's limit, at
// most 10 MiB) and a portal's file (10 MiB). Does not prove: the bound on the request's body, the framework's.
feature('v5.0.0-5.2.1: an attachment or a portal file over its limit is refused before it is written', {
    when() {
        const written = []
        const file = (size) => ({
            name: 'big.png',
            size,
            contentType: 'image/png',
            write(location) {
                written.push(location)
                throw new Error('written')
            },
        })
        const forum = (size) => failure(() =>
            ec.resource
                .script('component://mr-mantle/service/mantle/forum/Forum.js')
                .execute('stageAttachment', { siteId, contactListId: categoryId, file: file(size) }))
        const { stage } = ec.resource.script('component://mr-mantle/service/mantle/party/PortalMedia.js')
        const old = ec.artifactExecution.disableAuthz()
        try {
            const over = [forum(10485761), failure(() => stage(file(10485761)))]
            const before = written.length
            // the control: the same portal file at the limit goes on to be written
            return { over, before, at: failure(() => stage(file(10485760))), after: written.length }
        } finally {
            if (!old) ec.artifactExecution.enableAuthz()
        }
    },
    then({ over, before, at, after }) {
        over[0].includes('Upload must contain 1 byte to')
        over[1].includes('at most 10 MB')
        before === 0
        at === 'written'
        after === 1
    },
})

// The name an attachment is saved by says its type. Does not prove: a repository's file, committed under its own name.
feature('v5.0.0-5.2.2: an attachment named as another type than its bytes is kept with its own extension', {
    when() {
        const { attachmentName } = ec.resource.script(
            'component://mr-mantle/service/mantle/forum/ForumCore.js',
        )
        const png = StringUtilities.base64Decode(PNG)
        return {
            // one upload (a new member has ten a day); the other names by the function that names it
            page: stagePng(png, null, 'image/png', 'invoice.html').filename,
            bare: attachmentName('invoice', 'image/png'),
            // text under a name that is run, or opened by another program than an editor
            text: ['run.js', 'page.html', 'page.XHTML', 'run.mjs', 'drawing.svg', 'data.xml', 'style.xsl', 'scan.pdf', 'photo.jpg',
                'saved.mht', 'setup.exe', 'go.bat', 'go.CMD', 'go.ps1', 'go.vbs', 'letter.docx', 'files.zip', 'odd.unknown', '.profile'
            ].filter((name) => attachmentName(name, 'text/plain') !== name + '.txt'),
            // Windows drops trailing dots and spaces: they do not hide the extension
            trailing: ['go.bat.', 'go.bat . ', 'notes.txt..', '...'].map((name) => attachmentName(name, 'text/plain')),
            trailingPicture: attachmentName('photo.png. ', 'image/png'),
            // text of its own kind
            sources: ['a.txt', 'README.md', 'rows.csv', 'rows.tsv', 'server.log', 'q.sql', 'a.json', 'a.yaml', 'a.yml', 'a.toml', 'a.ini',
                'a.conf', 'fix.patch', 'fix.diff', 'site.css', 'run.sh', 'lib.rs', 'app.ts', 'App.java', 'a.py', 'a.rb', 'a.go', 'a.c',
                'a.h', 'a.cpp', 'a.cs', 'a.kt', 'a.swift', 'Dockerfile', 'notes'].filter((name) => attachmentName(name, 'text/plain') !== name),
            // the control: a name that already says its type is kept
            own: attachmentName('Photo 1.PNG', 'image/png'),
        }
    },
    then({ page, bare, text, trailing, trailingPicture, sources, own }) {
        page == 'invoice.html.png'
        bare == 'invoice.png'
        text.join(', ') == ''
        trailing == ['go.bat.txt', 'go.bat.txt', 'notes.txt', 'attachment']
        trailingPicture == 'photo.png'
        own == 'Photo 1.PNG'
        // the control: a text file keeps the name of its kind of text
        sources.join(', ') == ''
    },
})

feature(
    'a file given as text/plain with a NUL byte or bytes that are not UTF-8 is refused; UTF-8 text is staged',
    {
        when() {
            login('john.doe')
            const text = (bytes) =>
                failure(() =>
                    stagePng(new Uint8Array(bytes), null, 'text/plain'),
                )
            return {
                nul: text([0x61, 0x00, 0x62]),
                latin1: text([0x63, 0x61, 0x66, 0xe9]),
                overlong: text([0xc0, 0xaf]),
                utf8: text([
                    0x63, 0x61, 0x66, 0xc3, 0xa9, 0x20, 0xe2, 0x82, 0xac,
                ]),
            }
        },
        then({ nul, latin1, overlong, utf8 }) {
            nul.includes('is not the text/plain file it says it is')
            latin1.includes('is not the text/plain file it says it is')
            overlong.includes('is not the text/plain file it says it is')
            utf8 === ''
        },
    },
)
feature(
    'profile avatars finalize only scanned actor-owned images and follow profile visibility',
    {
        when() {
            login('john.doe')
            const attachment = stagePng(
                StringUtilities.base64Decode(PNG),
                'avatar',
            )
            const profile = run(S + 'store#Profile', {
                siteId,
                handle: 'media-owner',
                displayName: 'Media owner',
                discoverability: 'hidden',
                avatarId: attachment.attachmentId,
                expectedRevision: 0,
            }).profile
            const owner = run(F + 'get#Attachment', {
                siteId,
                attachmentId: attachment.attachmentId,
            }).attachment
            const remove = failure(() =>
                run(F + 'remove#StagedAttachment', {
                    siteId,
                    attachmentId: attachment.attachmentId,
                }),
            )
            logout()
            const hidden = failure(() =>
                run(F + 'get#Attachment', {
                    siteId,
                    attachmentId: attachment.attachmentId,
                }),
            )
            login('john.doe')
            run(S + 'store#Profile', {
                siteId,
                handle: profile.handle,
                displayName: profile.displayName,
                discoverability: 'public',
                expectedRevision: profile.revision,
            })
            logout()
            const visible = run(F + 'get#Attachment', {
                siteId,
                attachmentId: attachment.attachmentId,
            }).attachment.filename
            login('john.doe')
            const state = ec.entity
                .find('mantle.forum.ForumAttachment')
                .condition('forumAttachmentId', attachment.attachmentId)
                .disableAuthz()
                .one()
            return {
                profile,
                owner,
                remove,
                hidden,
                visible,
                expiry: state.expireDate,
                body: state.communicationEventId,
            }
        },
        then({ profile, owner, remove, hidden, visible, expiry, body }) {
            profile.avatarId === owner.attachmentId
            remove.includes('not found')
            hidden.includes('not found')
            visible === 'avatar.png'
            expiry == null
            body == null
        },
    },
)

feature(
    'post attachment removal is atomic and profile media cannot be republished as post media',
    {
        when() {
            login('john.doe')
            const removed = run(F + 'update#Post', {
                siteId,
                postId: rootId,
                body: 'Removed the old attachment',
                reason: 'Remove attachment',
                expectedRevision: 1,
                attachmentIds: [],
            })
            const hidden = failure(() =>
                run(F + 'get#Attachment', { siteId, attachmentId: cleanId }),
            )
            const avatar = run(S + 'get#Profile', {
                siteId,
                handle: 'media-owner',
            }).profile.avatarId
            const refused = failure(() =>
                run(F + 'update#Post', {
                    siteId,
                    postId: rootId,
                    body: 'Do not republish profile media',
                    reason: 'Try forbidden media reuse',
                    expectedRevision: 2,
                    attachmentIds: [avatar],
                }),
            )
            const state = ec.entity
                .find('mantle.forum.ForumPostState')
                .condition('communicationEventId', rootId)
                .disableAuthz()
                .one()
            return {
                removed,
                hidden,
                refused,
                revision: Number(state.revision),
            }
        },
        then({ removed, hidden, refused, revision }) {
            removed.revision === 2
            hidden.includes('not found')
            refused.includes('scanning')
            revision === 2
        },
    },
)

feature('v5.0.0-5.2.4: a member has no more files and bytes in posts than the deployer gives', {
    when() {
        const kept = () => {
            const total = ec.entity
                .find('mantle.forum.ForumAttachmentOwnerTotal')
                .condition({ ownerPartyId: ec.user.userAccount.partyId })
                .selectFields(['fileCount', 'byteTotal'])
                .disableAuthz()
                .list()[0]
            return { files: Number(total?.fileCount || 0), bytes: Number(String(total?.byteTotal ?? 0)) }
        }
        // the day's uploads of the features before are another limit
        const state = ec.entity
            .find('mantle.forum.ForumMemberState')
            .condition({ siteId, partyId: ec.user.userAccount.partyId })
            .disableAuthz()
            .one()
        state.dayKey = ''
        const old = ec.artifactExecution.disableAuthz()
        try {
            state.update()
        } finally {
            if (!old) ec.artifactExecution.enableAuthz()
        }
        const id = upload('one more').attachmentId
        const { files, bytes } = kept()
        const at = (name, most) =>
            withConf('mantle@forum-' + name + '-per-member', String(most), () => failure(() => upload('eight ch')))
        return {
            id,
            count: at('files', files),
            // the control: a file fits below each
            countFits: at('files', files + 1),
            size: at('bytes', bytes + 8 + 7),
            sizeFits: at('bytes', bytes + 8 + 8),
        }
    },
    then({ id, count, countFits, size, sizeFits }) {
        !!id
        count.includes('limitReached')
        countFits == ''
        size.includes('limitReached')
        sizeFits == ''
    },
})
