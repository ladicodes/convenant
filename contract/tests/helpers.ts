import { BN, BorshAccountsCoder, Program } from "@anchor-lang/core";
import {
  ACCOUNT_SIZE,
  AccountLayout,
  MINT_SIZE,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createInitializeAccount3Instruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
} from "@solana/spl-token";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { expect } from "chai";
import { FailedTransactionMetadata, LiteSVM } from "litesvm";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { Covenant, idl, marketAddresses, positionPda } from "../sdk";

// LiteSVM 0.8 cannot load SBPF v3; tests run a v0 build of the identical source (pnpm build:test).
// The deployed devnet binary is the v3 build in target/deploy (verified on devnet directly).
export const PROGRAM_SO = path.join(__dirname, "../target/sbf-v0/covenant.so");
export const DECIMALS = 6;
export const TOKEN = 1_000_000n; // 1 test token in base units

/** Custom program error codes (6000 + declaration index), read from the IDL. */
export const ERR: Record<string, number> = Object.fromEntries(
  idl.errors.map((e) => [e.name, e.code])
);

export class Env {
  svm: LiteSVM;
  program: Program<Covenant>;
  coder: BorshAccountsCoder;
  payer: Keypair;

  constructor() {
    this.svm = new LiteSVM();
    this.program = new Program(
      idl as Covenant,
      {
        // Instruction building and decoding only; never used for RPC.
        connection: new Connection("http://127.0.0.1:1"),
      } as any
    );
    this.coder = this.program.coder.accounts as BorshAccountsCoder;
    this.svm.addProgramFromFile(this.program.programId, PROGRAM_SO);
    this.payer = this.wallet();
  }

  wallet(sol = 100): Keypair {
    const kp = Keypair.generate();
    this.svm.airdrop(kp.publicKey, BigInt(sol * LAMPORTS_PER_SOL));
    return kp;
  }

  now(): bigint {
    return this.svm.getClock().unixTimestamp;
  }

  setTime(ts: bigint) {
    const c = this.svm.getClock();
    c.unixTimestamp = ts;
    c.slot = c.slot + 1n;
    this.svm.setClock(c);
  }

  send(ixs: TransactionInstruction[], signers: Keypair[]) {
    this.svm.expireBlockhash();
    const tx = new Transaction();
    tx.recentBlockhash = this.svm.latestBlockhash();
    tx.feePayer = signers[0].publicKey;
    tx.add(...ixs);
    tx.sign(...signers);
    return this.svm.sendTransaction(tx);
  }

  ok(ixs: TransactionInstruction[], signers: Keypair[]) {
    const r = this.send(ixs, signers);
    if (r instanceof FailedTransactionMetadata) {
      throw new Error(
        `tx failed: ${r.err().toString()}\n${r.meta().prettyLogs()}`
      );
    }
    return r;
  }

  /**
   * Asserts the transaction fails with `code` (number: custom/Anchor code; string: substring of the
   * error/logs) and that every watched account is byte-identical afterwards.
   */
  fail(
    ixs: TransactionInstruction[],
    signers: Keypair[],
    code: number | string,
    watch: PublicKey[] = []
  ) {
    const before = watch.map((k) => this.snapshot(k));
    const r = this.send(ixs, signers);
    expect(r, "transaction unexpectedly succeeded").to.be.instanceOf(
      FailedTransactionMetadata
    );
    const failed = r as FailedTransactionMetadata;
    const err = failed.err() as any;
    const inner = typeof err.err === "function" ? err.err() : undefined;
    if (typeof code === "number") {
      const got =
        inner && typeof inner.code === "number" ? inner.code : undefined;
      expect(
        got,
        `expected code ${code}, got ${err.toString()}\n${failed
          .meta()
          .prettyLogs()}`
      ).to.equal(code);
    } else {
      const text = `${err.toString()} ${inner?.toString?.() ?? ""}\n${failed
        .meta()
        .logs()
        .join("\n")}`;
      expect(text).to.contain(code);
    }
    watch.forEach((k, i) =>
      expect(this.snapshot(k), `state changed: ${k.toBase58()}`).to.equal(
        before[i]
      )
    );
  }

