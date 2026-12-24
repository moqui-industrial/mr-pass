// The Billing and Supplier apps through the PASS facade and their pages: a supplier's scanned bill upload, the pay link's
// page and its refusals, and the app registration both sides share. Mantle's AccountingPortals spec covers the capability
// and payment services themselves.
const settlement = () => ec.resource.script('component://mr-mantle/test/account/AccountingSettlementFixtures.js')
const ORDER_TOKEN = 'PortalsSpecOrderLinkToken00000000000000000000001'
const CAPPED_TOKEN = 'PortalsSpecCappedOrderLinkToken00000000000000001'
const INVOICE_TOKEN = 'PortalsSpecInvoiceLinkToken000000000000000000001'
const siteId = 'PASS_PORTALS'
let f, invoiceId
const facade = (operation, input) => {
    try {
        return ec.service
            .sync()
            .throwOnError(true)
            .name('pass.Facade.call#Operation')
            .parameters({ operation, input: { siteId, ...input } })
            .call().result
    } catch (error) {
        ec.message.clearErrors()
        return { errorKind: error.moquiErrorKind || 'Error', errorMessage: String(error.message) }
    }
}
// A submission with its file, as the authority receives it: a browser upload (name, size, type and a write to the staging
// location). A function-bearing upload does not cross a service call, so the spec calls the module in a transaction of its
// own, as no one signed in, as Media's spec stages an attachment; PortalHttp sends real multipart requests.
const submit = (input, upload) =>
    parallel(
        1,
        (thread, args) => {
            const text = args.text
            try {
                return ec.resource.script('component://mr-mantle/service/mantle/account/Portal.js').execute('submitSupplierBill', {
                    ...args.input,
                    file: {
                        name: args.name,
                        size: text.length,
                        contentType: args.contentType,
                        write: (location) => ec.resource.getLocationReference(location).putText(text),
                    },
                })
            } catch (error) {
                ec.message.clearErrors()
                return { errorKind: error.moquiErrorKind || 'Error', errorMessage: String(error.message) }
            }
        },
        { input: { siteId, ...input }, ...upload },
        { transaction: true, timeout: 30 },
    )[0]
