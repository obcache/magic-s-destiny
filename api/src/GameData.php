<?php
declare(strict_types=1);

namespace AstralRift;

final class GameData
{
    public const CLASS_IDS = ['starforged', 'broodmind', 'corsair'];
    private const STANDARD_CARDS = [
        ['id' => 'nova-apprentice', 'classId' => 'starforged', 'name' => 'Nova Apprentice', 'rarity' => 'standard', 'kind' => 'unit', 'cost' => 2, 'attack' => 2, 'guard' => 3, 'art' => 'assets/art/starforged-arcanist.png', 'role' => 'stabilizer', 'tags' => ['unit', 'shield'], 'effects' => [['type' => 'shield', 'target' => 'ownCore', 'amount' => 1]]],
        ['id' => 'gravity-lance', 'classId' => 'starforged', 'name' => 'Gravity Lance', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 3, 'art' => 'assets/art/gravity-lance.png', 'role' => 'removal', 'tags' => ['ability', 'strike'], 'effects' => [['type' => 'damage', 'target' => 'enemyFront', 'amount' => 4]]],
        ['id' => 'aegis-bloom', 'classId' => 'starforged', 'name' => 'Aegis Bloom', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 2, 'art' => 'assets/art/aegis-bloom.png', 'role' => 'defense', 'tags' => ['ability', 'shield'], 'effects' => [['type' => 'shield', 'target' => 'ownCore', 'amount' => 5]]],
        ['id' => 'prism-regent', 'classId' => 'starforged', 'name' => 'Prism Regent', 'rarity' => 'standard', 'kind' => 'unit', 'cost' => 4, 'attack' => 3, 'guard' => 5, 'art' => 'assets/art/starforged-arcanist.png', 'role' => 'board buff', 'tags' => ['unit', 'buff'], 'effects' => [['type' => 'buffAllies', 'attack' => 1, 'guard' => 1]]],
        ['id' => 'chrono-suture', 'classId' => 'starforged', 'name' => 'Chrono Suture', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 3, 'art' => 'assets/art/aegis-bloom.png', 'role' => 'tempo heal', 'tags' => ['ability', 'control'], 'effects' => [['type' => 'heal', 'amount' => 3], ['type' => 'stunStrongest', 'turns' => 1]]],
        ['id' => 'stellar-choir', 'classId' => 'starforged', 'name' => 'Stellar Choir', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 5, 'art' => 'assets/art/gravity-lance.png', 'role' => 'finisher', 'tags' => ['ability', 'buff'], 'effects' => [['type' => 'buffAllies', 'attack' => 2, 'guard' => 1], ['type' => 'vulnerable', 'amount' => 1, 'turns' => 1]]],
        ['id' => 'lattice-prayer', 'classId' => 'starforged', 'name' => 'Lattice Prayer', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 3, 'art' => 'assets/art/aegis-bloom.png', 'role' => 'song prayer', 'tags' => ['ability', 'song', 'shield', 'buff'], 'effects' => [['type' => 'shield', 'target' => 'ownCore', 'amount' => 3], ['type' => 'buffAllies', 'attack' => 1, 'guard' => 2]]],
        ['id' => 'starlit-reweave', 'classId' => 'starforged', 'name' => 'Starlit Reweave', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 2, 'art' => 'assets/art/hand-redraw.svg', 'role' => 'hand reset', 'tags' => ['ability', 'redraw'], 'effects' => [['type' => 'redrawHand']]],
        ['id' => 'spore-relay', 'classId' => 'broodmind', 'name' => 'Spore Relay', 'rarity' => 'standard', 'kind' => 'unit', 'cost' => 1, 'attack' => 1, 'guard' => 2, 'art' => 'assets/art/spore-relay.png', 'role' => 'engine', 'tags' => ['unit', 'charge'], 'effects' => [['type' => 'gainCharge', 'amount' => 1]]],
        ['id' => 'husk-vanguard', 'classId' => 'broodmind', 'name' => 'Husk Vanguard', 'rarity' => 'standard', 'kind' => 'unit', 'cost' => 2, 'attack' => 3, 'guard' => 1, 'art' => 'assets/art/nebula-broodmind.png', 'role' => 'pressure', 'tags' => ['unit', 'swarm'], 'effects' => []],
        ['id' => 'neural-fog', 'classId' => 'broodmind', 'name' => 'Neural Fog', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 2, 'art' => 'assets/art/spore-relay.png', 'role' => 'debuff', 'tags' => ['ability', 'debuff'], 'effects' => [['type' => 'debuffEnemies', 'attack' => 2, 'turns' => 1], ['type' => 'shield', 'target' => 'ownCore', 'amount' => 2]]],
        ['id' => 'brood-bloom', 'classId' => 'broodmind', 'name' => 'Brood Bloom', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 3, 'art' => 'assets/art/spore-relay.png', 'role' => 'swarm', 'tags' => ['ability', 'summon'], 'effects' => [['type' => 'summonShard', 'name' => 'Spore Shard', 'attack' => 1, 'guard' => 1, 'art' => 'assets/art/spore-relay.png'], ['type' => 'summonShard', 'name' => 'Spore Shard', 'attack' => 1, 'guard' => 1, 'art' => 'assets/art/spore-relay.png']]],
        ['id' => 'synapse-matriarch', 'classId' => 'broodmind', 'name' => 'Synapse Matriarch', 'rarity' => 'standard', 'kind' => 'unit', 'cost' => 4, 'attack' => 2, 'guard' => 6, 'art' => 'assets/art/nebula-broodmind.png', 'role' => 'anchor', 'tags' => ['unit', 'buff'], 'effects' => [['type' => 'buffAllies', 'attack' => 1, 'guard' => 1]]],
        ['id' => 'void-parasite', 'classId' => 'broodmind', 'name' => 'Void Parasite', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 4, 'art' => 'assets/art/spore-relay.png', 'role' => 'drain', 'tags' => ['ability', 'drain'], 'effects' => [['type' => 'damage', 'target' => 'strongestEnemy', 'amount' => 3], ['type' => 'heal', 'amount' => 3]]],
        ['id' => 'spore-prayer', 'classId' => 'broodmind', 'name' => 'Spore Prayer', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 3, 'art' => 'assets/art/spore-relay.png', 'role' => 'song prayer', 'tags' => ['ability', 'song', 'swarm', 'shield', 'debuff'], 'effects' => [['type' => 'summonShard', 'name' => 'Spore Shard', 'attack' => 1, 'guard' => 1, 'art' => 'assets/art/spore-relay.png'], ['type' => 'shield', 'target' => 'ownCore', 'amount' => 3], ['type' => 'debuffEnemies', 'attack' => 1, 'turns' => 1]]],
        ['id' => 'synaptic-molt', 'classId' => 'broodmind', 'name' => 'Synaptic Molt', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 2, 'art' => 'assets/art/hand-redraw.svg', 'role' => 'hand reset', 'tags' => ['ability', 'redraw'], 'effects' => [['type' => 'redrawHand']]],
        ['id' => 'ion-runner', 'classId' => 'corsair', 'name' => 'Ion Runner', 'rarity' => 'standard', 'kind' => 'unit', 'cost' => 1, 'attack' => 2, 'guard' => 1, 'rush' => true, 'art' => 'assets/art/ion-runner.png', 'role' => 'tempo', 'tags' => ['unit', 'rush'], 'effects' => []],
        ['id' => 'arc-saboteur', 'classId' => 'corsair', 'name' => 'Arc Saboteur', 'rarity' => 'standard', 'kind' => 'unit', 'cost' => 2, 'attack' => 2, 'guard' => 2, 'art' => 'assets/art/ion-corsair.png', 'role' => 'expose', 'tags' => ['unit', 'expose'], 'effects' => [['type' => 'vulnerable', 'amount' => 1, 'turns' => 1]]],
        ['id' => 'slipstream-feint', 'classId' => 'corsair', 'name' => 'Slipstream Feint', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 2, 'art' => 'assets/art/ion-runner.png', 'role' => 'tempo defense', 'tags' => ['ability', 'charge'], 'effects' => [['type' => 'gainCharge', 'amount' => 2], ['type' => 'shield', 'target' => 'ownCore', 'amount' => 2]]],
        ['id' => 'plasma-duel', 'classId' => 'corsair', 'name' => 'Plasma Duel', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 3, 'art' => 'assets/art/gravity-lance.png', 'role' => 'removal', 'tags' => ['ability', 'strike'], 'effects' => [['type' => 'damage', 'target' => 'strongestEnemy', 'amount' => 5]]],
        ['id' => 'overclock-wing', 'classId' => 'corsair', 'name' => 'Overclock Wing', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 3, 'art' => 'assets/art/ion-runner.png', 'role' => 'burst', 'tags' => ['ability', 'buff'], 'effects' => [['type' => 'buffAllies', 'attack' => 2, 'guard' => 1]]],
        ['id' => 'blade-comet', 'classId' => 'corsair', 'name' => 'Blade Comet', 'rarity' => 'standard', 'kind' => 'unit', 'cost' => 5, 'attack' => 5, 'guard' => 3, 'rush' => true, 'art' => 'assets/art/ion-corsair.png', 'role' => 'finisher', 'tags' => ['unit', 'rush'], 'effects' => []],
        ['id' => 'redline-prayer', 'classId' => 'corsair', 'name' => 'Redline Prayer', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 3, 'art' => 'assets/art/ion-runner.png', 'role' => 'song prayer', 'tags' => ['ability', 'song', 'charge', 'expose'], 'effects' => [['type' => 'gainCharge', 'amount' => 2], ['type' => 'vulnerable', 'amount' => 1, 'turns' => 1]]],
        ['id' => 'blackout-reroute', 'classId' => 'corsair', 'name' => 'Blackout Reroute', 'rarity' => 'standard', 'kind' => 'ability', 'cost' => 2, 'art' => 'assets/art/hand-redraw.svg', 'role' => 'hand reset', 'tags' => ['ability', 'redraw'], 'effects' => [['type' => 'redrawHand']]],
    ];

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
                'starforged' => [['cardId' => 'halo-interdict', 'quantity' => 1], ['cardId' => 'prism-bastion', 'quantity' => 1], ['cardId' => 'axiomatic-shield-theory', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'mutagen-mist', 'quantity' => 1], ['cardId' => 'spore-surge', 'quantity' => 1], ['cardId' => 'mitochondrial-starbloom', 'quantity' => 1]],
                'corsair' => [['cardId' => 'capacitor-gambit', 'quantity' => 1], ['cardId' => 'vector-ambush', 'quantity' => 1], ['cardId' => 'illegal-capacitor', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'rift-dominance', 'name' => 'Rift Dominance',
            'description' => 'Win four matches with this class.', 'difficulty' => 'hard',
            'metric' => 'wins', 'goal' => 4, 'rewardRankPoints' => 90,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'sunvault-archon', 'quantity' => 1], ['cardId' => 'recursive-warding', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'worldseed-matron', 'quantity' => 1], ['cardId' => 'carapace-memory', 'quantity' => 1]],
                'corsair' => [['cardId' => 'voidwake-captain', 'quantity' => 1], ['cardId' => 'phase-keel', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'apex-signal', 'name' => 'Apex Signal',
            'description' => 'Win eight matches with this class.', 'difficulty' => 'apex',
            'metric' => 'wins', 'goal' => 8, 'rewardRankPoints' => 150,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'meridian-collapse', 'quantity' => 1], ['cardId' => 'helios-paragon', 'quantity' => 1], ['cardId' => 'aphelion-geometry', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'extinction-chorus', 'quantity' => 1], ['cardId' => 'progenitor-nexus', 'quantity' => 1], ['cardId' => 'synaptic-accelerant', 'quantity' => 1]],
                'corsair' => [['cardId' => 'dead-reckoning', 'quantity' => 1], ['cardId' => 'starbreaker-ace', 'quantity' => 1], ['cardId' => 'black-market-stabilizer', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'song-remembrance', 'name' => 'The Music Remembers',
            'description' => 'Win twelve matches with this class after learning its first apex signal.', 'difficulty' => 'apex',
            'metric' => 'wins', 'goal' => 12, 'rewardRankPoints' => 220,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'canticle-of-the-lattice', 'quantity' => 1], ['cardId' => 'theorem-of-mercy', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'chorus-of-the-hive', 'quantity' => 1], ['cardId' => 'choral-gland', 'quantity' => 1]],
                'corsair' => [['cardId' => 'ballad-of-redline', 'quantity' => 1], ['cardId' => 'contraband-sun', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'parallax-mastery', 'name' => 'Parallax Mastery',
            'description' => 'Win sixteen matches with this class and prove the Doctrine can survive pressure.', 'difficulty' => 'apex',
            'metric' => 'wins', 'goal' => 16, 'rewardRankPoints' => 300,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'epoch-sovereign', 'quantity' => 1], ['cardId' => 'canticle-of-the-lattice', 'quantity' => 1], ['cardId' => 'choir-index-prime', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'black-spore-event', 'quantity' => 1], ['cardId' => 'chorus-of-the-hive', 'quantity' => 1], ['cardId' => 'worldseed-override', 'quantity' => 1]],
                'corsair' => [['cardId' => 'last-light-flagship', 'quantity' => 1], ['cardId' => 'ballad-of-redline', 'quantity' => 1], ['cardId' => 'redline-reliquary', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'unbroken-core', 'name' => 'Unbroken Core',
            'description' => 'Win one match with this class while your core remains at perfect health.', 'difficulty' => 'hard',
            'metric' => 'perfect_core_wins', 'goal' => 1, 'rewardRankPoints' => 120,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'chorus-ward', 'quantity' => 1], ['cardId' => 'harmonic-containment', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'chitin-psalm', 'quantity' => 1], ['cardId' => 'carapace-memory', 'quantity' => 1]],
                'corsair' => [['cardId' => 'capacitor-hymn', 'quantity' => 1], ['cardId' => 'phase-keel', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'aegis-overflow', 'name' => 'Aegis Overflow',
            'description' => 'Win one match with this class while holding at least 50 shield.', 'difficulty' => 'hard',
            'metric' => 'shield_50_wins', 'goal' => 1, 'rewardRankPoints' => 140,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'basilica-of-angles', 'quantity' => 1], ['cardId' => 'recursive-warding', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'hive-of-unchosen-names', 'quantity' => 1], ['cardId' => 'choral-gland', 'quantity' => 1]],
                'corsair' => [['cardId' => 'contraband-sun', 'quantity' => 1], ['cardId' => 'black-market-stabilizer', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'fivefold-vector', 'name' => 'Fivefold Vector',
            'description' => 'Win five matches in a row with this class.', 'difficulty' => 'apex',
            'metric' => 'win_streak', 'goal' => 5, 'rewardRankPoints' => 220,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'choir-of-return', 'quantity' => 1], ['cardId' => 'theorem-of-mercy', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'witness-under-skin', 'quantity' => 1], ['cardId' => 'consentless-symbiosis', 'quantity' => 1]],
                'corsair' => [['cardId' => 'afterimage-pilot', 'quantity' => 1], ['cardId' => 'map-of-unmade-routes', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'tenfold-convergence', 'name' => 'Tenfold Convergence',
            'description' => 'Win ten matches in a row with this class.', 'difficulty' => 'apex',
            'metric' => 'win_streak', 'goal' => 10, 'rewardRankPoints' => 360,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'seraph-of-the-split-law', 'quantity' => 1], ['cardId' => 'choir-index-prime', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'black-spore-event', 'quantity' => 1], ['cardId' => 'worldseed-override', 'quantity' => 1]],
                'corsair' => [['cardId' => 'last-light-flagship', 'quantity' => 1], ['cardId' => 'redline-reliquary', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'thin-hand-doctrine', 'name' => 'Thin-Hand Doctrine',
            'description' => 'Win twenty matches with this class after proving its streak discipline.', 'difficulty' => 'apex',
            'metric' => 'wins', 'goal' => 20, 'rewardRankPoints' => 280,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'lattice-page', 'quantity' => 1], ['cardId' => 'aphelion-geometry', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'gene-choir-bloom', 'quantity' => 1], ['cardId' => 'mitochondrial-starbloom', 'quantity' => 1]],
                'corsair' => [['cardId' => 'contraband-star', 'quantity' => 1], ['cardId' => 'illegal-capacitor', 'quantity' => 1]],
            ],
        ],
        [
            'id' => 'song-amplifier', 'name' => 'Song Amplifier',
            'description' => 'Win twenty-four matches with this class and recover a stronger song-bearing relic.', 'difficulty' => 'apex',
            'metric' => 'wins', 'goal' => 24, 'rewardRankPoints' => 420,
            'rewardsByClass' => [
                'starforged' => [['cardId' => 'the-lattice-absolves', 'quantity' => 1], ['cardId' => 'canticle-of-the-lattice', 'quantity' => 1]],
                'broodmind' => [['cardId' => 'chorus-of-the-hive', 'quantity' => 1], ['cardId' => 'consentless-symbiosis', 'quantity' => 1]],
                'corsair' => [['cardId' => 'ballad-of-redline', 'quantity' => 1], ['cardId' => 'contraband-sun', 'quantity' => 1]],
            ],
        ],
    ];

    private array $rewardCards;
    private array $modifiers;
    private array $rewardCardById = [];
    private array $modifierById = [];
    private array $rewardCardsByClass = [];
    private array $modifiersByClass = [];
    private array $cardClassById = [];
    private array $itemClassById = [];

    public function __construct(string $rewardCatalogPath)
    {
        $raw = @file_get_contents($rewardCatalogPath);
        $cards = $raw === false ? null : json_decode($raw, true);
        if (!is_array($cards)) {
            throw new AppException(500, 'Reward card catalog could not be loaded.');
        }
        $this->rewardCards = $cards;
        $modifierRaw = @file_get_contents(dirname($rewardCatalogPath) . '/vector-modifiers.json');
        $modifiers = $modifierRaw === false ? null : json_decode($modifierRaw, true);
        if (!is_array($modifiers)) {
            throw new AppException(500, 'Modifier catalog could not be loaded.');
        }
        $this->modifiers = $modifiers;
        foreach (self::CLASS_IDS as $classId) {
            $this->rewardCardsByClass[$classId] = [];
            $this->modifiersByClass[$classId] = [];
            foreach (array_unique(self::DEFAULT_DECKS[$classId]) as $cardId) {
                $this->cardClassById[$cardId] = $classId;
                $this->itemClassById[$cardId] = $classId;
            }
        }
        foreach (self::STANDARD_CARDS as $card) {
            $this->rewardCardById[$card['id']] = $card;
            $this->itemClassById[$card['id']] = $card['classId'];
        }
        foreach ($cards as $card) {
            if (!isset($card['id'], $card['classId'], $card['rarity'])) {
                throw new AppException(500, 'Reward card catalog contains an invalid entry.');
            }
            $this->rewardCardById[$card['id']] = $card;
            $this->rewardCardsByClass[$card['classId']][] = $card;
            $this->cardClassById[$card['id']] = $card['classId'];
            $this->itemClassById[$card['id']] = $card['classId'];
        }
        foreach ($modifiers as $modifier) {
            if (!isset($modifier['id'], $modifier['classId'], $modifier['rarity'], $modifier['kind'])) {
                throw new AppException(500, 'Modifier catalog contains an invalid entry.');
            }
            $this->modifierById[$modifier['id']] = $modifier;
            $this->modifiersByClass[$modifier['classId']][] = $modifier;
            $this->itemClassById[$modifier['id']] = $modifier['classId'];
        }
    }

    public function cardClass(string $cardId): ?string
    {
        return $this->cardClassById[$cardId] ?? null;
    }

    public function rewardRarity(string $cardId): string
    {
        return $this->rewardCardById[$cardId]['rarity'] ?? $this->modifierById[$cardId]['rarity'] ?? 'rare';
    }

    public function rewardCardsForClass(string $classId): array
    {
        return $this->rewardCardsByClass[$classId] ?? [];
    }

    public function modifiersForClass(string $classId): array
    {
        return $this->modifiersByClass[$classId] ?? [];
    }

    public function itemClass(string $itemId): ?string
    {
        return $this->itemClassById[$itemId] ?? null;
    }

    public function itemType(string $itemId): string
    {
        return isset($this->modifierById[$itemId]) ? 'modifier' : 'card';
    }

    public function cardDefinition(string $cardId): ?array
    {
        $card = $this->rewardCardById[$cardId] ?? null;
        if (!$card) {
            return null;
        }
        if (($card['rarity'] ?? null) !== 'standard' && !isset($card['art'])) {
            $card['art'] = 'assets/art/rewards/' . $card['id'] . '.webp';
        }
        return $card;
    }
}
