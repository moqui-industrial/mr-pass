(() => {
    'use strict'
    // A restored tab can hold the token from a different browser session.
    const login = document.getElementById('PassLoginStartSession')
    const form = login || document.getElementById('Smithy_createIssue_appReport')
    if (!form) return
    const note = document.getElementById(login ? 'login-status' : 'report-status')
    const token = form.elements.namedItem('moquiSessionToken')
    let checking = false, ready = false
    form.addEventListener('submit', async event => {
        if (ready) return
        event.preventDefault()
        if (checking) return
        checking = true
        form.setAttribute('aria-busy', 'true')
        note.textContent = 'Checking your session…'
        try {
            const response = await fetch(location.href, {
                credentials: 'same-origin', mode: 'same-origin', cache: 'no-store',
                headers: {Accept: 'text/html'}, signal: window.AbortSignal?.timeout?.(5000)
            })
            if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw Error()
            const html = new DOMParser().parseFromString(await response.text(), 'text/html')
            const current = html.getElementById(form.id)
            if (!current || response.redirected) {
                note.textContent = login ? 'Your session changed. Reopen the sign-in page.' :
                    'Your session expired. Sign in again and paste your report.'
                const link = document.createElement('a')
                link.href = location.href
                link.textContent = ' Reopen'
                note.append(link)
                return
            }
            const fresh = current.elements.namedItem('moquiSessionToken')?.value
            if (!token || !fresh || current.getAttribute('action') !== form.getAttribute('action')) throw Error()
            if (!login && token.value !== fresh) {
                note.textContent = 'Your session changed. Reload and review the report again before sending.'
                return
            }
            token.value = fresh
            note.textContent = ''
            ready = true
            try { form.requestSubmit(event.submitter || undefined) } finally { ready = false }
        } catch {
            // Never block a sign-in on this check: submit as is and let the server answer.
            if (login) {
                note.textContent = ''
                ready = true
                try { form.requestSubmit(event.submitter || undefined) } finally { ready = false }
            } else note.textContent = 'Could not check your session. Check your connection and try again.'
        } finally {
            form.removeAttribute('aria-busy')
            checking = false
        }
    })
})()
