// The second factor of a sign-in on PASS's own pages (screen/Account/SecondFactor.xml): the page offers to send a code to the
// addresses and phones the account has, shown in part, and each kind of factor in date finishes the sign-in. The same over
// the authority, with sessions of their own and a text provider that answers, is mr-moqui's
// crates/moqui-host/tests/it/edge_pass.rs; Mantle's PassAuthority spec has the authority's action.
// In-process proof of OWASP ASVS 5.0.0 v5.0.0-6.3.3 (docs/ASVS-Matrix.md).
// Run: ./moq test mr-pass --spec SecondFactorCode
const PLAIN = {siteId: "PASS_SFC", host: "sfc.example.test", app: "forum"}
const SMITHY = {siteId: "PASS_SFC_SMITHY", host: "sfc-smithy.example.test", app: "smithy"}
const PASSWORD = "Harbour-quartz-62!"
const FACTOR = "moqui.security.UserAuthcFactor"
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
const capture = ec.factory.getTool("MailCapture")
let templateFrom = null

function sys(work) {
    const was = ec.artifactExecution.disableAuthz()
    try {
        return work()
    } finally {
        if (!was) ec.artifactExecution.enableAuthz()
    }
}
function page(site, screenPath, parameters, method) {
    // as a browser asks for a page and sends a form: a refused one goes back to its page, which says why, once
    const rendered = ec.screen.makeTest().rootScreen("component://mr-pass/screen/Pass.xml").header("Accept", "text/html,application/xhtml+xml").render(
        "Account/" + screenPath,
        {resolvedSiteId: site.siteId, publicHost: site.host, publicPath: "/account/" + screenPath, ...parameters},
        method || null
    )
    const errors = Array.from(rendered.errorMessages || [])
    ec.message.clearErrors()
    return {html: String(rendered.output || ""), status: rendered.status, location: rendered.header("Location"), errors}
}
const post = (site, screenName, formAction, fields) =>
    page(site, screenName + "/save", {moquiSessionToken: ec.web.sessionToken, formAction, ...fields}, "post")
const alertOf = html => /<p role="alert">([^<]*)<\/p>/.exec(html)?.[1] ?? null
const signIn = (site, username, password = PASSWORD) => post(site, "Login", "startSession", {username, password})
const send = (site, factorId, screenName = "SecondFactor") => post(site, screenName, "sendSessionCode", {factorId})
const sentRows = userId =>
    sys(() => Array.from(ec.entity.find(FACTOR).condition({userId, factorTypeEnumId: "UafSingleUse"}).list()))
// the newest mailed code, as its reader has it (a code to a second address also mails the account's own a notice)
const mailedCode = () => {
    ec.factory.waitWorkerPoolEmpty(50)
    return Array.from(capture.getMessages()).map(mail => mail.body.match(/code is: (\d{6})/)?.[1]).filter(Boolean).pop()
}

