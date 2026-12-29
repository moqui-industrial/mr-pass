/* A page another origin may show in a frame (screen/Shared/Headers.js FRAMED; Header.html.fancy puts this script on such a page
 * alone): in a frame, what leads away from the page opens a tab, since no other page may be framed and the browser would show an
 * empty one. A link to a place on the page and a form that asks the page again (its search) stay. Outside a frame it does
 * nothing. CC0 plus patent grant. */
;(() => {
    'use strict'
    if (window.top === window.self) return
    const samePage = (address) => {
        try {
            const url = new URL(address, location.href)
            return url.origin === location.origin && url.pathname === location.pathname
        } catch {
            return false
        }
    }
    const outward = (element) => {
        const isLink = element.matches('a, area')
        const stays = isLink
            ? element.getAttribute('href').startsWith('#')
            : element.method === 'get' && samePage(element.getAttribute('action') || location.href)
        if (stays) return
        element.target = '_blank'
        element.rel = 'noopener'
    }
    const all = 'a[href], area[href], form'
    document.querySelectorAll(all).forEach(outward)
    // what is put on the page later
    for (const kind of ['click', 'auxclick', 'submit'])
        document.addEventListener(
            kind,
            (event) => {
                const from = event.target?.closest?.(kind === 'submit' ? 'form' : 'a[href], area[href]')
                if (from) outward(from)
            },
            true,
        )
})()
