import { TestStorageBackend } from './test-backend';
import { StoredValue } from './storage-backend';

/**
 * Instrumented version of TestStorageBackend that tracks concurrency for testing.
 *
 * This backend wraps the TestStorageBackend and adds observability to measure:
 * - Number of active (in-flight) requests at any given time
 * - Maximum concurrent requests observed during operation
 * - Simulated async delay to make concurrency observable in tests
 *
 * This is used in tests to verify that parallel operations respect concurrency limits.
 */
export class InstrumentedTestStorageBackend extends TestStorageBackend {
    /** current number of in-flight requests */
    public activeRequests = 0;

    /**
     * whether the backend served concurrent requests
     * 
     * since we only check if maxConcurrentRequests <= parallel param in the tests,
     * we need to see if concurrency was actually used when parallel > 1 (otherwise we
     * may get a false positive for maxConcurrentRequests = 1 and parallel > 1)
     */
    public hadConcurrentRequest = false;

    /** Maximum number of concurrent requests observed */
    public maxConcurrentRequests = 0;

    /** delay in milliseconds to simulate async work (makes concurrency observable) */
    private delayMs: number;

    constructor(delayMs = 10) {
        super();
        this.delayMs = delayMs;
    }

    /**
     * reset max concurrent request counter between tests
     *
     * @throws if there are still active requests in progress
     */
    public reset(): void {
        if (this.activeRequests !== 0) {
            throw new Error(`reset() called with ${this.activeRequests} in-flight requests`);
        }
        this.maxConcurrentRequests = 0;
        this.hadConcurrentRequest = false;
    }

    /**
     * track concurrency for set operations
     */
    async set(key: string, value: StoredValue): Promise<void> {
        this.trackStart();
        try {
            await super.set(key, value);
            await this.simulateDelay();
        } finally {
            this.trackEnd();
        }
    }

    /**
     * track concurrency for get operations
     */
    async get(key: string): Promise<string | null> {
        this.trackStart();
        try {
            const result = await super.get(key);
            await this.simulateDelay();
            return result;
        } finally {
            this.trackEnd();
        }
    }

    /**
     * track concurrency for getBuffer operations
     */
    async getBuffer(key: string): Promise<Buffer | null> {
        this.trackStart();
        try {
            const result = await super.getBuffer(key);
            await this.simulateDelay();
            return result;
        } finally {
            this.trackEnd();
        }
    }

    /**
     * track start of an operation
     */
    private trackStart(): void {
        this.activeRequests++;
        if (!this.hadConcurrentRequest && this.maxConcurrentRequests > 1) {
            this.hadConcurrentRequest = true;
        }
        if (this.activeRequests > this.maxConcurrentRequests) {
            this.maxConcurrentRequests = this.activeRequests;
        }
    }

    /**
     * track end of an operation
     */
    private trackEnd(): void {
        this.activeRequests--;
    }

    /**
     * simulate async work with a delay
     */
    private async simulateDelay(): Promise<void> {
        if (this.delayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, this.delayMs));
        }
    }
}
