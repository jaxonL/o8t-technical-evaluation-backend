## main tasks

-   [ ] finish file storing API internals
    -   [ ] check test suite
    -   requirements:
        -   [ ] files kept **in-memory** with "storage backend"
        -   [ ] configurable chunk size
        -   [ ] file integrity check through SHA-1
        -   [ ] file integrity check on upload
        -   [x] file integrity check on download

## secondary

-   [ ] keep an eye out for improvements (API/interfaces + tradeoffs)
-   [ ] integrity check - common error
-   [ ] parallel request limit

## notes

-   usage of `npm` over `yarn`: I previously had package dependency issues using yarn (i believe it was v1 at the time?) at our company, as yarn classic is technically in maintenance mode and resolved dependencies weirdly. We made it company policy to shift to `npm` actually. I hope it's understandable that I use `npm` for this (also have not set up `yarn` on my current machine).

-   what happens if `fileName` is duped in the same upload session? do we override the previous files? do we error? does the server provide a separate name?

-   could be per-chunk checksum instead; to identify which chunk is corrupted (but not very useful if there's no way of recreating the corrupted chunk)

-   decision to add a `metadata` object per file: tradeoff of extra constant space per file in exchange for O(chunkCount) fetch avoiding a scan + chunk size file validity + checksum saving

-   would be nice to be able to specify type of retrieved document for the storagebackend (?) and wrapper functions for fetching metadata versus file if we decide on the file chunking details.

-   `downloadFile` returns `Buffer` asynchronously -- assumption here is that all files fit in memory. if the file is too big, we'll need to stream it.