const upload = (name, text, contentType = 'application/pdf') => ({ name, text, contentType })
const render = (path, parameters) => {
    const rendered = ec.screen
        .makeTest()
        .rootScreen('component://mr-pass/screen/Pass.xml')
        .render(path, { resolvedSiteId: siteId, publicHost: 'portals.example.test', publicPath: '/' + path.toLowerCase(), ...parameters }, null)
    return { html: rendered.output, errors: rendered.errorMessages }
}
spec({
    setupSpec() {
        login('john.doe')
        ec.artifactExecution.disableAuthz()
        const h = settlement(),
            c = h.call
        f = h.fixtures('PASS_PORTALS')
        c('create#mantle.public.PublicSite', {
            siteId,
            ownerPartyId: f.org,
            name: 'Portals community',
            statusId: 'PsiPublished',
            registrationModeEnumId: 'PrmInvitation',
            locale: 'en',
            timeZone: 'UTC',
            policyRevision: 1,
            generation: 1,
        })
        c('create#mantle.public.PublicSiteParty', { siteId, partyId: ec.user.userAccount.partyId, statusId: 'PspActive', roleEnumId: 'PsroOwner', revision: 1 })
        c('mantle.public.SiteServices.store#Mounts', {
            input: {
                siteId,
                expectedRevision: 1,
                mounts: [
                    { app: 'forum', pathPrefix: '/forum' },
                    { app: 'account', pathPrefix: '/account' },
                    { app: 'billing', pathPrefix: '/billing', targetId: f.org },
                    { app: 'supplier', pathPrefix: '/supplier', targetId: f.org },
                ],
                hosts: [{ hostname: 'portals.example.test', canonical: true }],
            },
        })
        c('create#mantle.party.Party', { partyId: 'PASS_PORTALS_SUPPLIER', partyTypeEnumId: 'PtyOrganization' })
        c('create#mantle.party.Organization', { partyId: 'PASS_PORTALS_SUPPLIER', organizationName: 'Portals supplier' })
        c('create#mantle.order.OrderHeader', {
            orderId: 'PASS_PORTALS_PO',
            orderName: 'Portals purchase',
            statusId: 'OrderApproved',
            currencyUomId: 'USD',
            grandTotal: 300,
            placedDate: ec.user.nowTimestamp,
        })
        c('create#mantle.order.OrderPart', {
            orderId: 'PASS_PORTALS_PO',
            orderPartSeqId: '01',
            vendorPartyId: 'PASS_PORTALS_SUPPLIER',
            customerPartyId: f.org,
            statusId: 'OrderApproved',
        })
        c('create#mantle.account.method.PaymentGatewayConfig', {
            paymentGatewayConfigId: 'PASS_PORTALS_HOSTED',
            paymentGatewayTypeEnumId: 'PgtTest',
            description: 'Hosted test gateway',
            authorizeServiceName: 'mantle.account.PaymentTestServices.hostedPending#PaymentAuthorization',
            detailsServiceName: 'mantle.account.PaymentTestServices.alwaysApprove#PaymentDetails',
        })
        c('create#mantle.account.method.PaymentGatewayOrganization', {
            organizationPartyId: f.org,
            paymentGatewayConfigId: 'PASS_PORTALS_HOSTED',
            fromDate: 0,
            disabled: 'N',
        })
        // the invoice payment gateway is the organization's AccountingPolicy (R42)
        c('mantle.ledger.LedgerServices.store#OrganizationSwitches', {
            organizationPartyId: f.org,
            settings: { invoicePayGatewayConfigId: 'PASS_PORTALS_HOSTED' },
            changeReason: 'Billing pages pay through the hosted test gateway',
        })
        invoiceId = h.invoice(f, '90')
        const capability = (recordType, recordId, partyId, scopes, token) =>
            c('create#mantle.party.ExternalAccessCapability', {
                organizationPartyId: f.org,
                partyId,
                recordType,
                recordId,
                scopes,
                tokenHash: ec.user.singleUseCodeHash(token),
                fromDate: ec.user.nowTimestamp,
                thruDate: new Date(Date.now() + 86400000),
            })
        capability('Order', 'PASS_PORTALS_PO', 'PASS_PORTALS_SUPPLIER', 'BillUpload', ORDER_TOKEN)
        // an order of its own for the open bill cap
        c('create#mantle.order.OrderHeader', {
            orderId: 'PASS_PORTALS_PO_CAP',
            orderName: 'Portals capped purchase',
            statusId: 'OrderApproved',
            currencyUomId: 'USD',
            grandTotal: 600,
            placedDate: ec.user.nowTimestamp,
        })
        c('create#mantle.order.OrderPart', {
            orderId: 'PASS_PORTALS_PO_CAP',
            orderPartSeqId: '01',
            vendorPartyId: 'PASS_PORTALS_SUPPLIER',
            customerPartyId: f.org,
            statusId: 'OrderApproved',
        })
        capability('Order', 'PASS_PORTALS_PO_CAP', 'PASS_PORTALS_SUPPLIER', 'BillUpload', CAPPED_TOKEN)
        capability('Invoice', invoiceId, f.customer, 'InvoicePay', INVOICE_TOKEN)
    },
    setup() {
        login('john.doe')
        ec.artifactExecution.disableAuthz()
    },
    cleanup() {
        login('john.doe')
    },
})

feature('a supplier bill upload is scanned, makes an incoming draft and never approves it; a repeat answers the first', {
    when() {
        logout()
        const order = facade('getSubmission', { token: ORDER_TOKEN })
        const quarantined = submit(
            {
                token: ORDER_TOKEN,
                referenceNumber: 'SUP-Q',
                operationId: 'portals-bill-0000',
            },
            upload('bill.pdf', 'quarantine fixture'),
        )
        const first = submit(
            {
                token: ORDER_TOKEN,
                referenceNumber: 'SUP-100',
                invoiceDate: '2026-10-30',
                amount: '120.50',
                operationId: 'portals-bill-0001',
            },
            upload('bill-100.pdf', '%PDF-1.4 supplier bill'),
        )
        const sameOperation = submit(
            {
                token: ORDER_TOKEN,
                referenceNumber: 'SUP-100',
                operationId: 'portals-bill-0001',
            },
            upload('bill-100.pdf', '%PDF-1.4 supplier bill'),
        )
        const sameReference = submit(
            {
                token: ORDER_TOKEN,
                referenceNumber: 'SUP-100',
                operationId: 'portals-bill-0002',
            },
            upload('bill-100b.pdf', '%PDF-1.4 again'),
        )
        // a text file sent as a PDF, a PDF named as a JPEG, and a bill date that is not a date
        const mislabeled = submit(
            {
                token: ORDER_TOKEN,
                referenceNumber: 'SUP-TXT',
                operationId: 'portals-bill-0003',
            },
            upload('bill.pdf', 'plain text, not a PDF'),
        )
        const renamed = submit(
            {
                token: ORDER_TOKEN,
                referenceNumber: 'SUP-200',
                operationId: 'portals-bill-0004',
            },
            upload('scan.jpeg', '%PDF-1.4 a scanned bill'),
        )
        const badDate = submit(
            {
                token: ORDER_TOKEN,
                referenceNumber: 'SUP-300',
                invoiceDate: 'not a date',
                operationId: 'portals-bill-0005',
            },
            upload('bill-300.pdf', '%PDF-1.4 dated'),
        )
        const receipt = facade('getSubmission', { token: ORDER_TOKEN, submissionId: first.submission?.submissionId })
        const foreign = facade('getSubmission', { token: ORDER_TOKEN.replace('1', '2') })
        login('john.doe')
        ec.artifactExecution.disableAuthz()
        const lib = settlement().lib
        const bill = lib.one('mantle.account.invoice.Invoice', { invoiceId: first.submission?.billReference })
        // the finance detail names the order the supplier sent the bill for (ACC-UI-019)
        const detail = ec.service.sync().name('mantle.account.InvoiceServices.get#InvoiceFinanceDetail')
            .parameters({ invoiceId: bill?.invoiceId, organizationPartyId: f.org }).call() || {}
        ec.message.clearErrors()
        return {
            submittedOrderId: detail.submittedOrderId,
            order,
            mislabeled,
            renamed,
            badDate,
            quarantined,
            first,
            sameOperation,
            sameReference,
            receipt,
            foreign,
            bill,
            items: lib.rows('mantle.account.invoice.InvoiceItem', { invoiceId: bill?.invoiceId }),
            content: lib.rows('mantle.record.RecordContent', { recordEntityName: 'mantle.account.invoice.Invoice', recordId: bill?.invoiceId }),
            bills: lib.rows('mantle.account.invoice.Invoice', { fromPartyId: 'PASS_PORTALS_SUPPLIER' }),
        }
    },
    then({ order, mislabeled, renamed, badDate, quarantined, first, sameOperation, sameReference, receipt, foreign, bill, items, content, bills, submittedOrderId }) {
        submittedOrderId === 'PASS_PORTALS_PO'
        mislabeled.errorKind === 'Unprocessable'
        mislabeled.errorMessage.includes('not the PDF')
        renamed.submission.filename === 'scan.pdf'
        badDate.errorKind === 'Unprocessable'
        order.order.orderId === 'PASS_PORTALS_PO'
        order.order.orderName === 'Portals purchase'
        order.submissionList.length === 0
        quarantined.errorKind === 'Unprocessable'
        first.submission.referenceNumber === 'SUP-100'
        first.submission.stateText === 'Received for review'
        sameOperation.alreadyApplied === true
        sameOperation.submission.submissionId === first.submission.submissionId
        sameReference.alreadyApplied === true
        sameReference.submission.submissionId === first.submission.submissionId
        receipt.submission.filename === 'bill-100.pdf'
        foreign.errorKind === 'NotFound'
        bill.statusId === 'InvoiceIncoming'
        bill.toPartyId === f.org
        bill.referenceNumber === 'SUP-100'
        items.length === 1
        toDecimal(items[0].amount).eq(toDecimal('120.50'))
        content.length === 1
        bills.length === 2
    },
})

