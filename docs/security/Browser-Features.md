# What PASS's pages need of a browser

What the pages of the public sites need of a browser, and what happens in one without it. The features that the framework's
headers and cookies rely on, and what holds where a browser does not know them, are in the framework's
[Browser-Features](https://github.com/moqui/mr-moqui/blob/master/docs/security/Browser-Features.md); PASS's pages get the
same ones, with a content policy of their own that lets no other site's script run (`screen/Shared/Headers.js`).

## What a browser must have

| Feature | For | Without it |
| --- | --- | --- |
| HTTPS with TLS 1.2 or 1.3 | Everything | No connection, where the server opens HTTPS alone, as it is shipped |
| Cookies | Signing in, a cart, a checkout, and every form: a form is taken only with the session it was shown in | Pages can be read. A form is refused, as its session is not there |

JavaScript is not in this list. A PASS page is written whole by the server, and its links and forms work with no script.
One page needs it, the forum's composer.

## What a script adds

Each of these is loaded from the site itself and takes the place of a part of the page once it runs. Where it does not, as
JavaScript is off, the browser is too old for it, or it did not load, the part of the page that is there stays.

| Page | The script | Without it |
| --- | --- | --- |
| A product, the cart (`Shop/Purchase.qvue`, `Cart.qvue`) | The price of a choice at once, and a change to the cart with no new page | Forms: Show price, Add to cart, Update, Remove and a code each load the page again. The server decides price and stock in both |
| Checkout | None: each step is a form | - |
| The way to the payment page in the shop (`PaymentRelay`, `MethodRelay`) | Sends the form to the provider at once | A Continue button sends it, as it always does for an event's registration, whose pages have no script |
| The payment's result | Asks again until the payment is decided, for two minutes | Check again. The payment is not lost: the server asks the provider too |
| A forum topic (`Forum/Topics/TopicDetail.qvue`) | New posts as they come, reactions and polls in place, what was read | The posts and their forms as the server wrote them. When the script fails as it starts it says so, and they stay |
| Writing a topic or a post (`Forum/Compose.qvue`) | The whole page | A line that says the page needs JavaScript. Reading does not, and a member can answer by mail where the forum takes it |
| Smithy: writing an issue, editing a file, the diff tools, a running job's log (`Smithy/Islands`) | Rich text and a preview, a code editor, notes at a line and side by side, new lines of the log | A plain text field and Preview, a plain field, the page's own diff and forms, Refresh |
| Smithy: code in color | Colors | Plain text |
| A support request, feedback, a marketing form | A field that shows, or must be filled in, by the answer to another | Every field shows; the server applies the same rules when the form is sent |
| Signing in, a problem report | Looks whether the page's session is still the browser's before it sends | The form is sent as it is, and the server refuses one from another session |
| A customer's or supplier's list in a frame of the village (`assets/pass/framed.js`, where `pass@frame-origins` allows it) | Links to other pages open a tab | They are followed in the frame, where the browser shows an empty page. The village has a link to the page in a tab beside it |
| Leaving for another site, where the server asks first (`webapp@leave-notice`) | A question that names the site | The link is followed: only a script can ask |

## What single functions need

| Function | Needs | Without it |
| --- | --- | --- |
| The composer's copy of what was not sent | The tab's own storage (`sessionStorage`) | Where a browser blocks storage the composer does not open: it shows the message it has for an authority that does not answer, with Retry. Where storage is only full, a line says to save the draft before leaving |
| Paste, in a problem report | The clipboard, which a browser gives only over https or on `localhost` | The button is not there; the box takes a paste |
| New lines of a job's log at once | A web socket | The page asks every few seconds |
| The question before leaving, as a dialog of the page | The `dialog` element | The browser's own question |

No page asks a browser for its name or version. Nothing here is a check of who may do something: each such check is the
server's, and a page with no script is held to the same ones.
