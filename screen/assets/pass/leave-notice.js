/* A link to another site, where the server has webapp-list/webapp[webroot]@leave-notice on (screen/Shared/LeaveNotice.js puts
 * this script on the page then, with its words): the browser follows it only once the visitor, told where it goes, says so, as
 * the staff applications do (WebrootVue.qvt.js onOutsideClick). By the mouse, the middle button or the keyboard, on the page
 * and in a frame of the page's own that shows a post. Another site is any other origin than the page's. */
;(() => {
    'use strict'
    const words = document.currentScript?.dataset || {}
    const outside = (href) => {
        let url
        try {
            url = new URL(href, location.href)
        } catch {
            return null
        }
        return /^https?:$/.test(url.protocol) && url.origin !== location.origin ? url : null
    }
    const make = (name, fields, ...inside) => {
        const element = Object.assign(document.createElement(name), fields)
        element.append(...inside)
        return element
    }
    // the notice shown last: its close event comes with the next frame, so whether it is open tells that it still asks
    let notice = null
    function ask(url, go) {
        const note = (words.note || 'This link goes to {host}, another site with its own rules for your data.').replace(
            '{host}',
            () => url.host,
        )
        if (!window.HTMLDialogElement?.prototype.showModal) return void (window.confirm(note) && go())
        const leave = make('button', { type: 'button', id: 'PassLeaveOpen', textContent: words.open || 'Leave' })
        const stay = make('button', { type: 'button', id: 'PassLeaveStay', textContent: words.stay || 'Stay', autofocus: true })
        const dialog = make(
            'dialog',
            { id: 'PassLeaveNotice' },
            make('h2', { id: 'PassLeaveTitle', textContent: words.title || 'Leave this site?' }),
            make('p', { id: 'PassLeaveText', textContent: note }),
            make('p', {}, leave, ' ', stay),
        )
        dialog.setAttribute('aria-labelledby', 'PassLeaveTitle')
        dialog.setAttribute('aria-describedby', 'PassLeaveText')
        let agreed = false
        leave.addEventListener('click', () => {
            agreed = true
            dialog.close()
        })
        stay.addEventListener('click', () => dialog.close())
        // Escape closes it too, which is to stay; the browser gives the focus back to the link
        dialog.addEventListener('close', () => {
            dialog.remove()
            if (agreed) go()
        })
        notice?.remove()
        notice = dialog
        document.body.append(dialog)
        dialog.showModal()
    }
    function onClick(event) {
        if (event.defaultPrevented || (event.type === 'auxclick' && event.button !== 1)) return
        const from = event.target?.closest ? event.target : event.target?.parentElement
        const link = from?.closest?.('a[href], area[href]')
        const url = link ? outside(link.getAttribute('href')) : null
        if (!url) return
        event.preventDefault()
        event.stopPropagation()
        if (notice?.open) return
        const target = link.getAttribute('target')
        const here =
            (!target || target === '_self') && event.type === 'click' && !event.ctrlKey && !event.metaKey && !event.shiftKey
        ask(url, () => {
            if (here) location.assign(url.href)
            else window.open(url.href, '_blank', 'noopener,noreferrer')
        })
    }
    const listen = (to) => {
        for (const kind of ['click', 'auxclick']) to?.addEventListener(kind, onClick, true)
    }
    // a frame of the page's own origin, as the one a post is shown in; another's is closed to this page. The same document
    // told twice listens once
    const listenIn = (frame) => {
        try {
            listen(frame.contentDocument)
        } catch {}
    }
    listen(document)
    document.addEventListener(
        'load',
        (event) => {
            if (event.target.tagName === 'IFRAME') listenIn(event.target)
        },
        true,
    )
    document.querySelectorAll('iframe').forEach(listenIn)
})()
