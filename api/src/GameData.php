<?php
declare(strict_types=1);

namespace AstralRift;

final class GameData
{
    public const CLASS_IDS = ['starforged', 'broodmind', 'corsair'];

    public const DEFAULT_DECKS = [
        'starforged' => [
            'nova-apprentice', 'nova-apprentice', 'nova-apprentice', 'nova-apprentice',
            'gravity-lance', 'gravity-lance', 'gravity-lance', 'gravity-lance',
            'aegis-bloom', 'aegis-bloom', 'aegis-bloom', 'aegis-bloom',
            'prism-regent', 'prism-regent', 'prism-regent',
            'chrono-suture', 'chrono-suture', 'chrono-suture',
            'stellar-choir', 'stellar-choir',
            'lattice-prayer', 'lattice-prayer', 'lattice-prayer',
            'starlit-reweave',
        ],
        'broodmind' => [
            'spore-relay', 'spore-relay', 'spore-relay', 'spore-relay',
            'husk-vanguard', 'husk-vanguard', 'husk-vanguard', 'husk-vanguard',
            'neural-fog', 'neural-fog', 'neural-fog', 'neural-fog',
            'brood-bloom', 'brood-bloom', 'brood-bloom',
            'synapse-matriarch', 'synapse-matriarch', 'synapse-matriarch',
            'void-parasite', 'void-parasite',
            'spore-prayer', 'spore-prayer', 'spore-prayer',
            'synaptic-molt',
        ],
        'corsair' => [
            'ion-runner', 'ion-runner', 'ion-runner', 'ion-runner',
            'arc-saboteur', 'arc-saboteur', 'arc-saboteur', 'arc-saboteur',
            'slipstream-feint', 'slipstream-feint', 'slipstream-feint', 'slipstream-feint',
            'plasma-duel', 'plasma-duel', 'plasma-duel',
            'overclock-wing', 'overclock-wing', 'overclock-wing',
            'blade-comet', 'blade-comet',
            'redline-prayer', 'redline-prayer', 'redline-prayer',
            'blackout-reroute',
        ],
    ];

    public const QUESTS = [
        [
            'id' => 'field-calibration', 'name' => 'Field Calibration',
            'description' => 'Complete one match with this class.', 'difficulty' => 'easy',
            'metric' => 'matches', 'goal' => 1, 'rewardRankPoints' => 30,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'solar-warden', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'mycelial-scout', 'quantity' => 1]],
                'corsair' => [['cardId' => 'flux-skirmisher', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'tactical-chain', 'name' => 'Tactical Chain',
            'description' => 'Win two matches with this class.', 'difficulty' => 'medium',
            'metric' => 'wins', 'goal' => 2, 'rewardRankPoints' => 55,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'halo-interdict', 'quantity' => 1], ['cardId' => 'prism-bastion', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'mutagen-mist', 'quantity' => 1], ['cardId' => 'spore-surge', 'quantity' => 1]],
                'corsair' => [['cardId' => 'capacitor-gambit', 'quantity' => 1], ['cardId' => 'vector-ambush', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'rift-dominance', 'name' => 'Rift Dominance',
            'description' => 'Win four matches with this class.', 'difficulty' => 'hard',
            'metric' => 'wins', 'goal' => 4, 'rewardRankPoints' => 90,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'sunvault-archon', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'worldseed-matron', 'quantity' => 1]],
                'corsair' => [['cardId' => 'voidwake-captain', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'apex-signal', 'name' => 'Apex Signal',
            'description' => 'Win eight matches with this class.', 'difficulty' => 'apex',
            'metric' => 'wins', 'goal' => 8, 'rewardRankPoints' => 150,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'meridian-collapse', 'quantity' => 1], ['cardId' => 'helios-paragon', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'extinction-chorus', 'quantity' => 1], ['cardId' => 'progenitor-nexus', 'quantity' => 1]],
                'corsair' => [['cardId' => 'dead-reckoning', 'quantity' => 1], ['cardId' => 'starbreaker-ace', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'song-remembrance', 'name' => 'The Music Remembers',
            'description' => 'Win twelve matches with this class after learning its first apex signal.', 'difficulty' => 'apex',
            'metric' => 'wins', 'goal' => 12, 'rewardRankPoints' => 220,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'canticle-of-the-lattice', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'chorus-of-the-hive', 'quantity' => 1]],
                'corsair' => [['cardId' => 'ballad-of-redline', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'parallax-mastery', 'name' => 'Parallax Mastery',
            'description' => 'Win sixteen matches with this class and prove the Doctrine can survive pressure.', 'difficulty' => 'apex',
            'metric' => 'wins', 'goal' => 16, 'rewardRankPoints' => 300,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'epoch-sovereign', 'quantity' => 1], ['cardId' => 'canticle-of-the-lattice', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'black-spore-event', 'quantity' => 1], ['cardId' => 'chorus-of-the-hive', 'quantity' => 1]],
                'corsair' => [['cardId' => 'last-light-flagship', 'quantity' => 1], ['cardId' => 'ballad-of-redline', 'quantity' => 1]],
            ],
        ],
    ];

    private array $rewardCards;
    private array $rewardCardById = [];
    private array $rewardCardsByClass = [];
    private array $cardClassById = [];

    public function __construct(string $rewardCatalogPath)
    {
        $raw = @file_get_contents($rewardCatalogPath);
        $cards = $raw === false ? null : json_decode($raw, true);
        if (!is_array($cards)) {
            throw new AppException(500, 'Reward card catalog could not be loaded.');
        }
        $this->rewardCards = $cards;
        foreach (self::CLASS_IDS as $classId) {
            $this->rewardCardsByClass[$classId] = [];
            foreach (array_unique(self::DEFAULT_DECKS[$classId]) as $cardId) {
                $this->cardClassById[$cardId] = $classId;
            }
        }
        foreach ($cards as $card) {
            if (!isset($card['id'], $card['classId'], $card['rarity'])) {
                throw new AppException(500, 'Reward card catalog contains an invalid entry.');
            }
            $this->rewardCardById[$card['id']] = $card;
            $this->rewardCardsByClass[$card['classId']][] = $card;
            $this->cardClassById[$card['id']] = $card['classId'];
        }
    }

    public function cardClass(string $cardId): ?string
    {
        return $this->cardClassById[$cardId] ?? null;
    }

    public function rewardRarity(string $cardId): string
    {
        return $this->rewardCardById[$cardId]['rarity'] ?? 'rare';
    }

    public function rewardCardsForClass(string $classId): array
    {
        return $this->rewardCardsByClass[$classId] ?? [];
    }
}
