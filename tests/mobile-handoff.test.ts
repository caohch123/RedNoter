import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import Fastify from "fastify";
import { db, env } from "../server/config.js";
import { buildCloudManifest, goJsonStringify } from "../server/handoff-cloud-client.js";
import { ApiError } from "../server/http-helpers.js";
import { deleteMedia, storeMedia } from "../server/media.js";
import {
  buildMiniappSchemeUrl,
  cancelActiveHandoffForFinalization,
  isValidPublicHttpsOrigin,
} from "../server/mobile-handoff.js";
import { registerMobileHandoffRoutes } from "../server/routes/mobile-handoff.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1uoAAAAASUVORK5CYII=",
  "base64",
);

describe("mobile publish QR handoff", () => {
  const testOwners: string[] = [];
  const createdMediaKeys: string[] = [];
  const originalSigningKey = env.handoffSigningKey;
  const originalRelayUrl = env.handoffCloudServerUrl;
  const originalRelayKeyFile = env.handoffCloudControlKeyFile;
  let originalConfig: { appId: string; launchEnvironment: string; publicUrl: string; updatedBy: string } | null | undefined;

  after(async () => {
    env.handoffSigningKey = originalSigningKey;
    env.handoffCloudServerUrl = originalRelayUrl;
    env.handoffCloudControlKeyFile = originalRelayKeyFile;
    if (originalConfig !== undefined) {
      if (originalConfig === null) {
        await db.mobilePublishConfig.deleteMany({ where: { id: "default" } });
      } else {
        await db.mobilePublishConfig.upsert({
          where: { id: "default" },
          create: { id: "default", ...originalConfig },
          update: originalConfig,
        });
      }
    }
    for (const ownerId of testOwners) {
      await db.mobileHandoff.deleteMany({ where: { ownerId } });
      await db.finalization.deleteMany({ where: { ownerId } });
      await db.draft.deleteMany({ where: { ownerId } });
    }
    await Promise.allSettled(createdMediaKeys.map((key) => deleteMedia(key)));
    await db.$disconnect();
  });

  test("miniapp scheme and public HTTPS validation mirror reference rules", () => {
    const now = new Date("2026-12-13T12:00:00.000Z");
    const expiresAt = new Date(now.getTime() + 9 * 60 * 1000);
    const ticket = "A".repeat(32);
    const appId = "65a1b2c3d4e5f60718293a4b";

    assert.equal(isValidPublicHttpsOrigin("https://handoff.example.com"), true);
    assert.equal(isValidPublicHttpsOrigin("http://handoff.example.com"), false);
    assert.equal(isValidPublicHttpsOrigin("https://localhost"), false);
    assert.equal(isValidPublicHttpsOrigin("https://127.0.0.1"), false);
    assert.equal(isValidPublicHttpsOrigin("https://192.168.1.10"), false);
    assert.equal(isValidPublicHttpsOrigin("https://[::1]"), false);

    assert.equal(
      buildMiniappSchemeUrl({
        state: "created",
        ticket,
        expiresAt,
        appId,
        launchEnvironment: "release",
        publicUrl: "https://handoff.example.com",
        now,
      }),
      `xhsdiscover://miniapp/${appId}/pages/publish/index?scene=${ticket}`,
    );

    const trialUrl = buildMiniappSchemeUrl({
      state: "created",
      ticket,
      expiresAt,
      appId,
      launchEnvironment: "trial",
      publicUrl: "https://handoff.example.com",
      now,
    });
    assert.ok(trialUrl.startsWith("https://www.xiaohongshu.com/miniapp/status?"));
    assert.ok(trialUrl.includes(`${appId}_trial`));
    assert.ok(trialUrl.includes("fullscreen=true"));

    assert.equal(
      buildMiniappSchemeUrl({
        state: "scanned",
        ticket,
        expiresAt,
        appId,
        launchEnvironment: "trial",
        publicUrl: "https://handoff.example.com",
        now,
      }),
      "",
    );
    assert.equal(
      buildMiniappSchemeUrl({
        state: "created",
        ticket,
        expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
        appId,
        launchEnvironment: "trial",
        publicUrl: "https://handoff.example.com",
        now,
      }),
      "",
    );
  });

  test("admin config RBAC, frozen snapshot ticket lifecycle, HMAC media stream, and revocation", async () => {
    const prevCfg = await db.mobilePublishConfig.findUnique({ where: { id: "default" } });
    originalConfig = prevCfg
      ? {
        appId: prevCfg.appId,
        launchEnvironment: prevCfg.launchEnvironment,
        publicUrl: prevCfg.publicUrl,
        updatedBy: prevCfg.updatedBy,
      }
      : null;

    env.handoffSigningKey = "test-handoff-signing-key-at-least-32-chars";
    env.handoffCloudServerUrl = "";
    env.handoffCloudControlKeyFile = "";
    const ownerId = `handoff-user-${randomUUID()}`;
    const adminId = `handoff-admin-${randomUUID()}`;
    testOwners.push(ownerId);

    const draftId = randomUUID();
    const mediaId = randomUUID();
    const finalId = randomUUID();
    const objectKey = `test-handoff-${randomUUID()}.png`;
    createdMediaKeys.push(objectKey);

    await storeMedia(objectKey, "image/png", TINY_PNG, true);
    await db.draft.create({
      data: {
        id: draftId,
        ownerId,
        revision: 1,
        name: "测试草稿",
        data: {
          title: "扫码测试标题",
          body: "扫码测试正文内容",
          tags: ["测试"],
          coverId: mediaId,
          videoId: null,
          imageIds: [mediaId],
          publishKind: null,
          settings: {
            mode: "original",
            topic: "",
            category: "",
            facts: "",
            audience: "",
            tone: "",
            length: "short",
            titleStyle: "",
            tagCount: 3,
            emoji: false,
            instructions: "",
            reference: "",
            angle: "",
            intensity: 60,
            referenceTitle: "",
            referenceId: null,
            referenceTags: [],
            referenceMeta: null,
            source: "paste",
            keepHook: true,
            keepParagraphs: true,
            keepTags: false,
          },
        },
      },
    });
    await db.media.create({
      data: { id: mediaId, draftId, objectKey, mime: "image/png" },
    });
    await db.finalization.create({
      data: {
        id: finalId,
        draftId,
        ownerId,
        revision: 1,
        title: "扫码测试标题",
        body: "扫码测试正文内容",
        tags: ["测试"],
        coverId: mediaId,
        imageIds: [mediaId],
      },
    });

    const app = Fastify();
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof ApiError) {
        return reply.code(error.statusCode).send({ code: error.code, message: error.message });
      }
      if ((error as { name?: string }).name === "ZodError") {
        return reply.code(400).send({ code: "VALIDATION_ERROR", message: "参数不合法" });
      }
      return reply.code(500).send({ code: "INTERNAL", message: String(error) });
    });
    registerMobileHandoffRoutes(app, {
      owner: async (req) => {
        const actor = req.headers["x-test-actor"];
        if (actor === "admin") return adminId;
        return ownerId;
      },
      requireAdmin: async (req) => {
        if (req.headers["x-test-actor"] !== "admin") {
          throw new ApiError(403, "FORBIDDEN", "仅管理员可访问");
        }
        return adminId;
      },
    });

    try {
      // Non-admin blocked from admin endpoints
      const forbiddenRes = await app.inject({
        method: "GET",
        url: "/v1/creation/admin/mobile-publish",
      });
      assert.equal(forbiddenRes.statusCode, 403);

      // Admin saves valid configuration
      const saveCfgRes = await app.inject({
        method: "PUT",
        url: "/v1/creation/admin/mobile-publish",
        headers: { "x-test-actor": "admin" },
        payload: {
          appId: "65a1b2c3d4e5f60718293a4b",
          launchEnvironment: "trial",
          publicUrl: "https://handoff.example.com/",
        },
      });
      assert.equal(saveCfgRes.statusCode, 200);
      assert.equal(saveCfgRes.json().available, true);

      // Creator checks availability (must not expose appId or publicUrl)
      const availRes = await app.inject({
        method: "GET",
        url: "/v1/creation/mobile-handoff/availability",
      });
      assert.equal(availRes.statusCode, 200);
      const availJson = availRes.json() as Record<string, unknown>;
      assert.equal(availJson.available, true);
      assert.equal("appId" in availJson, false);
      assert.equal("publicUrl" in availJson, false);

      // Initial GET returns 200 { session: null } (zero 404 console errors)
      const emptyGet = await app.inject({
        method: "GET",
        url: `/v1/creation/my/finalizations/${finalId}/mobile-handoff`,
      });
      assert.equal(emptyGet.statusCode, 200);
      assert.equal(emptyGet.json().session, null);

      // Create handoff ticket
      const reqId = "b".repeat(32);
      const createRes = await app.inject({
        method: "POST",
        url: `/v1/creation/my/finalizations/${finalId}/mobile-handoff`,
        payload: { requestId: reqId },
      });
      assert.equal(createRes.statusCode, 201);
      const createdJson = createRes.json() as {
        session: { id: string; state: string; snapshot: { media: { previewUrl: string }[] } };
        ticket: string;
        miniappSchemeUrl: string;
      };
      assert.equal(createdJson.session.state, "created");
      assert.match(createdJson.ticket, /^[A-Za-z0-9_-]{32}$/);
      assert.ok(createdJson.miniappSchemeUrl.startsWith("https://www.xiaohongshu.com/miniapp/status?"));

      // Receiver opens ticket once
      const openRes = await app.inject({
        method: "POST",
        url: "/v1/handoff/open",
        payload: { ticket: createdJson.ticket },
      });
      assert.equal(openRes.statusCode, 200);
      const openJson = openRes.json() as {
        receiver_token: string;
        envelope: { state: string; snapshot: { media: { previewUrl: string }[] } };
      };
      assert.equal(openJson.envelope.state, "scanned");

      // Second open with same ticket returns 409
      const dupOpen = await app.inject({
        method: "POST",
        url: "/v1/handoff/open",
        payload: { ticket: createdJson.ticket },
      });
      assert.equal(dupOpen.statusCode, 409);

      // Signed media URL works and rejects tampered key
      const mediaPath = new URL(openJson.envelope.snapshot.media[0]!.previewUrl);
      const okMedia = await app.inject({
        method: "GET",
        url: `${mediaPath.pathname}${mediaPath.search}`,
      });
      assert.equal(okMedia.statusCode, 200);
      assert.deepEqual(okMedia.rawPayload, TINY_PNG);

      const badMedia = await app.inject({
        method: "GET",
        url: `${mediaPath.pathname}?key=invalid`,
      });
      assert.equal(badMedia.statusCode, 401);

      // Claim -> Editor transitions
      const claimRes = await app.inject({
        method: "POST",
        url: "/v1/handoff/claim",
        headers: { authorization: `Bearer ${openJson.receiver_token}` },
      });
      assert.equal(claimRes.statusCode, 200);
      assert.equal(claimRes.json().envelope.state, "claimed");

      const editorRes = await app.inject({
        method: "POST",
        url: "/v1/handoff/editor",
        headers: { authorization: `Bearer ${openJson.receiver_token}` },
      });
      assert.equal(editorRes.statusCode, 200);
      assert.equal(editorRes.json().envelope.state, "editor_opened");

      // Auto-revoke when finalization is marked published
      await db.$transaction((tx) => cancelActiveHandoffForFinalization(tx, finalId));
      const revokedSession = await app.inject({
        method: "GET",
        url: "/v1/handoff/session",
        headers: { authorization: `Bearer ${openJson.receiver_token}` },
      });
      assert.equal(revokedSession.statusCode, 410);

      const revokedMedia = await app.inject({
        method: "GET",
        url: `${mediaPath.pathname}${mediaPath.search}`,
      });
      assert.equal(revokedMedia.statusCode, 410);
    } finally {
      await app.close();
    }
  });

  test("handoff-cloud relay client Go JSON parity, multipart upload, poll, and cancel", async () => {
    assert.equal(goJsonStringify({ text: "a<b&c>d" }), '{"text":"a\\u003cb\\u0026c\\u003ed"}');

    const manifest = buildCloudManifest({
      publicationId: "pub-123",
      revision: 2,
      title: "测试<标题>&1",
      body: "正文内容",
      topics: ["小红书"],
      media: [{
        assetId: "asset-1",
        kind: "image",
        mime: "image/png",
        sha256: createHash("sha256").update(TINY_PNG).digest("hex"),
        previewUrl: "",
        width: 1,
        height: 1,
        duration: 0,
        size: TINY_PNG.length,
      }],
      fingerprint: "ignored",
    });
    assert.equal(manifest.version_id, "rev-2");
    assert.equal(manifest.media[0]?.preview_url, "/api/v1/assets/asset-1/file");
    const canonical = goJsonStringify({
      ...manifest,
      media: manifest.media.map((m) => ({ ...m, preview_url: "" })),
      fingerprint: "",
    });
    assert.equal(manifest.fingerprint, createHash("sha256").update(canonical).digest("hex"));

    const tempDir = mkdtempSync(join(tmpdir(), "relay-test-"));
    const keyFile = join(tempDir, "control.key");
    const controlKey = "relay-control-secret-key-at-least-32-chars";
    writeFileSync(keyFile, `${controlKey}\n`, "utf8");

    let serverState = "created";
    let uploadedBody = "";
    const relayTicket = "R".repeat(32);
    const relayId = "RelaySession1234567890abcdefghij";
    const expiresIso = new Date(Date.now() + 9 * 60 * 1000).toISOString();

    const relayServer = http.createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${controlKey}`) {
        res.writeHead(401).end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        if (req.method === "POST" && req.url === "/control/sessions") {
          uploadedBody = Buffer.concat(chunks).toString("latin1");
          res.writeHead(201, { "content-type": "application/json" });
          res.end(JSON.stringify({
            id: relayId,
            state: serverState,
            expires_at: expiresIso,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ticket: relayTicket,
            launch_path: `pages/publish/index?scene=${relayTicket}`,
            browser_url: `https://handoff.example.com/receive?ticket=${relayTicket}`,
            events: [{ state: "created", at: new Date().toISOString() }],
          }));
          return;
        }
        if (req.method === "GET" && req.url === `/control/sessions/${relayId}`) {
          serverState = "scanned";
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({
            id: relayId,
            state: serverState,
            expires_at: expiresIso,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            events: [
              { state: "created", at: new Date().toISOString() },
              { state: "scanned", at: new Date().toISOString() },
            ],
          }));
          return;
        }
        if (req.method === "POST" && req.url === `/control/sessions/${relayId}/cancel`) {
          serverState = "cancelled";
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({
            id: relayId,
            state: serverState,
            expires_at: expiresIso,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            events: [{ state: "cancelled", at: new Date().toISOString() }],
          }));
          return;
        }
        res.writeHead(404).end();
      });
    });

    await new Promise<void>((resolve) => relayServer.listen(0, "127.0.0.1", resolve));
    const address = relayServer.address();
    assert.ok(address && typeof address === "object");

    const ownerId = `relay-user-${randomUUID()}`;
    const adminId = `relay-admin-${randomUUID()}`;
    testOwners.push(ownerId);
    const draftId = randomUUID();
    const mediaId = randomUUID();
    const finalId = randomUUID();
    const objectKey = `test-relay-${randomUUID()}.png`;
    createdMediaKeys.push(objectKey);

    await storeMedia(objectKey, "image/png", TINY_PNG, true);
    await db.draft.create({
      data: {
        id: draftId,
        ownerId,
        revision: 1,
        name: "中继草稿",
        data: {
          title: "中继测试标题",
          body: "中继测试正文",
          tags: ["中继"],
          coverId: mediaId,
          videoId: null,
          imageIds: [mediaId],
          publishKind: null,
          settings: {
            mode: "original",
            topic: "",
            category: "",
            facts: "",
            audience: "",
            tone: "",
            length: "short",
            titleStyle: "",
            tagCount: 3,
            emoji: false,
            instructions: "",
            reference: "",
            angle: "",
            intensity: 60,
            referenceTitle: "",
            referenceId: null,
            referenceTags: [],
            referenceMeta: null,
            source: "paste",
            keepHook: true,
            keepParagraphs: true,
            keepTags: false,
          },
        },
      },
    });
    await db.media.create({ data: { id: mediaId, draftId, objectKey, mime: "image/png" } });
    await db.finalization.create({
      data: {
        id: finalId,
        draftId,
        ownerId,
        revision: 1,
        title: "中继测试标题",
        body: "中继测试正文",
        tags: ["中继"],
        coverId: mediaId,
        imageIds: [mediaId],
      },
    });

    env.handoffCloudServerUrl = `http://127.0.0.1:${address.port}`;
    env.handoffCloudControlKeyFile = keyFile;

    const app = Fastify();
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof ApiError) {
        return reply.code(error.statusCode).send({ code: error.code, message: error.message });
      }
      return reply.code(500).send({ code: "INTERNAL", message: String(error) });
    });
    registerMobileHandoffRoutes(app, {
      owner: async () => ownerId,
      requireAdmin: async () => adminId,
    });

    try {
      await db.mobilePublishConfig.upsert({
        where: { id: "default" },
        create: { id: "default", appId: "6ae18b2ceb606300016aa0c3", launchEnvironment: "trial", publicUrl: "https://8.138.93.241.sslip.io", updatedBy: "test" },
        update: { appId: "6ae18b2ceb606300016aa0c3", launchEnvironment: "trial", publicUrl: "https://8.138.93.241.sslip.io", updatedBy: "test" },
      });

      const createRes = await app.inject({
        method: "POST",
        url: `/v1/creation/my/finalizations/${finalId}/mobile-handoff`,
        payload: { requestId: "c".repeat(32) },
      });
      assert.equal(createRes.statusCode, 201);
      const createdJson = createRes.json();
      assert.equal(createdJson.session.id, relayId);
      assert.equal(createdJson.ticket, relayTicket);
      assert.ok(createdJson.miniappSchemeUrl.includes("6ae18b2ceb606300016aa0c3_trial"));
      assert.ok(uploadedBody.includes('name="manifest"'));
      assert.ok(uploadedBody.includes(`name="asset_${mediaId}"`));

      const pollRes = await app.inject({
        method: "GET",
        url: `/v1/creation/my/finalizations/${finalId}/mobile-handoff`,
      });
      assert.equal(pollRes.statusCode, 200);
      assert.equal(pollRes.json().session.state, "scanned");

      const cancelRes = await app.inject({
        method: "POST",
        url: `/v1/creation/my/finalizations/${finalId}/mobile-handoff/cancel`,
      });
      assert.equal(cancelRes.statusCode, 200);
      assert.equal(cancelRes.json().session.state, "cancelled");
    } finally {
      await app.close();
      await new Promise<void>((resolve) => relayServer.close(() => resolve()));
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
