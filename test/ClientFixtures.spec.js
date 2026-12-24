spec({
    setupSpec() {
        login('john.doe')
        ec.artifactExecution.disableAuthz()
    },
    cleanupSpec() {
        ec.artifactExecution.enableAuthz()
    },
})
feature('provision a published HTTP test community', {
    when() {
        const siteId = 'PASS_HTTP',
            partyId = ec.user.userAccount.partyId
        call('create#mantle.public.PublicSite', {
            siteId,
            ownerPartyId: 'ORG_ZIZI_SERVICES',
            name: 'PASS HTTP community',
            statusId: 'PsiPublished',
            registrationModeEnumId: 'PrmClosed',
            locale: 'en',
            timeZone: 'UTC',
            policyRevision: 1,
            generation: 1,
        })
        call('create#mantle.public.PublicSiteParty', {
            siteId,
            partyId,
            statusId: 'PspActive',
            roleEnumId: 'PsroOwner',
            revision: 1,
        })
        const run = (service, input) =>
            call(service, {
                input: service.endsWith('store#Category')
                    ? { operationId: ec.user.randomString(32), ...input }
                    : input,
            }).result
        run('mantle.public.SiteServices.store#Mounts', {
            siteId,
            expectedRevision: 1,
            mounts: [
                { app: 'forum', pathPrefix: '/forum' },
                { app: 'account', pathPrefix: '/account' },
                { app: 'members', pathPrefix: '/members' },
                { app: 'sites', pathPrefix: '/sites' },
            ],
            hosts: [{ hostname: '127.0.0.1', canonical: true }],
        })
        const category = run('mantle.forum.ForumServices.store#Category', {
            siteId,
            name: 'Welcome',
        })
        run('mantle.forum.ForumServices.set#CategoryAccess', {
            siteId,
            contactListId: category.contactListId,
            visibility: 'public',
            publicationState: 'published',
            confirm: true,
            expectedRevision: 1,
        })
        const published = run('mantle.forum.ForumServices.publish#Post', {
            siteId,
            contactListId: category.contactListId,
            title: 'Welcome to the community',
            body: '<p>Public server-rendered discussion.</p>',
            operationId: 'http-fixture-001',
        })
        const state = ec.entity
            .find('mantle.forum.ForumMemberState')
            .condition({ siteId, partyId })
            .one()
        state.set('lastPostedDate', Date.now() - 60000)
        // The browser specs start several topics in one run; an established owner is past the new-member daily cap.
        state.set('trustLevelEnumId', 'FtlMember')
        state.update()
        // A second member with a public profile, so the browser specs can exchange private messages.
        const reader = call('mantle.party.PartyServices.create#Person', {
            firstName: 'Forum',
            lastName: 'Reader',
        }).partyId
        call('mantle.party.PartyServices.create#PartyUserAccount', {
            partyId: reader,
            username: 'pass.http.reader',
            emailAddress: 'reader@example.test',
            newPassword: 'Lantern-quartz-41!',
            newPasswordVerify: 'Lantern-quartz-41!',
        })
        call('create#mantle.public.PublicSiteParty', {
            siteId,
            partyId: reader,
            statusId: 'PspActive',
            roleEnumId: 'PsroMember',
            revision: 1,
        })
        // Only the recipient needs a handle; the owner's profile is created by the remote profile check.
        call('create#mantle.public.PublicSiteProfile', {
            siteId,
            partyId: reader,
            handle: 'reader',
            displayName: 'reader',
            discoverabilityEnumId: 'PpdMembers',
            revision: 1,
        })
        return published
    },
    then(result) {
        result.state === 'published'
    },
})
// The security proofs' accounts (test/proofs), set again on every run, so that a database kept between runs takes the
// proofs again. pass.pw.proof is a public account whose password V6Authentication changes: its password and its count of
// failed logins are reset here. pass.reg.proof@example.test is a registration waiting for its address check, as
// begin#Registration leaves one (a disabled account with a password nobody knows), with two codes: one good for an hour
// and one already expired. The codes are known here and in the proof, as the mailbox would hold them (the framework's
// ClientFixtures does the same for its single-use factor); V6Authentication uses each once.
// Level 2 (P5): pass.session.proof, whose password V7SessionManagement changes, is set again here as pass.pw.proof is;
// pass.mfa.proof is in a group that requires a second factor (requireAuthcFactor) and has no factor of its own, so its code
// goes to its email address, as a public account's does. PASS_HTTP also answers on pass.sites.localhost, a host whose
// framework routes test/MoquiConf.xml refuses (V3WebFrontend, 3.5.4).
// A lost second factor (V6Authentication, 6.4.4): three public accounts, each with an authenticator whose secret the proof
// has, and a recovery at PASS_HTTP as the job leaves one: pass.lost.proof's and pass.back.proof's wait is over and their code
// was mailed, pass.wait.proof's still waits. The codes and the Cancel links' tokens are known here and in the proof, as the
// mailbox would hold them.
const PROOF_USER = 'pass.pw.proof',
    PROOF_PASSWORD = 'Dahlia-ridge-54!'
