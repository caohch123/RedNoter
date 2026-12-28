import assert from "node:assert/strict";
import test from "node:test";
import { draftProof, verifyDraftProof, type Resolved } from "../server/model-settings.js";
import { imageIdentity, mergeCaptureImages } from "../server/topic-items.js";
import { randomBytes } from "node:crypto";

test("模型测试凭据只能用于原账号、原参数、原能力、原版本，有效期十分钟", () => {
  const before = process.env.CREATION_MODEL_CONFIG_KEY;
  process.env.CREATION_MODEL_CONFIG_KEY = randomBytes(32).toString("hex");
  try {
    const profile: Resolved = { provider: "bailian", apiKey:"example", baseUrl:"https://dashscope.aliyuncs.com", modelId:"test", contextWindow:16384 };
    const proof = draftProof("text", "a", "v", profile);
    verifyDraftProof(proof, "text", "a", "v", profile);
    const check = (p:Resolved, id="a", revision="v", token=proof) => verifyDraftProof(token, "text", id, revision, p);
    for (const patch of [{apiKey:"other"},{baseUrl:"https://example.org"},{modelId:"different"},{contextWindow:4096}]) {
      assert.throws(() => check({...profile,...patch}), /TEST_REQUIRED/);
    }
    assert.throws(() => check(profile,"b"), /TEST_REQUIRED/);
    assert.throws(() => check(profile,"a","changed"), /TEST_REQUIRED/);
    assert.throws(() => verifyDraftProof(proof,"vision","a","v",profile), /TEST_REQUIRED/);
    assert.throws(() => check(profile,"a","v",draftProof("text","a","v",profile,Date.now()-601000)), /TEST_REQUIRED/);
  } finally {
    if (before === undefined) delete process.env.CREATION_MODEL_CONFIG_KEY;
    else process.env.CREATION_MODEL_CONFIG_KEY = before;
  }
});

test("补图保持顺序、恢复首图且不会重复写入并发下载的图片", () => {
  const refs = Array.from({length:6}, (_,i)=>({ objectKey:"image"+i, mime:"image/jpeg",size:10,originalUrl:"https://a.xhscdn.com/id/"+i+"!v1" }));
  const order = refs.map(r=>imageIdentity(r.originalUrl));
  const partial = mergeCaptureImages(order, [], [refs[1],refs[3],refs[5]]);
  assert.deepEqual(partial.failedIndices,[0,2,4]);
  const repeated = {...refs[1],originalUrl:"https://b.xhscdn.com/id/1!v2?time=1"};
  const repaired = mergeCaptureImages(order,partial.refs,[refs[4],repeated,refs[2],refs[0]]);
  assert.equal(repaired.used.length,3);
  assert.deepEqual(repaired.failedIndices,[]);
  assert.deepEqual(repaired.refs.map(r=>r.objectKey),refs.map(r=>r.objectKey));
  assert.deepEqual(repaired.refs.map(r=>r.role),["cover","media","media","media","media","media"]);
  assert.equal(mergeCaptureImages(order,repaired.refs,refs).used.length,0);
});

