import { Button } from '@/shared/ui/atoms/button';
import { BlankPageMark } from '../atoms/blank-page-mark';
import './home-hero.css';

export interface HomeHeroProps {
  /** Small line above the title (today's date). */
  eyebrow: string;
  title: string;
  description: string;
  actionLabel: string;
  shortcutPrefix: string;
  /** Keys of the new-note shortcut, rendered as separate caps (`⌘`, `N`). */
  shortcutKeys: ReadonlyArray<string>;
  onAction: () => void;
}

/** The home's focal block: mark, date, title, copy and the new-note action. */
export function HomeHero({
  eyebrow,
  title,
  description,
  actionLabel,
  shortcutPrefix,
  shortcutKeys,
  onAction
}: HomeHeroProps) {
  return (
    <div className="home-hero">
      <BlankPageMark />
      <div className="home-hero__text">
        <p className="home-hero__eyebrow">{eyebrow}</p>
        <h1 className="home-hero__title">{title}</h1>
        <p className="home-hero__description">{description}</p>
      </div>
      <div className="home-hero__actions">
        <Button variant="primary" icon="plus" onClick={onAction}>
          {actionLabel}
        </Button>
        <span className="home-hero__shortcut">
          <span>{shortcutPrefix}</span>
          <span className="home-hero__keys">
            {shortcutKeys.map(key => (
              <kbd key={key} className="home-hero__kbd">
                {key}
              </kbd>
            ))}
          </span>
        </span>
      </div>
    </div>
  );
}
