// Inspect repository text without reading from the network or opening a file. Run ./moq test mr-pass --spec SmithyDataset
const preview = (text, path) => ec.resource.script("component://mr-pass/screen/Smithy/SmithyDataset.js").datasetPreview(text, path)

feature("CSV handles quoted records, escapes names and values, and numbers data rows independently of physical lines", {
    when() {
        const row = '"<script>, ""x""\nnext",0'
        return {html: preview(["\uFEFF<img>,score", row, "short", "ok, ", row, '"unfinished'].join("\r\n"), "data/train.CSV")}
    },
    then({html}) {
        html.includes("Full file · 5 rows checked · 3 valid rows shown")
        html.includes("&lt;img&gt;")
        html.includes("&lt;script&gt;, &quot;x&quot;\nnext")
        !html.includes("<script>")
        !html.includes("<img>")
        html.includes("Invalid rows <strong>2</strong> · Rows 2, 5")
        html.includes("Rows with missing values <strong>1</strong> · Row 3")
        html.includes("Duplicate rows <strong>1</strong> · Row 4")
    }
})

feature("JSON Lines infers a union of fields, keeps false and zero, and skips invalid objects", {
    when() {
        const row = '{"__proto__":0,"ok":false,"message":"<img>"}'
        return {html: preview([row, "[]", "{", '{"ok":null,"tag":["a"]}', row, ""].join("\n"), "data.ndjson")}
    },
    then({html}) {
        html.includes("Full file · 5 rows checked · 3 valid rows shown")
        html.includes("__proto__<br><small>number</small>")
        html.includes("ok<br><small>boolean</small>")
        html.includes("tag<br><small>array</small>")
        html.includes("<td>0</td><td>false</td><td>&lt;img&gt;</td>")
        html.includes("Invalid rows <strong>2</strong> · Rows 2, 3")
        html.includes("Rows with missing values <strong>3</strong> · Rows 1, 4, 5")
        html.includes("Duplicate rows <strong>1</strong> · Row 5")
    }
})

feature("Unsupported and ambiguous inputs do not produce misleading tables", {
    when() {
        return {
            blank: preview("", "a.csv"),
            header: preview("id,id\n1,2", "a.csv"),
            wide: preview("a,".repeat(25) + "z", "a.csv"),
            binary: preview("content", "a.parquet"),
            absent: preview(null, "a.csv")
        }
    },
    then({blank, header, wide, binary, absent}) {
        blank.includes("file is empty")
        header.includes("unique, nonempty names")
        wide.includes("exceeds the preview limits")
        binary === ""
        absent === ""
    }
})

feature("Coverage excludes out-of-budget rows and cells are compared before display clipping", {
    when() {
        return {
            many: preview("id\n" + "1\n".repeat(100) + "beyond", "a.csv"),
            cut: preview('id\n1\n"' + "x".repeat(65536), "a.csv"),
            deep: preview('{"id":1}\n{"item":' + "[".repeat(20) + "]".repeat(20) + "}", "a.jsonl"),
            clipped: preview("id\n" + "q".repeat(123) + "a\n" + "q".repeat(123) + "b", "a.csv")
        }
    },
    then({many, cut, deep, clipped}) {
        many.includes("Partial scan · 100 rows checked · 12 valid rows shown")
        !many.includes("beyond")
        cut.includes("Partial scan · 1 row checked")
        cut.includes("Invalid rows <strong>0</strong>")
        deep.includes("Partial scan · 1 row checked")
        clipped.includes("Duplicate rows <strong>0</strong>")
        !clipped.includes("q".repeat(121))
    }
})
