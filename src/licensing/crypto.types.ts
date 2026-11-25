export interface LicenseCrypto {
  publicKey(scope: string): Promise<string>;
  fingerprint(publicKeyPem: string): Promise<string>;
  sign(scope: string, challenge: string): Promise<string>;
  verify(document: string, publicKeyPem: string): Promise<string>;
}