  snapshot(k: PublicKey): string {
    const a = this.svm.getAccount(k);
    return a
      ? `${a.lamports}:${a.owner.toBase58()}:${Buffer.from(a.data).toString(
          "hex"
        )}`
      : "none";
  }

  exists(k: PublicKey) {
    return this.svm.getAccount(k) !== null;
  }

  // ---- SPL Token ----

  createMint(
    authority: PublicKey,
    programId = TOKEN_PROGRAM_ID,
    freezeAuthority: PublicKey | null = null
  ): PublicKey {
    const mint = Keypair.generate();
    this.ok(
      [
        SystemProgram.createAccount({
          fromPubkey: this.payer.publicKey,
          newAccountPubkey: mint.publicKey,
          lamports: Number(
            this.svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE))
          ),
          space: MINT_SIZE,
          programId,
        }),
        createInitializeMint2Instruction(
          mint.publicKey,
          DECIMALS,
          authority,
          freezeAuthority,
          programId
        ),
      ],
      [this.payer, mint]
    );
    return mint.publicKey;
  }

  createTokenAccount(
    mint: PublicKey,
    owner: PublicKey,
    programId = TOKEN_PROGRAM_ID
  ): PublicKey {
    const acct = Keypair.generate();
    this.ok(
      [
        SystemProgram.createAccount({
          fromPubkey: this.payer.publicKey,
          newAccountPubkey: acct.publicKey,
          lamports: Number(
            this.svm.minimumBalanceForRentExemption(BigInt(ACCOUNT_SIZE))
          ),
          space: ACCOUNT_SIZE,
          programId,
        }),
        createInitializeAccount3Instruction(
          acct.publicKey,
          mint,
          owner,
          programId
        ),
      ],
      [this.payer, acct]
    );
    return acct.publicKey;
  }

  mintTo(
    mint: PublicKey,
    to: PublicKey,
    authority: Keypair,
    amount: bigint,
    programId = TOKEN_PROGRAM_ID
  ) {
    this.ok(
      [
        createMintToInstruction(
          mint,
          to,
          authority.publicKey,
          amount,
          [],
          programId
        ),
      ],
      [this.payer, authority]
    );
  }

  balance(tokenAccount: PublicKey): bigint {
    const a = this.svm.getAccount(tokenAccount);
    if (!a) throw new Error(`missing token account ${tokenAccount.toBase58()}`);
    return AccountLayout.decode(Buffer.from(a.data)).amount;
  }

  tokenOwner(tokenAccount: PublicKey): PublicKey {
    return AccountLayout.decode(
      Buffer.from(this.svm.getAccount(tokenAccount)!.data)
    ).owner;
  }

  // ---- Covenant account decoding ----

  decode<T = any>(name: "market" | "guarantee" | "position", k: PublicKey): T {
    const a = this.svm.getAccount(k);
    if (!a) throw new Error(`missing ${name} ${k.toBase58()}`);
    return this.coder.decode(name, Buffer.from(a.data));
  }

  // ---- Pyth PriceUpdateV2 accounts (test VM only) ----

  /**
   * Writes a PriceUpdateV2 account with the receiver program's exact byte layout. On a real cluster
   * only the Pyth receiver can create receiver-owned accounts, and only after Wormhole verification;
   * here we place them directly to test the program's acceptance rules. `owner` lets tests forge
   * look-alike accounts under other programs.
   */
  setPriceUpdate(o: PriceUpdateInput): PublicKey {
    const key = o.key ?? Keypair.generate().publicKey;
    const vl =
      o.verification === undefined || o.verification === "full"
        ? Buffer.from([1])
        : Buffer.from([0, o.verification.partial]);
    const i64 = (v: bigint) => {
      const b = Buffer.alloc(8);
      b.writeBigInt64LE(v);
      return b;
    };
    const u64 = (v: bigint) => {
      const b = Buffer.alloc(8);
      b.writeBigUInt64LE(v);
      return b;
    };
    const i32 = Buffer.alloc(4);
    i32.writeInt32LE(o.expo);
    const body = Buffer.concat([
      PRICE_UPDATE_V2_DISCRIMINATOR,
      Keypair.generate().publicKey.toBuffer(), // write_authority (any poster)
      vl,
      Buffer.from(o.feedId),
      i64(o.price),
      u64(o.conf),
      i32,
      i64(o.publishTime),
      i64(o.prevPublishTime),
      i64(o.price), // ema_price
      u64(o.conf), // ema_conf
      u64(1n), // posted_slot
    ]);
    const data = Buffer.alloc(PRICE_UPDATE_V2_LEN);
    body.copy(data);
    this.svm.setAccount(key, {
      lamports: Number(
        this.svm.minimumBalanceForRentExemption(BigInt(PRICE_UPDATE_V2_LEN))
      ),
      data,
      owner: o.owner ?? PYTH_RECEIVER_PROGRAM_ID,
      executable: false,
    });
    return key;
  }

  /** Loads an account captured from devnet (`solana account --output json`) verbatim. */
  loadFixture(file: string): { key: PublicKey; data: Buffer } {
    const j = JSON.parse(
      fs.readFileSync(path.join(__dirname, "fixtures", file), "utf8")
    );
    const key = new PublicKey(j.pubkey);
    const data = Buffer.from(j.account.data[0], "base64");
    this.svm.setAccount(key, {
      lamports: j.account.lamports,
      data,
      owner: new PublicKey(j.account.owner),
      executable: false,
    });
    return { key, data };
  }
}

