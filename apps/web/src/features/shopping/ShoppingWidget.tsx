import { TODO_SUMMARY_MAX } from '@thuis/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { currentLocale, useT } from '../../i18n';
import { useReducedMotionPref } from '../../lib/environment';
import { ENTER, EXIT } from '../../lib/motion';
import { useMappedEntities } from '../../state/hooks';
import { tidy } from './model';
import { useShoppingList } from './useShoppingList';

/** Bought-before items shown before "+n"; typing shows every match. */
const CHIPS = 10;
/** "Clear" asks once more, for this long. */
const CONFIRM_MS = 3000;

/**
 * The shopping list from Home Assistant (its Shopping list, or
 * whichever to-do list is mapped as one), for jotting down what has run out.
 * Type it and it's on the list; tap an item once bought (it stays struck
 * through for a moment, so a mistaken tap can be undone). What was bought
 * before stays below, to put back with one tap; typing filters it, and typing
 * something that's there puts it back instead of adding it twice. Changes made
 * elsewhere (Home Assistant's app, Assist) show up right away. Only when a
 * list is mapped.
 */
export function ShoppingWidget() {
  const t = useT();
  const [list] = useMappedEntities({ role: 'shopping_list' });
  if (!list) return null;
  return <ShoppingList entityId={list.entityId} title={list.label || t('shopping.title')} />;
}

function ShoppingList({ entityId, title }: { entityId: string; title: string }) {
  const t = useT();
  const { loaded, available, view, flash, canControl, caps, add, setStatus, clearBought } = useShoppingList(entityId, title);
  const [text, setText] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const reduced = useReducedMotionPref();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), CONFIRM_MS);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  const needed = view.open.filter((r) => !r.done).length;
  const locale = currentLocale();
  const query = tidy(text).toLocaleLowerCase(locale);
  const matches = query ? view.bought.filter((r) => r.summary.toLocaleLowerCase(locale).includes(query)) : view.bought;
  const chips = expanded || query ? matches : matches.slice(0, CHIPS);
  const row = reduced
    ? { initial: false as const, animate: { opacity: 1 }, exit: { opacity: 0, transition: { duration: 0 } } }
    : {
        initial: { opacity: 0, height: 0 },
        animate: { opacity: 1, height: 'auto', transition: ENTER },
        exit: { opacity: 0, height: 0, transition: EXIT },
      };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tidy(text)) return;
    void add(text);
    setText('');
    input.current?.focus();
  };

  return (
    <section className="widget widget--shopping" aria-labelledby="shopping-title">
      <div className="shopping__head">
        <h2 className="widget__title" id="shopping-title">
          {title}
        </h2>
        {needed > 0 && <span className="shopping__count">{t('shopping.needed', { count: needed })}</span>}
      </div>

      {caps.add && (
        <form className="shopping__add" onSubmit={submit}>
          <input
            ref={input}
            className="shopping__input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('shopping.placeholder')}
            aria-label={t('shopping.addTo', { list: title.toLocaleLowerCase(locale) })}
            maxLength={TODO_SUMMARY_MAX}
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="enter"
            disabled={!canControl}
          />
          <button type="submit" className="shopping__add-button" aria-label={t('common.add')} disabled={!canControl || !tidy(text)}>
            <Icon name="plus" size={18} strokeWidth={2.25} />
          </button>
        </form>
      )}

      {!loaded ? (
        <p className="shopping__empty">{available ? t('shopping.loading') : t('shopping.unavailable')}</p>
      ) : (
        <>
          {view.open.length === 0 && <p className="shopping__empty">{t('shopping.allStocked')}</p>}
          <ul className="shopping">
            <AnimatePresence initial={false}>
              {view.open.map((r) => (
                <motion.li key={r.key} {...row}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={r.done}
                    className={`shopping__item${r.done ? ' is-done' : ''}${r.pending ? ' is-pending' : ''}${flash === r.uid ? ' is-flash' : ''}`}
                    disabled={!canControl || !r.uid || !caps.update}
                    onClick={() => r.uid && void setStatus(r.uid, r.done ? 'needs_action' : 'completed')}
                  >
                    <span className="shopping__check" aria-hidden="true">
                      <Icon name="check" size={13} strokeWidth={3} />
                    </span>
                    <span className="shopping__text">{r.summary}</span>
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}

      {view.bought.length > 0 && (
        <div className="shopping__bought">
          <div className="shopping__bought-head">
            <h3>{t('shopping.bought')}</h3>
            {caps.remove && (
              <button
                type="button"
                className={`shopping__clear${confirmClear ? ' is-confirming' : ''}`}
                disabled={!canControl}
                onClick={() => {
                  if (!confirmClear) return setConfirmClear(true);
                  setConfirmClear(false);
                  void clearBought();
                }}
              >
                {confirmClear ? t('shopping.clearConfirm') : t('shopping.clear')}
              </button>
            )}
          </div>
          {chips.length > 0 ? (
            <ul className="shopping__chips">
              {chips.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    className="shopping__chip"
                    disabled={!canControl || !caps.update}
                    aria-label={t('shopping.putBack', { item: r.summary })}
                    onClick={() => {
                      if (r.uid) void setStatus(r.uid, 'needs_action');
                      if (query) setText('');
                    }}
                  >
                    <Icon name="plus" size={13} strokeWidth={2.5} />
                    {r.summary}
                  </button>
                </li>
              ))}
              {chips.length < matches.length && (
                <li>
                  <button type="button" className="shopping__chip shopping__chip--more" onClick={() => setExpanded(true)}>
                    +{matches.length - chips.length}
                  </button>
                </li>
              )}
            </ul>
          ) : (
            <p className="shopping__empty">{t('shopping.noMatches')}</p>
          )}
        </div>
      )}
    </section>
  );
}
