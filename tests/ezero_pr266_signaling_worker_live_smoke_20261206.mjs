/* PR266 isolated Worker live synthetic relay smoke.
 * This is not ECDSA verification, SDP validation, WebRTC, or a phone call.
 */
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
const require=createRequire(import.meta.url);
const WebSocket=require(process.env.EZERO_WS_MODULE || "ws");
const ORIGIN=process.env.EZERO_PR266_ORIGIN || "https://ezero-connect-clean-preview-20261120.onrender.com";
const BASE=process.env.EZERO_PR266_WS_BASE || "wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev";
const room=randomBytes(24).toString("base64url");
const hostToken=randomBytes(32).toString("base64url"), guestToken=randomBytes(32).toString("base64url");
const hash=s=>createHash("sha256").update(s).digest("hex");
const url=BASE+"/v1/rooms/"+room, sockets=[];
function waitFor(ws,predicate,label,timeout=10000){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>finish(Error(label+"_TIMEOUT")),timeout);
  const clean=()=>{clearTimeout(timer);ws.off("message",onMessage);ws.off("error",onError);ws.off("close",onClose);};
  const finish=(e,v)=>{clean();e?reject(e):resolve(v);};
  const onMessage=raw=>{let m;try{m=JSON.parse(raw.toString("utf8"));}catch{return;}if(predicate(m))finish(null,m);else if(m.t==="error"||m.t==="closed")finish(Error(label+"_"+(m.code||m.reason||"CLOSED")));};
  const onError=e=>finish(e),onClose=(c,r)=>finish(Error(label+"_CLOSED_"+c+"_"+r.toString()));
  ws.on("message",onMessage);ws.once("error",onError);ws.once("close",onClose);
 });
}
async function connect(role){
 const ws=new WebSocket(url,{headers:{Origin:ORIGIN},handshakeTimeout:10000});sockets.push(ws);
 await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error("OPEN_TIMEOUT_"+role)),10000);ws.once("open",()=>{clearTimeout(t);resolve();});ws.once("error",e=>{clearTimeout(t);reject(e);});});
 const ready=waitFor(ws,m=>m.t==="ready"&&m.role===role,"READY_"+role);
 const hello={t:"hello",role};
 if(role==="host"){hello.hostProof=hash(hostToken);hello.guestProof=hash(guestToken);}else hello.guestProof=hash(guestToken);
 ws.send(JSON.stringify(hello));await ready;return ws;
}
const callId=randomBytes(16).toString("hex"),offerSignalId=randomBytes(16).toString("hex"),answerSignalId=randomBytes(16).toString("hex");
const hostFp="a".repeat(64),guestFp="b".repeat(64);
const testSdp="v=0\\r\\no=- 1 1 IN IP4 0.0.0.0\\r\\ns=-\\r\\nt=0 0\\r\\na=fingerprint:sha-256 "+"AA:".repeat(31)+"AA\\r\\n";
const signal=type=>JSON.stringify({v:1,type,fp:type==="offer"?hostFp:guestFp,issued:Date.now(),sdp:testSdp});
try{
 const health=await fetch(BASE.replace(/^wss:/,"https:")+"/v1/health");assert.equal(health.status,200);const h=await health.json();assert.equal(h.status,"ok");assert.equal(h.purpose,"signaling-only");
 const host=await connect("host"),joined=waitFor(host,m=>m.t==="peer"&&m.state==="joined","PEER_JOIN"),guest=await connect("guest");await joined;
 const gotOffer=waitFor(guest,m=>m.t==="signal"&&m.role==="host","OFFER_RELAY");host.send(JSON.stringify({t:"signal",kind:"offer",callId,signalId:offerSignalId,payload:signal("offer")}));
 const relayedOffer=await gotOffer;assert.equal(relayedOffer.kind,"offer");assert.equal(relayedOffer.callId,callId);assert.equal(relayedOffer.signalId,offerSignalId);assert.equal(JSON.parse(relayedOffer.payload).type,"offer");
 const gotAnswer=waitFor(host,m=>m.t==="signal"&&m.role==="guest","ANSWER_RELAY");guest.send(JSON.stringify({t:"signal",kind:"answer",callId,signalId:answerSignalId,inReplyToSignalId:offerSignalId,payload:signal("answer")}));
 const relayedAnswer=await gotAnswer;assert.equal(relayedAnswer.kind,"answer");assert.equal(relayedAnswer.callId,callId);assert.equal(relayedAnswer.signalId,answerSignalId);assert.equal(relayedAnswer.inReplyToSignalId,offerSignalId);assert.equal(JSON.parse(relayedAnswer.payload).type,"answer");
 console.log("PR266_WORKER_HEALTH: PASS");console.log("PR266_TWO_SYNTHETIC_PEER_AUTH: PASS");console.log("PR266_SYNTHETIC_OFFER_ANSWER_RELAY: PASS (no cryptographic/media proof)");
}catch(e){console.error(e);process.exitCode=1;}finally{for(const ws of sockets){try{ws.close(1000,"smoke-test-finished");}catch{}}}
