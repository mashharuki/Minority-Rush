import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { FhevmType } from "@fhevm/hardhat-plugin";

describe("FootballGame", function () {
  beforeEach(function () { if (!fhevm.isMock) this.skip(); });

  async function fixture(houseFunds = 20) {
    const [owner, house, player] = await ethers.getSigners();
    const chip = await (await ethers.getContractFactory("RushChip")).deploy();
    const game = await (await ethers.getContractFactory("FootballGame")).deploy(await chip.getAddress(), house.address);
    for (const [signer, amount] of [[house, houseFunds], [player, 20]] as const) {
      await chip.mint(signer.address, amount);
      await chip.connect(signer).setOperator(await game.getAddress(), 2n ** 40n);
    }
    const balance = async (signer: typeof house) => fhevm.userDecryptEuint(
      FhevmType.euint64, await chip.confidentialBalanceOf(signer.address), await chip.getAddress(), signer,
    );
    const check = async () => {
      const handle = (await game.plays(1)).check as `0x${string}`;
      const res = await fhevm.publicDecrypt([handle]);
      const value = res.clearValues[handle];
      return { flag: value === true || value === 1n, proof: res.decryptionProof };
    };
    await game.connect(player).kickoff(5);
    const funds = await check();
    await game.connect(owner).confirmFunds(1, funds.flag, funds.proof);
    return { player, house, owner, game, balance, check };
  }

  it("reserves both stakes, binds the lane, verifies the shot and settles only once", async function () {
    const { player, house, owner, game, balance } = await fixture();
    expect(await balance(player)).to.equal(15);
    expect(await balance(house)).to.equal(15);
    expect(await game.latestPlay(player.address)).to.equal(1);
    await expect(game.connect(player).kickoff(2)).to.be.revertedWithCustomError(game, "PlayInProgress");
    await expect(game.connect(owner).shoot(1, 0)).to.be.revertedWithCustomError(game, "WrongPlayer");
    await expect(game.connect(player).shoot(1, 3)).to.be.revertedWithCustomError(game, "InvalidChoice");
    await game.connect(player).shoot(1, 2);
    await expect(game.connect(player).shoot(1, 0)).to.be.revertedWithCustomError(game, "WrongPhase");
    await time.increase(301);
    await expect(game.expire(1)).to.be.revertedWithCustomError(game, "WrongPhase");
    const p = await game.plays(1);
    const dive = p.dive as `0x${string}`, check = p.check as `0x${string}`;
    const res = await fhevm.publicDecrypt([dive, check]);
    const lane = Number(res.clearValues[dive]);
    const onTarget = res.clearValues[check] === true || res.clearValues[check] === 1n;
    await expect(game.resolveShot(1, lane, !onTarget, res.decryptionProof)).to.be.reverted;
    await game.resolveShot(1, lane, onTarget, res.decryptionProof);
    const won = lane !== 2 && onTarget;
    const settled = await game.plays(1);
    expect(settled.keeperLane).to.equal(lane);
    expect(settled.outcome).to.equal(lane === 2 ? 1 : onTarget ? 0 : 2);
    expect(await balance(player)).to.equal(won ? 25 : 15);
    expect(await balance(house)).to.equal(won ? 15 : 25);
    await expect(game.resolveShot(1, lane, onTarget, res.decryptionProof)).to.be.revertedWithCustomError(game, "WrongPhase");
  });

  it("voids an unmatched stake without charging the player", async function () {
    const { player, house, balance, game } = await fixture(2);
    expect(await balance(player)).to.equal(20);
    expect(await balance(house)).to.equal(2);
    expect((await game.plays(1)).phase).to.equal(6);
    expect((await game.plays(1)).outcome).to.equal(4);
  });

  it("returns idle escrows after the action window", async function () {
    const { player, house, balance, game } = await fixture();
    await expect(game.expire(1)).to.be.revertedWithCustomError(game, "Deadline");
    await time.increase(301);
    await game.expire(1);
    expect(await balance(player)).to.equal(20);
    expect(await balance(house)).to.equal(20);
  });

  it("requires a verified cut before a centre shot", async function () {
    const { player, house, balance, game, check } = await fixture();
    await game.connect(player).cutInside(1);
    await expect(game.connect(player).shoot(1, 1)).to.be.revertedWithCustomError(game, "WrongPhase");
    const {flag, proof} = await check();
    await expect(game.resolveCut(1, !flag, proof)).to.be.reverted;
    await game.resolveCut(1, flag, proof);
    if (flag) {
      await game.connect(player).shoot(1, 1);
      expect((await check()).flag).to.equal(true);
    } else {
      expect((await game.plays(1)).outcome).to.equal(3);
      expect(await balance(player)).to.equal(15);
      expect(await balance(house)).to.equal(25);
    }
  });
});
