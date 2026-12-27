// OWASP ASVS 5.0.0 V7 Session Management: PASS's proofs, each feature filed under the requirement its name starts with
// (docs/ASVS-Matrix.md, V7). They sign in and out through the site's Account app, as its visitors do, and 7.4.3 also at
// the authority's account route, as a registered frontend does. A sign-out ends every session of the account (the
// framework's logoutUser, and on a remote frontend the revoked delegation) and a password change ends them too, so this
// file runs last in the suite.

// Where the site mounts the Account app: /account on the fixtures' PASS_HTTP site; a deployment that mounts it elsewhere
// passes --param accountPath=/path.
const ACCOUNT = (params.accountPath ?? "/account").replace(/\/+$/, "")

// The account a proof signs in with: the run's (--param user=NAME, its password in MOQUI_TEST_PASSWORD), else in the
// fixtures profile ClientFixtures' member pass.http.reader.
const account = () => {
    if (params.user) return { username: params.user, password: params.password ?? "" }
    needsFixtures("an account to sign in with (or --param user=NAME and MOQUI_TEST_PASSWORD)")
    return { username: "pass.http.reader", password: "Lantern-quartz-41!" }
}
// A session signed in through the site's sign-in form, which answers a redirect away from it.
const signIn = (username, password) => {
    const s = session()
    const page = s.get(`${ACCOUNT}/Login`)
    assert(page.status == 200, `GET ${ACCOUNT}/Login answered ${page.status}`)
    const res = s.post(`${ACCOUNT}/Login/save`, { form: { formAction: "startSession", username, password } })
    assert(res.status == 302 && !(res.location ?? "").includes("/Login"),
        `the sign-in of ${username} did not succeed: HTTP ${res.status} ${res.text.slice(0, 200)}`)
    return s
}
// Settings as a signed-in visitor sees it: with its Change password form, which a visitor not signed in is not offered.
const signedIn = (res) => res.status == 200 && res.text.includes('id="PassSettingsManageAccount"')

// Settings' Sign out form (formAction endSession), then the signed-out session's cookies sent again from elsewhere.
// Does not prove: that a session ends when it idles (V7.3), nor what the authority does with a remote frontend's
// revoked delegation, which the frontend drops at sign-out and so never sends again.
feature("v5.0.0-7.4.1: a session signed out on Settings does not sign in again", {
    when() {
        const { username, password } = account()
        const s = signIn(username, password)
        const cookie = s.cookies().map((c) => `${c.name}=${c.value}`).join("; ")
        const replay = () => session({ headers: { Cookie: cookie } }).get(`${ACCOUNT}/Settings`)
        const before = replay()
        const out = s.post(`${ACCOUNT}/Settings/save`, { form: { formAction: "endSession" } })
        const replayed = replay()
        return { before, out, replayed, after: s.get(`${ACCOUNT}/Settings`) }
    },
    then({ before, out, replayed, after }) {
        // the control: before the sign-out the same cookies, sent the same way, were signed in
        signedIn(before)
        out.status == 302
        replayed.status == 200
        !signedIn(replayed)
        replayed.text.includes("Sign in to continue")
        !signedIn(after)
    },
})

// Level 2 (P5). ClientFixtures' pass.session.proof: its password is set again on every run, and the 7.4.3 proof changes it.
const SESSION_USER = "pass.session.proof"
const SESSION_PASSWORD = "Ember-ridge-55!"
// In the fixtures profile a session names an address of its own in 127.0.0.0/8 (X-Moqui-Test-Peer, which only the
// project's test server reads), so PASS's sign-in limit per client counts these proofs apart from the rest of the run.
const peerHeaders = () =>
    profile == "fixtures"
        ? { "X-Moqui-Test-Peer": `127.10.${1 + Math.floor(Math.random() * 254)}.${1 + Math.floor(Math.random() * 254)}` }
        : {}
