// OWASP ASVS 5.0.0 V14 Data Protection: PASS's proofs, each feature filed under the requirement its name starts with
// (docs/ASVS-Matrix.md, V14). They go through a PASS site in a browser, as its members do.

const ACCOUNT = (params.accountPath ?? "/account").replace(/\/+$/, "")

// The one thing PASS keeps in a browser is the composer's unsent post (Forum/Compose.qvue), which a reload or a timeout
// would lose. It is in the tab's own storage, not the browser's, and the page a sign-out lands on removes it
// (assets/pass/signed-out.js), with whatever an earlier version kept in localStorage.
// A session that ends by itself leaves the copy in its tab for the same account.
// Does not prove: that another account's copy goes when the composer is opened, but for the one an older version left; nor a
// sign-out in another tab.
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
        // the forms are filled in the page itself: a typed field or a click by the driver takes a fifth of a second each
        page.evaluate(() => {
            // another account's copy, as an earlier version left it
            localStorage.setItem("pass-compose:someone-else:draft", '{"draft":{"body":"not theirs"}}')
            const form = document.querySelector("#PassLoginStartSession")
            form.querySelector('[name="username"]').value = "john.doe"
            form.querySelector('[name="password"]').value = "moqui"
            form.querySelector('[type="submit"]').click()
        })
        page.waitFor(() => !!document.querySelector('[contenteditable="true"]'), { timeout: 20 })
        page.evaluate(() => {
            const category = document.querySelector("select")
            category.value = category.querySelector("option:nth-child(2)").value
            category.dispatchEvent(new Event("change", { bubbles: true }))
            const title = Array.from(document.querySelectorAll("label")).find((label) => label.textContent.trim().startsWith("Title")).querySelector("input")
            title.value = "Unsent words"
            title.dispatchEvent(new Event("input", { bubbles: true }))
            document.querySelector('[contenteditable="true"]').focus()
            document.execCommand("insertText", false, "Written in this tab")
        })
        page.waitFor(() => Object.keys(sessionStorage).some((key) => (sessionStorage.getItem(key) || "").includes("Unsent words")))
        // saved as a draft too, so the page is left without the browser asking about words not saved
        page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent.trim() === "Save draft").click())
        page.waitFor(() => document.body.innerText.includes("Draft saved."), { timeout: 20 })
        const writing = page.evaluate(kept)
        page.evaluate(() => Array.from(document.querySelectorAll("button")).find((button) => button.textContent.trim() === "Sign out").click())
        page.waitFor(() => document.body.innerText.includes("Sign in to continue"), { timeout: 20 })
        page.waitFor(() => document.readyState == "complete")
        const after = page.evaluate(kept)
        // a session that ended by itself: the account page opened by a visitor who did not just sign out
        page.evaluate(() => sessionStorage.setItem("pass-compose:mine:draft", '{"draft":{"body":"still mine"}}'))
        page.goto(`${ACCOUNT}/Settings`)
        page.waitFor(() => document.readyState == "complete")
        return { writing, after, timedOut: page.evaluate(kept) }
    },
    then({ writing, after, timedOut }) {
        // the control: the words are kept while they are being written
        writing.tab.length == 1
        writing.tab[0].includes("Unsent words")
        writing.browser.length == 0
        after.tab.length == 0
        after.browser.length == 0
        // only a sign-out removes it: a visitor whose session timed out finds the post again after signing in
        timedOut.tab.length == 1
    },
})
