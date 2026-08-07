<?php
declare(strict_types=1);

namespace AstralRift;

final class GameRules
{
    private const HAND_SIZE = 7;
    private const MAX_BOARD = 5;
    private const MAX_CHARGE = 8;
    private const STARTING_HP = 30;

    public function __construct(private readonly GameData $gameData)
    {
    }

    public function createMatchState(array $players): array
    {
        $first = $players[0];
        $second = $players[1];
        $firstName = (string) ($first['playerName'] ?? 'Vector Pilot');
        $secondName = (string) ($second['playerName'] ?? 'Matched Pilot');
        $firstClass = (string) ($first['classId'] ?? 'starforged');
        $secondClass = (string) ($second['classId'] ?? 'broodmind');
        return [
            'id' => (string) ($players['matchId'] ?? $this->token('match')),
            'turn' => 'player',
            'round' => 1,
            'player' => $this->createCombatant('player', $firstName, $firstClass),
            'enemy' => $this->createCombatant('enemy', $secondName, $secondClass),
            'selectedAttackerId' => null,
            'winner' => null,
            'secondTurnBonusApplied' => false,
            'log' => [
                "{$firstName} enters as {$this->className($firstClass)}.",
                "{$secondName} answers as {$this->className($secondClass)}.",
                'Rule shift: each turn refills open hand slots to seven; unused cards remain in hand.',
            ],
        ];
    }

    public function applyAction(array $state, string $side, array $action): array
    {
        if (($state['winner'] ?? null) !== null) {
            throw new AppException(409, 'This match is already complete.');
        }
        if (($state['turn'] ?? null) !== $side) {
            throw new AppException(409, 'It is not your turn.');
        }
        $type = is_string($action['type'] ?? null) ? $action['type'] : '';
        if ($type === 'selectAttacker') {
            return $this->selectAttacker($state, $side, (string) ($action['unitId'] ?? ''));
        }
        if ($type === 'playCard') {
            return $this->playCard($state, $side, (string) ($action['instanceId'] ?? ''), $action['replaceUnitId'] ?? null);
        }
        if ($type === 'attackUnit') {
            return $this->attackUnit($state, $side, (string) ($action['targetId'] ?? ''));
        }
        if ($type === 'attackCore') {
            return $this->attackCore($state, $side);
        }
        if ($type === 'endTurn') {
            return $this->endTurn($state, $side);
        }
        throw new AppException(400, 'Unknown match action.');
    }

    public function currentPlayerId(array $players, array $state): ?string
    {
        $side = (string) ($state['turn'] ?? '');
        foreach ($players as $player) {
            if (($player['side'] ?? null) === $side) {
                return (string) ($player['playerId'] ?? '');
            }
        }
        return null;
    }

    private function createCombatant(string $side, string $name, string $classId): array
    {
        $deck = GameData::DEFAULT_DECKS[$classId] ?? GameData::DEFAULT_DECKS['starforged'];
        return [
            'side' => $side,
            'name' => $name,
            'classId' => $classId,
            'hp' => self::STARTING_HP,
            'shield' => 0,
            'charge' => 2,
            'maxCharge' => 2,
            'deckCardIds' => $deck,
            'hand' => $this->drawClassHand($classId, $deck, self::HAND_SIZE),
            'board' => [],
            'deckRefills' => 1,
            'modifierIds' => [],
            'status' => ['vulnerableAmount' => 0, 'vulnerableTurns' => 0],
        ];
    }

    private function drawClassHand(string $classId, array $deck, int $count): array
    {
        $valid = array_values(array_filter($deck, fn(string $cardId): bool => $this->gameData->cardClass($cardId) === $classId));
        $pool = count($valid) > 0 ? $valid : (GameData::DEFAULT_DECKS[$classId] ?? GameData::DEFAULT_DECKS['starforged']);
        $hand = [];
        for ($i = 0; $i < max(0, $count); $i += 1) {
            $cardId = $pool[random_int(0, count($pool) - 1)];
            $hand[] = ['instanceId' => $this->token($cardId), 'cardId' => $cardId];
        }
        return $hand;
    }