const signInAs = (username, password) => {
    const s = session({ headers: peerHeaders() })
    s.get(`${ACCOUNT}/Login`)
    const res = s.post(`${ACCOUNT}/Login/save`, { form: { formAction: "startSession", username, password } })
    assert(res.status == 302 && !(res.location ?? "").includes("/Login"),
        `the sign-in of ${username} did not succeed: HTTP ${res.status} ${res.text.slice(0, 200)}`)
    return s
}
// Settings as a signed-in visitor sees it: with its Change password form.
const settingsSignedIn = (s) => signedIn(s.get(`${ACCOUNT}/Settings`))
const changePassword = (s, oldPassword, newPassword) => s.post(`${ACCOUNT}/Settings/save`, {
    form: { formAction: "manageAccount", action: "password", oldPassword, newPassword, newPasswordVerify: newPassword },
    accept: "json",
})
// The site's id and the authority's REST API, for the delegation a registered PASS frontend holds: the fixtures' client
// test (test/MoquiConf.xml), or a deployment's --param clientId=ID with its secret in MOQUI_TEST_CLIENT_SECRET.
const SITE = params.site ?? (profile == "fixtures" ? "PASS_HTTP" : null)
const CLIENT = params.clientId
    ? { id: params.clientId, secret: params.clientSecret ?? "" }
    : profile == "fixtures"
      ? { id: "test", secret: "test-deployment-secret" }
      : null
const authority = () => `${(params.authorityUrl ?? "").replace(/\/+$/, "")}/rest/s1/pass/v1/sites/${encodeURIComponent(SITE)}`
// The account signed in at the authority as a registered frontend does it: a request with its delegation, by its status, and
// web, the session that sign-in made on the authority, whose cookie the frontend keeps.
const delegation = (username, password) => {
    const api = authority()
    const frontend = { "x-pass-client": CLIENT.id, "x-pass-client-secret": CLIENT.secret, "x-pass-client-ip": "198.51.100.74" }
    const web = session({ headers: Object.assign(peerHeaders(), frontend) })
    const issued = web.post(`${api}/account/session`, { json: { username, password }, accept: "json" })
    assert(issued.status == 200 && issued.json().credential, `no delegation was issued: HTTP ${issued.status} ${issued.text.slice(0, 200)}`)
    const request = () => session({ headers: Object.assign(peerHeaders(), frontend, { Authorization: `Bearer ${issued.json().credential}` }) })
        .get(`${api}/me/drafts`, { accept: "json" })
    // a write with the credential, as a remote store sends it: its status, and the cookies its answer sets
    const write = (path, json) => {
        const s = session({ headers: Object.assign(peerHeaders(), frontend, { Authorization: `Bearer ${issued.json().credential}` }) })
        const { status } = s.post(`${api}/${path}`, { json, accept: "json" })
        return { status, cookie: s.cookies().map((c) => `${c.name}=${c.value}`).join("; ") }
    }
    return Object.assign(request, { web, write })
}

// PASS changes no recovery or factor data but the password (Settings' Change password, manage#Account), and that only
// with the current password: a wrong one is refused and the password stays. The control: the right current password is
// taken, shown by the next rule's refusal (a new password too short), which changes nothing either. In a deployment the run's
// account takes one wrong current password, which counts as one failed sign-in (its next sign-in clears it).
// Does not prove: Smithy's git keys and access tokens, which need a sign-in in the last minutes (SmithyGit.js
// reauthenticate), a time this run does not wait out.
feature("v5.0.0-7.5.1: a password change on Settings needs the current password", {
    when() {
        const fixtures = profile == "fixtures"
        if (!fixtures && !params.user) skip("needs an account: --param user=NAME and MOQUI_TEST_PASSWORD")
        const username = fixtures ? SESSION_USER : params.user
        const password = fixtures ? SESSION_PASSWORD : params.password ?? ""
        const s = signInAs(username, password)
        const wrong = changePassword(s, `${password}x`, "Harbour-ridge-77!")
        const short = changePassword(s, password, "a1!")
        return { wrong, short }
    },
    then({ wrong, short }) {
        wrong.status == 200
        wrong.json().updateSuccessful === false
        String(wrong.json().messages).includes("Password could not be updated with the information provided")
        // the control: the current password passes, and the new password's rule refuses the change
        short.status == 422
        short.text.includes("Password shorter than")
    },
})

