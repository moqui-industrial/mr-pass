// OWASP ASVS 5.0.0 V6 Authentication: PASS's proofs, each feature filed under the requirement its name starts with
// (docs/ASVS-Matrix.md, V6). They go through the site's Account app, as its visitors do (Login, Settings and Register),
// and the authority's sign-in route on the same host (/rest/s1/pass/v1/sites/{site}/account/session). The password and
// registration proofs need accounts of test/ClientFixtures.spec.js that they change, so they skip in the deployment
// profile; the sign-in limits are the project's run for the limit PASS keeps itself, and opt-in for a deployment's.

// Where the site mounts the Account app: /account on the fixtures' PASS_HTTP site; a deployment that mounts it elsewhere
// passes --param accountPath=/path.
const ACCOUNT = (params.accountPath ?? "/account").replace(/\/+$/, "")
// The site's id, for the authority's routes: the fixtures' PASS_HTTP, or a deployment's --param site=ID.
const SITE = params.site ?? (profile == "fixtures" ? "PASS_HTTP" : null)
// A try of the site's sign-in form in a session of its own: a redirect away from it when it signs in.
const trySignIn = (username, password, json = false) => {
    const s = session()
    const page = s.get(`${ACCOUNT}/Login`)
    assert(page.status == 200, `GET ${ACCOUNT}/Login answered ${page.status}`)
    const res = s.post(`${ACCOUNT}/Login/save`, { form: { formAction: "startSession", username, password }, ...(json ? { accept: "json" } : {}) })
    return { res, session: s }
}
const signedIn = ({ res }) => res.status == 302 && !(res.location ?? "").includes("/Login")

// A browser returns to Login with a failure message. The same attempt asking for JSON gets 401.
const refusedSignIn = (username, password) => {
    const browser = trySignIn(username, password)
    const json = trySignIn(username, password, true)
    return { redirect: browser.res.status, location: browser.res.location, status: json.res.status,
        signedIn: settingsSignedIn(browser.session) || settingsSignedIn(json.session) }
}

// ClientFixtures' pass.pw.proof: its password is set again on every run.
const PW_USER = "pass.pw.proof"
const PW = "Dahlia-ridge-54!"
// ClientFixtures' registration waiting for its address check, with the two codes it wrote, as the mailbox holds them.
const REG_ADDRESS = "pass.reg.proof@example.test"
const REG_CODE = "PassRegProofLiveCode".padEnd(64, "0")
const REG_EXPIRED_CODE = "PassRegProofExpiredCode".padEnd(64, "0")
// The address check of the Register page, as the verification mail's link opens it.
const verify = (token, newPassword) => {
    const s = session()
    s.get(`${ACCOUNT}/Register`, { params: { token } })
    return s.post(`${ACCOUNT}/Register/save`, {
        form: Object.assign({ formAction: "verifyRegistration", token }, newPassword ? { newPassword } : {}),
        accept: "json",
    })
}

// Settings' Change password form (formAction manageAccount, action password), signed in through the site's form.
// Does not prove: the change on a remote frontend, which sends the same form to the authority's account route, nor a
// deployment's own accounts, whose passwords a proof does not change.
feature("v5.0.0-6.2.2: a PASS account changes its password on Settings; only the new one signs in", {
    given() { needsFixtures(`the user ${PW_USER}`) },
    when() {
        const fresh = `Harbour${Date.now() % 1000000}!a`
        const first = trySignIn(PW_USER, PW)
        assert(signedIn(first), `${PW_USER} did not sign in: HTTP ${first.res.status}; run ClientFixtures on the server's database`)
        const s = first.session
        const page = s.get(`${ACCOUNT}/Settings`)
        const res = s.post(`${ACCOUNT}/Settings/save`, {
            form: { formAction: "manageAccount", action: "password", oldPassword: PW, newPassword: fresh, newPasswordVerify: fresh },
            accept: "json",
        })
        return { page, res, withNew: trySignIn(PW_USER, fresh), withOld: refusedSignIn(PW_USER, PW) }
    },
    then({ page, res, withNew, withOld }) {
        // the control: the signed-in account is offered the form
        page.text.includes('id="PassSettingsManageAccount"')
        res.status == 200
        res.json().updateSuccessful == true
        signedIn(withNew)
        withOld.redirect == 302
        withOld.location.endsWith(ACCOUNT + "/Login?failed=true")
        withOld.status == 401
        !withOld.signedIn
    },
})

