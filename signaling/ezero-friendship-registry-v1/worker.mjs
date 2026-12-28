const PROTOCOL = "E-ZERO-TRUST-1";
const APPROVAL_PATH = "/v1/relationships/approve";
const AUTH_PATH = "/v1/authorize-call";
const FINGERPRINT_RE = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const ID_RE = /^[A-Za-z0-9_-]{32}$/;
const RELATIONSHIP_RE = /^[a-f0-9]{64}$/;
const MAX_BODY = 16 * 1024;
const CALL_TTL_MS = 30_000;
const MAX_USED_CALLS = 256;

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
function exactKeys(value, expected) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}
function constantTimeSecretMatch(candidate, expected) {
  if (typeof candidate !== "string" || typeof expected !== "string" ||
      candidate.length < 32 || expected.length < 32) return false;
  const a = new TextEncoder().encode(candidate);
  const b = new TextEncoder().encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  throw new Error("REGISTRY_CANONICAL_INVALID");
}
function decode(value, expectedBytes) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("REGISTRY_BASE64_INVALID");
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4);
  let binary;
  try { binary = atob(padded); } catch (_) { throw new Error("REGISTRY_BASE64_INVALID"); }
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  if (expectedBytes && bytes.length !== expectedBytes) throw new Error("REGISTRY_BASE64_LENGTH_INVALID");
  return bytes;
}
async function sha256Hex(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
}
async function fingerprint(spki) {
  const digest = await crypto.subtle.digest("SHA-256", decode(spki));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
}
async function validateTranscript(t, now = Date.now()) {
  const keys = ["createdAt","inviteExpiresAt","inviteIssuedAt","inviteNonce","participants","protocol","purpose","roomId","v"];
  if (!exactKeys(t, keys) || t.v !== 1 || t.protocol !== PROTOCOL || t.purpose !== "mutual-contact-save" ||
      !ID_RE.test(t.roomId || "") || !ID_RE.test(t.inviteNonce || "") ||
      !Number.isSafeInteger(t.inviteIssuedAt) || !Number.isSafeInteger(t.inviteExpiresAt) ||
      !Number.isSafeInteger(t.createdAt) || t.inviteExpiresAt <= now ||
      t.inviteExpiresAt <= t.inviteIssuedAt || t.inviteExpiresAt - t.inviteIssuedAt > 90_000 ||
      t.createdAt < t.inviteIssuedAt || t.createdAt > t.inviteExpiresAt ||
      !Array.isArray(t.participants) || t.participants.length !== 2) throw new Error("REGISTRY_TRANSCRIPT_INVALID");
  const [a,b] = t.participants;
  if (!exactKeys(a, ["fingerprint","publicKeySpki"]) || !exactKeys(b, ["fingerprint","publicKeySpki"]) ||
      !FINGERPRINT_RE.test(a.fingerprint || "") || !FINGERPRINT_RE.test(b.fingerprint || "") ||
      !(a.fingerprint < b.fingerprint)) throw new Error("REGISTRY_PARTICIPANTS_INVALID");
  for (const p of t.participants) if (await fingerprint(p.publicKeySpki) !== p.fingerprint) {
    throw new Error("REGISTRY_PARTICIPANT_KEY_MISMATCH");
  }
  return t;
}
async function validateApproval(transcript, approval) {
  if (!exactKeys(approval, ["signerFingerprint","transcriptHash","signature"])) throw new Error("REGISTRY_APPROVAL_INVALID");
  const participant = transcript.participants.find(p => p.fingerprint === approval.signerFingerprint);
  if (!participant) throw new Error("REGISTRY_APPROVAL_SIGNER_UNKNOWN");
  const transcriptBytes = new TextEncoder().encode(canonical(transcript));
  if (approval.transcriptHash !== await sha256Hex(transcriptBytes)) throw new Error("REGISTRY_TRANSCRIPT_HASH_MISMATCH");
  const key = await crypto.subtle.importKey("spki", decode(participant.publicKeySpki),
    { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
  const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
    decode(approval.signature, 64), transcriptBytes);
  if (!valid) throw new Error("REGISTRY_APPROVAL_SIGNATURE_INVALID");
  return true;
}

async function validateV2Transcript(t, now = Date.now(), publicOrigin = "") {
  const keys = ["inviteExpiresAt","inviteIssuedAt","inviteNonce","inviterFingerprint","origin","participants","protocol","purpose","roomId","v"];
  if (!exactKeys(t, keys) || t.v !== 2 || t.protocol !== "E-ZERO-TRUST-2" ||
      t.purpose !== "consented-invite-auto-save" || t.origin !== publicOrigin ||
      !ID_RE.test(t.roomId || "") || !ID_RE.test(t.inviteNonce || "") ||
      !Number.isSafeInteger(t.inviteIssuedAt) || !Number.isSafeInteger(t.inviteExpiresAt) ||
      t.inviteExpiresAt <= now || t.inviteExpiresAt <= t.inviteIssuedAt ||
      t.inviteExpiresAt - t.inviteIssuedAt > 90_000 ||
      !FINGERPRINT_RE.test(t.inviterFingerprint || "") ||
      !Array.isArray(t.participants) || t.participants.length !== 2) throw new Error("REGISTRY_V2_TRANSCRIPT_INVALID");
  const [a,b] = t.participants;
  if (!exactKeys(a, ["fingerprint","publicKeySpki"]) || !exactKeys(b, ["fingerprint","publicKeySpki"]) ||
      !FINGERPRINT_RE.test(a.fingerprint || "") || !FINGERPRINT_RE.test(b.fingerprint || "") ||
      !(a.fingerprint < b.fingerprint) || !t.participants.some(p => p.fingerprint === t.inviterFingerprint)) {
    throw new Error("REGISTRY_V2_PARTICIPANTS_INVALID");
  }
  for (const p of t.participants) if (await fingerprint(p.publicKeySpki) !== p.fingerprint) throw new Error("REGISTRY_V2_PARTICIPANT_KEY_MISMATCH");
}
async function validateV2Handshake(transcript, role, proof) {
  if (!exactKeys(proof, ["payload","signature"]) || !exactKeys(proof.payload,
      ["challenge","challengeExpiresAt","fingerprint","inviteNonce","origin","protocol","publicKeySpki","role","roomId","v"])) throw new Error("REGISTRY_V2_HANDSHAKE_INVALID");
  const p = proof.payload;
  const participant = transcript.participants.find(x => x.fingerprint === p.fingerprint);
  if (!participant || p.v !== 1 || p.protocol !== "E-ZERO-SIGNAL-HELLO-1" ||
      p.origin !== transcript.origin || p.roomId !== transcript.roomId || p.inviteNonce !== transcript.inviteNonce ||
      p.role !== role || p.publicKeySpki !== participant.publicKeySpki ||
      !/^[A-Za-z0-9_-]{43}$/.test(p.challenge || "") || !Number.isSafeInteger(p.challengeExpiresAt) ||
      p.challengeExpiresAt < transcript.inviteIssuedAt || p.challengeExpiresAt > transcript.inviteExpiresAt + 30_000) {
    throw new Error("REGISTRY_V2_HANDSHAKE_BINDING_INVALID");
  }
  const key = await crypto.subtle.importKey("spki", decode(participant.publicKeySpki), { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
  if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, decode(proof.signature, 64), new TextEncoder().encode(canonical(p)))) {
    throw new Error("REGISTRY_V2_HANDSHAKE_SIGNATURE_INVALID");
  }
}

async function legacyFingerprint(spki) {
  const digest = await crypto.subtle.digest("SHA-256", decode(spki));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
async function validateLegacyCrossCertification(record, body, now = Date.now()) {
  if (!exactKeys(body, ["protocol","relationshipId","statement","proofs"]) ||
      body.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REGISTER-1" ||
      body.relationshipId !== record.relationshipId || record.status !== "ACTIVE" ||
      !exactKeys(body.statement, ["protocol","version","origin","relationshipId","nonce","issuedAt","expiresAt","participants"])) {
    throw new Error("CROSS_CERTIFICATION_REQUEST_INVALID");
  }
  const s = body.statement;
  if (s.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1" || s.version !== 1 ||
      s.origin !== (record.transcript?.origin || "") || s.relationshipId !== record.relationshipId ||
      !/^[a-f0-9]{32}$/.test(s.nonce || "") ||
      !Number.isSafeInteger(s.issuedAt) || !Number.isSafeInteger(s.expiresAt) ||
      Math.abs(now - s.issuedAt) > 30_000 || s.expiresAt <= now ||
      s.expiresAt <= s.issuedAt || s.expiresAt > now + 120_000 ||
      s.expiresAt - s.issuedAt > 120_000 ||
      !Array.isArray(s.participants) || s.participants.length !== 2) {
    throw new Error("CROSS_CERTIFICATION_STATEMENT_INVALID");
  }
  const legacySeen = new Set();
  const v2Seen = new Set();
  const participantKeys = ["legacyFingerprint","v2Fingerprint","v2PublicKeySpki"];
  for (const p of s.participants) {
    if (!exactKeys(p, participantKeys) || !/^[a-f0-9]{64}$/.test(p.legacyFingerprint || "") ||
        !FINGERPRINT_RE.test(p.v2Fingerprint || "") ||
        typeof p.v2PublicKeySpki !== "string" || !/^[A-Za-z0-9_-]{50,240}$/.test(p.v2PublicKeySpki) ||
        legacySeen.has(p.legacyFingerprint) || v2Seen.has(p.v2Fingerprint)) {
      throw new Error("CROSS_CERTIFICATION_PARTICIPANT_INVALID");
    }
    legacySeen.add(p.legacyFingerprint);
    v2Seen.add(p.v2Fingerprint);
    const v2 = record.transcript?.participants?.find(x => x.fingerprint === p.v2Fingerprint);
    if (!v2 || v2.publicKeySpki !== p.v2PublicKeySpki || await fingerprint(p.v2PublicKeySpki) !== p.v2Fingerprint) {
      throw new Error("CROSS_CERTIFICATION_V2_PARTICIPANT_MISMATCH");
    }
  }
  if (!(s.participants[0].legacyFingerprint < s.participants[1].legacyFingerprint)) {
    throw new Error("CROSS_CERTIFICATION_PARTICIPANT_ORDER_INVALID");
  }
  if (!Array.isArray(body.proofs) || body.proofs.length !== 2) {
    throw new Error("CROSS_CERTIFICATION_PROOFS_INVALID");
  }
  const statementBytes = new TextEncoder().encode(canonical(s));
  const statementHash = await sha256Hex(statementBytes);
  const proofSeen = new Set();
  const mappings = [];
  for (const proof of body.proofs) {
    if (!exactKeys(proof, ["protocol","signerLegacyFingerprint","signerLegacyPublicKeySpki",
        "signerV2Fingerprint","statementHash","legacySignature","v2Signature"]) ||
        proof.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-PROOF-1" ||
        proof.statementHash !== statementHash ||
        !/^[a-f0-9]{64}$/.test(proof.signerLegacyFingerprint || "") ||
        !FINGERPRINT_RE.test(proof.signerV2Fingerprint || "") ||
        typeof proof.signerLegacyPublicKeySpki !== "string" ||
        !/^[A-Za-z0-9_-]{50,240}$/.test(proof.signerLegacyPublicKeySpki) ||
        proofSeen.has(proof.signerLegacyFingerprint)) {
      throw new Error("CROSS_CERTIFICATION_PROOF_INVALID");
    }
    proofSeen.add(proof.signerLegacyFingerprint);
    const participant = s.participants.find(x => x.legacyFingerprint === proof.signerLegacyFingerprint);
    if (!participant || participant.v2Fingerprint !== proof.signerV2Fingerprint ||
        await legacyFingerprint(proof.signerLegacyPublicKeySpki) !== proof.signerLegacyFingerprint) {
      throw new Error("CROSS_CERTIFICATION_LEGACY_KEY_BINDING_INVALID");
    }
    const key = await crypto.subtle.importKey("spki", decode(proof.signerLegacyPublicKeySpki),
      { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
    if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
        decode(proof.legacySignature, 64), statementBytes)) {
      throw new Error("CROSS_CERTIFICATION_LEGACY_SIGNATURE_INVALID");
    }
    const v2Key = await crypto.subtle.importKey("spki", decode(participant.v2PublicKeySpki),
      { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
    if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, v2Key,
        decode(proof.v2Signature, 64), statementBytes)) {
      throw new Error("CROSS_CERTIFICATION_V2_SIGNATURE_INVALID");
    }
    mappings.push({
      legacyFingerprint: proof.signerLegacyFingerprint,
      legacyPublicKeySpki: proof.signerLegacyPublicKeySpki,
      v2Fingerprint: proof.signerV2Fingerprint
    });
  }
  if (proofSeen.size !== 2 || s.participants.some(p => !proofSeen.has(p.legacyFingerprint))) {
    throw new Error("CROSS_CERTIFICATION_PROOF_PARTICIPANTS_MISMATCH");
  }
  return { statementHash, mappings };
}


async function validateLegacyCrossCertificationRevocation(record, body, now = Date.now()) {
  if (!exactKeys(body, ["protocol","relationshipId","statement","signature"]) ||
      body.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REVOKE-1" ||
      body.relationshipId !== record.relationshipId || record.status !== "ACTIVE" ||
      !exactKeys(body.statement, ["protocol","version","origin","relationshipId","legacyBindingStatementHash",
        "revocationId","nonce","issuedAt","expiresAt","revokerV2Fingerprint"])) {
    throw new Error("CROSS_CERTIFICATION_REVOCATION_REQUEST_INVALID");
  }
  const s = body.statement;
  const binding = record.legacyBinding;
  if (!binding || !["ACTIVE","REVOKED"].includes(binding.status) ||
      s.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REVOCATION-1" || s.version !== 1 ||
      s.origin !== (record.transcript?.origin || "") || s.relationshipId !== record.relationshipId ||
      s.legacyBindingStatementHash !== binding.statementHash ||
      !/^[a-f0-9]{32}$/.test(s.revocationId || "") || !/^[a-f0-9]{32}$/.test(s.nonce || "") ||
      !Number.isSafeInteger(s.issuedAt) || !Number.isSafeInteger(s.expiresAt) ||
      s.expiresAt <= s.issuedAt || s.expiresAt - s.issuedAt > 120_000 ||
      !FINGERPRINT_RE.test(s.revokerV2Fingerprint || "")) {
    throw new Error("CROSS_CERTIFICATION_REVOCATION_STATEMENT_INVALID");
  }
  const mapped = binding.participants?.find(p => p.v2Fingerprint === s.revokerV2Fingerprint);
  const participant = record.transcript?.participants?.find(p => p.fingerprint === s.revokerV2Fingerprint);
  if (!mapped || !participant || await fingerprint(participant.publicKeySpki) !== s.revokerV2Fingerprint) {
    throw new Error("CROSS_CERTIFICATION_REVOCATION_SIGNER_UNKNOWN");
  }
  const statementBytes = new TextEncoder().encode(canonical(s));
  const statementHash = await sha256Hex(statementBytes);
  const key = await crypto.subtle.importKey("spki", decode(participant.publicKeySpki),
    { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
  if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
      decode(body.signature, 64), statementBytes)) {
    throw new Error("CROSS_CERTIFICATION_REVOCATION_SIGNATURE_INVALID");
  }
  if (binding.status === "REVOKED") {
    const prior = binding.revocation;
    if (prior && prior.statementHash === statementHash && prior.revocationId === s.revocationId &&
        prior.signerV2Fingerprint === s.revokerV2Fingerprint) {
      return { statementHash, idempotent: true };
    }
    throw new Error("CROSS_CERTIFICATION_ALREADY_REVOKED");
  }
  if (Math.abs(now - s.issuedAt) > 30_000 || s.expiresAt <= now ||
      s.expiresAt > now + 120_000) {
    throw new Error("CROSS_CERTIFICATION_REVOCATION_TIME_INVALID");
  }
  return { statementHash, idempotent: false, signerV2Fingerprint: s.revokerV2Fingerprint, statement: s };
}

async function readJson(request) {
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) throw new Error("REGISTRY_BODY_TOO_LARGE");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY) throw new Error("REGISTRY_BODY_TOO_LARGE");
  try { return JSON.parse(raw); } catch (_) { throw new Error("REGISTRY_JSON_INVALID"); }
}
function errorStatus(error) {
  if (/TOO_LARGE/.test(error.message)) return 413;
  if (/CONFLICT|ALREADY_REVOKED|SEQUENCE_REPLAY/.test(error.message)) return 409;
  if (/INVALID|MISMATCH|UNKNOWN|SIGNATURE|HASH/.test(error.message)) return 400;
  return 503;
}


