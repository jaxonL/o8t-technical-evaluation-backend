interface QueuedTask<R = any> {
    task: () => Promise<R>;
    resolve: (value: R | PromiseLike<R>) => void;
    reject: (reason: any) => void;
}

export class ConcurrencyQueue {
    private queue: QueuedTask[] = [];
    public activeTasks = 0;
    constructor(public maxTasks: number) {
        if (maxTasks < 1) {
            throw new Error('Cannot create a queue with non-positive task count.');
        }
    }

    /**
     * adds a task to the queue, and attemps to trigger it.
     * the function itself is synchronous.
     *
     * can be awaitable on the return value to wait for the actual task execution.
     *
     * @returns a promise with the resolved value of the task. when the promise finishes indicates the task was finished.
     */
    add<R extends unknown = unknown>(task: () => Promise<R>): Promise<R> {
        const taskExecution = new Promise<R>((resolve, reject) => {
            this.queue.push({ task, resolve, reject });
        });

        // attempt execution
        this.tryExecuteNext();

        return taskExecution;
    }

    private async tryExecuteNext() {
        if (this.activeTasks < this.maxTasks && this.queue.length) {
            // has tasks, can execute
            this.activeTasks++;
            // note: using pop (O(1)) instead of shift (O(n)) for faster execution.
            const queuedTask = this.queue.pop();
            if (!queuedTask) {
                return;
            }
            const { task, resolve, reject } = queuedTask;
            try {
                const result = await task();
                resolve(result);
            } catch (e) {
                reject(e);
            } finally {
                this.activeTasks--;
                // start next task
                this.tryExecuteNext();
            }
        }
    }
}
