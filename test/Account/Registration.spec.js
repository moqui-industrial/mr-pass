// The end of a sign-up on PASS's own pages: after the code of the mail was accepted the page says that it worked and leads to
// signing in, on a site with Smithy's pages and on one without (screen/Account/Register.xml); and an account that is no member
// yet joins on Settings, where the site is open (screen/Shared/View.js).
// Run: ./moq test mr-pass --spec Registration
const PLAIN = {siteId: "PASS_REG", host: "reg.example.test", app: "forum"}
const SMITHY = {siteId: "PASS_REG_SMITHY", host: "reg-smithy.example.test", app: "smithy"}
const PASSWORD = "Harbour-quartz-62!"

function sys(work) {
    const was = ec.artifactExecution.disableAuthz()
    try {
        return work()
    } finally {
        if (!was) ec.artifactExecution.enableAuthz()
    }
}
// as a browser asks for a page and sends a form
function page(site, screenPath, parameters, method) {
    const rendered = ec.screen.makeTest().rootScreen("component://mr-pass/screen/Pass.xml").header("Accept", "text/html,application/xhtml+xml").render(
        "Account/" + screenPath,
        {resolvedSiteId: site.siteId, publicHost: site.host, publicPath: "/account/" + screenPath, ...parameters},
        method || null
    )
    ec.message.clearErrors()
    return {html: String(rendered.output || ""), location: rendered.header("Location")}
}
const post = (site, screenName, formAction, fields) =>
    page(site, screenName + "/save", {moquiSessionToken: ec.web.sessionToken, formAction, ...fields}, "post")
const forms = html => Array.from(html.matchAll(/<form[^>]* id="(Pass[^"]*)"/g), ([, id]) => id)
const alertOf = html => /<p role="alert">([^<]*)<\/p>/.exec(html)?.[1] ?? null
const statusOf = html => /<p role="status">([^<]+)<\/p>/.exec(html)?.[1] ?? null

/** An account of an address; one that was confirmed can sign in, and one that was not waits for its code. */
function account(userId, code) {
    const emailAddress = userId.toLowerCase() + "@example.test"
    call("create#moqui.security.UserAccount", {
        userId, username: emailAddress, emailAddress, disabled: code ? "Y" : "N",
        currentPassword: ec.user.hashPassword(code ? "nobody knows it" : PASSWORD), passwordHashType: "argon2", passwordBase64: "N"
    })
    if (code)
        call("create#moqui.security.public.RegistrationChallenge", {
            registrationChallengeId: userId, userId, emailAddress, tokenHash: ec.user.singleUseCodeHash(code), newAccount: "Y",
            expireDate: new Date(Date.now() + 3600000)
        })
    else call("create#moqui.security.public.VerifiedAddress", {userId, emailAddress, verifiedDate: ec.user.nowTimestamp})
    return emailAddress
}

spec({
    setupSpec() {
        login("john.doe")
        sys(() => {
            for (const site of [PLAIN, SMITHY]) {
                call("create#mantle.public.PublicSite", {siteId: site.siteId, ownerPartyId: "ORG_ZIZI_SERVICES", name: site.siteId, statusId: "PsiPublished",
                    registrationModeEnumId: "PrmOpen", locale: "en", timeZone: "UTC", policyRevision: 1, generation: 1})
                call("create#mantle.public.PublicSiteParty", {siteId: site.siteId, partyId: ec.user.userAccount.partyId,
                    statusId: "PspActive", roleEnumId: "PsroOwner", revision: 1})
                call("mantle.public.SiteServices.store#Mounts", {input: {siteId: site.siteId, expectedRevision: 1,
                    mounts: [{app: site.app, pathPrefix: "/" + site.app}, {app: "account", pathPrefix: "/account"}],
                    hosts: [{hostname: site.host, canonical: true}]}})
            }
        })
        logout()
    },
    cleanupSpec() {
        login("john.doe")
    }
})

feature("after the code of the mail was accepted the page says so and leads to signing in, without a form for another code (#name)", {
    where: [
        {name: "Smithy's pages", site: SMITHY, userId: "PASS_REG_ONE"},
        {name: "the plain pages", site: PLAIN, userId: "PASS_REG_TWO"}
    ],
    when({site, userId}) {
        const code = userId.padEnd(64, "0")
        sys(() => account(userId, code))
        ec.web.sessionAttributes.remove("passAddressVerified")
        // typed by hand it says nothing, as nothing was verified
        const typed = page(site, "Register", {verified: "true"}).html
        const wrong = post(site, "Register", "verifyRegistration", {token: "0".repeat(64), newPassword: PASSWORD}),
            refused = page(site, "Register").html,
            sent = post(site, "Register", "verifyRegistration", {token: code, newPassword: PASSWORD, returnTo: "/account/Settings"}),
            told = page(site, "Register", {verified: "true"}).html
        return {typed, wrong, refused, sent, told, isOpen: sys(() => ec.entity.find("moqui.security.UserAccount").condition({userId}).one().disabled !== "Y")}
    },
    then({typed, wrong, refused, sent, told, isOpen}) {
        statusOf(typed) == null && forms(typed).includes("PassRegisterBeginRegistration") && !typed.includes("Your email is verified")
        !wrong.location.includes("verified=")
        alertOf(refused) != null && forms(refused).includes("PassRegisterVerifyRegistration")
        isOpen && sent.location.endsWith("/account/Register?verified=true")
        statusOf(told).includes("Sign in with your email and the password you chose.")
        /Your email is verified/.test(told) && /<a href="\/account\/Login[^"]*">Sign in<\/a>/.test(told)
        forms(told).filter(id => id.startsWith("PassRegister")).length == 0
    }
})

feature("an account that is no member joins on Settings where the site is open, and is neither offered it nor let in where it is closed", {
    when() {
        const username = sys(() => account("PASS_REG_JOIN")),
            membership = () => sys(() => ec.entity.find("mantle.public.PublicSiteParty").condition({siteId: PLAIN.siteId, statusId: "PspActive"}).count()),
            mode = registrationModeEnumId => sys(() => call("update#mantle.public.PublicSite", {siteId: PLAIN.siteId, registrationModeEnumId})),
            before = membership()
        login(username, PASSWORD)
        mode("PrmClosed")
        const closed = forms(page(PLAIN, "Settings").html)
        post(PLAIN, "Settings", "joinSite", {operationId: "o".repeat(32)})
        const refused = alertOf(page(PLAIN, "Settings").html),
            shut = membership()
        mode("PrmOpen")
        const offered = forms(page(PLAIN, "Settings").html),
            sent = post(PLAIN, "Settings", "joinSite", {operationId: "p".repeat(32)}),
            after = page(PLAIN, "Settings", {saved: "true"}).html
        return {closed, refused, offered, sent, after: forms(after), alert: alertOf(after), counts: [shut - before, membership() - before]}
    },
    then({closed, refused, offered, sent, after, alert, counts}) {
        !closed.includes("PassSettingsJoinSite") && closed.includes("PassSettingsManageAccount")
        refused != null && refused != "Unknown form action"
        offered.includes("PassSettingsJoinSite") && !offered.includes("PassSettingsLeaveSite")
        sent.location.endsWith("/account/Settings?saved=true") && alert == null
        !after.includes("PassSettingsJoinSite") && after.includes("PassSettingsLeaveSite")
        assert.deepEqual(counts, [0, 1])
    }
})
