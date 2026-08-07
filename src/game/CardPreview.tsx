import { cardById, classById } from './catalog';
import type { CardDefinition, ModifierDefinition } from './types';
import type { ReactNode } from 'react';

export function FullCardPreview({ card, className = '', ariaLabel }: { card: CardDefinition; className?: string; ariaLabel?: string }) {
  return (
    <aside className={`deck-card-preview full-card-preview ${card.rarity} ${className}`} aria-label={ariaLabel ?? `${card.name} card preview`}>
      <div className="deck-preview-art">
        <img src={card.art} alt={`${card.name} card art`} />
        <span className="deck-preview-cost" aria-label={`${card.cost} charge`}>{card.cost}</span>
      </div>
      <div className="deck-preview-body">
        <div className="deck-preview-heading">
          <div>
            <small>{classById[card.classId].name}</small>
            <h3>{card.name}</h3>
          </div>
          <div className="deck-preview-labels">
            <b className={`type-label ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</b>
            <b className={`rarity-label ${card.rarity}`}>{card.rarity === 'standard' ? 'Standard Issue' : card.rarity}</b>
          </div>
        </div>
        {card.kind === 'unit' ? (
          <div className="deck-preview-stats" aria-label={`${card.attack} strike and ${card.guard} guard`}>
            <span><b>{card.attack}</b> strike</span>
            <span><b>{card.guard}</b> guard</span>
          </div>
        ) : null}
        <p className="deck-preview-rules">{card.text}</p>
        <div className="deck-preview-meta">
          <span>{card.role}</span>
          <span>{card.tags.join(' / ')}</span>
        </div>
      </div>
    </aside>
  );
}

export function CardHoverPreview({
  card,
  children,
  disabled = false,
}: {
  card?: CardDefinition | null;
  children: ReactNode;
  disabled?: boolean;
}) {
  if (!card || disabled) return <>{children}</>;

  return (
    <span className="card-hover-anchor">
      {children}
      <span className="global-card-hover-preview" aria-hidden="true">
        <FullCardPreview card={card} />
      </span>
    </span>
  );
}

export function FullModifierPreview({ modifier, className = '' }: { modifier: ModifierDefinition; className?: string }) {
  return (
    <aside className={`deck-card-preview full-card-preview modifier-preview ${modifier.rarity} ${modifier.kind} ${className}`} aria-label={`${modifier.name} modifier preview`}>
      <div className="deck-preview-art">
        <img src={modifier.art} alt={`${modifier.name} modifier art`} />
        <span className="deck-preview-cost passive-mark" aria-label="Passive modifier">∞</span>
      </div>
      <div className="deck-preview-body">
        <div className="deck-preview-heading">
          <div>
            <small>{classById[modifier.classId].name}</small>
            <h3>{modifier.name}</h3>
          </div>
          <div className="deck-preview-labels">
            <b className={`type-label ${modifier.kind}`}>{modifier.kind === 'study' ? 'Study' : modifier.kind === 'gene-mod' ? 'Gene Mod' : 'Artifact'}</b>
            <b className={`rarity-label ${modifier.rarity}`}>{modifier.rarity}</b>
          </div>
        </div>
        <p className="deck-preview-rules">{modifier.text}</p>
        <div className="deck-preview-meta">
          <span>{modifier.role}</span>
          <span>{modifier.tags.join(' / ')}</span>
        </div>
      </div>
    </aside>
  );
}

export function cardForPreview(cardId?: string | null) {
  return cardId ? cardById[cardId] ?? null : null;
}
