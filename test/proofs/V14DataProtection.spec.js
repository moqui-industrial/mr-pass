// OWASP ASVS 5.0.0 V14 Data Protection: PASS's proofs, each feature filed under the requirement its name starts with
// (docs/ASVS-Matrix.md, V14). They go through a PASS site in a browser, as its members do.

const ACCOUNT = (params.accountPath ?? "/account").replace(/\/+$/, "")

// The one thing PASS keeps in a browser is the composer's unsent post (Forum/Compose.qvue), which a reload or a timeout
// would lose. It is in the tab's own storage, not the browser's, and the page a sign-out lands on removes it
// (assets/pass/signed-out.js), with whatever an earlier version kept in localStorage.
// Does not prove: a session that ends by itself, whose copy waits in its tab for the same account and goes when the tab
// closes or another account opens the composer there; nor a sign-out in another tab.
feature("v5.0.0-14.3.3: an unsent post is kept in its tab only, and signing out removes it", {
    given() { needsFixtures("ClientFixtures' site PASS_HTTP and its owner john.doe") },
    when() {
        const kept = () => {
            const copies = (store) => Object.keys(store).filter((key) => key.startsWith("pass-compose:"))
            return { tab: copies(sessionStorage).map((key) => sessionStorage.getItem(key)), browser: copies(localStorage) }
        }
        const page = browser.newPage()
        page.allowProblems(/Blocked script execution in 'about:srcdoc'/)
        page.goto(`${ACCOUNT}/Login?returnTo=%2Fforum%2FCompose`)
        // another account's copy, as an earlier version left it
        page.evaluate(() => localStorage.setItem("pass-compose:someone-else:draft", '{"draft":{"body":"not theirs"}}'))
        page.locator('#PassLoginStartSession [name="username"]').fill("john.doe")
        page.locator('#PassLoginStartSession [name="password"]').fill("moqui")
        page.locator('#PassLoginStartSession [type="submit"]').click()
        page.waitFor(() => !!document.querySelector('[contenteditable="true"]'), { timeout: 20 })
        page.evaluate(() => {
            const category = document.querySelector("select")
            category.value = category.querySelector("option:nth-child(2)").value
            category.dispatchEvent(new Event("change", { bubbles: true }))
        })
        page.getByLabel("Title", { exact: true }).fill("Unsent words")
        page.locator('[contenteditable="true"]').fill("Written in this tab")
        // saved as a draft too, so the page is left without the browser asking about words not saved
        page.getByRole("button", { name: "Save draft", exact: true }).click()
        page.waitFor(() => document.body.innerText.includes("Draft saved."), { timeout: 20 })
        const writing = page.evaluate(kept)
        page.getByRole("button", { name: "Sign out", exact: true }).click()
        page.waitFor(() => document.body.innerText.includes("Sign in to continue"), { timeout: 20 })
        page.waitFor(() => document.readyState == "complete")
        return { writing, after: page.evaluate(kept) }
    },
    then({ writing, after }) {
        // the control: the words are kept while they are being written
        writing.tab.length == 1
        writing.tab[0].includes("Unsent words")
        writing.browser.length == 0
        after.tab.length == 0
        after.browser.length == 0
    },
})
