/* Authentication stays at the configured authority; the browser sees only its local session. */
// hemp: mr-pass:process/SignInAtAuthority
const verbs = {
    startSession: ['start', 'Session', 'session'],
    completeSession: ['complete', 'Session', 'challenge'],
    sendSessionCode: ['send', 'SessionCode', 'code'],
    beginRegistration: ['begin', 'Registration', 'registration'],
    verifyRegistration: ['verify', 'Registration', 'verification'],
    requestRecovery: ['request', 'Recovery', 'recovery'],
    endSession: ['end', 'Session', 'logout'],
    manageAccount: ['manage', 'Account', 'security'],
    manageFactorRecovery: ['manage', 'FactorRecovery', 'factorrecovery'],
}
const fail = (kind, text) => {
    const e = new Error(text)
    e.moquiErrorKind = kind
    throw e
}
/* The remote transport, REST or gRPC (Transport.js). */
const transport = () =>
    ec.resource.script('component://mr-pass/service/pass/Transport.js')
function remoteAccount(action, input, siteId) {
    return transport().ssoAccount(action, input, siteId)
}
/* A browser holds the redirects of a form's post to the page's form-action too, which is 'self' on every page here
   (Shared/Headers.js), so a post cannot be answered with a redirect to a provider or to the authority. A post the browser says
   comes from this site is answered with a page that goes on by itself (goOnPage): to Login's `provider`, for which the session
   keeps what was chosen, once and for a minute, or to the authority. Any other post starts as it always did, which asks first
   (askFirst), so another site's stays another site's. */
const ownPost = () =>
    ec.web.request?.getHeader('sec-fetch-site') === 'same-origin'
