/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/covenant.json`.
 */
export type Covenant = {
  "address": "3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv",
  "metadata": {
    "name": "covenant",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Covenant: creator-funded settlement-deadline guarantees for prediction markets"
  },
  "instructions": [
    {
      "name": "acquireSets",
      "docs": [
        "Buys `quantity` complete sets (1 YES + 1 NO each) before the participation cutoff."
      ],
      "discriminator": [
        144,
        112,
        45,
        150,
        95,
        179,
        24,
        11
      ],
      "accounts": [
        {
          "name": "participant",
          "writable": true,
          "signer": true
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.creator",
                "account": "market"
              },
              {
                "kind": "account",
                "path": "market.marketId",
                "account": "market"
              }
            ]
          }
        },
        {
          "name": "position",
          "docs": [
            "Created on first acquisition; never closed, so it cannot be re-initialized."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "participant"
              }
            ]
          }
        },
        {
          "name": "collateralMint",
          "relations": [
            "market"
          ]
        },
        {
          "name": "collateralVault",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "participantTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "quantity",
          "type": "u64"
        }
      ]
    },
    {
      "name": "claimAmmBenefit",
      "docs": [
        "After expiry: pays the deadline benefit for the position's covered tokens (once)."
      ],
      "discriminator": [
        121,
        118,
        76,
        68,
        65,
        27,
        13,
        86
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "cover",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          },
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "collateralMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "reserveVault",
          "writable": true,
          "relations": [
            "cover"
          ]
        },
        {
          "name": "ownerTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "claimBenefit",
      "docs": [
        "Owner claims the deadline benefit from the guarantee vault after expiry (once)."
      ],
      "discriminator": [
        27,
        73,
        246,
        38,
        132,
        223,
        11,
        71
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.creator",
                "account": "market"
              },
              {
                "kind": "account",
                "path": "market.marketId",
                "account": "market"
              }
            ]
          },
          "relations": [
            "guarantee",
            "position"
          ]
        },
        {
          "name": "guarantee",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          },
          "relations": [
            "market"
          ]
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "collateralMint",
          "relations": [
            "market"
          ]
        },
        {
          "name": "guaranteeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101,
                  95,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "ownerTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "collectAmmFees",
      "docs": [
        "Permissionless: forwards the creator's pm-AMM swap fees to the creator."
      ],
      "discriminator": [
        47,
        25,
        253,
        86,
        11,
        21,
        83,
        159
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "cover",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "ammAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "feeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  102,
                  101,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "collateralMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "creatorTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "cover",
      "docs": [
        "Locks pm-AMM YES/NO tokens in escrow before the cutoff, making them eligible for the benefit."
      ],
      "discriminator": [
        243,
        19,
        76,
        120,
        238,
        126,
        107,
        141
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "cover",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "yesMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "noMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "escrowYes",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  101,
                  115,
                  99,
                  114,
                  111,
                  119,
                  95,
                  121,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "escrowNo",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  101,
                  115,
                  99,
                  114,
                  111,
                  119,
                  95,
                  110,
                  111
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "ownerYes",
          "writable": true
        },
        {
          "name": "ownerNo",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "yesAmount",
          "type": "u64"
        },
        {
          "name": "noAmount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "createAmmMarket",
      "docs": [
        "Creates a pm-AMM market (Covenant PDA as resolution authority) and funds its deadline reserve."
      ],
      "discriminator": [
        150,
        173,
        88,
        206,
        75,
        216,
        236,
        209
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "collateralMint"
        },
        {
          "name": "cover",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "pmMarket"
              }
            ]
          }
        },
        {
          "name": "ammAuthority",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pmMarket"
              }
            ]
          }
        },
        {
          "name": "reserveVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "feeVault",
          "docs": [
            "Receives the creator half of pm-AMM swap fees (pm-AMM pays fees to the market authority)."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  102,
                  101,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "creatorTokenAccount",
          "writable": true
        },
        {
          "name": "pmMarket",
          "writable": true
        },
        {
          "name": "yesMint",
          "writable": true
        },
        {
          "name": "noMint",
          "writable": true
        },
        {
          "name": "pmVault",
          "writable": true
        },
        {
          "name": "yesMetadata",
          "writable": true
        },
        {
          "name": "noMetadata",
          "writable": true
        },
        {
          "name": "tokenMetadataProgram",
          "address": "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
        },
        {
          "name": "pmAmmProgram",
          "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "rent",
          "address": "SysvarRent111111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "createAmmMarketParams"
            }
          }
        }
      ]
    },
    {
      "name": "createMarket",
      "docs": [
        "Creates a market with immutable terms and atomically funds the full guarantee reserve."
      ],
      "discriminator": [
        103,
        226,
        97,
        235,
        200,
        188,
        251,
        254
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "collateralMint",
          "docs": [
            "Standard SPL Token mint only (Account<Mint> enforces the legacy token program owner)."
          ]
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "arg",
                "path": "params.marketId"
              }
            ]
          }
        },
        {
          "name": "guarantee",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "collateralVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  108,
                  108,
                  97,
                  116,
                  101,
                  114,
                  97,
                  108,
                  95,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "guaranteeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101,
                  95,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "creatorTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "createMarketParams"
            }
          }
        }
      ]
    },
    {
      "name": "expire",
      "docs": [
        "Permissionless: at/after the deadline, marks the market Expired and the guarantee Triggered."
      ],
      "discriminator": [
        243,
        83,
        205,
        58,
        57,
        201,
        247,
        146
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.creator",
                "account": "market"
              },
              {
                "kind": "account",
                "path": "market.marketId",
                "account": "market"
              }
            ]
          },
          "relations": [
            "guarantee"
          ]
        },
        {
          "name": "guarantee",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          },
          "relations": [
            "market"
          ]
        }
      ],
      "args": []
    },
    {
      "name": "expireAmm",
      "docs": [
        "Permissionless: after the deadline without settlement, triggers the guarantee."
      ],
      "discriminator": [
        67,
        205,
        86,
        253,
        98,
        141,
        157,
        172
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "cover",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "finalize",
      "docs": [
        "Permissionless: settles from the first authenticated Pyth update in the observation window."
      ],
      "discriminator": [
        171,
        61,
        218,
        56,
        127,
        115,
        12,
        217
      ],
      "accounts": [
        {
          "name": "finalizer",
          "signer": true
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.creator",
                "account": "market"
              },
              {
                "kind": "account",
                "path": "market.marketId",
                "account": "market"
              }
            ]
          }
        },
        {
          "name": "priceUpdate"
        }
      ],
      "args": []
    },
    {
      "name": "finalizeAmm",
      "docs": [
        "Permissionless: settles from Pyth before the deadline and resolves the pm-AMM market."
      ],
      "discriminator": [
        157,
        72,
        176,
        43,
        35,
        246,
        139,
        231
      ],
      "accounts": [
        {
          "name": "finalizer",
          "signer": true
        },
        {
          "name": "cover",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "ammAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "pmMarket",
          "writable": true,
          "relations": [
            "cover"
          ]
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "pmAmmProgram",
          "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
        }
      ],
      "args": []
    },
    {
      "name": "recoverExcessReserve",
      "docs": [
        "Creator-only, after expiry: recovers reserve not needed for any outstanding claim."
      ],
      "discriminator": [
        41,
        136,
        37,
        56,
        26,
        45,
        5,
        137
      ],
      "accounts": [
        {
          "name": "creator",
          "signer": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.creator",
                "account": "market"
              },
              {
                "kind": "account",
                "path": "market.marketId",
                "account": "market"
              }
            ]
          },
          "relations": [
            "guarantee"
          ]
        },
        {
          "name": "guarantee",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          },
          "relations": [
            "market"
          ]
        },
        {
          "name": "collateralMint",
          "relations": [
            "market"
          ]
        },
        {
          "name": "guaranteeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101,
                  95,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "creatorTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "redeem",
      "docs": [
        "Owner redeems underlying collateral from a terminal market (once)."
      ],
      "discriminator": [
        184,
        12,
        86,
        149,
        70,
        196,
        97,
        225
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.creator",
                "account": "market"
              },
              {
                "kind": "account",
                "path": "market.marketId",
                "account": "market"
              }
            ]
          },
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "collateralMint",
          "relations": [
            "market"
          ]
        },
        {
          "name": "collateralVault",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "ownerTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "releaseAmmReserve",
      "docs": [
        "Permissionless: returns reserve no covered position can claim to the creator."
      ],
      "discriminator": [
        102,
        68,
        33,
        187,
        214,
        45,
        140,
        121
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "cover",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "collateralMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "reserveVault",
          "writable": true,
          "relations": [
            "cover"
          ]
        },
        {
          "name": "creatorTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "releaseReserve",
      "docs": [
        "Permissionless: after finalization, returns the accounted reserve to the creator."
      ],
      "discriminator": [
        170,
        102,
        52,
        144,
        33,
        176,
        41,
        60
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.creator",
                "account": "market"
              },
              {
                "kind": "account",
                "path": "market.marketId",
                "account": "market"
              }
            ]
          },
          "relations": [
            "guarantee"
          ]
        },
        {
          "name": "guarantee",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          },
          "relations": [
            "market"
          ]
        },
        {
          "name": "collateralMint",
          "relations": [
            "market"
          ]
        },
        {
          "name": "guaranteeVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  103,
                  117,
                  97,
                  114,
                  97,
                  110,
                  116,
                  101,
                  101,
                  95,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "creatorTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "resolveAmmLate",
      "docs": [
        "Permissionless: after expiry, resolves the pm-AMM market from the committed Pyth rule."
      ],
      "discriminator": [
        210,
        94,
        85,
        156,
        237,
        198,
        27,
        62
      ],
      "accounts": [
        {
          "name": "finalizer",
          "signer": true
        },
        {
          "name": "cover",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "ammAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "pmMarket",
          "writable": true,
          "relations": [
            "cover"
          ]
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "pmAmmProgram",
          "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
        }
      ],
      "args": []
    },
    {
      "name": "uncover",
      "docs": [
        "Unlocks covered tokens before the cutoff."
      ],
      "discriminator": [
        101,
        83,
        174,
        199,
        131,
        211,
        122,
        111
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "cover",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          }
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "yesMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "noMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "escrowYes",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  101,
                  115,
                  99,
                  114,
                  111,
                  119,
                  95,
                  121,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "escrowNo",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  101,
                  115,
                  99,
                  114,
                  111,
                  119,
                  95,
                  110,
                  111
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "ownerYes",
          "writable": true
        },
        {
          "name": "ownerNo",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "yesAmount",
          "type": "u64"
        },
        {
          "name": "noAmount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "withdrawCovered",
      "docs": [
        "After settlement or expiry: returns the position's escrowed tokens (once)."
      ],
      "discriminator": [
        111,
        229,
        121,
        48,
        67,
        110,
        244,
        227
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "cover",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "cover.pmMarket",
                "account": "ammCover"
              }
            ]
          },
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "yesMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "noMint",
          "relations": [
            "cover"
          ]
        },
        {
          "name": "escrowYes",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  101,
                  115,
                  99,
                  114,
                  111,
                  119,
                  95,
                  121,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "escrowNo",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  109,
                  109,
                  95,
                  101,
                  115,
                  99,
                  114,
                  111,
                  119,
                  95,
                  110,
                  111
                ]
              },
              {
                "kind": "account",
                "path": "cover"
              }
            ]
          }
        },
        {
          "name": "ownerYes",
          "writable": true
        },
        {
          "name": "ownerNo",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "ammCover",
      "discriminator": [
        237,
        218,
        136,
        19,
        148,
        212,
        188,
        128
      ]
    },
    {
      "name": "ammPosition",
      "discriminator": [
        34,
        97,
        105,
        74,
        17,
        226,
        212,
        0
      ]
    },
    {
      "name": "guarantee",
      "discriminator": [
        198,
        16,
        124,
        172,
        230,
        249,
        200,
        37
      ]
    },
    {
      "name": "market",
      "discriminator": [
        219,
        190,
        213,
        55,
        0,
        227,
        198,
        154
      ]
    },
    {
      "name": "position",
      "discriminator": [
        170,
        188,
        143,
        228,
        122,
        64,
        247,
        208
      ]
    }
  ],
  "events": [
    {
      "name": "ammBenefitClaimed",
      "discriminator": [
        118,
        97,
        109,
        84,
        19,
        5,
        198,
        47
      ]
    },
    {
      "name": "ammCoverChanged",
      "discriminator": [
        211,
        98,
        157,
        108,
        168,
        90,
        11,
        58
      ]
    },
    {
      "name": "ammCoverExpired",
      "discriminator": [
        239,
        79,
        213,
        224,
        5,
        241,
        51,
        6
      ]
    },
    {
      "name": "ammFeesCollected",
      "discriminator": [
        52,
        168,
        200,
        204,
        254,
        238,
        245,
        191
      ]
    },
    {
      "name": "ammMarketCreated",
      "discriminator": [
        103,
        66,
        200,
        159,
        10,
        124,
        52,
        111
      ]
    },
    {
      "name": "ammMarketResolved",
      "discriminator": [
        139,
        73,
        219,
        157,
        140,
        32,
        223,
        3
      ]
    },
    {
      "name": "ammReserveReleased",
      "discriminator": [
        83,
        241,
        22,
        15,
        82,
        47,
        122,
        133
      ]
    },
    {
      "name": "ammTokensWithdrawn",
      "discriminator": [
        122,
        224,
        137,
        123,
        212,
        7,
        118,
        124
      ]
    },
    {
      "name": "benefitClaimed",
      "discriminator": [
        195,
        3,
        84,
        2,
        122,
        138,
        129,
        95
      ]
    },
    {
      "name": "collateralRedeemed",
      "discriminator": [
        247,
        125,
        175,
        32,
        74,
        19,
        85,
        113
      ]
    },
    {
      "name": "excessReserveRecovered",
      "discriminator": [
        139,
        254,
        84,
        254,
        48,
        7,
        89,
        191
      ]
    },
    {
      "name": "marketCreated",
      "discriminator": [
        88,
        184,
        130,
        231,
        226,
        84,
        6,
        58
      ]
    },
    {
      "name": "marketExpired",
      "discriminator": [
        228,
        124,
        242,
        206,
        11,
        206,
        69,
        177
      ]
    },
    {
      "name": "marketFinalized",
      "discriminator": [
        83,
        62,
        66,
        204,
        37,
        76,
        234,
        179
      ]
    },
    {
      "name": "reserveReleased",
      "discriminator": [
        155,
        224,
        78,
        183,
        56,
        98,
        13,
        147
      ]
    },
    {
      "name": "setsAcquired",
      "discriminator": [
        231,
        19,
        51,
        149,
        247,
        121,
        46,
        201
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidCostPerSet",
      "msg": "Cost per complete set must be positive"
    },
    {
      "code": 6001,
      "name": "costPerSetNotEven",
      "msg": "Cost per complete set must be even so each outcome unit refunds exactly half"
    },
    {
      "code": 6002,
      "name": "invalidMaxSets",
      "msg": "Maximum set capacity must be positive"
    },
    {
      "code": 6003,
      "name": "invalidBenefitPerUnit",
      "msg": "Compensation per outcome unit must be positive"
    },
    {
      "code": 6004,
      "name": "invalidThresholdPrice",
      "msg": "Threshold price must be positive"
    },
    {
      "code": 6005,
      "name": "invalidThresholdExpo",
      "msg": "Threshold exponent out of supported range"
    },
    {
      "code": 6006,
      "name": "invalidConfidenceBound",
      "msg": "Confidence bound must be between 1 and 10000 basis points"
    },
    {
      "code": 6007,
      "name": "cutoffNotInFuture",
      "msg": "Participation cutoff must be in the future"
    },
    {
      "code": 6008,
      "name": "invalidTimeline",
      "msg": "Required ordering: cutoff <= observation start < observation end <= settlement deadline"
    },
    {
      "code": 6009,
      "name": "incorrectReserveAmount",
      "msg": "Stated reserve does not equal the required reserve 2 x max_sets x benefit_per_unit"
    },
    {
      "code": 6010,
      "name": "insufficientCreatorFunds",
      "msg": "Creator token balance is insufficient to fund the guarantee reserve"
    },
    {
      "code": 6011,
      "name": "reserveFundingMismatch",
      "msg": "Guarantee vault balance does not match the required reserve after funding"
    },
    {
      "code": 6012,
      "name": "arithmeticOverflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6013,
      "name": "insufficientParticipantFunds",
      "msg": "Participant token balance is insufficient"
    },
    {
      "code": 6014,
      "name": "zeroQuantity",
      "msg": "Quantity must be positive"
    },
    {
      "code": 6015,
      "name": "marketNotOpen",
      "msg": "Market is not open"
    },
    {
      "code": 6016,
      "name": "participationClosed",
      "msg": "Participation cutoff has passed"
    },
    {
      "code": 6017,
      "name": "capacityExceeded",
      "msg": "Acquisition would exceed maximum market capacity"
    },
    {
      "code": 6018,
      "name": "deadlineNotReached",
      "msg": "Settlement deadline has not been reached"
    },
    {
      "code": 6019,
      "name": "marketAlreadyFinalized",
      "msg": "Market is already finalized"
    },
    {
      "code": 6020,
      "name": "marketAlreadyExpired",
      "msg": "Market is already expired"
    },
    {
      "code": 6021,
      "name": "guaranteeNotActive",
      "msg": "Guarantee is not active"
    },
    {
      "code": 6022,
      "name": "marketNotTerminal",
      "msg": "Market is not in a terminal state"
    },
    {
      "code": 6023,
      "name": "alreadyRedeemed",
      "msg": "Position collateral already redeemed"
    },
    {
      "code": 6024,
      "name": "nothingToRedeem",
      "msg": "Position has nothing to redeem"
    },
    {
      "code": 6025,
      "name": "marketNotExpired",
      "msg": "Market is not expired"
    },
    {
      "code": 6026,
      "name": "guaranteeNotTriggered",
      "msg": "Guarantee is not triggered"
    },
    {
      "code": 6027,
      "name": "benefitAlreadyClaimed",
      "msg": "Compensation already claimed"
    },
    {
      "code": 6028,
      "name": "noEligibleUnits",
      "msg": "Position has no eligible units"
    },
    {
      "code": 6029,
      "name": "reserveExhausted",
      "msg": "Claim would exceed the funded reserve"
    },
    {
      "code": 6030,
      "name": "outcomeNotSet",
      "msg": "Finalized market has no recorded outcome"
    },
    {
      "code": 6031,
      "name": "mintHasFreezeAuthority",
      "msg": "Collateral mint has an active freeze authority"
    },
    {
      "code": 6032,
      "name": "settlementDeadlinePassed",
      "msg": "Settlement deadline has passed; market can only expire"
    },
    {
      "code": 6033,
      "name": "priceNotFullyVerified",
      "msg": "Price update is not fully verified"
    },
    {
      "code": 6034,
      "name": "oracleFeedMismatch",
      "msg": "Price update feed does not match the committed feed"
    },
    {
      "code": 6035,
      "name": "observationBeforeWindow",
      "msg": "Observation published before the observation window"
    },
    {
      "code": 6036,
      "name": "observationAfterWindow",
      "msg": "Observation published after the observation window"
    },
    {
      "code": 6037,
      "name": "observationNotFirstInWindow",
      "msg": "Observation is not the first update at or after observation start"
    },
    {
      "code": 6038,
      "name": "invalidOraclePrice",
      "msg": "Oracle price must be positive"
    },
    {
      "code": 6039,
      "name": "invalidOracleExponent",
      "msg": "Oracle exponent out of supported range"
    },
    {
      "code": 6040,
      "name": "oracleConfidenceTooWide",
      "msg": "Oracle confidence interval exceeds the committed bound"
    },
    {
      "code": 6041,
      "name": "marketNotFinalized",
      "msg": "Market is not finalized"
    },
    {
      "code": 6042,
      "name": "noExcessReserve",
      "msg": "No excess reserve available to recover"
    },
    {
      "code": 6043,
      "name": "reserveAccountingViolation",
      "msg": "Guarantee accounting invariant violated"
    },
    {
      "code": 6044,
      "name": "observationInFuture",
      "msg": "Oracle publish time is too far ahead of the cluster clock"
    },
    {
      "code": 6045,
      "name": "invalidAmmName",
      "msg": "pm-AMM market name must be 1 to 64 bytes"
    },
    {
      "code": 6046,
      "name": "invalidAmmInitialPrice",
      "msg": "pm-AMM initial price must be 0 or between 100 and 9900 basis points"
    },
    {
      "code": 6047,
      "name": "ammDurationTooShort",
      "msg": "Participation cutoff must leave the pm-AMM its minimum trading duration"
    },
    {
      "code": 6048,
      "name": "invalidAmmTimeline",
      "msg": "Observation must start at least the oracle clock skew after the cutoff"
    },
    {
      "code": 6049,
      "name": "invalidMaxCovered",
      "msg": "Coverage cap must be a positive whole number of outcome tokens"
    },
    {
      "code": 6050,
      "name": "ammAddressMismatch",
      "msg": "Account does not match the pm-AMM address derived for this market"
    },
    {
      "code": 6051,
      "name": "insufficientCovered",
      "msg": "Uncover amount exceeds the covered balance"
    },
    {
      "code": 6052,
      "name": "tokensAlreadyWithdrawn",
      "msg": "Covered tokens already withdrawn"
    },
    {
      "code": 6053,
      "name": "ammAlreadyResolved",
      "msg": "pm-AMM market is already resolved"
    },
    {
      "code": 6054,
      "name": "nothingToCollect",
      "msg": "No creator fees to collect"
    }
  ],
  "types": [
    {
      "name": "ammBenefitClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "coveredTokens",
            "type": "u64"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "totalClaimed",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ammCover",
      "docs": [
        "PDA: [\"amm_cover\", pm_market]. A Covenant deadline guarantee wrapped around a pm-AMM market.",
        "",
        "Covenant creates the pm-AMM market with the `amm_authority` PDA as its resolution authority, so the",
        "pm-AMM outcome can only be set by Covenant from an authenticated Pyth observation (`finalize_amm`,",
        "`resolve_amm_late`). Traders buy and sell YES/NO on the pm-AMM curve, and lock (cover) the tokens",
        "they hold before the participation cutoff to become eligible for the deadline benefit."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "pmMarket",
            "docs": [
              "pm-AMM market PDA [\"market\", amm_market_id] owned by the pm-AMM program."
            ],
            "type": "pubkey"
          },
          {
            "name": "ammMarketId",
            "type": "u64"
          },
          {
            "name": "collateralMint",
            "type": "pubkey"
          },
          {
            "name": "yesMint",
            "type": "pubkey"
          },
          {
            "name": "noMint",
            "type": "pubkey"
          },
          {
            "name": "decimals",
            "docs": [
              "Decimals shared by collateral and outcome tokens (pm-AMM mints YES/NO with the collateral's)."
            ],
            "type": "u8"
          },
          {
            "name": "oracleFeedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "thresholdPrice",
            "type": "i64"
          },
          {
            "name": "thresholdExpo",
            "type": "i32"
          },
          {
            "name": "maxConfidenceBps",
            "type": "u16"
          },
          {
            "name": "participationCutoff",
            "type": "i64"
          },
          {
            "name": "observationStart",
            "type": "i64"
          },
          {
            "name": "observationEnd",
            "type": "i64"
          },
          {
            "name": "settlementDeadline",
            "type": "i64"
          },
          {
            "name": "benefitPerToken",
            "docs": [
              "Benefit paid per whole covered outcome token (10^decimals base units), collateral base units."
            ],
            "type": "u64"
          },
          {
            "name": "maxCovered",
            "docs": [
              "Cap on covered outcome tokens (YES + NO, base units); a multiple of 10^decimals."
            ],
            "type": "u64"
          },
          {
            "name": "coveredTotal",
            "docs": [
              "Currently covered outcome tokens (YES + NO, base units). Frozen at the cutoff."
            ],
            "type": "u64"
          },
          {
            "name": "reserveVault",
            "type": "pubkey"
          },
          {
            "name": "requiredReserve",
            "type": "u64"
          },
          {
            "name": "fundedReserve",
            "type": "u64"
          },
          {
            "name": "totalClaimed",
            "type": "u64"
          },
          {
            "name": "releasedAmount",
            "type": "u64"
          },
          {
            "name": "guaranteeStatus",
            "type": {
              "defined": {
                "name": "guaranteeStatus"
              }
            }
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "marketStatus"
              }
            }
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "ammResolved",
            "docs": [
              "True once Covenant has resolved the pm-AMM market (on time or late)."
            ],
            "type": "bool"
          },
          {
            "name": "settlement",
            "type": {
              "defined": {
                "name": "settlementEvidence"
              }
            }
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "expiredAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "authorityBump",
            "type": "u8"
          },
          {
            "name": "reserveVaultBump",
            "type": "u8"
          },
          {
            "name": "feeVaultBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "ammCoverChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "covering",
            "docs": [
              "True when covering, false when uncovering."
            ],
            "type": "bool"
          },
          {
            "name": "yesAmount",
            "type": "u64"
          },
          {
            "name": "noAmount",
            "type": "u64"
          },
          {
            "name": "positionYesCovered",
            "type": "u64"
          },
          {
            "name": "positionNoCovered",
            "type": "u64"
          },
          {
            "name": "coveredTotal",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ammCoverExpired",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "caller",
            "type": "pubkey"
          },
          {
            "name": "expiredAt",
            "type": "i64"
          },
          {
            "name": "coveredTotal",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ammFeesCollected",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ammMarketCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "pmMarket",
            "type": "pubkey"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "ammMarketId",
            "type": "u64"
          },
          {
            "name": "collateralMint",
            "type": "pubkey"
          },
          {
            "name": "benefitPerToken",
            "type": "u64"
          },
          {
            "name": "maxCovered",
            "type": "u64"
          },
          {
            "name": "reserveFunded",
            "type": "u64"
          },
          {
            "name": "participationCutoff",
            "type": "i64"
          },
          {
            "name": "settlementDeadline",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "ammMarketResolved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "pmMarket",
            "type": "pubkey"
          },
          {
            "name": "finalizer",
            "type": "pubkey"
          },
          {
            "name": "outcomeYes",
            "type": "bool"
          },
          {
            "name": "onTime",
            "docs": [
              "False when resolved after the deadline (the guarantee had already triggered)."
            ],
            "type": "bool"
          },
          {
            "name": "priceUpdate",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "publishTime",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "ammPosition",
      "docs": [
        "PDA: [\"amm_position\", cover, owner]. Outcome tokens this owner locked in the cover escrows."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "yesCovered",
            "type": "u64"
          },
          {
            "name": "noCovered",
            "type": "u64"
          },
          {
            "name": "benefitClaimed",
            "type": "bool"
          },
          {
            "name": "benefitAmount",
            "type": "u64"
          },
          {
            "name": "tokensWithdrawn",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "ammReserveReleased",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "outstandingLiability",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "ammTokensWithdrawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "cover",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "yesAmount",
            "type": "u64"
          },
          {
            "name": "noAmount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "benefitClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "eligibleUnits",
            "type": "u64"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "guaranteeTotalClaimed",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "collateralRedeemed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "expiredPath",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "createAmmMarketParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "ammMarketId",
            "docs": [
              "pm-AMM market id (global in the pm-AMM program; pick a random u64)."
            ],
            "type": "u64"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "initialPriceBps",
            "docs": [
              "pm-AMM seed price for YES: 0 (50/50) or 100..=9900 bps."
            ],
            "type": "u16"
          },
          {
            "name": "oracleFeedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "thresholdPrice",
            "type": "i64"
          },
          {
            "name": "thresholdExpo",
            "type": "i32"
          },
          {
            "name": "maxConfidenceBps",
            "type": "u16"
          },
          {
            "name": "participationCutoff",
            "docs": [
              "Also the pm-AMM end_ts: trading and covering both stop here."
            ],
            "type": "i64"
          },
          {
            "name": "observationStart",
            "type": "i64"
          },
          {
            "name": "observationEnd",
            "type": "i64"
          },
          {
            "name": "settlementDeadline",
            "type": "i64"
          },
          {
            "name": "benefitPerToken",
            "type": "u64"
          },
          {
            "name": "maxCovered",
            "type": "u64"
          },
          {
            "name": "expectedReserve",
            "docs": [
              "Creator's acknowledgement of the reserve to be debited; must equal the computed reserve."
            ],
            "type": "u64"
          },
          {
            "name": "authorityFunding",
            "docs": [
              "Lamports moved to the authority PDA, which pays rent for the pm-AMM and Metaplex accounts."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "createMarketParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "marketId",
            "type": "u64"
          },
          {
            "name": "oracleFeedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "thresholdPrice",
            "type": "i64"
          },
          {
            "name": "thresholdExpo",
            "type": "i32"
          },
          {
            "name": "maxConfidenceBps",
            "type": "u16"
          },
          {
            "name": "participationCutoff",
            "type": "i64"
          },
          {
            "name": "observationStart",
            "type": "i64"
          },
          {
            "name": "observationEnd",
            "type": "i64"
          },
          {
            "name": "settlementDeadline",
            "type": "i64"
          },
          {
            "name": "costPerSet",
            "type": "u64"
          },
          {
            "name": "maxSets",
            "type": "u64"
          },
          {
            "name": "benefitPerUnit",
            "type": "u64"
          },
          {
            "name": "expectedReserve",
            "docs": [
              "Creator's explicit acknowledgement of the reserve to be debited; must equal 2 x N x B."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "excessReserveRecovered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "outstandingLiability",
            "type": "u64"
          },
          {
            "name": "totalReleased",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "guarantee",
      "docs": [
        "PDA: [\"guarantee\", market]. Authority of the guarantee vault."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "vault",
            "docs": [
              "PDA token account [\"guarantee_vault\", market], authority = this guarantee PDA."
            ],
            "type": "pubkey"
          },
          {
            "name": "benefitPerUnit",
            "docs": [
              "Compensation per eligible outcome unit (YES or NO), collateral base units."
            ],
            "type": "u64"
          },
          {
            "name": "requiredReserve",
            "docs": [
              "2 x max_sets x benefit_per_unit."
            ],
            "type": "u64"
          },
          {
            "name": "fundedReserve",
            "type": "u64"
          },
          {
            "name": "totalClaimed",
            "type": "u64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "guaranteeStatus"
              }
            }
          },
          {
            "name": "triggeredAt",
            "type": "i64"
          },
          {
            "name": "releasedAmount",
            "docs": [
              "Reserve release metadata (Task 2 `release_reserve`)."
            ],
            "type": "u64"
          },
          {
            "name": "releasedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vaultBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "guaranteeStatus",
      "docs": [
        "One-way: Active -> Released (timely finalization, Task 2) | Triggered (expiry)."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "active"
          },
          {
            "name": "released"
          },
          {
            "name": "triggered"
          }
        ]
      }
    },
    {
      "name": "market",
      "docs": [
        "PDA: [\"market\", creator, market_id.to_le_bytes()]. Constant size; all terms immutable after creation."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "marketId",
            "type": "u64"
          },
          {
            "name": "collateralMint",
            "type": "pubkey"
          },
          {
            "name": "collateralVault",
            "docs": [
              "PDA token account [\"collateral_vault\", market], authority = this market PDA."
            ],
            "type": "pubkey"
          },
          {
            "name": "guarantee",
            "docs": [
              "PDA [\"guarantee\", market]."
            ],
            "type": "pubkey"
          },
          {
            "name": "oracleFeedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "thresholdPrice",
            "type": "i64"
          },
          {
            "name": "thresholdExpo",
            "type": "i32"
          },
          {
            "name": "maxConfidenceBps",
            "type": "u16"
          },
          {
            "name": "participationCutoff",
            "type": "i64"
          },
          {
            "name": "observationStart",
            "type": "i64"
          },
          {
            "name": "observationEnd",
            "type": "i64"
          },
          {
            "name": "settlementDeadline",
            "type": "i64"
          },
          {
            "name": "costPerSet",
            "type": "u64"
          },
          {
            "name": "maxSets",
            "type": "u64"
          },
          {
            "name": "issuedSets",
            "type": "u64"
          },
          {
            "name": "collateralRedeemed",
            "docs": [
              "Total collateral paid out of the collateral vault by `redeem`."
            ],
            "type": "u64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "marketStatus"
              }
            }
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "settlement",
            "type": {
              "defined": {
                "name": "settlementEvidence"
              }
            }
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "expiredAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "collateralVaultBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "marketCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "marketId",
            "type": "u64"
          },
          {
            "name": "collateralMint",
            "type": "pubkey"
          },
          {
            "name": "costPerSet",
            "type": "u64"
          },
          {
            "name": "maxSets",
            "type": "u64"
          },
          {
            "name": "benefitPerUnit",
            "type": "u64"
          },
          {
            "name": "reserveFunded",
            "type": "u64"
          },
          {
            "name": "participationCutoff",
            "type": "i64"
          },
          {
            "name": "settlementDeadline",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "marketExpired",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "caller",
            "type": "pubkey"
          },
          {
            "name": "expiredAt",
            "type": "i64"
          },
          {
            "name": "issuedSets",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "marketFinalized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "finalizer",
            "type": "pubkey"
          },
          {
            "name": "outcomeYes",
            "type": "bool"
          },
          {
            "name": "priceUpdate",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "expo",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "type": "i64"
          },
          {
            "name": "prevPublishTime",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "marketStatus",
      "docs": [
        "Stored lifecycle. `LOCKED` is derived (Open && now >= participation_cutoff), never stored.",
        "Transitions are one-way: Open -> Finalized | Expired."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "open"
          },
          {
            "name": "finalized"
          },
          {
            "name": "expired"
          }
        ]
      }
    },
    {
      "name": "outcome",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "undecided"
          },
          {
            "name": "yes"
          },
          {
            "name": "no"
          }
        ]
      }
    },
    {
      "name": "position",
      "docs": [
        "PDA: [\"position\", market, owner]. One per participant per market; owner-bound, non-transferable."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "yesUnits",
            "type": "u64"
          },
          {
            "name": "noUnits",
            "type": "u64"
          },
          {
            "name": "collateralDeposited",
            "type": "u64"
          },
          {
            "name": "collateralRedeemed",
            "type": "bool"
          },
          {
            "name": "redeemedAmount",
            "type": "u64"
          },
          {
            "name": "compensationClaimed",
            "type": "bool"
          },
          {
            "name": "compensationAmount",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "priceFeedMessage",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feedId",
            "docs": [
              "`FeedId` but avoid the type alias because of compatibility issues with Anchor's `idl-build` feature."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "docs": [
              "The timestamp of this price update in seconds"
            ],
            "type": "i64"
          },
          {
            "name": "prevPublishTime",
            "docs": [
              "The timestamp of the previous price update. This field is intended to allow users to",
              "identify the single unique price update for any moment in time:",
              "for any time t, the unique update is the one such that prev_publish_time < t <= publish_time.",
              "",
              "Note that there may not be such an update while we are migrating to the new message-sending logic,",
              "as some price updates on pythnet may not be sent to other chains (because the message-sending",
              "logic may not have triggered). We can solve this problem by making the message-sending mandatory",
              "(which we can do once publishers have migrated over).",
              "",
              "Additionally, this field may be equal to publish_time if the message is sent on a slot where",
              "where the aggregation was unsuccesful. This problem will go away once all publishers have",
              "migrated over to a recent version of pyth-agent."
            ],
            "type": "i64"
          },
          {
            "name": "emaPrice",
            "type": "i64"
          },
          {
            "name": "emaConf",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "priceUpdateV2",
      "docs": [
        "A price update account. This account is used by the Pyth Receiver program to store a verified price update from a Pyth price feed.",
        "It contains:",
        "- `write_authority`: The write authority for this account. This authority can close this account to reclaim rent or update the account to contain a different price update.",
        "- `verification_level`: The [`VerificationLevel`] of this price update. This represents how many Wormhole guardian signatures have been verified for this price update.",
        "- `price_message`: The actual price update.",
        "- `posted_slot`: The slot at which this price update was posted."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "writeAuthority",
            "type": "pubkey"
          },
          {
            "name": "verificationLevel",
            "type": {
              "defined": {
                "name": "verificationLevel"
              }
            }
          },
          {
            "name": "priceMessage",
            "type": {
              "defined": {
                "name": "priceFeedMessage"
              }
            }
          },
          {
            "name": "postedSlot",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "reserveReleased",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "setsAcquired",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "quantity",
            "type": "u64"
          },
          {
            "name": "collateralPaid",
            "type": "u64"
          },
          {
            "name": "positionYesUnits",
            "type": "u64"
          },
          {
            "name": "positionNoUnits",
            "type": "u64"
          },
          {
            "name": "marketIssuedSets",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "settlementEvidence",
      "docs": [
        "Authenticated oracle observation that finalized the market.",
        "Written only by the Task 2 `finalize` instruction; zeroed until then."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "priceUpdate",
            "docs": [
              "Pyth `PriceUpdateV2` account that supplied the observation."
            ],
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "expo",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "type": "i64"
          },
          {
            "name": "prevPublishTime",
            "docs": [
              "Authenticated predecessor timestamp; prev_publish_time < observation_start <= publish_time."
            ],
            "type": "i64"
          },
          {
            "name": "finalizer",
            "docs": [
              "Permissionless caller that submitted the evidence."
            ],
            "type": "pubkey"
          },
          {
            "name": "finalizedAt",
            "type": "i64"
          },
          {
            "name": "finalizedSlot",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "verificationLevel",
      "docs": [
        "Pyth price updates are bridged to all blockchains via Wormhole.",
        "Using the price updates on another chain requires verifying the signatures of the Wormhole guardians.",
        "The usual process is to check the signatures for two thirds of the total number of guardians, but this can be cumbersome on Solana because of the transaction size limits,",
        "so we also allow for partial verification.",
        "",
        "This enum represents how much a price update has been verified:",
        "- If `Full`, we have verified the signatures for two thirds of the current guardians.",
        "- If `Partial`, only `num_signatures` guardian signatures have been checked.",
        "",
        "# Warning",
        "Using partially verified price updates is dangerous, as it lowers the threshold of guardians that need to collude to produce a malicious price update."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "partial",
            "fields": [
              {
                "name": "numSignatures",
                "type": "u8"
              }
            ]
          },
          {
            "name": "full"
          }
        ]
      }
    }
  ]
};
