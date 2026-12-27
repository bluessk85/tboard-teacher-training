#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

async function hashPassword(password, saltB64) {
  const saltBytes = saltB64
    ? Uint8Array.from(Buffer.from(saltB64, "base64"))
    : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations: 100_000, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  const hash = Buffer.from(bits).toString("base64");
  const salt = Buffer.from(saltBytes).toString("base64");
  return `pbkdf2$${salt}$${hash}`;
}

const rl = createInterface({ input, output });
const password = process.argv[2] || (await rl.question("Owner password: "));
rl.close();
const hashed = await hashPassword(password);
console.log("\nAdd to .dev.vars / wrangler secret:\n");
console.log(`OWNER_PASSWORD_HASH=${hashed}`);
console.log(`SESSION_SECRET=${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex")}`);
