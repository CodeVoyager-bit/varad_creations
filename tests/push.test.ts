import { ObjectId } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from "node:crypto";
import { encryptPayload, isBrowserKey, isPushEndpoint, newVapidKeys, vapidAuthorization } from "@/server/web-push";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { endUserSessions } from "@/server/delivery-access";
import { pushNewOrder, pushTest, savePushDevice } from "@/server/push";

const unb64 = (text: string) => Buffer.from(text, "base64url");

/** What the browser does with a message: the other half of RFC 8291. */
function decrypt(body: Buffer, browserPrivate: Buffer, authSecret: Buffer) {
  const salt = body.subarray(0, 16);
  const idLength = body[20];
  const senderPublic = body.subarray(21, 21 + idLength);
  const sealed = body.subarray(21 + idLength);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(browserPrivate);
  const browserPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(senderPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), browserPublic, senderPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = createDecipheriv("aes-128-gcm", key, nonce);
  decipher.setAuthTag(sealed.subarray(sealed.length - 16));
  const padded = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
  expect(padded[padded.length - 1]).toBe(2);
  return { record: body.readUInt32BE(16), text: padded.subarray(0, padded.length - 1).toString() };
}

describe("Web Push", () => {
  it("encrypts exactly as the worked example in RFC 8291 (appendix A)", () => {
    const body = encryptPayload(
      Buffer.from("When I grow up, I want to be a watermelon"),
      unb64("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"),
      unb64("BTBZMqHH6r4Tts7J_aSIgg"),
      { salt: unb64("DGv6ra1nlYgDCS1FRnbzlw"), senderPrivate: unb64("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") },
    );
    expect(body.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("gives a browser a message only it can read, different every time", () => {
    const browser = createECDH("prime256v1");
    browser.generateKeys();
    const auth = Buffer.from("0123456789abcdef");
    const message = JSON.stringify({ title: "Out for delivery", body: "VC1002 is on its way.", href: "/admin/orders/1" });
    const first = encryptPayload(Buffer.from(message), browser.getPublicKey(), auth);
    const second = encryptPayload(Buffer.from(message), browser.getPublicKey(), auth);
    expect(first.equals(second)).toBe(false);
    expect(decrypt(first, browser.getPrivateKey(), auth)).toEqual({ record: 4096, text: message });
    expect(decrypt(second, browser.getPrivateKey(), auth).text).toBe(message);
    // the wrong auth secret can't open it
    expect(() => decrypt(first, browser.getPrivateKey(), Buffer.from("fedcba9876543210"))).toThrow();
  });

  it("signs a VAPID token that the shop's public key verifies", () => {
    const keys = { ...newVapidKeys(), subject: "mailto:owner@example.com" };
    expect(keys.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    expect(keys.privateKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const header = vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", keys, 1_800_000_000);
    const [, token, k] = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(keys.publicKey);
    const [head, claims, signature] = token.split(".");
    expect(JSON.parse(unb64(head).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(unb64(claims).toString())).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: 1_800_000_000 + 12 * 3600,
      sub: "mailto:owner@example.com",
    });
    const point = unb64(keys.publicKey);
    const publicKey = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") },
      format: "jwk",
    });
    expect(verify("sha256", Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, unb64(signature))).toBe(true);
  });

  it("only ever sends to the browsers' push services", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc:def",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
      "https://web.push.apple.com/QGuQyavXutnMH",
    ])
      expect(isPushEndpoint(ok), ok).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/fcm/send/abc",
      "https://fcm.googleapis.com.evil.example/x",
      "https://user@fcm.googleapis.com/x",
      "https://127.0.0.1/x",
      "https://localhost/x",
      "https://evilpush.apple.com.example/x",
      "not a url",
      42,
      `https://fcm.googleapis.com/${"a".repeat(1000)}`,
    ])
      expect(isPushEndpoint(bad), String(bad)).toBe(false);
  });

  it("accepts only a real browser key", () => {
    const browser = createECDH("prime256v1");
    browser.generateKeys();
    expect(isBrowserKey(browser.getPublicKey().toString("base64url"))).toBe(true);
    const offCurve = Buffer.alloc(65, 1);
    offCurve[0] = 4;
    expect(isBrowserKey(offCurve.toString("base64url"))).toBe(false);
    expect(isBrowserKey("short")).toBe(false);
  });
});

