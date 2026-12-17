# E-ZERO Public Release Gate — Frozen Baseline a05c50053189

Record date: 2026-12-17  
Repository: `coma39658-ctrl/null-bench`  
Release branch: `ezero-public-release-a05c50053189-20261217`  
Frozen source baseline: `a05c500531893b5f1b1d94ba4a81d397d0a29742`

## 1. Non-negotiable successful baseline

The user's saved QA record dated 2026-12-16 establishes a real two-phone audio call on Preview Build `a05c50053189`: incoming ring, microphone permission, clear two-way audio, conversation, and manual hangup. Treat this as the only verified end-to-end audio-call PASS in this release record. CI and static checks are not substitutes for that physical test.

Preserve without unrelated edits:
- ringtone / incoming ring behavior;
- microphone permission flow;
- WebRTC audio path and hangup lifecycle;
- STUN / ICE settings (no change without separate explicit approval);
- current device identity, QR identity, and saved-friend records;
- existing Preview Workers and Preview service.

## 2. Root cause fixed in the successful baseline

The last important client correction was in `shareLink()`: construct the invitation from the clean relative path `./ezero_trusted_friends_staging_20261106.html`, not the current full `location.href`. This prevents page query parameters such as `ISCI`, `stageBuild`, and `lang` from leaking into the invitation URL. The validator expects exactly one allowed query parameter (`mode`), so extra page parameters could reject the invitation before delivery.

Regression test: `tests/ezero_pr266_saved_friend_invite_url_contract_20261216.cjs`.

Do not claim that this single correction alone caused the call success; the physical PASS proves the complete deployed state worked, not a single-line causal attribution.

## 3. Prior failures — do not repeat the mistaken conclusions

- `a2804431718b` is NOT the successful call baseline in the user's saved report. That report records `SIGNAL_WS_CLOSE_1006_INVITEREADY` on it. Never substitute this SHA for `a05c50053189`.
- `0181242f7629` was an older deployed phone build using PR261 signaling configuration, not the PR266 path.
- `ea17d54` was a failed deploy attempt; never describe it as a live successful release.
- `c4a22202a456` is an earlier PR266 state where the invitation URL query-parameter defect was present.
- CI PASS, source inspection, Worker smoke, or UI display alone do not prove physical ringing, accepted WebRTC connection, or audible two-way media.
- Do not confuse Git commit SHA with the software's displayed version label.
- Do not ask the user to repeat completed clean-URL/ISCI tests or rescan QR codes without a concrete, evidenced need.
- Do not reset/delete saved friends, fingerprints, identity, or profile as a generic troubleshooting step.

## 4. Branch safety

The release branch was created directly from the frozen successful commit:
`ezero-public-release-a05c50053189-20261217`.

It is initially identical to the baseline. Do not merge the long-lived Preview branch wholesale into `main`: the comparison showed a divergent history (Preview side 726 commits ahead and main 29 commits ahead at the time of this audit). Use only focused, reviewed release changes and required assets.

## 5. Read-only dependency and hosting audit

- The baseline HTML references CSS, JavaScript, vendor, manifest, icon, home-page, and privacy assets. All checked UTF-8 text dependencies were found at the baseline ref; root repository metadata also lists `icon-192.png` and `icon-512.png`. Binary image contents were not decoded by this audit.
- The HTML currently has `robots=noindex,nofollow`; a public release must deliberately change this to `index,follow` only in the isolated release branch.
- The page CSP already lists the existing PR266 signaling and PR261 trusted-inbox Worker hostnames.
- The PR266 signaling Worker config has `PUBLIC_ORIGIN=https://ezero-connect-clean-preview-20261120.onrender.com`.
- The PR261 trusted-inbox Worker allowlist currently contains only `https://ezero-saved-friend-inbox-pr261-staging.onrender.com`.
- Therefore the current Preview Workers do not yet establish GitHub Pages origin support. Do not modify the existing Preview Workers. A separate public Worker deployment/configuration and origin-specific smoke tests are required before publishing a working public-call experience.
- The repository workflow directory on `main` and on the frozen baseline did not show a focused GitHub Pages deploy workflow named `pages-deploy.yml`. A release-specific Pages build/deploy workflow and an explicit publish directory are still required.
- The webmanifest points to the E-ZERO page and icon assets. Confirm all manifest references and final publish-directory closure before deployment.

