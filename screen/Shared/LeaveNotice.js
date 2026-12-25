/* The notice before a link leaves for another site (ASVS 3.7.3), where webapp-list/webapp[webroot]@leave-notice is on, as the
 * staff applications have it: the script of assets/pass/leave-notice.js, with its words in the visitor's language. The PASS
 * shell (Header.html.fancy) and a themed Shop page (Shop/ShopTheme.js) have it in their head; with the setting off, as
 * shipped, a page is as it was. CC0 plus patent grant. */
const esc = (text) =>
    String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
function tag() {
    if (ec.factory.getConfValue('webapp-list/webapp[webroot]@leave-notice') !== 'true') return ''
    const words = {
        title: ec.l10n.localize('Leave this site?'),
        note: ec.l10n.localize('This link goes to {host}, another site with its own rules for your data.'),
        open: ec.l10n.localize('Leave'),
        stay: ec.l10n.localize('Stay'),
    }
    return (
        '<script src="/assets/pass/leave-notice.js?v=1" defer' +
        Object.entries(words)
            .map(([name, text]) => ' data-' + name + '="' + esc(text) + '"')
            .join('') +
        '></script>'
    )
}
;({ tag })