const startMillis = 60000
/* `name` is the sign-in provider's; `words`, of another page to go on to, take the place of both texts. */
function goOnPage(url, name, words) {
    const encode = (value) => WebUtilities.encodeHtml(String(value ?? ''))
    const title = encode(
        words || ec.l10n.localize('Sign in with your provider'),
    )
    const onward = encode(
        words || ec.l10n.localize('Continue with') + ' ' + name,
    )
    ec.web.response.setContentType('text/html;charset=UTF-8')
    ec.web.response.write(
        `<!DOCTYPE html><html lang="${encode(ec.user.locale).replace('_', '-')}"><head><meta charset="utf-8">` +
            '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">' +
            `<meta http-equiv="refresh" content="0;url=${encode(url)}"><title>${title}</title>` +
            '<style>body{font:1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem}</style></head>' +
            `<body><h1>${title}</h1><p><a href="${encode(url)}">${onward}</a></p></body></html>`,
    )
}
/* The answer of a form's post that goes on to a payment provider's page: one of another site by goOnPage, a path here by a redirect. */
function goOnToPayment(url) {
    if (String(url).startsWith('/')) return ec.web.response.sendRedirect(url)
    goOnPage(
        url,
        null,
        ec.l10n.localize("Go on to the payment provider's page"),
    )
}
function startProvider({ authFlowId, returnTo }) {
    // an account already signed in that starts a provider sign-in is signing in again (Smithy's "Sign in again" before
    // a git credential, SEC-PFS-63): asked as a re-authentication, an OpenID provider signs the user in afresh
    // (prompt=login) and an OAuth provider's sign-in counts as recent (check#RecentAuth)
    ec.service
        .sync()
        .throwOnError(true)
        .name('org.moqui.sso.AuthServices.login#User')
        .parameters({
            authFlowId,
            returnTo,
            askFirst: true,
            ...(ec.user.userId ? { reauth: true } : {}),
        })
        .call()
}
/* Login's `provider`: the start the user's own post left in the session; false with none, or an old one. */
function continueSso() {
    const attrs = ec.web.sessionAttributes
    const start = JSON.parse(attrs.passProviderStart || 'null')
    attrs.remove('passProviderStart')
    if (!start || !(Date.now() - start.at < startMillis)) return false
    startProvider(start)
    return true
}
function startSso(parameters, siteId) {
    if (transport().isLocal(siteId)) {
        if (
            !String(ec.factory.getConfValue('pass-authority@sso-flows') || '')
                .split(',')
                .includes(parameters.authFlowId)
        )
            fail('Unauthorized', 'Sign-in provider is unavailable')
        const info = ec.service
            .sync()
            .throwOnError(true)
            .name('pass.Facade.call#Operation')
            .parameters({ operation: 'getSiteInfo', input: { siteId } })
            .call().result
        // the framework's callback signs in and goes there itself: where the visitor came from, else where any sign-in lands,
        // and nothing is left in the session for a later one
        const returnTo =
            safeReturnPath(parameters.returnTo) ||
            safeReturnPath(ec.web.sessionAttributes.passReturnTo) ||
            landing(info)
        ec.web.sessionAttributes.remove('passReturnTo')
        const start = { authFlowId: parameters.authFlowId, returnTo }
        if (ownPost()) {
            ec.web.sessionAttributes.passProviderStart = JSON.stringify({
                ...start,
                at: Date.now(),
            })
            return { externalRedirect: true, goesOn: true }
        }
        startProvider(start)
        return { externalRedirect: true }
    }
    const state = ec.user.randomString(32),
        verifier = ec.user.randomString(64)
    const result = remoteAccount(
        'sso-prepare',
        { authFlowId: parameters.authFlowId, state, verifier },
        siteId,
    )
    ec.web.sessionAttributes.passSsoState = state
    ec.web.sessionAttributes.passSsoVerifier = verifier
    ec.web.sessionAttributes.passSsoHandoffId = result.handoffId
    // the browser's front channel goes to the authority's web address, on either transport
    return {
        redirectUrl:
            transport().webBase() +
            '/rest/s1/pass/v1/sites/' +
            encodeURIComponent(siteId) +
            '/account/sso?handoffId=' +
            encodeURIComponent(result.handoffId),
    }
}
function finishSso(parameters, siteId) {
    const attrs = ec.web.sessionAttributes
    if (
        !attrs.passSsoState ||
        parameters.state !== attrs.passSsoState ||
        parameters.handoffId !== attrs.passSsoHandoffId
    )
        fail('Unauthorized', 'Sign-in state changed; start again')
    const result = remoteAccount(
        'sso-exchange',
        {
            handoffId: parameters.handoffId,
            code: parameters.code,
            verifier: attrs.passSsoVerifier,
        },
        siteId,
    )
    ec.web.rotateSession()
    keepDelegation(result)
    for (const key of ['passSsoState', 'passSsoVerifier', 'passSsoHandoffId'])
        attrs.remove(key)
    // Shop P4: the session's cart attached to the account
    shopCart().signedIn(
        siteId,
        shopCart().tokenOf(siteId),
        ec.context.get('siteInfo'),
    )
    return { authenticated: true }
}
/* A local path only: one leading slash, no backslash, whitespace or control character
   (browsers drop tabs, so "/\t/host" would otherwise be read as "//host"). */
function safeReturnPath(value) {
    const path = String(value || '')
    return /^\/(?![\/\\])[^\s\\\u0000-\u001f\u007f]*$/.test(path) ? path : null
}
/* What a visitor chose on a page and its address keeps: a search, a filter, the topic answered or the category written in,
   the help article, case, return or order that is open, the event to register for. Never a token: a link that is itself the grant stays out of the
   sign-in's address. */
const pageChoices = [
    'query',
    'q',
    'contactListId',
    'rootCommEventId',
    'view',
    'tag',
    'solved',
    'period',
    'wikiPageId',
    'requestId',
    'returnId',
    'orderId',
    'offer',
]
/* The page a sign-in comes back to: its path with those choices of the request's query, as they were sent. */
function pageReturn(path, query = ec.web.request?.getQueryString?.()) {
    const kept = String(query || '')
        .split('&')
        .filter((pair) => pageChoices.includes(pair.split('=')[0]) && pair.split('=')[1])
    return (path || '') + (path && kept.length ? '?' + kept.join('&') : '')
}
function rememberReturn(parameters) {
    const destination = safeReturnPath(parameters.returnTo)
    if (destination) ec.web.sessionAttributes.passReturnTo = destination
}
/* The visitor's sign-in at the authority, in this server's own session: the delegation, whose they are, and since when,
   which this server's absolute session limit counts from (session-config absolute-hours; moqui-core user/session.rs
   SIGNED_IN) as the authority's ends the delegation. */
