// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @notice Single-player football with RUSH escrow. The house supplies a matching stake per kick-off.
contract FootballGame is ZamaEthereumConfig {
    enum Phase { None, Funding, Wing, Cutting, Centre, Shooting, Ended }
    enum Outcome { Goal, Saved, Wide, Tackled, Refunded }

    struct Play {
        address player;
        uint64 stake;
        uint64 deadline;
        Phase phase;
        uint8 lane;
        euint64 playerPaid;
        euint64 housePaid;
        ebool check;
        euint8 dive;
        Outcome outcome; // Final only when phase == Ended.
        uint8 keeperLane; // Meaningful for Goal, Saved and Wide.
    }

    IERC7984 public immutable chip;
    address public immutable house;
    uint256 public playCount;
    mapping(uint256 => Play) public plays;
    mapping(address => uint256) public latestPlay;
    uint64 public constant ACTION_WINDOW = 5 minutes;

    event Kickoff(uint256 indexed id, address indexed player, uint64 stake);
    event Advanced(uint256 indexed id, Phase phase);
    event Finished(uint256 indexed id, Outcome outcome);
    error WrongPhase();
    error InvalidChoice();
    error WrongPlayer();
    error Deadline();
    error PlayInProgress();

    constructor(IERC7984 token, address bankroll) {
        if (address(token) == address(0) || bankroll == address(0)) revert InvalidChoice();
        chip = token;
        house = bankroll;
    }

    function kickoff(uint64 stake) external returns (uint256 id) {
        if ((stake != 1 && stake != 2 && stake != 5) || msg.sender == house) revert InvalidChoice();
        uint256 previous = latestPlay[msg.sender];
        if (previous != 0 && plays[previous].phase != Phase.Ended) revert PlayInProgress();
        id = ++playCount;
        latestPlay[msg.sender] = id;
        Play storage p = plays[id];
        p.player = msg.sender;
        p.stake = stake;
        p.phase = Phase.Funding;
        p.deadline = uint64(block.timestamp) + ACTION_WINDOW;
        p.playerPaid = _pull(msg.sender, FHE.asEuint64(stake));
        // ERC-7984 may transfer zero. Only match what actually arrived.
        p.housePaid = _pull(house, p.playerPaid);
        p.check = FHE.and(FHE.eq(p.playerPaid, stake), FHE.eq(p.housePaid, stake));
        FHE.makePubliclyDecryptable(p.check);
        emit Kickoff(id, msg.sender, stake);
    }

    function confirmFunds(uint256 id, bool funded, bytes calldata proof) external {
        Play storage p = plays[id];
        if (p.phase != Phase.Funding) revert WrongPhase();
        if (block.timestamp > p.deadline) revert Deadline();
        _verify(p.check, funded, proof);
        if (funded) _advance(id, p, Phase.Wing);
        else _refund(id, p);
    }

    function cutInside(uint256 id) external {
        Play storage p = plays[id];
        if (p.phase != Phase.Wing) revert WrongPhase();
        _actor(p);
        p.check = FHE.ne(FHE.rem(FHE.randEuint64(), 3), 0);
        FHE.makePubliclyDecryptable(p.check);
        _advance(id, p, Phase.Cutting);
    }

    function resolveCut(uint256 id, bool passed, bytes calldata proof) external {
        Play storage p = plays[id];
        if (p.phase != Phase.Cutting) revert WrongPhase();
        _verify(p.check, passed, proof);
        if (passed) _advance(id, p, Phase.Centre);
        else _finish(id, p, Outcome.Tackled);
    }

    function shoot(uint256 id, uint8 lane) external {
        Play storage p = plays[id];
        if (p.phase != Phase.Wing && p.phase != Phase.Centre) revert WrongPhase();
        _actor(p);
        if (lane > 2) revert InvalidChoice();
        p.lane = lane;
        p.dive = FHE.asEuint8(FHE.rem(FHE.randEuint64(), 3));
        p.check = p.phase == Phase.Centre ? FHE.asEbool(true) : FHE.randEbool();
        FHE.makePubliclyDecryptable(p.dive);
        FHE.makePubliclyDecryptable(p.check);
        _advance(id, p, Phase.Shooting);
    }

    function resolveShot(uint256 id, uint8 dive, bool onTarget, bytes calldata proof) external {
        Play storage p = plays[id];
        if (p.phase != Phase.Shooting) revert WrongPhase();
        bytes32[] memory handles = new bytes32[](2);
        handles[0] = FHE.toBytes32(p.dive);
        handles[1] = FHE.toBytes32(p.check);
        FHE.checkSignatures(handles, abi.encode(dive, onTarget), proof);
        p.keeperLane = dive;
        Outcome outcome = dive == p.lane ? Outcome.Saved : onTarget ? Outcome.Goal : Outcome.Wide;
        _finish(id, p, outcome);
    }

    /// Pending random outcomes always settle by proof, even after a long relayer delay.
    function expire(uint256 id) external {
        Play storage p = plays[id];
        if (block.timestamp <= p.deadline) revert Deadline();
        if (p.phase == Phase.Funding || p.phase == Phase.Wing || p.phase == Phase.Centre) _refund(id, p);
        else revert WrongPhase();
    }

    function _actor(Play storage p) private view {
        if (msg.sender != p.player) revert WrongPlayer();
        if (block.timestamp > p.deadline) revert Deadline();
    }

    function _advance(uint256 id, Play storage p, Phase phase) private {
        p.phase = phase;
        if (phase == Phase.Wing || phase == Phase.Centre) p.deadline = uint64(block.timestamp) + ACTION_WINDOW;
        emit Advanced(id, phase);
    }

    function _verify(ebool value, bool answer, bytes calldata proof) private {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(value);
        FHE.checkSignatures(handles, abi.encode(answer), proof);
    }

    function _pull(address from, euint64 amount) private returns (euint64 paid) {
        FHE.allowTransient(amount, address(chip));
        paid = chip.confidentialTransferFrom(from, address(this), amount);
        FHE.allowThis(paid);
    }

    function _pay(address to, euint64 amount) private {
        FHE.allowTransient(amount, address(chip));
        chip.confidentialTransfer(to, amount);
    }

    function _refund(uint256 id, Play storage p) private {
        p.phase = Phase.Ended;
        p.outcome = Outcome.Refunded;
        _pay(p.player, p.playerPaid);
        _pay(house, p.housePaid);
        emit Finished(id, Outcome.Refunded);
    }

    function _finish(uint256 id, Play storage p, Outcome outcome) private {
        p.phase = Phase.Ended;
        p.outcome = outcome;
        _pay(outcome == Outcome.Goal ? p.player : house, FHE.asEuint64(p.stake * 2));
        emit Finished(id, outcome);
    }
}
