import { Fragment, type ReactNode } from 'react';

/**
 * Text with simple tags, for sentences that hold a link or bold words:
 *
 *   rich(t('settings.tokenHelp'), { b: (c) => <strong>{c}</strong>, link: (c) => <a href={url}>{c}</a> })
 *
 * with the text "Open <link>your profile</link> and pick <b>Security</b>."
 * Tags don't nest; unknown tags are shown as plain text.
 */
export function rich(text: string, tags: Record<string, (chunk: ReactNode) => ReactNode>): ReactNode {
  const out: ReactNode[] = [];
  const re = /<(\w+)>(.*?)<\/\1>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const render = tags[m[1]!];
    out.push(<Fragment key={i++}>{render ? render(m[2]) : m[2]}</Fragment>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
