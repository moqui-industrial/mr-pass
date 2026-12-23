// OWASP ASVS 5.0.0 V13 Configuration: PASS's proofs, each feature filed under the requirement its name starts with
// (docs/ASVS-Matrix.md, V13).

// Where the site mounts the Account app: /account on the fixtures' PASS_HTTP site, else --param accountPath=/path.
const ACCOUNT = (params.accountPath ?? "/account").replace(/\/+$/, "")

// The framework answers TRACE nowhere, whatever the settings (its own row and proof of this requirement): PASS's pages are
// its screens, and the authority's API a servlet with the methods of its routes. The request carries a header of its own,
// which a TRACE that is answered would echo.
// Does not prove: what a proxy in front does with TRACE (it may answer before the server), nor the other listeners.
feature("v5.0.0-13.4.4: a TRACE request to a page or the API is refused and its request is never echoed", {
    when() {
        const probe = `trace-proof-${Date.now()}`
        const s = session()
        const paths = [`${ACCOUNT}/Login`, "/rest/s1/pass/v1/sites/PASS_HTTP/site"]
        return {
            probe,
            page: s.get(paths[0]),
            traces: paths.map((path) => s.request("TRACE", path, { headers: { "X-Trace-Proof": probe } })),
        }
    },
    then({ probe, page, traces }) {
        // the control: the page answers a GET
        page.status == 200
        traces.every((res) => res.status >= 400 && res.status < 500 || res.status == 501)
        traces.every((res) => !res.text.includes(probe) && !(res.contentType ?? "").startsWith("message/http"))
    },
})