// The authority's sign-in route in a session of its own, which first reads the site for its session token (a browser's
// sign-in carries one); headers go on each request, as an X-Moqui-Test-Peer that the project's test server takes as the
// client's address.
const authoritySession = (headers) => {
    const s = session({ headers })
    s.get(`/rest/s1/pass/v1/sites/${encodeURIComponent(SITE)}/site`, { accept: "json" })
    return s
}
const authoritySignIn = (s, username) => s.post(`/rest/s1/pass/v1/sites/${encodeURIComponent(SITE)}/account/session`, {
    json: { username, password: "NotAPassword1!" },
    accept: "json",
})
// An address in 127.0.0.0/8 of this run alone: the project's test server counts PASS's sign-in limits by it.
const testPeer = () => `127.3.${1 + Math.floor(Math.random() * 254)}.${1 + Math.floor(Math.random() * 254)}`

// PASS's own limit (framework service/org/moqui/public/Account.js throttle('session'), which every PASS sign-in goes
// through, the site's form and the authority's route): ten tries of one account name in ten minutes, from any client, and
// twenty tries from one client; it exempts no address. The name here is one no account has, tried ten times from one
// client and the eleventh time from another.
// Does not prove: the twenty tries a client, nor the framework's lock of an account after its failed passwords (the
// framework's proofs); in a deployment every request of a run comes from one address, which its per-client limit (the
// next proof) may answer first, so this one is the project's run.
feature("v5.0.0-6.3.1: PASS's sign-in refuses an account name after ten tries, from any client", {
    given() {
        if (profile != "fixtures") skip("a deployment takes every request of this run from one address, so its per-client limit could answer first: the project's run (--serve) proves the name limit")
    },
    when() {
        const name = `proof.unknown.${Date.now()}`
        const one = authoritySession({ "X-Moqui-Test-Peer": testPeer() })
        const first = []
        for (let i = 0; i < 10; i++) first.push(authoritySignIn(one, name).status)
        const fromAnother = authoritySignIn(authoritySession({ "X-Moqui-Test-Peer": testPeer() }), name)
        return { first, fromAnother, otherName: authoritySignIn(one, `${name}.other`) }
    },
    then({ first, fromAnother, otherName }) {
        // the control: each try is answered as a failed sign-in until the name has had ten
        first.length == 10 && first.every((status) => status == 401)
        fromAnother.status == 429
        fromAnother.json().code == "Tarpit"
        // and the first client is not limited for another name: the limit is the name's
        otherName.status == 401
    },
})

// The framework's per-client limit (webapp-list/webapp[webroot]/web-protection, rate-limit "login", ten a minute), whose
// paths name PASS's account/session and account/challenge routes; on only with web-protection@enabled or trusted-proxies,
// so Configuration. Loopback is exempt, so this is a deployment's proof, and opt-in: it gets this client's sign-ins limited
// for a minute, and its tries of unknown names count toward the auth-failure ban, so run it alone, once:
// --spec V6Authentication --feature v5.0.0-6.3.1 --param bruteForce=yes --param site=ID.
// Does not prove: the site's own sign-in form (Account/Login/save under the Account app's mount), which the rate limit's
// paths do not name and PASS's own limit covers (the proof above).
feature("v5.0.0-6.3.1: one client's sign-ins at PASS's route are limited after ten a minute", {
    given() {
        if (profile == "fixtures") skip("the project's test server takes its clients as loopback, which the per-client limits exempt: a deployment's proof")
        if (params.bruteForce != "yes") skip("opt-in, as it limits this client's sign-ins: --param bruteForce=yes, alone (--spec V6Authentication --feature v5.0.0-6.3.1)")
        if (!SITE) skip("the site's id is not known: pass --param site=ID to reach its authority's sign-in route")
    },
    when() {
        const s = authoritySession({})
        const statuses = []
        for (let i = 0; i < 11; i++) statuses.push(authoritySignIn(s, `proof.unknown.${Date.now()}.${i}`).status)
        return { statuses }
    },
    then({ statuses }) {
        // the control: the first tries are answered, as an unknown name
        statuses[0] == 401
        statuses.includes(429)
    },
})

