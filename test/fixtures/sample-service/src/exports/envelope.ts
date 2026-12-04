import { createECDH } from "node:crypto";

export function sharedSecret(partnerPublicKey: Buffer): Buffer {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return ecdh.computeSecret(partnerPublicKey);
}
