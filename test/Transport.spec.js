// The authority's answer that a visitor's sign-in is over ends it in this server's session whole, the authority's own session
// with it; a visitor who has not signed in yet, such as one at the second factor, keeps that session.
feature("a sign-in that ended at the authority leaves nothing of it in the visitor's session", {
    when() {
        const saved = ec.service.passAuthority
        ec.service.passAuthority = () => ({
            names: () => true,
            call: () => ({ error: { status: 401, error: 'AuthenticationRequired', message: 'Sign in to continue' } }),
        })
        const attributes = ec.web.sessionAttributes
        const names = ['passDelegation', 'passSubject', 'moquiSignedInAt', 'passAuthoritySession']
        const ask = () => {
            try {
                withConf('instance@node-role', 'all-in-one', () =>
                    withConf('pass@backend-url', 'edge:', () =>
                        transport().call('getMembership', { siteId: 'PAIRED_SITE' }, { fields: [] }),
                    ),
                )
            } catch (error) {
                ec.message.clearErrors()
            }
            return names.filter((name) => ec.web.sessionAttributes[name] != null)
        }
        try {
            attributes.passAuthoritySession = 'spec-session'
            const waiting = ask()
            attributes.passDelegation = 'spec-delegation'
            attributes.passSubject = '{}'
            attributes.moquiSignedInAt = '1'
            return { waiting, ended: ask() }
        } finally {
            ec.service.passAuthority = saved
            for (const name of names) attributes.remove(name)
        }
    },
    then({ waiting, ended }) {
        waiting.join() == 'passAuthoritySession'
        ended.length == 0
    },
})
// How PASS chooses its authority's transport (service/pass/Transport.js, mr-moqui plans/archive/Edge-Node.md §5.5 and decision
// 8): local with no pass@backend-url; rest or grpc when pass@backend-transport says; automatic is gRPC where the host
// has the binding and a gRPC endpoint is configured, else REST; edge: is gRPC on the link. Settings that cannot work
// are refused by name. This run has no gRPC client installed (Lite and Dev have none; a test run without --serve
// installs none), so the binding's "not built" is read as REST.
const transport = () =>
    ec.resource.script('component://mr-pass/service/pass/Transport.js')
