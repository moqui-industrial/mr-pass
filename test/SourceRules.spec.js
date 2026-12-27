// OWASP ASVS 5.0.0, PASS's in-process proofs of rules that only a reading of its code shows, and of its test services
// (docs/ASVS-Matrix.md, V1, V5 and V15): the scripts of mr-pass (service/, screen/, script/: its .js and .qvue files) and of the Mantle services PASS's operations
// reach (mr-mantle script/ and service/mantle/ forum, smithy, public, product, order, party, request, account and
// marketing, the packages of every service service/pass/Schema.js and SmithySchema.js name). Each file is read once.
const ROOTS = [
    'component://mr-pass/service',
    'component://mr-pass/screen',
    'component://mr-pass/script',
    'component://mr-mantle/script',
    ...['forum', 'smithy', 'public', 'product', 'order', 'party', 'request', 'account', 'marketing'].map(
        (dir) => 'component://mr-mantle/service/mantle/' + dir,
    ),
]
let sources = null
const read = () => {
    if (sources) return sources
    sources = []
    const walk = (ref, path) => {
        for (const entry of Array.from(ref.getDirectoryEntries())) {
            const name = path + '/' + entry.getFileName()
            if (entry.isDirectory()) walk(entry, name)
            else if (/\.(?:js|qvue)$/.test(name)) sources.push({ path: name, text: entry.getText() })
        }
    }
    for (const root of ROOTS) walk(ec.resource.getLocationReference(root), root.replace('component://', ''))
    return sources
}
const lineOf = (text, index) => text.slice(0, index).split('\n').length