// The Register page's address check (verify#Registration): an expired code is refused, a code with no password leaves
// the account as it is, the code with the owner's own password opens it, and the code is spent.
// Does not prove: that the code the system mails is random, 64 characters and good for an hour (begin#Registration
// makes it in-process: ClientFixtures writes two codes' digests instead, as a mailbox would hold them), nor recovery.
feature("v5.0.0-6.4.1: a registration code works once, not after expiry, and never as a password", {
    given() { needsFixtures(`the registration of ${REG_ADDRESS} waiting for its address check`) },
    when() {
        const chosen = `Harbour${Date.now() % 1000000}!a`
        const expired = verify(REG_EXPIRED_CODE, chosen)
        const noPassword = verify(REG_CODE, null)
        const first = verify(REG_CODE, chosen)
        const again = verify(REG_CODE, `${chosen}b`)
        return { expired, noPassword, first, again, withChosen: trySignIn(REG_ADDRESS, chosen), withCode: refusedSignIn(REG_ADDRESS, REG_CODE) }
    },
    then({ expired, noPassword, first, again, withChosen, withCode }) {
        expired.status == 404
        expired.text.includes("Verification link expired or not found")
        noPassword.status == 200
        noPassword.json().passwordRequired == true
        // the control: the live code with the owner's password opens the account, which signs in with that password
        first.status == 200
        first.json().verified == true
        signedIn(withChosen)
        again.status == 404
        withCode.redirect == 302
        withCode.location.endsWith(ACCOUNT + "/Login?failed=true")
        withCode.status == 401
        !withCode.signedIn
    },
})

// Level 2 (P5). ClientFixtures' pass.mfa.proof: a member of a group that requires a second factor
// (moqui.security.UserGroup.requireAuthcFactor), with no factor of its own, so its code goes to its email address.
const MFA_USER = "pass.mfa.proof"
const MFA_PASSWORD = "Cobalt-ridge-53!"
// Settings as a signed-in visitor sees it: with its Change password form.
const settingsSignedIn = (s) => s.get(`${ACCOUNT}/Settings`).text.includes('id="PassSettingsManageAccount"')

