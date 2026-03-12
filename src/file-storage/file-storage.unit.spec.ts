import { describe, it, beforeEach } from 'vitest';
import { ReadableStream } from 'node:stream/web';
import { faker } from '@faker-js/faker';
import { AppFileStorage, FileStorage } from './file-storage';
import { StorageBackend } from './storage-backend/storage-backend';
import { TestStorageBackend } from './storage-backend/test-backend';
import { InstrumentedTestStorageBackend } from './storage-backend/instrumented-test-backend';

function* stringToByteIterable(str: string, chunkSize: number): Generator<Uint8Array, void, undefined> {
    const encoder = new TextEncoder();
    const encoded = encoder.encode(str);

    for (let i = 0; i < encoded.length; i += chunkSize) {
        // Ensure no padding by slicing only the available bytes
        yield encoded.subarray(i, Math.min(i + chunkSize, encoded.length));
    }
}

async function stringToReadableStream(
    str: string,
    chunkSize: number = Number.MAX_SAFE_INTEGER
): Promise<ReadableStream<Uint8Array>> {
    return new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of stringToByteIterable(str, chunkSize)) {
                controller.enqueue(chunk);
            }
            controller.close();
        },
    });
}

/** helper to get chunks for the file */
async function getChunks(
    backend: StorageBackend,
    fileName: string,
    expectedChunks: number
): Promise<(Buffer | null)[]> {
    const chunkPromises = [];
    for (let i = 0; i < expectedChunks; i++) {
        chunkPromises.push(backend.getBuffer(`${fileName}:${i}`));
    }
    return Promise.all(chunkPromises);
}

