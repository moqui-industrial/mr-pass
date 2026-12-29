// What a customer of a site is told about their sign-in (the framework's AccountNotice.js, docs/security/Account-Notices.md of
// mr-moqui): the mail names the site and links to its pages, and so does the notice of a new device; one who works in this
// server's own applications gets theirs, also with a membership on a site. A group with the permission SITE_CUSTOMER leaves its
// people customers. Mantle's SiteServices.get#AccountSite answers it,
// set in its MoquiConf.xml. What is told, and how often, is the framework's AccountNotice spec's.
// In-process proof of OWASP ASVS 5.0.0 v5.0.0-6.3.5, 6.3.7 and 6.4.5 for a site's customers (docs/ASVS-Matrix.md).
// Run: ./moq test mr-pass --spec AccountNotice
const OPEN = {siteId: "PASS_ANOT", host: "anot.example.test", statusId: "PsiPublished"}
const SHUT = {siteId: "PASS_ANOT_SHUT", host: "anot-shut.example.test", statusId: "PsiDisabled"}
const RELAY = "PASS_ANOT_RELAY"
const capture = ec.factory.getTool("MailCapture")

function sys(work) {
    const was = ec.artifactExecution.disableAuthz()
    try {
        return work()
    } finally {
        if (!was) ec.artifactExecution.enableAuthz()
    }
}
const call = (name, parameters) => {
    const out = ec.service.sync().name(name).parameters(parameters).disableAuthz().call()
    if (ec.message.hasError()) throw new Error(ec.message.getErrorsString())
    return out
}
// a mail server and a From address of the test's, or as they were
const mailFrom = (fromAddress, emailServerId) => sys(() => {
    const template = ec.entity.find("moqui.basic.email.EmailTemplate").condition("emailTemplateId", "ACCOUNT_NOTICE").one()
    template.setAll({fromAddress, emailServerId, webHostName: fromAddress ? "staff.example.test" : ""})
    template.update()
})
const userOf = name => "PASS_ANOT_" + name.toUpperCase()
// somebody who used their account before, and who is on a site
function person(name, site, ...userGroupIds) {
    const userId = userOf(name)
    call("create#mantle.party.Party", {partyId: userId, partyTypeEnumId: "PtyPerson"})
    call("create#mantle.party.Person", {partyId: userId, firstName: name, lastName: "Notice"})
    call("create#moqui.security.UserAccount", {userId, username: "anot." + name, emailAddress: "own." + name + "@example.test", partyId: userId, disabled: "N",
        currentPassword: "not-a-hash", passwordSetDate: Date.now() - 30 * 86400000})
    call("create#mantle.public.PublicSiteParty", {siteId: site.siteId, partyId: userId, statusId: "PspActive", roleEnumId: "PsroMember", revision: 1, joinedDate: ec.user.nowTimestamp})
    for (const userGroupId of userGroupIds) call("create#moqui.security.UserGroupMember", {userGroupId, userId, fromDate: 0})
}
function told(name) {
    const userId = userOf(name)
    capture.clear()
    sys(() => {
        const account = ec.entity.find("moqui.security.UserAccount").condition("userId", userId).one()
        account.set("username", "anot." + name + ".new")
        account.update()
    })
    ec.factory.waitWorkerPoolEmpty(50)
    const notices = sys(() => Array.from(ec.entity.find("moqui.security.user.NotificationMessageByUser").condition({userId, topic: "AccountSecurity"}).list()))
    return {mails: Array.from(capture.getMessages()).map(mail => ({to: Array.from(mail.toList).join(","), subject: mail.subject, text: mail.bodyText})), link: notices[0]?.linkText}
}