export const PYTH_RECEIVER_PROGRAM_ID = new PublicKey(
  "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ"
);
export const PRICE_UPDATE_V2_LEN = 134;
export const PRICE_UPDATE_V2_DISCRIMINATOR = createHash("sha256")
  .update("account:PriceUpdateV2")
  .digest()
  .subarray(0, 8);

export interface PriceUpdateInput {
  feedId: number[] | Buffer;
  price: bigint;
  conf: bigint;
  expo: number;
  publishTime: bigint;
  prevPublishTime: bigint;
  verification?: "full" | { partial: number };
  owner?: PublicKey;
  key?: PublicKey;
}

export const bn = (v: bigint | number) => new BN(v.toString());

export interface MarketTerms {
  marketId: bigint;
  costPerSet: bigint;
  maxSets: bigint;
  benefitPerUnit: bigint;
  expectedReserve: bigint;
  participationCutoff: bigint;
  observationStart: bigint;
  observationEnd: bigint;
  settlementDeadline: bigint;
  thresholdPrice: bigint;
  thresholdExpo: number;
  maxConfidenceBps: number;
  oracleFeedId: number[];
}

/** Spec example: set = 1 token, 100 sets, 0.10 token per unit, reserve 20 tokens. */
export function defaultTerms(now: bigint, marketId = 1n): MarketTerms {
  return {
    marketId,
    costPerSet: TOKEN,
    maxSets: 100n,
    benefitPerUnit: TOKEN / 10n,
    expectedReserve: 20n * TOKEN,
    participationCutoff: now + 3_600n,
    observationStart: now + 3_600n,
    observationEnd: now + 7_200n,
    settlementDeadline: now + 10_800n,
    thresholdPrice: 200_00000000n,
    thresholdExpo: -8,
    maxConfidenceBps: 100,
    // SOL/USD Pyth feed id
    oracleFeedId: Array.from(
      Buffer.from(
        "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
        "hex"
      )
    ),
  };
}

export function toParams(t: MarketTerms) {
  return {
    marketId: bn(t.marketId),
    oracleFeedId: t.oracleFeedId,
    thresholdPrice: bn(t.thresholdPrice),
    thresholdExpo: t.thresholdExpo,
    maxConfidenceBps: t.maxConfidenceBps,
    participationCutoff: bn(t.participationCutoff),
    observationStart: bn(t.observationStart),
    observationEnd: bn(t.observationEnd),
    settlementDeadline: bn(t.settlementDeadline),
    costPerSet: bn(t.costPerSet),
    maxSets: bn(t.maxSets),
    benefitPerUnit: bn(t.benefitPerUnit),
    expectedReserve: bn(t.expectedReserve),
  };
}

