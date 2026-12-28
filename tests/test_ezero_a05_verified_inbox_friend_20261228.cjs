"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");

test("automatic Trusted Inbox trust accepts only V2 permanent QR identities with matching SPKI fingerprint",()=>{
  const controls=read("js/ezero_trusted_friends_controls_candidate_v0_1.js");
  const inbox=read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");
  for(const source of [controls,inbox]){
    assert.match(source,/identityVersion!==2/);
    assert.match(source,/crypto\.subtle\.digest\("SHA-256",bytes\)/);
    assert.match(source,/crypto\.subtle\.importKey\("spki",bytes,[\s\S]*?namedCurve:"P-256"/);
    assert.match(source,/key\.usages\.includes\("verify"\)/);
  }
  assert.match(controls,/await verifiedInboxFriend\(fp\)/);
  assert.match(controls,/const known=await verifiedInboxFriend\(packet\.from\)/);
  assert.match(controls,/if\(!latest\|\|latest\.spki!==item\.spki\|\|access\.isBlocked\(fp\)!==false\)return null/);
  assert.match(controls,/if\(revocationDrainRequested\)\{revocationDrainRequested=false;void drainPendingTrust\(\);\}/);
  assert.match(controls,/else if\(hasReceiveConsent\(\)&&!document\.hidden\)\{\s*void openConsentedInbox\(\)/);
  assert.match(controls,/if\(!hasReceiveConsent\(\)\|\|document\.hidden\)return/);
  assert.match(controls,/accessAfterAck\.isBlocked\(fp\)!==false/);
  assert.match(controls,/if\(!document\.hidden\)void openConsentedInbox\(\)/);
  assert.match(inbox,/const known=await friend\(m\.from\)/);
  assert.match(inbox,/allowed&&!await friend\(fp\)/);
  assert.match(inbox,/latest\.spki!==item\.spki\|\|!access\|\|access\.isBlocked\(fp\)!==false/);
});

test("permanent QR friend save fails closed if Blocklist API is missing or unavailable",()=>{
  const qr=read("js/ezero_permanent_identity_qr_staging_20261118.js");
  assert.match(qr,/if\(!access\|\|typeof access\.isBlocked!=="function"\)throw Error\("FRIEND_ACCESS_UNAVAILABLE"\)/);
  assert.match(qr,/access\.isBlocked\(verified\.fingerprint\)!==false/);
  assert.doesNotMatch(qr,/EZERO_FRIEND_ACCESS\?\.isBlocked\?\.\(verified\.fingerprint\)===true/);
});

test("legacy records without verified V2 identity remain saved but are excluded from automatic inbox trust",()=>{
  const controls=read("js/ezero_trusted_friends_controls_candidate_v0_1.js");
  const inbox=read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");
  assert.match(controls,/item\.identityVersion!==2/);
  assert.match(controls,/async function queueExistingSavedFriends\(\)/);
  assert.match(inbox,/item\.identityVersion!==2/);
});

test("HTML refreshes cache keys for all changed inbox and permanent QR scripts",()=>{
  const html=read("ezero_trusted_friends_staging_20261106.html");
  assert.match(html,/ezero_trusted_friend_foreground_client_candidate_v0_1\.js\?v=20261228verifiedinbox1/);
  assert.match(html,/ezero_trusted_friends_controls_candidate_v0_1\.js\?v=20261228verifiedcontrols1/);
  assert.match(html,/ezero_permanent_identity_qr_staging_20261118\.js\?v=20261228verifiedqr1/);
});
