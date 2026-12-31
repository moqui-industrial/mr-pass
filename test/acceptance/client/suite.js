// The acceptance client specs of mr-pass (./moq accept mr-pass), against mr-pass with the fixtures of test/ and
// SupplierPortalFixtures, SupportFixtures, ShopFixtures, SmithyWalkFixtures, SmithyContributionFixtures, SiteHostsFixtures, SalesQuoteFixtures, SalesOrderFixtures, SalesPhoneFixtures, MarketingSubscribeFixtures, MarketingFormFixtures, MarketingPagesFixtures, MarketingTrackingFixtures and MarketingRegisterFixtures (test/acceptance/).
suite(['ForumHttp', 'SupplierPortalHttp', 'SupportFeedbackHttp', 'SupportPagesHttp', 'ShopHttp', 'ShopRemoteHttp', 'ShopCartHttp', 'ShopCartRemoteHttp', 'RemoteHttp', 'ShopCheckoutHttp', 'ShopAccessibilityHttp', 'SmithyWalk', 'SmithyPipelineWalk', 'SmithySiteWalk', 'SmithyContribution', 'SiteHostsHttp', 'SalesQuoteHttp', 'SalesOrderHttp', 'SalesPhonePages', 'MarketingSubscribeHttp', 'MarketingRemoteHttp', 'MarketingFormHttp', 'MarketingPagesHttp', 'MarketingTrackingHttp', 'MarketingRegisterHttp', 'MarketingPhonePages'], {
    server: {
        components: ['mr-pass'],
        specs: ['ClientFixtures', 'PortalFixtures', 'SupplierPortalFixtures', 'SupportFixtures', 'ShopFixtures', 'SmithyWalkFixtures', 'SmithyContributionFixtures', 'SiteHostsFixtures', 'SalesQuoteFixtures', 'SalesOrderFixtures', 'SalesPhoneFixtures', 'MarketingSubscribeFixtures', 'MarketingFormFixtures', 'MarketingPagesFixtures', 'MarketingTrackingFixtures', 'MarketingRegisterFixtures'],
        // the walks read the mails as they went out (test/screen/PassMailTest.xml)
        properties: {moqui_conf__email_client__capture_sends: 'true'},
        conf: 'conf/MoquiLoadTestConf.xml',
    },
})
