// Smithy's site walk (Dogfood DG14; plan/design-smithy.md §13, §15.8): on SmithyWalkFixtures' group walk and its
// repository walk/site, a visitor goes from the group's landing to the repository's Docs, a docs page at the tag v1.0 (the
// first guide, where main has the second), its Releases and the release, the group's Releases, the site's Search, the
// group's addons.xml (text/xml), and the redirects: the site's stored one (an old path under the mount, which is
// no name there) and a path in
// another case.
// Then at a phone's width (390 px) the group's Owner opens the settings and the scope's moderation pages, which fit. The
// rules are the server specs' (mr-pass Smithy, mr-mantle SmithySite and SmithyDocs). Run: ./moq accept mr-pass --spec SmithySiteWalk
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
feature("a visitor walks the landing, Docs at a tag, Releases, Search, addons.xml and the redirects", {
    when() {
        const page = browser.newPage({viewport: {width: 1200, height: 900}})
        page.goto("/code/walk")
        const landing = page.text()
        page.goto("/code/walk/site")
        page.getByRole("link", {name: "Docs", exact: true}).first().click()
        page.waitForURL(/\/code\/walk\/site\/-\/docs/)
        const docs = page.text()
        page.goto("/code/walk/site/-/docs/v1.0/guide.md")
        const tagged = page.text()
        page.goto("/code/walk/site/-/docs/main/guide.md")
        const atMain = page.text()
        page.goto("/code/walk/site/-/releases")
        const releases = page.text()
        page.getByRole("link", {name: "Walk site 1.0"}).first().click()
        page.waitForURL(/\/code\/walk\/site\/-\/releases\/.+/)
        const release = page.text()
        page.goto("/code/walk/-/releases")
        const groupReleases = page.text()
        page.goto("/code/-/search?q=walk")
        const search = page.text()
        const addons = page.evaluate(() =>
            fetch("/code/walk/-/addons.xml").then(response => response.text().then(text => ({type: response.headers.get("Content-Type"), text})))
        )
        page.goto("/code/old-walk-site")
        page.waitForURL("/code/walk/site")
        const stored = page.evaluate(() => location.pathname)
        page.goto("/code/Walk/Site")
        page.waitForURL("/code/walk/site")
        const cased = page.evaluate(() => location.pathname)
        page.close()
        return {landing, docs, tagged, atMain, releases, release, groupReleases, search, addons, stored, cased}
    },
    then({landing, docs, tagged, atMain, releases, release, groupReleases, search, addons, stored, cased}) {
        landing.includes("Group walk")
        landing.includes("site")
        docs.includes("Walk docs")
        tagged.includes("Walk guide v1")
        !tagged.includes("Walk guide v2")
        atMain.includes("Walk guide v2")
        releases.includes("Walk site 1.0")
        release.includes("first")
        release.includes("release of the walk")
        groupReleases.includes("Walk site 1.0")
        search.includes("walk/site")
        String(addons.type).startsWith("text/xml")
        addons.text.includes("<addons>")
        stored === "/code/walk/site"
        cased === "/code/walk/site"
    }
})
feature("at a phone's width the group's Owner opens the settings and the scope's moderation pages, which fit", {
    when() {
        const page = browser.newPage({viewport: {width: 390, height: 844}})
        page.goto("/account/Login")
        page.getByLabel("Email or username", {exact: true}).fill("pass.smithy.owner")
        page.getByLabel("Password", {exact: true}).fill("Lantern-quartz-41!")
        page.getByRole("button", {name: "Sign in", exact: true}).click()
        page.waitFor(() => !location.pathname.startsWith("/account/Login"), {timeout: 15})
        const pages = {}
        for (const path of [
            "/code/walk/-/settings",
            "/code/walk/-/settings/pipelines",
            "/code/walk/site/-/settings",
            "/code/walk/site/-/settings/branch-rules",
            "/code/walk/site/-/releases",
            "/code/walk/-/moderation",
            "/code/walk/-/moderation/Log",
            "/code/walk/-/moderation/report",
            "/code/walk/site/-/moderation/hide"
        ]) {
            const status = page.goto(path).status
            pages[path] = (status < 400 ? "" : "status " + status + " ") + (overflow(page) ? "overflows" : "fits")
        }
        page.close()
        return {pages}
    },
    then({pages}) {
        Object.entries(pages).filter(([, state]) => state !== "fits").map(([path, state]) => path + " " + state) == []
    }
})