/** Instruction builders using explicit (strict) account lists so tests can substitute any account. */
export class Ix {
  constructor(private env: Env) {}

  createMarket(a: {
    creator: PublicKey;
    mint: PublicKey;
    creatorToken: PublicKey;
    terms: MarketTerms;
    market?: PublicKey;
    tokenProgram?: PublicKey;
  }) {
    const addr = marketAddresses(
      a.creator,
      a.terms.marketId,
      this.env.program.programId
    );
    return this.env.program.methods
      .createMarket(toParams(a.terms) as any)
      .accountsStrict({
        creator: a.creator,
        collateralMint: a.mint,
        market: a.market ?? addr.market,
        guarantee: addr.guarantee,
        collateralVault: addr.collateralVault,
        guaranteeVault: addr.guaranteeVault,
        creatorTokenAccount: a.creatorToken,
        tokenProgram: a.tokenProgram ?? TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
  }

  acquire(a: {
    participant: PublicKey;
    market: PublicKey;
    mint: PublicKey;
    vault: PublicKey;
    from: PublicKey;
    quantity: bigint;
    position?: PublicKey;
  }) {
    return this.env.program.methods
      .acquireSets(bn(a.quantity))
      .accountsStrict({
        participant: a.participant,
        market: a.market,
        position:
          a.position ??
          positionPda(a.market, a.participant, this.env.program.programId),
        collateralMint: a.mint,
        collateralVault: a.vault,
        participantTokenAccount: a.from,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
  }

  expire(caller: PublicKey, market: PublicKey, guarantee: PublicKey) {
    return this.env.program.methods
      .expire()
      .accountsStrict({ caller, market, guarantee })
      .instruction();
  }

  redeem(a: {
    owner: PublicKey;
    market: PublicKey;
    mint: PublicKey;
    vault: PublicKey;
    to: PublicKey;
    position?: PublicKey;
  }) {
    return this.env.program.methods
      .redeem()
      .accountsStrict({
        owner: a.owner,
        market: a.market,
        position:
          a.position ??
          positionPda(a.market, a.owner, this.env.program.programId),
        collateralMint: a.mint,
        collateralVault: a.vault,
        ownerTokenAccount: a.to,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  claim(a: {
    owner: PublicKey;
    market: PublicKey;
    guarantee: PublicKey;
    mint: PublicKey;
    vault: PublicKey;
    to: PublicKey;
    position?: PublicKey;
  }) {
    return this.env.program.methods
      .claimBenefit()
      .accountsStrict({
        owner: a.owner,
        market: a.market,
        guarantee: a.guarantee,
        position:
          a.position ??
          positionPda(a.market, a.owner, this.env.program.programId),
        collateralMint: a.mint,
        guaranteeVault: a.vault,
        ownerTokenAccount: a.to,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  finalize(finalizer: PublicKey, market: PublicKey, priceUpdate: PublicKey) {
    return this.env.program.methods
      .finalize()
      .accountsStrict({ finalizer, market, priceUpdate })
      .instruction();
  }

  releaseReserve(a: {
    caller: PublicKey;
    market: PublicKey;
    guarantee: PublicKey;
    mint: PublicKey;
    vault: PublicKey;
    to: PublicKey;
  }) {
    return this.env.program.methods
      .releaseReserve()
      .accountsStrict({
        caller: a.caller,
        market: a.market,
        guarantee: a.guarantee,
        collateralMint: a.mint,
        guaranteeVault: a.vault,
        creatorTokenAccount: a.to,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  recoverExcess(a: {
    creator: PublicKey;
    market: PublicKey;
    guarantee: PublicKey;
    mint: PublicKey;
    vault: PublicKey;
    to: PublicKey;
  }) {
    return this.env.program.methods
      .recoverExcessReserve()
      .accountsStrict({
        creator: a.creator,
        market: a.market,
        guarantee: a.guarantee,
        collateralMint: a.mint,
        guaranteeVault: a.vault,
        creatorTokenAccount: a.to,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }
}

export { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID };
