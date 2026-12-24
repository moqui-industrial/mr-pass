// Smithy's pipeline walk (Dogfood DG14; plan/design-smithy.md §10): on SmithyWalkFixtures' walk/guide, whose main requires
// the check ci/check/unit, a Maintainer opens the merge request whose check failed: the merge box names the check as not
// passed, and its run links to the run's page, the failed job's log and its failed test, which opens the file at its line.
// The merge request whose check passed has no such blocker. Then at a phone's width (390 px) the run's and the job's
// pages and the merge box fit. The rules are the server specs' (mr-mantle SmithyPipelines, mr-pass SmithyReview). Run:
// ./moq accept mr-pass --spec SmithyPipelineWalk
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
// The Maintainer's one page, signed in at its first use and shared by the features: a sign-in counts per user name (10 in ten
// minutes) and per address (20), and every browser page of the whole suite comes from 127.0.0.1 (the framework's
// public/Account.js).
let walker = null
let signedIn = false
function walkerPage(width, height) {
    walker.setViewport(width, height)
    if (!signedIn) {
        walker.goto("/account/Login")
        walker.getByLabel("Email or username", {exact: true}).fill("pass.smithy.walker")
        walker.getByLabel("Password", {exact: true}).fill("Lantern-quartz-41!")
        walker.getByRole("button", {name: "Sign in", exact: true}).click()
        walker.waitFor(() => !location.pathname.startsWith("/account/Login"), {timeout: 15})
        signedIn = true
    }
    return walker
}
spec({
    setupSpec() {
        // a page opened in a feature closes with it
        walker = browser.newPage()
    }
})
feature("a failed required check blocks the merge box, and its run, job log and failed test are a click away; a passed one does not block", {
    when() {
        const page = walkerPage(1200, 900)
        page.goto("/code/walk/guide/-/merge-requests")
        page.getByRole("link", {name: "Walk walk-red", exact: true}).click()
        page.waitForURL(/\/code\/walk\/guide\/-\/merge-requests\/[0-9]+$/)
        const red = {
            blockers: page.evaluate(() => document.querySelector("#SmithyMergeBlockers")?.textContent || ""),
            checks: page.evaluate(() => document.querySelector("#SmithyChecksRuns")?.textContent || ""),
            form: page.evaluate(() => !!document.querySelector("#SmithyMerge"))
        }
        page.locator("#SmithyChecksRuns").getByRole("link", {name: "#901 check"}).click()
        page.waitForURL("/code/walk/guide/-/pipelines/901")
        const run = page.text()
        page.getByRole("link", {name: "unit", exact: true}).first().click()
        page.waitForURL(/\/code\/walk\/guide\/-\/pipelines\/901\/jobs\/PASS_SW_JOB901$/)
        const job = page.text()
        page.getByRole("link", {name: "src/hello.txt:1"}).click()
        page.waitForURL(/\/code\/walk\/guide\/-\/blob\/[0-9a-f]{40}\/src\/hello\.txt#L1$/)
        const file = page.text()
        page.goto("/code/walk/guide/-/merge-requests")
        page.getByRole("link", {name: "Walk walk-green", exact: true}).click()
        page.waitForURL(/\/code\/walk\/guide\/-\/merge-requests\/[0-9]+$/)
        const green = {
            blockers: page.evaluate(() => document.querySelector("#SmithyMergeBlockers")?.textContent || ""),
            form: page.evaluate(() => !!document.querySelector("#SmithyMerge")),
            text: page.text()
        }
        return {red, run, job, file, green}
    },
    then({red, run, job, file, green}) {
        red.blockers.includes("ci/check/unit")
        red.form
        red.checks.includes("#901 check")
        run.includes("check")
        run.includes("unit")
        job.includes("FAIL greets the walker")
        job.includes("greets the walker")
        file.includes("hello walker")
        green.blockers === ""
        green.form
        green.text.includes("ci/check/unit")
    }
})
feature("at a phone's width the run's page, the job's log and the merge box fit", {
    when() {
        const page = walkerPage(390, 844)
        const fits = {}
        for (const [name, path] of [
            ["run", "/code/walk/guide/-/pipelines/901"],
            ["job", "/code/walk/guide/-/pipelines/901/jobs/PASS_SW_JOB901"],
            ["list", "/code/walk/guide/-/pipelines"]
        ]) {
            page.goto(path)
            fits[name] = !overflow(page)
        }
        page.goto("/code/walk/guide/-/merge-requests")
        page.getByRole("link", {name: "Walk walk-red", exact: true}).click()
        page.waitForURL(/\/code\/walk\/guide\/-\/merge-requests\/[0-9]+$/)
        fits.merge = !overflow(page)
        const box = page.evaluate(() => !!document.querySelector("#SmithyMergeBox"))
        return {fits, box}
    },
    then({fits, box}) {
        fits == {run: true, job: true, list: true, merge: true}
        box
    }
})
