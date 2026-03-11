import { ReadStream } from 'node:fs';
import type { ReadableStream } from 'node:stream/web';
import { inject, injectable } from 'tsyringe';

import { StorageBackend } from './storage-backend/storage-backend';
import { StorageBackendToken } from '../ioc-tokens';

export interface FileStorage {
    /**
     * Upload file should handle a web standards ReadableStream and put the file into the storage backend.
     *
     * Chunk size is a parameter that should be used to determine the size of "chunks" of the file to store in
     * the storagebackend.
     *
     * Note: parallel is a "bonus" feature that should control the number of parallel requests made to the
     * storage backend
     */
    uploadFile(
        fileStream: ReadableStream<Uint8Array> | ReadStream,
        fileName: string,
        chunkSize: number,
        _parallel?: number
    ): Promise<void>;

    /**
     * Download file should return the full file that was uploaded by the given `fileName` as a Buffer.
     *
     * Note: parallel is a "bonus" feature that should control the number of parallel requests made to the
     * storage backend
     */
    downloadFile(fileName: string, _parallel?: number): Promise<Buffer>;

    /**
     * List uploaded files is primarily used in unit tests and would be a method for debugging. Therefore, it
     * does not need to be highly performant (for example might use `SCAN` or `KEYS` with a redis implementation).
     */
    listUploadedFiles(): Promise<string[]>;
}

type StoredFileKeyPrefix = `file:${string}:`;
type StoredFileMetadataKey = `${StoredFileKeyPrefix}metadata`;
type StoredFileChunkKey = `${StoredFileKeyPrefix}${number}`;

// assumptions: StorageBackend.get, StorageBackend.getBuffer never throws

@injectable()
export class AppFileStorage implements FileStorage {
    constructor(@inject(StorageBackendToken) private backend: StorageBackend) {
        console.log('TODO: implement AppFileStorage', this.backend);
    }

    private getFileKeyPrefix(fileName: string): StoredFileKeyPrefix {
        return `file:${fileName}:`;
    }

    private getFileMetadataKey(fileName: string): StoredFileMetadataKey {
        return `${this.getFileKeyPrefix(fileName)}metadata`;
    }

    private getFileChunkKey(fileName: string, chunkIndex: number): StoredFileChunkKey {
        if (chunkIndex < 0) {
            // TODO: use out of bounds error
            throw new Error('Chunk index must be non-negative.');
        }
        return `${this.getFileKeyPrefix(fileName)}${chunkIndex}`;
    }

    public async uploadFile(
        _fileStream: ReadableStream<Uint8Array> | ReadStream,
        _fileName: string,
        _chunkSize: number,
        _parallel: number
    ): Promise<void> {}

    public async downloadFile(fileName: string, _parallel: number): Promise<Buffer> {
        throw new Error(`File ${fileName} not found`);
    }

    public async listUploadedFiles(): Promise<string[]> {
        return [];
    }
}