    private function playCard(array $state, string $side, string $instanceId, mixed $replaceUnitId = null): array
    {
        $current =& $this->actor($state, $side);
        $handIndex = $this->findIndex($current['hand'], 'instanceId', $instanceId);
        if ($handIndex < 0) {
            throw new AppException(400, 'That card is not in hand.');
        }
        $handCard = $current['hand'][$handIndex];
        $card = $this->card((string) $handCard['cardId']);
        if ((int) $card['cost'] > (int) $current['charge']) {
            throw new AppException(409, 'Not enough charge.');
        }
        $replaceIndex = -1;
        if (($card['kind'] ?? '') === 'unit' && is_string($replaceUnitId) && $replaceUnitId !== '') {
            $replaceIndex = $this->findIndex($current['board'], 'uid', $replaceUnitId);
        }
        if (($card['kind'] ?? '') === 'unit' && count($current['board']) >= self::MAX_BOARD && $replaceIndex < 0) {
            throw new AppException(409, 'Choose a unit to replace before deploying.');
        }
        array_splice($current['hand'], $handIndex, 1);
        $current['charge'] = max(0, (int) $current['charge'] - (int) $card['cost']);
        $state['selectedAttackerId'] = null;
        $newestUnit = null;
        if (($card['kind'] ?? '') === 'unit') {
            if ($replaceIndex >= 0) {
                $burned = $current['board'][$replaceIndex];
                array_splice($current['board'], $replaceIndex, 1);
                $this->addLog($state, "{$current['name']} burns {$burned['name']} to open a lane slot.");
            }
            $newestUnit = $this->makeUnit($card);
            $current['board'][] = $newestUnit;
            $newIndex = count($current['board']) - 1;
            $this->addLog($state, "{$current['name']} deploys {$card['name']}.");
            $this->applyEffects($state, $side, $card, $newIndex);
        } else {
            $this->addLog($state, "{$current['name']} triggers {$card['name']}.");
            $this->applyEffects($state, $side, $card, null);
        }
        return $state;
    }

    private function selectAttacker(array $state, string $side, string $unitId): array
    {
        $current =& $this->actor($state, $side);
        $index = $this->findIndex($current['board'], 'uid', $unitId);
        if ($index < 0) {
            throw new AppException(400, 'Choose one of your units.');
        }
        $unit = $current['board'][$index];
        if (empty($unit['canAttack']) || (int) ($unit['stunTurns'] ?? 0) > 0 || $this->unitPower($unit) <= 0) {
            throw new AppException(409, 'That unit cannot attack.');
        }
        $state['selectedAttackerId'] = ($state['selectedAttackerId'] ?? null) === $unitId ? null : $unitId;
        return $state;
    }

    private function attackCore(array $state, string $side): array
    {
        $current =& $this->actor($state, $side);
        $opponent =& $this->foe($state, $side);
        $attackerIndex = $this->findIndex($current['board'], 'uid', (string) ($state['selectedAttackerId'] ?? ''));
        if ($attackerIndex < 0 || !$this->coreIsAttackable($opponent)) {
            throw new AppException(409, 'The core is guarded.');
        }
        $current['board'][$attackerIndex]['canAttack'] = false;
        $this->damageCore($state, $opponent, $this->unitPower($current['board'][$attackerIndex]), (string) $current['board'][$attackerIndex]['name']);
        $state['selectedAttackerId'] = null;
        return $state;
    }