async function legacyPairObjectName(a, b) {
  const pair = [a, b].sort();
  return sha256Hex(new TextEncoder().encode("E-ZERO-LEGACY-FRIEND-PAIR-1:" + pair.join(":")));
}

export class EzeroLegacyFriendPair {
  constructor(ctx, env) { this.ctx = ctx; this.env = env || {}; }
  async fetch(request) {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        const url = new URL(request.url);
        const body = await readJson(request);
        if (url.pathname === "/read") {
          if (!exactKeys(body, ["actorLegacyFingerprint","targetLegacyFingerprint"]) ||
              !/^[a-f0-9]{64}$/.test(body.actorLegacyFingerprint || "") ||
              !/^[a-f0-9]{64}$/.test(body.targetLegacyFingerprint || "") ||
              body.actorLegacyFingerprint === body.targetLegacyFingerprint) {
            return json({ error: "LEGACY_PAIR_READ_INVALID" }, 400);
          }
          const states = await this.ctx.storage.get("states") || {};
          return json({ states });
        }
        if (url.pathname !== "/update" ||
            !exactKeys(body, ["statement","signature","publicKeySpki"])) {
          return json({ error: "NOT_FOUND" }, 404);
        }
        const s = body.statement;
        const fields = ["protocol","version","origin","relationshipId","legacyBindingStatementHash",
          "actorLegacyFingerprint","targetLegacyFingerprint","actorV2Fingerprint","blocked","sequence","nonce","issuedAt","expiresAt"];
        if (!exactKeys(s, fields) || s.protocol !== "E-ZERO-LEGACY-FRIEND-ACCESS-1" || s.version !== 1 ||
            !RELATIONSHIP_RE.test(s.relationshipId || "") ||
            !/^[a-f0-9]{64}$/.test(s.actorLegacyFingerprint || "") ||
            !/^[a-f0-9]{64}$/.test(s.targetLegacyFingerprint || "") ||
            s.actorLegacyFingerprint === s.targetLegacyFingerprint ||
            !FINGERPRINT_RE.test(s.actorV2Fingerprint || "") ||
            typeof s.blocked !== "boolean" || !Number.isSafeInteger(s.sequence) || s.sequence < 1 ||
            !/^[a-f0-9]{32}$/.test(s.nonce || "") ||
            !Number.isSafeInteger(s.issuedAt) || !Number.isSafeInteger(s.expiresAt) ||
            Math.abs(Date.now() - s.issuedAt) > 30_000 || s.expiresAt <= Date.now() ||
            s.expiresAt > Date.now() + 120_000 || s.expiresAt <= s.issuedAt ||
            s.expiresAt - s.issuedAt > 120_000 ||
            typeof s.origin !== "string" || !/^[a-f0-9]{64}$/.test(s.legacyBindingStatementHash || "") ||
            typeof body.publicKeySpki !== "string" ||
            await fingerprint(body.publicKeySpki) !== s.actorV2Fingerprint) {
          return json({ error: "LEGACY_PAIR_UPDATE_INVALID" }, 400);
        }
        const key = await crypto.subtle.importKey("spki", decode(body.publicKeySpki),
          { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
        const bytes = new TextEncoder().encode(canonical(s));
        if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
            decode(body.signature, 64), bytes)) {
          return json({ error: "LEGACY_PAIR_SIGNATURE_INVALID" }, 400);
        }
        const states = await this.ctx.storage.get("states") || {};
        const prior = states[s.actorLegacyFingerprint];
        const statementHash = await sha256Hex(bytes);
        if (prior && prior.sequence === s.sequence && prior.statementHash === statementHash &&
            prior.signature === body.signature) {
          return json({ accepted: true, idempotent: true, sequence: prior.sequence });
        }
        if (prior && s.sequence <= prior.sequence) return json({ error: "LEGACY_ACCESS_SEQUENCE_REPLAY" }, 409);
        states[s.actorLegacyFingerprint] = {
          actorLegacyFingerprint: s.actorLegacyFingerprint,
          targetLegacyFingerprint: s.targetLegacyFingerprint,
          actorV2Fingerprint: s.actorV2Fingerprint,
          legacyBindingStatementHash: s.legacyBindingStatementHash,
          blocked: s.blocked, sequence: s.sequence, statementHash,
          signature: body.signature, publicKeySpki: body.publicKeySpki,
          relationshipId: s.relationshipId, updatedAt: Date.now()
        };
        await this.ctx.storage.put("states", states);
        return json({ accepted: true, idempotent: false, sequence: s.sequence });
      } catch (error) {
        return json({ error: error?.message || "LEGACY_PAIR_FAILURE" }, errorStatus(error));
      }
    });
  }
}

