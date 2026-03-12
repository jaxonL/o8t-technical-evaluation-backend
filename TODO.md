## Main tasks

-   [x] finish file storing API internals (4 hrs 9 min)
    -   [x] check test suite
    -   requirements:
        -   [x] files kept **in-memory** with "storage backend"
        -   [x] configurable chunk size
        -   [x] file integrity check through SHA-1
            -   [x] save file integrity check on upload
            -   [x] check file integrity on download

## Secondary tasks

-   [ ] keep an eye out for improvements (API/interfaces + tradeoffs)
-   [ ] ~~integrity check - common error~~ dropped due to time constraints
-   [x] parallel request limit
-   [ ] dev ops work:
    -   [ ] add pre-commit hook (e.g.: husky) so `npm run autoformat` is run before a commit
-   [x] spend time to structure this doc better (implementation decision, additional improvements, edge case consideration)

## Notes

### Implementation decisions

-   Assumptions: storage backend does not throw exceptions. I would have to implement try/catch if it does, and swap out `Promise.all` for `Promise.allSettled`.

-   Usage of `npm` over `yarn`: I previously had package dependency issues using yarn (I believe it was v1 at the time?) at our company, as yarn classic is technically in maintenance mode and resolved dependencies weirdly. We made it company policy to shift to `npm` actually. I hope it's understandable that I use `npm` for this (also have not set up `yarn` on my current machine).

-   Decision to add a `metadata` object per file: tradeoff of extra constant space per file in exchange for O(`chunkCount`) fetch + saving a checksum for the file upon upload. This helps avoid a whole storage scan, allows confirming chunk size validity, and allows for checking file corruption before returning it.

    -   The decision to add a specific naming (e.g.: `:metadata` post-fix for metadata key, `file:` prefix for everything in consdieration of more file types stored in the same server) shot me in the foot. Considering the hidden testsuite, I shouldn't modify the existing one to match. Instead:
        -   removed `file:` prefix;
        -   `metadata` JSON string saved directly under the `filename` key (helps pass tests too);
        -   continue chunks (postfixed with `:<number>`) as usual.

-   Briefly entertained the idea of a per-chunk checksum to identify which chunk is corrupted, but decided against it as it's not very useful if there's no way of recreating a corrupted chunk.

-   Would be nice to be able to specify the type of the retrieved document for the `StorageBackend` and wrapper functions for fetching metadata versus file if we decide on the file chunking details. Alternatively, the wrapper functions for storing metadata versus chunk can be added as part of the `AppFileStorage`'s API.

-   Implementing `parallel` => Some backend storage systems can configure the number of max concurrent operations. I _think_ it also makes sense to be controlled by the storage backend API instead of the file storage API, but that would be for any operations (so if the server is processing two requests at the same time, regardless of up/down, it would max out at the concurrency value and would not be confidurable per operation).

    -   I considered an "easier", batched approach implementation of having an array of operations that were kicked off, and to always check its length against the provided `parallel` number. If the length equaled `parallel`, then we await the whole array, reset the array, and continue on the list of operations. The downside is that it's not quite leveraging concurrency as efficiently as it could, as all `parallel` requests need to have been finished before the next batch of `parallel`-number operations can be started.
    -   Requirements for what needs to be sequential:
        -   when uploading a file: hash generation, reading the stream's chunk (size update and chunk index increment doesn't need to be sequential, assuming both operations are atomic).
        -   when downloading a file: reassembling the chunks (after all have been read). Generating the file's chunk keys can be done upfront.
    -   It makes sense to to go with a queue system, to fully leverage concurrency (when a task is done, trigger the next task).
    -   ~~Might need a way to reference a batch of jobs, so that the upload can wait for the entirety of the file to be uploaded (same with download)~~ Instead of having the new concurrency interface deal with batches, save the ordered promises externally and use `Promise.all`

-   On commit times: when doing this challenge, I took breaks in between, so commit times have > 4 hours difference. However, I have tracked the actual time spent on the project through my own pomodoro sessions.

    -   Mar 11: 4 hrs 9 min for the initial part (setup, getting familiar with stream, chunking, file upload/download).
    -   Mar 12:
        -   spent 1 hr on tests (for previous upload/download)
        -   spent 1 hr 40 min on
            -   parallel tests: ~45 min
            -   implementation ~55 min
        -   spent 10 minutes improving this document

### Edge cases/open questions

-   What happens if `fileName` is duped in the same upload session?

    -   Things we can do:
        -   Override the previous file + chunks (which is the current implementation, without cleaning up chunks that are greater than the current chunk size);
        -   Error and reject the file;
        -   Provide a separate name to the file automatically, but then we'd need to return said name to the user in the request.

-   `downloadFile` returns `Buffer` asynchronously as part of the API, so the assumption here is that all files fit in memory. If the file is too big to be saved and concatenated in memory, we would to return a stream instead.

-   Not sure what the `verifyChecksum` storage function is for... It would not work with the current implementation where the key with name `fileName` refers to the metadata.
