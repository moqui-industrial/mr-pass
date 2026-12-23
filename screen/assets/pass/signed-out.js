(() => {
    'use strict'
    // The page a sign-out lands on (Account/Settings for a visitor not signed in): the unsent posts the composer kept in this
    // tab (Forum/Compose.qvue) go with the session, and what an older version kept in localStorage.
    for (const store of [sessionStorage, localStorage])
        for (const key of Object.keys(store)) if (key.startsWith('pass-compose')) store.removeItem(key)
})()
