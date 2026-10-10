import { cardById, classById } from './catalog';
import type { CardDefinition, ModifierDefinition } from './types';
import { useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';

export function FullCardPreview({ card, className = '', ariaLabel }: { card: CardDefinition; className?: string; ariaLabel?: string }) {
  return (
    <aside className={`deck-card-preview full-card-preview ${card.rarity} ${className}`} aria-label={ariaLabel ?? `${card.name} card preview`}>
      <div className="deck-preview-art">
        <img src={card.art} alt={`${card.name} card art`} />
      </div>
      <div className="deck-preview-body">
        <div className="deck-preview-heading">
          <div>
            <small>{classById[card.classId].name}</small>
            <h3>{card.name}</h3>
          </div>
          <span className="deck-preview-cost" aria-label={`${card.cost} charge`}><span className="material-symbols-outlined" aria-hidden="true">bolt</span>{card.cost}</span>
        </div>
        <div className="deck-preview-bottom">
          <div className="deck-preview-labels">
            <b className={`type-label ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</b>
            <b className={`rarity-label ${card.rarity}`}>{card.rarity === 'standard' ? 'Common' : card.rarity}</b>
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
      </div>
    </aside>
  );
}

export function CardHoverPreview({
  card,
  children,
  disabled = false,
  followCursor = false,
}: {
  card?: CardDefinition | null;
  children: ReactNode;
  disabled?: boolean;
  followCursor?: boolean;
}) {
  if (!card || disabled) return <>{children}</>;

  return <HoverPreviewShell followCursor={followCursor} preview={<FullCardPreview card={card} />}>{children}</HoverPreviewShell>;
}

export function ItemHoverPreview({
  item,
  children,
  disabled = false,
  followCursor = false,
}: {
  item?: PreviewItem | null;
  children: ReactNode;
  disabled?: boolean;
  followCursor?: boolean;
}) {
  if (!item || disabled) return <>{children}</>;

  return <HoverPreviewShell followCursor={followCursor} preview={<FullItemPreview item={item} />}>{children}</HoverPreviewShell>;
}

function HoverPreviewShell({
  children,
  followCursor,
  preview,
}: {
  children: ReactNode;
  followCursor: boolean;
  preview: ReactNode;
}) {
  const [position, setPosition] = useState({ x: 22, y: 88 });
  const previewRef = useRef<HTMLSpanElement>(null);
  const style = followCursor ? ({ '--hover-x': `${position.x}px`, '--hover-y': `${position.y}px` } as CSSProperties) : undefined;

  function handleMouseMove(event: MouseEvent<HTMLSpanElement>) {
    if (!followCursor) return;
    const margin = 12;
    const cursorOffset = 18;
    const bounds = previewRef.current?.getBoundingClientRect();
    const previewWidth = Math.min(bounds?.width ?? 306, window.innerWidth - margin * 2);
    const previewHeight = Math.min(bounds?.height ?? 548, window.innerHeight - margin * 2);
    const preferredX = event.clientX + cursorOffset;
    const preferredY = event.clientY + cursorOffset;
    const x = preferredX + previewWidth <= window.innerWidth - margin
      ? preferredX
      : event.clientX - previewWidth - cursorOffset;
    const y = preferredY + previewHeight <= window.innerHeight - margin
      ? preferredY
      : event.clientY - previewHeight - cursorOffset;

    setPosition({
      x: Math.max(margin, Math.min(x, window.innerWidth - previewWidth - margin)),
      y: Math.max(margin, Math.min(y, window.innerHeight - previewHeight - margin)),
    });
  }

  return (
    <span className={`card-hover-anchor ${followCursor ? 'follow-cursor' : ''}`} style={style} onMouseMove={handleMouseMove}>
      {children}
      <span ref={previewRef} className="global-card-hover-preview" aria-hidden="true">
        {preview}
      </span>
    </span>
  );
}

export function FullModifierPreview({ modifier, className = '' }: { modifier: ModifierDefinition; className?: string }) {
  return (
    <aside className={`deck-card-preview full-card-preview modifier-preview ${modifier.rarity} ${modifier.kind} ${className}`} aria-label={`${modifier.name} modifier preview`}>
      <div className="deck-preview-art">
        <img src={modifier.art} alt={`${modifier.name} modifier art`} />
      </div>
      <div className="deck-preview-body">
        <div className="deck-preview-heading">
          <div>
            <small>{classById[modifier.classId].name}</small>
            <h3>{modifier.name}</h3>
          </div>
          <span className="deck-preview-cost passive-mark" aria-label="Passive modifier">Passive</span>
        </div>
        <div className="deck-preview-bottom">
          <div className="deck-preview-labels">
            <b className={`type-label ${modifier.kind}`}>{modifier.kind === 'study' ? 'Study' : modifier.kind === 'gene-mod' ? 'Gene Mod' : 'Artifact'}</b>
            <b className={`rarity-label ${modifier.rarity}`}>{modifier.rarity}</b>
          </div>
        <p className="deck-preview-rules">{modifier.text}</p>
        <div className="deck-preview-meta">
          <span>{modifier.role}</span>
          <span>{modifier.tags.join(' / ')}</span>
        </div>
        </div>
      </div>
    </aside>
  );
}

export function cardForPreview(cardId?: string | null) {
  return cardId ? cardById[cardId] ?? null : null;
}

export type PreviewItem = CardDefinition | ModifierDefinition;

export function FullItemPreview({ item, className = '' }: { item: PreviewItem; className?: string }) {
  return 'cost' in item ? <FullCardPreview card={item} className={className} /> : <FullModifierPreview modifier={item} className={className} />;
}

export function DropRevealModal({
  item,
  rarity,
  source,
  onViewDeckBuilder,
  onDismiss,
}: {
  item: PreviewItem;
  rarity: string;
  source: string;
  onViewDeckBuilder: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="drop-reveal-backdrop" role="presentation">
      <section className={`drop-reveal-modal ${rarity}`} role="dialog" aria-modal="true" aria-label={`${item.name} drop received`}>
        <header className="drop-reveal-header">
          <strong>Received {rarity} drop</strong>
          <span>Source: {source}</span>
        </header>
        <FullItemPreview item={item} className="drop-reveal-card" />
        <div className="drop-reveal-actions" aria-label="Drop actions">
          <button type="button" className="drop-icon-action" onClick={onViewDeckBuilder} aria-label="View in deck builder" title="View in deck builder">
            <span className="material-symbols-outlined" aria-hidden="true">style</span>
            <strong>Deck builder</strong>
          </button>
          <button type="button" className="drop-icon-action" onClick={onDismiss} aria-label="Dismiss" title="Dismiss">
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
            <strong>Dismiss</strong>
          </button>
        </div>
      </section>
    </div>
  );
}
