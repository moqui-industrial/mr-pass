// The least time between a public form being shown and being sent (screen/Shared/FormTime.js, pass@form-min-seconds). The
// setting is off as shipped, so no client proof of a server as it is shipped can see it: these are in process, through the
// pages and their transitions.
const fx = ec.resource.script('component://mr-pass/test/Marketing/MarketingFixtures.js')
const host = 'time.marketing.example.test'
const KEY = 'passFormShown'
const capture = ec.factory.getTool('MailCapture')
let ids
const open = (path, parameters = {}, method = 'get') => {
    const rendered = ec.screen
        .makeTest()
        .rootScreen('component://mr-pass/screen/Pass.xml')
        .render(
            path,
            {
                resolvedSiteId: ids.siteId,
                publicHost: host,
                publicPath: '/marketing/' + path.split('/').slice(1).join('/'),
                ...parameters,
            },
            method,
        )
    return { html: rendered.output || '', errors: rendered.errorMessages }
}
const show = () => open('Marketing/Subscribe', { list: ids.garden })
const send = (emailAddress) =>
    open(
        'Marketing/Subscribe/request',
        {
            list: ids.garden,
            contactListId: ids.garden,
            emailAddress,
            displayName: 'Ann "A" Lee',
            consent: 'Y',
            operationId: ec.user.randomString(32),
        },
        'post',
    )
// a request that is taken mails its confirmation link
const asked = (emailAddress) => (fx.tokenTo(capture, emailAddress) ? 1 : 0)
const early = (page) => page.html.includes('id="PassFormTooSoon"')
// the form was shown so many seconds ago
const ago = (seconds) => {
    ec.web.sessionAttributes[KEY] = JSON.stringify({ subscribe: Date.now() - seconds * 1000 })
}
spec({
    setupSpec() {
        capture.enable()
        ids = fx.setup('PFT', 'PASS_FORM_TIME', host)
        logout()
    },
    cleanup() {
        ec.web.sessionAttributes.remove(KEY)
    },
    cleanupSpec() {
        capture.reset()
        login('john.doe')
    },
})

// The controls: with no setting a form sent at once is taken, and with one a form sent after the time is taken.
// Does not prove: that a script does not wait; the rate limits hold one that does. A report an app sends by itself
// (Smithy's anonymous reports) has no form that is shown.
feature('v5.0.0-2.4.2: a public form sent sooner than a person fills one in makes nothing, and keeps what was entered', {
    when() {
        capture.clear()
        const stamp = Date.now()
        const mail = (name) => name + '.' + stamp + '@example.test'
        show()
        const off = send(mail('off'))
        return withConf('pass@form-min-seconds', '3', () => {
            const never = send(mail('never'))
            ec.web.sessionAttributes.remove(KEY)
            show()
            const soon = send(mail('soon'))
            const again = send(mail('soon'))
            ago(4)
            const waited = send(mail('waited'))
            // the time is asked anew for the next one
            const next = send(mail('next'))
            return {
                off,
                never,
                soon,
                again,
                waited,
                next,
                made: ['off', 'never', 'soon', 'waited', 'next'].map((name) => asked(mail(name))),
                mail: mail('soon'),
            }
        })
    },
    then({ off, never, soon, again, waited, next, made, mail }) {
        !early(off)
        early(never)
        early(soon)
        early(again)
        !early(waited)
        early(next)
        // what was entered goes with the page that asks to wait, escaped
        soon.html.includes('name="emailAddress" value="' + mail + '"')
        soon.html.includes('name="displayName" value="Ann &quot;A&quot; Lee"')
        soon.html.includes('name="contactListId" value="' + ids.garden + '"')
        soon.html.includes('action="/marketing/Subscribe/request"')
        // the controls made their address, the others nothing
        made == [1, 0, 0, 1, 0]
    },
})

// Each public form is timed: its page notes that it was shown and its transition asks before it does anything else.
const FORMS = {
    'Account/Register.xml': 'register',
    'Account/FactorRecovery.xml': 'factorRecovery',
    'Support/NewCustomerCase.xml': 'customerCase',
    'Marketing/Subscribe.xml': 'subscribe',
    'Marketing/SubmitForm.xml': 'marketingForm',
    'Marketing/Register.xml': 'registration',
}
feature("v5.0.0-2.4.2: each of PASS's public forms is timed", {
    when() {
        const untimed = Object.entries(FORMS)
            .filter(([path, name]) => {
                const text = ec.resource.getLocationText('component://mr-pass/screen/' + path, false)
                return !text.includes("tooSoon('" + name + "',publicPath))return") || !text.includes("shown('" + name + "')")
            })
            .map(([path]) => path)
        return { untimed }
    },
    then({ untimed }) {
        untimed == []
    },
})