## 6. User-data and privacy boundary

The HTML includes a visible saved-friends reset control. Its script removes only local saved-friend list/fingerprint keys after a browser confirmation; it is not an automatic release step. Do not invoke it, alter stored user data, or instruct the user to reset their phones as part of publishing. Never publish personal QR payloads, friend names, fingerprints, invite links, or private test data.

## 7. Mandatory release gates

1. Source: focused release branch contains the intended page and every referenced dependency; record exact paths and hashes.
2. Worker origins: separate public Workers accept only the intended GitHub Pages origin; Preview Workers and Preview service remain unchanged.
3. Automated tests: run invite URL, PR266 handshake/origin, inbox, CSP, saved-friend, identity-preservation, ringtone, mic-flow, and existing contract regressions.
4. Pages deploy: verify successful GitHub Pages workflow, published commit SHA, and exact live URL.
5. Physical QA: two phones, A→B and B→A, both with page open; record invite delivery, incoming display, ring, accept, mic permission, signaling, ICE/PeerConnection, remote media, and audible two-way audio.
6. Preservation: no changes to ringtone, mic permission flow, STUN/ICE, existing friend data, QR identity, or successful WebRTC audio path without separately approved scope.

## 8. Current status

- Frozen baseline: PASS (user-confirmed physical audio call on 2026-12-16).
- Release branch creation: PASS.
- Checked text dependency availability: PASS; binary icon contents not decoded.
- GitHub Pages workflow / publish directory: NOT READY.
- Public Worker origin configuration: NOT READY.
- GitHub Pages deployment: NOT PUBLISHED.
- Public two-phone call: UNKNOWN / NOT TESTED.

No Preview Worker, Render service, saved-friend data, QR identity, or production setting was changed by this audit.

## 9. First release-gate run — failure classified correctly

Workflow run `50009920854`:
- Public Pages Worker syntax check: PASS.
- New Pages origin and `/null-bench/` invite-path contract: PASS.
- Saved-friend clean invite URL regression: PASS.
- Legacy `ezero_pr266_origin_isolation_contract_20261206.cjs`: FAIL because it hard-codes the Render Preview Worker URL in the client config. The public release branch intentionally points to its separate Pages Worker, so this legacy Preview-specific assertion is not an applicable public-release test. Do not revert the public Worker endpoint to make that old test pass.
- The release workflow was corrected to run the Pages-specific origin contract plus the independent PR266 handshake-timeout contract. The legacy Preview origin contract remains a valid Preview test and is not changed.
- The corrected workflow must complete successfully before any Pages or Worker deployment.

## 10. Public release candidate work completed on 2026-12-17

- Created the isolated branch from the exact frozen source commit; no wholesale merge from Preview or main.
- Kept the app's software baseline label as `a05c50053189` and added a separate release-candidate label `public-pages-candidate-20261217`. The new release wiring is not misrepresented as a new successful call-engine baseline.
- Changed only the page's robots metadata to `index,follow`, added a visible baseline notice, and updated the privacy page's back-link to the Secure Connect page.
- Added separate public Worker source/configuration names:
  - `ezero-browser-signaling-public-pages-20261217`
  - `ezero-trusted-inbox-public-pages-20261217`
