// OWASP ASVS 5.0.0 V3 Web Frontend Security: PASS's proofs, each feature filed under the requirement its name starts
// with (docs/ASVS-Matrix.md, V3). They go through a PASS site as its visitors do: its Account and Forum pages, and the
// authority's REST API on the same host (/rest/s1/pass/v1/sites/{site}), which a PASS page's scripts call.

// Where the site mounts the Account app: /account on the fixtures' PASS_HTTP site; a deployment that mounts it elsewhere
// passes --param accountPath=/path.
const ACCOUNT = (params.accountPath ?? "/account").replace(/\/+$/, "")
// The site's id, for the authority's API: the fixtures' PASS_HTTP, or a deployment's --param site=ID.
const SITE = params.site ?? (profile == "fixtures" ? "PASS_HTTP" : null)
const TOKEN_ERROR = "Session token is missing or is not valid"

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
// One form of a page by its id, the selected option of one of its <select>s, and the value of one of its inputs.
const formOf = (html, id) => (html.match(new RegExp(`<form[^>]*id="${id}"[\\s\\S]*?</form>`)) ?? [])[0] ?? ""
const selected = (form, name) =>
    (((form.match(new RegExp(`<select[^>]*name="${name}"[\\s\\S]*?</select>`)) ?? [])[0] ?? "")
        .match(/<option value="([^"]*)" selected/) ?? [])[1] ?? null
