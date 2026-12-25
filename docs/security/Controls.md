# Controls of the public applications

What PASS adds to the framework's controls: the fields a caller may send, what its decisions look at, its data
and its records of events. The pages and operations are in the [attack surface](Attack-Surface-Apps-PASS.md);
the data's classes and the input rules are mr-mantle's
[Data-Classes](https://github.com/moqui/mr-mantle/blob/master/docs/security/Data-Classes.md) and
[Input-Rules](https://github.com/moqui/mr-mantle/blob/master/docs/security/Input-Rules.md). What the pages need of a
browser is in [Browser-Features](Browser-Features.md).

## Fields

Every operation has a list of the fields it takes (mr-mantle's `ForumSchema.js` and `SmithySchema.js`, and the schemas
`PassAuthority.js` checks the others by). A field that is not in the list is refused before the operation runs, so a
caller cannot set one that the operation does not mean to take.

A record is answered to who may read it, and a write is taken from who may do the operation. An answer is made of named fields,
so nothing else of the record's row goes with it. Within a record the fields go by role as below; an operator is who runs the
sites of the organization a site belongs to, and may do what the site's owner may.

### The forum and its members

| Fields | Read by | Changed by |
| --- | --- | --- |
| A site's name, language and time zone | Anyone | The owner |
| A site's organization | The owner | An operator who is limited to no organization |
| A site's mail settings, routes, rules and policies, and the list of its members | The owner | The owner |
| A member's state and role | The member, and the site's staff | The owner. A member may leave, and then nobody but they brings them back |
| A member's trust level, activity and sanctions | The site's staff. Who moderates one category or one repository alone reads the sanctions, the actions and the count of posts there, and no more of the member | A sanction: staff of a higher rank than the member. The level: the owner |
| A profile: handle, display name, picture, bio, language, time zone | As the member chose: anyone, members, or nobody else. Handle, name and picture are beside each post of theirs whatever they chose | The member |
| Who may see the profile | The member | The member |
| The email address of an account | The account alone; no profile, list of members or post has it. Staff see the address that a held mail came from | The account |
| A post's text and files | Who reads the topic. While it is held or rejected its author and the staff; once deleted its text is answered to nobody | The author for a time the site sets, and the staff; of a wiki post, members who may write there |
| A post's earlier versions | Who reads the post, until the author or the staff hides them; then these two | Nobody |
| A topic's pin, listing, slow mode and timers | Who reads the topic; the timers the moderators | The moderators |
| A private conversation | Its participants. The staff read a post of it only when a participant reports it, with the one before and after | Its participants |
| A report: who made it, why, and the staff's notes | The site's staff. Who decides a report on a repository or a group and is not of the site's staff is not told who made it | The staff add notes |

### Smithy

| Fields | Read by | Changed by |
| --- | --- | --- |
| A repository's or a group's name, description and files | Who may view it | Files: a Developer, by the branch's rules. The rest: an Owner |
| Who may view it, its members and their roles | Who may view it. A member's display name only where their profile shows it to the reader, else the handle | An Owner |
| Branch rules, webhooks, mirrors | A Maintainer, but for what a rule asks, which a merge request shows | A Maintainer |
| The secret of a webhook, the credential of a mirror, a pipeline's secret, an environment's token | Nobody: only that there is one | A Maintainer |
| An issue | Who may view the repository; a confidential one its reporter and the Owners | Its author for a time, and a Reporter |
| A draft release | A Maintainer | A Maintainer |
| An SSH key or an access token | The account; the token itself once, as it is made | The account |

### The shop, billing, support, supplier and sales pages

| Fields | Read by | Changed by |
| --- | --- | --- |
| An order, a return, an invoice, a quote | The customer's account, or who holds its link | The customer only cancels, returns, pays or answers it. From an order's link this also needs a code mailed to the order's address |
| Cost, margin, the staff's notes and messages among them | Nobody here | Nobody here |
| A price | Anyone, or the customer it is for | Nobody here; what a page sends as a price is not read |
| A stock level | As words (In stock, Low stock), never the number | Nobody here |
| An address | The account it is of. Of a door or gate code only that there is one | The account |
| A saved card: brand, last four digits, expiry | The account. The number is given to the payment provider and never to this server | The account, after a recent sign-in: added or ended, never changed |
| How a payment ended | The customer. Who has only the key that the provider sends back is told paid, declined, pending or failed, and no amount | Nobody here: the server asks the provider |
| A case's messages and shared files | The customer who may see the case | The customer adds a reply or a file |
| A quote request's prices and note, a bill, a delivery | The supplier it was sent to | The same, on the lines of that order alone |

## What a decision looks at besides the user

| Attribute | Where | What it changes |
| --- | --- | --- |
| The requester's address | Sign-in, registration, recovery, verification, bearer links, shop search | Past the limit, refused until the window ends |
| The user name or email address given | Sign-in, registration and recovery | The same. Someone else can use it up for a name or address: another way to sign in, or waiting, helps |
| The site and the registered client | Every call of a frontend | A client acts for its own sites only |
| The age and use of a credential | A delegation: 15 minutes, extended by use up to 12 hours, or the server's absolute session limit when less; a bearer link: its dates, at most 366 days | Refused after |
| A changed password, or a closed account | A delegation | Ended |
| The time since the sign-in | Changing who holds an owner's or a category's rights; adding an SSH key or an access token; adding or ending a saved card, and changing the card of a subscription | Past five minutes, asks for a sign-in again, and the page has the link to it |
| The time since the form was shown, where `pass@form-min-seconds` is set | The public forms ([Deployment](../Deployment.md#forms-sent-faster-than-a-person-fills-them-in)) | Sent sooner, nothing is made; the form can be sent again |

The limits for a requester are in the attack surface, under Limits and Bearer links. Only the time since the sign-in asks for
more proof; each of the others only refuses.

## Data

The classes are those of the documents named above; PASS has these of its own.

| Class | What PASS keeps of it | Besides the class's protection |
| --- | --- | --- |
| Secret | Bearer links, registration and delegation tokens | Only a digest is stored |
| Restricted | Private conversations, the messages of a case, and mail held for a sender with no account | Read by the people in it; staff read a private conversation only from a participant's report |
| Confidential | Public accounts (name, address), orders and cases | Answered to the account or the link it belongs to; registration and recovery say the same whether or not an address has an account |
| Public | Posts, repositories and pages that a site shows to anyone | - |

How long each is kept is in mr-mantle's
[Data-Classes](https://github.com/moqui/mr-mantle/blob/master/docs/security/Data-Classes.md#how-long-it-is-kept).

## Records of events

Besides the framework's [logs](https://github.com/moqui/mr-moqui/blob/master/docs/security/Logs.md), on the authority:

| Record | What is in it | Kept |
| --- | --- | --- |
| Server log, "PASS request ... failed (...)" | Each operation that did not succeed for a frontend on another server or over the REST API: refused for its sign-in, its rights, a limit, a link or its input, or a fault. An id that the answer has too, the kind of failure, the account or that it was a visitor, the site, the operation, the client and the reason. Where the frontend runs in the authority itself, the framework's line of the failed service says the same of the account and the reason | As the server log |
| Server log, "PASS authority: a wrong client secret for ..." | The client's id and the address | As the server log |
| Server log, "Public ... file refused: ..." and "... could not be scanned" | A visitor's file whose content is not the type it says, or that the scanner refused or did not answer for | As the server log |
| Server log, "PASS form ... sent too soon ..." | On the frontend: a public form sent before its time, where that is set: which form, and the site | As the server log |
| `ForumModerationAction` | What a moderator did, to what | No job removes it |
| `ForumJobRun` | A run of a forum's own work: rebuilds, retries, exports, erasure | Until the site's owner starts retention |
| `PortalPaymentAttempt` | An attempt to pay from a portal, and its outcome | No job removes it |
