import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import deployment from "../../../apps/web/src/contracts/football.sepolia.json";

async function main() {
  const [, , player] = await ethers.getSigners();
  if (!player || !deployment.football) throw new Error("Set PRIVATE_KEY_3 and deploy FootballGame first.");
  await fhevm.initializeCLIApi();
  const chip = await ethers.getContractAt("RushChip", deployment.rushChip, player);
  const game = await ethers.getContractAt("FootballGame", deployment.football, player);
  if (await game.latestPlay(player.address)) throw new Error("Use a player with no prior FootballGame smoke test.");
  if (!(await chip.lastFaucetAt(player.address))) await (await chip.faucet()).wait();
  const block = await ethers.provider.getBlock("latest");
  if (!(await chip.isOperator(player.address, deployment.football))) {
    await (await chip.setOperator(deployment.football, block!.timestamp + 3600)).wait();
  }
  const balance = async () => fhevm.userDecryptEuint(
    FhevmType.euint64, await chip.confidentialBalanceOf(player.address), deployment.rushChip, player,
  );
  const before = await balance();
  if (before < 1n) throw new Error("Smoke player needs at least one RUSH.");
  const tx = await game.kickoff(1);
  await tx.wait();
  const id = await game.latestPlay(player.address);
  console.log(`Kickoff #${id}: ${tx.hash}`);
  const { check } = await game.plays(id);
  const funds = await fhevm.publicDecrypt([check]);
  const [funded] = ethers.AbiCoder.defaultAbiCoder().decode(["bool"], funds.abiEncodedClearValues);
  await (await game.confirmFunds(id, funded, funds.decryptionProof)).wait();
  if (!funded) throw new Error("Both stakes were not funded.");
  const shot = await game.shoot(id, 0);
  await shot.wait();
  const p = await game.plays(id);
  const result = await fhevm.publicDecrypt([p.dive, p.check]);
  const [dive, onTarget] = ethers.AbiCoder.defaultAbiCoder().decode(["uint8","bool"], result.abiEncodedClearValues);
  const settlement = await game.resolveShot(id, dive, onTarget, result.decryptionProof);
  await settlement.wait();
  const after = await balance();
  const expected = dive === 0n ? 1n : onTarget ? 0n : 2n;
  const settled = await game.plays(id);
  if (settled.outcome !== expected || after - before !== (expected === 0n ? 1n : -1n)) {
    throw new Error("Unexpected outcome or payout");
  }
  console.log(`Shot ${shot.hash}, settlement ${settlement.hash}, outcome ${settled.outcome}, RUSH delta ${after-before}`);
}

main().catch((error) => {
  console.error(error.shortMessage ?? error.message);
  process.exitCode = 1;
});