const inputValue = (form, name) => (form.match(new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`)) ?? [])[1] ?? null

// Puts the owner's display name back after the 3.2.2 proof, whatever happened.
let restoreName = null

// Vue's text interpolation, as the islands use it: the topic island (Forum/Topics/TopicDetail.qvue) shows each post's
// author by display name, which a member sets to anything on Settings. ClientFixtures' owner john.doe wrote the site's
// Welcome topic; the proof sets his display name to markup and a template expression, then reads the topic in a browser.
// The control: the island has drawn the posts (the server-rendered ones are gone), and the post body, HTML by intent,
// is markup in its frame.
// Does not prove: the other islands (the Shop's, Smithy's) nor the server's escaping of the same name in its own pages
// (V1.2.1); the one v-html, Smithy's composer preview, is HTML by intent.
feature("v5.0.0-3.2.2: the topic island shows a member's display name as text, never markup", {
    given() { needsFixtures("ClientFixtures' site PASS_HTTP, its owner john.doe and its Welcome topic") },
    when() {
        const probe = `pass-probe-${Date.now()}`
        const name = `<img src="/x" id="${probe}">{{7*191}}`
        const s = signIn("john.doe", "moqui")
        const profile = formOf(s.get(`${ACCOUNT}/Settings`).text, "PassSettingsStoreProfile")
        assert(profile, "Settings offers john.doe no profile form")
        const handle = inputValue(profile, "handle") || "passowner"
        const store = (displayName, expectedRevision) => s.post(`${ACCOUNT}/Settings/save`, {
            form: { formAction: "storeProfile", handle, displayName, discoverability: "public", expectedRevision },
            accept: "json",
        })
        const stored = store(name, inputValue(profile, "expectedRevision") ?? "0")
        assert(stored.status == 200, `the profile was not saved: HTTP ${stored.status} ${stored.text.slice(0, 200)}`)
        restoreName = () => store(handle, String(stored.json().profile?.revision ?? ""))
        const topic = (session().get("/forum").text.match(/href="(\/forum\/t\/[^"]+\/welcome-to-the-community)"/) ?? [])[1]
        assert(topic, "the Welcome topic is not on /forum")
        const page = browser.newPage()
        // the post body's frame is sandboxed with no scripts, and Chromium reports each script it blocks there
        page.allowProblems(/Blocked script execution in 'about:srcdoc'/)
        page.goto(topic)
        // the island has loaded the posts from the topic's state and removed the server-rendered ones
        page.waitFor(() => !document.getElementById("pass-ssr-posts") && !!document.querySelector("article[data-post-id]"))
        page.waitFor(() => !!document.querySelector("article[data-post-id] iframe")?.contentDocument?.querySelector("p"))
        const seen = page.evaluate((probe) => {
            const article = document.querySelector("article[data-post-id]")
            return {
                element: !!document.getElementById(probe),
                images: article.querySelectorAll('img[src="/x"]').length,
                text: article.innerText,
                body: article.querySelector("iframe").contentDocument.querySelector("p").textContent,
            }
        }, probe)
        return { name, seen }
    },
    then({ name, seen }) {
        // the control: the body, HTML by intent, is a paragraph in the island's frame
        seen.body == "Public server-rendered discussion."
        seen.text.includes(name)
        !seen.element
        seen.images == 0
        !seen.text.includes("1337")
    },
    cleanup() {
        if (restoreName) restoreName()
        restoreName = null
    },
})

// The Account app's forms post to the screen's save transition, which keeps the framework's session token check; the
// delivery preferences form stands for them. The value is put back after.
// Does not prove: the forms of the other PASS apps, which post to transitions with the same check, nor calls a header
// authenticates (a bearer link, a login key), which carry no session token by design.
feature("v5.0.0-3.5.1: a PASS settings form saves only with the session's anti-forgery token", {
    when() {
        const { username, password } = account()
        const s = signIn(username, password)
        const read = () => formOf(s.get(`${ACCOUNT}/Settings`).text, "PassSettingsSetPreferences")
        const form = read()
        if (!form) skip(`${username} is not a member of the site: Settings offers no delivery preferences`)
        const was = selected(form, "emailMode")
        const target = was == "Digest" ? "None" : "Digest"
        const post = (csrf, emailMode, expectedRevision) => s.post(`${ACCOUNT}/Settings/save`, {
            form: Object.assign(
                {
                    formAction: "setPreferences", emailMode, expectedRevision,
                    watchLevel: selected(form, "watchLevel") ?? "Normal",
                    digestPeriod: selected(form, "digestPeriod") ?? "daily",
                },
                /<input[^>]*name="includeOwn"[^>]*checked/.test(form) ? { includeOwn: "true" } : {},
            ),
            accept: "json",
            csrf,
        })
        const refused = post(false, target, inputValue(form, "expectedRevision"))
        const unchanged = selected(read(), "emailMode")
        const allowed = post(true, target, inputValue(form, "expectedRevision"))
        const after = read()
        if (allowed.status == 200) post(true, was, inputValue(after, "expectedRevision"))
        return { was, target, refused, unchanged, allowed, changed: selected(after, "emailMode") }
    },
    then({ was, target, refused, unchanged, allowed, changed }) {
        refused.status == 401
        refused.text.includes(TOKEN_ERROR)
        unchanged == was
        // the control: the same post with the token saves
        allowed.status == 200
        changed == target
    },
})

// A PASS page's write is a transition that takes a POST alone, so a link, an image or a typed address with the same
// parameters runs nothing (test/SourceRules.spec.js reads the declaration of every transition). The delivery preferences
// stand for the forms of a signed-in member; the anonymous sign-in form is asked too.
// Does not prove: the few GETs that write by their nature, named in docs/ASVS-Matrix.md (3.5.3): a payment provider's or a
// sign-in provider's return, a download that counts itself, a tracked link's visit.
feature("v5.0.0-3.5.3: a PASS form's action refuses a GET and changes nothing", {
    when() {
        const { username, password } = account()
        const s = signIn(username, password)
        const read = () => formOf(s.get(`${ACCOUNT}/Settings`).text, "PassSettingsSetPreferences")
        const form = read()
        if (!form) skip(`${username} is not a member of the site: Settings offers no delivery preferences`)
        const was = selected(form, "emailMode")
        const target = was == "Digest" ? "None" : "Digest"
        const fields = (emailMode, expectedRevision) => Object.assign(
            {
                formAction: "setPreferences", emailMode, expectedRevision,
                watchLevel: selected(form, "watchLevel") ?? "Normal",
                digestPeriod: selected(form, "digestPeriod") ?? "daily",
            },
            /<input[^>]*name="includeOwn"[^>]*checked/.test(form) ? { includeOwn: "true" } : {},
        )
        const asked = fields(target, inputValue(form, "expectedRevision"))
        const query = Object.entries(asked).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&")
        const refused = [
            s.get(`${ACCOUNT}/Settings/save?${query}`),
            s.get(`${ACCOUNT}/Settings/save`),
            s.head(`${ACCOUNT}/Settings/save`),
            http.get(`${ACCOUNT}/Login/save?formAction=startSession&username=nobody`),
        ].map((res) => ({ status: res.status, allow: res.header("allow") }))
        const unchanged = selected(read(), "emailMode")
        const allowed = s.post(`${ACCOUNT}/Settings/save`, { form: asked, accept: "json" })
        const after = read()
        if (allowed.status == 200)
            s.post(`${ACCOUNT}/Settings/save`, { form: fields(was, inputValue(after, "expectedRevision")), accept: "json" })
        return { was, target, refused, unchanged, allowed, changed: selected(after, "emailMode") }
    },
    then({ was, target, refused, unchanged, allowed, changed }) {
        refused.every((res) => res.status == 405 && res.allow == "POST")
        unchanged == was
        // the control: the same fields posted save
        allowed.status == 200
        changed == target
    },
})

// The authority's REST API takes a write with the session's cookie only with the session token in a header
// (mr-mantle script/PassApi.js); a cross-site form can send the cookie and the body, not the header. A draft stands for
// the writes: the one the token allows is discarded after.
// Does not prove: the account routes and a registered client's token writes, which a PASS frontend sends with its
// client secret, nor a deployment whose authority is on another host than its pages.
feature("v5.0.0-3.5.1: the authority API refuses a cookie-borne form post without the token header", {
    when() {
        if (!SITE) skip("the site's id is not known: pass --param site=ID to reach its authority API")
        const { username, password } = account()
        const s = signIn(username, password)
        const api = `/rest/s1/pass/v1/sites/${encodeURIComponent(SITE)}`
        const category = (s.get(`${api}/categories`, { accept: "json" }).json().categoryList ?? [])[0]
        if (!category) skip(`the site ${SITE} has no category ${username} can see`)
        const stamp = Date.now()
        const draft = (csrf, title) => s.post(`${api}/me/drafts`, {
            form: { mode: "topic", contactListId: category.contactListId, title, body: "<p>anti-forgery proof</p>" },
            accept: "json",
            csrf,
        })
        const refused = draft(false, `refused ${stamp}`)
        const allowed = draft(true, `allowed ${stamp}`)
        const drafts = (s.get(`${api}/me/drafts`, { accept: "json" }).json().draftList ?? []).map((d) => d.title)
        if (allowed.status == 200)
            s.delete(`${api}/me/drafts/${allowed.json().draftId}`, { params: { expectedRevision: allowed.json().revision } })
        return { stamp, refused, allowed, drafts }
    },
    then({ stamp, refused, allowed, drafts }) {
        refused.status == 403
        refused.json().code == "Unauthorized"
        !drafts.includes(`refused ${stamp}`)
        // the control: with the header the same post stores the draft
        allowed.status == 200
        drafts.includes(`allowed ${stamp}`)
    },
})

// Level 2 (P5). Where the site mounts the Forum app: /forum on the fixtures' site, else --param forumPath=/path.
const FORUM = (params.forumPath ?? "/forum").replace(/\/+$/, "")
// In the fixtures profile each session names an address of its own in 127.0.0.0/8 (X-Moqui-Test-Peer, which only the
// project's test server reads), so PASS's sign-in limit per client counts these proofs apart from the rest of the run.
const peerHeaders = () =>
    profile == "fixtures"
        ? { "X-Moqui-Test-Peer": `127.5.${1 + Math.floor(Math.random() * 254)}.${1 + Math.floor(Math.random() * 254)}` }
        : {}

// Configuration in the matrix: each site has a host of its own whose root screen refuses the framework's routes
// (root-screen@framework-routes="refuse", as runtime/conf/MoquiSitesConf.xml gives each site host), and the authority's
// REST stays on the business host. In the fixtures profile the site is ClientFixtures' PASS_HTTP on pass.sites.localhost,
// which test/MoquiConf.xml gives that rule; in the deployment profile the server named is the site's host, or the host
// --param siteHost=NAME names (sent as the Host header, for a server reached by its address).
// Does not prove: that the business apps answer on another host (a proof reaches only the host it is given), nor what a
// proxy in front serves; the session cookie is the host's alone (no Domain), so a browser sends it to no other host.
feature("v5.0.0-3.5.4: a site's own host serves its apps and none of the framework's routes", {
    when() {
        const host = params.siteHost ?? (profile == "fixtures" ? "pass.sites.localhost" : null)
        const s = session({ headers: host ? { Host: `${host}:${server.port}` } : {} })
        const page = s.get(`${ACCOUNT}/Login`)
        const refused = ["/Login", "/apps", `/rest/s1/pass/v1/sites/${encodeURIComponent(SITE ?? "none")}/site`,
            "/rest/e1/moqui.basic.Enumeration"].map((path) => ({ path, status: s.get(path).status }))
        return { page, refused }
    },
    then({ page, refused }) {
        // the control: the site's own sign-in page answers on its host
        page.status == 200
        page.text.includes('id="PassLoginStartSession"')
        page.cookies.length > 0 && page.cookies.every((cookie) => !cookie.domain)
        refused.every(({ status }) => status == 404)
    },
})

// The pages a visitor sees, an island's among them: a topic, which loads Vue's runtime build and Quasar from the site's
// own /libs (the islands are compiled on the server, so no eval); the policy has object-src 'none', so no plugin content
// runs even if markup named one. The versions are read from the libraries' own headers.
// Does not prove: a shop theme's markup (the theme check refuses scripts and plugin elements: mr-mantle ThemeAuthoring),
// nor that a visitor's browser is current.
feature("v5.0.0-3.7.1: PASS pages load only their own scripts, current Vue and Quasar, no plugins", {
    when() {
        const s = session()
        const topic = (s.get(FORUM).text.match(/href="(\/[^"]*\/t\/[^"]+)"/) ?? [])[1]
        if (!topic) skip(`no topic is listed on ${FORUM} to read an island from: --param forumPath=/path`)
        const pages = [`${ACCOUNT}/Login`, FORUM, topic].map((path) => {
            const res = s.get(path)
            return {
                path,
                status: res.status,
                csp: res.header("content-security-policy") ?? "",
                scripts: (res.text.match(/<script\b[^>]*\bsrc="[^"]*"/g) ?? []).map((tag) => tag.match(/src="([^"]*)"/)[1]),
                plugins: (res.text.match(/<(?:object|embed|applet)\b/gi) ?? []).length,
            }
        })
        const banner = (pattern) => {
            const src = pages.flatMap((p) => p.scripts).find((s) => pattern.test(s))
            return src ? s.get(src, { headers: { Range: "bytes=0-299" } }).text.slice(0, 300) : ""
        }
        return { pages, vue: banner(/\/libs\/vue\//), quasar: banner(/\/libs\/quasar\/quasar\./) }
    },
    then({ pages, vue, quasar }) {
        pages.every((p) => p.status == 200)
        pages.every((p) => /(^|;)\s*object-src 'none'/.test(p.csp) && /(^|;)\s*script-src 'self'(;|$)/.test(p.csp))
        pages.every((p) => p.plugins == 0)
        pages.every((p) => p.scripts.every((src) => src.startsWith("/") && !src.startsWith("//")))
        // the control: the topic page loads the island's scripts
        pages[2].scripts.length > 0
        /\bvue v3\.\d+\.\d+/.test(vue)
        /Quasar Framework v2\.\d+\.\d+/.test(quasar)
    },
})

// PASS's own page policy (screen/Shared/Headers.js) in a browser: the sign-in page and an island page break none of it, and
// a script of another site put in the page is refused. The script's address answers nothing: the policy refuses it first.
// Does not prove: the payment relay's page, whose policy adds the gateway it posts to.
feature("v5.0.0-3.4.3: PASS pages break none of their policy, which refuses another site's script", {
    when() {
        const topic = (session().get(FORUM).text.match(/href="(\/[^"]*\/t\/[^"]+)"/) ?? [])[1]
        const page = browser.newPage()
        // a post body's frame is sandboxed with no scripts, and Chromium reports each script it blocks there
        page.allowProblems(/Blocked script execution in 'about:srcdoc'/)
        const opened = [`${ACCOUNT}/Login`, topic ?? FORUM].map((path) => page.goto(path))
        const own = page.problems().map(String).filter((problem) => /Content Security Policy/i.test(problem))
        page.allowProblems(/evil\.invalid|Content Security Policy/i)
        const planted = page.evaluate(() => new Promise((resolve) => {
            const seen = []
            document.addEventListener("securitypolicyviolation", (event) => seen.push(`${event.effectiveDirective} ${event.blockedURI}`))
            const script = document.createElement("script")
            script.onload = () => resolve({ tried: "ran", seen })
            script.onerror = () => setTimeout(() => resolve({ tried: "refused", seen }), 0)
            script.src = "https://evil.invalid/x.js"
            document.head.appendChild(script)
        }))
        return { opened, own, planted }
    },
    then({ opened, own, planted }) {
        opened.every((res) => res.status == 200)
        opened.every((res) => {
            const policy = res.headers["content-security-policy"] ?? ""
            return policy.includes("script-src 'self';") && policy.includes("object-src 'none'") && policy.includes("base-uri 'none'")
        })
        own == []
        planted.tried == "refused"
        planted.seen.some((line) => line.startsWith("script-src") && line.includes("evil.invalid"))
    },
})

// A page of a site tells another site neither its address nor its origin (Referrer-Policy: same-origin, once, from
// screen/Shared/Headers.js), one with a token in its address included.
// Does not prove: that a theme cannot loosen it (the framework's script/theme/markup.rs tests), a tracking link's own
// no-referrer, nor the 404 of an address with no page: the framework's answer, with no link in it and the framework's headers.
feature("v5.0.0-3.4.5: a PASS page tells another site nothing of its address", {
    when() {
        const s = session()
        return {
            answers: [`${ACCOUNT}/Login`, FORUM, `${ACCOUNT}/Login?token=not-a-token`].map((path) => {
                const res = s.get(path)
                return { path, status: res.status, policy: res.headers("Referrer-Policy").join(", ") }
            }),
        }
    },
    then({ answers }) {
        answers.every((answer) => answer.status == 200)
        answers.filter((answer) => answer.policy != "same-origin").map((answer) => `${answer.path} ${answer.policy}`) == []
    },
})

// The site's sign-in form keeps a returnTo only when it is a local path (service/pass/Account.js safeReturnPath: one
// leading slash, not two, no backslash, white space or control character) and sends a visitor there after signing in;
// anything else (here a host-relative //host, the form a browser reads as another site) lands on the site's own page.
// Does not prove: a tracking link's destination (checked when saved, store#TrackingLink) nor the SSO callback (the
// client's configured one); the framework's own sign-in is the framework's proof.
feature("v5.0.0-3.7.2: PASS's sign-in follows a returnTo on the site, never one off it", {
    when() {
        const { username, password } = account()
        const signInTo = (returnTo) => {
            const s = session({ headers: peerHeaders() })
            s.get(`${ACCOUNT}/Login`, { params: { returnTo } })
            return s.post(`${ACCOUNT}/Login/save`, { form: { formAction: "startSession", username, password, returnTo } })
        }
        return { schemeless: signInTo("//evil.example/phish"), on: signInTo(`${ACCOUNT}/Settings?from=proof`) }
    },
    then({ schemeless, on }) {
        schemeless.status == 302
        !/evil\.example|\/phish/.test(schemeless.location ?? "")
        (schemeless.location ?? "").startsWith("/") && !(schemeless.location ?? "").startsWith("//")
        // the control: a local path is followed
        on.status == 302
        on.location == `${ACCOUNT}/Settings?from=proof`
    },
})

// What docs/security/Browser-Features.md says of a browser with no JavaScript, by requests that run none: the shop's forms
// take a product through the cart to the checkout, a topic shows its posts, and the composer says that it needs JavaScript.
// Does not prove: a browser that runs scripts and lacks one feature (blocked storage, no web socket, no dialog element).
feature("v5.0.0-3.7.5: without JavaScript the shop, the cart and a topic work by their forms, and the composer says it needs it", {
    when() {
        needsFixtures("the fixtures' Shop with its guide, ClientFixtures' Welcome topic and PortalFixtures' pass.portal.payer")
        const s = session({ headers: peerHeaders() })
        const member = signIn("pass.portal.payer", "Lantern-quartz-41!")
        const send = (html, action, fields) => {
            const form = Array.from(html.matchAll(/<form\b[^>]*>[^]*?<\/form>/g)).map((match) => match[0])
                .find((found) => found.includes(`action="${action}"`))
            assert(form, `no form for ${action}`)
            const own = Object.fromEntries(Array.from(form.matchAll(/<input\b[^>]*>/g)).map(([tag]) =>
                [(tag.match(/ name="([^"]*)"/) ?? [])[1], (tag.match(/ value="([^"]*)"/) ?? [])[1] ?? ""]).filter(([name]) => name))
            return s.post(action, { form: { ...own, ...fields } })
        }
        const product = s.get("/shop/products/PASS_WALK_GUIDE/walk-field-guide")
        const added = send(product.text, "/shop/Cart/add", { quantity: "1" })
        const cart = s.get("/shop/Cart").text
        send(cart, "/shop/Cart/update", { quantity: "3" })
        const changed = s.get("/shop/Cart").text
        const begun = send(changed, "/shop/Checkout/begin", {})
        const topic = (s.get(FORUM).text.match(/href="(\/[^"]*\/t\/[^"]+)"/) ?? [])[1]
        return { added, cart, changed, begun, checkout: s.get("/shop/Checkout").text, topic: s.get(topic).text, compose: member.get(`${FORUM}/Compose`).text }
    },
    then({ added, cart, changed, begun, checkout, topic, compose }) {
        added.status == 302
        cart.includes("Walk field guide") && cart.includes("$15.00")
        changed.includes("$45.00")
        begun.status == 302 && begun.location.endsWith("/shop/Checkout")
        // each step of the checkout is a form
        /<form method="post"[^>]*action="\/shop\/Checkout\//.test(checkout)
        /<div id="pass-ssr-posts">[^]*<article/.test(topic)
        /<noscript>[^]*JavaScript is required to compose[^]*<\/noscript>/.test(compose)
    },
})

// The notice before a link leaves for another site (webapp-list/webapp[webroot]@leave-notice). It is off as shipped, so the
// proof puts its script (assets/pass/leave-notice.js) on the sign-in page as LeaveNotice.js does with the setting on. The other
// site is the same server by another name, localhost.
// Does not prove: that the setting puts the script on the pages (in-process, Shop/ShopThemes), nor an address that a page's
// own script opens or a form is posted to.
feature("v5.0.0-3.7.3: with the notice on, a PASS page asks before a link leaves for another site, by the mouse and the keyboard", {
    when() {
        needsFixtures("the fixtures' server, by its two names 127.0.0.1 and localhost")
        const page = browser.newPage()
        // the frame is sandboxed with no scripts, as a post's is, and Chromium reports that
        page.allowProblems(/Blocked script execution in 'about:srcdoc'/)
        page.goto(`${ACCOUNT}/Login`)
        const other = page.evaluate(() => new Promise((resolve) => {
            const other = location.origin.replace("127.0.0.1", "localhost")
            const links = `<a id="out" href="${other}/assets/pass/folder.svg">out</a> <a id="own" href="#stayed">own</a>`
            document.getElementById("main").insertAdjacentHTML("afterbegin", links)
            const script = document.createElement("script")
            script.src = "/assets/pass/leave-notice.js"
            script.dataset.title = "Leave <b>this</b> site?"
            script.onload = () => {
                // a frame of the page's own that shows a post
                const frame = document.createElement("iframe")
                frame.setAttribute("sandbox", "allow-same-origin allow-popups")
                frame.onload = () => resolve(other)
                frame.srcdoc = links
                document.getElementById("main").append(frame)
            }
            document.head.append(script)
        }))
        // a link of the page, then one in the frame: what was asked, and where the page is
        const [own, inFrame] = page.evaluate(() => {
            const asked = () => document.querySelector("dialog[open] p")?.textContent ?? null
            document.getElementById("own").click()
            const own = { asked: asked(), at: location.hash }
            document.querySelector("iframe").contentDocument.getElementById("out").click()
            const inFrame = asked()
            document.getElementById("PassLeaveStay").click()
            document.getElementById("out").focus()
            return [own, inFrame]
        })
        const asked = () => page.evaluate(() => ({
            title: document.querySelector("dialog[open] h2")?.textContent,
            text: document.querySelector("dialog[open] p")?.textContent,
            focus: document.activeElement.textContent,
            host: location.hostname,
        }))
        const opened = () => page.waitFor(() => !!document.querySelector("dialog[open] p"))
        page.keyboard.press("Enter")
        opened()
        const byKey = asked()
        page.keyboard.press("Escape")
        const stayed = asked()
        page.click("#out")
        opened()
        const byMouse = asked()
        page.click("#PassLeaveOpen")
        page.waitForURL(/localhost/)
        return { host: other.replace(/^https?:\/\//, ""), other, own, byKey, stayed, inFrame, byMouse, left: page.url() }
    },
    then({ host, other, own, byKey, stayed, inFrame, byMouse, left }) {
        // the controls: a link on the site is followed as ever, and one off it once the visitor says so
        own.asked == null && own.at == "#stayed"
        ;[inFrame, byKey.text, byMouse.text].every((text) => text?.includes(host))
        // its words are text, and the focus is on the answer that stays
        byKey.title == "Leave <b>this</b> site?" && byKey.focus == "Stay"
        // Escape stays, on the page and at the link
        stayed.text == null && stayed.host == "127.0.0.1" && stayed.focus == "out"
        left == other + "/assets/pass/folder.svg"
    },
})

// Shop's theme preview (screen/Shop/ShopPreview.js): Commerce's theme editor frames a draft's preview from the preview
// host and talks to it through a MessageChannel port it sends with the nonce of the frame's URL. The preview's script takes
// the first message whose source is its parent window, whose origin is one of pass@preview-frame-origins (the BOSS
// origins), and that is an object of type moqui-theme-preview with that nonce and a port; it answers ready on that port.
// The fixture is ShopWalkFixtures' preview of PASS_HTTP's store on preview.pass-http.localhost, whose token is known; the
// test conf's frame origins are http://localhost:* and http://127.0.0.1:*. The editor here is a page on localhost
// (robots.txt: the framework's policy there limits no frame or script source, so only the preview's rules decide). Its
// frame gets the malformed messages first and the well-formed one last: as only the first message taken is answered, the
// ready shows the earlier ones were dropped. Another window is this page writing to a preview framed by a frame of its own;
// another origin is a sandboxed frame of the page (an opaque origin) that frames a preview and writes to it as its parent.
// Does not prove: the origin check on its own, since the preview's frame-ancestors (the same origins) refuses a frame
// under another origin before its script runs, nor Commerce's editor, whose side mr-boss's acceptance ThemeEditorWalk
// walks; in a deployment a preview is a staff capability of twenty minutes, so this is the project's run.
const PREVIEW_HOST = "preview.pass-http.localhost"
const PREVIEW_TOKEN = "PassProofPreviewToken".padEnd(40, "0")
feature("v5.0.0-3.5.5: the theme preview drops every message but its editor's well-formed one", {
    given() { needsFixtures(`ShopWalkFixtures' theme preview on ${PREVIEW_HOST}`) },
    when() {
        const preview = `http://${PREVIEW_HOST}:${server.port}/preview/${PREVIEW_TOKEN}`
        const page = browser.newPage()
        // the sandboxed frame's preview is refused by the preview's frame-ancestors, which Chromium reports
        page.allowProblems(/ERR_BLOCKED_BY_RESPONSE|violates the following Content Security Policy directive: "frame-ancestors/)
        page.goto(`http://localhost:${server.port}/robots.txt`)
        return page.evaluate(([url, nonce]) => new Promise((resolve) => {
            const answers = {}
            let foreign = null
            const channel = (name) => {
                const c = new MessageChannel()
                c.port1.onmessage = (m) => { answers[name] = (m.data && m.data.type) || "answer" }
                return c.port2
            }
            const frameIn = (doc, src) => new Promise((loaded) => {
                const f = doc.createElement("iframe")
                f.onload = () => loaded(f)
                f.src = src
                doc.body.appendChild(f)
            })
            // another origin: a sandboxed frame frames the preview, writes to it as its parent and tells this page the answer
            window.addEventListener("message", (e) => { if (e.data && e.data.proof === "sandboxed") foreign = e.data })
            const sandboxed = document.createElement("iframe")
            sandboxed.sandbox = "allow-scripts"
            sandboxed.srcdoc = "<body><script>const f=document.createElement('iframe');f.onload=()=>{const c=new MessageChannel();let answered=null;" +
                "c.port1.onmessage=(m)=>{answered=(m.data&&m.data.type)||'answer'};f.contentWindow.postMessage({type:'moqui-theme-preview',nonce:" +
                JSON.stringify(nonce) + "},'*',[c.port2]);setTimeout(()=>parent.postMessage({proof:'sandboxed',loaded:true,answered},'*'),80)};f.src=" +
                JSON.stringify(`${url}?n=${nonce}`) + ";document.body.appendChild(f)</script></body>"
            document.body.appendChild(sandboxed)
            // a frame of this page, and one inside another frame of this page: this window is not that one's parent
            const holder = document.createElement("iframe")
            document.body.appendChild(holder)
            Promise.all([frameIn(document, `${url}?n=${nonce}`), frameIn(holder.contentDocument, `${url}?n=${nonce}`)]).then(([own, nested]) => {
                const w = own.contentWindow
                w.postMessage({ type: "moqui-theme-preview", nonce: `${nonce}x` }, "*", [channel("wrongNonce")])
                w.postMessage({ type: "moqui-theme-select", nonce }, "*", [channel("wrongType")])
                w.postMessage(`moqui-theme-preview ${nonce}`, "*", [channel("notAnObject")])
                w.postMessage({ type: "moqui-theme-preview" }, "*", [channel("noNonce")])
                nested.contentWindow.postMessage({ type: "moqui-theme-preview", nonce }, "*", [channel("otherWindow")])
                w.postMessage({ type: "moqui-theme-preview", nonce }, "*", [channel("editor")])
                const started = Date.now()
                const wait = () =>
                    (answers.editor && foreign) || Date.now() - started > 3000
                        ? setTimeout(() => resolve({ answers, foreign }), 80)
                        : setTimeout(wait, 5)
                wait()
            })
        }), [preview, `proof${Date.now()}`])
    },
    then({ answers, foreign }) {
        // the control: the editor's well-formed message, from the frame's parent, is answered
        answers.editor == "ready"
        Object.keys(answers).length == 1
        // the sandboxed frame's preview was framed and written to, and nothing answered
        foreign.loaded
        foreign.answered == null
    },
})