// RFC 6238 with SHA-1, as an authenticator app: the code of SECRET now
function authenticatorCode() {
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
    const bits = Array.from(SECRET, letter => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0")).join("")
    const key = bits.match(/.{8}/g).map(byte => parseInt(byte, 2))
    const pad = by => Array.from({length: 64}, (_, i) => (key[i] || 0) ^ by)
    const step = Math.floor(Date.now() / 30000)
    const mac = sha1(pad(0x5c).concat(sha1(pad(0x36).concat([0, 0, 0, 0], [24, 16, 8, 0].map(by => (step >>> by) & 255)))))
    const offset = mac[19] & 15
    const number = [0, 1, 2, 3].reduce((word, i) => word * 256 + (i ? mac[offset + i] : mac[offset] & 127), 0)
    return String(number % 1000000).padStart(6, "0")
}

function mailFrom(address, emailTemplateId = "SINGLE_USE_CODE") {
    const template = ec.entity.find("moqui.basic.email.EmailTemplate").condition("emailTemplateId", emailTemplateId).one()
    const was = template.fromAddress
    template.set("fromAddress", address)
    template.update()
    return was
}
// the mails of a lost factor's replacement, which a site offers where each can be sent
function recoveryMail(fromAddress, emailServerId) {
    for (const kind of ["LINK", "NOTICE", "CODE", "DONE"]) {
        const template = ec.entity.find("moqui.basic.email.EmailTemplate").condition("emailTemplateId", "FACTOR_RECOVERY_" + kind).one()
        template.setAll({fromAddress, emailServerId})
        template.update()
    }
}
// each form of the page closed before the next opens: a browser takes no form within a form, and its button would send the outer
const formsApart = html => (html.match(/<\/?form\b/g) || []).join("").replaceAll("<form</form", "") === ""
function person(name, kind, factorOption, needsValidation = "N") {
    const userId = "PASS_SFC_" + name.toUpperCase()
    call("create#moqui.security.UserAccount", {
        userId, username: "sfc." + name, emailAddress: "own." + name + "@example.test", disabled: "N",
        currentPassword: ec.user.hashPassword(PASSWORD), passwordHashType: "argon2", passwordBase64: "N"
    })
    if (kind)
        call("create#" + FACTOR, {factorId: userId + "_1", userId, factorTypeEnumId: kind, factorOption, needsValidation,
            fromDate: Date.now() - 86400000})
}

spec({
    setupSpec() {
        login("john.doe")
        capture.enable()
        sys(() => {
            templateFrom = mailFrom("sign-in@example.test")
            for (const site of [PLAIN, SMITHY]) {
                call("create#mantle.public.PublicSite", {siteId: site.siteId, ownerPartyId: "ORG_ZIZI_SERVICES", name: site.siteId, statusId: "PsiPublished",
                    registrationModeEnumId: "PrmClosed", locale: "en", timeZone: "UTC", policyRevision: 1, generation: 1})
                call("create#mantle.public.PublicSiteParty", {siteId: site.siteId, partyId: ec.user.userAccount.partyId,
                    statusId: "PspActive", roleEnumId: "PsroOwner", revision: 1})
                call("mantle.public.SiteServices.store#Mounts", {input: {siteId: site.siteId, expectedRevision: 1,
                    mounts: [{app: site.app, pathPrefix: "/" + site.app}, {app: "account", pathPrefix: "/account"}],
                    hosts: [{hostname: site.host, canonical: true}]}})
            }
            person("totp", "UafTotp", SECRET)
            person("lost", "UafTotp", SECRET)
            person("email", "UafEmail", "second@example.test")
            person("phone", "UafSms", "+15555550142")
            person("unverified", "UafSms", "+15555550143", "Y")
            person("limited", "UafEmail", "limited@example.test")
            person("change", "UafEmail", "change@example.test")
            person("git", "UafEmail", "git@example.test")
            // git access is a member's with a confirmed address
            call("create#mantle.party.Party", {partyId: "PASS_SFC_GIT", partyTypeEnumId: "PtyPerson"})
            call("create#mantle.party.Person", {partyId: "PASS_SFC_GIT", firstName: "Git", lastName: "Visitor"})
            call("update#moqui.security.UserAccount", {userId: "PASS_SFC_GIT", partyId: "PASS_SFC_GIT"})
            call("create#moqui.security.public.VerifiedAddress", {userId: "PASS_SFC_GIT", emailAddress: "own.git@example.test",
                verifiedDate: ec.user.nowTimestamp})
        })
        logout()
    },
    cleanupSpec() {
        capture.reset()
        login("john.doe")
        sys(() => mailFrom(templateFrom))
    }
})

feature("each kind of second factor in date signs in on PASS's pages (#name)", {
    where: [
        {name: "totp", shown: null, from: null},
        {name: "email", shown: "s•••@example.test", from: "PASS_SFC_EMAIL_1"},
        // no provider takes the text here, so its code is made as the sending does, in the sign-in under way
        {name: "phone", shown: "•••42", from: "PASS_SFC_PHONE_1"},
        // a phone never verified gets none: the account's own address does
        {name: "unverified", shown: "o•••@example.test", from: "UserAccountEmail"}
    ],
    when({name, shown, from}) {
        const userId = "PASS_SFC_" + name.toUpperCase()
        logout()
        const started = signIn(PLAIN, "sfc." + name)
        // a code that is not the one leaves the sign-in waiting, and the page says so
        const wrong = name === "email" ? post(PLAIN, "SecondFactor", "completeSession", {code: "000000"}) : null
        // one render of the page for each kind that differs on it
        const form = ["totp", "email"].includes(name) ? page(PLAIN, "SecondFactor").html : null
        const offered = JSON.parse(ec.web.sessionAttributes.passSendableFactors || "[]")
        const sent = from && send(PLAIN, from)
        const code = name === "totp" ? authenticatorCode()
            : name === "phone" ? sys(() => call("org.moqui.impl.UserServices.create#SingleUseAuthcFactor", {userId, fromFactorId: from})).code
            : mailedCode()
        const before = ec.user.userId
        const done = post(PLAIN, "SecondFactor", "completeSession", {code})
        return {started, wrong, form, offered, sent, before, done, after: ec.user.userId, userId,
            left: ec.web.sessionAttributes.passSendableFactors ?? null}
    },
    then({name, shown, from, started, wrong, form, offered, sent, before, done, after, userId, left}) {
        started.location == "/account/SecondFactor"
        !wrong || (wrong.location == "/account/SecondFactor" && alertOf(form) == "The code was not accepted. Check it and try again, or sign in again.")
        offered.map(factor => factor.factorId) == (from ? [from] : [])
        offered.every(factor => factor.address === shown)
        name != "totp" || !form.includes("PassSecondFactorSendSessionCode")
        !form || formsApart(form)
        name != "email" || (form.includes('id="PassSecondFactorSendSessionCode"') && form.includes('value="PASS_SFC_EMAIL_1">Send me a code: s•••@example.test<') && !form.includes("second@example.test"))
        sent == null || sent.location == "/account/SecondFactor?sent=true"
        !before
        done.errors == []
        after == userId
        left == null
    },
    cleanup() {
        logout()
    }
})

feature("a signed-in visitor has a code sent for the password change, good beside the password and in that session alone", {
    when() {
        const userId = "PASS_SFC_CHANGE", fresh = "Granite-willow-73!"
        const change = code => post(PLAIN, "Settings", "manageAccount",
            {action: "password", oldPassword: PASSWORD, newPassword: fresh, newPasswordVerify: fresh, code})
        const account = () => sys(() => ec.entity.find("moqui.security.UserAccount").condition("userId", userId).useCache(false).one())
        const stored = () => account().currentPassword
        logout()
        ec.user.internalLoginUser("sfc.change")
        const before = stored()
        // the form sent with no code, twice: the code is asked for, and nothing counts as a wrong one
        const asked = [change(null), change(null)].map(answer => answer.location)
        const form = page(PLAIN, "Settings").html
        const failures = Number(account().successiveFailedLogins || 0)
        const sent = send(PLAIN, "PASS_SFC_CHANGE_1", "Settings")
        const code = mailedCode()
        // the same account signed in elsewhere: the code is not good there
        logout()
        ec.web.renewSession()
        ec.user.internalLoginUser("sfc.change")
        change(code)
        const elsewhere = stored()
        // one asked for here (the half minute between two is over)
        sys(() => sentRows(userId).forEach(row => { row.set("fromDate", Date.now() - 60000); row.update() }))
        const again = send(PLAIN, "PASS_SFC_CHANGE_1", "Settings")
        const own = mailedCode()
        change("000000")
        const wrong = stored()
        const done = change(own)
        // an account whose factor is an authenticator app has nothing to send
        logout()
        ec.user.internalLoginUser("sfc.totp")
        const none = ec.resource.script("component://mr-pass/service/pass/Account.js").accountFactors(PLAIN.siteId)
        return {before, form, asked, failures, sent, elsewhere, again, wrong, done, after: stored(), none}
    },
    then({before, form, asked, failures, sent, elsewhere, again, wrong, done, after, none}) {
        formsApart(form)
        asked == ["/account/Settings", "/account/Settings"]
        alertOf(form).includes("Authentication code required")
        failures == 0
        form.includes('id="PassSecondFactorSendSessionCode"')
        // the box to end the other sign-ins too, sent unticked, is as it was sent
        form.includes('name="endCredentials"') && !/<input[^>]*name="endCredentials"[^>]*checked/.test(form)
        form.includes('value="PASS_SFC_CHANGE_1">Send me a code: c•••@example.test<')
        sent.location == "/account/Settings?sent=true"
        elsewhere == before
        again.location == "/account/Settings?sent=true"
        wrong == before
        done.errors == []
        done.location == "/account/Settings?saved=true"
        after != before
        none == []
    },
    cleanup() {
        logout()
    }
})

feature("a signed-in visitor has a code sent for Git access, taken beside the password", {
    when() {
        logout()
        ec.user.internalLoginUser("sfc.git")
        const create = code => {
            try {
                return ec.service.sync().throwOnError(true).name("pass.Facade.call#Operation").parameters({operation: "createAccessToken",
                    input: {siteId: SMITHY.siteId, name: "CI", password: PASSWORD, code, operationId: ec.user.randomString(32)}}).call().result
            } catch (error) {
                ec.message.clearErrors()
                return {refused: error.moquiErrorKind || String(error.message)}
            }
        }
        const form = page(SMITHY, "GitAccess").html
        const sent = send(SMITHY, "PASS_SFC_GIT_1", "GitAccess")
        const code = mailedCode()
        const other = post(SMITHY, "GitAccess", "manageAccount", {action: "password"})
        return {form, sent, other, without: create(null), done: create(code)}
    },
    then({form, sent, other, without, done}) {
        form.includes('value="PASS_SFC_GIT_1">Send me a code: g•••@example.test<')
        form.includes('id="SmithyTokens"')
        formsApart(form)
        sent.location == "/account/GitAccess?sent=true"
        // the page's save is the code's alone
        other.status == 404
        without.refused == "AuthenticationRequired"
        !!done.token
    },
    cleanup() {
        logout()
    }
})

feature("a code is sent only after the right password, the answer never says whether it was, and a limit is told", {
    when() {
        logout()
        const unknown = send(PLAIN, "PASS_SFC_LIMITED_1")
        const wrong = signIn(PLAIN, "sfc.limited", "not the password")
        const afterWrong = send(PLAIN, "PASS_SFC_LIMITED_1")
        const none = sentRows("PASS_SFC_LIMITED").length
        const started = signIn(SMITHY, "sfc.limited")
        const other = send(SMITHY, "PASS_SFC_EMAIL_1")
        const sent = send(SMITHY, "PASS_SFC_LIMITED_1")
        const one = sentRows("PASS_SFC_LIMITED").length
        const again = send(SMITHY, "PASS_SFC_LIMITED_1")
        const smithy = page(SMITHY, "SecondFactor", {limited: "true"}).html
        return {unknown, wrong, afterWrong, none, started, other, sent, one, again, smithy, count: sentRows("PASS_SFC_LIMITED").length}
    },
    then({unknown, wrong, afterWrong, none, started, other, sent, one, again, smithy, count}) {
        unknown.location == "/account/SecondFactor?sent=true"
        wrong.location == "/account/Login?failed=true"
        afterWrong.location == unknown.location
        none == 0
        started.location == "/account/SecondFactor"
        // another account's factor is not sent to, and that is not said
        other.location == unknown.location
        sent.location == unknown.location
        one == 1
        again.location == "/account/SecondFactor?limited=true"
        count == 1
        // the code pages of a site with code have the same form in their own look
        smithy.includes('class="smithy-auth"')
        smithy.includes("Send me a code: l•••@example.test")
        smithy.includes('id="PassSecondFactorLimited" role="alert"')
    },
    cleanup() {
        logout()
    }
})

// The page of a lost factor (screen/Account/FactorRecovery.xml) with the authority in this process, in the look of a site with
// code: the plain look, the code and the new authenticator are test/proofs/V6Authentication's, the wait and its notices the
// framework's FactorRecovery spec's, the authority of another server Mantle's PassAuthority spec's.
feature("a customer asks for the replacement of a lost factor: the mailed link opens the site's page, whose button starts it", {
    when() {
        logout()
        // the sign-in that the feature before left waiting for its code
        for (const name of ["moquiPreAuthc", "moquiPreAuthcUsername", "moquiAuthcFactorRequired", "passSendableFactors"])
            ec.web.sessionAttributes.remove(name)
        try {
            // another spec of the run may have left the mails a sender
            sys(() => recoveryMail("", "SYSTEM"))
            const unsigned = page(SMITHY, "FactorRecovery").html
            signIn(SMITHY, "sfc.lost")
            const noMail = page(SMITHY, "FactorRecovery").html
            sys(() => {
                call("store#moqui.basic.email.EmailServer", {emailServerId: "PASS_SFC_RELAY", smtpHost: "relay.example.test"})
                recoveryMail("sign-in@example.test", "PASS_SFC_RELAY")
            })
            const offered = page(SMITHY, "SecondFactor").html
            const asked = post(SMITHY, "FactorRecovery", "request", {})
            ec.factory.waitWorkerPoolEmpty(50)
            const mail = Array.from(capture.getMessages()).filter(row => Array.from(row.toList).includes("own.lost@example.test")).pop()
            const [link, start] = String(mail?.bodyText || mail?.body).match(/https?:[^\s"<]*FactorRecovery\?startToken=([\w-]+)/) || []
            logout()
            const form = page(SMITHY, "FactorRecovery", {startToken: start}).html
            const row = () => sys(() => ec.entity.find("moqui.security.FactorRecovery").condition("userId", "PASS_SFC_LOST").one())
            const opened = row().startedDate
            const elsewhere = post(PLAIN, "FactorRecovery", "start", {token: start})
            const started = post(SMITHY, "FactorRecovery", "start", {token: start})
            // a session that sets up nothing (any more) is told so
            const late = post(SMITHY, "FactorRecovery", "confirm", {code: "123456"})
            return {unsigned, noMail, offered, asked, link, form, opened, elsewhere, started, waits: row().startedDate, late,
                latePage: page(SMITHY, "FactorRecovery", {late: "true"}).html}
        } finally {
            sys(() => recoveryMail("", "SYSTEM"))
        }
    },
    then({unsigned, noMail, offered, asked, link, form, opened, elsewhere, started, waits, late, latePage}) {
        unsigned.includes("Sign in with your password first")
        !unsigned.includes('id="PassFactorRecoveryRequest"')
        // a code from the people who run the site is taken all the same
        noMail.includes('id="PassFactorRecoveryNotOffered"') && noMail.includes('id="PassFactorRecoveryUse"')
        !noMail.includes('id="PassFactorRecoveryRequest"')
        offered.includes('href="/account/FactorRecovery"')
        asked.location == "/account/FactorRecovery?requested=true"
        link.startsWith("https://sfc-smithy.example.test/account/FactorRecovery?startToken=")
        form.includes('class="smithy-auth"')
        form.includes('id="PassFactorRecoveryStart"')
        // opening the link, as a mail scanner does, starts nothing, and another site takes it for none of its own
        opened == null
        elsewhere.location == "/account/FactorRecovery?ended=true"
        started.location == "/account/FactorRecovery?started=72"
        waits != null
        late.location == "/account/FactorRecovery?late=true"
        latePage.includes('id="PassFactorRecoveryLate"') && latePage.includes("the thirty minutes for it are over")
    },
    cleanup() {
        logout()
    }
})

feature("a code for a new account that is refused goes back to its form, in the look of a site with code", {
    when() {
        logout()
        // a requester of its own, as the other specs of a run try codes too
        const requester = ec.user.context.passRequester
        ec.user.context.passRequester = "spec-second-factor-" + Date.now()
        try {
            const refused = post(SMITHY, "Register", "verifyRegistration", {token: "not-a-code", newPassword: PASSWORD})
            return {refused, form: page(SMITHY, "Register").html}
        } finally {
            ec.user.context.passRequester = requester
        }
    },
    then({refused, form}) {
        refused.location == "/account/Register"
        form.includes('id="PassRegisterVerifyRegistration"') && !form.includes('id="PassRegisterBeginRegistration"')
        alertOf(form) == "That code is not valid, was already used or has expired"
        // what was typed for the code and the password is not kept
        !form.includes("not-a-code") && !form.includes(PASSWORD)
    }
})
