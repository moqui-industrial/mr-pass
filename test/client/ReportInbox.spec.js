// A fresh application request reaches the write-only handler without a browser session.
// No inbox is configured in the fixture. Refusal must be an uncacheable JSON response.
feature("an anonymous report reaches the disabled inbox without a session token", {
    when() {
        const response = session().post("/code/-/do/submitReport", {
            form: {packet: "{}"},
            headers: {"X-App-Report": "1"},
            csrf: false,
            accept: "json"
        })
        return {status: response.status, answer: response.json(), cache: response.header("cache-control")}
    },
    then({status, answer, cache}) {
        status === 200
        answer.accepted === false
        cache.includes("no-store")
    }
})
