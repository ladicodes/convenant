/**
 * Shared helpers for the devnet lifecycle verifiers. The local wallet is the creator (and demo mint
 * authority); participant and stranger keys are ephemeral and in memory only. Expected failures are
 * sent with skipPreflight so they land on-chain as failed transactions with real signatures.
 */
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import { getAccount } from "@solana/spl-token";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";
import fs from "fs";
import os from "os";
import path from "path";
import { Covenant, idl } from "../sdk";
import { decodeCovenantError } from "../sdk/builders";

const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

export const TOKEN = 1_000_000n; // demo mint has 6 decimals
export const SOL_USD_FEED =
  "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
export const connection = new Connection(
  process.env.RPC_URL ?? "https://api.devnet.solana.com",
  "confirmed"
);
export const creator = Keypair.fromSecretKey(
  Uint8Array.from(
    JSON.parse(
      fs.readFileSync(
        process.env.WALLET ?? path.join(os.homedir(), ".config/solana/id.json"),
        "utf8"
      )
    )
  )
);
export const program = new Program<Covenant>(
  idl as Covenant,
  new AnchorProvider(connection, new Wallet(creator), {})
);
export const explorer = (sig: string) =>
  `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const steps: any[] = [];

/** Sends a legacy transaction, or pre-built versioned ones via `sendSigned`, and records the step. */
export async function send(
  label: string,
  ixs: TransactionInstruction[],
  signers: Keypair[],
  expectFail?: string
) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = signers[0].publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(...signers);
  return record(
    label,
    await connection.sendRawTransaction(tx.serialize(), {
      skipPreflight: !!expectFail,
    }),
    expectFail
  );
}

export async function sendSigned(label: string, tx: VersionedTransaction) {
  return record(label, await connection.sendRawTransaction(tx.serialize()));
}

export async function record(label: string, sig: string, expectFail?: string) {
  // HTTP polling (no websocket): records failed transactions instead of throwing, tolerates 429s.
  let info = null;
  for (let i = 0; i < 60 && !info; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    info = await connection
      .getTransaction(sig, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      })
      .catch(() => null);
  }
  if (!info) throw new Error(`transaction not confirmed: ${sig}`);
  const err = info?.meta?.err ?? null;
  const decoded = err
    ? decodeCovenantError({
        logs: info?.meta?.logMessages,
        message: JSON.stringify(err),
      })
    : null;
  const ok = expectFail ? !!err && decoded?.name === expectFail : !err;
  steps.push({
    label,
    ok,
    signature: sig,
    explorer: explorer(sig),
    error: decoded?.name ?? null,
    code: decoded?.code ?? null,
  });
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${label}  ${
      err ? `rejected: ${decoded?.name} (${decoded?.code})` : "confirmed"
    }  ${sig}`
  );
  if (!ok)
    throw new Error(
      `step failed: ${label} ${JSON.stringify(
        err
      )}\n${info?.meta?.logMessages?.join("\n")}`
    );
  return sig;
}

export const bal = async (k: PublicKey) =>
  (await getAccount(connection, k)).amount;
export const clusterTime = async () =>
  BigInt(
    (await connection.getBlockTime(await connection.getSlot("confirmed")))!
  );
export async function waitForClusterTime(t: bigint, what: string) {
  process.stdout.write(`waiting for ${what} (cluster time) `);
  while ((await clusterTime()) < t) {
    process.stdout.write(".");
    await new Promise((r) => setTimeout(r, 4000));
  }
  console.log();
}

export function fundSol(keys: Keypair[], lamports: number) {
  return keys.map((k) =>
    SystemProgram.transfer({
      fromPubkey: creator.publicKey,
      toPubkey: k.publicKey,
      lamports,
    })
  );
}

/** Returns leftover SOL from ephemeral keys to the creator (best effort). */
export async function sweepSol(keys: Keypair[]) {
  for (const k of keys) {
    const lamports = (await connection.getBalance(k.publicKey)) - 5000;
    if (lamports > 0)
      await send(
        "return leftover SOL from ephemeral key",
        [
          SystemProgram.transfer({
            fromPubkey: k.publicKey,
            toPubkey: creator.publicKey,
            lamports,
          }),
        ],
        [k]
      ).catch(() => undefined);
  }
}

export function writeEvidence(file: string, evidence: unknown) {
  const out = path.join(__dirname, "../docs", file);
  fs.writeFileSync(
    out,
    JSON.stringify(
      evidence,
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      2
    ) + "\n"
  );
  console.log(`evidence written to docs/${file}`);
}