    private function attackUnit(array $state, string $side, string $targetId): array
    {
        $current =& $this->actor($state, $side);
        $opponent =& $this->foe($state, $side);
        $attackerIndex = $this->findIndex($current['board'], 'uid', (string) ($state['selectedAttackerId'] ?? ''));
        $defenderIndex = $this->findIndex($opponent['board'], 'uid', $targetId);
        if ($attackerIndex < 0 || $defenderIndex < 0) {
            throw new AppException(409, 'Choose an attacker and target.');
        }
        $current['board'][$attackerIndex]['canAttack'] = false;
        $attackDamage = $this->unitPower($current['board'][$attackerIndex]);
        $counterDamage = $this->unitPower($opponent['board'][$defenderIndex]);
        $defenderName = (string) $opponent['board'][$defenderIndex]['name'];
        $attackerName = (string) $current['board'][$attackerIndex]['name'];
        $this->damageUnit($state, $opponent, $defenderIndex, $attackDamage, $attackerName);
        $survivedIndex = $this->findIndex($opponent['board'], 'uid', $targetId);
        if ($survivedIndex >= 0 && $counterDamage > 0) {
            $freshAttackerIndex = $this->findIndex($current['board'], 'uid', (string) $current['board'][$attackerIndex]['uid']);
            if ($freshAttackerIndex >= 0) {
                $this->damageUnit($state, $current, $freshAttackerIndex, $counterDamage, $defenderName);
            }
        }
        $state['selectedAttackerId'] = null;
        $this->checkWinner($state);
        return $state;
    }

    private function endTurn(array $state, string $side): array
    {
        $current =& $this->actor($state, $side);
        $this->cleanupUnitStatuses($current);
        $state['selectedAttackerId'] = null;
        $nextSide = $side === 'player' ? 'enemy' : 'player';
        $state['turn'] = $nextSide;
        if ($nextSide === 'player') {
            $state['round'] = (int) ($state['round'] ?? 1) + 1;
        }
        $this->beginTurn($state, $nextSide);
        return $state;
    }

    private function applyEffects(array &$state, string $side, array $card, ?int $newestUnitIndex): void
    {
        foreach (($card['effects'] ?? []) as $effect) {
            if (($state['winner'] ?? null) !== null) {
                return;
            }
            $current =& $this->actor($state, $side);
            $opponent =& $this->foe($state, $side);
            $type = $effect['type'] ?? '';
            if ($type === 'damage') {
                $target = $effect['target'] ?? 'enemyFront';
                $targetIndex = $target === 'enemyFront' ? $this->frontUnitIndex($opponent) : ($target === 'strongestEnemy' ? $this->strongestUnitIndex($opponent) : -1);
                if ($target !== 'enemyCore' && $targetIndex >= 0) {
                    $this->damageUnit($state, $opponent, $targetIndex, (int) $effect['amount'], (string) $card['name']);
                } else {
                    $this->damageCore($state, $opponent, (int) $effect['amount'], (string) $card['name']);
                }
            } elseif ($type === 'shield') {
                if (($effect['target'] ?? 'ownCore') === 'ownCore') {
                    $current['shield'] = (int) $current['shield'] + (int) $effect['amount'];
                    $this->addLog($state, "{$card['name']} adds {$effect['amount']} shield to {$current['name']}.");
                } else {
                    foreach ($current['board'] as &$unit) {
                        $unit['guard'] += (int) $effect['amount'];
                        $unit['maxGuard'] += (int) $effect['amount'];
                    }
                    unset($unit);
                    $this->addLog($state, "{$card['name']} reinforces allied units by {$effect['amount']} guard.");
                }
            } elseif ($type === 'heal') {
                $before = (int) $current['hp'];
                $current['hp'] = min(self::STARTING_HP, $before + (int) $effect['amount']);
                $repaired = $current['hp'] - $before;
                $this->addLog($state, "{$card['name']} repairs {$current['name']} for {$repaired}.");
            } elseif ($type === 'buffAllies') {
                foreach ($current['board'] as &$unit) {
                    $unit['attack'] += (int) $effect['attack'];
                    $unit['guard'] += (int) $effect['guard'];
                    $unit['maxGuard'] += (int) $effect['guard'];
                }
                unset($unit);
                $this->addLog($state, "{$card['name']} tunes allied units: +{$effect['attack']} strike, +{$effect['guard']} guard.");
            } elseif ($type === 'buffNewest' && $newestUnitIndex !== null && isset($current['board'][$newestUnitIndex])) {
                $current['board'][$newestUnitIndex]['attack'] += (int) $effect['attack'];
                $current['board'][$newestUnitIndex]['guard'] += (int) $effect['guard'];
                $current['board'][$newestUnitIndex]['maxGuard'] += (int) $effect['guard'];
                $this->addLog($state, "{$card['name']} empowers {$current['board'][$newestUnitIndex]['name']}.");
            } elseif ($type === 'debuffEnemies') {
                foreach ($opponent['board'] as &$unit) {
                    $unit['jamTurns'] = max((int) $unit['jamTurns'], (int) $effect['turns']);
                    $unit['attackPenalty'] = max((int) $unit['attackPenalty'], (int) $effect['attack']);
                }
                unset($unit);
                $this->addLog($state, "{$card['name']} jams enemy units for -{$effect['attack']} strike.");
            } elseif ($type === 'stunStrongest') {
                $targetIndex = $this->strongestUnitIndex($opponent);
                if ($targetIndex >= 0) {
                    $opponent['board'][$targetIndex]['stunTurns'] = max((int) $opponent['board'][$targetIndex]['stunTurns'], (int) $effect['turns']);
                    $opponent['board'][$targetIndex]['canAttack'] = false;
                    $this->addLog($state, "{$card['name']} suspends {$opponent['board'][$targetIndex]['name']}.");
                }
            } elseif ($type === 'gainCharge') {
                $current['charge'] = min(self::MAX_CHARGE, (int) $current['charge'] + (int) $effect['amount']);
                $this->addLog($state, "{$card['name']} restores {$effect['amount']} charge this turn.");
            } elseif ($type === 'redrawHand') {
                $discarded = count($current['hand']);
                $current['hand'] = $this->drawClassHand((string) $current['classId'], $current['deckCardIds'], self::HAND_SIZE);
                $current['deckRefills'] = (int) $current['deckRefills'] + 1;
                $this->addLog($state, "{$card['name']} burns {$discarded} cards and redraws " . count($current['hand']) . '.');
            } elseif ($type === 'summonShard') {
                if (count($current['board']) < self::MAX_BOARD) {
                    $current['board'][] = $this->makeShard((string) $effect['name'], (int) $effect['attack'], (int) $effect['guard'], (string) ($effect['art'] ?? 'assets/art/spore-relay.png'));
                    $this->addLog($state, "{$card['name']} creates {$effect['name']}.");
                } else {
                    $this->addLog($state, "{$card['name']} fizzles because the board is full.");
                }
            } elseif ($type === 'vulnerable') {
                $opponent['status']['vulnerableAmount'] = max((int) $opponent['status']['vulnerableAmount'], (int) $effect['amount']);
                $opponent['status']['vulnerableTurns'] = max((int) $opponent['status']['vulnerableTurns'], (int) $effect['turns']);
                $this->addLog($state, "{$card['name']} exposes {$opponent['name']}'s core; units can no longer intercept attacks.");
            }
        }
    }

    private function beginTurn(array &$state, string $side): void
    {
        $current =& $this->actor($state, $side);
        $current['maxCharge'] = min(self::MAX_CHARGE, (int) $current['maxCharge'] + 1);
        $current['charge'] = $current['maxCharge'];
        if ($side === 'enemy' && (int) ($state['round'] ?? 1) === 1 && empty($state['secondTurnBonusApplied'])) {
            $current['charge'] += 2;
            $state['secondTurnBonusApplied'] = true;
            $this->addLog($state, "{$current['name']} receives +2 charge for taking the second vector.");
        }
        $openSlots = max(0, self::HAND_SIZE - count($current['hand']));
        if ($openSlots > 0) {
            $current['hand'] = array_merge($current['hand'], $this->drawClassHand((string) $current['classId'], $current['deckCardIds'], $openSlots));
            $current['deckRefills'] = (int) $current['deckRefills'] + 1;
        }
        foreach ($current['board'] as &$unit) {
            if ((int) $unit['stunTurns'] > 0) {
                $unit['canAttack'] = false;
                $unit['stunTurns'] -= 1;
            } else {
                $unit['canAttack'] = true;
            }
        }
        unset($unit);
        $this->addLog($state, $openSlots > 0 ? "{$current['name']} refills {$openSlots} open hand slot" . ($openSlots === 1 ? '.' : 's.') : "{$current['name']} keeps a full hand.");
    }

    private function cleanupUnitStatuses(array &$combatant): void
    {
        foreach ($combatant['board'] as &$unit) {
            if ((int) $unit['jamTurns'] > 0) {
                $unit['jamTurns'] -= 1;
            }
            if ((int) $unit['jamTurns'] <= 0) {
                $unit['attackPenalty'] = 0;
            }
        }
        unset($unit);
        if ((int) $combatant['status']['vulnerableTurns'] > 0) {
            $combatant['status']['vulnerableTurns'] -= 1;
        }
        if ((int) $combatant['status']['vulnerableTurns'] <= 0) {
            $combatant['status']['vulnerableAmount'] = 0;
        }
    }

    private function damageCore(array &$state, array &$target, int $amount, string $source): void
    {
        $amplified = $amount + ((int) $target['status']['vulnerableTurns'] > 0 ? (int) $target['status']['vulnerableAmount'] : 0);
        $blocked = min((int) $target['shield'], $amplified);
        $target['shield'] -= $blocked;
        $hpLoss = $amplified - $blocked;
        $target['hp'] = max(0, (int) $target['hp'] - $hpLoss);
        $detail = $blocked > 0 ? " ({$blocked} shield absorbed)" : '';
        $this->addLog($state, "{$source} hits {$target['name']}'s core for {$hpLoss}{$detail}.");
        $this->checkWinner($state);
    }

    private function damageUnit(array &$state, array &$owner, int $index, int $amount, string $source): void
    {
        if (!isset($owner['board'][$index])) {
            return;
        }
        $owner['board'][$index]['guard'] -= $amount;
        $this->addLog($state, "{$source} deals {$amount} breach to {$owner['board'][$index]['name']}.");
        if ((int) $owner['board'][$index]['guard'] <= 0) {
            $name = (string) $owner['board'][$index]['name'];
            array_splice($owner['board'], $index, 1);
            $this->addLog($state, "{$name} collapses.");
        }
    }

    private function makeUnit(array $card): array
    {
        return [
            'uid' => $this->token((string) $card['id']),
            'cardId' => $card['id'],
            'name' => $card['name'],
            'art' => $this->cardArt($card),
            'attack' => (int) ($card['attack'] ?? 0),
            'guard' => (int) ($card['guard'] ?? 1),
            'maxGuard' => (int) ($card['guard'] ?? 1),
            'canAttack' => !empty($card['rush']),
            'rush' => !empty($card['rush']),
            'jamTurns' => 0,
            'attackPenalty' => 0,
            'stunTurns' => 0,
            'tags' => $card['tags'] ?? ['unit'],
            'rarity' => $card['rarity'] ?? 'standard',
        ];
    }

    private function makeShard(string $name, int $attack, int $guard, string $art): array
    {
        return [
            'uid' => $this->token('shard'),
            'cardId' => 'created-shard',
            'name' => $name,
            'art' => $art,
            'attack' => $attack,
            'guard' => $guard,
            'maxGuard' => $guard,
            'canAttack' => false,
            'rush' => false,
            'jamTurns' => 0,
            'attackPenalty' => 0,
            'stunTurns' => 0,
            'tags' => ['unit', 'created'],
            'rarity' => 'standard',
        ];
    }

    private function card(string $cardId): array
    {
        $card = $this->gameData->cardDefinition($cardId);
        if (!$card) {
            throw new AppException(400, "Unknown card {$cardId}.");
        }
        if (isset($card['artKey']) && !isset($card['art'])) {
            $card['art'] = 'assets/art/rewards/' . $card['id'] . '.webp';
        }
        foreach ($card['effects'] ?? [] as &$effect) {
            if (($effect['type'] ?? '') === 'summonShard' && isset($effect['artKey']) && !isset($effect['art'])) {
                $effect['art'] = $this->artForKey((string) $effect['artKey']);
            }
        }
        unset($effect);
        return $card;
    }

    private function cardArt(array $card): string
    {
        if (isset($card['art'])) {
            return (string) $card['art'];
        }
        return 'assets/art/rewards/' . $card['id'] . '.webp';
    }

    private function artForKey(string $key): string
    {
        return match ($key) {
            'starforged' => 'assets/art/starforged-arcanist.png',
            'broodmind' => 'assets/art/nebula-broodmind.png',
            'corsair' => 'assets/art/ion-corsair.png',
            'gravity' => 'assets/art/gravity-lance.png',
            'aegis' => 'assets/art/aegis-bloom.png',
            'spore' => 'assets/art/spore-relay.png',
            'runner' => 'assets/art/ion-runner.png',
            default => 'assets/art/cosmic-arena.png',
        };
    }

    private function &actor(array &$state, string $side): array
    {
        if ($side === 'player') {
            return $state['player'];
        }
        return $state['enemy'];
    }

    private function &foe(array &$state, string $side): array
    {
        if ($side === 'player') {
            return $state['enemy'];
        }
        return $state['player'];
    }

    private function coreIsAttackable(array $combatant): bool
    {
        return count($combatant['board'] ?? []) === 0 || (int) ($combatant['status']['vulnerableTurns'] ?? 0) > 0;
    }

    private function unitPower(array $unit): int
    {
        return max(0, (int) $unit['attack'] - ((int) ($unit['jamTurns'] ?? 0) > 0 ? (int) ($unit['attackPenalty'] ?? 0) : 0));
    }

    private function strongestUnitIndex(array $combatant): int
    {
        $bestIndex = -1;
        $bestScore = PHP_INT_MIN;
        foreach (($combatant['board'] ?? []) as $index => $unit) {
            $score = $this->unitPower($unit) + (int) $unit['guard'];
            if ($score > $bestScore) {
                $bestScore = $score;
                $bestIndex = (int) $index;
            }
        }
        return $bestIndex;
    }

    private function frontUnitIndex(array $combatant): int
    {
        return count($combatant['board'] ?? []) > 0 ? 0 : -1;
    }

    private function findIndex(array $items, string $key, string $value): int
    {
        foreach ($items as $index => $item) {
            if (is_array($item) && ($item[$key] ?? null) === $value) {
                return (int) $index;
            }
        }
        return -1;
    }

    private function checkWinner(array &$state): void
    {
        if ((int) $state['player']['hp'] <= 0) {
            $state['winner'] = 'enemy';
        }
        if ((int) $state['enemy']['hp'] <= 0) {
            $state['winner'] = 'player';
        }
    }

    private function addLog(array &$state, string $entry): void
    {
        $state['log'] = array_slice(array_merge([$entry], $state['log'] ?? []), 0, 9);
    }

    private function token(string $prefix): string
    {
        return $prefix . '-' . substr(bin2hex(random_bytes(5)), 0, 7);
    }

    private function className(string $classId): string
    {
        return match ($classId) {
            'starforged' => 'Starforged Arcanist',
            'broodmind' => 'Nebula Broodmind',
            'corsair' => 'Ion Corsair',
            default => 'Unknown Doctrine',
        };
    }
}