- Public Worker Origin is restricted to `https://coma39658-ctrl.github.io`. The Trusted Inbox invite path is explicitly `/null-bench/ezero_trusted_friends_staging_20261106.html`, matching GitHub Pages project-site URLs. Existing Render Preview Worker code/configuration/endpoints were not edited or deployed.
- Updated only the release branch's client Worker endpoints and CSP to use the two separate public Worker hostnames.
- Added a minimal Pages artifact builder. It collects the call page's local CSS/JS/vendor assets, manifest/icons, privacy page assets, and a minimal E-ZERO landing page. It does not publish repository docs, tests, workflows, or private test records.
- Added a manual-only deployment workflow. It first deploys and smoke-tests both isolated public Workers, then publishes the minimal GitHub Pages artifact only if both Worker jobs succeed. It also verifies the published page URL and worker hostnames.
- Added a release safety gate and synthetic public Trusted Inbox smoke test.

### CI evidence

- Run `50009920854`: initial failure was correctly classified as a legacy test hard-coded to the Render Preview Worker URL; it did not indicate a broken public Pages origin contract.
- Run `50010007004`: corrected gate PASS.
- Run `50010200755`: dependency-closed Pages artifact build, public origin/path contract, invite URL regression, handshake timeout, saved-friend storage, safe-update, and ringtone contracts PASS.
- Run `50010546891`: updated release gate PASS after including the public Trusted Inbox smoke-test syntax and privacy-page navigation contract.
- These are CI/static and artifact-build results only. They do not prove that Cloudflare public Workers have been deployed, that GitHub Pages has been published, or that a physical two-phone call works on the public origin.

## 11. Current release state after this stage

- Frozen call-engine baseline: PASS — user-confirmed physical two-phone audio call on `a05c50053189`.
- Isolated public release branch and audit record: PASS.
- Public Worker configs/source and origin/path contract: PASS (prepared, not deployed).
- Public Pages artifact builder: PASS in CI.
- Regression/preservation CI gate: PASS.
- Public Worker deployment: NOT DEPLOYED.
- GitHub Pages publication: NOT PUBLISHED.
- Public-origin physical two-phone A→B and B→A calls: NOT TESTED.

The manual-only workflow is ready for an authorized GitHub Actions `workflow_dispatch`. Do not call the release public/live until that workflow succeeds and the two-phone public-origin QA passes. The existing Render Preview and its Workers remain the protected fallback.

## 12. Protected-main dispatch entry

GitHub requires the `workflow_dispatch` workflow to exist on the repository's default branch before it can be launched from the Actions UI. The isolated release branch alone is therefore not enough to expose the manual deploy control.

- A direct write to `main` was rejected by repository rules requiring a pull request and the `frozen-two-phone-contracts` status. No direct change was made to `main`.
- Created dispatcher branch `ezero-public-pages-dispatcher-main-20261217` from main.
- Opened PR #273: https://github.com/coma39658-ctrl/null-bench/pull/273
- PR #273 contains exactly one file: `.github/workflows/ezero-public-pages-workers-manual-deploy-20261217.yml`.
- The workflow input is restricted to `ezero-public-release-a05c50053189-20261217`. It is manual-only; no push deployment.
- PR #273 is open and not merged. The required `frozen-two-phone-contracts` check and other triggered CI runs are pending at the time of this record.
- Do not merge the 26-commit release candidate into main as part of PR #273. The dispatcher PR is only an entry point; it does not contain the app code.

No Worker deployment or GitHub Pages publication has been run. After PR #273 passes required checks and is reviewed/merged, the exact release branch can be selected in the manual workflow. The workflow deploys isolated Workers, validates their security smoke tests, and only then publishes the minimal Pages artifact.

### Dispatcher PR completion

- PR #273 passed `frozen-two-phone-contracts` and the other triggered checks, then was squash-merged.
- Merge commit on `main`: `2bcf64818950c0e07a734711f2c14228f4e57dbe`.
- The only file added to `main` by this merge is the manual-only dispatcher workflow. No app HTML/JS, call engine, saved-friend data, Render configuration, or Preview Worker was merged.
- The workflow is now present on the default branch and accepts only the isolated release branch as its input.
- It has not been dispatched. Cloudflare public Workers remain undeployed and GitHub Pages remains unpublished.