function keepDelegation({ credential, subject }) {
    const attrs = ec.web.sessionAttributes
    attrs.passDelegation = credential
    attrs.passSubject = JSON.stringify(subject)
    attrs.moquiSignedInAt = String(ec.user.timestampMillis(ec.user.nowTimestamp))
}
function clearRemoteSession() {
    for (const key of [
        'passDelegation',
        'passSubject',
        'moquiSignedInAt',
        'passAuthorityCookie',
        'passAuthoritySession',
    ])
        ec.web.sessionAttributes.remove(key)
}
/* Shop P4: the session's Shop cart at sign-in and sign-out (Shop/ShopCart.js; never fails either). */
const shopCart = () =>
    ec.resource.script('component://mr-pass/screen/Shop/ShopCart.js')
const signedIn = () =>
    !!ec.user.userId || !!ec.web.sessionAttributes.passDelegation
function call(op, parameters, siteId) {
    if (op === 'endSession')
        shopCart().signingOut(siteId, ec.context.get('siteInfo'))
    if (['startSession', 'completeSession'].includes(op)) {
        const token = siteId ? shopCart().tokenOf(siteId) : null
        const result = callAuthority(op, parameters, siteId)
        rememberReturn(parameters)
        // what the second factor's page offers to send a code to (waitingFactors below), until the sign-in is done
        if (result?.secondFactorRequired)
            ec.web.sessionAttributes.passSendableFactors = JSON.stringify(
                result.sendableFactors || [],
            )
        else ec.web.sessionAttributes.remove('passSendableFactors')
        if (result?.authenticated && signedIn())
            shopCart().signedIn(siteId, token, ec.context.get('siteInfo'))
        return result
    }
    if (op === 'startSso') {
        const result = startSso(parameters, siteId)
        // another server's sign-in comes back by Account/Sso, which reads it
        if (!result.externalRedirect) rememberReturn(parameters)
        return result
    }
    if (op === 'endSession' && !transport().isLocal(siteId)) {
        // Sign-out always ends the local session; revoking the remote credential is best effort.
        try {
            return callAuthority(op, parameters, siteId)
        } catch (error) {
            ec.logger.warn(
                'Remote sign-out revocation failed: ' + error.message,
            )
            return {}
        } finally {
            clearRemoteSession()
            // the browser starts over, as a local sign-out does: nothing the session held stays for the next person
            ec.web.renewSession()
        }
    }
    const result = callAuthority(op, parameters, siteId)
    rememberReturn(parameters)
    return result
}
function callAuthority(op, parameters, siteId) {
    const spec = verbs[op]
    if (!spec) fail('NotFound', 'Account action not found')
    const allowed = {
        startSession: ['username', 'password'],
        completeSession: ['code'],
        sendSessionCode: ['factorId'],
        beginRegistration: ['emailAddress', 'invitationToken'],
        verifyRegistration: ['token', 'newPassword'],
        requestRecovery: ['emailAddress'],
        endSession: [],
        manageAccount: [
            'action',
            'oldPassword',
            'newPassword',
            'newPasswordVerify',
            'code',
            'endCredentials',
            'visitId',
        ],
        manageFactorRecovery: ['action', 'token', 'code'],
    }[op]
    const input = Object.fromEntries(
        allowed
            .filter((k) => parameters[k] != null)
            .map((k) => [k, parameters[k]]),
    )
    let result
    if (transport().isLocal(siteId)) {
        if (op === 'beginRegistration') {
            const s = ec.service
                .sync()
                .throwOnError(true)
                .name('pass.Facade.call#Operation')
                .parameters({ operation: 'getSiteInfo', input: { siteId } })
                .call().result.site
            // Same rule as the authority's registration route: an unpublished site takes no registrations.
            if (s.state !== 'published')
                fail('Unauthorized', ec.l10n.localize('Registration is closed'))
            if (s.registrationMode !== 'open') {
                if (
                    s.registrationMode !== 'invitation' ||
                    !input.invitationToken
                )
                    fail('Unauthorized', ec.l10n.localize('Registration is closed'))
                ec.service
                    .sync()
                    .throwOnError(true)
                    .name('pass.Facade.call#Operation')
                    .parameters({
                        operation: 'inspectInvitation',
                        input: {
                            siteId,
                            token: input.invitationToken,
                            emailAddress: input.emailAddress,
                        },
                    })
                    .call()
            }
        }
        result = ec.service
            .sync()
            .throwOnError(true)
            .name('org.moqui.public.AccountServices.' + spec[0] + '#' + spec[1])
            .parameters({
                input:
                    op === 'manageFactorRecovery'
                        ? ec.resource
                              .script('component://mr-mantle/script/PassAuthority.js')
                              .factorRecoveryInput(input, siteId)
                        : input,
            })
            .call().result
    } else {
        // the authority's session (a second factor in progress) rides along: REST's cookie, or gRPC's handle
        result = transport().account(spec[2], input, siteId)
        if (result.credential) {
            ec.web.rotateSession()
            keepDelegation(result)
            delete result.credential
        }
    }
    if (op === 'endSession') clearRemoteSession()
    return result
}
/* The addresses and phones the sign-in under way can have a code sent to, as the authority answered them to the right
   password: [{factorId, factorTypeEnumId, address}], the address masked. */