// v5.0.0-4.1.1: an answer PASS writes itself as text, XML or a script names its charset where the type is written. JSON has none
// to name (it is UTF-8). A rendered page, an error and a file are the framework's.
// The control: the reader finds each way such a type is written.
// Does not prove: a member's own file, sent with the type it was uploaded as; nor a type put together from parts.
const WRITTEN = /(?:setContentType\(|contentType:)\s*(["'])((?:text\/|application\/(?:[\w.-]+\+)?xml|application\/(?:x-)?javascript)[^"']*)\1/g
const bare = (text) =>
    Array.from(text.matchAll(WRITTEN)).filter(([all, , type]) => !/charset=/i.test(type) && (all.startsWith('set') || /xml/.test(type)))
feature('v5.0.0-4.1.1: a text or XML answer that PASS writes itself names its charset', {
    when() {
        const found = []
        let written = 0
        const look = (path, text) => {
            written += Array.from(text.matchAll(WRITTEN)).length
            for (const match of bare(text)) found.push(path + ':' + lineOf(text, match.index) + ' ' + match[2])
        }
        for (const { path, text } of read()) look(path, text)
        const screens = (ref) => {
            for (const entry of Array.from(ref.getDirectoryEntries()))
                if (entry.isDirectory()) screens(entry)
                else if (entry.getFileName().endsWith('.xml')) look(entry.getFileName(), entry.getText())
        }
        screens(ec.resource.getLocationReference('component://mr-pass/screen'))
        return {
            found,
            written,
            control: ["response.setContentType('text/html')", 'r.setContentType("application/rss+xml")', "{contentType: 'application/xml', body}"].map(
                (text) => bare(text).length,
            ),
            named: bare("response.setContentType('text/html; charset=UTF-8')").length,
        }
    },
    then({ found, written, control, named }) {
        found.join('\n') == ''
        written > 40
        control == [1, 1, 1]
        named == 0
    },
})

// v5.0.0-15.3.5: JavaScript's == and != convert their operands' types before comparing ('0' == 0, [x] == 'x'); PASS's
// scripts compare with === and !== only, but against null, where == null is the one comparison that also takes
// undefined, by intent. An occurrence is named by its file and line. The scope is the matrix row's: mr-pass's scripts and
// Mantle's PASS packages (script/, forum, smithy, public), where PASS's own logic is.
// Does not prove: the other Mantle packages a PASS operation reaches (Shop's, Billing's, Support's, Sales' and
// Marketing's services; account/InvoiceMatch.js has one numeric compare() == 0), the .html.fancy templates' conditions,
// which choose what a page shows (a selected option, a plural), nor the XML actions' few conditions
// (SupportCaseServices.xml, ThemeServices.xml); an input's type is the operation schema's field check and each service's
// own (Number(), String()).
const STRICT_SCOPE = /^mr-pass\/|^mr-mantle\/script\/|^mr-mantle\/service\/mantle\/(?:forum|smithy|public)\//
feature("v5.0.0-15.3.5: PASS's scripts compare strictly: no loose == or != but against null", {
    when() {
        const loose = []
        let bytes = 0
        for (const { path, text } of read().filter(({ path }) => STRICT_SCOPE.test(path))) {
            bytes += text.length
            for (const op of ['==', '!=']) {
                for (let at = text.indexOf(op); at >= 0; at = text.indexOf(op, at + 2)) {
                    // === and !== are strict; <=, >= and => are no equality
                    if ('=!<>'.includes(text[at - 1] || ' ') || text[at + 2] === '=') continue
                    // an entity condition's operator, written as a string ("!=")
                    if (`"'`.includes(text[at - 1] || ' ') && text[at + 2] === text[at - 1]) continue
                    if (/\bnull\s*$/.test(text.slice(Math.max(0, at - 12), at)) || /^\s*null\b/.test(text.slice(at + 2, at + 14)))
                        continue
                    loose.push(path + ':' + lineOf(text, at) + ' ' + text.slice(Math.max(0, at - 30), at + 30).trim())
                }
            }
        }
        return { files: read().filter(({ path }) => STRICT_SCOPE.test(path)).length, bytes, loose }
    },
    then({ files, bytes, loose }) {
        // the control: the scan read the scripts
        files > 60
        bytes > 2000000
        loose.length === 0
    },
})

// v5.0.0-5.2.3: PASS expands no archive a visitor sends: of the scripts above only two unpack one, the Forum import's
// stage#Import (an operator's Discourse backup, from pass@import-dir only: mr-pass Import "an operator registers a
// checksummed archive from the import directory only") and the theme package import of Commerce's staff, which passes
// its own bounds (the package's byte and file limits) and is no PASS operation. A visitor's upload is stored as it came
// (Forum.js stageAttachment), and an image's thumbnail is decoded, not unpacked.
// Does not prove: limits checked before the operator's archive is unpacked: stage#Import passes none, so the framework's
// apply while unpacking (4 GiB and 1,000,000 entries, script/host/archive.rs, the framework's 5.2.3 Gap).
feature("v5.0.0-5.2.3: PASS unpacks no archive a visitor sends, only an operator's import", {
    when() {
        const unpacking = read()
            .filter(({ text }) => ['extractArchive(', 'gunzip(', 'unzip(', 'readZip(', 'extractZip('].some((call) => text.includes(call)))
            .map(({ path }) => path)
        const theme = read().find(({ path }) => path.endsWith('/ThemeAuthoring.js'))?.text ?? ''
        const schemas = read()
            .filter(({ path }) => /mr-pass\/service\/pass\/(?:Smithy)?Schema\.js$/.test(path))
            .map(({ text }) => text)
            .join('\n')
        return {
            unpacking,
            themeBounded: /extractArchive\([^{}]{0,80}\{\s*maxBytes:[^}]*maxEntries:/.test(theme),
            themeImportOperation: /ThemeServices\.import#/.test(schemas),
            importOperation: /ImportServices\.stage#Import/.test(schemas),
        }
    },
    then({ unpacking, themeBounded, themeImportOperation, importOperation }) {
        unpacking.length === 2
        unpacking.some((path) => path.endsWith('mr-mantle/service/mantle/forum/ForumImport.js'))
        unpacking.some((path) => path.endsWith('mr-mantle/service/mantle/public/ThemeAuthoring.js'))
        themeBounded
        !themeImportOperation
        // the control: the scan sees the operator import's operation in PASS's schema
        importOperation
    },
})

// v5.0.0-15.2.3: the two services PASS ships for its own tests (service/pass/test/: the test scanner and the test
// classifier) load with the component, and answer nothing unless pass@test-scanner is true, which only a test conf sets:
// a deployment that named one by mistake gets an error, so no file counts as scanned and no post as classified.
// Does not prove: Mantle's test payment gateways and test orders, refused on a production instance (mr-mantle
// GatewayConnections and OrderBulk).
feature("v5.0.0-15.2.3: PASS's test scanner and classifier refuse unless the test setting is on", {
    when() {
        const tried = (name, parameters) => {
            try {
                return ec.service.sync().throwOnError(true).name(name).parameters(parameters).call()
            } catch (error) {
                ec.message.clearErrors()
                return { error: String(error.message) }
            }
        }
        const both = () => ({
            scan: tried('pass.test.MediaServices.scan#File', { location: 'runtime://tmp/none', mimeType: 'image/png' }),
            classify: tried('pass.test.ClassifierServices.classify#Post', { siteId: 'x', postId: 'x', revision: 1, text: 'fine' }),
        })
        return { off: withConf('pass@test-scanner', 'false', both), on: both() }
    },
    then({ off, on }) {
        off.scan.error.includes('Test scanner is disabled')
        off.classify.error.includes('Test classifier is disabled')
        // the control: with the setting, as this test conf has it, both answer
        on.scan.clean === true
        on.classify.decision === 'ok'
    },
})

// v5.0.0-1.3.12: a pattern made of a visitor's or a repository's text runs in the framework's linear matcher
// (StringUtilities.regexTest), never as a RegExp, which goes back over the text for each way to match it: the branch
// rules of the GitHub-style API (mr-pass script/SmithyApi.js glob), a repository's .gitattributes (mr-mantle SmithyReviews.js
// lfsTracked), a forum's content rules (ForumModeration.js). Each RegExp a script still builds is named below with what it
// is built of; and no written pattern repeats a group that is itself one repetition, (a+)+, which has no bound.
// The control: the reader finds such a group, and a glob made to go back over its text answers at once.
// Does not prove: a written pattern whose time grows with the square of its text; texts have length limits.
const BUILT = [
    // fixed words, or one word escaped
    'smithy/SmithySite.js', 'party/MessageDeliveries.js', 'forum/ForumModeration.js', 'forum/ForumCore.js', 'public/ThemeAuthoring.js',
    'request/Knowledge.js', 'Shop/ShopCheckout.js', 'Sales/Sales.js', 'Support/Support.js', 'Marketing/Marketing.js',
    // an import format's grouping and decimal marks, escaped
    'product/CatalogImport.js',
]
const REPEATED = /\((?:\?:)?(?:\\.|\[[^\]\n]{1,60}\]|[\w.])[*+]\)[*+]/
feature("v5.0.0-1.3.12: no pattern of a visitor's or a repository's text backtracks", {
    when() {
        const built = read().filter(({ text }) => text.includes('new RegExp(')).map(({ path }) => path)
        const repeated = read().filter(({ text }) => REPEATED.test(text)).map(({ path }) => path)
        const { glob } = ec.resource.script('component://mr-pass/script/SmithyApi.js')
        const from = Date.now()
        const slow = glob('*a'.repeat(40) + 'b', 'a'.repeat(250))
        return {
            built: built.filter((path) => !BUILT.some((end) => path.endsWith(end))),
            repeated,
            found: REPEATED.test('/^(\\w+)+$/'),
            slow,
            millis: Date.now() - from,
            globs: [glob('release/*', 'release/1.2'), glob('main', 'main'), glob('v?', 'v1'), glob('*'.repeat(2000), 'main')],
        }
    },
    then({ built, repeated, found, slow, millis, globs }) {
        built.join('\n') == ''
        repeated.join('\n') == ''
        slow === false
        millis < 1000
        // the control
        found
        globs == [true, true, false, false]
    },
})

// v5.0.0-3.5.3 and v5.0.0-4.1.4: every transition of PASS's screens names the one HTTP method it takes, and what a GET
// reaches (a transition that takes one, and a page's own actions as it is loaded) calls no operation or service of a writing
// verb, runs no job, registers nothing to run at the commit and writes no record, itself or in the function of a script it
// calls. The few that write on a GET by their nature are named here, each with why (docs/ASVS-Matrix.md, 3.5.3).
// The controls: the reader finds an undeclared transition, and a GET and a page that write in each of those ways, in a
// screen made for it, and each name below is still such a call.
// Does not prove: a write two functions deep, or in a service whose verb reads; an operation named by a variable; nor a
// .html.fancy template's own calls. V3WebFrontend's and V4ApiWebService's proofs ask the server.
const WRITES_ON_GET = {
    // the card provider sends the payer's browser back; the authority asks the provider for the signed-in account's own cards
    'Shop/PaymentMethods.xml#return': ['finishPaymentMethodSetup'],
    // the authority's sign-in hands the browser back: the session becomes the account's, by its own state and handoffId
    'Account/Sso.xml': ['rotateSession'],
    // a tracked link's visit (?tc=), counted
    'Marketing/Page.xml': ['recordTrackingEvent'],
    // a link that saves a file: a capability of ten minutes for a grant the buyer holds, and the download counted
    'Shop/Downloads.xml#file': ['issueDownload'],
}
const READING = /^(?:find|get|search|preview|quote|count|resolve|list|check|download|validate|compare)$/
const RECORDS =
    /<(entity-(?:create|update|delete|store|set|delete-by-condition))\b|\.(createOrUpdate|deleteAll|create|store|update|delete)\(\)|\.(updateAll)\(|\.service\s*\.(job|special)\(|\.(rotateSession)\(/g
const PAGE = /<(actions|pre-actions|always-actions|row-actions)>([\s\S]*?)<\/\1>/g
const TRANSITION = /<transition\s((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/transition>)/g
// what a page runs as it is loaded
const pageOf = (path, xml) => ({
    key: path,
    body: Array.from(xml.replace(/<!--[\s\S]*?-->/g, '').replace(TRANSITION, '').matchAll(PAGE))
        .map(([, , body]) => body)
        .join('\n'),
})
const declarations = (path, xml) =>
    Array.from(
        xml.replace(/<!--[\s\S]*?-->/g, '').matchAll(TRANSITION),
    ).map(([, attributes, body]) => ({
        key: path + '#' + /\bname="([^"]*)"/.exec(attributes)?.[1],
        method: /\bmethod="([^"]*)"/.exec(attributes)?.[1] ?? null,
        body: body || '',
    }))
// the body of a top level function of a screen script, by its name
const functionOf = (location, name) => {
    const text = sources.find(({ path }) => path === location.replace('component://', ''))?.text || ''
    const at = text.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm'))
    return at < 0 ? '' : text.slice(at).split(/\n(?=(?:async )?function |const |\/\*|;?\(\{)/)[0]
}
feature('v5.0.0-3.5.3 and v5.0.0-4.1.4: each PASS transition declares its method and a GET writes nothing', {
    when() {
        read()
        const operations = Object.assign(
            {},
            ec.resource.script('component://mr-pass/service/pass/Schema.js'),
            ec.resource.script('component://mr-pass/service/pass/SmithySchema.js'),
        )
        const verbOf = (service) => String(service).split('.').pop().split('#')[0]
        // a transition's operation is any it names; a page also names those its forms post, so only the ones it calls count
        const CALLED = /\b(?:attempt|call|invoke|ask|post|run)\(\s*["'](\w+)["']|\boperation:\s*["'](\w+)["']/g
        const writesOf = ({ key, body }) => {
            const names = key.includes('#') ? /["'](\w+)["']/g : CALLED
            const texts = [body]
            for (const [, location, rest] of body.matchAll(/ec\.resource\.script\(\s*'(component:\/\/[^']+)'\s*\)\s*\.([^;\n]*)/g)) {
                const called = /^(\w+)\(/.exec(rest)?.[1]
                // act(context, 'name') runs the action of that name
                texts.push(functionOf(location, called === 'act' ? /'(\w+)'\s*\)/.exec(rest)?.[1] : called))
            }
            for (const [, module, location] of body.matchAll(/(\w+)\s*=\s*ec\.resource\.script\(\s*'(component:\/\/[^']+)'\s*\)(?!\s*\.)/g))
                for (const [, called] of body.matchAll(new RegExp('\\b' + module + '\\.(\\w+)\\(', 'g'))) texts.push(functionOf(location, called))
            const found = new Set()
            for (const text of texts) {
                for (const [, one, other] of text.matchAll(names)) {
                    const name = one || other
                    if (Object.hasOwn(operations, name) && operations[name]?.service && !READING.test(verbOf(operations[name].service)))
                        found.add(name)
                }
                for (const [, service] of text.matchAll(/["']([\w.]+#[\w.]+)["']/g))
                    if (service !== 'pass.Facade.call#Operation' && !READING.test(verbOf(service))) found.add(service)
                for (const [, ...kinds] of text.matchAll(RECORDS)) found.add(kinds.find((kind) => kind))
            }
            return Array.from(found).sort()
        }
        const all = []
        const pages = []
        const included = []
        const walk = (ref, path) => {
            for (const entry of Array.from(ref.getDirectoryEntries())) {
                const name = path + entry.getFileName()
                if (entry.isDirectory()) walk(entry, name + '/')
                else if (name.endsWith('.xml')) {
                    all.push(...declarations(name, entry.getText()))
                    pages.push(pageOf(name, entry.getText()))
                    if (entry.getText().includes('<transition-include')) included.push(name)
                }
            }
        }
        walk(ec.resource.getLocationReference('component://mr-pass/screen'), '')
        const gets = all.filter(({ method }) => method === 'get' || method === 'any')
        const writing = Object.fromEntries(gets.concat(pages).map((one) => [one.key, writesOf(one)]).filter(([, writes]) => writes.length))
        const [bare, bad] = declarations(
            'x',
            `<transition name="a"><default-response type="none"/></transition><transition name="b" method="get"><actions><script>
            call('createSite')</script></actions><default-response type="none"/></transition>`,
        )
        const page = pageOf(
            'y',
            `<screen><transition name="a" method="post"><actions><script>call('createSite')</script></actions></transition>
            <actions><script>form('storePolicy'); portal.attempt('createSite'); ec.service.job('a').run(); row.update()</script>
            <entity-delete value-field="row"/></actions></screen>`,
        )
        return { count: all.length, included, undeclared: all.filter(({ method }) => !method).map(({ key }) => key), writing, bare, bad: writesOf(bad), page: writesOf(page) }
    },
    then({ count, included, undeclared, writing, bare, bad, page }) {
        count > 200
        // PASS takes no transition of another component's screen, which this reader would not follow
        included.length === 0
        undeclared.length === 0
        JSON.stringify(Object.entries(writing).sort()) === JSON.stringify(Object.entries(WRITES_ON_GET).sort())
        bare.method === null
        bad.join() === 'createSite'
        page.join() === 'createSite,entity-delete,job,update'
    },
})

// v5.0.0-14.2.1: the session's anti-forgery token goes in a form's body or a request's header, never in an address, which
// logs and the browser's history keep: no source of a PASS screen writes one into an address, or into a form that is not a POST.
// Nor does a page's script post to an address with its page's query: the server refuses a write with a parameter there.
// The control: the reader finds each way.
// Does not prove: an address put together from the names of a map.
const TOKEN_IN_ADDRESS =
    /[?&]moquiSessionToken=|<form(?=[\s>])(?![^>]*\bmethod=["']post["'])[^>]*>(?:(?!<\/form>)[\s\S])*?moquiSessionToken/g
const POST_WITH_QUERY = /fetch\(\s*[^,;]*location\.search[^,;]*,\s*\{\s*method:\s*["']POST/g
feature("v5.0.0-14.2.1: no PASS screen puts the session's token in an address", {
    when() {
        const found = []
        let holding = 0
        const walk = (ref, path) => {
            for (const entry of Array.from(ref.getDirectoryEntries())) {
                const name = path + entry.getFileName()
                if (entry.isDirectory()) walk(entry, name + '/')
                else if (/\.(?:xml|js|qvue|fancy)$/.test(name)) {
                    const text = entry.getText()
                    if (!text.includes('moquiSessionToken')) continue
                    holding++
                    for (const pattern of [TOKEN_IN_ADDRESS, POST_WITH_QUERY])
                        for (const match of text.matchAll(pattern)) found.push(name + ':' + lineOf(text, match.index))
                }
            }
        }
        walk(ec.resource.getLocationReference('component://mr-pass/screen'), '')
        return {
            found,
            holding,
            made: [
                "'/a?b=1&moquiSessionToken=' + token",
                '<form action="/a"><input name="moquiSessionToken"></form>',
                '<form method="post" action="/a"><input name="moquiSessionToken"></form>',
            ].map((text) => Array.from(text.matchAll(TOKEN_IN_ADDRESS)).length),
            posts: [
                "fetch(\n  this.base + '/read' + location.search,\n  {\n    method: 'POST',",
                "fetch(this.base + '/state' + location.search, { headers",
            ].map((text) => Array.from(text.matchAll(POST_WITH_QUERY)).length),
        }
    },
    then({ found, holding, made, posts }) {
        posts.join() === '1,0'
        found.join('\n') == ''
        holding > 30
        made.join() === '1,1,0'
    },
})
