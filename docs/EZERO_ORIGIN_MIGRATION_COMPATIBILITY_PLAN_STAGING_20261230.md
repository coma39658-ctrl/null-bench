# E-ZERO Origin Migration Compatibility Plan — STAGING

**Status:** Draft / source-level planning only  
**Date:** 2026-12-30  
**Baseline:** a05c500531893b5f1b1d94ba4a81d397d0a29742  
**Branch:** ezero-origin-migration-compatibility-plan-staging-20261230

## 1. Purpose

Assess whether locally stored E-ZERO identity, saved-friend, profile, trust/block, and call-history data can be carried from the existing Render preview origin to the GitHub Pages release origin without weakening identity verification or losing user data.

This document is a plan only. It does not implement migration, change runtime behavior, alter data, deploy services, or authorize production changes.

## 2. Source findings

The reviewed Release-branch source shows:

- Device identity keys are stored in origin-scoped IndexedDB. The identity store requires a non-extractable ECDSA P-256 private key and verifies the public-key fingerprint against the stored record.
- Saved-friend names and fingerprints are stored in origin-scoped localStorage under `ezero_secure_connect_staging_fingerprints_v0_1`.
- A separate contacts feature stores names and SHA-256 fingerprints in localStorage under `ezero_secure_connect_staging_identity_contacts_v0_1`.
- Profile data and call-history/consent data also use localStorage.
- Identity messages and Trusted Friends call authentication include or check `location.origin`.
- The Trusted Friends foreground client checks the current origin, expected call-page path, locally saved friend record, and locally stored device identity.

Relevant source files reviewed:

- `js/ezero_secure_connect_device_identity_v0_1.js`
- `js/ezero_profile_first_verified_friends_v0_1.js`
- `js/ezero_saved_friend_stage_people_v0_1.js`
- `js/ezero_secure_connect_contacts_staging_v0_1.js`
- `js/ezero_trusted_friend_foreground_client_candidate_v0_1.js`
- `js/ezero_saved_friend_stage_engine_v0_1.js`

## 3. Security and compatibility conclusion

Render preview and GitHub Pages are different browser origins. Their localStorage and IndexedDB are isolated by the browser. A published page at the new origin therefore cannot directly read the old origin's browser storage.

Copying a friend name or fingerprint alone does not transfer the associated private identity key, prove possession of that key, preserve trust/block state, or prove that existing server-side relationship transcripts and signed invitations accept the new origin.

The existing identity design binds signed identity material to the origin. The migration must not rewrite or silently re-sign old identity material.

**Current status:** automatic cross-origin migration is NOT PROVEN. Existing-device continuity and old saved-friend call compatibility are UNKNOWN until tested on the actual devices and corresponding backend records.

## 4. Non-negotiable safety requirements

1. Preserve the old Render page and its browser storage throughout evaluation.
2. Never clear, reset, overwrite, or silently replace existing localStorage or IndexedDB records.
3. Never export, log, transmit, or place private keys in URLs, clipboard, analytics, or server requests.
4. Never create a replacement identity key silently and label it as the old identity.
5. Never treat a copied fingerprint or friend name as proof of private-key possession.
6. Preserve Block/Unblock semantics; a missing, stale, or conflicting block state must fail closed.
7. Do not broaden CORS or change shared Worker `PUBLIC_ORIGIN` to make a migration appear to work.
8. Do not change STUN/ICE configuration, QR behavior, the a05 baseline, or existing foreground call behavior.
9. Any migration must be opt-in, explicit, reversible where technically possible, and separately approved before implementation.
10. No live migration may begin until backup/recovery behavior and rollback tests are demonstrated.

## 5. Candidate paths to evaluate — not approved for implementation

### A. Keep the existing origin for existing users

Continue using the old Render origin for existing browser-local identities while the Pages release is evaluated independently. This avoids assuming that browser storage can move between origins.

Risks and limits: Render availability and service limits must be considered; this does not itself provide a unified origin.

### B. Explicit re-pairing on the new origin

A user may establish a fresh, explicitly verified relationship on the new origin while the old origin remains untouched. This is a new relationship, not a migration of the old private key or old relationship transcript.

Requirements: clear user consent, independent identity verification, explicit block-state reconciliation, and no deletion of the old records.

### C. Designed, authenticated migration protocol

Only investigate this if a cryptographically sound proof-of-possession protocol can be designed without exposing non-extractable private keys or weakening origin binding. It must define source-origin authorization, target-origin enrollment, replay protection, relationship transcript handling, block-state continuity, revocation, rollback, and recovery.

No such end-to-end protocol is established by the reviewed source. Do not implement based on assumption.

## 6. Required test matrix before any implementation

| Test | Required evidence |
|---|---|
| Old-origin data remains intact | Before/after storage inventory on each physical phone |
| Device identity continuity | Same verified fingerprint and proof of key possession; no key export |
| Saved-friend continuity | Both sides identify the same expected peer |
| Block persistence | Block remains effective after any proposed transition |
| Unblock correctness | Only the intended relationship is restored |
| Backend transcript compatibility | Registry/gateway accepts only the intended, authenticated origin/relationship |
| Replay and stale-state resistance | Replayed, expired, or conflicting migration attempts fail closed |
| Rollback | Return to old page without losing or mutating old records |
| Foreground call | Real two-phone WebRTC audio/video test |
| Locked-screen incoming call | Separate physical test of FCM wake, native ringtone, Answer/Reject, and a05 handoff |

CI/source tests alone do not satisfy physical-device requirements.

## 7. Current evidence labels

- **PASS — SOURCE:** device identity uses origin-scoped IndexedDB and a non-extractable ECDSA P-256 private key.
- **PASS — SOURCE:** saved-friend fingerprints/names use origin-scoped localStorage.
- **PASS — SOURCE:** identity and Trusted Friends logic include origin-bound checks.
- **FAIL — BROWSER MODEL:** browser storage is not shared automatically across different origins.
- **UNKNOWN — DEVICE:** whether the user's current Render-origin data is still present and usable on both phones.
- **UNKNOWN — BACKEND:** whether every existing stored relationship transcript/invite can be used at the GitHub Pages origin.
- **NOT PROVEN:** safe automated migration or continuity of old saved-friend calls after origin change.

## 8. Explicitly out of scope

- No runtime code or HTML changes.
- No Android FCM, CallStyle, ringtone, Answer handoff, or WebRTC changes.
- No QR regeneration or friend reset.
- No Worker, Registry, Root, CORS, secret, key, or `PUBLIC_ORIGIN` changes.
- No Render or Cloudflare dashboard changes.
- No merge, deployment, production release, or physical-device action.

## 9. Next review gate

Before implementation, perform a read-only audit of the exact old and new page origins, deployed Worker endpoints/configuration, Registry relationship-origin validation, and current client storage schema. Then write a test/recovery design and obtain a separate, narrow approval.

The priority project remains completion of the Android locked-screen incoming-call path. This migration plan must not displace that work.
