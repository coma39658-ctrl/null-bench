// Deterministic single-process serialization model only; not a Worker/DO lock.
export class SerialQueueMock {
  #tail = Promise.resolve();
  run(task) {
    const result = this.#tail.then(task);
    this.#tail = result.catch(() => {});
    return result;
  }
}