function waitingFactors() {
    return JSON.parse(ec.web.sessionAttributes.passSendableFactors || '[]')
}
/* The same for a signed-in visitor, whose account a form (the password change, Git access) asks for a code: none for an
   account with no second factor. The page goes without the button when the authority does not answer. */
function accountFactors(siteId) {
    if (!signedIn()) return []
    try {
        return Array.from(
            callAuthority('manageAccount', { action: 'factors' }, siteId)
                .sendableFactors || [],
        )
    } catch (error) {
        ec.message.clearErrors()
        ec.logger.warn(
            'The factors of an account were not read: ' + error.message,
        )
        return []
    }
}
/* The save of SendCode.html.fancy's form (sendSessionCode) on a page's screen: the code asked for, then back to `back` with
   what to say. Its own transaction, so a refusal rolls back only this. */
function sendCode(siteId, parameters, back) {
    let told = 'sent'
    try {
        ec.transaction.runRequireNew(null, 'Send a code', () =>
            callAuthority('sendSessionCode', parameters, siteId),
        )
    } catch (error) {
        if (error.moquiErrorKind !== 'Tarpit') throw error
        ec.message.clearErrors()
        told = 'limited'
    }
    ec.web.response.sendRedirect(back + '?' + told + '=true')
}
/* A lost second factor (Account/FactorRecovery.xml): one step of its recovery at the authority, by the form's action. Its
   answer, in a transaction of its own, or {limited} when asked too often. */
const RECOVERY_STEPS = ['request', 'start', 'cancel', 'use', 'confirm']
function recoverFactor(parameters, siteId) {
    const action = String(parameters.formAction || '')
    if (!RECOVERY_STEPS.includes(action))
        fail('Unprocessable', ec.l10n.localize('Unknown form action'))
    try {
        const result = ec.transaction.runRequireNew(null, 'Recover a second factor', () =>
            callAuthority(
                'manageFactorRecovery',
                { action, token: parameters.token, code: parameters.code },
                siteId,
            ),
        )
        if (result?.authenticated) ec.web.sessionAttributes.remove('passSendableFactors')
        return result || {}
    } catch (error) {
        if (error.moquiErrorKind !== 'Tarpit') throw error
        ec.message.clearErrors()
        return { limited: true }
    }
}
/* What the page shows of a new authenticator while this session sets one up: {open, username, qrSecret, qrUri}. */
function factorEnrolment(siteId) {
    if (signedIn()) return { open: false }
    return callAuthority('manageFactorRecovery', { action: 'enrolment' }, siteId) || { open: false }
}
/* Where a sign-in lands with no return path (Shop P5, F71): the site's root app (Forum or Shop at '/'), else its Forum
   mount, else the site's root. */
function landing(siteInfo) {
    const mounts = siteInfo?.mounts || []
    if (mounts.some((m) => m.pathPrefix === '/')) return '/'
    const forum = mounts.find((m) => m.app === 'forum')
    return forum ? forum.pathPrefix : '/'
}
;({
    call,
    finishSso,
    continueSso,
    goOnPage,
    goOnToPayment,
    ownPost,
    safeReturnPath,
    pageReturn,
    landing,
    waitingFactors,
    accountFactors,
    sendCode,
    recoverFactor,
    factorEnrolment,
})
