// The PASS shell's frame headers (screen/Shared/Headers.js, pass@frame-origins): which pages another origin may show in a frame,
// and by whom. In process, as the setting is off as shipped and no client proof of a server sees it on (docs/ASVS-Matrix.md,
// v5.0.0-3.4.6).
const headers = ec.resource.script('component://mr-pass/screen/Shared/Headers.js')
const apps = ec.resource.script('component://mr-pass/service/pass/Apps.js')
const SETTING = 'pass@frame-origins'
const VILLAGE = 'https://village.example.test'
const CLOSED = "frame-ancestors 'none'"
const SIX = [
    'billing/Invoices',
    'sales/CustomerQuotes',
    'supplier/SupplierHome',
    'support/MyCases',
    'support/MyReturns',
    'support/SupportHome',
]
const HOST = 'frames.example.test'
const siteId = 'PASS_FRAMES'
// what the policy of a page says of frames, and what else it is
const asked = (app, path) => {
    const policy = headers.apply(app, path)
    return { ...policy, frames: /frame-ancestors [^;]*/.exec(headers.csp(policy))[0] }
}
// a page of the shell as it is answered at an address; the screen is that of a failed request, which has the shell and nothing more
const shown = (publicPath, parameters = {}) => {
    const page = ec.screen
        .makeTest()
        .rootScreen('component://mr-pass/screen/Pass.xml')
        .render('error', { resolvedSiteId: siteId, publicHost: HOST, publicPath, ...parameters }, null)
    return {
        frames: /frame-ancestors [^;]*/.exec(page.header('Content-Security-Policy'))?.[0],
        hasScript: page.output.includes('/assets/pass/framed.js'),
        errors: page.errorMessages.length,
    }
}
// every page of every app by its file, an app's own page and what no page is
const pages = () =>
    Object.entries(apps).flatMap(([app, { screen }]) =>
        ['/', '/anything']
            .concat(
                Array.from(ec.resource.getLocationReference('component://mr-pass/screen/' + screen).directoryEntries)
                    .map((entry) => String(entry.fileName))
                    .filter((name) => name.endsWith('.xml'))
                    .map((name) => '/' + name.slice(0, -4)),
            )
            .map((path) => [app, path]),
    )

spec({
    setupSpec() {
        login('john.doe')
        const make = (entity, fields) =>
            ec.entity
                .makeValue('mantle.public.' + entity)
                .setAll(fields)
                .createOrUpdate()
        ec.artifactExecution.disableAuthz()
        make('PublicSite', {
            siteId,
            ownerPartyId: ec.user.userAccount.partyId,
            name: 'Frames',
            statusId: 'PsiPublished',
            registrationModeEnumId: 'PrmInvitation',
            locale: 'en',
            timeZone: 'UTC',
            policyRevision: 1,
            generation: 1,
        })
        make('PublicSiteHost', { hostname: HOST, siteId, canonical: 'Y' })
        for (const app of ['account', 'supplier'])
            make('PublicSiteApp', { siteId, appMountId: app, appCode: app, pathPrefix: '/' + app, disabled: 'N' })
        ec.artifactExecution.enableAuthz()
        logout()
    },
    cleanupSpec() {
        login('john.doe')
    },
})

feature('six pages may be framed by the origins of the setting, no other page and none with a token; without the setting none', {
    when() {
        const all = pages()
        const framed = () =>
            all
                .filter(([app, path]) => asked(app, path).frames !== CLOSED)
                .map(([app, path]) => app + path)
                .sort()
        return {
            count: all.length,
            shipped: framed(),
            ...withConf(SETTING, VILLAGE + ' http://localhost:*', () => ({
                framed: framed(),
                invoices: asked('billing', '/Invoices'),
                near: [
                    ['billing', '/Invoices/'],
                    ['billing', '/Invoices/pay'],
                    ['billing', '/invoices'],
                    ['billing', '/InvoicePay'],
                    ['account', '/Login'],
                    ['account', '/Invoices'],
                    ['shop', '/Checkout'],
                    [null, '/Invoices'],
                    [null, ''],
                ].map(([app, path]) => asked(app, path).frames),
                tokens: ['token', 'orderToken', 'access_token'].map((name) =>
                    headers.framedBy('supplier', '/SupplierHome', { [name]: 'x' }),
                ),
                searched: headers.framedBy('support', '/MyCases', { query: 'filter' }).length,
                // the same as the shell answers it, by the path and the parameters of the request
                page: shown('/supplier/SupplierHome'),
                pageOfToken: shown('/supplier/SupplierHome', { token: 'x' }),
            })),
        }
    },
    then({ count, shipped, framed, invoices, near, tokens, searched, page, pageOfToken }) {
        count > 100
        shipped.length === 0
        framed.join() === SIX.join()
        invoices.frames === 'frame-ancestors ' + VILLAGE + ' http://localhost:*'
        invoices.isFramed === true && invoices.cacheControl === 'no-store'
        near.every((frames) => frames === CLOSED)
        tokens.length === 3 && tokens.every((origins) => origins.length === 0)
        searched === 2
        page.errors === 0 && page.frames === invoices.frames && page.hasScript === true
        pageOfToken.errors === 0 && pageOfToken.frames === CLOSED && pageOfToken.hasScript === false
    },
})

feature('an origin of the setting is https, or http on this machine; anything else is left out', {
    expect() {
        const read = (value) => withConf(SETTING, value, () => headers.frameOrigins(SETTING).join(' '))
        read('https://Village.example.test/, https://b.example.test:8443') ===
            'https://village.example.test https://b.example.test:8443'
        read('http://localhost:8080 http://127.0.0.1:* http://village.localhost') ===
            'http://localhost:8080 http://127.0.0.1:* http://village.localhost'
        read("* https: https://* https://*.example.test 'self' data: http://village.example.test") === ''
        read('https://a.example.test/path https://me@a.example.test https://a.example.test;script-src') === ''
        read('') === ''
    },
})
