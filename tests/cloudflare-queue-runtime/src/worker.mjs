import { DurableObject } from "cloudflare:workers";
import { EzeroOfflineCallQueue } from "../../../signaling/cloudflare/src/offline_call_queue_do_v1.mjs";

export class QueueRuntimeTestObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.queue = new EzeroOfflineCallQueue(ctx, env);
  }

  fetch(request) {
    return this.queue.fetch(request);
  }

  alarm() {
    return this.queue.alarm();
  }
}

export default {
  async fetch() {
    return new Response("test-only worker", { status: 404 });
  }
};