feature('a sixth bill for an order is refused while five wait for review, and taken once one of them is declined (SEC-PSS-26)', {
    when() {
        logout()
        const bill = (n) =>
            submit(
                { token: CAPPED_TOKEN, referenceNumber: 'CAP-' + n, operationId: 'portals-cap-000' + n },
                upload('cap-' + n + '.pdf', '%PDF-1.4 capped bill ' + n),
            )
        const five = [1, 2, 3, 4, 5].map(bill)
        const sixth = bill(6)
        const repeat = bill(5)
        login('john.doe')
        ec.artifactExecution.disableAuthz()
        ec.service.sync().name('update#mantle.account.invoice.Invoice')
            .parameters({
                invoiceId: five[0].submission?.billReference,
                lastUpdatedStamp: ec.entity.fastFindOne('mantle.account.invoice.Invoice', false, false, five[0].submission?.billReference).lastUpdatedStamp,
                statusId: 'InvoiceCancelled'
            }).call()
        logout()
        const afterDecline = bill(6)
        return { five, sixth, repeat, afterDecline }
    },
    then({ five, sixth, repeat, afterDecline }) {
        five.every((one) => one.submission?.stateText === 'Received for review')
        sixth.errorKind === 'Conflict'
        sixth.errorMessage.includes('Five bills for this order')
        repeat.alreadyApplied === true
        afterDecline.submission.referenceNumber === 'CAP-6'
    },
})

feature('the pay link page shows the invoice with no internal navigation; a bad link and an unknown field are refused; the gateway return\'s reference alone shows only the payment\'s state', {
    when() {
        logout()
        const page = render('Billing/InvoicePay', { token: INVOICE_TOKEN })
        const bad = render('Billing/InvoicePay', { token: 'x'.repeat(48) })
        const bill = render('Supplier/BillUpload', { token: ORDER_TOKEN })
        const unknownField = facade('getInvoice', { token: INVOICE_TOKEN, organizationPartyId: f.org })
        // the return on another device: the reference, no link and no sign-in (SEC-PSS-27)
        const started = facade('startInvoicePayment', { token: INVOICE_TOKEN, operationId: 'portals-pay-0001', confirm: true })
        const returnToken = decodeURIComponent((/[?&]returnToken=([^&]+)/.exec(started.attempt?.redirectUrl || '') || [])[1] || '')
        const returned = render('Billing/InvoicePay', { attemptId: started.attempt?.attemptId, returnToken })
        login('john.doe')
        return { page, bad, bill, unknownField, returnToken, returned }
    },
    then({ page, bad, bill, unknownField, returnToken, returned }) {
        returnToken.length > 0
        returned.errors.length === 0
        // the gateway approves when asked: paid, with no amount, reference or invoice
        returned.html.includes('Payment received.')
        returned.html.includes('to see the invoice')
        !returned.html.includes(invoiceId)
        !returned.html.includes('$90.00')
        !returned.html.includes('Error rendering')
        page.errors.length === 0
        page.html.includes('Invoice ' + invoiceId)
        page.html.includes('$90.00')
        page.html.includes('Pay this invoice')
        page.html.includes('aria-label="Billing"')
        !page.html.includes('/forum/Compose')
        !page.html.includes('Chatter')
        bad.html.includes('This page is not available')
        !bad.html.includes(invoiceId)
        bill.errors.length === 0
        bill.html.includes('Bill for order PASS_PORTALS_PO')
        bill.html.includes('Your bill number')
        unknownField.errorKind === 'Unprocessable'
    },
})

feature('PASS and the authority register the same apps, and only Billing, Sales, Shop, Supplier and Support take a target', {
    when() {
        const pass = ec.resource.script('component://mr-pass/service/pass/Apps.js')
        const mantle = ec.resource.script('component://mr-mantle/service/mantle/public/PublicApps.js').apps
        return {
            pass: Object.keys(pass).sort().join(),
            mantle: Object.keys(mantle).sort().join(),
            targeted: Object.keys(mantle)
                .filter((app) => mantle[app].target)
                .sort()
                .join(),
            route: ec.service
                .sync()
                .name('pass.RouteServices.resolve#Route')
                .parameters({ siteId, hostname: 'portals.example.test', path: '/billing/InvoicePay/return' })
                .call().screenPath,
        }
    },
    then({ pass, mantle, targeted, route }) {
        pass === mantle
        targeted === 'billing,marketing,sales,shop,supplier,support'
        route === '/Billing/InvoicePay/return'
    },
})
