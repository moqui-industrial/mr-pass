// Shop's one golden-path walk (impl-shop P5, impl-commerce F44), on ShopWalkFixtures' Shop of the HTTP test community: a
// guest opens a product, adds it to the cart, checks out (contact and the hosted payment option), places the order, goes
// to the test gateway's hosted page, which returns to the site, and sees the confirmation. The rules are the server specs'
// (mr-mantle ShopCheckout, mr-pass ShopCheckout); the scenarios with stock, price and outcome changes are acceptance.
feature(
    'a guest browses, adds to the cart, pays on the hosted page and sees the confirmation',
    {
        when() {
            // the purchase island's component (Purchase.qvue, the screen's file served as content), loaded by a cookieless
            // visitor, starts no session and may be cached (F72)
            const island = session().get('/shop/Purchase.qvue')
            // SEC-PSF-04: the runtime build of Vue loads it compiled by the server
            const bundle = session().get('/shop/Purchase.qvue?_qvt=bundle')
            const page = browser.newPage({
                viewport: { width: 390, height: 844 },
            })
            page.goto('/shop/products/PASS_WALK_GUIDE/walk-field-guide')
            page.getByRole('button', {
                name: 'Add to cart',
                exact: true,
            }).click()
            page.goto('/shop/Cart')
            page.getByRole('button', { name: 'Check out' }).click()
            page.waitFor(() => location.pathname.endsWith('/Checkout'), {
                timeout: 15,
            })
            page.getByLabel('Email').fill('walker@shop.example.test')
            page.getByLabel('Name').fill('Wendy Walker')
            page.getByRole('button', { name: 'Save contact' }).click()
            page.waitFor(
                () =>
                    document.body.innerText.includes(
                        'Saved your contact details',
                    ),
                { timeout: 15 },
            )
            page.getByRole('radio', { name: /Credit Card/ }).click()
            page.getByRole('button', { name: 'Choose payment' }).click()
            page.waitFor(
                () => document.body.innerText.includes('Chose how to pay'),
                { timeout: 15 },
            )
            page.getByRole('button', {
                name: 'Place order and pay $15.00',
            }).click()
            page.waitFor(() => location.pathname.endsWith('/PaymentResult'), {
                timeout: 15,
            })
            const pending = page.text()
            const provider = page
                .getByRole('link', { name: 'Continue to the payment page' })
                .attribute('href')
            // the test gateway's hosted page sends the payer straight back to the canonical return address; the result page
            // looks the payment up (polling) and shows the placed order. Followed as a link: the page that polls may see the
            // payment first and go on by itself, which would end a goto with an error
            page.evaluate(
                (path) => {
                    location.href = path
                },
                provider.replace(/^https:\/\/[^/]+/, ''),
            )
            page.waitFor(
                () => location.pathname.endsWith('/OrderConfirmation'),
                { timeout: 15 },
            )
            return {
                bundle: {
                    status: bundle.status,
                    qvt: bundle.header('X-Moqui-Qvt'),
                    type: bundle.header('Content-Type'),
                },
                island: {
                    status: island.status,
                    cookies: island.headers('Set-Cookie').length,
                    cache: island.header('Cache-Control'),
                },
                pending,
                provider,
                confirmation: page.text(),
                url: page.url(),
                overflow: page.evaluate(
                    () => document.documentElement.scrollWidth > innerWidth,
                ),
                qr: page.evaluate(
                    () => !!document.querySelector('.shop-order-qr svg'),
                ),
            }
        },
        then({ bundle, island, pending, provider, confirmation, url, overflow, qr }) {
            bundle.status === 200
            bundle.qvt === 'bundled-qvue'
            String(bundle.type).includes('javascript')
            island.status === 200
            island.cookies === 0
            island.cache.includes('public')
            pending.includes('Your payment is not confirmed yet')
            provider.includes('/shop/Checkout/return?ref=')
            confirmation.includes('Thank you for your order')
            confirmation.includes('Walk field guide')
            confirmation.includes('$15.00')
            confirmation.includes('walker@shop.example.test')
            !url.includes('key=')
            overflow === false
            qr === true
        },
    },
)

// Both are links whose parameters are in the address: the buyer's own download, and the card provider's way back. With no
// method declared the server refused each with a 400 (parameters on the URL of a transition that acts). An unknown grant
// and a visitor with no account go back to the page, which says why.
feature("a download link and the card provider's return are answered with their parameters on the address", {
    when() {
        const s = session()
        s.get('/shop')
        const ask = (path) => {
            const res = s.get(path, { headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate' } })
            return { status: res.status, location: String(res.location), text: res.text.slice(0, 300) }
        }
        return { download: ask('/shop/Downloads/file?grant=NONE'), card: ask('/shop/PaymentMethods/return?setup=NONE') }
    },
    then({ download, card }) {
        download.status === 302
        download.location.includes('/shop/Downloads')
        card.status === 302
        !card.location.includes('/return')
    },
})