const SESSION_USER = 'pass.session.proof',
    SESSION_PASSWORD = 'Ember-ridge-55!'
const MFA_USER = 'pass.mfa.proof',
    MFA_PASSWORD = 'Cobalt-ridge-53!'
const LOST_PASSWORD = 'Fennel-ridge-56!',
    LOST_USERS = [
        { username: 'pass.lost.proof', firstName: 'Lost', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', code: '4171520963827710' },
        { username: 'pass.back.proof', firstName: 'Back', secret: 'KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU', code: '5528104466173092' },
        { username: 'pass.wait.proof', firstName: 'Wait', secret: 'MFRGGZDFMZTWQ2LKMFRGGZDFMZTWQ2LK', code: null },
    ]
const REG_ADDRESS = 'pass.reg.proof@example.test',
    REG_CODE = 'PassRegProofLiveCode'.padEnd(64, '0'),
    REG_EXPIRED_CODE = 'PassRegProofExpiredCode'.padEnd(64, '0')
feature("the security proofs' accounts are made or set again", {
    when() {
        const account = (username) =>
            ec.entity.find('moqui.security.UserAccount').condition({ username }).one()
        // a public account with a party, its password and failed logins as a proof expects them
        const proofAccount = (username, password, firstName) => {
            const made = !account(username)
            if (made) {
                const partyId = call('mantle.party.PartyServices.create#Person', {
                    firstName,
                    lastName: 'Proof',
                }).partyId
                call('mantle.party.PartyServices.create#PartyUserAccount', {
                    partyId,
                    username,
                    emailAddress: username.replace(/^pass\./, '') + '@example.test',
                    newPassword: password,
                    newPasswordVerify: password,
                })
            }
            const ua = account(username)
            // an account just made has the password already; one kept from an earlier run gets it again
            if (!made)
                ua.setAll({
                    currentPassword: ec.user.hashPassword(password),
                    passwordSalt: '',
                    passwordHashType: 'argon2',
                    passwordBase64: 'N',
                })
            ua.setAll({
                requirePasswordChange: 'N',
                disabled: 'N',
                disabledDateTime: null,
                successiveFailedLogins: 0,
            })
            ua.update()
            return ua
        }
        const pw = proofAccount(PROOF_USER, PROOF_PASSWORD, 'Password')
        const sessionUser = proofAccount(SESSION_USER, SESSION_PASSWORD, 'Session')
        const mfaUser = proofAccount(MFA_USER, MFA_PASSWORD, 'Factor')
        const once = (entity, key, fields) => {
            const old = ec.entity.find(entity).condition(key).one()
            if (old) {
                old.setAll(fields)
                old.update()
            } else {
                const row = ec.entity.makeValue(entity)
                row.setAll({ ...key, ...fields })
                row.create()
            }
        }
        const day = 86400000
        // a site offers the replacement of a lost factor where each of its mails can be sent: to a port here that takes none
        once('moqui.basic.email.EmailServer', { emailServerId: 'PASS_PROOF_RELAY' }, { smtpHost: '127.0.0.1', smtpPort: '9' })
        for (const kind of ['LINK', 'NOTICE', 'CODE', 'DONE']) {
            const template = ec.entity.find('moqui.basic.email.EmailTemplate').condition('emailTemplateId', 'FACTOR_RECOVERY_' + kind).one()
            template.setAll({ fromAddress: 'proof@example.test', emailServerId: 'PASS_PROOF_RELAY' })
            template.update()
        }
        for (const lost of LOST_USERS) {
            const ua = proofAccount(lost.username, LOST_PASSWORD, lost.firstName)
            for (const entity of ['moqui.security.UserAuthcFactor', 'moqui.security.FactorRecovery'])
                ec.entity.find(entity).condition({ userId: ua.userId }).deleteAll()
            once('moqui.security.UserAuthcFactor', { factorId: 'PROOF_' + lost.firstName }, {
                userId: ua.userId,
                factorTypeEnumId: 'UafTotp',
                factorOption: lost.secret,
                fromDate: new Date(0),
                needsValidation: 'N',
            })
            const cancelToken = ('PassLostProofCancel' + lost.firstName).padEnd(64, '0')
            const set = ua.passwordSetDate ? ec.user.timestampMillis(ua.passwordSetDate) : ''
            once('moqui.security.FactorRecovery', { factorRecoveryId: 'PROOF_' + lost.firstName }, {
                userId: ua.userId,
                statusId: lost.code ? 'FrecReady' : 'FrecRequested',
                verifyMethodEnumId: 'FvmMailbox',
                siteId: 'PASS_HTTP',
                pageUrl: 'https://127.0.0.1/account/FactorRecovery',
                requestedDate: Date.now() - 3 * day,
                startedDate: Date.now() - (lost.code ? 3 * day : day),
                usableDate: Date.now() + (lost.code ? -3600000 : 2 * day),
                remindedDate: lost.code ? Date.now() - day : null,
                expireDate: Date.now() + (lost.code ? day : 9 * day),
                codeHash: lost.code ? ec.user.hashPassword(lost.code) : null,
                cancelToken,
                cancelHash: ec.user.singleUseCodeHash(cancelToken),
                accountHash: ec.user.singleUseCodeHash(String(ua.emailAddress).toLowerCase() + '|' + set),
            })
        }
        once('moqui.security.UserGroup', { userGroupId: 'PASS_PROOF_MFA' }, {
            description: 'PASS proofs: a second factor required',
            requireAuthcFactor: 'Y',
        })
        once('moqui.security.UserGroupMember', { userGroupId: 'PASS_PROOF_MFA', userId: mfaUser.userId, fromDate: new Date(0) }, {})
        if (!ec.entity.find('mantle.public.PublicSiteHost').condition({ hostname: 'pass.sites.localhost' }).one())
            call('create#mantle.public.PublicSiteHost', {
                hostname: 'pass.sites.localhost',
                siteId: 'PASS_HTTP',
                canonical: 'N',
                hostKindEnumId: 'PshkLive',
            })

        // a sign-in at a provider starts with no request to it (V7SessionManagement, v5.0.0-7.6.2)
        once('moqui.security.sso.AuthFlow', { authFlowId: 'PASS_TEST_SSO' }, {
            authFlowTypeEnumId: 'AftOauth',
            description: 'Proof provider',
            disabled: 'N',
        })
        once('moqui.security.sso.OauthFlow', { authFlowId: 'PASS_TEST_SSO' }, {
            clientTypeEnumId: 'OctOauth20',
            clientId: 'pass-proof',
            secret: 'pass-proof-secret',
            authorizeUrl: 'https://idp.example.test/authorize',
            tokenUrl: 'https://idp.example.test/token',
            userInfoUrl: 'https://idp.example.test/user',
            scope: 'email',
        })

        // as begin#Registration makes the account: its address as the user name, disabled, a password nobody knows
        const rules = ec.user.passwordRules
        const placeholder =
            ec.user.randomString(48) +
            '7'.repeat(Number(rules.minDigits) || 0) +
            '!'.repeat(Number(rules.minOthers) || 0)
        if (!account(REG_ADDRESS))
            call('org.moqui.impl.UserServices.create#UserAccount', {
                username: REG_ADDRESS,
                emailAddress: REG_ADDRESS,
                newPassword: placeholder,
                newPasswordVerify: placeholder,
                disabled: 'Y',
                deferIdentityLink: true,
            })
        const reg = account(REG_ADDRESS)
        reg.setAll({
            currentPassword: ec.user.hashPassword(placeholder),
            passwordSalt: '',
            passwordHashType: 'argon2',
            passwordBase64: 'N',
            disabled: 'Y',
            disabledDateTime: null,
            successiveFailedLogins: 0,
        })
        reg.update()
        ec.entity.find('moqui.security.public.VerifiedAddress').condition({ userId: reg.userId }).deleteAll()
        const now = ec.user.timestampMillis(ec.user.nowTimestamp)
        const challenge = (challengeId, code, expiresAt) => {
            const fields = {
                userId: reg.userId,
                emailAddress: REG_ADDRESS,
                tokenHash: ec.user.singleUseCodeHash(code),
                expireDate: expiresAt,
                usedDate: null,
                newAccount: 'Y',
            }
            const old = ec.entity
                .find('moqui.security.public.RegistrationChallenge')
                .condition({ registrationChallengeId: challengeId })
                .one()
            if (old) {
                old.setAll(fields)
                old.update()
            } else {
                const row = ec.entity.makeValue('moqui.security.public.RegistrationChallenge')
                row.setAll({ registrationChallengeId: challengeId, ...fields })
                row.create()
            }
        }
        challenge('PASS_PROOF_REG_LIVE', REG_CODE, now + 3600000)
        challenge('PASS_PROOF_REG_EXPIRED', REG_EXPIRED_CODE, now - 60000)
        return {
            pw: account(PROOF_USER),
            sessionUser: account(SESSION_USER),
            recoveries: ec.entity.find('moqui.security.FactorRecovery').condition('siteId', 'PASS_HTTP').condition('statusId', 'in', ['FrecRequested', 'FrecReady']).count(),
            mfaMember: ec.entity.find('moqui.security.UserGroupMember').condition({ userGroupId: 'PASS_PROOF_MFA', userId: mfaUser.userId }).count(),
            reg: account(REG_ADDRESS),
            open: ec.entity
                .find('moqui.security.public.RegistrationChallenge')
                .condition('userId', reg.userId)
                .condition('usedDate', null)
                .count(),
        }
    },
    then({ pw, sessionUser, recoveries, mfaMember, reg, open }) {
        pw.disabled === 'N'
        ec.user.passwordsMatch(PROOF_PASSWORD, pw.currentPassword, pw.passwordHashType, pw.passwordSalt, false)
        sessionUser.disabled === 'N'
        sessionUser.successiveFailedLogins == 0
        recoveries == 3
        mfaMember == 1
        reg.disabled === 'Y'
        open === 2
    },
})
