/* The least time between a public form being shown and being sent (ASVS 2.4.2), pass@form-min-seconds, 0 (off) as shipped: a
 * form filled in by a script comes back at once. A page that shows such a form calls shown(name), which notes the time in the
 * visitor's session, and its transition calls tooSoon(name) before anything else. A post that comes sooner, or from a session
 * that was never shown the form, makes nothing: it is answered as a rate limit is (429), with a page that says how long to wait
 * and sends the same fields again, so what a person typed is kept (a chosen file is asked for again: a browser takes none from a
 * page). A form that was sent is timed anew when it is shown again. CC0 plus patent grant. */
const KEY = 'passFormShown'
const MOST = 60
const least = () => {
    const seconds = Math.floor(Number(ec.factory.getConfValue('pass@form-min-seconds')) || 0)
    return Math.min(Math.max(seconds, 0), MOST)
}
function notes() {
    try {
        return JSON.parse(String(ec.web.sessionAttributes[KEY] || '{}')) || {}
    } catch (error) {
        return {}
    }
}
const keep = (all) => {
    ec.web.sessionAttributes[KEY] = JSON.stringify(all)
}
/* Note that the page shows a form; one shown before and not sent keeps its first time (a second tab, a reload). */
function shown(name) {
    if (!least() || !ec.web?.sessionAttributes) return
    const all = notes()
    if (all[name]) return
    all[name] = Date.now()
    keep(all)
}
/* Whether the form came back sooner than a person fills one in; the answer is written then, and the transition ends. */
function tooSoon(name, action) {
    const seconds = least()
    if (!seconds) return false
    const all = notes()
    const now = Date.now()
    const left = seconds * 1000 - (now - Number(all[name] || now))
    if (left <= 0) {
        delete all[name]
        keep(all)
        return false
    }
    if (!all[name]) {
        all[name] = now
        keep(all)
    }
    ec.logger.warn('PASS form ' + name + ' sent too soon at site ' + String(ec.context.get('resolvedSiteId') || '-').replace(/[^\w.-]/g, '_'))
    answer(action, Math.ceil(left / 1000))
    return true
}
// what the site's route gives a screen, which is no field of a form
const NOT_FIELDS = ['moquiSessionToken', 'resolvedSiteId', 'publicPath', 'publicHost', 'siteId']
function answer(action, seconds) {
    const { response, request } = ec.web
    const message = ec.resource.expand(
        'This was sent sooner than a form is filled in. Wait ${seconds} seconds, then press Send again. What you entered is kept.',
        '',
        { seconds },
    )
    response.setStatus(429)
    response.setHeader('Retry-After', String(seconds))
    if (request.getHeader('accept')?.includes('application/json')) {
        response.setContentType('application/json')
        response.write(JSON.stringify({ code: 'Tarpit', errors: message }))
        return
    }
    const html = (value) => WebUtilities.encodeHtml(String(value ?? ''))
    const input = (type, field, value) =>
        '<input type="' + type + '" name="' + html(field) + '"' + (value == null ? '' : ' value="' + html(value) + '"') + '>'
    const fields = [input('hidden', 'moquiSessionToken', ec.web.sessionToken)]
    const isFile = (value) => value != null && typeof value === 'object' && value.size != null
    for (const [field, value] of Object.entries(ec.web.requestParameters || {})) {
        if (NOT_FIELDS.includes(field) || /password/i.test(field)) continue
        const values =
            value != null && typeof value === 'object' && !isFile(value) && value.length != null ? Array.from(value) : [value]
        for (const one of values) if (one != null && !isFile(one)) fields.push(input('hidden', field, one))
    }
    const files = Object.entries(ec.web.multiPartParameters || {}).filter(([, value]) => isFile(value) && Number(value.size) > 0)
    for (const [field] of files)
        fields.push('<p><label>' + html(ec.l10n.localize('Choose your file again')) + ' ' + input('file', field) + '</label></p>')
    const title = html(ec.l10n.localize('Not sent yet'))
    response.setContentType('text/html;charset=UTF-8')
    response.write(
        '<!doctype html><html lang="' +
            html(ec.user.locale.toLanguageTag?.() || 'en') +
            '"><head><meta charset="utf-8">' +
            '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
            title +
            '</title>' +
            '<link rel="stylesheet" href="/assets/pass/pass.css"></head><body class="pass-shell"><main id="main"><h1>' +
            title +
            '</h1>' +
            '<p id="PassFormTooSoon" role="alert">' +
            html(message) +
            '</p>' +
            '<form method="post" class="card" id="PassFormAgain" action="' +
            html(action) +
            '"' +
            (files.length ? ' enctype="multipart/form-data"' : '') +
            '>' +
            fields.join('') +
            '<button type="submit">' +
            html(ec.l10n.localize('Send')) +
            '</button></form></main></body></html>',
    )
}
;({ shown, tooSoon })