function chosen(settings) {
    try {
        return transport().select(settings)
    } catch (error) {
        return { refused: String(error.message), kind: error.moquiErrorKind }
    }
}
feature(
    'the transport follows the settings, and automatic takes gRPC only where it can',
    {
        when() {
            const https = 'https://authority.example.test'
            return {
                local: chosen({
                    backend: '',
                    setting: 'grpc',
                    available: true,
                }),
                autoRest: chosen({
                    backend: https,
                    setting: '',
                    grpcUrl: 'grpcs://authority.example.test:4317',
                    available: false,
                }),
                autoNoEndpoint: chosen({
                    backend: https,
                    setting: '',
                    grpcUrl: '',
                    available: true,
                }),
                autoGrpc: chosen({
                    backend: https,
                    setting: '',
                    grpcUrl: 'grpcs://authority.example.test:5000',
                    available: true,
                }),
                forcedRest: chosen({
                    backend: https,
                    setting: 'REST',
                    grpcUrl: 'grpcs://a:1',
                    available: true,
                }),
                forcedGrpc: chosen({
                    backend: https,
                    setting: 'grpc',
                    grpcUrl: '',
                    available: true,
                }),
                forcedGrpcLite: chosen({
                    backend: https,
                    setting: 'grpc',
                    available: false,
                }),
                edge: chosen({
                    backend: 'edge:',
                    setting: '',
                    available: true,
                }),
                edgeForced: chosen({
                    backend: 'edge:',
                    setting: 'grpc',
                    available: true,
                }),
                edgeRest: chosen({
                    backend: 'edge:',
                    setting: 'rest',
                    available: true,
                }),
                edgeLite: chosen({
                    backend: 'edge:',
                    setting: '',
                    available: false,
                }),
                unknown: chosen({
                    backend: https,
                    setting: 'soap',
                    available: true,
                }),
                plainHttp: transport().grpcEndpointOf('http://10.0.0.5:8080/'),
                httpsPort: transport().grpcEndpointOf('https://[::1]:8443/rest'),
            }
        },
        then(c) {
            c.local.kind == 'local'
            c.autoRest.kind == 'rest'
            // an authority whose gRPC listener nobody named keeps REST
            c.autoNoEndpoint.kind == 'rest'
            c.autoGrpc.kind == 'grpc'
            c.autoGrpc.endpoint == 'grpcs://authority.example.test:5000'
            c.forcedRest.kind == 'rest'
            c.forcedGrpc.kind == 'grpc'
            // the authority's own HTTPS port, which answers gRPC over HTTP/2: its dedicated port is off by default
            c.forcedGrpc.endpoint == 'grpcs://authority.example.test:443'
            c.forcedGrpcLite.kind == 'Unavailable'
            c.forcedGrpcLite.refused.includes('needs gRPC')
            c.edge.kind == 'grpc'
            c.edge.endpoint == 'edge:'
            c.edgeForced.endpoint == 'edge:'
            c.edgeRest.refused.includes('gRPC only')
            c.edgeLite.refused.includes('needs gRPC')
            c.unknown.refused.includes('grpc, rest or empty')
            c.plainHttp == 'grpc://10.0.0.5:4317'
            c.httpsPort == 'grpcs://[::1]:8443'
        },
    },
)
feature(
    'a transport in clear text to another host is refused unless pass@backend-insecure says so (SEC-PSF-05)',
    {
        when() {
            return {
                restClear: chosen({
                    backend: 'http://authority.example.test',
                    setting: 'rest',
                    available: false,
                }),
                restLoopback: chosen({
                    backend: 'http://127.0.0.1:8091',
                    setting: 'rest',
                    available: false,
                }),
                restLocalhost: chosen({
                    backend: 'http://localhost:8091/',
                    setting: '',
                    available: false,
                }),
                restInsecure: chosen({
                    backend: 'http://authority.example.test',
                    setting: 'rest',
                    available: false,
                    insecure: true,
                }),
                grpcClear: chosen({
                    backend: 'https://authority.example.test',
                    setting: '',
                    grpcUrl: 'grpc://authority.example.test:4317',
                    available: true,
                }),
                grpcDerived: chosen({
                    backend: 'http://10.0.0.5:8080',
                    setting: 'grpc',
                    available: true,
                }),
                grpcLoopback: chosen({
                    backend: 'https://authority.example.test',
                    setting: 'grpc',
                    grpcUrl: 'grpc://[::1]:4317',
                    available: true,
                }),
                // a lookalike of a loopback name is another host
                lookalike: chosen({
                    backend: 'http://127.0.0.1.example.test',
                    setting: 'rest',
                    available: false,
                }),
                // the property is read by current(), and a direct REST client is refused the same
                current: withConf('pass@backend-url',
                    'http://authority.example.test',
                    () => {
                        try {
                            return transport().current()
                        } catch (error) {
                            return { refused: String(error.message) }
                        }
                    },
                ),
            }
        },
        then(c) {
            c.restClear.kind == 'Unavailable'
            c.restClear.refused.includes('clear text')
            c.restLoopback.kind == 'rest'
            c.restLocalhost.kind == 'rest'
            c.restInsecure.kind == 'rest'
            c.grpcClear.kind == 'Unavailable'
            c.grpcClear.refused.includes('pass@backend-grpc-url')
            c.grpcDerived.kind == 'Unavailable'
            c.grpcLoopback.kind == 'grpc'
            c.lookalike.kind == 'Unavailable'
            c.current.refused.includes('clear text')
        },
    },
)
feature(
    'with no gRPC in the host the binding says so, and the configured transport is REST',
    {
        when() {
            const built = transport().grpcAvailable()
            let thrown = ''
            try {
                ec.service.passAuthority('edge:')
            } catch (error) {
                thrown = String(error.message)
            }
            const rest = withConf('pass@backend-url',
                'https://authority.example.test',
                () =>
                    withConf('pass@backend-grpc-url',
                        'grpcs://authority.example.test:4317',
                        () => transport().current(),
                    ),
            )
            const edge = withConf('pass@backend-url', 'edge:', () => {
                try {
                    return transport().current()
                } catch (error) {
                    return { refused: String(error.message) }
                }
            })
            return { built, thrown, rest, edge, local: transport().current() }
        },
        then({ built, thrown, rest, edge, local }) {
            built === false
            thrown == 'gRPC not built into this host'
            rest.kind == 'rest'
            edge.refused.includes('needs gRPC')
            local.kind == 'local'
        },
    },
)
// On an all-in-one node (mr-moqui plans/archive/Edge-Node2.md §4.1) pass@backend-url edge: sends a paired node's sites down the
// link, while a site no pairing's setup names is the server's own and runs in local mode beside them. The host's
// names(siteId) is stubbed here (this run has no gRPC client); a dedicated edge node and a call naming no site keep edge:.
feature("an all-in-one node runs its own sites locally and a paired node's down the link", {
    when() {
        const saved = ec.service.passAuthority
        ec.service.passAuthority = (endpoint) => ({
            names: (site) => endpoint === 'edge:' && site === 'PAIRED_SITE',
        })
        const on = (role, backend, run) =>
            withConf('instance@node-role', role, () => withConf('pass@backend-url', backend, run))
        const kind = (role, site) =>
            on(role, 'edge:', () => {
                try {
                    return transport().current(site).kind
                } catch (error) {
                    return 'refused: ' + error.message
                }
            })
        try {
            return {
                own: kind('all-in-one', 'OWN_SITE'),
                paired: kind('all-in-one', 'PAIRED_SITE'),
                dedicated: kind('front_edge', 'OWN_SITE'),
                noSite: kind('all-in-one', ''),
                ownLocal: on('all-in-one', 'edge:', () => transport().isLocal('OWN_SITE')),
                direct: on('all-in-one', 'https://authority.example.test', () => transport().isLocal('OWN_SITE')),
                single: on('', '', () => transport().isLocal('OWN_SITE')),
            }
        } finally {
            ec.service.passAuthority = saved
        }
    },
    then(c) {
        c.own == 'local'
        c.paired == 'grpc'
        c.dedicated == 'grpc'
        c.noSite == 'grpc'
        c.ownLocal === true
        c.direct === false
        c.single === true
    },
})
// OWASP ASVS 5.0.0 v5.0.0-13.2.3, PASS's in-process proof (docs/ASVS-Matrix.md, V13): no default credential between a
// PASS frontend and its authority. mr-pass ships pass@client-secret empty, and a frontend with no secret (or the
// CHANGEME placeholder) calls no remote authority; the authority registers a client only by the secret its conf gives that
// client (pass-authority/client[id]@secret, compared by digest: framework service/org/moqui/public/Account.js
// clientRegistered), so no client is registered by an empty secret, a guessed one, or none configured.
// Does not prove: the strength of the secret an operator sets (the example conf keeps it in runtime/.env), nor the gRPC
// listener's check, which is the same comparison in Rust (pass_authority.rs).
feature('v5.0.0-13.2.3: no PASS client is registered by an empty, placeholder or guessed secret', {
    when() {
        const account = ec.resource.script('component://framework/service/org/moqui/public/Account.js')
        const registered = (id, secret) => account.clientRegistered(id, secret, 'PASS_HTTP') === true
        const built = () => {
            try {
                transport().authorityClient('PASS_HTTP', 'site', 'GET')
                return 'built'
            } catch (error) {
                return String(error.message)
            }
        }
        const frontend = (secret) =>
            withConf('pass@backend-url', 'https://authority.example.test', () =>
                withConf('pass@client-id', 'test', () =>
                    secret == null ? built() : withConf('pass@client-secret', secret, built),
                ),
            )
        return {
            shipped: ec.factory.isConfValueSet('pass@client-secret'),
            noSecret: frontend(null),
            placeholder: frontend('CHANGEME'),
            set: frontend('an operator secret'),
            empty: registered('test', ''),
            guessed: ['test', 'secret', 'changeme', 'CHANGEME', 'password', 'admin', 'test-deployment'].filter((g) => registered('test', g)),
            unconfigured: [registered('nosuchclient', ''), registered('edge', ''), registered('edge', 'edge')],
            right: registered('test', 'test-deployment-secret'),
        }
    },
    then({ shipped, noSecret, placeholder, set, empty, guessed, unconfigured, right }) {
        shipped === false
        noSecret.includes('Remote authority is not configured')
        placeholder.includes('Remote authority is not configured')
        !empty
        guessed.length === 0
        unconfigured.every((r) => r === false)
        // the controls: a frontend with a secret set builds its call, and the configured secret registers its client
        set === 'built'
        right === true
    },
})
// OWASP ASVS 5.0.0 v5.0.0-16.5.2, PASS's in-process proof (docs/ASVS-Matrix.md, V16): a remote frontend whose authority
// cannot be reached fails closed and at once. The frontend keeps no business data and nothing kept is served when the
// authority cannot answer (ShopOperations "site information is kept by generation ..."): here the site information every
// page reads fails in well under a second, with no answer and no client secret in its error. The authority is loopback's
// discard port, where nothing listens on a test machine; REST follows no redirect and gives up after 30 seconds
// (Transport.js authorityClient), a time this proof does not wait out.
// Does not prove: the text a visitor sees, which is the framework's error page (an error id on a production instance; the
// connection error names the authority's address, which a development instance shows), nor the gRPC transport's 10 second
// connect and 30 second call timeouts, nor an authority that answers slowly.
feature('v5.0.0-16.5.2: an authority that cannot be reached fails the call at once, with nothing served', {
    when() {
        const outcome = (operation, input) => {
            try {
                return { result: call('pass.Facade.call#Operation', { operation, input }).result }
            } catch (error) {
                ec.message.clearErrors()
                return { result: null, message: String(error.message) }
            }
        }
        const started = Date.now()
        const read = withConf('pass@backend-url', 'http://127.0.0.1:9', () =>
            withConf('pass@client-id', 'test', () =>
                withConf('pass@client-secret', 'proof-client-secret', () =>
                    withConf('pass@backend-transport', 'rest', () =>
                        outcome('getSiteInfo', { siteId: 'PASS_HTTP', hostname: '127.0.0.1' }),
                    ),
                ),
            ),
        )
        return { read, ms: Date.now() - started, local: transport().current().kind }
    },
    then({ read, ms, local }) {
        read.result == null
        // the control: the call was sent, and failed at the connection (not refused before it)
        read.message.includes('http://127.0.0.1:9/rest/s1/pass/v1/sites/PASS_HTTP/')
        !read.message.includes('proof-client-secret')
        ms < 3000
        // and with no authority set the frontend is local again
        local === 'local'
    },
})
// A sign-out on a frontend whose authority is another server drops the visitor's delegation whatever the authority answers
// (the stubbed one here answers nothing). It then starts the browser's session over (ec.web.renewSession), which a spec, with
// no session of a browser, does not show: moqui-core's session tests have it.
feature("signing out of a site served from another server drops the visitor's delegation", {
    when() {
        const saved = ec.service.passAuthority
        ec.service.passAuthority = () => ({ names: () => true })
        const attributes = ec.web.sessionAttributes
        attributes.passDelegation = 'spec-delegation'
        attributes.passSubject = '{}'
        try {
            withConf('instance@node-role', 'all-in-one', () =>
                withConf('pass@backend-url', 'edge:', () =>
                    ec.resource
                        .script('component://mr-pass/service/pass/Account.js')
                        .call('endSession', {}, 'PAIRED_SITE'),
                ),
            )
        } finally {
            ec.service.passAuthority = saved
        }
        const now = ec.web.sessionAttributes
        return { left: ['passDelegation', 'passSubject'].filter((name) => now[name] != null) }
    },
    then({ left }) {
        left.length == 0
    },
})
// The browser's session on a frontend whose authority is another server has no user of its own: its absolute limit
// (session-config absolute-hours) counts from the visitor's sign-in at the authority, which the session keeps, and a
// sign-out takes away. That a session with an old one ends is moqui-core's session tests'.
feature('a sign-in at a site served from another server is when its session here was signed in', {
    when() {
        const saved = ec.service.passAuthority
        ec.service.passAuthority = () => ({
            names: () => true,
            call: () => ({
                result: { authenticated: true, credential: 'spec-delegation', subject: { handle: 'spec' } },
            }),
        })
        const account = () => ec.resource.script('component://mr-pass/service/pass/Account.js')
        const at = () => Number(ec.web.sessionAttributes.moquiSignedInAt || 0)
        const from = Date.now()
        try {
            return withConf('instance@node-role', 'all-in-one', () =>
                withConf('pass@backend-url', 'edge:', () => {
                    const before = at()
                    const answer = account().call(
                        'startSession',
                        { username: 'spec', password: 'spec' },
                        'PAIRED_SITE',
                    )
                    const signedIn = at()
                    account().call('endSession', {}, 'PAIRED_SITE')
                    return { before, answer, signedIn, from, after: at() }
                }),
            )
        } finally {
            ec.service.passAuthority = saved
        }
    },
    then({ before, answer, signedIn, from, after }) {
        before == 0
        answer.credential == null
        signedIn >= from && signedIn <= Date.now()
        after == 0
    },
})
