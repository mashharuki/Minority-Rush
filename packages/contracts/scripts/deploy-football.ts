import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ethers } from "hardhat";

async function main() {
  const { chainId } = await ethers.provider.getNetwork();
  if (chainId !== 11155111n) throw new Error("Use Sepolia");
  const [deployer, bankroll] = await ethers.getSigners();
  if (!deployer || !bankroll || deployer.address === bankroll.address) {
    throw new Error("Configure distinct PRIVATE_KEY and PRIVATE_KEY_2 for deployer and bankroll.");
  }
  const dir = join(__dirname, "../../../apps/web/src/contracts");
  const existing = JSON.parse(readFileSync(join(dir, "deployment.sepolia.json"), "utf8"));
  const file = join(dir, "football.sepolia.json");
  const football = JSON.parse(readFileSync(file, "utf8"));
  const token = football.rushChip || process.env.FOOTBALL_CHIP_ADDRESS || existing.rushChip;
  if (!ethers.isAddress(token) || await ethers.provider.getCode(token) === "0x") throw new Error("RUSH is missing on Sepolia.");
  const chip = await ethers.getContractAt("RushChip", token);
  const chips = BigInt(process.env.FOOTBALL_BANKROLL_CHIPS ?? "100");
  if (chips < 5n || chips > 10000n) throw new Error("Set FOOTBALL_BANKROLL_CHIPS between 5 and 10000.");
  const owner = await chip.owner();
  const balanceHandle = await chip.confidentialBalanceOf(bankroll.address);
  const needsMint = balanceHandle === ethers.ZeroHash;
  if (needsMint && owner !== deployer.address) throw new Error("Fund PRIVATE_KEY_2 with RUSH or use the RUSH owner as deployer.");
  for (const signer of [deployer, bankroll]) {
    if (await ethers.provider.getBalance(signer.address) === 0n) throw new Error(`No Sepolia ETH for ${signer.address}`);
  }
  console.log(`Sepolia RUSH ${token}, bankroll ${bankroll.address}`);
  if (process.env.FOOTBALL_PREFLIGHT === "1") return;
  let address = football.football as string;
  if (!address) {
    const game = await (await ethers.getContractFactory("FootballGame", deployer)).deploy(token, bankroll.address);
    await game.waitForDeployment();
    address = await game.getAddress();
    writeFileSync(file, JSON.stringify({ chainId: Number(chainId), football: address, rushChip: token }, null, 2) + "\n");
  }
  const game = await ethers.getContractAt("FootballGame", address);
  if (await game.chip() !== ethers.getAddress(token) || await game.house() !== bankroll.address) {
    throw new Error("Existing football deployment uses a different chip or bankroll.");
  }
  if (needsMint) await (await chip.connect(deployer).mint(bankroll.address, chips)).wait();
  if (!(await chip.isOperator(bankroll.address, address))) {
    const block = await ethers.provider.getBlock("latest");
    await (await chip.connect(bankroll).setOperator(address, block!.timestamp + 30 * 86400)).wait();
  }
  console.log(`FootballGame ${address}`);
}

main().catch(error => {
  console.error(error.shortMessage ?? error.reason ?? error.message);
  process.exitCode = 1;
});