// Configuration in the matrix: an account in a group with requireAuthcFactor Y (on ALL_USERS for everyone) signs in only
// with a second factor, an emailed code when it has no factor of its own; the site's sign-in form sends it to the
// SecondFactor page after the right password, and a wrong code signs nobody in. In a deployment the run's account is
// checked when the deployment says it requires the factor of everyone (--param mfa=required), with no code tried.
// Does not prove: that the emailed code signs in (a client reads no mailbox), an app password or a login key, which ask
// no second factor (the framework's 6.3.3 row), nor SSO, whose provider's factors are its own.
feature("v5.0.0-6.3.3: an account required to use a second factor never signs in by password alone", {
    given() {
        if (profile != "fixtures" && params.mfa != "required")
            skip("a deployment that requires a second factor of every account says so: --param mfa=required, with --param user=NAME")
        if (profile != "fixtures" && !params.user) skip("needs the deployment's account: --param user=NAME and MOQUI_TEST_PASSWORD")
    },
    when() {
        const fixtures = profile == "fixtures"
        const first = trySignIn(fixtures ? MFA_USER : params.user, fixtures ? MFA_PASSWORD : params.password ?? "")
        const s = first.session
        const afterPassword = settingsSignedIn(s)
        if (!fixtures) return { first, afterPassword }
        // a wrong code counts as a failed sign-in, so only the fixtures' account (reset on every run) is given one
        const wrong = s.post(`${ACCOUNT}/SecondFactor/save`, { form: { formAction: "completeSession", code: "000000" } })
        // and an account outside the group signs in on the same form with its password alone
        return { first, afterPassword, wrong, afterWrong: settingsSignedIn(s), without: trySignIn("john.doe", "moqui") }
    },
    then({ first, afterPassword, wrong, afterWrong, without }) {
        // the control: the right password reaches the second step, not a refusal
        first.res.status == 302
        (first.res.location ?? "").endsWith(`${ACCOUNT}/SecondFactor`)
        !afterPassword
        wrong == null || (wrong.status >= 400 && !afterWrong)
        without == null || signedIn(without)
    },
})

// ----- a lost second factor (6.4.4; the framework's docs/security/Factor-Recovery.md) -----
// ClientFixtures' three accounts, each with an authenticator and a recovery at the fixtures' site, set again on every run:
// Lost and Back have the code that is mailed when the wait is over, Wait is still in its three days.
const LOST_PASSWORD = "Fennel-ridge-56!"
const LOST = { username: "pass.lost.proof", secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", code: "4171 5209 6382 7710" }
const BACK = { username: "pass.back.proof", secret: "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU", code: "5528 1044 6617 3092" }
const WAIT = { username: "pass.wait.proof", secret: "MFRGGZDFMZTWQ2LKMFRGGZDFMZTWQ2LK", cancel: "PassLostProofCancelWait".padEnd(64, "0") }
// The authenticator app: RFC 6238 with SHA1, 6 digits, 30 seconds (as the framework's test/Authenticator.js).
function authenticatorCode(secret, at = Date.now()) {
    const rotate = (word, by) => ((word << by) | (word >>> (32 - by))) >>> 0
    const sha1 = bytes => {
        const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]
        const padded = bytes.concat(0x80, Array((119 - (bytes.length % 64)) % 64).fill(0), 0, 0, 0, 0)
        for (const by of [24, 16, 8, 0]) padded.push(((bytes.length * 8) >>> by) & 255)
        for (let at = 0; at < padded.length; at += 64) {
            const words = []
            for (let i = 0; i < 80; i++)
                words.push(i < 16
                    ? [0, 1, 2, 3].reduce((word, b) => ((word << 8) | padded[at + i * 4 + b]) >>> 0, 0)
                    : rotate(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1))
            let [a, b, c, d, e] = state
            for (let i = 0; i < 80; i++) {
                const [mix, constant] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1]
                    : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6]
                const next = (rotate(a, 5) + (mix >>> 0) + e + constant + words[i]) % 4294967296
                ;[a, b, c, d, e] = [next, a, rotate(b, 30), c, d]
            }
            ;[a, b, c, d, e].forEach((word, i) => { state[i] = (state[i] + word) % 4294967296 })
        }
        return state.flatMap(word => [24, 16, 8, 0].map(by => (word >>> by) & 255))
    }
    const bits = Array.from(secret, letter => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0")).join("")
    const key = bits.match(/.{8}/g).map(byte => parseInt(byte, 2))
    const pad = by => Array.from({length: 64}, (_, i) => (key[i] || 0) ^ by)
    const step = Math.floor(at / 30000)
    const mac = sha1(pad(0x5c).concat(sha1(pad(0x36).concat([0, 0, 0, 0], [24, 16, 8, 0].map(by => (step >>> by) & 255)))))
    const offset = mac[19] & 15
    const number = [0, 1, 2, 3].reduce((word, i) => word * 256 + (i ? mac[offset + i] : mac[offset] & 127), 0)
    return String(number % 1000000).padStart(6, "0")
}
// A step of the site's recovery page, and where it sends the browser.
const recover = (s, formAction, fields = {}) => s.post(`${ACCOUNT}/FactorRecovery/save`, { form: { formAction, ...fields } }).location ?? ""
// the password given in a session of its own, from an address of its own: PASS counts the sign-ins of one client
const passwordGiven = (username, password = LOST_PASSWORD) => {
    const s = session({ headers: { "X-Moqui-Test-Peer": testPeer() } })
    s.get(`${ACCOUNT}/Login`)
    const res = s.post(`${ACCOUNT}/Login/save`, { form: { formAction: "startSession", username, password } })
    assert((res.location ?? "").endsWith(`${ACCOUNT}/SecondFactor`), `the password of ${username} did not lead to its second factor: ${res.location}`)
    return s
}
const enrolKey = (s) => (s.get(`${ACCOUNT}/FactorRecovery`).text.match(/id="PassFactorRecoveryKey">([A-Z2-7]+)</) ?? [])[1] ?? null

