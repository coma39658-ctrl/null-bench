// Test-only entrypoint. No public routes, service bindings, or production config.
export { EzeroOfflineCallQueue } from "../../signaling/cloudflare/src/offline_call_queue_do_v1.mjs";
export { EzeroFriendshipRelationship } from "../../signaling/ezero-friendship-registry-v1/worker.mjs";

export default {
  async fetch() {
    return new Response("Not Found", { status: 404 });
  }
};