describe('FileStorage', () => {
    let backend: StorageBackend;
    let fileStorage: FileStorage;

    beforeEach(async () => {
        backend = new TestStorageBackend();
        fileStorage = new AppFileStorage(backend);
    });

    it('should allow uploading a file and list it afterward', async ({ expect }) => {
        const fileName = 'testFile.txt';

        const fileContent = 'This is a test file for abstract testing';
        const fileReadable = await stringToReadableStream(fileContent);

        await fileStorage.uploadFile(fileReadable, fileName, 1024);

        const uploadedFiles = await fileStorage.listUploadedFiles();
        expect(uploadedFiles).toContain(fileName);

        // expecting only 1 chunk
        const chunks = await getChunks(backend, fileName, 1);
        expect(chunks).toHaveLength(1);
        expect(chunks[0]?.length).toEqual(fileContent.length);
    });

    it('should chunk a file properly when stream chunk size matches upload chunk size', async ({
        expect,
    }) => {
        const fileName = 'testFile.txt';
        const chunkSize = 8;

        const fileContent = 'This is a test file for abstract testing'; // 1 char = 1 byte
        const expectedChunks = Math.ceil(fileContent.length / chunkSize);
        const fileReadable = await stringToReadableStream(fileContent, chunkSize);

        await fileStorage.uploadFile(fileReadable, fileName, chunkSize);

        const uploadedFiles = await fileStorage.listUploadedFiles();
        expect(uploadedFiles).toContain(fileName);
        const chunks = await getChunks(backend, fileName, expectedChunks);
        expect(chunks).toHaveLength(expectedChunks);
        for (let i = 0; i < chunks.length - 1; i++) {
            expect(chunks[i]?.length).toEqual(chunkSize);
        }
        // last chunk
        expect(chunks[chunks.length - 1]?.length).toBeLessThanOrEqual(chunkSize);
    });

    it('should chunk a file properly when stream chunk size is smaller than upload chunk size', async ({
        expect,
    }) => {
        const fileName = 'testFile.txt';
        const chunkSize = 8;

        const fileContent = 'This is a test file for abstract testing';
        const expectedChunks = Math.ceil(fileContent.length / chunkSize);
        const fileReadable = await stringToReadableStream(fileContent, 3);

        await fileStorage.uploadFile(fileReadable, fileName, chunkSize);

        const uploadedFiles = await fileStorage.listUploadedFiles();
        expect(uploadedFiles).toContain(fileName);

        const chunks = await getChunks(backend, fileName, expectedChunks);
        expect(chunks).toHaveLength(expectedChunks);
        for (let i = 0; i < chunks.length - 1; i++) {
            expect(chunks[i]?.length).toEqual(chunkSize);
        }
        // last chunk
        expect(chunks[chunks.length - 1]?.length).toBeLessThanOrEqual(chunkSize);
    });

    it('should chunk a file properly when stream chunk size is bigger than upload chunk size', async ({
        expect,
    }) => {
        const fileName = 'testFile.txt';
        const chunkSize = 3;

        const fileContent = 'This is a test file for abstract testing';
        const expectedChunks = Math.ceil(fileContent.length / chunkSize);
        const fileReadable = await stringToReadableStream(fileContent, 7);

        await fileStorage.uploadFile(fileReadable, fileName, chunkSize);

        const uploadedFiles = await fileStorage.listUploadedFiles();
        expect(uploadedFiles).toContain(fileName);

        const chunks = await getChunks(backend, fileName, expectedChunks);
        expect(chunks).toHaveLength(expectedChunks);
        for (let i = 0; i < chunks.length - 1; i++) {
            expect(chunks[i]?.length).toEqual(chunkSize);
        }
        // last chunk
        expect(chunks[chunks.length - 1]?.length).toBeLessThanOrEqual(chunkSize);
    });

    it('should download a previously uploaded file and match its content', async ({ expect }) => {
        const fileName = 'testFile.txt';
        const fileContent = 'This is a test file for download functionality.';
        const fileReadable = await stringToReadableStream(fileContent);
        // Upload the file
        await fileStorage.uploadFile(fileReadable, fileName, 256);

        // Download the file to a new location
        const downloadedBuffer = await fileStorage.downloadFile('testFile.txt');
        const downloadedContent = downloadedBuffer.toString('utf8');

        expect(downloadedContent).toBe(fileContent);
    });

    it('should download a previously uploaded and chunked file (stream chunk size matches upload chunk size)', async ({
        expect,
    }) => {
        const fileName = 'testFile.txt';
        const chunkSize = 8;

        const fileContent = 'This is a test file for download functionality.'; // 1 char = 1 byte
        const fileReadable = await stringToReadableStream(fileContent, chunkSize);

        await fileStorage.uploadFile(fileReadable, fileName, chunkSize);

        // Download the file to a new location
        const downloadedBuffer = await fileStorage.downloadFile('testFile.txt');
        const downloadedContent = downloadedBuffer.toString('utf8');

        expect(downloadedContent).toBe(fileContent);
    });

    it('should download a previously uploaded and chunked file (stream chunk size smaller than upload chunk size)', async ({
        expect,
    }) => {
        const fileName = 'testFile.txt';
        const chunkSize = 8;

        const fileContent = 'This is a test file for download functionality.'; // 1 char = 1 byte
        const fileReadable = await stringToReadableStream(fileContent, 3);

        await fileStorage.uploadFile(fileReadable, fileName, chunkSize);

        // Download the file to a new location
        const downloadedBuffer = await fileStorage.downloadFile('testFile.txt');
        const downloadedContent = downloadedBuffer.toString('utf8');

        expect(downloadedContent).toBe(fileContent);
    });

    it('should download a previously uploaded and chunked file (stream chunk size larger than upload chunk size)', async ({
        expect,
    }) => {
        const fileName = 'testFile.txt';
        const chunkSize = 4;

        const fileContent = 'This is a test file for download functionality.'; // 1 char = 1 byte
        const fileReadable = await stringToReadableStream(fileContent, 7);

        await fileStorage.uploadFile(fileReadable, fileName, chunkSize);

        // Download the file to a new location
        const downloadedBuffer = await fileStorage.downloadFile('testFile.txt');
        const downloadedContent = downloadedBuffer.toString('utf8');

        expect(downloadedContent).toBe(fileContent);
    });

    it('should list all uploaded files', async ({ expect }) => {
        const files = ['file1.txt', 'file2.txt', 'file3.txt'];

        for (const fileName of files) {
            const fileReadable = await stringToReadableStream(`Content for ${fileName}`);
            await fileStorage.uploadFile(fileReadable, fileName, 1024);
        }

        const uploadedFiles = await fileStorage.listUploadedFiles();
        expect(uploadedFiles).toEqual(expect.arrayContaining(files));
    });

    it('should throw an error when downloading a non-existent file', async ({ expect }) => {
        await expect(fileStorage.downloadFile('nonExistentFile.txt')).rejects.toThrow(
            /File nonExistentFile.txt not found/
        );
    });

    describe('parallel check', () => {
        let fileContent: string;
        let fileSize: number;
        let fileName: string;
        let chunkSize: number;
        let streamSize: number;
        let instrumentedBackend: InstrumentedTestStorageBackend;

        beforeEach(async () => {
            instrumentedBackend = new InstrumentedTestStorageBackend(50);
            fileStorage = new AppFileStorage(instrumentedBackend);
            chunkSize = faker.number.int({ min: 20, max: 512 });
            streamSize = faker.number.int({ min: 2, max: chunkSize / 2 });
            // times 5 to ensure at least some testing of parallelism
            fileSize = faker.number.int({ min: chunkSize * 5, max: chunkSize * 20 });
            fileContent = faker.string.alphanumeric(fileSize);
            fileName = faker.system.commonFileName('txt');
        });

        it('should upload the file sequentially when parallel is not provided (parallel = 1)', async ({
            expect,
        }) => {
            const fileReadable = await stringToReadableStream(fileContent, streamSize);
            // Upload the file
            await fileStorage.uploadFile(fileReadable, fileName, chunkSize);
            expect(instrumentedBackend.hadConcurrentRequest).toBe(false);
            expect(instrumentedBackend.maxConcurrentRequests).toBe(1);
        });

        it('should upload the file respecting parallel count', async ({ expect }) => {
            const fileReadable = await stringToReadableStream(fileContent, streamSize);
            // Upload the file
            await fileStorage.uploadFile(fileReadable, fileName, chunkSize, 3);
            expect(instrumentedBackend.hadConcurrentRequest).toBe(true);
            expect(instrumentedBackend.maxConcurrentRequests).toBeLessThanOrEqual(3);
        });

        it('should download the file sequentially when parallel is not provided (parallel = 1)', async ({
            expect,
        }) => {
            const fileReadable = await stringToReadableStream(fileContent);
            // Upload the file
            await fileStorage.uploadFile(fileReadable, fileName, chunkSize);
            instrumentedBackend.reset();

            await fileStorage.downloadFile(fileName);
            expect(instrumentedBackend.hadConcurrentRequest).toBe(false);
            expect(instrumentedBackend.maxConcurrentRequests).toBe(1);
        });

        it('should download the file respecting parallel count', async ({ expect }) => {
            const fileReadable = await stringToReadableStream(fileContent);
            // Upload the file
            await fileStorage.uploadFile(fileReadable, fileName, chunkSize);
            instrumentedBackend.reset();

            await fileStorage.downloadFile(fileName, 3);
            expect(instrumentedBackend.hadConcurrentRequest).toBe(true);
            expect(instrumentedBackend.maxConcurrentRequests).toBe(3);
        });
    });
});