// A sign-in at a provider that another site makes the browser start goes to no provider, where the visitor may be signed in
// and be sent back with no question: the page that asks first answers, or the start is refused. Both modes: the site's own
// sign-in form (a local site, startSso) and the authority's front channel, which a remote site's page sends the browser to.
// The controls: from the site's own page and typed in, the same starts go to the provider. In a deployment it needs a
// provider of its own.
// Does not prove: what the provider asks, nor a browser that says nothing of the site it comes from (over https it does).
feature("v5.0.0-7.6.2: a sign-in at a provider that another site starts goes to no provider", {
    given() { needsFixtures("the provider PASS_TEST_SSO") },
    when() {
        const PROVIDER = "https://idp.example.test/authorize"
        const outcome = (res) => (res.location ?? "").startsWith(PROVIDER) ? "provider"
            : res.status == 200 && res.text.includes('action="/sso/login"') ? "asks" : res.status >= 400 ? "refused" : `HTTP ${res.status}`
        const local = (site) => {
            const s = session({ headers: peerHeaders() })
            if (site == "same-origin") s.get(`${ACCOUNT}/Login`)
            const posted = s.post(`${ACCOUNT}/Login/save`,
                { form: { formAction: "startSso", authFlowId: "PASS_TEST_SSO" }, headers: { "Sec-Fetch-Site": site } })
            // the site's own form gets a page that goes on by itself, as a browser does here: to a step of this session, once
            const onward = /http-equiv="refresh" content="0;url=(\/[^"]+)"/.exec(posted.text)?.[1]
            if (!onward) return outcome(posted)
            const step = () => outcome(s.get(onward, { headers: { "Sec-Fetch-Site": "same-origin" } }))
            return [step(), step()].join(", then ")
        }
        const remote = (site) => {
            const prepared = session({ headers: Object.assign(peerHeaders(), { "x-pass-client": CLIENT.id, "x-pass-client-secret": CLIENT.secret }) })
                .post(`${authority()}/account/sso-prepare`, { accept: "json",
                    json: { authFlowId: "PASS_TEST_SSO", state: "s".repeat(32), verifier: "v".repeat(64) } })
            assert(prepared.status == 200, `sso-prepare answered ${prepared.status} ${prepared.text.slice(0, 200)}`)
            return outcome(session({ headers: peerHeaders() })
                .get(`${authority()}/account/sso?handoffId=${prepared.json().handoffId}`, { headers: { "Sec-Fetch-Site": site } }))
        }
        return {
            // the step alone, with nothing the visitor chose before it
            bareStep: outcome(session({ headers: peerHeaders() }).get(`${ACCOUNT}/Login/provider`, { headers: { "Sec-Fetch-Site": "same-origin" } })),
            localOwn: local("same-origin"), localOther: ["cross-site", "same-site"].map(local),
            remoteOwn: remote("none"), remoteOther: ["cross-site", "same-site"].map(remote),
        }
    },
    then({ bareStep, localOwn, localOther, remoteOwn, remoteOther }) {
        localOwn == "provider, then HTTP 302" && bareStep == "HTTP 302"
        remoteOwn == "provider"
        localOther.every((what) => ["asks", "refused"].includes(what))
        remoteOther.every((what) => what == "asks")
    },
})

// Sign out on every page of a signed-in visitor, whichever app's: the shell's header has it (screen/Shared/Header.html.fancy),
// and a themed store's account pages have it on the page (Shop/ShopAccount.js page; mr-pass ShopAccount). It posts the form the
// 7.4.1 proof posts.
// Does not prove: a page a shared cache may keep, which shows no signed-in state (a store's catalog), nor a theme's own header.
feature("v5.0.0-7.4.4: a signed-in visitor's pages have Sign out in the header, in each app", {
    given() { needsFixtures(`the user ${SESSION_USER} and the apps of the PASS_HTTP site`) },
    when() {
        const s = signInAs(SESSION_USER, SESSION_PASSWORD)
        const offers = (from, path) => {
            const res = from.get(path)
            return res.status == 200 && res.text.split("</header>")[0].includes(`action="${ACCOUNT}/Settings/save"`)
                && res.text.split("</header>")[0].includes('name="formAction" value="endSession"')
        }
        const pages = ["/forum", `${ACCOUNT}/Home`, "/billing/Invoices", "/shop/Account", "/members"]
        return { missing: pages.filter((path) => !offers(s, path)), visitor: offers(session(), "/forum") }
    },
    then({ missing, visitor }) {
        missing.length == 0
        // the control: a visitor not signed in is not offered it
        !visitor
    },
})

