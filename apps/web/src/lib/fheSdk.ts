import type { Address, Hex } from "viem";
import type { Session } from "./session";

/** The slice of `ZamaSDK` this client uses (so tests can inject a fake). */
export type SdkLike = {
  permits: { grantPermit(contractAddresses: Address[]): Promise<unknown> };
  decryption: {
    decryptValues(items: { encryptedValue: Hex; contractAddress: Address }[]): Promise<Record<string, unknown>>;
    decryptPublicValues(handles: Hex[]): Promise<{ clearValues: Record<string, unknown>; decryptionProof: Hex }>;
  };
};

export async function createFheSdk(session: Session): Promise<SdkLike> {
  const [{ ZamaSDK }, chains, { createConfig }, { web }, { createPublicClient, http }, { sepolia }, { env }] = await Promise.all([
    import("@zama-fhe/sdk"),
    import("@zama-fhe/sdk/chains"),
    import("@zama-fhe/sdk/viem"),
    import("@zama-fhe/sdk/web"),
    import("viem"),
    import("viem/chains"),
    import("@/lib/env"),
  ]);
  const chain = { ...chains.sepolia, network: env.rpcUrl } as const;
  const publicClient = createPublicClient({ chain: sepolia, transport: http(env.rpcUrl) });
  return new ZamaSDK(
    createConfig({ chains: [chain], publicClient, walletClient: session.ownerWalletClient, relayers: { [chain.id]: web() } }),
  ) as unknown as SdkLike;
}

