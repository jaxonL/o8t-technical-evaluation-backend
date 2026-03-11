import { describe, it } from 'vitest';
import crypto from 'node:crypto';
import { computeChecksum } from './helpers';

describe('Incremental checksum equivalence', () => {
    it('should produce the same checksum when updated incrementally vs all at once', ({ expect }) => {
        // Create test data
        const chunk1 = Buffer.from('Hello ');
        const chunk2 = Buffer.from('world! ');
        const chunk3 = Buffer.from('This is a test.');
        const fullBuffer = Buffer.concat([chunk1, chunk2, chunk3]);

        // Method 1: computeChecksum on full buffer
        const checksumFullBuffer = computeChecksum(fullBuffer);

        // Method 2: Incremental hashing
        const hash = crypto.createHash('sha1');
        hash.update(chunk1);
        hash.update(chunk2);
        hash.update(chunk3);
        const checksumIncremental = hash.digest('hex');

        // Assert they're equal
        expect(checksumIncremental).toBe(checksumFullBuffer);
    });

    it('should work with larger random data', ({ expect }) => {
        // Generate random buffer (simulate real file data)
        const fullBuffer = Buffer.alloc(1024 * 100); // 100 KB
        for (let i = 0; i < fullBuffer.length; i++) {
            fullBuffer[i] = Math.floor(Math.random() * 256);
        }

        // Method 1: All at once
        const checksumFull = computeChecksum(fullBuffer);

        // Method 2: Split into chunks and hash incrementally
        const chunkSize = 1024 * 10; // 10 KB chunks
        const hash = crypto.createHash('sha1');

        for (let i = 0; i < fullBuffer.length; i += chunkSize) {
            const chunk = fullBuffer.subarray(i, Math.min(i + chunkSize, fullBuffer.length));
            hash.update(chunk);
        }

        const checksumIncremental = hash.digest('hex');

        // Assert equivalence
        expect(checksumIncremental).toBe(checksumFull);
    });

    it('should handle Buffer slices correctly (memory pooling test)', ({ expect }) => {
        // Create a large buffer (simulating memory pool)
        const largeBuffer = Buffer.alloc(1000);
        for (let i = 0; i < 1000; i++) {
            largeBuffer[i] = i % 256;
        }

        // Create slices (these share the underlying ArrayBuffer)
        const slice1 = largeBuffer.subarray(0, 100);
        const slice2 = largeBuffer.subarray(100, 300);
        const slice3 = largeBuffer.subarray(300, 500);

        // Method 1: Concat slices, then hash
        const fullBuffer = Buffer.concat([slice1, slice2, slice3]);
        const checksumFull = computeChecksum(fullBuffer);

        // Method 2: Hash slices incrementally
        const hash = crypto.createHash('sha1');
        hash.update(slice1);
        hash.update(slice2);
        hash.update(slice3);
        const checksumIncremental = hash.digest('hex');

        // Should be equal (verifies byteOffset handling)
        expect(checksumIncremental).toBe(checksumFull);
    });
});