spec({
    setupSpec() {
        login("john.doe")
        capture.enable()
        sys(() => {
            call("create#moqui.basic.email.EmailServer", {emailServerId: RELAY, smtpHost: "relay.example.test"})
            mailFrom("accounts@example.test", RELAY)
            call("create#moqui.security.UserGroup", {userGroupId: "PASS_ANOT_STAFF", description: "Account notice spec"})
            for (const site of [OPEN, SHUT]) {
                call("create#mantle.public.PublicSite", {siteId: site.siteId, name: "Harbour Club", statusId: site.statusId, registrationModeEnumId: "PrmClosed", locale: "en",
                    timeZone: "UTC", policyRevision: 1, generation: 1})
                call("create#mantle.public.PublicSiteParty", {siteId: site.siteId, partyId: ec.user.userAccount.partyId, statusId: "PspActive", roleEnumId: "PsroOwner", revision: 1})
                call("mantle.public.SiteServices.store#Mounts", {input: {siteId: site.siteId, expectedRevision: 1,
                    mounts: [{app: "forum", pathPrefix: "/forum"}, {app: "account", pathPrefix: "/account"}], hosts: [{hostname: site.host, canonical: true}]}})
            }
            call("create#moqui.security.UserGroup", {userGroupId: "PASS_ANOT_GUESTS", description: "Account notice spec, for customers"})
            call("create#moqui.security.UserGroupPermission", {userGroupId: "PASS_ANOT_GUESTS", userPermissionId: "SITE_CUSTOMER", fromDate: 0})
            // a group that was one for customers is one of this server's own again
            call("create#moqui.security.UserGroup", {userGroupId: "PASS_ANOT_FORMER", description: "Account notice spec, for customers once"})
            call("create#moqui.security.UserGroupPermission", {userGroupId: "PASS_ANOT_FORMER", userPermissionId: "SITE_CUSTOMER", fromDate: 0, thruDate: 1000})
            person("customer", OPEN)
            person("staff", OPEN, "PASS_ANOT_STAFF")
            person("guest", OPEN, "PASS_ANOT_GUESTS")
            person("both", OPEN, "PASS_ANOT_GUESTS", "PASS_ANOT_STAFF")
            person("former", OPEN, "PASS_ANOT_FORMER")
            person("shut", SHUT)
        })
    },
    cleanupSpec() {
        capture.reset()
        login("john.doe")
        mailFrom("", "SYSTEM")
    }
})

feature("a customer's notice names their site and opens its pages, and one of this server's own people gets theirs", {
    when() {
        return {customer: told("customer"), staff: told("staff"), shut: told("shut")}
    },
    then({customer, staff, shut}) {
        customer.mails.map(mail => mail.to) == ["own.customer@example.test"]
        customer.mails[0].subject == "Harbour Club: The username of your account was changed"
        // a dot in a name is no dot in a mail, so that nothing takes the name for a host's
        customer.mails[0].text.includes("Account: anot·customer·new, Harbour Club")
        customer.mails[0].text.includes("https://anot.example.test/account/Settings")
        customer.mails[0].text.includes("https://anot.example.test/account/Login?recover=1")
        !customer.mails[0].text.includes("staff.example.test")
        customer.link == "https://anot.example.test/account/Settings"
        staff.mails[0].subject == "The username of your account was changed"
        staff.mails[0].text.includes("https://staff.example.test/Login")
        !staff.mails[0].text.includes("anot.example.test")
        // a site that is not published has no page to open
        shut.mails.length == 1
        !shut.mails[0].text.includes("anot-shut.example.test")
    }
})

feature("who is in a group for customers is a customer still, and one who is in another group too is not", {
    when() {
        const pageOf = name => call("mantle.public.SiteServices.get#AccountSite", {userId: userOf(name)})?.accountUrl || null
        return {guest: pageOf("guest"), both: pageOf("both"), former: pageOf("former"), told: told("guest")}
    },
    then({guest, both, former, told}) {
        guest == "https://anot.example.test/account/Settings"
        both == null
        former == null
        told.link == guest
        told.mails[0].text.includes("https://anot.example.test/account/Login?recover=1")
    }
})

feature("a customer's notice of a new device opens their site's page", {
    when() {
        const userId = userOf("customer")
        const visit = (visitId, initialUserAgent, clientIpAddress) => call("create#moqui.server.Visit", {visitId, userId, fromDate: ec.user.nowTimestamp, initialUserAgent, clientIpAddress})
        visit("PASS_ANOT_V1", "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0", "198.51.100.7")
        visit("PASS_ANOT_V2", "Mozilla/5.0 (X11; Linux) Firefox/140.0", "203.0.113.5")
        const out = call("org.moqui.admin.IdentityServices.notify#NewDeviceSignIn", {userId, visitId: "PASS_ANOT_V2"})
        const row = sys(() => Array.from(ec.entity.find("moqui.security.user.NotificationMessageByUser").condition({userId, topic: "AccountSignIn"}).list()))[0]
        ec.message.clearErrors()
        return {out, link: row?.linkText, message: JSON.parse(row?.messageJson || "{}")}
    },
    then({out, link, message}) {
        out.notified == true
        link == "https://anot.example.test/account/Settings"
        message.siteName == "Harbour Club"
    }
})
