import { createHmac } from "node:crypto";

/**
 * Exact byte-for-byte TypeScript implementation of ORDURA `ORDURA-DEV-AUTH-v1`
 * length-prefixed HMAC-SHA256 signing (`backend/app/services/intake_service.py`).
 *
 * Security Invariant:
 * - Lives strictly inside the server-side Partner Simulator BFF (NEVER imported by browser code).
 * - Exposes a pluggable `WebhookSigner` contract so production `OD-07` can be swapped in
 *   without touching business logic once approved.
 */

export const DEV_AUTH_PROTOCOL_VERSION = "ORDURA-DEV-AUTH-v1";

export const HEADER_DEV_SENDER = "X-Ordura-Dev-Sender";
export const HEADER_TIMESTAMP = "X-Ordura-Timestamp";
export const HEADER_DELIVERY_ID = "X-Ordura-Delivery-Id";
export const HEADER_SIGNATURE = "X-Ordura-Signature";

export interface SignWebhookRequestParams {
  readonly method: "POST" | "GET";
  readonly requestTarget: string;
  readonly timestampSeconds: number;
  readonly deliveryId: string;
  readonly rawBody: Buffer;
}

export interface WebhookSigner {
  readonly protocolName: string;
  sign_headers(params: SignWebhookRequestParams): Record<string, string>;
}

/**
 * Mirrors `encode_length_prefixed_parts` in `backend/app/services/intake_service.py`:
 * `<byte_length_ascii>:<raw_bytes>\n` for each component.
 */
export function encode_length_prefixed_parts(parts: readonly Buffer[]): Buffer {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`${part.length}:`, "ascii"));
    chunks.push(part);
    chunks.push(Buffer.from("\n", "ascii"));
  }
  return Buffer.concat(chunks);
}

export function build_dev_auth_signing_input(params: {
  readonly senderId: string;
  readonly method: string;
  readonly requestTarget: string;
  readonly timestampSeconds: number;
  readonly deliveryId: string;
  readonly rawBody: Buffer;
}): Buffer {
  return encode_length_prefixed_parts([
    Buffer.from(DEV_AUTH_PROTOCOL_VERSION, "ascii"),
    Buffer.from(params.senderId, "utf-8"),
    Buffer.from(params.method.trim().toUpperCase(), "ascii"),
    Buffer.from(params.requestTarget, "utf-8"),
    Buffer.from(String(Math.trunc(params.timestampSeconds)), "ascii"),
    Buffer.from(params.deliveryId, "utf-8"),
    params.rawBody,
  ]);
}

export function compute_dev_auth_signature(params: {
  readonly devSecret: string;
  readonly senderId: string;
  readonly method: string;
  readonly requestTarget: string;
  readonly timestampSeconds: number;
  readonly deliveryId: string;
  readonly rawBody: Buffer;
}): string {
  if (!params.devSecret) {
    throw new Error("devSecret must be a non-empty string.");
  }
  const canonicalInput = build_dev_auth_signing_input(params);
  return createHmac("sha256", Buffer.from(params.devSecret, "utf-8"))
    .update(canonicalInput)
    .digest("hex");
}

export class DevAuthV1WebhookSigner implements WebhookSigner {
  readonly protocolName = DEV_AUTH_PROTOCOL_VERSION;
  private readonly senderId: string;
  private readonly devSecret: string;
  private readonly userAgent: string;

  constructor(config: {
    readonly senderId: string;
    readonly devSecret: string;
    readonly userAgent: string;
  }) {
    this.senderId = config.senderId;
    this.devSecret = config.devSecret;
    this.userAgent = config.userAgent;
  }

  sign_headers(params: SignWebhookRequestParams): Record<string, string> {
    const signature = compute_dev_auth_signature({
      devSecret: this.devSecret,
      senderId: this.senderId,
      method: params.method,
      requestTarget: params.requestTarget,
      timestampSeconds: params.timestampSeconds,
      deliveryId: params.deliveryId,
      rawBody: params.rawBody,
    });
    const headers: Record<string, string> = {
      "User-Agent": this.userAgent,
      [HEADER_DEV_SENDER]: this.senderId,
      [HEADER_TIMESTAMP]: String(Math.trunc(params.timestampSeconds)),
      [HEADER_DELIVERY_ID]: params.deliveryId,
      [HEADER_SIGNATURE]: signature,
    };
    if (params.method === "POST") {
      headers["Content-Type"] = "application/json";
      headers["Idempotency-Key"] = params.deliveryId;
      headers["X-Correlation-ID"] = params.deliveryId;
    }
    return headers;
  }
}

export const PRODUCTION_AUTH_PROTOCOL_VERSION = "ORDURA-WEBHOOK-v1";

export class ProductionWebhookSigner implements WebhookSigner {
  readonly protocolName = PRODUCTION_AUTH_PROTOCOL_VERSION;
  readonly #keyId: string;
  readonly #key: Buffer;

  constructor(keyId: string, secretHex: string) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(keyId) || !/^[a-f0-9]{64}$/.test(secretHex)) {
      throw new Error("Invalid OD-07 signing credential.");
    }
    this.#keyId = keyId;
    this.#key = Buffer.from(secretHex, "hex");
  }

  sign_headers(params: SignWebhookRequestParams): Record<string, string> {
    const timestamp = String(params.timestampSeconds);
    if (!Number.isSafeInteger(params.timestampSeconds) || params.timestampSeconds <= 0 ||
        !/^[A-Za-z0-9_.:-]{1,128}$/.test(params.deliveryId) ||
        !/^\/[!-~]+$/.test(params.requestTarget) ||
        (params.method === "GET" && params.rawBody.length !== 0)) {
      throw new Error("Invalid OD-07 request metadata.");
    }
    const framed = encode_length_prefixed_parts([
      ...[this.protocolName, this.#keyId, params.method, params.requestTarget, timestamp, params.deliveryId]
        .map((value) => Buffer.from(value, "ascii")),
      params.rawBody,
    ]);
    return {
      "X-Ordura-Key-Id": this.#keyId,
      [HEADER_TIMESTAMP]: timestamp,
      [HEADER_DELIVERY_ID]: params.deliveryId,
      [HEADER_SIGNATURE]: createHmac("sha256", this.#key).update(framed).digest("hex"),
      "X-Correlation-ID": params.deliveryId,
      ...(params.method === "POST" ? { "Content-Type": "application/json" } : {}),
    };
  }
}