// Where the account is signed in (Account/Sessions): the page lists its other sessions, each once; one ended there is refused
// at its next request, and "Sign out everywhere else" leaves the caller's own only. A sign-in at a registered frontend is both
// a credential and a web session here, whose cookie the frontend holds: both end, and neither is listed again. A call with
// that credential is no sign-in: a write that makes a cart, whose order names the request's visit, is not listed, and the cookie
// its answer sets opens nothing.
// Does not prove: the recent sign-in it asks first (mr-mantle PassAuthority, the same requirement's feature).
feature("v5.0.0-7.5.2: a customer sees where the account is signed in and signs one session out, then all the others", {
    given() { needsFixtures(`the user ${SESSION_USER}`) },
    when() {
        const s = signInAs(SESSION_USER, SESSION_PASSWORD)
        const other = signInAs(SESSION_USER, SESSION_PASSWORD)
        const kept = delegation(SESSION_USER, SESSION_PASSWORD)
        const ended = delegation(SESSION_USER, SESSION_PASSWORD)
        const list = () => Array.from(s.get(`${ACCOUNT}/Sessions`).text.matchAll(/name="sessionKey" value="([^"]+)"/g)).map((m) => m[1])
        const state = (from) => ({ credential: from().status, web: settingsSignedIn(from.web) })
        // a web session is listed once the server has written it, in the background
        const rows = waitUntil(() => { const found = list(); return found.length >= 3 ? found : null }, { timeout: 10 })
        const before = { kept: state(kept), ended: state(ended), other: settingsSignedIn(other) }
        const write = kept.write("shop/cart/items", { productId: "PASS_WALK_GUIDE", quantity: "1" })
        const written = { status: write.status, rows: list(), opens: settingsSignedIn(session({ headers: { Cookie: write.cookie } })) }
        // the latest sign-in at a frontend is the first of them
        const out = s.post(`${ACCOUNT}/Sessions/end`, { form: { sessionKey: rows.find((key) => key.startsWith("delegation:")) } })
        const page = s.get(`${ACCOUNT}/Sessions`)
        const one = { rows: list(), kept: state(kept), ended: state(ended) }
        s.post(`${ACCOUNT}/Sessions/end`, { form: { allOthers: "true" } })
        const all = { rows: list(), kept: state(kept), other: settingsSignedIn(other), own: settingsSignedIn(s) }
        return { rows, before, written, out, page, one, all }
    },
    then({ rows, before, written, out, page, one, all }) {
        page.text.includes("This session")
        before.kept.credential == 200 && before.kept.web
        before.ended.credential == 200 && before.ended.web
        before.other
        written.status == 200
        written.rows.length == rows.length
        !written.opens
        out.status == 302
        page.text.includes("Signed out there.")
        one.ended.credential == 401
        // its cookie opens nothing either, and it does not come back as another row
        !one.ended.web
        one.rows.length == rows.length - 1
        // the control: the session not named goes on
        one.kept.credential == 200 && one.kept.web
        all.rows.length == 0
        all.kept.credential == 401 && !all.kept.web
        !all.other
        // the control: the caller's own goes on
        all.own
    },
})

// A new password on Settings ends the account's other sessions on the site (the framework's password change) and every
// delegation the authority issued to a remote PASS frontend for it (framework service/org/moqui/public/Account.js
// authenticateDelegation: the account's password stamp no longer matches). The delegation here is the one a registered
// frontend gets when it signs the account in at the authority's account route. PASS ends them all: no choice is offered.
// Does not prove: a remote frontend's own session, which drops its delegation when the authority refuses it.
feature("v5.0.0-7.4.3: a new password ends the account's other sessions and its delegations", {
    given() { needsFixtures(`the user ${SESSION_USER}, whose password this proof changes`) },
    when() {
        const changer = signInAs(SESSION_USER, SESSION_PASSWORD)
        const other = signInAs(SESSION_USER, SESSION_PASSWORD)
        const delegated = delegation(SESSION_USER, SESSION_PASSWORD)
        const before = { other: settingsSignedIn(other), delegation: delegated() }
        const changed = changePassword(changer, SESSION_PASSWORD, `Harbour${Date.now() % 1000000}!a`)
        return { before, changed, after: { other: settingsSignedIn(other), delegation: delegated() } }
    },
    then({ before, changed, after }) {
        // the control: before the change the other session and the delegation were signed in
        before.other
        before.delegation.status == 200
        changed.json().updateSuccessful == true
        !after.other
        after.delegation.status == 401
    },
})
