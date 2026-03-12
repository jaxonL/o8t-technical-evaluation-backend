import crypto from 'node:crypto';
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

interface ProcessChunkParams {
    /** hash for the processed chunks */
    hash: crypto.Hash;
    /** processed file size in bytes */
    currentFileSize: number;
    /** current processed buffer */
    buffer: Buffer<ArrayBuffer>;
    /** current chunk index */
    index: number;
    /** max chunk size in bytes */
    chunkSize: number;
    /** name of file */
    fileName: string;
}

// assumptions: StorageBackend.get, StorageBackend.getBuffer, StorageBackend.set never throws
// assumptions: file always has a non-empty name

@injectable()
export class AppFileStorage implements FileStorage {
    constructor(@inject(StorageBackendToken) private backend: StorageBackend) {
        // console.log('TODO: implement AppFileStorage', this.backend);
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

    private async processChunk(
        chunk: Buffer,
        { hash, currentFileSize, buffer, chunkSize, index, fileName }: ProcessChunkParams
    ): Promise<ProcessChunkParams> {
        hash.update(chunk);
        currentFileSize += chunk.length;

        // always append to current buffer
        buffer = Buffer.concat([buffer, chunk]);

        // save chunks
        while (buffer.length >= chunkSize) {
            const chunkName = this.getFileChunkKey(fileName, index);
            // since newly added chunkSize is not guaranteed to be exactly the right size
            const chunkToStore = buffer.subarray(0, chunkSize);
            // save current buffer as a chunk
            await this.backend.set(chunkName, chunkToStore);
            // increment index
            index += 1;
            // shift to next storable chunk in buffer
            buffer = buffer.subarray(chunkSize);
        }

        return {
            hash,
            currentFileSize,
            buffer,
            chunkSize,
            index,
            fileName,
        };
    }

    public async uploadFile(
        fileStream: ReadableStream<Uint8Array> | ReadStream,
        fileName: string,
        chunkSize: number,
        _parallel: number
    ): Promise<void> {
        const fileMetadataName = this.getFileMetadataKey(fileName);

        let totalSizeInBytes = 0;
        let chunkIndex = 0;
        let buffer = Buffer.alloc(0);
        const fileHash = crypto.createHash('sha1');

        // currently -- sequential

        if (fileStream instanceof ReadStream) {
            // Handle Node.js ReadStream
            for await (const chunk of fileStream) {
                // chunk is already Buffer
                const {
                    index,
                    currentFileSize,
                    buffer: updatedBuffer,
                } = await this.processChunk(chunk, {
                    hash: fileHash,
                    index: chunkIndex,
                    currentFileSize: totalSizeInBytes,
                    buffer,
                    chunkSize,
                    fileName,
                });
                chunkIndex = index;
                buffer = updatedBuffer;
                totalSizeInBytes = currentFileSize;
            }
            // store last chunk (remaning data)
            if (buffer.length) {
                const chunkName = this.getFileChunkKey(fileName, chunkIndex);
                await this.backend.set(chunkName, buffer);
                chunkIndex++;
            }
        } else {
            // Handle Web ReadableStream
            const reader = fileStream.getReader();
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) {
                        // store last chunk (remaning data)
                        if (buffer.length) {
                            const chunkName = this.getFileChunkKey(fileName, chunkIndex);
                            await this.backend.set(chunkName, buffer);
                            chunkIndex++;
                        }
                        break;
                    }
                    const chunk = Buffer.from(value);
                    const {
                        index,
                        currentFileSize,
                        buffer: updatedBuffer,
                    } = await this.processChunk(chunk, {
                        hash: fileHash,
                        index: chunkIndex,
                        currentFileSize: totalSizeInBytes,
                        buffer,
                        chunkSize,
                        fileName,
                    });
                    chunkIndex = index;
                    buffer = updatedBuffer;
                    totalSizeInBytes = currentFileSize;
                }
            } finally {
                reader.releaseLock();
            }
        }

        // store metadata
        const fileMetadata: FileMetadata = {
            chunkCount: chunkIndex,
            size: totalSizeInBytes,
            checksum: fileHash.digest('hex'),
            chunkSize,
        };

        await this.backend.set(fileMetadataName, JSON.stringify(fileMetadata));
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
        // console.log(computedChecksum, fileMetadata.checksum)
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