// Does not prove: that the code is mailed only after the wait, and to whom the notices go (a client reads no mailbox, nor
// waits three days: the framework's FactorRecovery.spec.js), nor an administrator's way (mr-boss's proofs).
feature("v5.0.0-6.4.4: a lost factor's recovery takes the password and the code, for one new authenticator, and signs in only with it", {
    given() { needsFixtures(`the user ${LOST.username} with its recovery`) },
    when() {
        const nobody = session()
        nobody.get(`${ACCOUNT}/Login`)
        const noPassword = recover(nobody, "use", { code: LOST.code })
        const noPasswordKey = enrolKey(nobody)
        // the code of one account beside another's password
        const other = passwordGiven(WAIT.username)
        const otherAccount = recover(other, "use", { code: LOST.code })
        const s = passwordGiven(LOST.username)
        const passwordAloneKey = enrolKey(s)
        const wrong = recover(s, "use", { code: "1111 2222 3333 4444" })
        const right = recover(s, "use", { code: LOST.code })
        const key = enrolKey(s)
        const beforeApp = settingsSignedIn(s)
        const wrongApp = recover(s, "confirm", { code: "000000" })
        const afterWrongApp = settingsSignedIn(s)
        // the code given again in another session, as after a closed page: that one goes on, and this one's key is worth nothing
        const last = passwordGiven(LOST.username)
        const again = recover(last, "use", { code: LOST.code })
        const lastKey = enrolKey(last)
        const replaced = recover(s, "confirm", { code: authenticatorCode(key) })
        const signedInBefore = settingsSignedIn(s)
        const confirmed = recover(last, "confirm", { code: authenticatorCode(lastKey) })
        const used = recover(passwordGiven(LOST.username), "use", { code: LOST.code })
        const old = passwordGiven(LOST.username)
        const oldFactor = old.post(`${ACCOUNT}/SecondFactor/save`, { form: { formAction: "completeSession", code: authenticatorCode(LOST.secret) } })
        return { noPassword, noPasswordKey, otherAccount, otherKey: enrolKey(other), passwordAloneKey, wrong, right, key, beforeApp, wrongApp, afterWrongApp, again, lastKey, replaced, signedInBefore,
            confirmed, used, signedIn: settingsSignedIn(last), oldFactor, oldSignedIn: settingsSignedIn(old) }
    },
    then(r) {
        r.noPassword.endsWith("?wrong=true")
        r.noPasswordKey == null
        r.otherAccount.endsWith("?wrong=true")
        r.otherKey == null
        r.passwordAloneKey == null
        r.wrong.endsWith("?wrong=true")
        // the control: the right code beside the password shows the new authenticator's key, and signs nobody in
        r.right.endsWith(`${ACCOUNT}/FactorRecovery`)
        r.key.length == 32
        r.key != LOST.secret
        !r.beforeApp
        r.wrongApp.endsWith("?wrong=true")
        !r.afterWrongApp
        r.again.endsWith(`${ACCOUNT}/FactorRecovery`)
        r.lastKey.length == 32
        r.lastKey != r.key
        r.replaced.endsWith("?late=true")
        !r.signedInBefore
        !r.confirmed.includes("/FactorRecovery")
        r.used.endsWith("?wrong=true")
        r.signedIn
        // the lost authenticator, found by somebody else, signs in no more
        r.oldFactor.status >= 400
        !r.oldSignedIn
    },
})