export class EzeroFriendshipRelationship {
  constructor(ctx, env) { this.ctx = ctx; this.env = env || {}; }
  async fetch(request) {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const url = new URL(request.url);
    if (url.pathname !== "/approve" && url.pathname !== "/authorize" &&
        url.pathname !== "/register-v2" && url.pathname !== "/cross-certify" && url.pathname !== "/cross-certify/revoke" && url.pathname !== "/legacy-access/update" && url.pathname !== "/authorize-legacy-call" && url.pathname !== "/internal-read") return json({ error: "NOT_FOUND" }, 404);
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        const body = await readJson(request);

        if (url.pathname === "/internal-read") {
          if (!exactKeys(body, ["relationshipId"]) || !RELATIONSHIP_RE.test(body.relationshipId || "")) {
            return json({ error: "INTERNAL_READ_REQUEST_INVALID" }, 400);
          }
          const record = await this.ctx.storage.get("relationship");
          if (!record || record.relationshipId !== body.relationshipId || record.status !== "ACTIVE" ||
              !record.transcript || !Array.isArray(record.transcript.participants)) {
            return json({ error: "RELATIONSHIP_NOT_ACTIVE" }, 404);
          }
          return json({
            relationshipId: record.relationshipId,
            status: record.status,
            origin: record.transcript.origin || "",
            participants: record.transcript.participants.map(p => ({
              fingerprint: p.fingerprint,
              publicKeySpki: p.publicKeySpki
            }))
          });
        }

        if (url.pathname === "/cross-certify") {
          const record = await this.ctx.storage.get("relationship");
          if (!record || record.status !== "ACTIVE") return json({ error: "RELATIONSHIP_NOT_ACTIVE" }, 404);
          const validated = await validateLegacyCrossCertification(record, body);
          const prior = record.legacyBinding;
          if (prior && prior.statementHash !== validated.statementHash) {
            return json({ error: "CROSS_CERTIFICATION_MAPPING_CONFLICT" }, 409);
          }
          record.legacyBinding = prior || {
            protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1",
            statementHash: validated.statementHash,
            participants: validated.mappings,
            status: "ACTIVE",
            createdAt: Date.now()
          };
          record.updatedAt = Date.now();
          await this.ctx.storage.put("relationship", record);
          return json({
            protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-RESULT-1",
            relationshipId: record.relationshipId,
            statementHash: validated.statementHash,
            // An exact retry must report the persisted state. Never tell a client
            // that a previously revoked binding is ACTIVE.
            status: record.legacyBinding.status,
            idempotent: !!prior
          });
        }

        if (url.pathname === "/cross-certify/revoke") {
          const record = await this.ctx.storage.get("relationship");
          if (!record || record.status !== "ACTIVE") return json({ error: "RELATIONSHIP_NOT_ACTIVE" }, 404);
          const validated = await validateLegacyCrossCertificationRevocation(record, body);
          if (validated.idempotent) {
            return json({ protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REVOCATION-RESULT-1",
              relationshipId: record.relationshipId, status: "REVOKED", idempotent: true });
          }
          record.legacyBinding = {
            ...record.legacyBinding,
            status: "REVOKED",
            revokedAt: Date.now(),
            revocation: {
              protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REVOCATION-1",
              statementHash: validated.statementHash,
              revocationId: validated.statement.revocationId,
              signerV2Fingerprint: validated.signerV2Fingerprint,
              issuedAt: validated.statement.issuedAt,
              expiresAt: validated.statement.expiresAt,
              signature: body.signature
            }
          };
          record.updatedAt = Date.now();
          await this.ctx.storage.put("relationship", record);
          return json({ protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REVOCATION-RESULT-1",
            relationshipId: record.relationshipId, status: "REVOKED", idempotent: false });
        }

        if (url.pathname === "/register-v2") {
          if (!exactKeys(body, ["protocol","relationshipId","transcript","handshakes"]) ||
              body.protocol !== "E-ZERO-REGISTRY-V2-REGISTER-1" || !RELATIONSHIP_RE.test(body.relationshipId || "") ||
              !exactKeys(body.handshakes, ["host","guest"])) return json({ error: "REGISTRY_V2_REQUEST_INVALID" }, 400);
          await validateV2Transcript(body.transcript, Date.now(), body.transcript?.origin || "");
          await validateV2Handshake(body.transcript, "host", body.handshakes.host);
          await validateV2Handshake(body.transcript, "guest", body.handshakes.guest);
          const relationshipId = await sha256Hex(new TextEncoder().encode(canonical(body.transcript)));
          if (body.relationshipId !== relationshipId) return json({ error: "REGISTRY_V2_RELATIONSHIP_ID_MISMATCH" }, 400);
          const prior = await this.ctx.storage.get("relationship");
          if (prior && (prior.relationshipId !== relationshipId || canonical(prior.transcript) !== canonical(body.transcript))) {
            return json({ error: "RELATIONSHIP_CONFLICT" }, 409);
          }
          const record = prior || { relationshipId, transcript: body.transcript, approvals: {},
            status: "ACTIVE", registration: "SERVER_VERIFIED_MUTUAL_V2_HANDSHAKES", createdAt: Date.now() };
          record.status = "ACTIVE";
          record.updatedAt = Date.now();
          await this.ctx.storage.put("relationship", record);
          return json({ protocol: "E-ZERO-REGISTRY-RESULT-2", relationshipId, status: "ACTIVE" }, 200);
        }

        if (url.pathname === "/legacy-access/update") {
          const expected = ["protocol","relationshipId","statement","signature"];
          if (!exactKeys(body, expected) ||
              body.protocol !== "E-ZERO-LEGACY-FRIEND-ACCESS-UPDATE-1" ||
              !RELATIONSHIP_RE.test(body.relationshipId || "") ||
              !exactKeys(body.statement, ["protocol","version","origin","relationshipId","legacyBindingStatementHash",
                "actorLegacyFingerprint","targetLegacyFingerprint","actorV2Fingerprint","blocked","sequence","nonce","issuedAt","expiresAt"])) {
            return json({ error: "LEGACY_ACCESS_UPDATE_INVALID" }, 400);
          }
          const record = await this.ctx.storage.get("relationship");
          const binding = record?.legacyBinding;
          const s = body.statement;
          if (!record || record.status !== "ACTIVE" || !binding ||
              binding.status !== "ACTIVE" || binding.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1" ||
              body.relationshipId !== record.relationshipId ||
              s.protocol !== "E-ZERO-LEGACY-FRIEND-ACCESS-1" || s.version !== 1 ||
              s.origin !== (record.transcript?.origin || "") || s.relationshipId !== record.relationshipId ||
              s.legacyBindingStatementHash !== binding.statementHash ||
              !/^[a-f0-9]{64}$/.test(s.actorLegacyFingerprint || "") ||
              !/^[a-f0-9]{64}$/.test(s.targetLegacyFingerprint || "") ||
              s.actorLegacyFingerprint === s.targetLegacyFingerprint ||
              !FINGERPRINT_RE.test(s.actorV2Fingerprint || "") ||
              typeof s.blocked !== "boolean" ||
              !Number.isSafeInteger(s.sequence) || s.sequence < 1 ||
              !/^[a-f0-9]{32}$/.test(s.nonce || "") ||
              !Number.isSafeInteger(s.issuedAt) || !Number.isSafeInteger(s.expiresAt) ||
              Math.abs(Date.now() - s.issuedAt) > 30_000 ||
              s.expiresAt <= Date.now() || s.expiresAt > Date.now() + 120_000 ||
              s.expiresAt <= s.issuedAt || s.expiresAt - s.issuedAt > 120_000) {
            return json({ error: "LEGACY_ACCESS_UPDATE_BINDING_INVALID" }, 403);
          }
          const actor = binding.participants.find(p => p.legacyFingerprint === s.actorLegacyFingerprint);
          const target = binding.participants.find(p => p.legacyFingerprint === s.targetLegacyFingerprint);
          const participant = record.transcript.participants.find(p => p.fingerprint === s.actorV2Fingerprint);
          if (!actor || !target || actor === target || actor.v2Fingerprint !== s.actorV2Fingerprint ||
              !participant || participant.fingerprint !== actor.v2Fingerprint) {
            return json({ error: "LEGACY_ACCESS_ACTOR_MISMATCH" }, 403);
          }
          const statementBytes = new TextEncoder().encode(canonical(s));
          const statementHash = await sha256Hex(statementBytes);
          const key = await crypto.subtle.importKey("spki", decode(participant.publicKeySpki),
            { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
          if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
              decode(body.signature, 64), statementBytes)) {
            return json({ error: "LEGACY_ACCESS_SIGNATURE_INVALID" }, 400);
          }
          if (!this.env.LEGACY_FRIEND_PAIRS) return json({ error: "LEGACY_PAIR_LEDGER_UNAVAILABLE" }, 503);
          const pairName = await legacyPairObjectName(s.actorLegacyFingerprint, s.targetLegacyFingerprint);
          const pairId = this.env.LEGACY_FRIEND_PAIRS.idFromName(pairName);
          const pairResponse = await this.env.LEGACY_FRIEND_PAIRS.get(pairId).fetch("https://legacy-pair.internal/update", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ statement: s, signature: body.signature, publicKeySpki: participant.publicKeySpki })
          });
          if (!pairResponse || !pairResponse.ok) return pairResponse || json({ error: "LEGACY_PAIR_LEDGER_UNAVAILABLE" }, 503);
          const pairResult = await pairResponse.json();
          return json({ protocol: "E-ZERO-LEGACY-FRIEND-ACCESS-RESULT-1",
            relationshipId: record.relationshipId, blocked: s.blocked,
            sequence: s.sequence, idempotent: pairResult.idempotent === true });
        }

        if (url.pathname === "/authorize-legacy-call") {
          const expected = ["protocol","relationshipId","callerLegacyFingerprint","recipientLegacyFingerprint",
            "callerFingerprint","recipientFingerprint","callId","nonce","mode","expiresAt","signedInvite","expectedOrigin"];
          if (!exactKeys(body, expected) ||
              body.protocol !== "E-ZERO-LEGACY-SAVED-FRIEND-CALL-AUTH-1" ||
              !RELATIONSHIP_RE.test(body.relationshipId || "") ||
              !/^[a-f0-9]{64}$/.test(body.callerLegacyFingerprint || "") ||
              !/^[a-f0-9]{64}$/.test(body.recipientLegacyFingerprint || "") ||
              !FINGERPRINT_RE.test(body.callerFingerprint || "") ||
              !FINGERPRINT_RE.test(body.recipientFingerprint || "") ||
              body.callerFingerprint === body.recipientFingerprint ||
              !ID_RE.test(body.callId || "") || !ID_RE.test(body.nonce || "") ||
              !["audio","video"].includes(body.mode) ||
              !Number.isSafeInteger(body.expiresAt) || body.expiresAt <= Date.now() ||
              body.expiresAt > Date.now() + CALL_TTL_MS ||
              !exactKeys(body.signedInvite, ["payload","signature"]) ||
              !exactKeys(body.signedInvite.payload, ["callerFingerprint","callerPublicKeySpki","callId","expiresAt","issuedAt","mode","nonce","origin","protocol","recipientFingerprint","relationshipId","v"]) ||
              typeof body.signedInvite.signature !== "string") {
            return json({ error: "LEGACY_CALL_AUTH_REQUEST_INVALID" }, 400);
          }
          const record = await this.ctx.storage.get("relationship");
          const binding = record?.legacyBinding;
          if (!record || record.status !== "ACTIVE" || !binding || binding.status !== "ACTIVE" ||
              binding.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1" ||
              !Array.isArray(binding.participants) || binding.participants.length !== 2) {
            return json({ authorized: false, error: "LEGACY_CROSS_CERTIFICATION_NOT_ACTIVE" }, 403);
          }
          const callerMap = binding.participants.find(p => p.legacyFingerprint === body.callerLegacyFingerprint);
          const recipientMap = binding.participants.find(p => p.legacyFingerprint === body.recipientLegacyFingerprint);
          const caller = record.transcript?.participants?.find(p => p.fingerprint === body.callerFingerprint);
          const recipient = record.transcript?.participants?.find(p => p.fingerprint === body.recipientFingerprint);
          if (!callerMap || !recipientMap || callerMap === recipientMap ||
              callerMap.v2Fingerprint !== body.callerFingerprint ||
              recipientMap.v2Fingerprint !== body.recipientFingerprint ||
              !caller || !recipient || caller.fingerprint === recipient.fingerprint) {
            return json({ authorized: false, error: "LEGACY_CALL_PARTICIPANT_BINDING_MISMATCH" }, 403);
          }
          if (!this.env.LEGACY_FRIEND_PAIRS) return json({ authorized: false, error: "LEGACY_PAIR_LEDGER_UNAVAILABLE" }, 503);
          const pairName = await legacyPairObjectName(body.callerLegacyFingerprint, body.recipientLegacyFingerprint);
          const pairId = this.env.LEGACY_FRIEND_PAIRS.idFromName(pairName);
          const pairResponse = await this.env.LEGACY_FRIEND_PAIRS.get(pairId).fetch("https://legacy-pair.internal/read", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actorLegacyFingerprint: body.callerLegacyFingerprint,
              targetLegacyFingerprint: body.recipientLegacyFingerprint })
          });
          if (!pairResponse || !pairResponse.ok) return json({ authorized: false, error: "LEGACY_PAIR_LEDGER_UNAVAILABLE" }, 503);
          const pairState = await pairResponse.json();
          const accessStates = pairState.states || {};
          const callerAccess = accessStates[body.callerLegacyFingerprint];
          const recipientAccess = accessStates[body.recipientLegacyFingerprint];
          if (!callerAccess || !recipientAccess ||
              body.relationshipId !== record.relationshipId ||
              callerAccess.relationshipId !== record.relationshipId ||
              recipientAccess.relationshipId !== record.relationshipId ||
              callerAccess.legacyBindingStatementHash !== binding.statementHash ||
              recipientAccess.legacyBindingStatementHash !== binding.statementHash ||
              callerAccess.targetLegacyFingerprint !== body.recipientLegacyFingerprint ||
              recipientAccess.targetLegacyFingerprint !== body.callerLegacyFingerprint ||
              callerAccess.actorV2Fingerprint !== callerMap.v2Fingerprint ||
              recipientAccess.actorV2Fingerprint !== recipientMap.v2Fingerprint) {
            return json({ authorized: false, error: "LEGACY_FRIEND_ACCESS_STATE_UNKNOWN" }, 403);
          }
          if (callerAccess.blocked === true || recipientAccess.blocked === true) {
            return json({ authorized: false, error: "LEGACY_FRIEND_BLOCKED" }, 403);
          }
          if (callerAccess.blocked !== false || recipientAccess.blocked !== false) {
            return json({ authorized: false, error: "LEGACY_FRIEND_ACCESS_STATE_UNKNOWN" }, 403);
          }
          const now = Date.now();
          const invite = body.signedInvite.payload;
          if (body.expectedOrigin !== (record.transcript.origin || "") ||
              invite.v !== 1 || invite.protocol !== "E-ZERO-SAVED-FRIEND-CALL-1" ||
              invite.origin !== body.expectedOrigin ||
              invite.callerFingerprint !== caller.fingerprint ||
              invite.callerPublicKeySpki !== caller.publicKeySpki ||
              invite.recipientFingerprint !== recipient.fingerprint ||
              invite.relationshipId !== body.relationshipId ||
              invite.callId !== body.callId || invite.nonce !== body.nonce ||
              invite.mode !== body.mode || invite.expiresAt !== body.expiresAt ||
              !Number.isSafeInteger(invite.issuedAt) || invite.issuedAt > now + 5_000 ||
              invite.expiresAt <= now || invite.expiresAt <= invite.issuedAt ||
              invite.expiresAt - invite.issuedAt > CALL_TTL_MS) {
            return json({ error: "LEGACY_CALL_AUTH_INVITE_BINDING_INVALID" }, 400);
          }
          const key = await crypto.subtle.importKey("spki", decode(caller.publicKeySpki),
            { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
          if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
              decode(body.signedInvite.signature, 64), new TextEncoder().encode(canonical(invite)))) {
            return json({ error: "LEGACY_CALL_AUTH_SIGNATURE_INVALID" }, 400);
          }
          const used = (await this.ctx.storage.get("usedCalls") || []).filter(x => x.expiresAt > now);
          const inviteDigest = await sha256Hex(new TextEncoder().encode(canonical(body.signedInvite)));
          const prior = used.find(x => x.callId === body.callId || x.nonce === body.nonce);
          if (prior) {
            if (prior.callId === body.callId && prior.nonce === body.nonce &&
                prior.inviteDigest === inviteDigest && prior.legacyRelationshipId === body.relationshipId) {
              return json({ authorized: true, relationshipId: record.relationshipId,
                legacyAuthorized: true, idempotent: true });
            }
            return json({ error: "LEGACY_CALL_REPLAY_REJECTED" }, 409);
          }
          used.push({ callId: body.callId, nonce: body.nonce, expiresAt: body.expiresAt,
            inviteDigest, legacyRelationshipId: body.relationshipId });
          await this.ctx.storage.put("usedCalls", used.slice(-MAX_USED_CALLS));
          return json({ authorized: true, relationshipId: record.relationshipId,
            legacyAuthorized: true, idempotent: false });
        }

        if (url.pathname === "/approve") {
          if (!exactKeys(body, ["protocol","relationshipId","transcript","approval"]) ||
              body.protocol !== "E-ZERO-REGISTRY-APPROVAL-1") return json({ error: "REQUEST_INVALID" }, 400);
          const transcript = await validateTranscript(body.transcript);
          const relationshipId = await sha256Hex(new TextEncoder().encode(canonical(transcript)));
          if (body.relationshipId !== relationshipId || !RELATIONSHIP_RE.test(body.relationshipId)) {
            return json({ error: "RELATIONSHIP_ID_MISMATCH" }, 400);
          }
          await validateApproval(transcript, body.approval);
          let record = await this.ctx.storage.get("relationship");
          if (record && (record.relationshipId !== relationshipId || canonical(record.transcript) !== canonical(transcript))) {
            return json({ error: "RELATIONSHIP_CONFLICT" }, 409);
          }
          if (!record) record = { relationshipId, transcript, approvals: {}, status: "PENDING", createdAt: Date.now() };
          const signer = body.approval.signerFingerprint;
          const prior = record.approvals[signer];
          if (prior && prior.signature !== body.approval.signature) return json({ error: "APPROVAL_CONFLICT" }, 409);
          record.approvals[signer] = body.approval;
          const approved = transcript.participants.filter(p => record.approvals[p.fingerprint]);
          record.status = approved.length === 2 ? "ACTIVE" : "PENDING";
          record.updatedAt = Date.now();
          await this.ctx.storage.put("relationship", record);
          return json({ protocol: "E-ZERO-REGISTRY-RESULT-1", relationshipId,
            status: record.status, approvals: approved.length }, record.status === "ACTIVE" ? 200 : 202);
        }

        if (!exactKeys(body, ["protocol","relationshipId","callerFingerprint","recipientFingerprint","callId","nonce","mode","expiresAt","signedInvite","expectedOrigin"]) ||
            body.protocol !== "E-ZERO-SAVED-FRIEND-AUTH-1" ||
            !RELATIONSHIP_RE.test(body.relationshipId || "") ||
            !FINGERPRINT_RE.test(body.callerFingerprint || "") ||
            !FINGERPRINT_RE.test(body.recipientFingerprint || "") ||
            body.callerFingerprint === body.recipientFingerprint ||
            !ID_RE.test(body.callId || "") || !ID_RE.test(body.nonce || "") ||
            !["audio","video"].includes(body.mode) ||
            !Number.isSafeInteger(body.expiresAt) || body.expiresAt <= Date.now() ||
            body.expiresAt > Date.now() + CALL_TTL_MS ||
            !exactKeys(body.signedInvite, ["payload","signature"]) ||
            !exactKeys(body.signedInvite.payload, ["callerFingerprint","callerPublicKeySpki","callId","expiresAt","issuedAt","mode","nonce","origin","protocol","recipientFingerprint","relationshipId","v"]) ||
            typeof body.signedInvite.signature !== "string") return json({ error: "CALL_AUTH_REQUEST_INVALID" }, 400);
        const record = await this.ctx.storage.get("relationship");
        if (!record || record.status !== "ACTIVE") return json({ authorized: false }, 403);
        const now = Date.now();
        const invite = body.signedInvite.payload;
        const caller = record.transcript.participants.find(p => p.fingerprint === body.callerFingerprint);
        const recipient = record.transcript.participants.find(p => p.fingerprint === body.recipientFingerprint);
        if (!caller || !recipient) return json({ authorized: false }, 403);
        if (caller.fingerprint === recipient.fingerprint ||
            typeof body.expectedOrigin !== "string" ||
            (record.transcript.origin && record.transcript.origin !== body.expectedOrigin) ||
            invite.v !== 1 || invite.protocol !== "E-ZERO-SAVED-FRIEND-CALL-1" ||
            invite.origin !== body.expectedOrigin ||
            invite.callerFingerprint !== caller.fingerprint ||
            invite.callerPublicKeySpki !== caller.publicKeySpki ||
            invite.recipientFingerprint !== recipient.fingerprint ||
            invite.relationshipId !== body.relationshipId ||
            invite.callId !== body.callId || invite.nonce !== body.nonce ||
            invite.mode !== body.mode || invite.expiresAt !== body.expiresAt ||
            !Number.isSafeInteger(invite.issuedAt) || invite.issuedAt > now + 5_000 ||
            invite.expiresAt <= now || invite.expiresAt <= invite.issuedAt ||
            invite.expiresAt - invite.issuedAt > CALL_TTL_MS) {
          return json({ error: "CALL_AUTH_INVITE_BINDING_INVALID" }, 400);
        }
        const key = await crypto.subtle.importKey("spki", decode(caller.publicKeySpki),
          { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
        if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
            decode(body.signedInvite.signature, 64), new TextEncoder().encode(canonical(invite)))) {
          return json({ error: "CALL_AUTH_SIGNATURE_INVALID" }, 400);
        }
        const used = (await this.ctx.storage.get("usedCalls") || []).filter(x => x.expiresAt > now);
        const inviteDigest = await sha256Hex(new TextEncoder().encode(canonical(body.signedInvite)));
        const prior = used.find(x => x.callId === body.callId || x.nonce === body.nonce);
        if (prior) {
          if (prior.callId === body.callId && prior.nonce === body.nonce &&
              prior.inviteDigest === inviteDigest) {
            // Permit an exact retry after a transient enrollment/queue dependency failure.
            // The recipient Queue still enforces one-time creation and replay protection.
            return json({ authorized: true, relationshipId: record.relationshipId, idempotent: true });
          }
          return json({ error: "CALL_REPLAY_REJECTED" }, 409);
        }
        used.push({ callId: body.callId, nonce: body.nonce, expiresAt: body.expiresAt, inviteDigest });
        await this.ctx.storage.put("usedCalls", used.slice(-MAX_USED_CALLS));
        return json({ authorized: true, relationshipId: record.relationshipId, idempotent: false });
      } catch (error) {
        return json({ error: error?.message || "REGISTRY_FAILURE" }, errorStatus(error));
      }
    });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return json({ service: "ezero-friendship-registry", status: "ok", release: "staging" });

    if (url.pathname === "/v1/bindings/resolve-participant") {
      if (request.method !== "POST" || request.headers.has("Origin") ||
          !constantTimeSecretMatch(request.headers.get("X-EZERO-Registry-Internal"),
            env.REGISTRY_INTERNAL_ACCESS_SECRET || "")) {
        return json({ error: "INTERNAL_ACCESS_REJECTED" }, 403);
      }
      try {
        const body = await readJson(request);
        if (!exactKeys(body, ["protocol","relationshipId","identityFingerprint"]) ||
            body.protocol !== "EZERO-BINDING-REGISTRY-1" ||
            !RELATIONSHIP_RE.test(body.relationshipId || "") ||
            !FINGERPRINT_RE.test(body.identityFingerprint || "")) {
          return json({ error: "BINDING_RESOLVE_REQUEST_INVALID" }, 400);
        }
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        const internal = await env.RELATIONSHIPS.get(id).fetch(
          "https://relationship.internal/internal-read", {
            method:"POST", headers:{"Content-Type":"application/json"},
            body:JSON.stringify({relationshipId:body.relationshipId})
          });
        if (!internal || internal.status !== 200) return json({error:"RELATIONSHIP_NOT_ACTIVE"},404);
        const record = await internal.json().catch(() => null);
        if (!record || record.relationshipId !== body.relationshipId || record.status !== "ACTIVE" ||
            (env.PUBLIC_ORIGIN && record.origin !== env.PUBLIC_ORIGIN) ||
            !Array.isArray(record.participants)) return json({error:"RELATIONSHIP_NOT_ACTIVE"},404);
        const participant = record.participants.find(p =>
          p && p.fingerprint === body.identityFingerprint && typeof p.publicKeySpki === "string");
        if (!participant) return json({error:"RELATIONSHIP_PARTICIPANT_NOT_FOUND"},404);
        return json({
          active:true,
          relationshipId:body.relationshipId,
          identityFingerprint:body.identityFingerprint,
          identitySpki:participant.publicKeySpki
        });
      } catch (error) {
        return json({error:error?.message || "BINDING_RESOLVE_FAILED"},errorStatus(error));
      }
    }

    if (url.pathname === "/internal/v1/relationships/read") {
      if (request.method !== "POST" || request.headers.has("Origin") ||
          !constantTimeSecretMatch(request.headers.get("X-EZERO-Registry-Internal"),
            env.REGISTRY_INTERNAL_ACCESS_SECRET || "")) {
        return json({ error: "INTERNAL_ACCESS_REJECTED" }, 403);
      }
      try {
        const body = await readJson(request);
        if (!exactKeys(body, ["relationshipId"]) || !RELATIONSHIP_RE.test(body.relationshipId || "")) {
          return json({ error: "INTERNAL_READ_REQUEST_INVALID" }, 400);
        }
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        return env.RELATIONSHIPS.get(id).fetch("https://relationship.internal/internal-read", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
      } catch (error) { return json({ error: error?.message || "INTERNAL_READ_FAILED" }, errorStatus(error)); }
    }

    if (url.pathname === "/v1/relationships/cross-certify") {
      if (request.method !== "POST" || !env.PUBLIC_ORIGIN || request.headers.get("Origin") !== env.PUBLIC_ORIGIN) {
        return json({ error: "ORIGIN_OR_METHOD_REJECTED" }, 403);
      }
      try {
        const body = await readJson(request);
        if (!RELATIONSHIP_RE.test(body?.relationshipId || "") ||
            body?.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REGISTER-1" ||
            body?.statement?.origin !== env.PUBLIC_ORIGIN) {
          return json({ error: "CROSS_CERTIFICATION_REQUEST_INVALID" }, 400);
        }
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        return env.RELATIONSHIPS.get(id).fetch("https://relationship.internal/cross-certify", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
      } catch (error) {
        return json({ error: error?.message || "CROSS_CERTIFICATION_FAILED" }, errorStatus(error));
      }
    }
    if (url.pathname === "/v1/relationships/cross-certify/revoke") {
      if (request.method !== "POST" || !env.PUBLIC_ORIGIN || request.headers.get("Origin") !== env.PUBLIC_ORIGIN) {
        return json({ error: "ORIGIN_OR_METHOD_REJECTED" }, 403);
      }
      try {
        const body = await readJson(request);
        if (!exactKeys(body, ["protocol","relationshipId","statement","signature"]) ||
            body.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REVOKE-1" ||
            !RELATIONSHIP_RE.test(body.relationshipId || "") ||
            body.statement?.origin !== env.PUBLIC_ORIGIN ||
            body.statement?.relationshipId !== body.relationshipId) {
          return json({ error: "CROSS_CERTIFICATION_REVOCATION_REQUEST_INVALID" }, 400);
        }
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        return env.RELATIONSHIPS.get(id).fetch("https://relationship.internal/cross-certify/revoke", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
      } catch (error) {
        return json({ error: error?.message || "CROSS_CERTIFICATION_REVOCATION_FAILED" }, errorStatus(error));
      }
    }
    if (url.pathname === "/v1/relationships/register-v2") {
      if (request.method !== "POST" || !env.PUBLIC_ORIGIN || request.headers.get("Origin") !== env.PUBLIC_ORIGIN) return json({ error: "ORIGIN_OR_METHOD_REJECTED" }, 403);
      try {
        const body = await readJson(request);
        if (!exactKeys(body, ["protocol","relationshipId","transcript","handshakes"]) ||
            body.protocol !== "E-ZERO-REGISTRY-V2-REGISTER-1" || !RELATIONSHIP_RE.test(body.relationshipId || "") || body.transcript?.origin !== env.PUBLIC_ORIGIN) return json({ error: "REGISTRY_V2_REQUEST_INVALID" }, 400);
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        return env.RELATIONSHIPS.get(id).fetch("https://relationship.internal/register-v2", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
      } catch (error) { return json({ error: error?.message || "REGISTRY_V2_REGISTER_FAILED" }, errorStatus(error)); }
    }
    if (url.pathname === APPROVAL_PATH) {
      if (request.method !== "POST" || !env.PUBLIC_ORIGIN || request.headers.get("Origin") !== env.PUBLIC_ORIGIN) {
        return json({ error: "ORIGIN_OR_METHOD_REJECTED" }, 403);
      }
      try {
        const body = await readJson(request);
        if (!exactKeys(body, ["protocol","relationshipId","transcript","approval"]) ||
            body.protocol !== "E-ZERO-REGISTRY-APPROVAL-1" ||
            !RELATIONSHIP_RE.test(body.relationshipId || "")) return json({ error: "APPROVAL_REQUEST_INVALID" }, 400);
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        return env.RELATIONSHIPS.get(id).fetch("https://relationship.internal/approve", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
      } catch (error) { return json({ error: error?.message || "APPROVAL_FAILED" }, errorStatus(error)); }
    }
    if (url.pathname === "/v1/relationships/legacy-access") {
      if (request.method !== "POST" || !env.PUBLIC_ORIGIN || request.headers.get("Origin") !== env.PUBLIC_ORIGIN) {
        return json({ error: "ORIGIN_OR_METHOD_REJECTED" }, 403);
      }
      try {
        const body = await readJson(request);
        if (body?.protocol !== "E-ZERO-LEGACY-FRIEND-ACCESS-UPDATE-1" ||
            !RELATIONSHIP_RE.test(body.relationshipId || "")) {
          return json({ error: "LEGACY_ACCESS_UPDATE_INVALID" }, 400);
        }
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        return env.RELATIONSHIPS.get(id).fetch("https://relationship.internal/legacy-access/update", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
      } catch (error) {
        return json({ error: error?.message || "LEGACY_ACCESS_UPDATE_FAILED" }, errorStatus(error));
      }
    }

    if (url.pathname === "/v1/authorize-legacy-call") {
      if (request.method !== "POST" || !env.PUBLIC_ORIGIN || request.headers.get("Origin") !== env.PUBLIC_ORIGIN) {
        return json({ error: "ORIGIN_OR_METHOD_REJECTED" }, 403);
      }
      try {
        const body = await readJson(request);
        if (body?.protocol !== "E-ZERO-LEGACY-SAVED-FRIEND-CALL-AUTH-1" ||
            !RELATIONSHIP_RE.test(body.relationshipId || "")) {
          return json({ error: "LEGACY_CALL_AUTH_REQUEST_INVALID" }, 400);
        }
        body.expectedOrigin = env.PUBLIC_ORIGIN;
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        return env.RELATIONSHIPS.get(id).fetch("https://relationship.internal/authorize-legacy-call", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
      } catch (error) {
        return json({ error: error?.message || "LEGACY_CALL_AUTHORIZATION_FAILED" }, errorStatus(error));
      }
    }

    if (url.pathname === AUTH_PATH) {
      if (request.method !== "POST" || !env.PUBLIC_ORIGIN || request.headers.get("Origin") !== env.PUBLIC_ORIGIN) {
        return json({ error: "ORIGIN_OR_METHOD_REJECTED" }, 403);
      }
      try {
        const body = await readJson(request);
        if (!RELATIONSHIP_RE.test(body?.relationshipId || "")) return json({ error: "RELATIONSHIP_ID_INVALID" }, 400);
        body.expectedOrigin = env.PUBLIC_ORIGIN;
        const id = env.RELATIONSHIPS.idFromName(body.relationshipId);
        return env.RELATIONSHIPS.get(id).fetch("https://relationship.internal/authorize", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
      } catch (error) { return json({ error: error?.message || "AUTHORIZATION_FAILED" }, errorStatus(error)); }
    }
    return json({ error: "NOT_FOUND" }, 404);
  }
};
