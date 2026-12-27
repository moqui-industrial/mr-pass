// The Billing and Supplier apps over HTTP, at phone width and on the desktop, on PortalFixtures' data: a customer starts
// paying through the pay link and comes back from the hosted test gateway, a supplier sends a bill through the order's link, a bad link says
// unavailable, and a signed-in contact sees its invoices.
const INVOICE_TOKEN = 'PassPortalInvoiceLinkToken0000000000000000000001'
const ORDER_TOKEN = 'PassPortalOrderLinkToken000000000000000000000001'
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
feature("a pay link at phone width starts a payment, and the provider's return never marks it paid", {
    when() {
        const page = browser.newPage({ viewport: { width: 390, height: 844 } })
        const opened = page.goto('/billing/InvoicePay?token=' + INVOICE_TOKEN)
        const invoice = {
            status: opened.status,
            text: page.text(),
            overflow: overflow(page),
            // the portals are in the shared header's plain layout (since mr-pass 453aac5, as the Shop): its inline style, not
            // the PASS stylesheet, which is Smithy's and its account pages'
            styled: page.evaluate(() => getComputedStyle(document.body).fontFamily.includes('system-ui')),
            passCss: page.evaluate(() => !!document.querySelector('link[href^="/assets/pass/pass.css"]')),
        }
        // the public host still serves the PASS stylesheet when the site's mounts have other paths
        const stylesheet = session().get('/assets/pass/pass.css')
        page.getByRole('checkbox').click()
        page.getByRole('button', { name: 'Pay $125.00' }).click()
        page.waitFor(() => location.search.includes('attemptId='), { timeout: 15 })
        const pendingText = page.text()
        const provider = page.getByRole('link', { name: 'Continue to the payment page' }).attribute('href')
        // the provider sends the payer back to the app's return path with a claim of its own, which is not read: the
        // gateway (PortalFixtures' answers pending) decides
        page.goto(provider.replace(/^https:\/\/[^/]+/, ''))
        // the same return on another device: no session, no link token; the return's own reference reads the attempt
        const elsewhere = session().get(provider.replace(/^https:\/\/[^/]+/, ''), { follow: true })
        return {
            invoice,
            stylesheet: { status: stylesheet.status, ink: stylesheet.text.includes('--ink') },
            pendingText,
            provider,
            resultText: page.text(),
            resultOverflow: overflow(page),
            url: page.url(),
            elsewhere: { status: elsewhere.status, text: elsewhere.text },
        }
    },
    then({ invoice, stylesheet, pendingText, provider, resultText, resultOverflow, url, elsewhere }) {
        elsewhere.status === 200
        elsewhere.text.includes('not confirmed yet')
        !elsewhere.text.includes('Pay this invoice')
        // the reference alone shows the payment's state, not the invoice or its amount (SEC-PSS-27)
        !elsewhere.text.includes('$125.00')
        elsewhere.text.includes('to see the invoice')
        // the way back to a payment left open is the invoice's own link
        elsewhere.text.includes('If you did not finish on the payment page, open the link in your invoice email')
        elsewhere.text.includes('If this stays so for more than a day, ask the seller')
        invoice.status === 200
        invoice.styled === true
        invoice.passCss === false
        stylesheet.status === 200
        stylesheet.ink === true
        invoice.text.includes('Due')
        invoice.text.includes('$125.00')
        invoice.text.includes('Pay this invoice')
        !invoice.text.includes('New topic')
        invoice.overflow === false
        pendingText.includes('not confirmed yet')
        provider.includes('/billing/InvoicePay/return?attemptId=')
        provider.includes('&returnToken=')
        provider.includes('result=paid')
        resultText.includes('not confirmed yet')
        !resultText.includes('Payment received')
        resultText.includes('Check the payment again')
        !url.includes('result=paid')
        resultOverflow === false
    },
})
feature("a supplier's order link takes a bill at phone width, and a repeat answers the first submission", {
    when() {
        const page = browser.newPage({ viewport: { width: 390, height: 844 } })
        page.goto('/supplier/BillUpload?token=' + ORDER_TOKEN)
        const form = { text: page.text(), overflow: overflow(page) }
        const s = session()
        s.get('/supplier/BillUpload?token=' + ORDER_TOKEN)
        const send = (operationId, text = '%PDF-1.4 portal bill') =>
            s.post('/supplier/BillUpload/submit', {
                multipart: {
                    token: ORDER_TOKEN,
                    operationId,
                    referenceNumber: 'HTTP-BILL-1',
                    amount: '99.00',
                    file: { fileName: 'bill.pdf', text, contentType: 'application/pdf' },
                },
            })
        // a file that is not what it says is refused back to the form with its reason, not a server error (ACC-UI-018)
        const refused = send('portal-http-bill-00', 'not a pdf at all')
        const refusedForm = refused.location ? s.get(refused.location).text : ''
        const first = send('portal-http-bill-01'),
            repeat = send('portal-http-bill-02')
        page.goto(first.location)
        return { form, refused, refusedForm, first, repeat, receipt: page.text(), receiptOverflow: overflow(page) }
    },
    then({ form, refused, refusedForm, first, repeat, receipt, receiptOverflow }) {
        form.text.includes('Bill for order PASS_PORTAL_PO')
        form.text.includes('Your bill number')
        form.overflow === false
        refused.status === 302
        !refused.location.includes('submissionId=')
        refusedForm.includes('is not the PDF, PNG or JPEG it says it is')
        first.status === 302
        first.location.includes('submissionId=')
        repeat.location === first.location
        receipt.includes('Bill received')
        receipt.includes('HTTP-BILL-1')
        receipt.includes('Received for review')
        receiptOverflow === false
    },
})
feature('a bad link says unavailable, and a signed-in contact sees its invoices on the desktop', {
    when() {
        const bad = session().get('/billing/InvoicePay', { params: { token: 'x'.repeat(48) } })
        // an address with no page: a browser gets the site's own page, a program the JSON answer
        const nowhere = (path, accept) => session().get(path, { headers: { Accept: accept } })
        const missing = ['/billing/NoSuchPage', '/forum/Topics/PostHistory?postId=none'].map((path) => nowhere(path, 'text/html'))
        const missingData = nowhere('/billing/NoSuchPage', 'application/json')
        const page = browser.newPage({ viewport: { width: 1200, height: 900 } })
        // the account app's own address shows the sign-in page, whose form posts to that page's path (it was a 404)
        page.goto('/account')
        page.getByLabel('Email or username', { exact: true }).fill('pass.portal.payer')
        page.getByLabel('Password', { exact: true }).fill('Lantern-quartz-41!')
        page.getByRole('button', { name: 'Sign in', exact: true }).click()
        page.waitFor(() => !location.pathname.startsWith('/account'), { timeout: 15 })
        page.goto('/billing/Invoices')
        return { bad, missing, missingData, text: page.text() }
    },
    then({ bad, missing, missingData, text }) {
        missing.map((page) => page.status).join() === '404,404'
        missing.every((page) => page.text.includes('<h1>Page not found</h1>') && page.text.includes('Go to the start page'))
        missingData.status === 404
        missingData.text.includes('"errorCode"')
        bad.status === 200
        bad.text.includes('This page is not available')
        text.includes('Invoices')
        text.includes('Invoice ')
        text.includes('PASS_PORTAL customer')
    },
})
