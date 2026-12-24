# Controls of the public applications

What PASS adds to the framework's controls: the fields a caller may send, what its decisions look at, its data
and its records of events. The pages and operations are in the [attack surface](Attack-Surface-Apps-PASS.md);
the data's classes and the input rules are mr-mantle's
[Data-Classes](https://github.com/moqui/mr-mantle/blob/master/docs/security/Data-Classes.md) and
[Input-Rules](https://github.com/moqui/mr-mantle/blob/master/docs/security/Input-Rules.md).

## Fields

Every operation has a list of the fields it takes (mr-mantle's `ForumSchema.js` and `SmithySchema.js`, and the schemas
`PassAuthority.js` checks the others by). A field that is not in the list is refused before the operation runs, so a
caller cannot set one that the operation does not mean to take. Which record a role may read or change is each
operation's own check; there is no list of which role may read or change each field.

## What a decision looks at besides the user

| Attribute | Where | What it changes |
| --- | --- | --- |
| The requester's address | Sign-in, registration, recovery, verification, bearer links, shop search | Past the limit, refused until the window ends |
| The user name or email address given | Sign-in, registration and recovery | The same. Someone else can use it up for a name or address: another way to sign in, or waiting, helps |
| The site and the registered client | Every call of a frontend | A client acts for its own sites only |
| The age and use of a credential | A delegation: 15 minutes, extended by use up to 12 hours, or the server's absolute session limit when less; a bearer link: its dates, at most 366 days | Refused after |
| A changed password, or a closed account | A delegation | Ended |

The limits for a requester are in the attack surface, under Limits and Bearer links. None of these asks for more proof;
each only refuses.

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
| Server log, "PASS authority: a wrong client secret for ..." | The client's id and the address | As the server log |
| `ForumModerationAction` | What a moderator did, to what | No job removes it |
| `ForumJobRun` | A run of a forum's own work: rebuilds, retries, exports, erasure | Until the site's owner starts retention |
| `PortalPaymentAttempt` | An attempt to pay from a portal, and its outcome | No job removes it |
