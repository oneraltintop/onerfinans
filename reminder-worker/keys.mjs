// Kendi bilgisayarında çalıştır. Özel anahtar ve eşleştirme kodunu paylaşma veya Git'e ekleme.
import { generateKeyPairSync, randomBytes } from "node:crypto";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const p = publicKey.export({ format: "jwk" });
const bytes = Buffer.concat([Buffer.from([4]), Buffer.from(p.x, "base64url"), Buffer.from(p.y, "base64url")]);
console.log("VAPID_PUBLIC_KEY=" + bytes.toString("base64url"));
console.log("VAPID_PRIVATE_JWK=" + JSON.stringify(privateKey.export({ format: "jwk" })));
console.log("PAIRING_TOKEN=" + randomBytes(32).toString("base64url"));