// Does not prove: the other ends of one (a new password or address, a closed account), which are the framework's spec's.
feature("v5.0.0-6.4.4: a sign-in with the account's own authenticator cancels an open recovery", {
    given() { needsFixtures(`the user ${BACK.username} with its recovery`) },
    when() {
        const s = passwordGiven(BACK.username)
        s.post(`${ACCOUNT}/SecondFactor/save`, { form: { formAction: "completeSession", code: authenticatorCode(BACK.secret) } })
        const thief = passwordGiven(BACK.username)
        return { signedIn: settingsSignedIn(s), used: recover(thief, "use", { code: BACK.code }), key: enrolKey(thief) }
    },
    then({ signedIn, used, key }) {
        // the control: the owner's own factor still works beside the open recovery
        signedIn
        used.endsWith("?wrong=true")
        key == null
    },
})

// Does not prove: that the notice carries this link (a client reads no mailbox).
feature("v5.0.0-6.4.4: during the wait no code is taken, and a notice's link cancels it with no sign-in, by its button alone", {
    given() { needsFixtures(`the user ${WAIT.username} with its recovery`) },
    when() {
        const early = recover(passwordGiven(WAIT.username), "use", { code: LOST.code })
        const visitor = session()
        const page = visitor.get(`${ACCOUNT}/FactorRecovery`, { params: { cancelToken: WAIT.cancel } })
        // opening the link changed nothing, or the button after it would find nothing to cancel
        const cancelled = recover(visitor, "cancel", { token: WAIT.cancel })
        return { early, page, cancelled, again: recover(visitor, "cancel", { token: WAIT.cancel }),
            guessed: recover(visitor, "cancel", { token: "x".repeat(64) }) }
    },
    then({ early, page, cancelled, again, guessed }) {
        early.endsWith("?wrong=true")
        page.text.includes('id="PassFactorRecoveryCancel"')
        cancelled.endsWith("?cancelled=true")
        again.endsWith("?ended=true")
        guessed.endsWith("?ended=true")
    },
})

// pass.wait.proof may have a link mailed; pass.mfa.proof is in a user group, so only an administrator recovers it. The two
// answers are the same page, and so is that of a session that gave no password but for its sign-in link.
// Does not prove: that the times are the same (the mail is a worker's, after the answer: FactorRecovery.js requestCustomer).
feature("v5.0.0-6.4.4: asking for the link answers the same whether or not the account may recover", {
    given() { needsFixtures(`the users ${WAIT.username} and ${MFA_USER}`) },
    when() {
        const ask = (s) => {
            const to = recover(s, "request")
            return { to, text: s.get(to || `${ACCOUNT}/FactorRecovery`).text.replace(/<input[^>]*moquiSessionToken[^>]*>/g, "").replace(/nonce="[^"]*"/g, "") }
        }
        return { may: ask(passwordGiven(WAIT.username)), mayNot: ask(passwordGiven(MFA_USER, MFA_PASSWORD)) }
    },
    then({ may, mayNot }) {
        may.to.endsWith("?requested=true")
        mayNot.to == may.to
        may.text.includes('id="PassFactorRecoveryRequested"')
        mayNot.text.match(/<h1>[\s\S]*Back to sign in/)[0] == may.text.match(/<h1>[\s\S]*Back to sign in/)[0]
    },
})
