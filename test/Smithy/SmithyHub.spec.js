// Exercise directory, card, pinned file links and preview through the ordinary repository screens.
const fixtures = () => ec.resource.script("component://mr-pass/test/Smithy/SmithyFixtures.js")
const site = "PASS_HUB"
const host = "hub.smithy.test"
const state = {}
const render = (path, screen, parameters) => fixtures().render(site, host, "/code/" + path, "Smithy/" + screen, parameters)
spec({
    requires: ["git"],
    setupSpec() {
        login("john.doe")
        const f = fixtures()
        f.site(site, host)
        const group = f.group(site, "hub", "public")
        for (const [slug, kind, file] of [["samples", "dataset", "test.csv"], ["weights", "model", "small.gguf"]]) {
            const repo = f.repository(site, group, slug, "public", {
                "README.md": "---\nlicense: mit\n---\n# Card heading\n\n<script>alert(1)</script>\n",
                [file]: kind === "model" ? "version https://git-lfs.github.com/spec/v1\noid sha256:" + "a".repeat(64) + "\nsize 4000\n" : "label,value\ncat,1\ncat,1\n"
            })
            f.turnOn(site, repo.repositoryId, {artifactKind: kind})
            state[slug] = repo
        }
    }
})
feature("the same search lists only matching repository types", {
    when() {
        return {
            models: render("explore", "Explore", {kind: "models", q: "hub"}),
            datasets: render("explore", "Explore", {kind: "datasets", q: "hub"})
        }
    },
    then({models, datasets}) {
        models.errors.length == 0
        datasets.errors.length == 0
        models.html.includes("/code/hub/weights")
        !models.html.includes("/code/hub/samples")
        datasets.html.includes("/code/hub/samples")
        !datasets.html.includes("/code/hub/weights")
    }
})
feature("the card uses cleaned Markdown and the selected commit while Files remains accessible", {
    when() {
        const page = parameters => render("hub/samples", "RepositoryDetail/Files", {
            repositoryId: state.samples.repositoryId, namePath: "hub/samples", ...parameters
        })
        return {card: page({}), files: page({view: "files"}), sha: state.samples.commitId}
    },
    then({card, files, sha}) {
        card.errors.length == 0
        card.html.includes("Dataset card")
        card.html.includes("Card heading")
        card.html.includes(">mit</span>")
        !card.html.includes("<script>alert(1)")
        card.html.includes("/code/hub/samples/-/blob/" + sha + "/test.csv")
        files.html.includes('id="SmithyTree"')
        !files.html.includes('id="SmithyCard"')
    }
})
feature("a tabular blob shows quality checks and the original source", {
    when() {
        const refPath = state.samples.commitId + "/test.csv"
        return render("hub/samples/-/blob/" + refPath, "RepositoryDetail/Blob", {
            repositoryId: state.samples.repositoryId, namePath: "hub/samples", refPath
        })
    },
    then({errors, html}) {
        errors.length == 0
        html.includes("Duplicate rows <strong>1</strong>")
        html.includes('id="SmithyCode"')
    }
})
feature("a missing LFS upload has a digest and no broken download link", {
    when() {
        const refPath = state.weights.commitId + "/small.gguf"
        return render("hub/weights/-/blob/" + refPath, "RepositoryDetail/Blob", {
            repositoryId: state.weights.repositoryId, namePath: "hub/weights", refPath
        })
    },
    then({errors, html}) {
        errors.length == 0
        html.includes("a".repeat(64))
        html.includes("has not been uploaded")
        !html.includes('>Raw</a>')
    }
})