describe("new-order notifications", () => {
  const keys = newVapidKeys();
  /** What each push service was sent, by endpoint; `answers` decides what it replies. */
  const sent = new Map<string, Buffer>();
  const answers = new Map<string, number>();
  const browser = createECDH("prime256v1");
  browser.generateKeys();
  const auth = Buffer.from("0123456789abcdef");
  const url = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
  const device = (name: string) => ({ endpoint: url(name), expirationTime: null, keys: { p256dh: browser.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } });
  const user = async (role: "admin" | "customer", disabled = false) => {
    const _id = new ObjectId();
    await C.users.insertOne({ _id, name: "U", email: `${_id}@x.invalid`, phoneNumber: `+91${_id}`, role, disabled, createdAt: new Date() });
    return _id.toHexString();
  };
  let n = 0;
  const order = async (paymentStatus: string, status = "placed") => {
    const _id = new ObjectId();
    await C.orders.insertOne({ _id, userId: "u", idempotencyKey: `k${++n}`, number: `VC${n}`, status, paymentStatus, paymentMethod: "cod", pricing: { totalPaise: 30500 }, address: { name: "Asha Patil", phone: "+919800000101", flat: "12", pincode: "411028" }, createdAt: new Date() } as never);
    return _id.toHexString();
  };
  const names = () => [...sent.keys()].map((e) => e.split("/").at(-1)).sort();

  beforeAll(async () => {
    await db.dropDatabase();
    await ensureIndexes();
    vi.stubGlobal("fetch", async (endpoint: string, init: { body: Buffer }) => {
      const status = answers.get(endpoint) ?? 201;
      if (status === 0) throw new Error("no connection");
      sent.set(endpoint, init.body);
      return { ok: status < 300, status };
    });
  });
  beforeEach(async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", keys.publicKey);
    vi.stubEnv("VAPID_PRIVATE_KEY", keys.privateKey);
    sent.clear();
    answers.clear();
    await Promise.all([C.pushDevices.deleteMany({}), C.users.deleteMany({})]);
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await client.close();
  });

  it("tells every current admin's device, and nobody else, without personal details", async () => {
    const [a, b, former, off] = [await user("admin"), await user("admin"), await user("customer"), await user("admin", true)];
    for (const [id, name] of [[a, "a-phone"], [a, "a-laptop"], [b, "b-phone"], [former, "former"], [off, "disabled"]]) await savePushDevice(id, device(name));
    const id = await order("cod_due");
    expect(await pushNewOrder(id)).toBe(3);
    expect(names()).toEqual(["a-laptop", "a-phone", "b-phone"]);
    const text = decrypt(sent.get(url("a-phone"))!, browser.getPrivateKey(), auth).text;
    expect(JSON.parse(text)).toEqual({ title: `New order VC${n} · ₹305`, body: "Cash on delivery · 411028", href: `/admin/orders/${id}`, tag: `order-${id}` });
  });

  it("stays quiet until the shop can act, and when the keys aren't set", async () => {
    await savePushDevice(await user("admin"), device("a"));
    expect(await pushNewOrder(await order("awaiting_payment"))).toBe(0);
    expect(await pushNewOrder(await order("cod_due", "cancelled"))).toBe(0);
    expect(await pushNewOrder("not an id")).toBe(0);
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(await pushNewOrder(await order("cod_due"))).toBe(0);
    expect(names()).toEqual([]);
  });

  it("forgets a device that is gone, keeps one that had a hiccup, and never throws", async () => {
    const a = await user("admin");
    for (const [name, status] of [["gone", 410], ["busy", 503], ["offline", 0], ["fine", 201]] as const) {
      await savePushDevice(a, device(name));
      answers.set(url(name), status);
    }
    expect(await pushNewOrder(await order("verification_pending"))).toBe(1);
    expect((await C.pushDevices.find({}).toArray()).map((d) => d.endpoint.split("/").at(-1)).sort()).toEqual(["busy", "fine", "offline"]);
  });

  it("accepts real browsers only, keeps the latest 8 per admin, and hands a shared browser over", async () => {
    const [a, b] = [await user("admin"), await user("admin")];
    for (const bad of [null, {}, { ...device("x"), endpoint: "https://127.0.0.1/x" }, { ...device("x"), keys: { p256dh: "short", auth: "short" } }]) await expect(savePushDevice(a, bad)).rejects.toThrow(/can’t receive/);
    for (let i = 0; i < 10; i++) {
      await savePushDevice(a, device(`d${i}`));
      await new Promise((r) => setTimeout(r, 3)); // distinct times
    }
    expect((await C.pushDevices.find({ userId: a }).sort({ updatedAt: 1 }).toArray()).map((d) => d.endpoint.split("/").at(-1))).toEqual(["d2", "d3", "d4", "d5", "d6", "d7", "d8", "d9"]);
    await savePushDevice(b, device("d9"));
    expect(await C.pushDevices.countDocuments({ endpoint: url("d9") })).toBe(1);
    await expect(pushTest(a, url("d9"), true)).rejects.toThrow(/couldn’t be delivered/); // not theirs any more
    await pushTest(b, url("d9"), true);
    expect(names()).toEqual(["d9"]);
    await endUserSessions(a); // password reset, disabled or no longer an admin
    expect(await C.pushDevices.countDocuments({})).toBe(1);
  });
});
