import { ReadStream } from 'node:fs';
import type { ReadableStream } from 'node:stream/web';
import { inject, injectable } from 'tsyringe';

import { StorageBackend } from './storage-backend/storage-backend';
import { StorageBackendToken } from '../ioc-tokens';
import { computeChecksum, confirmNonNullChunks } from './helpers';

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

interface FileMetadata {
    /** total file size in bytes */
    size: number;
    /** SHA-1 checksum of the full file */
    checksum: string;
    /** total number of chunks for this file */
    chunkCount: number;
    /** size of individual chunks; specified during upload */
    chunkSize: number;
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
        fileName: string,
        _chunkSize: number,
        _parallel: number
    ): Promise<void> {
        const fileMetadataName = this.getFileMetadataKey(fileName);

        // unhandled edge case: what if fileName already exists?
        // for now, we don't need to clean stuff up, as we save the total chunk count

        // get file size
        // chunk name = fileName:<chunkIndex>

        // upload fileMetadata
        // process by chunks (in parallel or in sync)
    }

    public async downloadFile(fileName: string, _parallel: number): Promise<Buffer> {
        const fileMetadataName = this.getFileMetadataKey(fileName);
        const fileMetadataStr = await this.backend.get(fileMetadataName);
        if (!fileMetadataStr) {
            // file does not exist
            throw new Error(`File ${fileName} not found`);
        }

        // TODO: do this in a more type-safe way
        const fileMetadata = JSON.parse(fileMetadataStr) as FileMetadata;

        // TODO(parallel): update to limit parallel requests
        const chunkPromises = [];
        for (let i = 0; i < fileMetadata.chunkCount; i++) {
            const chunkName = this.getFileChunkKey(fileName, i);
            // TODO: optimise chunk corruption detection by failing early here
            chunkPromises.push(this.backend.getBuffer(chunkName));
        }

        const resolvedChunks = await Promise.all(chunkPromises);
        if (!confirmNonNullChunks(resolvedChunks)) {
            // TODO(integrity): throw specific error type
            throw new Error(`File ${fileName} is corrupted.`);
        }
        // reconstruct the buffer only if chunk exists
        const fullFile = Buffer.concat(resolvedChunks);
        // confirm not corrupted
        const computedChecksum = computeChecksum(fullFile);
        if (computedChecksum !== fileMetadata.checksum) {
            // TODO(integrity): throw specific error type
            throw new Error(`File ${fileName} is corrupted.`);
        }
        return fullFile;
    }

    public async listUploadedFiles(): Promise<string[]> {
        return this.backend.keys('file:*');
    }
}
