/* Inspect only authorized text returned by getBlob. Never resolve paths, fetch URLs, or run repository code.
 * The scan and the rendered table have independent bounds. CC0 plus patent grant. */
const {h} = ec.resource.script("component://mr-pass/screen/Smithy/SmithyForms.js")
const MAX_TEXT = 65536
const MAX_ROWS = 100
const MAX_COLUMNS = 24
const DISPLAY_ROWS = 12
const isMissing = value => value == null || (typeof value === "string" && !value.trim())
const clip = value => value.length > 120 ? value.slice(0, 120).replace(/[\uD800-\uDBFF]$/, "") + "…" : value

/* One record at a time. A quoted CSV field can span lines. A cut at the sample boundary is never a malformed row. */
function csvRecord(text, offset, cut) {
    const fields = []
    let start = offset, quoted = false, closed = false, invalid = false
    for (let i = offset; i <= text.length; i++) {
        const ch = text[i]
        if (ch == null && cut) return null
        if (quoted && ch != null) {
            if (ch === '"') {
                if (text[i + 1] === '"') i++
                else {
                    quoted = false
                    closed = true
                }
            }
        } else if (ch == null || ch === "," || ch === "\n" || ch === "\r") {
            if (fields.length === MAX_COLUMNS) return {limit: true}
            fields.push(closed ? text.slice(start + 1, i - 1).replace(/""/g, '"') : text.slice(start, i))
            if (ch !== ",") {
                const next = i + (ch === "\r" && text[i + 1] === "\n" ? 2 : 1)
                return {fields, next, invalid: invalid || quoted}
            }
            start = i + 1
            closed = false
        } else if (i === start && ch === '"') quoted = true
        else if (closed || ch === '"') invalid = true
    }
}

function jsonRecord(text, offset, cut) {
    const end = text.indexOf("\n", offset)
    if (end === -1 && cut) return null
    const line = text.slice(offset, end === -1 ? text.length : end).trim()
    const next = end === -1 ? text.length : end + 1
    // Avoid recursive decoding of arbitrarily deep input. Ignore brackets inside strings.
    let depth = 0, quoted = false
    for (let i = 0; i < line.length; i++) {
        const ch = line[i]
        if (quoted && ch === "\\") i++
        else if (ch === '"') quoted = !quoted
        else if (!quoted && (ch === "[" || ch === "{")) {
            if (++depth > 16) return {limit: true}
        } else if (!quoted && (ch === "]" || ch === "}")) depth--
    }
    try {
        const value = JSON.parse(line)
        if (value && typeof value === "object" && !Array.isArray(value))
            return {fields: new Map(Object.entries(value)), next, signature: line}
    } catch (_) {
        // A malformed line must not suppress later findings or echo the parser error.
    }
    return {invalid: true, next}
}

function datasetPreview(text, path) {
    const csv = /\.csv$/i.test(path)
    if ((!csv && !/\.(?:jsonl|ndjson)$/i.test(path)) || typeof text !== "string") return ""
    const sample = text.slice(0, MAX_TEXT).replace(/^\uFEFF/, "")
    const cut = text.length > MAX_TEXT
    if (!sample.length) return h`<p class="card">This dataset file is empty.</p>`.html
    const columns = new Set(), rows = [], invalid = [], duplicates = [], seen = new Set()
    let offset = 0, limit = false
    if (csv) {
        const header = csvRecord(sample, 0, cut)
        if (!header || header.limit)
            return h`<p class="card">The CSV header exceeds the preview limits. No rows were checked.</p>`.html
        for (const name of header.fields) columns.add(name)
        if (header.invalid || columns.size !== header.fields.length || header.fields.some(isMissing))
            return h`<p class="card">Expected a CSV header with unique, nonempty names. No rows were checked.</p>`.html
        offset = header.next
    }
    while (offset < sample.length && rows.length + invalid.length < MAX_ROWS) {
        const record = (csv ? csvRecord : jsonRecord)(sample, offset, cut)
        if (!record || record.limit) {
            limit = true
            break
        }
        offset = record.next
        const number = rows.length + invalid.length + 1
        if (record.invalid || (csv && record.fields.length !== columns.size)) {
            invalid.push(number)
            continue
        }
        const fields = csv ? new Map(Array.from(columns, (name, i) => [name, record.fields[i]])) : record.fields
        if (!csv) {
            const added = Array.from(fields.keys()).filter(name => !columns.has(name))
            if (columns.size + added.length > MAX_COLUMNS) {
                limit = true
                break
            }
            for (const name of added) columns.add(name)
        }
        const key = csv ? JSON.stringify(record.fields) : record.signature
        if (seen.has(key)) duplicates.push(number)
        seen.add(key)
        rows.push({number, fields})
    }

    const checked = rows.length + invalid.length
    const partial = cut || limit || offset < sample.length
    const names = Array.from(columns)
    const missing = rows.filter(row => names.some(name => isMissing(row.fields.get(name)))).map(row => row.number)
    const schema = names.map(name => {
        const types = new Set()
        for (const row of rows) {
            const value = row.fields.get(name)
            if (!isMissing(value)) types.add(Array.isArray(value) ? "array" : typeof value)
        }
        return h`<th scope="col">${clip(name)}<br><small>${Array.from(types).join(", ") || "unknown"}</small></th>`
    })
    const cell = value => isMissing(value)
        ? h`<td><em>Missing</em></td>`
        : h`<td>${clip(typeof value === "string" ? value : JSON.stringify(value))}</td>`
    const preview = rows.slice(0, DISPLAY_ROWS).map(row =>
        h`<tr><th scope="row">${row.number}</th>${names.map(name => cell(row.fields.get(name)))}</tr>`)
    const rowCount = (count, kind = "") => count + kind + (count === 1 ? " row" : " rows")
    const finding = (label, numbers) =>
        h`<li>${label} <strong>${numbers.length}</strong>${numbers.length ? (numbers.length === 1 ? " · Row " : " · Rows ") + numbers.join(", ") : ""}</li>`
    return h`<section class="card" aria-label="Dataset preview">
        <h2>Dataset preview</h2>
        <p>${partial ? "Partial scan" : "Full file"} · ${rowCount(checked)} checked · ${rowCount(preview.length, " valid")} shown</p>
        ${partial ? h`<p>Preview limits are 100 rows, 24 columns, 65,536 text units and 16 levels of JSON nesting.</p>` : ""}
        ${preview.length ? h`<div class="table-wrap" tabindex="0" role="region" aria-label="Dataset rows">
            <table class="lines"><thead><tr><th scope="col">Row</th>${schema}</tr></thead><tbody>${preview}</tbody></table>
        </div>` : ""}
        <h3>Quality checks</h3>
        <p>${csv ? "Row 1 follows the header. Duplicates have identical field values." : "Each line must contain an object. Duplicates match trimmed lines."}
        Missing values include absent fields, nulls and blank text in valid rows.</p>
        <ul>${finding("Invalid rows", invalid)}${finding("Rows with missing values", missing)}${finding("Duplicate rows", duplicates)}</ul>
    </section>`.html
}
;({datasetPreview})
