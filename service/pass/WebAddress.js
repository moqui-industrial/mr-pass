// A web address as the parser an outbound call uses reads it (WebUtilities.urlParts), so that what a script decides by a host or an
// origin is about the place a call or a browser goes to (ASVS 1.5.3). No script reads a host by a pattern of its own (mr-mantle SourceRules
// "v5.0.0-1.5.3: ..."). It is mr-mantle's service/mantle/other/WebAddress.js: a frontend runs PASS without Mantle.
// The parser takes more than an address a person types: a \ is a /, a user name may stand before the host, a line break is left out.
const REFUSED = /[\s\\<>"`\u0000-\u001f\u007f]/
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\/(?=[^/])/i
const HTTPS = ['https']
const WEB = ['https', 'http']

/**
 * The parts of an absolute web address, or null for any other text, an address of another scheme, with a user name or with a
 * character no address has (white space, a quote, an angle bracket, a backslash).
 *
 * - scheme and host in lower case (an IPv6 host without its brackets), port always a number;
 * - authority: the host as an address writes it, with its port when that is not the scheme's own; origin: scheme://authority;
 * - path: normalized, with no . or .. part and percent-encoded, which is what is asked for;
 * - tail: what stands after the host in the text as it was given (path, query and fragment), to store or show.
 */
function addressOf(value, schemes = HTTPS) {
    const text = String(value ?? '')
    if (REFUSED.test(text) || !SCHEME.test(text)) return null
    const parts = WebUtilities.urlParts(text)
    if (!parts?.host || !schemes.includes(parts.scheme)) return null
    const rest = text.slice(text.indexOf('://') + 3)
    const end = rest.search(/[/?#]/)
    // an empty user name (https://@host) is none to the parser
    if (parts.userInfo != null || (end < 0 ? rest : rest.slice(0, end)).includes('@')) return null
    const own = { https: 443, http: 80 }[parts.scheme]
    const authority =
        (parts.host.includes(':') ? '[' + parts.host + ']' : parts.host) + (parts.port === own ? '' : ':' + parts.port)
    return {
        scheme: parts.scheme,
        host: parts.host,
        port: parts.port,
        authority,
        origin: parts.scheme + '://' + authority,
        path: parts.path,
        tail: end < 0 ? '' : rest.slice(end),
    }
}
// An address's origin as a page's Content-Security-Policy may name it, or null: a host of letters, digits, dots and hyphens only,
// so nothing else reaches the policy (which has no way to write an IPv6 address).
function policyOrigin(value, schemes = HTTPS) {
    const address = addressOf(value, schemes)
    return address && /^[a-z0-9.-]+$/.test(address.host) ? address.origin : null
}
;({ addressOf, policyOrigin, WEB })
